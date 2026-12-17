'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { harness } = require('./helpers/roadfe-screen.cjs');

const PROJECT_ID = '6aa0c5d5-bc32-5ba5-b5db-366760cad63f';
const MISSION_ID = 'f22c7056-511b-428e-a5d0-2d1883b0f552';
const ROUTE_ID = 'e44db559-4149-5258-9b2b-467c0c284e3a';
const DRONE_ID = '70000000-0000-4000-8000-000000000051';
const LEG1_ID = '70000000-0000-4000-8000-000000000090';
const LEG3_ID = '70000000-0000-4000-8000-000000000092';
const SUBLEG_ID = '70000000-0000-4000-8000-000000000099';
const VIDEO_FILE_ID = '80000000-0000-4000-8000-000000000011';
const REPLACEMENT_VIDEO_FILE_ID = '80000000-0000-4000-8000-000000000013';
const CLIP3_ID = '90000000-0000-4000-8000-000000000033';

function loadB6Api(clientMock) {
  const h = harness();
  Object.assign(h.client, clientMock);
  return h.load('src/api/droneB6Api.ts');
}

test('B6.1 counts current clips by legId and ignores coverage from an older clip or a different mission', () => {
  const api = loadB6Api({});
  const sharedRange = { fromM: 0, toM: 3000 };
  const mission = {
    missionId: MISSION_ID,
    legs: [{ ...sharedRange, legId: LEG1_ID, stripId: 'L' }, { ...sharedRange, legId: LEG3_ID, stripId: 'R' }],
    clips: [
      { legId: LEG3_ID, clipId: 'superseded', state: 'SUPPLEMENT_REQUIRED', videoFileId: null },
      { legId: LEG3_ID, clipId: CLIP3_ID, state: 'VALIDATING', videoFileId: REPLACEMENT_VIDEO_FILE_ID },
      { legId: LEG1_ID, clipId: 'left', state: 'PASSED', videoFileId: VIDEO_FILE_ID },
    ],
  };
  assert.equal(api.getDroneB6LegClip(mission, LEG1_ID).videoFileId, VIDEO_FILE_ID);
  assert.equal(api.getDroneB6LegClip(mission, LEG3_ID).videoFileId, REPLACEMENT_VIDEO_FILE_ID);
  const coverage = { missionId: MISSION_ID, legs: [{ legId: LEG3_ID, clipId: 'superseded', state: 'PASSED' }] };
  const counts = cov => JSON.stringify(api.getDroneB6ClipCounts(mission, cov));
  assert.equal(counts(coverage), JSON.stringify({ submitted: 2, checked: 1 }));
  coverage.legs[0].clipId = CLIP3_ID;
  assert.equal(counts({ ...coverage, missionId: 'another-mission' }), JSON.stringify({ submitted: 2, checked: 1 }));
  assert.equal(counts(coverage), JSON.stringify({ submitted: 2, checked: 2 }));
});

test('B6.1 refreshes at the next pending deadline and leaves null and submitted statuses to the server', () => {
  const api = loadB6Api({});
  const now = Date.parse('2026-12-17T09:00:00Z');
  const waiting = { dueAt: '2026-12-17T09:10:00Z', isLate: false };
  const inactive = [
    { dueAt: '2026-12-17T09:01:00Z', isLate: null },
    { dueAt: '2026-12-17T09:02:00Z', isLate: false, firstSubmittedAt: '2026-12-17T08:58:00Z' },
    { dueAt: '2026-12-17T08:50:00Z', isLate: true },
  ];
  assert.equal(api.nextDroneB6Deadline(inactive, now), Infinity);
  assert.equal(api.nextDroneB6Deadline([...inactive, waiting], now), Date.parse(waiting.dueAt));
});

const previewBase = 'https://roadguard.example.test/api/v1';
const previewPath = `/files/${VIDEO_FILE_ID}/preview`;
const readyPreview = {
  sourceVideoFileId: VIDEO_FILE_ID,
  status: 'READY',
  checksumSha256: 'a'.repeat(64),
  sizeBytes: 12345,
  mediaType: 'video/mp4',
  contentPath: `/api/v1${previewPath}/content`,
};

function previewApi(get) {
  const h = harness();
  Object.assign(h.client, { defaults: { baseURL: previewBase }, get });
  return h.load('src/api/droneB6Preview.ts');
}

test('B6.1 checks metadata and the same API Range response before returning a playable preview', async () => {
  const controller = new AbortController();
  const etag = `"${readyPreview.checksumSha256}"`;
  const calls = [];
  const api = previewApi(async (path, config) => {
    calls.push(path);
    assert.equal(config.signal, controller.signal);
    assert.equal(config.baseURL, previewBase);
    if (path === previewPath) return { data: readyPreview };
    assert.equal(path, `${previewPath}/content`);
    assert.equal(config.headers.Range, 'bytes=0-0');
    assert.equal(config.headers['If-Match'], etag);
    return { status: 206, data: new ArrayBuffer(1), headers: { etag, 'content-range': 'bytes 0-0/12345', 'content-type': 'video/mp4' } };
  });
  const state = await api.readDroneB6Preview(VIDEO_FILE_ID, controller.signal);
  assert.deepEqual(calls, [previewPath, `${previewPath}/content`]);
  assert.equal(state.status, 'READY');
  assert.equal(state.etag, etag);
  assert.equal(state.uri, `${previewBase}${previewPath}/content`);
});

test('B6.1 skips media bytes for non-ready states and rejects mismatched IDs, URLs and byte responses', async () => {
  const { signal } = new AbortController();
  let calls = 0;
  let metadata = readyPreview;
  const api = previewApi(async path => {
    calls++;
    if (path === previewPath) return { data: metadata };
    return { status: 200, data: new ArrayBuffer(1), headers: {} };
  });
  for (const status of ['PENDING', 'PROCESSING', 'ABSENT', 'FAILED']) {
    metadata = { sourceVideoFileId: VIDEO_FILE_ID, status };
    assert.equal((await api.readDroneB6Preview(VIDEO_FILE_ID, signal)).status, status);
  }
  metadata = { ...readyPreview, sourceVideoFileId: REPLACEMENT_VIDEO_FILE_ID };
  await assert.rejects(api.readDroneB6Preview(VIDEO_FILE_ID, signal), /invalid_source/);
  metadata = { ...readyPreview, contentPath: `https://elsewhere.example.test${readyPreview.contentPath}` };
  await assert.rejects(api.readDroneB6Preview(VIDEO_FILE_ID, signal), /invalid_metadata/);
  assert.equal(calls, 6, 'No preview content request is made for unavailable or unbound metadata');
  metadata = readyPreview;
  await assert.rejects(api.readDroneB6Preview(VIDEO_FILE_ID, signal), /invalid_range/);
  assert.equal(calls, 8);
});

test('B6.1 rereads metadata after 409 or 416 and propagates access denial without further reads', async () => {
  for (const status of [409, 416, 403, 404]) {
    let metadataReads = 0;
    let contentReads = 0;
    const api = previewApi(async path => {
      if (path === previewPath) {
        metadataReads++;
        return { data: metadataReads === 1 ? readyPreview : { ...readyPreview, status: 'PROCESSING' } };
      }
      contentReads++;
      throw Object.assign(new Error('preview HTTP error'), { response: { status } });
    });
    const read = api.readDroneB6Preview(VIDEO_FILE_ID, new AbortController().signal);
    if (status === 409 || status === 416) {
      assert.equal((await read).status, 'PROCESSING');
      assert.equal(metadataReads, 2);
    } else {
      await assert.rejects(read, error => api.droneB6PreviewHttpStatus(error) === status);
      assert.equal(metadataReads, 1);
    }
    assert.equal(contentReads, 1);
  }
});

test('A46 / D-01: M15 lists missions keeping projectId+missionId pair and M16 reads ETag, uploadTargetId, geometryVersion, route, legs, clips, supplements', async () => {
  const calls = [];
  const api = loadB6Api({
    get: async (url, config) => {
      calls.push({ url, config });
      if (url === '/me/drone-missions') {
        return {
          data: {
            items: [
              {
                missionId: MISSION_ID,
                projectId: PROJECT_ID,
                routeId: ROUTE_ID,
                droneId: DRONE_ID,
                droneName: 'Thiết bị khảo sát',
                assignedAt: '2026-12-17T08:00:00+07:00',
                acceptedAt: '2026-12-17T09:00:00+07:00',
                dueAt: '2026-12-17T10:00:00+07:00',
                firstSubmittedAt: null,
                isLate: false,
                legs: [{ legId: LEG1_ID, fromM: 0, toM: 10, stripId: 'A' }],
                state: 'OFFERED',
                version: 'v1',
              },
            ],
            nextCursor: null,
          },
          headers: {},
        };
      }
      if (url === `/projects/${PROJECT_ID}/drone-missions/${MISSION_ID}`) {
        return {
          data: {
            missionId: MISSION_ID,
            routeId: ROUTE_ID,
            state: 'OFFERED',
            version: 'v1',
            uploadTargetId: MISSION_ID,
            legs: [{ legId: LEG1_ID, fromM: 0, toM: 10, stripId: 'A', parentLegId: null }],
            route: {
              routeId: ROUTE_ID,
              geometryVersion: 'g-22m',
              centerline: [[106.7, 10.77], [106.7002, 10.77]],
              sections: [
                { sectionId: 's1', fromM: 0, toM: 3, widthM: 5, warrantyEndsAt: '2026-12-31T00:00:00Z' },
              ],
              warrantyEndsAt: '2026-12-31T00:00:00Z',
            },
            missingLegIds: [LEG1_ID],
            clips: [{ legId: LEG1_ID, clipId: CLIP3_ID, state: 'VALIDATING', videoFileId: VIDEO_FILE_ID }],
            supplements: [],
          },
          headers: { etag: '"v1"' },
        };
      }
      throw new Error(`unexpected GET ${url}`);
    },
  });

  assert.equal(api.DRONE_B6_INTEGRATION_STATUS, 'MOCK_ONLY_B6');
  const list = await api.listDroneMissionsM15();
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].projectId, PROJECT_ID);
  assert.equal(list.items[0].missionId, MISSION_ID);
  assert.equal(list.items[0].droneId, DRONE_ID);
  assert.equal(list.items[0].droneName, 'Thiết bị khảo sát');
  assert.equal(list.items[0].assignedAt, '2026-12-17T08:00:00+07:00');
  assert.equal(list.items[0].acceptedAt, '2026-12-17T09:00:00+07:00');
  assert.equal(list.items[0].dueAt, '2026-12-17T10:00:00+07:00');
  assert.equal(list.items[0].firstSubmittedAt, null);
  assert.equal(list.items[0].isLate, false);

  const detail = await api.getDroneMissionDetailM16(PROJECT_ID, MISSION_ID);
  assert.equal(detail.etag, '"v1"');
  assert.equal(detail.data.uploadTargetId, MISSION_ID);
  assert.equal(detail.data.route.geometryVersion, 'g-22m');
  assert.equal(detail.data.legs.length, 1);
  assert.equal(detail.data.isLate, null);
  assert.equal(detail.data.clips[0].videoFileId, VIDEO_FILE_ID);
  assert.deepEqual(detail.data.supplements, []);
});

test('A46 / D-02: M32 loads eligible drones dynamically (no accessPoint) and M17 sends ACCEPT with droneId or DECLINE with droneId:null + reason + If-Match + Idempotency-Key', async () => {
  const posts = [];
  const api = loadB6Api({
    get: async (url) => {
      if (url === `/projects/${PROJECT_ID}/drone-missions/${MISSION_ID}/eligible-drones`) {
        return {
          data: { items: [{ droneId: DRONE_ID, displayName: 'M350 RTK #1' }], nextCursor: null },
          headers: {},
        };
      }
      throw new Error(`unexpected GET ${url}`);
    },
    post: async (url, body, config) => {
      posts.push({ url, body, headers: config?.headers });
      return {
        data: {
          missionId: MISSION_ID,
          routeId: ROUTE_ID,
          legs: [{ legId: LEG1_ID, fromM: 0, toM: 10, stripId: 'A' }],
          state: body.decision === 'ACCEPT' ? 'IN_PROGRESS' : 'DECLINED',
          droneId: body.droneId,
          isLate: body.decision === 'ACCEPT' ? true : null,
          version: 'v2',
        },
        headers: { etag: '"v2"' },
      };
    },
  });

  const drones = await api.listEligibleDronesM32(PROJECT_ID, MISSION_ID);
  assert.equal(drones.items.length, 1);
  assert.equal(drones.items[0].droneId, DRONE_ID);
  assert.equal('accessPoint' in drones.items[0], false);

  await assert.rejects(api.respondToDroneMissionM17(PROJECT_ID, MISSION_ID, {
    decision: 'ACCEPT',
    droneId: DRONE_ID,
    reason: null,
    ifMatch: 'v1',
    idempotencyKey: 'idem-accept-1',
  }), /b6_etag_required/);
  assert.equal(posts.length, 0);

  const accepted = await api.respondToDroneMissionM17(PROJECT_ID, MISSION_ID, {
    decision: 'ACCEPT',
    droneId: DRONE_ID,
    reason: null,
    ifMatch: '"v1"',
    idempotencyKey: 'idem-accept-1',
  });
  assert.equal(accepted.data.state, 'IN_PROGRESS');
  assert.equal(accepted.data.droneId, DRONE_ID);
  assert.equal(accepted.data.isLate, true);
  assert.equal(accepted.etag, '"v2"');
  assert.deepEqual(posts[0].body, { decision: 'ACCEPT', droneId: DRONE_ID, reason: null });
  assert.equal(posts[0].headers['If-Match'], '"v1"');
  assert.equal(posts[0].headers['Idempotency-Key'], 'idem-accept-1');

  const declined = await api.respondToDroneMissionM17(PROJECT_ID, MISSION_ID, {
    decision: 'DECLINE',
    droneId: null,
    reason: 'Thời tiết gió lớn vượt ngưỡng an toàn',
    ifMatch: '"v1"',
    idempotencyKey: 'idem-decline-1',
  });
  assert.equal(declined.data.state, 'DECLINED');
  assert.equal(declined.data.isLate, null);
  assert.deepEqual(posts[1].body, {
    decision: 'DECLINE',
    droneId: null,
    reason: 'Thời tiết gió lớn vượt ngưỡng an toàn',
  });
  assert.equal(posts[1].headers['If-Match'], '"v1"');
  assert.equal(posts[1].headers['Idempotency-Key'], 'idem-decline-1');
});

test('A49 / D-04 & D-05: M18 attaches clip per legId with geometryVersion + If-Match + Idempotency-Key (202 = checking) and M19 reads strictly {missionId, legs, missingIntervals, complete} without W33 fields', async () => {
  const posts = [];
  const api = loadB6Api({
    post: async (url, body, config) => {
      posts.push({ url, body, headers: config?.headers });
      return {
        status: 202,
        data: { clipId: CLIP3_ID, legId: LEG1_ID, state: 'CHECKING', version: 'v3' },
        headers: { etag: '"v3"' },
      };
    },
    get: async (url) => {
      if (url === `/projects/${PROJECT_ID}/drone-missions/${MISSION_ID}/coverage`) {
        // Even if an unexpected server payload accidentally includes W33 PM fields, M19 parser must expose ONLY the 4 M19 contract keys.
        return {
          data: {
            missionId: MISSION_ID,
            legs: [{ legId: LEG1_ID, clipId: CLIP3_ID, state: 'CHECKING', reason: null }],
            missingIntervals: [{ stripId: 'A', fromM: 10, toM: 22 }],
            complete: false,
            aiState: 'NOT_CONNECTED',
            roadCoveredM: 10,
            roadWidthCoveredM: 5,
            pendingStripReviews: [{ reviewId: 'pm-only' }],
          },
          headers: {},
        };
      }
      throw new Error(`unexpected GET ${url}`);
    },
  });

  const attached = await api.attachLegClipM18(PROJECT_ID, MISSION_ID, LEG1_ID, {
    videoFileId: VIDEO_FILE_ID,
    geometryVersion: 'g-22m',
    ifMatch: '"v2"',
    idempotencyKey: 'idem-clip-1',
  });
  assert.equal(attached.acceptedPendingCheck, true);
  assert.equal(attached.data.state, 'CHECKING');
  assert.equal(attached.etag, '"v3"');
  assert.equal(posts[0].url, `/projects/${PROJECT_ID}/drone-missions/${MISSION_ID}/legs/${LEG1_ID}/clips`);
  assert.deepEqual(posts[0].body, {
    videoFileId: VIDEO_FILE_ID,
    geometryVersion: 'g-22m',
  });

  const coverage = await api.getDroneMissionCoverageM19(PROJECT_ID, MISSION_ID);
  assert.deepEqual(Object.keys(coverage).sort(), ['complete', 'legs', 'missingIntervals', 'missionId']);
  assert.equal(coverage.complete, false);
  assert.equal('aiState' in coverage, false);
  assert.equal('roadCoveredM' in coverage, false);
  assert.equal('roadWidthCoveredM' in coverage, false);
  assert.equal('pendingStripReviews' in coverage, false);
});

test('A12 / D-06c1 (GPS_GAP REPLACE_VIDEO) & D-06c2 (16-17m child sub-leg parentLegId) & B6 upload targetId=M16.uploadTargetId', async () => {
  const posts = [];
  const api = loadB6Api({
    post: async (url, body, config) => {
      posts.push({ url, body, headers: config?.headers });
      if (url === '/uploads') {
        return {
          data: {
            id: 'up-1',
            fileId: REPLACEMENT_VIDEO_FILE_ID,
            status: 'PENDING',
            partSizeBytes: 8388608,
            expiresAt: '2026-12-31T00:00:00Z',
            version: 'u1',
          },
          headers: {},
        };
      }
      return {
        status: 202,
        data: { clipId: 'clip-new', legId: url.includes(SUBLEG_ID) ? SUBLEG_ID : LEG3_ID, state: 'CHECKING', version: 'v4' },
        headers: { etag: '"v4"' },
      };
    },
  });

  // B6 M25 upload uses targetId = M16.uploadTargetId for the original MP4.
  const session = await api.createB6MissionUploadSessionM25(
    {
      purpose: 'SURVEY_VIDEO',
      projectId: PROJECT_ID,
      uploadTargetId: MISSION_ID,
      fileName: 'KD-V-03-DJI_0166-5.mp4',
      mediaType: 'video/mp4',
      sizeBytes: 1024,
      checksumSha256: 'a'.repeat(64),
    },
    'idem-upload-mp4-1',
  );
  assert.equal(session.fileId, REPLACEMENT_VIDEO_FILE_ID);
  assert.equal(posts[0].body.targetId, MISSION_ID);
  assert.equal(posts[0].body.purpose, 'SURVEY_VIDEO');

  // D-06c1: GPS_GAP -> REPLACE_VIDEO associates a new video file with the current clip.
  await api.attachLegClipM18(PROJECT_ID, MISSION_ID, LEG3_ID, {
    videoFileId: REPLACEMENT_VIDEO_FILE_ID,
    replacesClipId: CLIP3_ID,
    geometryVersion: 'g-22m',
    ifMatch: '"v3"',
    idempotencyKey: 'idem-replace-video',
  });
  assert.equal(posts[1].body.videoFileId, REPLACEMENT_VIDEO_FILE_ID);
  assert.equal(posts[1].body.telemetryFileId, undefined);
  assert.equal(posts[1].body.replacesClipId, CLIP3_ID);

  // D-06c2: 16-17m missing interval -> child sub-leg with parentLegId = LEG3_ID.
  const childLegs = api.findChildSubLegs(
    [
      { legId: LEG3_ID, fromM: 15, toM: 19, stripId: 'A', parentLegId: null },
      { legId: SUBLEG_ID, fromM: 16, toM: 17, stripId: 'A', parentLegId: LEG3_ID },
    ],
    LEG3_ID,
  );
  assert.equal(childLegs.length, 1);
  assert.equal(childLegs[0].legId, SUBLEG_ID);
  assert.equal(childLegs[0].fromM, 16);
  assert.equal(childLegs[0].toM, 17);

  await api.attachLegClipM18(PROJECT_ID, MISSION_ID, SUBLEG_ID, {
    videoFileId: VIDEO_FILE_ID,
    geometryVersion: 'g-22m',
    ifMatch: '"v4"',
    idempotencyKey: 'idem-subleg-16-17',
  });
  assert.equal(posts[2].url, `/projects/${PROJECT_ID}/drone-missions/${MISSION_ID}/legs/${SUBLEG_ID}/clips`);
});

test('Drone UI static invariants: zero CrewMotion cross-role import, zero accessPoint/Điểm tiếp cận UI, zero Ionicons/Bản mẫu, profile uses profileApi and hides UUID', () => {
  const root = process.cwd();
  const droneScreenDir = path.join(root, 'app', '(drone)');
  const droneFiles = fs.readdirSync(droneScreenDir).filter((f) => f.endsWith('.tsx'));

  for (const file of droneFiles) {
    const content = fs.readFileSync(path.join(droneScreenDir, file), 'utf8');
    assert.doesNotMatch(content, /CrewMotion/, `${file} must not import CrewMotion`);
    assert.doesNotMatch(content, /accessPoint/, `${file} must not reference accessPoint`);
    assert.doesNotMatch(content, /Điểm tiếp cận/i, `${file} must not render Điểm tiếp cận`);
    assert.doesNotMatch(content, /Ionicons/, `${file} must not import Ionicons`);
    assert.doesNotMatch(content, /Bản mẫu/, `${file} must not contain Bản mẫu`);
  }

  const droneComponentDir = path.join(root, 'src', 'components', 'drone');
  for (const file of fs.readdirSync(droneComponentDir).filter(file => file.endsWith('.tsx'))) {
    const source = fs.readFileSync(path.join(droneComponentDir, file), 'utf8');
    assert.doesNotMatch(source, /CrewMotion/, `${file} must not import CrewMotion`);
  }

  const profileSource = fs.readFileSync(path.join(droneScreenDir, 'profile.tsx'), 'utf8');
  assert.match(profileSource, /saveMyProfileSequential/, 'Drone profile must wire shared saveMyProfileSequential');
  assert.doesNotMatch(profileSource, /Mã người dùng/, 'Drone profile must hide Mã người dùng UUID');
});
