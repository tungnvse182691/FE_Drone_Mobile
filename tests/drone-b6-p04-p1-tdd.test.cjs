'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { deferred, harness, screen } = require('./helpers/roadfe-screen.cjs');
const { withTestFixture } = require('./helpers/test-fixture.cjs');
const { originalMp4Bytes } = require('./helpers/drone-b6-original-mp4.cjs');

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

function writableM16({ legId = LEG1_ID, parentLegId, geometryVersion = 'g-1', etag = '"v1"', replacesClipId } = {}) {
  const action = replacesClipId ? 'REPLACE_VIDEO' : parentLegId ? 'PARTIAL_REFILM' : null;
  return {
    etag,
    data: {
      missionId: M1, state: 'IN_PROGRESS', uploadTargetId: UPLOAD_TARGET_ID,
      route: { geometryVersion }, legs: [{ legId, parentLegId }],
      clips: replacesClipId ? [{ legId, clipId: replacesClipId, state: 'SUPPLEMENT_REQUIRED' }] : [],
      supplements: action ? [{ legId, action, replacesClipId }] : [],
    },
  };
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
          get contents() { return fileBytesByUri.get(this.uri) ?? originalMp4Bytes(9, 8, 7, 6); }
          get size() { return this.contents.byteLength; }
          open() {
            const bytes = this.contents;
            return {
              offset: 0,
              readBytes(length) {
                const chunk = bytes.slice(this.offset, this.offset + length);
                this.offset += chunk.byteLength;
                return chunk;
              },
              close() {},
            };
          }
          async arrayBuffer() { throw Error('native source must be read in ranges'); }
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

for (const recovery of ['exact replay', 'observed receipt', 'denied read then stale replay', 'source conflict on exact replay']) test(`B6 same-account restart resumes multipart with ${recovery}`, withTestFixture('b6-restart', async fixture => {
  const remoteAccepted = recovery === 'observed receipt';
  const staleReplay = recovery === 'denied read then stale replay';
  const rejectedReplay = recovery === 'source conflict on exact replay';
  const databasePath = path.join(fixture.directory(), 'journal.db');
  const bytes = originalMp4Bytes(0, 17, 42, 255, 127);
  const sourceUri = 'content://fixture/drone.mp4';
  const checksumSha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  const uploadId = '81000000-0000-4000-8000-000000000777';
  const fileId = '82000000-0000-4000-8000-000000000777';
  const missionPath = `/projects/${P1}/drone-missions/${M1}`;
  const clipPath = `${missionPath}/legs/${LEG1_ID}/clips`;
  const calls = [];
  let rejectPartTwo = true;
  let lostAttach = true;
  let multipartComplete = false;
  let showServerClip = false;
  let denyMission = false;

  function launch({ name, etag = '"e1"', recoverPendingClip, sid = 'fixture-session' } = {}) {
    const disk = fixture.openDatabase(databasePath);
    disk.exec('CREATE TABLE IF NOT EXISTS local_draft(id TEXT PRIMARY KEY, kind TEXT, payload TEXT, created_at TEXT, updated_at TEXT)');
    const db = {
      getAllAsync: async (sql, ...values) => disk.prepare(sql).all(...values),
      runAsync: async (sql, ...values) => disk.prepare(sql).run(...values),
    };
    const h = harness({ modules: {
      'react-native': { Platform: { OS: 'android', select: values => values.android ?? values.default }, StyleSheet: { create: value => value } },
      'expo-constants': { __esModule: true, default: { executionEnvironment: 'bare' }, ExecutionEnvironment: { StoreClient: 'storeClient' } },
      '../offline/database': { openDatabase: () => db, initDatabase: async () => {} },
      axios: { __esModule: true, default: { create: () => ({}), isAxiosError: error => error?.isAxiosError === true } },
      'expo/fetch': { fetch: async (url, options) => {
        const part = Number(new URL(url).pathname.slice(1));
        calls.push(['PUT', part, Array.from(options.body)]);
        if (part === 2 && rejectPartTwo) throw Error('storage interrupted');
        return { ok: true, headers: new Headers({ etag: `"part-${part}"` }) };
      } },
    } });
    const session = { id: uploadId, fileId, version: 'AAAAAAA/AQM=', partSizeBytes: 10 };
    h.client.post = async (url, body, config) => {
      calls.push(['POST', url, JSON.parse(JSON.stringify(body)), config.headers]);
      if (url === '/uploads') return { data: { ...session, status: 'UPLOADING' } };
      if (url.endsWith('/part-urls')) return { data: { parts: body.partNumbers.map(partNumber => ({ partNumber, url: `https://storage.invalid/${partNumber}` })) } };
      if (url.endsWith('/complete')) {
        multipartComplete = true;
        return { data: { ...session, status: 'VERIFYING' } };
      }
      if (url === clipPath) {
        if (lostAttach) {
          lostAttach = false;
          throw Object.assign(Error('response lost'), { isAxiosError: true });
        }
        if (staleReplay && calls.filter(call => call[1] === clipPath).length === 2) {
          throw Object.assign(Error('stale write'), { isAxiosError: true, response: { status: 412 } });
        }
        if (rejectedReplay) {
          throw Object.assign(Error('source conflict'), { isAxiosError: true, response: { status: 409, data: { code: 'source_conflict' } } });
        }
        return { status: 202, headers: { etag: '"e2"' }, data: { clipId: CLIP3_ID, legId: LEG1_ID, state: 'VALIDATING', version: 'e2' } };
      }
      throw Error(`unexpected POST ${url}`);
    };
    h.client.get = async (url) => {
      if (url === `/uploads/${uploadId}`) {
        calls.push(['GET', url]);
        return { data: { ...session, status: multipartComplete ? 'VERIFIED' : 'UPLOADING' } };
      }
      if (url === `/files/${fileId}`) return { data: { id: fileId, version: 'fv1', status: 'VERIFIED', mediaType: 'video/mp4', sizeBytes: bytes.length, checksumSha256 } };
      if (url === `${missionPath}/coverage`) return { data: { missionId: M1, legs: showServerClip ? [{ legId: LEG1_ID, clipId: CLIP3_ID, state: 'VALIDATING' }] : [], missingIntervals: [], complete: false } };
      if (url === missionPath) {
        calls.push(['GET', url]);
        if (denyMission) throw Object.assign(Error('read denied'), { isAxiosError: true, response: { status: 403 } });
        return { headers: { etag }, data: { missionId: M1, state: 'IN_PROGRESS', version: 'mv1', uploadTargetId: UPLOAD_TARGET_ID, route: { geometryVersion: 'g-1' }, legs: [{ legId: LEG1_ID }], clips: showServerClip ? [{ legId: LEG1_ID, clipId: CLIP3_ID, videoFileId: fileId, state: 'VALIDATING' }] : [], supplements: [] } };
      }
      throw Error(`unexpected GET ${url}`);
    };
    const current = () => h.getAuth().user?.id === OPERATOR_ID;
    const capture = () => current;
    const s = mountDroneScreen('upload', {
      harness: h,
      params: { mode: 'b6', projectId: P1, missionId: M1, legId: LEG1_ID, uploadTargetId: UPLOAD_TARGET_ID, geometryVersion: 'g-1', etag, recoverPendingClip },
      fileBytesByUri: new Map([[sourceUri, bytes]]),
      pick: async () => {
        assert.ok(name, 'M18 recovery must not require a new file');
        return { canceled: false, assets: [{ uri: sourceUri, name, size: bytes.length, mimeType: 'video/mp4' }] };
      },
      modules: { '../../src/hooks/useOperatorReadScope': { useOperatorReadScope: () => ({ key: 'drone', capture }) } },
    });
    h.changeAuth({ ...h.getAuth(), token: h.jwt(OPERATOR_ID, sid) });
    s.render();
    return { s, disk };
  }

  const first = launch({ name: 'original.mp4' });
  await first.s.flush();
  await first.s.tap('b6-pick-video');
  await first.s.flush();
  await first.s.tap('b6-submit-clip');
  await first.s.flush();
  assert.match(allText(first.s), /bị gián đoạn/);
  assert.equal(calls.filter(call => call[0] === 'PUT' && call[1] === 1).length, 1);
  assert.equal(calls.filter(call => call[1] === clipPath).length, 0);
  first.s.unmount();

  rejectPartTwo = false;
  const second = launch({ name: 'renamed.mp4', sid: 'relogin-1' });
  await second.s.flush();
  await second.s.tap('b6-pick-video');
  await second.s.flush();
  const resumed = second.s.nodes().find(node => node.props?.testID === 'b6-transfer-progress');
  assert.equal(resumed?.props.accessibilityValue.now, Math.floor(10 / bytes.length * 100),
    'Reselecting the same file restores journal ACKs before sending');
  assert.match(allText(second.s), /Đã khôi phục tiến trình tải/);
  assert.doesNotMatch(allText(second.s), /Đang tải video lên/);
  await second.s.tap('b6-submit-clip');
  await second.s.flush();
  assert.match(allText(second.s), /Chưa xác nhận được kết quả gửi/);
  const creates = calls.filter(call => call[1] === '/uploads');
  assert.equal(creates.length, 1);
  assert.equal(creates[0][2].fileName, 'original.mp4');
  assert.equal(calls.filter(call => call[0] === 'PUT' && call[1] === 1).length, 1);
  const complete = calls.find(call => call[1] === `/uploads/${uploadId}/complete`);
  assert.deepEqual(complete[2].parts.map(part => part.partNumber), [1, 2, 3]);
  assert.ok(calls.findIndex(call => call[0] === 'GET' && call[1] === `/uploads/${uploadId}`) < calls.indexOf(complete));
  if (!staleReplay) {
    const freshM16 = calls.findIndex(call => call[0] === 'GET' && call[1] === missionPath);
    assert.ok(freshM16 > calls.indexOf(complete) && freshM16 < calls.findIndex(call => call[1] === clipPath));
  }
  assert.doesNotMatch(second.disk.prepare('SELECT payload FROM local_draft').all().map(row => row.payload).join(''), /content:\/\/|storage\.invalid|signedUrl/i);
  second.s.unmount();

  const putsBeforeRecovery = calls.filter(call => call[0] === 'PUT').length;
  showServerClip = remoteAccepted;
  const third = launch({ etag: '"new-etag"', recoverPendingClip: 'yes', sid: 'relogin-2' });
  await third.s.flush();
  assert.match(allText(third.s), /Kiểm tra lại yêu cầu/);
  assert.equal(calls.filter(call => call[1] === clipPath).length, 1, 'opening recovery never auto-sends');
  if (staleReplay) {
    denyMission = true;
    await third.s.tap('b6-submit-clip');
    await third.s.flush();
    assert.equal(calls.filter(call => call[1] === clipPath).length, 1, 'M16 denial must not issue M18');
    assert.ok(third.disk.prepare('SELECT payload FROM local_draft').all().some(row => JSON.parse(row.payload).state === 'PENDING'));
    denyMission = false;
  }
  await third.s.tap('b6-submit-clip');
  await third.s.flush();
  const attaches = calls.filter(call => call[1] === clipPath);
  assert.equal(attaches.length, remoteAccepted ? 1 : 2);
  if (!remoteAccepted) assert.deepEqual(attaches[1], attaches[0]);
  assert.equal(calls.filter(call => call[0] === 'PUT').length, putsBeforeRecovery, 'recovery never sends the verified bytes again');
  if (rejectedReplay) {
    assert.ok(third.disk.prepare('SELECT payload FROM local_draft').all().some(row => JSON.parse(row.payload).state === 'REJECTED'));
    assert.match(allText(third.s), /Không thể dùng video cho chặng này/);
    assert.doesNotMatch(allText(third.s), /Video đã được sử dụng cho chặng khác|Chọn video khác|Máy chủ đã tiếp nhận clip/);
    const controls = third.s.nodes().map(node => node.props?.testID);
    assert.ok(controls.includes('b6-back-to-mission'));
    assert.ok(!controls.some(id => ['b6-submit-clip', 'b6-pick-video', 'b6-pick-other-video'].includes(id)));
    third.s.unmount();
    return;
  }
  if (staleReplay) {
    assert.ok(third.disk.prepare('SELECT payload FROM local_draft').all().some(row => JSON.parse(row.payload).state === 'REJECTED'));
    third.s.unmount();
    const resumed = launch({ etag: '"new-etag"', recoverPendingClip: 'yes', sid: 'relogin-3' });
    await resumed.s.flush();
    assert.equal(calls.filter(call => call[1] === clipPath).length, 2, '412 and restart must never auto-send');
    await resumed.s.tap('b6-submit-clip');
    await resumed.s.flush();
    const next = calls.filter(call => call[1] === clipPath)[2];
    assert.deepEqual(next[2], attaches[0][2], 'keep the already verified file in the new command');
    assert.equal(next[3]['If-Match'], '"new-etag"');
    assert.notEqual(next[3]['Idempotency-Key'], attaches[0][3]['Idempotency-Key']);
    assert.equal(calls.filter(call => call[1] === '/uploads').length, 1);
    assert.equal(calls.filter(call => call[0] === 'PUT').length, putsBeforeRecovery);
    assert.match(allText(resumed.s), /Máy chủ đã tiếp nhận clip/);
    resumed.s.unmount();
    return;
  }
  assert.match(allText(third.s), /Máy chủ đã tiếp nhận clip/);
  third.s.unmount();
}));

test('P0.4 browser picker sends the selected multipart bytes and retry resumes M28 on the same upload', async () => {
  const bytes = originalMp4Bytes(0, 17, 255, 35, 127);
  const checksum = crypto.createHash('sha256').update(bytes).digest('hex');
  const uploadId = '81000000-0000-4000-8000-000000000777';
  const fileId = '82000000-0000-4000-8000-000000000777';
  const missionPath = `/projects/${P1}/drone-missions/${M1}`;
  const calls = [];
  let uploaded = false;
  let verified = false;
  let metadataStatus = 'VALIDATING';
  let metadataVersion = ' ';
  let sessionMismatch = 'session';
  let attachResponseLost = false;
  const h = harness({ modules: {
    axios: { __esModule: true, default: { create: () => ({}), isAxiosError: error => error?.isAxiosError === true } },
    'expo/fetch': { fetch: async (url, options) => {
    calls.push(['PUT', Number(new URL(url).pathname.slice(1)), Array.from(options.body), options.credentials, options.headers]);
    return { ok: true, headers: new Headers({ etag: 'part-' + new URL(url).pathname.slice(1) }) };
  } } } });
  h.client.post = async (url, body, config) => {
    calls.push(['POST', url, JSON.parse(JSON.stringify(body)), config.headers]);
    if (url === '/uploads') return { data: { id: uploadId, fileId, version: 'uv1', status: 'UPLOADING', partSizeBytes: 10 } };
    if (url === `/uploads/${uploadId}/part-urls`) return { data: { parts: body.partNumbers.map(partNumber => ({ partNumber, url: `https://storage.invalid/${partNumber}` })) } };
    if (url === `/uploads/${uploadId}/complete`) {
      uploaded = true;
      return { data: { id: uploadId, fileId, version: 'uv2', status: 'VERIFYING' } };
    }
    if (url === `${missionPath}/legs/${LEG1_ID}/clips`) {
      assert.ok(verified);
      if (!attachResponseLost) {
        attachResponseLost = true;
        throw Object.assign(new Error('connection interrupted'), { isAxiosError: true });
      }
      return { status: 202, headers: { etag: '"e2"' }, data: { clipId: CLIP3_ID, legId: LEG1_ID, state: 'VALIDATING', version: 'e2' } };
    }
    throw Error(`unexpected POST ${url}`);
  };
  h.client.get = async (url) => {
    calls.push(['GET', url]);
    if (url === `/uploads/${uploadId}`) return { data: {
      id: sessionMismatch === 'session' ? 'foreign-session' : uploadId,
      fileId: sessionMismatch === 'file' ? 'foreign-file' : fileId,
      status: verified ? 'VERIFIED' : uploaded ? 'VERIFYING' : 'UPLOADING', version: 'AAAAAAAAAAI=', partSizeBytes: 10,
    } };
    if (url === `/files/${fileId}`) return { data: { id: fileId, version: metadataVersion, status: metadataStatus, mediaType: 'video/mp4', sizeBytes: bytes.length, checksumSha256: checksum } };
    if (url === `${missionPath}/coverage`) return { data: { missionId: M1, legs: [], missingIntervals: [], complete: false } };
    if (url === missionPath) return { headers: { etag: '"e1"' }, data: { missionId: M1, state: 'IN_PROGRESS', version: 'payload-version', uploadTargetId: UPLOAD_TARGET_ID, route: { geometryVersion: 'g-1' }, legs: [{ legId: LEG1_ID }], clips: [], missingLegIds: [LEG1_ID], supplements: [] } };
    throw Error(`unexpected GET ${url}`);
  };
  const file = new File([bytes], 'clip.mp4', { type: 'video/mp4' });
  const s = mountDroneScreen('upload', {
    harness: h,
    params: { mode: 'b6', projectId: P1, missionId: M1, legId: LEG1_ID, uploadTargetId: UPLOAD_TARGET_ID, geometryVersion: 'g-1', etag: '"e1"' },
    pick: async () => ({ canceled: false, assets: [{ uri: 'blob:https://app.invalid/selected', name: file.name, file, size: file.size, mimeType: file.type }] }),
    modules: {
      'expo-file-system': { File: class { constructor() { throw Error('native cannot read a browser blob URL'); } } },
      '../../src/hooks/useOperatorReadScope': { useOperatorReadScope: () => ({ key: 'drone', capture: () => () => h.getAuth().user?.id === OPERATOR_ID }) },
    },
  });
  s.render();
  await s.tap('b6-pick-video');
  await s.flush();
  assert.match(allText(s), /clip\.mp4/);
  await s.tap('b6-submit-clip');
  await s.flush();
  assert.equal(calls.filter(c => c[1] === `${missionPath}/legs/${LEG1_ID}/clips`).length, 0);
  assert.match(allText(s), /không khớp/);
  sessionMismatch = 'file';
  await s.tap('b6-submit-clip');
  await s.flush();
  assert.match(allText(s), /không khớp/);
  sessionMismatch = null;
  const m28Reads = calls.filter(c => c[0] === 'GET' && c[1] === `/uploads/${uploadId}`).length;
  await s.tap('b6-submit-clip');
  await s.flush();
  assert.match(allText(s), /chưa xác minh/);
  assert.equal(calls.filter(c => c[0] === 'GET' && c[1] === `/uploads/${uploadId}`).length, m28Reads + 2);
  verified = true;
  await s.tap('b6-submit-clip');
  await s.flush();
  assert.equal(calls.filter(c => c[1] === `${missionPath}/legs/${LEG1_ID}/clips`).length, 0);
  metadataStatus = 'VERIFIED';
  await s.tap('b6-submit-clip');
  await s.flush();
  assert.match(allText(s), /không khớp/);
  assert.equal(calls.filter(c => c[1] === `${missionPath}/legs/${LEG1_ID}/clips`).length, 0);
  metadataVersion = 'fv1';
  await s.tap('b6-submit-clip');
  await s.flush();
  assert.match(allText(s), /Chưa xác nhận được kết quả gửi/);
  assert.equal(s.nodes().some(n => n.props?.testID === 'b6-pick-video'), false);
  await s.tap('b6-submit-clip');
  await s.flush();
  const attached = calls.filter(c => c[1] === `${missionPath}/legs/${LEG1_ID}/clips`);
  assert.equal(attached.length, 2);
  assert.deepEqual(attached[1], attached[0], 'Uncertain M18 replays its exact body and headers');
  assert.ok(calls.some(c => c[0] === 'GET' && c[1] === missionPath));
  assert.match(allText(s), /Chờ kết quả kiểm tra độ phủ/);
  assert.doesNotMatch(allText(s), /Còn 0 khoảng thiếu/);
  assert.equal(s.nodes().some(n => n.props?.testID === 'b6-submit-clip'), false);
  const beforeCoverage = calls.filter(c => c[1] === `${missionPath}/coverage`).length;
  await s.tap('b6-refresh-coverage');
  await s.flush();
  assert.equal(calls.filter(c => c[1] === `${missionPath}/coverage`).length, beforeCoverage + 1);
  assert.equal(calls.filter(c => c[1] === `${missionPath}/legs/${LEG1_ID}/clips`).length, 2);

  const m25 = calls.filter(c => c[0] === 'POST' && c[1] === '/uploads');
  assert.equal(m25.length, 1);
  assert.ok(calls.filter(c => c[0] === 'POST').every(c => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(c[3]['Idempotency-Key'])));
  assert.equal(m25[0][2].targetId, UPLOAD_TARGET_ID);
  assert.equal(m25[0][2].sizeBytes, bytes.length);
  assert.equal(m25[0][2].checksumSha256, checksum);
  const puts = calls.filter(c => c[0] === 'PUT');
  assert.deepEqual(puts.map(c => c[1]), [1, 2, 3]);
  assert.deepEqual(puts.flatMap(c => c[2]), Array.from(bytes));
  assert.ok(puts.every(c => c[3] === 'omit'));
  assert.ok(calls.filter(c => c[0] === 'PUT').every(c => Object.keys(c[4]).every(k => k.toLowerCase() !== 'authorization')));
  assert.equal(calls.filter(c => c[1] === `/uploads/${uploadId}/complete`).length, 1);
  const attach = calls.find(c => c[1] === `${missionPath}/legs/${LEG1_ID}/clips`);
  assert.equal(attach[2].videoFileId, fileId);
  assert.equal(attach[3]['If-Match'], '"e1"');
  assert.ok(calls.findIndex(c => c[1] === `/files/${fileId}`) < calls.indexOf(attach));
  assert.ok(calls.findIndex(c => c[1] === `${missionPath}/coverage`) > calls.indexOf(attach));
  assert.match(allText(s), /Máy chủ đã tiếp nhận clip/);
  s.unmount();
});

test('P0.4 M16 JSON version by itself does not authorize a clip write', async () => {
  const posts = [];
  const s = mountDroneScreen('upload', {
    params: { mode: 'b6', projectId: P1, missionId: M1, legId: LEG1_ID },
    pick: async () => ({ canceled: false, assets: [{ uri: 'file:///clip.mp4', name: 'clip.mp4', mimeType: 'video/mp4' }] }),
  });
  s.h.client.get = async () => ({ headers: {}, data: { missionId: M1, state: 'IN_PROGRESS', version: 'data-only-version', uploadTargetId: UPLOAD_TARGET_ID, route: { geometryVersion: 'g-1' }, legs: [{ legId: LEG1_ID }], clips: [], missingLegIds: [LEG1_ID], supplements: [] } });
  s.h.client.post = async (...args) => { posts.push(args); throw Error('unexpected write'); };
  s.render();
  await s.tap('b6-pick-video');
  await s.flush();
  await s.tap('b6-submit-clip');
  await s.flush();
  assert.equal(posts.length, 0);
  assert.ok(s.nodes().some(n => n.props?.testID === 'b6-reload-mission'));
  s.unmount();
});

test('P0.4 detail exposes upload only for eligible legs and uses the M19 current clip reference', async () => {
  for (const state of ['OFFERED', 'CANCELLED', 'COMPLETED', 'IN_PROGRESS']) {
    const s = mountDroneScreen('request-detail', {
      params: { mode: 'b6', projectId: P1, missionId: M1 },
      modules: {
        '../../src/api/droneB6Api': {
          getDroneMissionDetailM16: async () => ({ etag: '', data: {
            missionId: M1, state, version: 'body-version', uploadTargetId: UPLOAD_TARGET_ID,
            route: { routeId: ROUTE_ID, geometryVersion: 'g-1', centerline: [], sections: [] },
            legs: [LEG1_ID, LEG2_ID, LEG3_ID].map((legId, i) => ({ legId, stripId: 'A', fromM: i * 10, toM: i * 10 + 10 })),
            clips: [{ legId: LEG1_ID, clipId: 'verified-clip', state: 'VERIFIED' }, { legId: LEG2_ID, clipId: CLIP3_ID, state: 'SUPPLEMENT_REQUIRED' }],
            missingLegIds: [LEG2_ID, LEG3_ID],
            supplements: [{ legId: LEG2_ID, action: 'REPLACE_TELEMETRY', reason: 'GPS thiếu', replacesClipId: CLIP3_ID }],
          } }),
          listEligibleDronesM32: async () => ({ items: [] }),
          getDroneMissionCoverageM19: async () => ({ missionId: M1, missingIntervals: [], complete: false, legs: [{ legId: LEG2_ID, clipId: CLIP3_ID, state: 'SUPPLEMENT_REQUIRED', reason: 'NO_SUBTITLE_STREAM' }] }),
        },
      },
    });
    s.render();
    await s.flush();
    const buttons = s.nodes().filter(n => n.props?.testID?.startsWith('b6-attach-leg-'));
    assert.deepEqual(buttons.map(n => n.props.testID), state === 'IN_PROGRESS' ? [`b6-attach-leg-${LEG2_ID}`, `b6-attach-leg-${LEG3_ID}`] : []);
    if (state === 'IN_PROGRESS') {
      await s.tap(`b6-attach-leg-${LEG2_ID}`);
      const { params } = s.nav.at(-1);
      assert.equal(params.etag, '');
      assert.equal(params.replacesClipId, CLIP3_ID);
      assert.equal(params.existingVideoFileId, undefined);
      assert.equal(params.supplementAction, 'REPLACE_VIDEO');
    }
    s.unmount();
  }
});

test('P1 Home reads later M15 pages and counts only missions due today in today’s progress', async () => {
  const cursors = [];
  const now = new Date();
  const future = new Date(now);
  future.setDate(future.getDate() + 3);
  const s = mountDroneScreen('home', {
    modules: { '../../src/api/droneB6Api': {
      droneB6MissionKey: (projectId, missionId) => `${projectId}:${missionId}`,
      listDroneMissionsM15: async cursor => {
        cursors.push(cursor);
        return cursor === 'second-page'
          ? { items: [{ projectId: P1, missionId: M2, routeName: 'Tuyến đến hạn hôm nay', state: 'IN_PROGRESS', dueAt: new Date().toISOString(), legs: [] }], nextCursor: null }
          : { items: [{ projectId: P1, missionId: M1, routeName: 'Tuyến có hạn trong tương lai', state: 'ACCEPTED', dueAt: future.toISOString(), firstSubmittedAt: now.toISOString(), legs: [] }], nextCursor: 'second-page' };
      },
    } },
  });
  s.render();
  await s.flush();
  assert.deepEqual(cursors, [null, 'second-page']);
  assert.ok(s.nodes().some(node => node.props?.accessibilityLabel === '0/1 chuyến đến hạn đã nộp clip'));
  s.unmount();
});

test('P0.4-1 Upload B6 removes manual ID TextInputs and uploads 4 distinct legs via real file picker -> M25-M29 -> M18 (real ETag) -> M19', async () => {
  const legs = [
    { legId: LEG1_ID, videoName: 'leg1.mp4', bytes: originalMp4Bytes(1, 1, 1, 1), etag: '"e1"', nextEtag: '"e2"', fileId: '81000000-0000-4000-8000-000000000001' },
    { legId: LEG2_ID, videoName: 'leg2.mp4', bytes: originalMp4Bytes(2, 2, 2, 2), etag: '"e2"', nextEtag: '"e3"', fileId: '81000000-0000-4000-8000-000000000002' },
    { legId: LEG3_ID, videoName: 'leg3.mp4', bytes: originalMp4Bytes(3, 3, 3, 3), etag: '"e3"', nextEtag: '"e4"', fileId: '81000000-0000-4000-8000-000000000003' },
    { legId: LEG4_ID, videoName: 'leg4.mp4', bytes: originalMp4Bytes(4, 4, 4, 4), etag: '"e4"', nextEtag: '"e5"', fileId: '81000000-0000-4000-8000-000000000004' },
  ];

  const uploads = [];
  const attaches = [];
  let m19Reads = 0;

  for (const leg of legs) {
    const fileBytesByUri = new Map();
    const videoUri = `file:///sdcard/${leg.videoName}`;
    fileBytesByUri.set(videoUri, leg.bytes);
    const s = mountDroneScreen('upload', {
      fileBytesByUri,
      pick: async () => ({ canceled: false, assets: [{ uri: videoUri, name: leg.videoName, mimeType: 'video/mp4' }] }),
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
              fileId: leg.fileId,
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
          getDroneMissionDetailM16: async () => writableM16({ legId: leg.legId, geometryVersion: 'g-9km-v1', etag: leg.etag }),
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

    assert.equal(s.nodes().find(n => n.props?.testID === 'b6-pick-telemetry'), undefined);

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
  assert.equal(attaches[1].input.telemetryFileId, undefined);
  assert.equal(m19Reads, 4);

  // Verify real SHA-256 of picked bytes was passed to M25-M29
  const expectedSha256 = crypto.createHash('sha256').update(legs[0].bytes).digest('hex');
  assert.equal(uploads[0].input.checksumSha256, expectedSha256);
  assert.equal(uploads[0].input.uploadTargetId, UPLOAD_TARGET_ID);
});

test('P0.4-2 Missing ETag reloads M16 before M18 and NEVER fabricates "v1"', async () => {
  const m16Calls = [];
  const attaches = [];
  const fileBytesByUri = new Map([['file:///sdcard/vid.mp4', originalMp4Bytes(65, 66, 67)]]);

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
              route: { routeId: ROUTE_ID, geometryVersion: 'g-9km-v1', centerline: [], sections: [], warrantyEndsAt: '2026-12-31T00:00:00Z' },
              legs: [{ legId: LEG1_ID, stripId: 'A', fromM: 0, toM: 10 }],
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
        getDroneMissionCoverageM19: async () => ({ missionId: M1, legs: [{ legId: LEG1_ID, stripId: 'A', fromM: 0, toM: 10 }], missingIntervals: [], complete: false }),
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

  assert.equal(m16Calls.length, 2, 'Read M16 for missing context and once more after verification');
  assert.equal(attaches.length, 1);
  assert.equal(attaches[0].ifMatch, '"real-etag-v7"', 'Must send real ETag from M16, NEVER fabricated "v1"');
  assert.notEqual(attaches[0].ifMatch, '"v1"');
  assertNoTechnicalUiLeaks(s, 'Missing ETag reload');
  s.unmount();
});

test('P0.4-3 Interrupted upload keeps picked file and succeeds on retry without re-picking', async () => {
  let uploadAttempts = 0;
  let attachCalls = 0;
  const fileBytesByUri = new Map([['file:///sdcard/retry.mp4', originalMp4Bytes(10, 20, 30)]]);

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
        getDroneMissionDetailM16: async () => writableM16({ geometryVersion: 'g-9km-v1', etag: '"e1"' }),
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
  const fileBytesByUri = new Map([['file:///sdcard/pending.mp4', originalMp4Bytes(5, 6, 7)]]);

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
  const fileBytesByUri = new Map([['file:///sdcard/conflict.mp4', originalMp4Bytes(7, 8, 9)]]);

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
              route: { routeId: ROUTE_ID, geometryVersion: 'g-9km-v1', centerline: [], sections: [], warrantyEndsAt: '2026-12-31T00:00:00Z' },
              legs: [{ legId: LEG1_ID, stripId: 'A', fromM: 0, toM: 10 }],
              missingLegIds: [],
              clips: [],
              supplements: [],
            },
            etag: m16Reloads === 1 ? '"after-m29"' : '"fresh-etag-v9"',
          };
        },
        getDroneMissionCoverageM19: async () => ({ missionId: M1, legs: [{ legId: LEG1_ID, stripId: 'A', fromM: 0, toM: 10 }], missingIntervals: [], complete: false }),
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
  assert.equal(attaches[0].ifMatch, '"after-m29"');
  assert.equal(m16Reloads, 2, 'Read M16 after upload and recheck after 412');

  // Second submit uses fresh ETag & geometryVersion without re-uploading already verified video
  await s.tap('b6-submit-clip');
  await s.flush();
  assert.equal(uploadCalls, 1, 'Verified video fileId should be reused after 412 reload');
  assert.equal(attaches.length, 2);
  assert.equal(attaches[1].ifMatch, '"fresh-etag-v9"');
  assert.equal(attaches[1].geometryVersion, 'g-9km-v1');
  assertNoTechnicalUiLeaks(s, '412 reload and retry');
  s.unmount();
});

for (const changed of ['geometry', 'target', 'leg', 'replacement', 'permission']) test(`B6 M16 ${changed} change after verification retains video and blocks M18`, async () => {
  let uploads = 0;
  let attaches = 0;
  const s = mountDroneScreen('upload', {
    params: { mode: 'b6', projectId: P1, missionId: M1, legId: LEG1_ID, uploadTargetId: UPLOAD_TARGET_ID, geometryVersion: 'g-1', etag: '"e1"' },
    pick: async () => ({ canceled: false, assets: [{ uri: 'file:///clip.mp4', name: 'clip.mp4' }] }),
    modules: {
      '../../src/api/droneB6Api': {
        uploadB6MissionFileM25ToM29: async () => { uploads++; return { fileId: '82000000-0000-4000-8000-000000000777' }; },
        attachLegClipM18: async () => { attaches++; throw new Error('changed'); },
        classifyDroneB6WriteError: () => ({ kind: 'PRECONDITION_FAILED' }),
        getDroneMissionDetailM16: async () => {
          if (changed === 'permission') throw Object.assign(Error('read denied'), { response: { status: 403 } });
          const detail = writableM16({
            etag: '"e2"',
            geometryVersion: changed === 'geometry' ? 'g-2' : 'g-1',
            legId: changed === 'leg' ? LEG2_ID : LEG1_ID,
            replacesClipId: changed === 'replacement' ? CLIP3_ID : undefined,
          });
          if (changed === 'target') detail.data.uploadTargetId = M2;
          return detail;
        },
      },
    },
  });
  s.render();
  await s.tap('b6-pick-video');
  await s.flush();
  await s.tap('b6-submit-clip');
  await s.flush();
  assert.match(allText(s), /clip\.mp4/);
  assert.match(allText(s), changed === 'permission' ? /Tải lại chuyến bay/ : /Quay lại chi tiết chuyến bay/);
  assert.equal(s.nodes().some(n => n.props?.testID === 'b6-submit-clip'), false);
  assert.ok(s.nodes().some(n => n.props?.testID === (changed === 'permission' ? 'b6-reload-mission' : 'b6-back-to-mission')));
  assert.equal(uploads, 1);
  assert.equal(attaches, 0);
  s.unmount();
});

for (const scenario of [
  { name: 'duplicate source', code: 'source_conflict', title: 'Video đã được sử dụng cho chặng khác', action: 'Chọn video khác' },
  { name: 'replacement source conflict', code: 'source_conflict', replacesClipId: CLIP3_ID, title: 'Không thể dùng video cho chặng này', action: 'Mở chi tiết chuyến bay' },
  { name: 'stale clip', code: 'stale_clip', replacesClipId: CLIP3_ID, title: 'Cần kiểm tra clip hiện hành', action: 'Mở chi tiết chuyến bay' },
  { name: 'changed geometry', code: 'geometry_changed', title: 'Tuyến bay đã thay đổi', action: 'Cập nhật tuyến bay' },
  { name: 'denied M18', code: 'access_forbidden', status: 403, title: 'Cần kiểm tra lại', action: 'Tải lại chuyến bay' },
  { name: 'denied before choosing again', code: 'source_conflict', beforePick: 'denied', title: 'Video đã được sử dụng cho chặng khác', action: 'Chọn video khác' },
  { name: 'session changes while checking before choosing again', code: 'source_conflict', beforePick: 'switch', title: 'Video đã được sử dụng cho chặng khác', action: 'Chọn video khác' },
]) test(`B6 M18 ${scenario.name} protects the verified upload and shows the correct next action`, async () => {
  const { code, status = 409, replacesClipId, beforePick, title, action } = scenario;
  const firstBytes = originalMp4Bytes(1, 2, 3);
  const fileBytesByUri = new Map([
    ['file:///first.mp4', firstBytes], ['file:///renamed.mp4', firstBytes],
    ['file:///different.mp4', originalMp4Bytes(4, 5, 6)],
  ]);
  const uploads = [], attachments = [], navigation = [];
  let picks = 0, missionReads = 0, coverageReads = 0;
  const checkStarted = deferred(), checkResult = deferred();
  const harnessModules = {
    axios: { __esModule: true, default: { create: () => ({}), isAxiosError: error => error?.isAxiosError === true } },
  };
  const h = harness({ modules: harnessModules });
  const missionPath = `/projects/${P1}/drone-missions/${M1}`;
  const clipPath = `${missionPath}/legs/${LEG1_ID}/clips`;
  const mission = writableM16({ replacesClipId });
  const m16Response = { headers: { etag: mission.etag }, data: mission.data };
  h.client.get = async url => {
    if (url === `${missionPath}/coverage`) {
      coverageReads++;
      return { data: { missionId: M1, legs: [], missingIntervals: [], complete: false } };
    }
    assert.equal(url, missionPath);
    if (++missionReads > 1 && beforePick === 'denied') {
      throw Object.assign(Error('forbidden'), { response: { status: 403 } });
    }
    if (missionReads > 1 && beforePick === 'switch') {
      checkStarted.resolve();
      return checkResult.promise;
    }
    return m16Response;
  };
  h.client.post = async (url, body, config) => {
    assert.equal(url, clipPath);
    attachments.push({ body, headers: config.headers });
    if (attachments.length === 1) {
      throw Object.assign(Error(code), { isAxiosError: true, response: { status, data: { code, detail: code } } });
    }
    return { status: 202, headers: {}, data: { clipId: CLIP3_ID, legId: LEG1_ID, state: 'VALIDATING' } };
  };
  const params = {
    projectId: P1, missionId: M1, legId: LEG1_ID, uploadTargetId: UPLOAD_TARGET_ID,
    geometryVersion: 'g-1', etag: '"v1"', replacesClipId,
    supplementAction: replacesClipId ? 'REPLACE_VIDEO' : undefined,
  };
  const s = mountDroneScreen('upload', {
    harness: h, params, fileBytesByUri,
    moduleFactories: {
      '../../src/hooks/useOperatorReadScope': ({ react }) => {
        harnessModules.react = react;
        return h.load('src/hooks/useOperatorReadScope.ts');
      },
    },
    pick: async () => {
      const name = ['first.mp4', null, 'renamed.mp4', 'different.mp4', 'first.mp4'][picks++];
      return name ? { canceled: false, assets: [{ name, uri: `file:///${name}` }] } : { canceled: true };
    },
    modules: {
      'expo-router': {
        useRouter: () => ({ canGoBack: () => false, replace: value => navigation.push(value) }),
        useLocalSearchParams: () => params, useFocusEffect: () => {},
      },
      '../../src/api/droneB6Api': {
        uploadB6MissionFileM25ToM29: async (input, { onProgress }) => {
          uploads.push(input.checksumSha256);
          onProgress({ phase: 'VERIFY', acknowledgedBytes: input.source.sizeBytes });
          return { fileId: uploads.length === 1 ? M2 : M3 };
        },
      },
    },
  });
  const control = id => s.nodes().find(node => node.props?.testID === id);
  const alternative = () => control('b6-pick-other-video');
  try {
    s.render();
    await s.flush();
    await s.tap('b6-pick-video');
    await s.flush();
    await s.tap('b6-submit-clip');
    await s.flush();
    assert.ok(allText(s).includes(title));
    assert.match(allText(s), /100%/);
    assert.doesNotMatch(allText(s), /Máy chủ đã tiếp nhận clip|source_conflict|geometry_changed|stale_clip|access_forbidden/);
    assert.equal(coverageReads, 0);
    assert.equal(attachments.length, 1);
    assert.equal(attachments[0].body.replacesClipId, replacesClipId);
    assert.equal(control('b6-submit-clip'), undefined);
    assert.equal(control('b6-pick-video'), undefined);
    if (action !== 'Chọn video khác') {
      assert.equal(alternative(), undefined);
      const next = control(status === 403 ? 'b6-reload-mission' : 'b6-back-to-mission');
      assert.equal(next?.props.accessibilityLabel, action);
      if (status !== 403) {
        await s.tap('b6-back-to-mission');
        assert.equal(navigation[0]?.pathname, '/(drone)/request-detail');
        assert.equal(navigation[0]?.params.missionId, M1);
      }
      return;
    }
    assert.equal(alternative()?.props.accessibilityLabel, action);
    await s.tap('b6-pick-other-video');
    if (beforePick === 'switch') {
      await checkStarted.promise;
      h.login('DRONE_OPERATOR', M3);
      checkResult.resolve(m16Response);
    }
    await s.flush();
    assert.equal(attachments.length, 1);
    assert.equal(uploads.length, 1);
    assert.equal(control('b6-submit-clip'), undefined);
    if (beforePick) {
      assert.equal(picks, 1, 'M16 denied or stale scope must not open the picker');
      assert.equal(alternative(), undefined);
      if (beforePick === 'denied') assert.ok(control('b6-reload-mission'));
      else assert.ok(!allText(s).includes(title));
      return;
    }
    assert.equal(picks, 2, 'cancel returns to the same rejection');
    assert.ok(allText(s).includes(title));
    await s.tap('b6-pick-other-video');
    await s.flush();
    assert.match(allText(s), /trùng nội dung/);
    assert.ok(allText(s).includes(title));
    assert.equal(control('b6-submit-clip'), undefined);
    await s.tap('b6-pick-other-video');
    await s.flush();
    assert.match(allText(s), /different\.mp4/);
    assert.equal(attachments.length, 1, 'choosing the new file must not automatically dispatch M18');
    assert.equal(uploads.length, 1, 'choosing the new file must not automatically send bytes');
    await s.tap('b6-pick-video');
    await s.flush();
    assert.match(allText(s), /trùng nội dung/);
    assert.match(allText(s), /different\.mp4/, 'reselecting the rejected bytes preserves the valid new selection');
    await s.tap('b6-submit-clip');
    await s.flush();
    assert.equal(uploads.length, 2);
    assert.notEqual(uploads[0], uploads[1]);
    assert.equal(attachments.length, 2);
    assert.equal(attachments[1].body.videoFileId, M3);
    assert.notEqual(attachments[0].headers['Idempotency-Key'], attachments[1].headers['Idempotency-Key']);
    assert.match(allText(s), /Máy chủ đã tiếp nhận clip/);
  } finally {
    checkResult.resolve(m16Response);
    s.unmount();
  }
});

test('P0.4-6 Child sub-leg supplement attaches only to sub-leg via picker', async () => {
  const attaches = [];
  const fileBytesByUri = new Map([['file:///sdcard/subleg.mp4', originalMp4Bytes(11, 22, 33)]]);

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
      supplementAction: 'PARTIAL_REFILM',
    },
    modules: {
      '../../src/api/droneB6Api': {
        getDroneMissionDetailM16: async () => writableM16({ legId: SUBLEG_ID, parentLegId: LEG3_ID, geometryVersion: 'g-22m-v1', etag: '"v4"' }),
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

test('P0.4-7 a legacy replacement route picks the original MP4 and attaches it to the same leg', async () => {
  const uploads = [];
  const attaches = [];
  const REPLACEMENT_VIDEO_ID = '82000000-0000-4000-8000-000000000077';
  const fileBytesByUri = new Map([['file:///sdcard/fix.mp4', originalMp4Bytes(49, 10, 48, 48)]]);

  const s = mountDroneScreen('upload', {
    fileBytesByUri,
    pick: async () => ({
      canceled: false,
      assets: [{ uri: 'file:///sdcard/fix.mp4', name: 'fix.mp4', size: 4, mimeType: 'video/mp4' }],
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
    },
    modules: {
      '../../src/api/droneB6Api': {
        getDroneMissionDetailM16: async () => writableM16({ legId: LEG3_ID, geometryVersion: 'g-22m-v1', etag: '"v3"', replacesClipId: CLIP3_ID }),
        uploadB6MissionFileM25ToM29: async (input) => {
          uploads.push(input);
          return { uploadId: 'up-tel', fileId: REPLACEMENT_VIDEO_ID, version: 'f2' };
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
  assert.ok(s.nodes().find((n) => n.props?.testID === 'b6-pick-video'));
  assert.equal(s.nodes().find((n) => n.props?.testID === 'b6-pick-telemetry'), undefined);

  await s.tap('b6-pick-video');
  await s.flush();
  await s.tap('b6-submit-clip');
  await s.flush();

  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].purpose, 'SURVEY_VIDEO');
  assert.equal(attaches.length, 1);
  assert.equal(attaches[0].legId, LEG3_ID);
  assert.equal(attaches[0].input.videoFileId, REPLACEMENT_VIDEO_ID);
  assert.equal(attaches[0].input.telemetryFileId, undefined);
  assert.equal(attaches[0].input.replacesClipId, CLIP3_ID);
  assertNoTechnicalUiLeaks(s, 'REPLACE_TELEMETRY picker');
  s.unmount();
});

test('B6 upload shows ACKs through pause, resume, verification, and attach', async () => {
  const selected = deferred();
  const firstAck = deferred();
  const verification = deferred();
  const attachment = deferred();
  const accepted = deferred();
  const bytes = originalMp4Bytes(1, 2, 3);
  let attempts = 0;
  const s = mountDroneScreen('upload', {
    params: { projectId: P1, missionId: M1, legId: LEG1_ID, uploadTargetId: UPLOAD_TARGET_ID, geometryVersion: 'g-1', etag: '"v1"', stripDisplay: 'RIGHT_LANE' },
    fileBytesByUri: new Map([['file:///clip.mp4', bytes]]),
    pick: () => selected.promise,
    modules: {
      '../../src/api/droneB6Api': {
        getDroneMissionDetailM16: async () => writableM16(),
        uploadB6MissionFileM25ToM29: async (_input, options) => {
          const report = (phase, acknowledgedBytes, sendingParts = []) => options.onProgress({
            phase, acknowledgedBytes, newlyAcknowledgedBytes: 0, elapsedMs: 1,
            acknowledgedParts: acknowledgedBytes === bytes.length ? 2 : Math.sign(acknowledgedBytes), totalParts: 2,
            sendingParts,
          });
          if (++attempts === 1) {
            report('TRANSFER', 0, [{ partNumber: 1, sizeBytes: 10 }]);
            await firstAck.promise;
            report('TRANSFER', 10, [{ partNumber: 2, sizeBytes: bytes.length - 10 }]);
            await new Promise(resolve => options.signal.addEventListener('abort', resolve, { once: true }));
            throw Error('b6_upload_paused');
          }
          report('TRANSFER', 10);
          await verification.promise;
          report('VERIFY', bytes.length);
          await attachment.promise;
          return { fileId: '82000000-0000-4000-8000-000000000077' };
        },
        attachLegClipM18: () => accepted.promise,
        getDroneMissionCoverageM19: async () => ({ missionId: M1, legs: [], missingIntervals: [], complete: false }),
        classifyDroneB6WriteError: () => ({ kind: 'UNKNOWN_OUTCOME' }),
      },
    },
  });
  const hasControl = id => s.nodes().some(node => node.props?.testID === id);
  const progress = () => s.nodes().find(node => node.props?.testID === 'b6-transfer-progress')?.props.accessibilityValue.now;
  const acknowledgedPercent = Math.floor(10 / bytes.length * 100);
  const countSpinners = () => s.nodes().filter(node => node.type === 'ActivityIndicator').length;
  try {
    s.render();
    await s.flush();
    assert.match(allText(s), /Dải làn phải/);
    assert.doesNotMatch(allText(s), /RIGHT_LANE/);
    assert.equal(hasControl('b6-submit-clip'), false);
    assert.equal(hasControl('b6-leg-timeline'), true);
    assert.match(allText(s), /Đối chiếu clip chặng/);
    assert.match(allText(s), /Video khảo sát \(MP4\)/);
    assert.match(allText(s), /Tiến trình chặng/);
    assert.match(allText(s), /1\. Chọn video MP4 gốc/);
    assert.match(allText(s), /2\. Tải lên và xác minh video/);
    assert.match(allText(s), /3\. Gắn clip vào chặng bay/);
    assert.match(allText(s), /4\. Kiểm tra GPS và độ phủ/);
    await s.tap('b6-pick-video');
    await s.flush();
    assert.match(allText(s), /Đang kiểm tra video/);
    assert.equal(countSpinners(), 1);
    selected.resolve({ canceled: false, assets: [{ name: 'clip.mp4', uri: 'file:///clip.mp4' }] });
    await s.flush();

    await s.tap('b6-submit-clip');
    await s.flush();
    assert.equal(progress(), 0, 'Bytes in flight do not count toward acknowledged progress');
    assert.doesNotMatch(allText(s), /Đang gửi phần/);
    assert.ok(
      s.nodes().some(node => node.type === 'UploadTransferRate' || node.props?.testID === 'upload-transfer-rate'),
      'Compact UploadTransferRate must render during transfer',
    );
    assert.equal(countSpinners(), 0, 'ACK progress is the only active indicator during transfer');
    assert.equal(hasControl('b6-pause-upload'), true);
    assert.equal(hasControl('b6-submit-clip'), false);
    assert.match(allText(s), /Đang tải video lên/);
    assert.doesNotMatch(allText(s), /Sẵn sàng tải lên/);
    firstAck.resolve();
    await s.flush();
    assert.equal(progress(), acknowledgedPercent);
    assert.doesNotMatch(allText(s), /Đang gửi phần/);
    assert.equal((allText(s).match(/Đã xác nhận 10 B/g) || []).length, 1, 'ACK bytes must not be duplicated in step 2');

    await s.tap('b6-pause-upload');
    await s.flush();
    assert.equal(progress(), acknowledgedPercent);
    assert.equal(countSpinners(), 0);
    assert.match(allText(s), /Đã tạm dừng/);
    assert.match(allText(s), /Tiếp tục tải/);
    assert.doesNotMatch(allText(s), /Đang gửi phần/);

    await s.tap('b6-submit-clip');
    await s.flush();
    assert.equal(progress(), acknowledgedPercent);
    assert.equal(hasControl('b6-pause-upload'), true);
    verification.resolve();
    await s.flush();
    assert.match(allText(s), /Đang chờ máy chủ xác minh/);
    assert.equal(countSpinners(), 1);
    assert.doesNotMatch(allText(s), /Máy chủ đã tiếp nhận/);
    assert.equal(progress(), 100);
    assert.equal(hasControl('b6-pause-upload'), false);
    assert.equal(hasControl('b6-submit-clip'), false);

    attachment.resolve();
    await s.flush();
    assert.match(allText(s), /Đang gắn clip vào chặng/);
    assert.equal(countSpinners(), 1);
    assert.doesNotMatch(allText(s), /Máy chủ đã tiếp nhận/);
    accepted.resolve({
      data: { clipId: '90000000-0000-4000-8000-000000000077', legId: LEG1_ID, state: 'CHECKING' },
      acceptedPendingCheck: true,
    });
    await s.flush();
    assert.match(allText(s), /Máy chủ đã tiếp nhận/);
    assert.doesNotMatch(allText(s), /Chờ chọn video từ thiết bị/);
    assert.match(allText(s), /Chờ kết quả kiểm tra độ phủ/);
    assert.doesNotMatch(allText(s), /Đã xác nhận đủ độ phủ toàn tuyến/);
    assert.equal(progress(), undefined);
    assert.equal(hasControl('b6-submit-clip'), false);
    assert.equal(attempts, 2);
  } finally {
    s.unmount();
  }
});

test('B6 upload syncs M19 failure across timeline & coverage card and blocks stale replaced-clip coverage', async () => {
  const bytes = originalMp4Bytes(7, 8, 9);
  let m19Calls = 0;
  const s = mountDroneScreen('upload', {
    params: {
      projectId: P1, missionId: M1, legId: LEG1_ID,
      uploadTargetId: UPLOAD_TARGET_ID, geometryVersion: 'g-1', etag: '"v1"',
      stripDisplay: 'RIGHT_LANE', replacesClipId: CLIP3_ID, supplementAction: 'REPLACE_VIDEO',
    },
    fileBytesByUri: new Map([['file:///replace.mp4', bytes]]),
    pick: async () => ({ canceled: false, assets: [{ name: 'replace.mp4', uri: 'file:///replace.mp4' }] }),
    modules: {
      '../../src/api/droneB6Api': {
        getDroneMissionDetailM16: async () => writableM16({ replacesClipId: CLIP3_ID }),
        uploadB6MissionFileM25ToM29: async () => ({ fileId: '82000000-0000-4000-8000-000000000099' }),
        attachLegClipM18: async () => ({
          data: { clipId: '90000000-0000-4000-8000-000000000099', legId: LEG1_ID, state: 'OK' },
          acceptedPendingCheck: false,
        }),
        getDroneMissionCoverageM19: async () => {
          m19Calls++;
          if (m19Calls === 1) {
            return {
              missionId: M1,
              legs: [{ legId: LEG1_ID, clipId: CLIP3_ID, state: 'OK', reason: null }],
              missingIntervals: [],
              complete: true,
            };
          }
          if (m19Calls === 2) {
            return {
              missionId: M1,
              legs: [{ legId: LEG1_ID, clipId: '90000000-0000-4000-8000-000000000099', state: 'OK', reason: null }],
              missingIntervals: [],
              complete: true,
            };
          }
          if (m19Calls === 3) throw new Error('m19_network_failed');
          throw Object.assign(Error('coverage denied'), { response: { status: 403 } });
        },
        classifyDroneB6WriteError: () => ({ kind: 'UNKNOWN_OUTCOME', message: 'err' }),
      },
    },
  });
  try {
    s.render();
    await s.flush();
    await s.tap('b6-pick-video');
    await s.flush();
    await s.tap('b6-submit-clip');
    await s.flush();
    // Call 1 returned stale CLIP3_ID coverage -> must NOT mark complete for new clip
    assert.doesNotMatch(allText(s), /Đã xác nhận đủ độ phủ toàn tuyến/);
    // Call 2 returns new clipId coverage -> complete
    await s.tap('b6-refresh-coverage');
    await s.flush();
    assert.match(allText(s), /Đã xác nhận đủ độ phủ toàn tuyến/);
    // Call 3 fails -> must clear complete and show stale-previous-result notice in both timeline and card
    await s.tap('b6-refresh-coverage');
    await s.flush();
    assert.doesNotMatch(allText(s), /Đã xác nhận đủ độ phủ toàn tuyến/);
    assert.match(allText(s), /đang giữ kết quả lần trước/);
    await s.tap('b6-refresh-coverage');
    await s.flush();
    assert.match(allText(s), /Chưa tải được kết quả độ phủ/);
    assert.doesNotMatch(allText(s), /đang giữ kết quả lần trước/);
    assert.match(allText(s), /Máy chủ đã tiếp nhận clip/);
  } finally {
    s.unmount();
  }
});

test('B6 upload rejects M18 receipt with mismatched legId and reconciles without marking ACCEPTED', async () => {
  const bytes = originalMp4Bytes(4, 5, 6);
  let reconcileM16Calls = 0;
  const s = mountDroneScreen('upload', {
    params: { projectId: P1, missionId: M1, legId: LEG1_ID, uploadTargetId: UPLOAD_TARGET_ID, geometryVersion: 'g-1', etag: '"v1"', stripDisplay: 'RIGHT_LANE' },
    fileBytesByUri: new Map([['file:///clip-mismatch.mp4', bytes]]),
    pick: async () => ({ canceled: false, assets: [{ name: 'clip-mismatch.mp4', uri: 'file:///clip-mismatch.mp4' }] }),
    modules: {
      '../../src/api/droneB6Api': {
        uploadB6MissionFileM25ToM29: async () => ({ fileId: '82000000-0000-4000-8000-000000000088' }),
        attachLegClipM18: async () => ({
          data: { clipId: '90000000-0000-4000-8000-000000000088', legId: LEG3_ID, state: 'CHECKING' },
          acceptedPendingCheck: true,
        }),
        getDroneMissionDetailM16: async () => {
          reconcileM16Calls++;
          return { data: { missionId: M1, state: 'IN_PROGRESS', version: 'v1', uploadTargetId: UPLOAD_TARGET_ID, legs: [{ legId: LEG1_ID, fromM: 0, toM: 10, stripId: 'RIGHT_LANE', parentLegId: null }], route: { routeId: 'r', geometryVersion: 'g-1', centerline: [], sections: [] }, missingLegIds: [LEG1_ID], clips: [], supplements: [] }, etag: '"v1"' };
        },
        getDroneMissionCoverageM19: async () => ({ missionId: M1, legs: [], missingIntervals: [], complete: false }),
        classifyDroneB6WriteError: () => ({ kind: 'UNKNOWN_OUTCOME', message: 'err' }),
      },
    },
  });
  try {
    s.render();
    await s.flush();
    await s.tap('b6-pick-video');
    await s.flush();
    await s.tap('b6-submit-clip');
    await s.flush();
    assert.ok(reconcileM16Calls >= 1, 'Mismatched M18 receipt must trigger M16 reconciliation');
    assert.doesNotMatch(allText(s), /Máy chủ đã tiếp nhận/, 'Mismatched legId receipt must NOT claim ACCEPTED');
    assert.match(allText(s), /Chưa xác nhận được biên nhận đúng chặng/);
  } finally {
    s.unmount();
  }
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
                state: 'ACCEPTED',
                firstSubmittedAt: todayIso,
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
                state: 'ACCEPTED',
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

  // Keep the approved progress, week, quick actions and mission cards.
  assert.match(txt, /Tiến độ hôm nay/);
  assert.ok(s.nodes().some(node => node.props?.accessibilityLabel === '1/2 chuyến đến hạn đã nộp clip'));
  const header = s.nodes().find(n => n.props?.header?.props?.variant === 'operatorCompact');
  assert.ok(header?.props.header.props.subtitle);
  assert.ok(!s.nodes().some(n => n.props?.testID === 'operator-home-terrain-hero'));
  const progress = s.nodes().find(n => n.props?.testID === 'b6-home-progress');
  const art = [progress.props.children].flat(Infinity).find(n => n.props?.testID === 'operator-home-progress-art');
  assert.equal(art.props.showDrone, true);
  const calendar = s.nodes().find(n => n.props?.testID === 'b6-week-calendar');
  const week = [calendar.props.children].flat(Infinity).find(n =>
    [n.props?.children].flat(Infinity).some(child => child?.props?.testID === 'b6-cal-day-0'));
  const days = [week.props.children].flat(Infinity);
  assert.equal(days.length, 7);
  assert.notEqual(week.props.style.flexWrap, 'wrap');
  assert.match(days.at(-1).props.accessibilityLabel, /^CN ngày /);
  assert.ok(s.nodes().find((n) => n.props?.testID === 'b6-quick-accept'), 'Must render Nhận chuyến shortcut');
  assert.ok(s.nodes().find((n) => n.props?.testID === 'b6-quick-supplement'), 'Must render the review shortcut');
  assert.match(txt, /Nhận chuyến/);
  assert.match(txt, /Kiểm tra chặng bay/);
  assert.match(txt, /ĐH\.05 Vĩnh Lộc B/);
  assert.match(txt, /Cầu Bà Lát Km01\+850/);
  assert.doesNotMatch(txt, /Tân Kiên Km03\+100/, 'A mission without a due date stays outside the selected day');
  await s.tap('b6-scope-nodue');
  s.render();
  assert.match(allText(s), /Tân Kiên Km03\+100/);
  assertNoTechnicalUiLeaks(s, 'Home B6 P1');

  // Quick link opens the waiting sheet and leaves the active day or scope intact.
  await s.tap('b6-quick-accept');
  s.render();
  assert.ok(s.nodes().some(node => node.props?.testID === 'b6-waiting-sheet'));
  await s.tap(`b6-waiting-mission-${P1}-${M2}`);
  assert.deepEqual(JSON.parse(JSON.stringify(routes.at(-1))), {
    pathname: '/(drone)/request-detail',
    params: { projectId: P1, missionId: M2 },
  });

  // M15 only identifies submitted missions. M16 resolves the current leg when opened.
  await s.tap('b6-quick-supplement');
  assert.deepEqual(JSON.parse(JSON.stringify(routes.at(-1))), {
    pathname: '/(drone)/requests',
    params: { filter: 'submitted' },
  });

  s.unmount();
});
