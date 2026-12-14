'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { screen } = require('./helpers/roadfe-screen.cjs');

const OPERATOR_ID = '00000001-1111-4111-8111-111111111111';
const P1 = '6aa0c5d5-bc32-5ba5-b5db-366760cad63f';
const P2 = '7bb1d6e6-cd43-4cb6-a6ec-477871dbe74a';
const M1 = 'f22c7056-511b-428e-a5d0-2d1883b0f552';
const M2 = 'a33d8167-622c-439f-b6e1-3e2994c1a663';
const M3 = 'b44e9278-733d-440a-97f2-4f3aa5d2b775';
const UPLOAD_TARGET_ID = 'c44e9278-733d-440a-97f2-4f3aa5d2b774';
const ROUTE_ID = 'e44db559-4149-5258-9b2b-467c0c284e3a';
const LEG1_ID = '70000000-0000-4000-8000-000000000090';
const LEG2_ID = '70000000-0000-4000-8000-000000000091';
const LEG3_ID = '70000000-0000-4000-8000-000000000092';
const LEG4_ID = '70000000-0000-4000-8000-000000000093';
const SUBLEG_ID = '70000000-0000-4000-8000-000000000099';
const EXISTING_VIDEO_ID = '80000000-0000-4000-8000-000000000011';
const CLIP3_ID = '90000000-0000-4000-8000-000000000033';

const allText = (s) =>
  s
    .nodes()
    .filter((n) => n.type === 'Text' || n.type === 'EmptyState')
    .map((n) =>
      n.type === 'Text'
        ? [n.props?.children].flat(Infinity).join('')
        : [n.props?.title, n.props?.message, n.props?.actionLabel].filter(Boolean).join(' '),
    )
    .join('\n');

const FORBIDDEN_UI_TECH = /MOCK_ONLY_B6|\bETag\b|uploadTargetId|\bM1[5-9]\b|\bM2[5-9]\b|\bM32\b|\bB6\b|D-06c[12]|REPLACE_TELEMETRY|[0-9a-f]{8}-[0-9a-f]{4}/i;

function assertNoTechnicalUiLeaks(s, label) {
  const txt = allText(s);
  assert.doesNotMatch(txt, FORBIDDEN_UI_TECH, `${label} must not expose technical tokens/UUIDs in UI`);
}

function mountDroneScreen(file, options = {}) {
  const component = (name) => ({ [name]: name });
  const fileBytesByUri = options.fileBytesByUri ?? new Map();
  const s = screen(`app/(drone)/${file}.tsx`, {
    ...options,
    modules: {
      '../../src/components/drone/RecordingDateTimeField': component('RecordingDateTimeField'),
      '../../src/components/drone/VideoPreparationStatus': component('VideoPreparationStatus'),
      '../../src/components/drone/UploadTransferRate': component('UploadTransferRate'),
      '../../src/components/drone/OperatorTaskRow': {
        OperatorTaskRow: 'OperatorTaskRow',
        OperatorTaskSkeleton: 'OperatorTaskSkeleton',
      },
      '../../src/components/AppHeader': component('AppHeader'),
      '../../src/components/Card': component('Card'),
      '../../src/components/Chip': component('Chip'),
      '../../src/components/EmptyState': component('EmptyState'),
      '../../src/components/AnimatedPressable': component('AnimatedPressable'),
      '../../src/components/Toast': component('Toast'),
      '../../src/components/drone/DroneDatasetReadbackPanel': component('DroneDatasetReadbackPanel'),
      '../../src/components/drone/DroneTaskCommandPanel': component('DroneTaskCommandPanel'),
      '../../src/components/map/RoadGuardMapLibre': component('RoadGuardMapLibre'),
      'expo-file-system': {
        File: class MockFile {
          constructor(uri) {
            this.uri = uri;
          }
          async arrayBuffer() {
            const bytes = fileBytesByUri.get(this.uri) ?? Uint8Array.from([9, 8, 7, 6]);
            return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
          }
        },
      },
      '../../src/api/droneApi': {
        getOperatorSurveyTaskDetailReal: async () => {
          throw new Error('legacy_detail_not_allowed');
        },
        listOperatorSurveyTasksReal: async () => {
          const err = new Error('legacy_503');
          err.response = { status: 503 };
          throw err;
        },
        ...(options.droneApi ?? {}),
      },
      ...(options.modules ?? {}),
    },
  });
  s.h.login('DRONE_OPERATOR', OPERATOR_ID);
  return s;
}

// =============================================================================
// P0.4 · Drone nộp clip thật từ bộ chọn tệp (UI-driven TDD)
// =============================================================================

test('P0.4-1 Upload B6 removes manual ID TextInputs and uploads 4 distinct legs via real file picker -> M25-M29 -> M18 (real ETag) -> M19', async () => {
  const legs = [
    { legId: LEG1_ID, videoName: 'leg1.mp4', bytes: Uint8Array.from([1, 1, 1, 1]), etag: '"e1"', nextEtag: '"e2"', fileId: '81000000-0000-4000-8000-000000000001' },
    { legId: LEG2_ID, videoName: 'leg2.mp4', bytes: Uint8Array.from([2, 2, 2, 2]), telemetryName: 'leg2.srt', telemetryBytes: Uint8Array.from([20, 21, 22]), etag: '"e2"', nextEtag: '"e3"', fileId: '81000000-0000-4000-8000-000000000002', telFileId: '82000000-0000-4000-8000-000000000002' },
    { legId: LEG3_ID, videoName: 'leg3.mp4', bytes: Uint8Array.from([3, 3, 3, 3]), etag: '"e3"', nextEtag: '"e4"', fileId: '81000000-0000-4000-8000-000000000003' },
    { legId: LEG4_ID, videoName: 'leg4.mp4', bytes: Uint8Array.from([4, 4, 4, 4]), etag: '"e4"', nextEtag: '"e5"', fileId: '81000000-0000-4000-8000-000000000004' },
  ];

  const uploads = [];
  const attaches = [];
  let m19Reads = 0;

  for (const leg of legs) {
    const fileBytesByUri = new Map();
    const videoUri = `file:///sdcard/${leg.videoName}`;
    fileBytesByUri.set(videoUri, leg.bytes);
    const telUri = leg.telemetryName ? `file:///sdcard/${leg.telemetryName}` : null;
    if (telUri) fileBytesByUri.set(telUri, leg.telemetryBytes);

    let pickCount = 0;
    const s = mountDroneScreen('upload', {
      fileBytesByUri,
      pick: async () => {
        pickCount++;
        if (pickCount === 1) {
          return { canceled: false, assets: [{ uri: videoUri, name: leg.videoName, size: leg.bytes.byteLength, mimeType: 'video/mp4' }] };
        }
        return { canceled: false, assets: [{ uri: telUri, name: leg.telemetryName, size: leg.telemetryBytes.byteLength, mimeType: 'application/x-subrip' }] };
      },
      params: {
        mode: 'b6',
        projectId: P1,
        missionId: M1,
        legId: leg.legId,
        uploadTargetId: UPLOAD_TARGET_ID,
        geometryVersion: 'g-9km-v1',
        etag: leg.etag,
      },
      modules: {
        '../../src/api/droneB6Api': {
          uploadB6MissionFileM25ToM29: async (input) => {
            uploads.push({ legId: leg.legId, input });
            return {
              uploadId: `up-${leg.legId}-${input.purpose}`,
              fileId: input.purpose === 'TELEMETRY' ? leg.telFileId : leg.fileId,
              version: 'f1',
            };
          },
          attachLegClipM18: async (p, m, legId, input) => {
            attaches.push({ p, m, legId, input });
            return {
              data: { clipId: `clip-${legId}`, legId, state: 'CHECKING', version: leg.nextEtag },
              etag: leg.nextEtag,
              status: 202,
              acceptedPendingCheck: true,
            };
          },
          getDroneMissionCoverageM19: async () => {
            m19Reads++;
            return { missionId: M1, legs: [], missingIntervals: [], complete: false };
          },
          getDroneMissionDetailM16: async () => {
            throw new Error('should_not_reload_when_etag_present');
          },
          classifyDroneB6WriteError: (e) => ({ kind: 'UNKNOWN_OUTCOME', message: String(e) }),
        },
      },
    });

    s.render();
    await s.flush();

    // Must NOT have ANY manual fileId TextInput!
    assert.equal(s.nodes().filter((n) => n.type === 'TextInput').length, 0, 'Upload B6 must NOT render any manual TextInput');
    assert.equal(s.nodes().find((n) => n.props?.testID === 'b6-video-file-id-input'), undefined);
    assert.equal(s.nodes().find((n) => n.props?.testID === 'b6-telemetry-file-id-input'), undefined);

    // Pick video via UI button
    await s.tap('b6-pick-video');
    await s.flush();
    assert.match(allText(s), new RegExp(leg.videoName.replace('.', '\\.')));

    // Optionally pick telemetry on leg 2
    if (leg.telemetryName) {
      await s.tap('b6-pick-telemetry');
      await s.flush();
      assert.match(allText(s), new RegExp(leg.telemetryName.replace('.', '\\.')));
    }

    await s.tap('b6-submit-clip');
    await s.flush();
    assertNoTechnicalUiLeaks(s, `Upload B6 leg ${leg.legId}`);
    s.unmount();
  }

  assert.equal(attaches.length, 4, 'All 4 legs must attach via M18');
  assert.deepEqual(attaches.map((a) => a.legId), [LEG1_ID, LEG2_ID, LEG3_ID, LEG4_ID]);
  assert.equal(attaches[0].input.ifMatch, '"e1"');
  assert.equal(attaches[0].input.videoFileId, legs[0].fileId);
  assert.equal(attaches[1].input.videoFileId, legs[1].fileId);
  assert.equal(attaches[1].input.telemetryFileId, legs[1].telFileId);
  assert.equal(m19Reads, 4);

  // Verify real SHA-256 of picked bytes was passed to M25-M29
  const expectedSha1 = crypto.createHash('sha256').update(legs[0].bytes).digest('hex');
  assert.equal(uploads[0].input.checksumSha256, expectedSha1);
  assert.equal(uploads[0].input.uploadTargetId, UPLOAD_TARGET_ID);
});

test('P0.4-2 Missing ETag reloads M16 before M18 and NEVER fabricates "v1"', async () => {
  const m16Calls = [];
  const attaches = [];
  const fileBytesByUri = new Map([['file:///sdcard/vid.mp4', Uint8Array.from([65, 66, 67])]]);

  const s = mountDroneScreen('upload', {
    fileBytesByUri,
    pick: async () => ({
      canceled: false,
      assets: [{ uri: 'file:///sdcard/vid.mp4', name: 'vid.mp4', size: 3, mimeType: 'video/mp4' }],
    }),
    params: {
      mode: 'b6',
      projectId: P1,
      missionId: M1,
      legId: LEG1_ID,
      uploadTargetId: UPLOAD_TARGET_ID,
      geometryVersion: 'g-9km-v1',
      etag: '', // Missing ETag!
    },
    modules: {
      '../../src/api/droneB6Api': {
        getDroneMissionDetailM16: async (p, m) => {
          m16Calls.push({ p, m });
          return {
            data: {
              missionId: M1,
              routeId: ROUTE_ID,
              state: 'IN_PROGRESS',
              version: 'v7',
              uploadTargetId: UPLOAD_TARGET_ID,
              route: { routeId: ROUTE_ID, geometryVersion: 'g-9km-v7', centerline: [], sections: [], warrantyEndsAt: '2026-12-31T00:00:00Z' },
              legs: [],
              missingLegIds: [],
              clips: [],
              supplements: [],
            },
            etag: '"real-etag-v7"',
          };
        },
        uploadB6MissionFileM25ToM29: async () => ({
          uploadId: 'up-1',
          fileId: '81000000-0000-4000-8000-000000000009',
          version: 'f1',
        }),
        attachLegClipM18: async (_p, _m, _legId, input) => {
          attaches.push(input);
          return { data: { clipId: 'c1', legId: LEG1_ID, state: 'CHECKING', version: 'v8' }, etag: '"v8"', status: 202, acceptedPendingCheck: true };
        },
        getDroneMissionCoverageM19: async () => ({ missionId: M1, legs: [], missingIntervals: [], complete: false }),
        classifyDroneB6WriteError: (e) => ({ kind: 'UNKNOWN_OUTCOME', message: String(e) }),
      },
    },
  });

  s.render();
  await s.flush();
  await s.tap('b6-pick-video');
  await s.flush();
  await s.tap('b6-submit-clip');
  await s.flush();

  assert.equal(m16Calls.length, 1, 'Must reload M16 when ETag is missing');
  assert.equal(attaches.length, 1);
  assert.equal(attaches[0].ifMatch, '"real-etag-v7"', 'Must send real ETag from M16, NEVER fabricated "v1"');
  assert.notEqual(attaches[0].ifMatch, '"v1"');
  assertNoTechnicalUiLeaks(s, 'Missing ETag reload');
  s.unmount();
});

test('P0.4-3 Interrupted upload keeps picked file and succeeds on retry without re-picking', async () => {
  let uploadAttempts = 0;
  let attachCalls = 0;
  const fileBytesByUri = new Map([['file:///sdcard/retry.mp4', Uint8Array.from([10, 20, 30])]]);

  const s = mountDroneScreen('upload', {
    fileBytesByUri,
    pick: async () => ({
      canceled: false,
      assets: [{ uri: 'file:///sdcard/retry.mp4', name: 'retry.mp4', size: 3, mimeType: 'video/mp4' }],
    }),
    params: {
      mode: 'b6',
      projectId: P1,
      missionId: M1,
      legId: LEG1_ID,
      uploadTargetId: UPLOAD_TARGET_ID,
      geometryVersion: 'g-9km-v1',
      etag: '"e1"',
    },
    modules: {
      '../../src/api/droneB6Api': {
        uploadB6MissionFileM25ToM29: async () => {
          uploadAttempts++;
          if (uploadAttempts === 1) throw new Error('b6_part_upload_failed_2');
          return { uploadId: 'up-retry', fileId: '81000000-0000-4000-8000-000000000022', version: 'f1' };
        },
        attachLegClipM18: async () => {
          attachCalls++;
          return { data: { clipId: 'c-retry', legId: LEG1_ID, state: 'CHECKING', version: 'e2' }, etag: '"e2"', status: 202, acceptedPendingCheck: true };
        },
        getDroneMissionCoverageM19: async () => ({ missionId: M1, legs: [], missingIntervals: [], complete: false }),
        classifyDroneB6WriteError: (e) => ({ kind: 'UNKNOWN_OUTCOME', message: String(e) }),
      },
    },
  });

  s.render();
  await s.flush();
  await s.tap('b6-pick-video');
  await s.flush();

  // First submit fails mid-upload
  await s.tap('b6-submit-clip');
  await s.flush();
  assert.equal(uploadAttempts, 1);
  assert.equal(attachCalls, 0, 'Must NOT call M18 when upload fails');
  assert.match(allText(s), /retry\.mp4/, 'Picked file must be retained after upload interruption');
  assert.match(allText(s), /gián đoạn|thử lại/i);

  // Retry succeeds without re-picking
  await s.tap('b6-submit-clip');
  await s.flush();
  assert.equal(uploadAttempts, 2);
  assert.equal(attachCalls, 1);
  assertNoTechnicalUiLeaks(s, 'Retry after interruption');
  s.unmount();
});

test('P0.4-4 Unverified file (!VERIFIED) blocks M18 and displays clear Vietnamese message', async () => {
  let attachCalls = 0;
  const fileBytesByUri = new Map([['file:///sdcard/pending.mp4', Uint8Array.from([5, 6, 7])]]);

  const s = mountDroneScreen('upload', {
    fileBytesByUri,
    pick: async () => ({
      canceled: false,
      assets: [{ uri: 'file:///sdcard/pending.mp4', name: 'pending.mp4', size: 3, mimeType: 'video/mp4' }],
    }),
    params: {
      mode: 'b6',
      projectId: P1,
      missionId: M1,
      legId: LEG1_ID,
      uploadTargetId: UPLOAD_TARGET_ID,
      geometryVersion: 'g-9km-v1',
      etag: '"e1"',
    },
    modules: {
      '../../src/api/droneB6Api': {
        uploadB6MissionFileM25ToM29: async () => {
          throw new Error('b6_upload_verification_pending');
        },
        attachLegClipM18: async () => {
          attachCalls++;
          throw new Error('must_not_attach_unverified');
        },
        getDroneMissionCoverageM19: async () => ({ missionId: M1, legs: [], missingIntervals: [], complete: false }),
        classifyDroneB6WriteError: (e) => ({ kind: 'UNKNOWN_OUTCOME', message: String(e) }),
      },
    },
  });

  s.render();
  await s.flush();
  await s.tap('b6-pick-video');
  await s.flush();
  await s.tap('b6-submit-clip');
  await s.flush();

  assert.equal(attachCalls, 0, 'Must NEVER call M18 when file is not VERIFIED');
  assert.match(allText(s), /xác minh/i);
  assertNoTechnicalUiLeaks(s, 'Unverified file block');
  s.unmount();
});

test('P0.4-5 Version conflict 412 reloads M16 for fresh ETag and allows retry without re-uploading verified file', async () => {
  let uploadCalls = 0;
  let m16Reloads = 0;
  const attaches = [];
  const fileBytesByUri = new Map([['file:///sdcard/conflict.mp4', Uint8Array.from([7, 8, 9])]]);

  const s = mountDroneScreen('upload', {
    fileBytesByUri,
    pick: async () => ({
      canceled: false,
      assets: [{ uri: 'file:///sdcard/conflict.mp4', name: 'conflict.mp4', size: 3, mimeType: 'video/mp4' }],
    }),
    params: {
      mode: 'b6',
      projectId: P1,
      missionId: M1,
      legId: LEG1_ID,
      uploadTargetId: UPLOAD_TARGET_ID,
      geometryVersion: 'g-9km-v1',
      etag: '"stale-etag"',
    },
    modules: {
      '../../src/api/droneB6Api': {
        uploadB6MissionFileM25ToM29: async () => {
          uploadCalls++;
          return { uploadId: 'up-c1', fileId: '81000000-0000-4000-8000-000000000044', version: 'f1' };
        },
        attachLegClipM18: async (_p, _m, _legId, input) => {
          attaches.push(input);
          if (attaches.length === 1) {
            const err = new Error('conflict_412');
            err.isAxiosError = true;
            err.response = { status: 412 };
            throw err;
          }
          return { data: { clipId: 'c-ok', legId: LEG1_ID, state: 'CHECKING', version: 'v10' }, etag: '"v10"', status: 202, acceptedPendingCheck: true };
        },
        getDroneMissionDetailM16: async () => {
          m16Reloads++;
          return {
            data: {
              missionId: M1,
              routeId: ROUTE_ID,
              state: 'IN_PROGRESS',
              version: 'v9',
              uploadTargetId: UPLOAD_TARGET_ID,
              route: { routeId: ROUTE_ID, geometryVersion: 'g-9km-v2', centerline: [], sections: [], warrantyEndsAt: '2026-12-31T00:00:00Z' },
              legs: [],
              missingLegIds: [],
              clips: [],
              supplements: [],
            },
            etag: '"fresh-etag-v9"',
          };
        },
        getDroneMissionCoverageM19: async () => ({ missionId: M1, legs: [], missingIntervals: [], complete: false }),
        classifyDroneB6WriteError: (err) => {
          if (err?.response?.status === 412) {
            return { kind: 'PRECONDITION_FAILED', status: 412, code: 'concurrency_conflict', message: 'Phiên bản chuyến bay đã thay đổi.' };
          }
          return { kind: 'UNKNOWN_OUTCOME', message: String(err) };
        },
      },
    },
  });

  s.render();
  await s.flush();
  await s.tap('b6-pick-video');
  await s.flush();

  // First submit -> 412 -> auto-reloads M16
  await s.tap('b6-submit-clip');
  await s.flush();
  assert.equal(uploadCalls, 1);
  assert.equal(attaches.length, 1);
  assert.equal(attaches[0].ifMatch, '"stale-etag"');
  assert.equal(m16Reloads, 1, '412 must reload M16 to get fresh ETag & geometryVersion');

  // Second submit uses fresh ETag & geometryVersion without re-uploading already verified video
  await s.tap('b6-submit-clip');
  await s.flush();
  assert.equal(uploadCalls, 1, 'Verified video fileId should be reused after 412 reload');
  assert.equal(attaches.length, 2);
  assert.equal(attaches[1].ifMatch, '"fresh-etag-v9"');
  assert.equal(attaches[1].geometryVersion, 'g-9km-v2');
  assertNoTechnicalUiLeaks(s, '412 reload and retry');
  s.unmount();
});

test('P0.4-6 Child sub-leg supplement attaches only to sub-leg via picker', async () => {
  const attaches = [];
  const fileBytesByUri = new Map([['file:///sdcard/subleg.mp4', Uint8Array.from([11, 22, 33])]]);

  const s = mountDroneScreen('upload', {
    fileBytesByUri,
    pick: async () => ({
      canceled: false,
      assets: [{ uri: 'file:///sdcard/subleg.mp4', name: 'subleg.mp4', size: 3, mimeType: 'video/mp4' }],
    }),
    params: {
      mode: 'b6',
      projectId: P1,
      missionId: M1,
      legId: SUBLEG_ID,
      parentLegId: LEG3_ID,
      uploadTargetId: UPLOAD_TARGET_ID,
      geometryVersion: 'g-22m-v1',
      etag: '"v4"',
    },
    modules: {
      '../../src/api/droneB6Api': {
        uploadB6MissionFileM25ToM29: async () => ({ uploadId: 'up-sub', fileId: '81000000-0000-4000-8000-000000000055', version: 'f1' }),
        attachLegClipM18: async (_p, _m, legId, input) => {
          attaches.push({ legId, input });
          return { data: { clipId: 'c-sub', legId, state: 'CHECKING', version: 'v5' }, etag: '"v5"', status: 202, acceptedPendingCheck: true };
        },
        getDroneMissionCoverageM19: async () => ({ missionId: M1, legs: [], missingIntervals: [], complete: false }),
        classifyDroneB6WriteError: (e) => ({ kind: 'UNKNOWN_OUTCOME', message: String(e) }),
      },
    },
  });

  s.render();
  await s.flush();
  await s.tap('b6-pick-video');
  await s.flush();
  await s.tap('b6-submit-clip');
  await s.flush();

  assert.equal(attaches.length, 1);
  assert.equal(attaches[0].legId, SUBLEG_ID);
  assert.equal(attaches[0].input.videoFileId, '81000000-0000-4000-8000-000000000055');
  assertNoTechnicalUiLeaks(s, 'Sub-leg picker upload');
  s.unmount();
});

test('P0.4-7 REPLACE_TELEMETRY picks only SRT via picker, uploads TELEMETRY only, and preserves existingVideoFileId', async () => {
  const uploads = [];
  const attaches = [];
  const NEW_TEL_ID = '82000000-0000-4000-8000-000000000077';
  const fileBytesByUri = new Map([['file:///sdcard/fix.srt', Uint8Array.from([49, 10, 48, 48])]]);

  const s = mountDroneScreen('upload', {
    fileBytesByUri,
    pick: async () => ({
      canceled: false,
      assets: [{ uri: 'file:///sdcard/fix.srt', name: 'fix.srt', size: 4, mimeType: 'application/x-subrip' }],
    }),
    params: {
      mode: 'b6',
      projectId: P1,
      missionId: M1,
      legId: LEG3_ID,
      uploadTargetId: UPLOAD_TARGET_ID,
      geometryVersion: 'g-22m-v1',
      etag: '"v3"',
      supplementAction: 'REPLACE_TELEMETRY',
      replacesClipId: CLIP3_ID,
      existingVideoFileId: EXISTING_VIDEO_ID,
    },
    modules: {
      '../../src/api/droneB6Api': {
        buildReplaceTelemetryClipInput: ({ existingVideoFileId, newTelemetryFileId, replacesClipId, geometryVersion }) => ({
          videoFileId: existingVideoFileId,
          telemetryFileId: newTelemetryFileId,
          replacesClipId,
          geometryVersion,
        }),
        uploadB6MissionFileM25ToM29: async (input) => {
          uploads.push(input);
          return { uploadId: 'up-tel', fileId: NEW_TEL_ID, version: 'f2' };
        },
        attachLegClipM18: async (_p, _m, legId, input) => {
          attaches.push({ legId, input });
          return { data: { clipId: 'c-rep', legId, state: 'CHECKING', version: 'v4' }, etag: '"v4"', status: 202, acceptedPendingCheck: true };
        },
        getDroneMissionCoverageM19: async () => ({ missionId: M1, legs: [], missingIntervals: [], complete: false }),
        classifyDroneB6WriteError: (e) => ({ kind: 'UNKNOWN_OUTCOME', message: String(e) }),
      },
    },
  });

  s.render();
  await s.flush();

  assert.equal(s.nodes().filter((n) => n.type === 'TextInput').length, 0);
  assert.equal(s.nodes().find((n) => n.props?.testID === 'b6-pick-video'), undefined, 'REPLACE_TELEMETRY must not ask to pick video');
  assert.ok(s.nodes().find((n) => n.props?.testID === 'b6-pick-telemetry'), 'REPLACE_TELEMETRY must provide telemetry file picker');

  await s.tap('b6-pick-telemetry');
  await s.flush();
  await s.tap('b6-submit-clip');
  await s.flush();

  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].purpose, 'TELEMETRY');
  assert.equal(attaches.length, 1);
  assert.equal(attaches[0].legId, LEG3_ID);
  assert.equal(attaches[0].input.videoFileId, EXISTING_VIDEO_ID);
  assert.equal(attaches[0].input.telemetryFileId, NEW_TEL_ID);
  assert.equal(attaches[0].input.replacesClipId, CLIP3_ID);
  assertNoTechnicalUiLeaks(s, 'REPLACE_TELEMETRY picker');
  s.unmount();
});

// =============================================================================
// P1 · Trang chủ Drone ưu tiên M15 & tách hẳn API cũ
// =============================================================================

test('P1 Home prioritizes M15 (200) when /me/survey-tasks returns 503: zero legacy calls, zero legacy KPI/errors, renders preview layout', async () => {
  const routes = [];
  let legacyCalls = 0;
  let m15Calls = 0;
  const todayIso = new Date().toISOString();

  const s = mountDroneScreen('home', {
    droneApi: {
      listOperatorSurveyTasksReal: async () => {
        legacyCalls++;
        const err = new Error('legacy_503');
        err.response = { status: 503 };
        throw err;
      },
    },
    moduleFactories: {
      'expo-router': ({ modules }) => ({
        ...modules['expo-router'],
        useRouter: () => ({ push: (r) => routes.push(r) }),
      }),
    },
    modules: {
      '../../src/api/droneB6Api': {
        droneB6MissionKey: (p, m) => `${p}:${m}`,
        listDroneMissionsM15: async () => {
          m15Calls++;
          return {
            items: [
              {
                missionId: M1,
                projectId: P1,
                routeId: ROUTE_ID,
                routeName: 'ĐH.05 Vĩnh Lộc B',
                projectName: 'Dự án Bình Chánh',
                dueAt: todayIso,
                legs: [{ legId: LEG1_ID, fromM: 0, toM: 3000, stripId: 'A' }],
                state: 'COMPLETED',
                version: 'v1',
              },
              {
                missionId: M2,
                projectId: P1,
                routeId: ROUTE_ID,
                routeName: 'Cầu Bà Lát Km01+850',
                projectName: 'Dự án Bình Chánh',
                dueAt: todayIso,
                legs: [{ legId: LEG2_ID, fromM: 0, toM: 3000, stripId: 'A' }],
                state: 'OFFERED',
                version: 'v2',
              },
              {
                missionId: M3,
                projectId: P2,
                routeId: ROUTE_ID,
                routeName: 'Tân Kiên Km03+100',
                projectName: 'Dự án Tân Kiên',
                dueAt: null,
                legs: [{ legId: LEG3_ID, fromM: 0, toM: 22, stripId: 'A' }],
                state: 'NEEDS_SUPPLEMENT',
                version: 'v3',
              },
            ],
            nextCursor: null,
          };
        },
      },
    },
  });

  s.render();
  await s.flush();

  assert.equal(m15Calls, 1, 'Home must call M15');
  assert.equal(legacyCalls, 0, 'Home MUST NOT call legacy /me/survey-tasks');

  // Legacy 3-KPI cards & legacy error banners must NEVER appear
  assert.equal(s.nodes().find((n) => n.props?.testID === 'operator-kpi-loaded'), undefined);
  assert.equal(s.nodes().find((n) => n.props?.testID === 'operator-kpi-ongoing'), undefined);
  assert.equal(s.nodes().find((n) => n.props?.testID === 'operator-kpi-submitted'), undefined);
  const txt = allText(s);
  assert.doesNotMatch(txt, /Không thể tải danh sách nhiệm vụ|Không tải được dữ liệu/);

  // Preview 390 layout: Tiến độ hôm nay, Lịch tuần, 2 quick links (Nhận chuyến, Nộp clip bù), mission list
  assert.match(txt, /Tiến độ hôm nay/);
  assert.match(txt, /1\/2/); // 1 completed of 2 due today
  assert.ok(s.nodes().find((n) => n.props?.testID === 'b6-week-calendar'), 'Must render week calendar');
  assert.ok(s.nodes().find((n) => n.props?.testID === 'b6-quick-accept'), 'Must render Nhận chuyến shortcut');
  assert.ok(s.nodes().find((n) => n.props?.testID === 'b6-quick-supplement'), 'Must render Nộp clip bù shortcut');
  assert.match(txt, /Nhận chuyến/);
  assert.match(txt, /Nộp clip bù/);
  assert.match(txt, /ĐH\.05 Vĩnh Lộc B/);
  assert.match(txt, /Cầu Bà Lát Km01\+850/);
  assert.match(txt, /Tân Kiên Km03\+100/);
  assertNoTechnicalUiLeaks(s, 'Home B6 P1');

  // Quick link Nhận chuyến navigates to waiting mission detail
  await s.tap('b6-quick-accept');
  assert.deepEqual(JSON.parse(JSON.stringify(routes.at(-1))), {
    pathname: '/(drone)/request-detail',
    params: { projectId: P1, missionId: M2, mode: 'b6' },
  });

  // Quick link Nộp clip bù navigates to gap mission detail
  await s.tap('b6-quick-supplement');
  assert.deepEqual(JSON.parse(JSON.stringify(routes.at(-1))), {
    pathname: '/(drone)/request-detail',
    params: { projectId: P2, missionId: M3, mode: 'b6' },
  });

  s.unmount();
});
