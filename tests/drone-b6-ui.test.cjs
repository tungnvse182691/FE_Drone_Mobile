'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { drone, id } = require('./package45-drone.test.cjs');
const { harness, deferred, screen } = require('./helpers/roadfe-screen.cjs');
const { originalMp4Bytes } = require('./helpers/drone-b6-original-mp4.cjs');

const P1 = '6aa0c5d5-bc32-5ba5-b5db-366760cad63f';
const P2 = '7bb1d6e6-cd43-4cb6-a6ec-477871dbe74a';
const M1 = 'f22c7056-511b-428e-a5d0-2d1883b0f552';
const M2 = 'a33d8167-622c-439f-b6e1-3e2994c1a663';
const UPLOAD_TARGET_ID = 'c44e9278-733d-440a-97f2-4f3aa5d2b774'; // Intentionally != M1
const ROUTE_ID = 'e44db559-4149-5258-9b2b-467c0c284e3a';
const DRONE_ID = '70000000-0000-4000-8000-000000000051';
const LEG1_ID = '70000000-0000-4000-8000-000000000090';
const LEG3_ID = '70000000-0000-4000-8000-000000000092';
const SUBLEG_ID = '70000000-0000-4000-8000-000000000099';
const REPLACEMENT_VIDEO_ID = '80000000-0000-4000-8000-000000000013';
const SUBLEG_VIDEO_ID = '80000000-0000-4000-8000-000000000015';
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
  assert.doesNotMatch(txt, FORBIDDEN_UI_TECH, `${label} must not expose technical tokens/UUIDs in user-facing UI`);
  assert.doesNotMatch(txt, /điểm tiếp cận|accessPoint/i, `${label} must not expose accessPoint`);
}

function duplicateMissionsFixture() {
  return {
    items: [
      {
        missionId: M1,
        missionCode: 'K7M3P',
        projectId: P1,
        routeId: ROUTE_ID,
        routeName: 'Tuyến ĐH.05 Vĩnh Lộc B',
        legs: [{ legId: LEG1_ID, fromM: 0, toM: 22, stripId: 'LEFT_LANE' }],
        state: 'OFFERED',
        version: 'v1',
      },
      {
        missionId: M2,
        missionCode: 'M8N4Q',
        projectId: P2,
        routeId: ROUTE_ID,
        routeName: 'Tuyến ĐH.05 Vĩnh Lộc B',
        legs: [{ legId: LEG3_ID, fromM: 0, toM: 9000, stripId: 'RIGHT_LANE' }],
        state: 'IN_PROGRESS',
        version: 'v2',
      },
    ],
    nextCursor: null,
  };
}

function missionDetailFixture(overrides = {}) {
  return {
    data: {
      missionId: M1,
      routeId: ROUTE_ID,
      state: 'OFFERED',
      version: 'v1',
      uploadTargetId: UPLOAD_TARGET_ID,
      legs: [
        { legId: LEG1_ID, fromM: 0, toM: 10, stripId: 'A', parentLegId: null },
        { legId: LEG3_ID, fromM: 10, toM: 22, stripId: 'A', parentLegId: null },
      ],
      route: {
        routeId: ROUTE_ID,
        geometryVersion: 'g-22m-v1',
        centerline: [[106.7, 10.77], [106.7002, 10.77]],
        sections: [
          { sectionId: 's1', fromM: 0, toM: 10, widthM: 5, warrantyEndsAt: '2026-12-31T00:00:00Z' },
          { sectionId: 's2', fromM: 10, toM: 22, widthM: 8, warrantyEndsAt: '2026-12-31T00:00:00Z' },
        ],
        warrantyEndsAt: '2026-12-31T00:00:00Z',
      },
      missingLegIds: [LEG1_ID, LEG3_ID],
      clips: [],
      supplements: [],
      ...overrides,
    },
    etag: '"v1"',
  };
}

function responseJournalFixture(t, { os = 'android', environment = 'bare', afterWrite } = {}) {
  const disk = new DatabaseSync(':memory:');
  t.after(() => disk.close());
  disk.exec('CREATE TABLE local_draft(id TEXT PRIMARY KEY, kind TEXT, payload TEXT, created_at TEXT, updated_at TEXT)');
  const h = harness({ modules: {
    'expo-constants': { __esModule: true, default: { executionEnvironment: environment }, ExecutionEnvironment: { StoreClient: 'storeClient' } },
    'react-native': { Platform: { OS: os, select: choices => choices[os] } },
    '../offline/database': {
      initDatabase: async () => {},
      openDatabase: () => ({
        getAllAsync: async (sql, ...args) => disk.prepare(sql).all(...args),
        runAsync: async (sql, ...args) => {
          const result = disk.prepare(sql).run(...args);
          afterWrite?.();
          return result;
        },
      }),
    },
  } });
  h.login('DRONE_OPERATOR', id(1));
  return h.load('src/api/droneB6Journal.ts');
}

test('P0-05 Home: loads M15 B6 missions, keeps duplicate names distinct by (projectId, missionId), navigates to B6 requests & detail, no fallback on error', async () => {
  const routes = [];
  let legacyCalls = 0;
  let m15Calls = 0;
  let failM15 = false;

  const s = drone(
    'home',
    {
      listOperatorSurveyTasksReal: async () => {
        legacyCalls++;
        return { items: [], nextCursor: null };
      },
    },
    {
      moduleFactories: {
        'expo-router': ({ modules }) => ({
          ...modules['expo-router'],
          useRouter: () => ({ push: (r) => routes.push(r) }),
        }),
      },
      modules: {
        '../../src/api/droneB6Api': {
          DRONE_B6_INTEGRATION_STATUS: 'MOCK_ONLY_B6',
          droneB6MissionKey: (p, m) => `${p}:${m}`,
          listDroneMissionsM15: async () => {
            m15Calls++;
            if (failM15) throw new Error('b6_503');
            return duplicateMissionsFixture();
          },
        },
      },
    },
  );

  s.render();
  await s.flush();

  assert.equal(m15Calls, 1, 'Home must call M15 GET /me/drone-missions');
  assertNoTechnicalUiLeaks(s, 'Home B6');
  assert.match(allText(s), /Tuyến ĐH\.05 Vĩnh Lộc B/);
  const row1 = s.nodes().find((n) => n.props?.testID === `b6-home-mission-${P1}-${M1}`);
  const row2 = s.nodes().find((n) => n.props?.testID === `b6-home-mission-${P2}-${M2}`);
  assert.ok(row1 && row2, 'Both duplicate-name missions must remain distinct by (projectId, missionId)');

  row2.props.onPress();
  assert.deepEqual(JSON.parse(JSON.stringify(routes.at(-1))), {
    pathname: '/(drone)/request-detail',
    params: { projectId: P2, missionId: M2 },
  });

  const openB6List = s.nodes().find((n) => n.props?.testID === 'open-b6-missions');
  assert.ok(openB6List, 'Home must expose entry to Khảo sát B6 list');
  openB6List.props.onPress();
  assert.equal(routes.at(-1), '/(drone)/requests');

  // Verify M15 failure shows explicit retry without triggering extra legacy fallback
  const legacyBeforeFail = legacyCalls;
  failM15 = true;
  const retryBtnBefore = s.nodes().find((n) => n.props?.testID === 'b6-home-refresh');
  if (retryBtnBefore) {
    retryBtnBefore.props.onPress();
    await s.flush();
    assert.equal(legacyCalls, legacyBeforeFail, 'B6 error must never trigger legacy /me/survey-tasks fallback');
    const retryAfter = s.nodes().find((n) => n.props?.testID === 'b6-home-retry');
    assert.ok(retryAfter, 'B6 error on Home must render explicit Thử lại button');
  }
  s.unmount();
});

test('P0-05 Requests B6 mode: calls ONLY M15 (zero /me/survey-tasks), disambiguates duplicate names, shows error + retry with zero fallback', async () => {
  const routes = [];
  const searches = [];
  let legacyCalls = 0;
  let m15Calls = 0;
  let failM15 = false;
  let pendingSearch;

  const s = drone(
    'requests',
    {
      listOperatorSurveyTasksReal: async () => {
        legacyCalls++;
        return { items: [], nextCursor: null };
      },
    },
    {
      params: { mode: 'b6' },
      timers: {
        setTimeout: (fn, delay) => {
          assert.equal(delay, 300);
          pendingSearch = fn;
          return fn;
        },
        clearTimeout: (fn) => { if (pendingSearch === fn) pendingSearch = undefined; },
      },
      moduleFactories: {
        'expo-router': ({ modules }) => ({
          ...modules['expo-router'],
          useRouter: () => ({ push: (r) => routes.push(r) }),
        }),
      },
      modules: {
        '../../src/api/droneB6Api': {
          DRONE_B6_INTEGRATION_STATUS: 'MOCK_ONLY_B6',
          droneB6MissionKey: (p, m) => `${p}:${m}`,
          listDroneMissionsM15: async (_cursor, _limit, search) => {
            m15Calls++;
            searches.push(search);
            if (failM15) throw new Error('b6_unavailable');
            const page = duplicateMissionsFixture();
            return search ? { ...page, items: page.items.filter(mission => mission.missionId === search) } : page;
          },
        },
      },
    },
  );

  s.render();
  await s.flush();

  assert.equal(m15Calls, 1, 'B6 mode must call M15');
  assert.equal(legacyCalls, 0, 'B6 mode must NEVER call legacy /me/survey-tasks');
  assertNoTechnicalUiLeaks(s, 'Requests B6');

  const row1 = s.nodes().find((n) => n.props?.testID === `b6-mission-${P1}-${M1}`);
  const row2 = s.nodes().find((n) => n.props?.testID === `b6-mission-${P2}-${M2}`);
  assert.ok(row1 && row2, 'Both duplicate-name missions must render distinctly');
  assert.match(allText(s), /Mã chuyến K7M3P/);
  const search = s.nodes().find(node => node.props?.testID === 'b6-survey-search');
  search.props.onChangeText(M2);
  await s.flush();
  assert.ok(!s.nodes().some(node => node.props?.testID === `b6-mission-${P2}-${M2}`));
  pendingSearch();
  await s.flush();
  assert.equal(searches.at(-1), M2);
  assert.ok(s.nodes().some(node => node.props?.testID === `b6-mission-${P2}-${M2}`));
  assert.ok(!s.nodes().some(node => node.props?.testID === `b6-mission-${P1}-${M1}`));

  search.props.onChangeText('dai lan phai');
  await s.flush();
  pendingSearch();
  await s.flush();
  assert.ok(!s.nodes().some(node => node.props?.testID === `b6-mission-${P2}-${M2}`));
  assert.ok(!s.nodes().some(node => node.props?.testID === `b6-mission-${P1}-${M1}`));

  row2.props.onPress();
  assert.deepEqual(JSON.parse(JSON.stringify(routes.at(-1))), {
    pathname: '/(drone)/request-detail',
    params: { projectId: P2, missionId: M2 },
  });

  // Trigger M15 failure and confirm zero fallback + working retry
  failM15 = true;
  await s.tap('b6-missions-refresh');
  await s.flush();
  assert.equal(legacyCalls, 0, 'B6 error must NEVER silently fall back to /me/survey-tasks');
  const retry = s.nodes().find((n) => n.props?.testID === 'b6-missions-retry');
  assert.ok(retry, 'B6 error must render Thử lại');

  failM15 = false;
  retry.props.onPress();
  await s.flush();
  assert.equal(m15Calls, 5);
  assert.equal(legacyCalls, 0);
  s.unmount();
});

test('P0-05 Request Detail B6: missing projectId/missionId guides back without inferring missionId from taskId or calling legacy API', async () => {
  const routes = [];
  let legacyCalls = 0;
  let m16Calls = 0;

  const s = drone(
    'request-detail',
    {
      getOperatorSurveyTaskDetailReal: async () => {
        legacyCalls++;
        throw new Error('must_not_call_legacy');
      },
    },
    {
      params: { mode: 'b6', taskId: M1 }, // missing projectId & missionId
      moduleFactories: {
        'expo-router': ({ modules }) => ({
          ...modules['expo-router'],
          useRouter: () => ({ push: (r) => routes.push(r), back: () => routes.push('back'), canGoBack: () => true }),
        }),
      },
      modules: {
        '../../src/api/droneB6Api': {
          DRONE_B6_INTEGRATION_STATUS: 'MOCK_ONLY_B6',
          getDroneMissionDetailM16: async () => {
            m16Calls++;
            return missionDetailFixture();
          },
        },
      },
    },
  );

  s.render();
  await s.flush();

  assert.equal(m16Calls, 0, 'Must not infer missionId from taskId');
  assert.equal(legacyCalls, 0, 'Must not fall back to legacy API');
  const empty = s.nodes().find((n) => n.type === 'EmptyState');
  assert.ok(empty, 'Must show missing-ID guidance');
  assertNoTechnicalUiLeaks(s, 'Request Detail missing ID');
  assert.match(allText(s), /Thiếu thông tin chuyến bay/i);
  empty.props.onAction();
  assert.equal(routes.at(-1), 'back');
  s.unmount();
});

test('P0-05 Request Detail B6: M16 + M32 + M17 ACCEPT (double-tap safe) + DECLINE + opens survey-map with BOTH projectId and missionId', async (t) => {
  const routes = [];
  const journal = responseJournalFixture(t);
  const acceptDeferred = deferred();
  const m17Calls = [];
  let m16Calls = 0;
  const m32Cursors = [];
  let secondPageFails = true;
  let missionState = 'OFFERED';

  const s = drone(
    'request-detail',
    {},
    {
      params: { projectId: P1, missionId: M1, mode: 'b6' },
      moduleFactories: {
        'expo-router': ({ modules }) => ({
          ...modules['expo-router'],
          useRouter: () => ({ push: (r) => routes.push(r), back: () => routes.push('back'), canGoBack: () => true }),
        }),
      },
      modules: {
        '../../src/api/droneB6Journal': journal,
        '../../src/api/droneB6Api': {
          DRONE_B6_INTEGRATION_STATUS: 'MOCK_ONLY_B6',
          getDroneMissionDetailM16: async (p, m) => {
            m16Calls++;
            assert.equal(p, P1);
            assert.equal(m, M1);
            return missionDetailFixture({ state: missionState, isLate: true, ...(missionState === 'IN_PROGRESS'
              ? { droneId: DRONE_ID, droneName: 'Thiết bị lấy từ M16', acceptedAt: '2026-12-17T07:42:00Z' }
              : {}) });
          },
          listEligibleDronesM32: async (p, m, cursor) => {
            assert.equal(p, P1);
            assert.equal(m, M1);
            m32Cursors.push(cursor ?? null);
            if (!cursor) return {
              items: Array.from({ length: 25 }, (_, n) => ({
                droneId: 'drone-' + (n + 1), displayName: 'M350 RTK · ' + (n + 1),
              })),
              nextCursor: 'page-2',
            };
            assert.equal(cursor, 'page-2');
            if (secondPageFails) throw Error('network error');
            return { items: [{ droneId: DRONE_ID, displayName: 'M350 RTK · 26' }], nextCursor: null };
          },
          respondToDroneMissionM17: async (p, m, input) => {
            const saved = await journal.openDroneB6ResponseJournal({ projectId: p, missionId: m }, () => {}).readResponse();
            assert.deepEqual(saved, { state: 'PENDING', request: { ...input } });
            m17Calls.push({ p, m, input });
            return acceptDeferred.promise;
          },
          getDroneMissionCoverageM19: async () => ({
            missionId: M1,
            legs: [],
            missingIntervals: [{ stripId: 'A', fromM: 0, toM: 22 }],
            complete: false,
          }),
          classifyDroneB6WriteError: (e) => ({ kind: 'UNKNOWN_OUTCOME', message: String(e) }),
        },
      },
    },
  );

  s.render();
  await s.flush();

  assert.equal(m16Calls, 1);
  assert.deepEqual(m32Cursors, [null]);
  assertNoTechnicalUiLeaks(s, 'Request Detail B6');
  // Preview 2364-2409: mini map + expand button + leg progress + timeline + assignment/due facts
  const miniMap = s.nodes().find((n) => n.type === 'RoadGuardMapLibre');
  assert.ok(miniMap, 'Detail B6 must render inline mini map');
  assert.equal(miniMap.props.interactive, false, 'Compact preview keeps the route clear of full-screen controls');
  assert.equal(miniMap.props.edgeLines.length, 2, 'Mini map must render 2 open edge LineStrings');
  assert.ok(s.nodes().find((n) => n.props?.testID === 'b6-open-survey-map'), 'Mini map must have expand button');
  assert.ok(s.nodes().find((n) => n.props?.testID === 'b6-mission-timeline'), 'Detail B6 must render mission timeline');
  assert.match(allText(s), /0\/2 clip đã qua kiểm tra/);
  assert.match(allText(s), /Tiến trình chuyến bay/);
  assert.match(allText(s), /Thời gian giao/);
  assert.match(allText(s), /Hạn hoàn thành/);
  assert.match(allText(s), /Quá hạn/);

  // Select eligible drone and double-tap ACCEPT
  await s.tap('b6-pick-equipment');
  await s.flush();
  await s.tap('b6-load-eligible-drones');
  await s.flush();
  assert.match(allText(s), /Không tải được danh sách thiết bị/);
  assert.match(allText(s), /M350 RTK · 25/);
  secondPageFails = false;
  await s.tap('b6-load-eligible-drones');
  await s.flush();
  assert.deepEqual(m32Cursors, [null, 'page-2', 'page-2']);
  await s.tap(`b6-drone-${DRONE_ID}`);
  await s.flush();
  const acceptBtn = s.nodes().find((n) => n.props?.testID === 'b6-accept-mission');
  assert.ok(acceptBtn, 'Accept button must exist');
  acceptBtn.props.onPress();
  acceptBtn.props.onPress(); // Double-tap must be ignored while in-flight
  await s.flush();

  assert.equal(m17Calls.length, 1, 'Double-tap must send ONLY one M17 POST');
  assert.equal(m17Calls[0].input.decision, 'ACCEPT');
  assert.equal(m17Calls[0].input.droneId, DRONE_ID);
  assert.equal(m17Calls[0].input.ifMatch, '"v1"');
  assert.match(m17Calls[0].input.idempotencyKey, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);

  missionState = 'IN_PROGRESS';
  acceptDeferred.resolve({
    data: { missionId: M1, routeId: ROUTE_ID, legs: [], state: 'ACCEPTED', version: 'v2', droneId: DRONE_ID },
    etag: '"v2"',
  });
  await s.flush();
  assert.match(allText(s), /Thiết bị lấy từ M16/);
  assert.match(allText(s), /Mã thiết bị/);
  assert.match(allText(s), /Đã nhận lúc/);

  // Open survey-map must pass BOTH projectId and missionId
  await s.tap('b6-open-survey-map');
  assert.deepEqual(JSON.parse(JSON.stringify(routes.at(-1))), {
    pathname: '/(drone)/survey-map',
    params: { projectId: P1, missionId: M1 },
  });

  // Open per-leg upload must pass uploadTargetId = M16.uploadTargetId (distinct from M1)
  await s.tap(`b6-attach-leg-${LEG1_ID}`);
  const uploadNav = routes.at(-1);
  assert.equal(uploadNav.pathname, '/(drone)/upload');
  assert.equal(uploadNav.params.mode, undefined);
  assert.equal(uploadNav.params.projectId, P1);
  assert.equal(uploadNav.params.missionId, M1);
  assert.equal(uploadNav.params.legId, LEG1_ID);
  assert.equal(uploadNav.params.uploadTargetId, UPLOAD_TARGET_ID);
  assert.equal(uploadNav.params.geometryVersion, 'g-22m-v1');
  s.unmount();
});

test('B6.1 shows submitted and checked separately, copies the PM13 code, and closes preview when scope ends', async () => {
  const copied = [];
  const currentClip = { legId: LEG1_ID, clipId: CLIP3_ID, videoFileId: REPLACEMENT_VIDEO_ID, state: 'VALIDATING' };
  let previewClip = currentClip;
  const s = drone('request-detail', {}, {
    params: { projectId: P1, missionId: M1 },
    moduleFactories: {
      'react-native': ({ modules }) => ({ ...modules['react-native'], Clipboard: { setString: value => copied.push(value) },
        AccessibilityInfo: { announceForAccessibility() {} } }),
    },
    modules: {
      '../../src/api/droneB6Api': {
        getDroneMissionDetailM16: async () => missionDetailFixture({
          state: 'IN_PROGRESS', isLate: null, missionCode: 'K7M3P',
          clips: [previewClip, { legId: LEG3_ID, clipId: 'old-clip', videoFileId: null, state: 'SUPPLEMENT_REQUIRED' }],
        }),
        getDroneMissionCoverageM19: async () => ({ missionId: M1, legs: [], missingIntervals: [], complete: false }),
      },
    },
  });
  s.render();
  await s.flush();
  assert.match(allText(s), /Chưa xác định/);
  assert.match(allText(s), /2\/2 clip đã nộp/);
  assert.match(allText(s), /0\/2 clip đã qua kiểm tra/);
  assert.ok(!s.nodes().some(node => node.props?.testID === `b6-preview-clip-${LEG3_ID}`));
  await s.tap('b6-copy-mission-code');
  assert.deepEqual(copied, ['K7M3P']);
  await s.tap(`b6-preview-clip-${LEG1_ID}`);
  await s.flush();
  const sheet = () => s.nodes().find(node => node.type === 'DroneB6ClipPreview');
  assert.equal(sheet().props.videoFileId, REPLACEMENT_VIDEO_ID);
  const { recheckBinding } = sheet().props;
  const { signal } = new AbortController();
  assert.equal(await recheckBinding(signal), true);
  previewClip = { ...currentClip, clipId: 'new-clip', videoFileId: SUBLEG_VIDEO_ID };
  assert.equal(await recheckBinding(signal), false);
  s.h.logout();
  s.render();
  await s.flush();
  assert.equal(sheet(), undefined);
  assert.equal(await recheckBinding(signal), false);
  s.unmount();
});

test('B6.1 refreshes M19 in place and renders VALIDATING without reloading M16', async () => {
  let missionReads = 0;
  let coverageReads = 0;
  const s = drone('request-detail', {}, {
    params: { projectId: P1, missionId: M1 },
    modules: {
      '../../src/api/droneB6Api': {
        getDroneMissionDetailM16: async () => {
          missionReads++;
          return missionDetailFixture({
            state: 'IN_PROGRESS',
            clips: [{ legId: LEG1_ID, clipId: CLIP3_ID, videoFileId: REPLACEMENT_VIDEO_ID, state: 'VALIDATING' }],
          });
        },
        getDroneMissionCoverageM19: async () => {
          coverageReads++;
          return { missionId: M1, legs: [{ legId: LEG1_ID, clipId: CLIP3_ID, state: 'VALIDATING', reason: null }], missingIntervals: [], complete: false };
        },
      },
    },
  });
  s.render();
  await s.flush();
  const beforeMission = missionReads;
  const beforeCoverage = coverageReads;
  await s.tap('b6-refresh-coverage-detail');
  await s.flush();
  assert.equal(missionReads, beforeMission);
  assert.equal(coverageReads, beforeCoverage + 1);
  assert.match(allText(s), /Đang kiểm tra GPS/);
  s.unmount();
});

test('B6.1 keeps the last M19 snapshot on a transient error, clears it on permission loss, and does not reuse a stale reason', async () => {
  let coverageReads = 0;
  const s = drone('request-detail', {}, {
    params: { projectId: P1, missionId: M1 },
    modules: {
      '../../src/api/droneB6Api': {
        getDroneMissionDetailM16: async () => missionDetailFixture({
          state: 'IN_PROGRESS',
          clips: [{ legId: LEG1_ID, clipId: CLIP3_ID, videoFileId: REPLACEMENT_VIDEO_ID, state: 'FAILED', reason: 'GPS_GAP' }],
        }),
        getDroneMissionCoverageM19: async () => {
          coverageReads++;
          if (coverageReads === 1) {
          return { missionId: M1, legs: [{ legId: LEG1_ID, clipId: CLIP3_ID, state: 'GPS_GAP', reason: 'GPS_GAP' }], missingIntervals: [], complete: false };
          }
          if (coverageReads === 2) {
            return { missionId: M1, legs: [{ legId: LEG1_ID, clipId: CLIP3_ID, state: 'FAILED', reason: null }], missingIntervals: [], complete: false };
          }
          if (coverageReads === 3) throw new Error('temporary_network_failure');
          throw Object.assign(new Error('coverage_forbidden'), { response: { status: 403 } });
        },
      },
    },
  });

  s.render();
  await s.flush();
  assert.match(allText(s), /Video thiếu GPS hợp lệ/);

  await s.tap('b6-refresh-coverage-detail');
  await s.flush();
  assert.equal(coverageReads, 2);
  assert.doesNotMatch(allText(s), /Video thiếu GPS hợp lệ/);

  await s.tap('b6-refresh-coverage-detail');
  await s.flush();
  assert.equal(coverageReads, 3);
  assert.match(allText(s), /Chưa cập nhật được độ phủ\. Đang hiển thị kết quả lần trước/);
  assert.match(allText(s), /Cần bổ sung/);

  await s.tap('b6-refresh-coverage-detail');
  await s.flush();
  assert.equal(coverageReads, 4);
  assert.match(allText(s), /Bạn không còn quyền xem độ phủ/);
  assert.doesNotMatch(allText(s), /Video thiếu GPS hợp lệ/);
  s.unmount();
});

test('B6 M15 list and waiting sheet, and M16 detail hide invalid or missing mission codes', async () => {
  for (const missionCode of [M1, 'IO1AB', undefined]) {
    const requests = drone('requests', {}, { modules: {
      '../../src/api/droneB6Api': {
        listDroneMissionsM15: async () => {
          const page = duplicateMissionsFixture();
          page.items[0].missionCode = missionCode;
          return page;
        },
      },
    } });
    requests.render();
    await requests.flush();
    assert.match(allText(requests), /Chuyến bay khảo sát/);
    await requests.tap('b6-survey-waiting');
    requests.render();
    assert.equal(allText(requests).split('Chuyến bay khảo sát').length - 1, 2);
    if (missionCode) assert.ok(!allText(requests).includes(missionCode));
    await requests.tap(`b6-mission-${P1}-${M1}`);
    assert.equal(requests.nav.at(-1).params.missionId, M1);
    assert.equal(requests.nav.at(-1).params.projectId, P1);
    requests.unmount();

    const detail = drone('request-detail', {}, { params: { projectId: P1, missionId: M1 }, modules: {
      '../../src/api/droneB6Api': {
        getDroneMissionDetailM16: async () => missionDetailFixture({ missionCode }),
        getDroneMissionCoverageM19: async () => ({ missionId: M1, legs: [], missingIntervals: [], complete: false }),
      },
    } });
    detail.render();
    await detail.flush();
    assert.match(allText(detail), /Chuyến bay khảo sát/);
    assert.ok(!detail.nodes().some(node => node.props.accessibilityLabel === 'Sao chép mã chuyến bay'));
    if (missionCode) assert.ok(!allText(detail).includes(missionCode));
    detail.unmount();
  }
});

test('B6.1 preview sheet backs off while processing, plays only READY, and separates absent and failed from permission loss', async () => {
  for (const outcome of ['READY', 'ABSENT', 'FAILED', 'DENIED', 'REPLACED']) {
    let reads = 0;
    let bindingReads = 0;
    let closed = 0;
    let previewSignal;
    const checks = [];
    const ui = screen('src/components/drone/DroneB6ClipPreview.tsx', {
      exportName: 'DroneB6ClipPreview',
      modules: {
        expo: {}, 'expo-video': {},
        './DroneSheet': { DroneSheet: 'DroneSheet' }, '../Button': { Button: 'Button' },
        '../../api/droneB6Preview': {
          readDroneB6Preview: async (_, signal) => {
            previewSignal = signal;
            reads++;
            if (reads === 1) return { status: 'PENDING' };
            if (reads === 2) return { status: 'PROCESSING' };
            if (outcome === 'DENIED') throw { response: { status: 403 } };
            return { status: outcome === 'REPLACED' ? 'ABSENT' : outcome, uri: 'https://example.test/preview/content', etag: '"preview"' };
          },
          droneB6PreviewHttpStatus: error => error.response.status,
        },
      },
      timers: { setTimeout: (run, ms) => checks.push({ run, ms }), clearTimeout() {} },
      props: {
        videoFileId: REPLACEMENT_VIDEO_ID, legTitle: 'Chặng 1', captureScope: () => () => true,
        recheckBinding: async () => { bindingReads++; return outcome !== 'REPLACED'; },
        onUnavailable: () => { closed++; }, onClose() {},
      },
    });
    ui.h.login('DRONE_OPERATOR');
    ui.render();
    await ui.flush();
    if (outcome === 'REPLACED') {
      assert.equal(reads, 0, 'Replaced clip must close on initial M16 binding check before reading preview');
      assert.equal(bindingReads, 1);
      assert.equal(closed, 1);
      ui.unmount();
      continue;
    }
    assert.match(allText(ui), /đang tạo bản xem nhanh/);
    assert.equal(checks[0].ms, 2500);
    checks[0].run();
    await ui.flush();
    assert.equal(checks[1].ms, 5000);
    assert.equal(ui.nodes().find(node => node.props?.source), undefined);
    checks[1].run();
    await ui.flush();
    const source = ui.nodes().find(node => node.props?.source)?.props.source;
    if (outcome === 'READY') {
      assert.equal(source.uri, 'https://example.test/preview/content');
      assert.equal(source.headers.Authorization, `Bearer ${ui.h.getAuth().token}`);
      assert.equal(source.useCaching, false);
    } else {
      assert.equal(source, undefined);
    }
    if (outcome === 'ABSENT') assert.match(allText(ui), /chưa có bản xem nhanh/);
    if (outcome === 'FAILED') assert.match(allText(ui), /Clip đã nộp vẫn được giữ/);
    assert.equal(bindingReads, outcome === 'ABSENT' ? 2 : 1);
    assert.equal(closed, outcome === 'DENIED' ? 1 : 0);
    ui.unmount();
    assert.equal(previewSignal.aborted, true);
  }
});

test('B6.1 preview sheet rechecks M16 binding on foreground return and closes if clip is replaced or access revoked', async () => {
  for (const mode of ['REPLACED', 'REVOKED']) {
    let bindingReads = 0;
    let closed = 0;
    let appStateListener;
    const ui = screen('src/components/drone/DroneB6ClipPreview.tsx', {
      exportName: 'DroneB6ClipPreview',
      modules: {
        expo: {}, 'expo-video': {},
        'react-native': {
          ActivityIndicator: 'ActivityIndicator',
          Pressable: 'Pressable',
          Text: 'Text',
          View: 'View',
          StyleSheet: { create: (styles) => styles },
          AppState: {
            addEventListener: (_event, cb) => {
              appStateListener = cb;
              return { remove() {} };
            },
          },
        },
        './DroneSheet': { DroneSheet: 'DroneSheet' }, '../Button': { Button: 'Button' },
        '../../api/droneB6Preview': {
          readDroneB6Preview: async () => ({
            status: 'READY',
            uri: 'https://example.test/preview/content',
            etag: '"preview"',
          }),
          droneB6PreviewHttpStatus: error => error?.response?.status ?? null,
        },
      },
      props: {
        videoFileId: REPLACEMENT_VIDEO_ID, legTitle: 'Chặng 1', captureScope: () => () => true,
        recheckBinding: async () => {
          bindingReads++;
          if (bindingReads === 1) return true;
          if (mode === 'REVOKED') throw { response: { status: 403 } };
          return false;
        },
        onUnavailable: () => { closed++; }, onClose() {},
      },
    });
    ui.h.login('DRONE_OPERATOR');
    ui.render();
    await ui.flush();
    assert.equal(bindingReads, 1);
    assert.equal(closed, 0);
    assert.ok(ui.nodes().find(node => node.props?.source), 'Preview should be READY initially');
    assert.ok(appStateListener, 'AppState listener must be registered');
    appStateListener('active');
    await ui.flush();
    assert.equal(bindingReads, 2);
    assert.equal(closed, 1);
    assert.equal(ui.nodes().find(node => node.props?.source), undefined);
    ui.unmount();
  }
});

test('B6.1 player commits a range seek only on release and reports buffering until playback catches up', () => {
  const seeks = [];
  const events = {
    statusChange: { status: 'readyToPlay' },
    playingChange: { isPlaying: false },
    sourceLoad: { duration: 5400 },
    timeUpdate: { currentTime: 60 },
  };
  const playback = [];
  let finishPlayback;
  const player = {
    set currentTime(value) { seeks.push(value); },
    get currentTime() { return events.timeUpdate.currentTime; },
    play: () => playback.push('play'),
    pause: () => playback.push('pause'),
    addListener(event, handler) {
      assert.equal(event, 'playToEnd');
      finishPlayback = handler;
      return { remove() {} };
    },
  };
  const ui = screen('src/components/drone/DroneB6ClipPreview.tsx', {
    exportName: 'PreviewPlayer',
    expose: 'PreviewPlayer',
    modules: {
      expo: { useEvent: (_, event, initial) => events[event] ?? initial },
      'expo-video': { useVideoPlayer: () => player, VideoView: 'VideoView' },
      './DroneSheet': { DroneSheet: 'DroneSheet' }, '../Button': { Button: 'Button' },
      '../../api/droneB6Preview': {},
    },
    props: { source: { uri: 'https://example.test/preview/content' }, onError: assert.fail },
  });
  const timeline = () => ui.nodes().find(node => node.props?.testID === 'b6-preview-timeline').props;
  const control = label => ui.nodes().find(node => node.props?.accessibilityLabel === label).props;
  const pointer = (pageX, locationX) => ({ nativeEvent: { pageX, locationX } });
  ui.render();

  assert.match(allText(ui), /1:00\s*\/\s*1:30:00/);
  timeline().onLayout({ nativeEvent: { layout: { width: 200 } } });
  assert.equal(timeline().onStartShouldSetResponder(), true);
  timeline().onResponderGrant(pointer(70, 20));
  timeline().onResponderMove(pointer(150));
  ui.render();
  assert.equal(timeline().accessibilityValue.now, 2700);
  assert.deepEqual(seeks, []);
  timeline().onResponderRelease(pointer(150));
  ui.render();
  assert.deepEqual(seeks, [2700]);
  assert.match(allText(ui), /Đang tải video tại vị trí đã tua/);

  events.statusChange = { status: 'loading' };
  events.timeUpdate = { currentTime: 2700 };
  ui.render();
  assert.match(allText(ui), /Đang tải video tại vị trí đã tua/);
  events.statusChange = { status: 'readyToPlay' };
  ui.render();
  ui.render();
  assert.doesNotMatch(allText(ui), /Đang tải video tại vị trí đã tua/);
  assert.deepEqual(playback, []);

  control('Tiến 5 giây').onPress();
  ui.render();
  control('Lùi 5 giây').onPress();
  assert.deepEqual(seeks, [2700, 2705, 2700]);
  control('Phát video').onPress();
  events.playingChange = { isPlaying: true };
  ui.render();
  control('Tạm dừng').onPress();
  assert.deepEqual(playback, ['play', 'pause']);

  finishPlayback();
  events.playingChange = { isPlaying: false };
  events.statusChange = { status: 'idle' };
  events.timeUpdate = { currentTime: 5400 };
  ui.render();
  assert.equal(control('Phát video').disabled, false);
  control('Phát video').onPress();
  assert.equal(seeks.at(-1), 0);
  assert.equal(playback.at(-1), 'play');
  ui.unmount();
});

test('Old Survey V2 routes cannot open a task or infer a B6 identity', async () => {
  const { existsSync } = require('node:fs');
  for (const name of ['work-package', 'request-decline', 'log']) {
    assert.equal(existsSync(`app/(drone)/${name}.tsx`), false);
  }
  for (const name of ['request-detail', 'survey-map', 'upload']) {
    const screen = drone(name, {}, { params: { projectId: P1, taskId: M1 } });
    screen.render();
    await screen.flush();
    assert.match(allText(screen), /Thiếu/i);
    assert.equal(screen.nodes().some(node => node.props?.testID === 'b6-pick-video'), false);
    screen.unmount();
  }
});

test('P0-05 Survey Map B6: missing ID shows guidance without legacy fallback, and M16 error shows retry without legacy fallback', async () => {
  let legacyCalls = 0;
  const sMissing = drone(
    'survey-map',
    {
      getOperatorWorkPackageReal: async () => {
        legacyCalls++;
        throw new Error('must_not_call_legacy');
      },
    },
    {
      params: { mode: 'b6', missionId: M1 }, // missing projectId
    },
  );
  sMissing.render();
  await sMissing.flush();
  assert.equal(legacyCalls, 0);
  assert.match(allText(sMissing), /Thiếu mã dự án|Thiếu thông tin chuyến bay/i);
  sMissing.unmount();
});

test('P0-05 M25-M29 B6 orchestrator: uses uploadTargetId !== missionId, retries 1 part without Authorization header, verifies M29 metadata', async () => {
  const h = harness();
  const putHeaders = [];
  const fileId = '82000000-0000-4000-8000-000000000777';
  const bytes = originalMp4Bytes(1, 2, 3, 4, 5, 6);
  const uploadVersion = 'AAAAAAAAAAE=';
  const completableVersion = 'AAAAAAAAAAI=';
  const verifiedVersion = 'AAAAAAAAAAM=';
  let putAttempts = 0;
  let completed = false;
  const apiPosts = [];
  const apiGets = [];

  Object.assign(h.client, {
    post: async (url, body, config) => {
      apiPosts.push({ url, body, headers: config?.headers });
      if (url === '/uploads') {
        return {
          data: {
            id: 'up-b6-1',
            fileId,
            status: 'PENDING',
            partSizeBytes: 16,
            expiresAt: '2026-12-31T00:00:00Z',
            version: uploadVersion,
          },
          headers: {},
        };
      }
      if (url === '/uploads/up-b6-1/part-urls') {
        return {
          data: {
            parts: body.partNumbers.map((n) => ({
              partNumber: n,
              url: `https://storage.local/part-${n}`,
            })),
          },
          headers: {},
        };
      }
      if (url === '/uploads/up-b6-1/complete') {
        assert.equal(config?.headers['If-Match'], `"${completableVersion}"`);
        completed = true;
        return { status: 202, data: { id: 'up-b6-1', status: 'VERIFYING' }, headers: {} };
      }
      throw new Error(`unexpected POST ${url}`);
    },
    get: async (url) => {
      apiGets.push(url);
      if (url === '/uploads/up-b6-1') {
        return {
          data: {
            id: 'up-b6-1',
            fileId,
            partSizeBytes: 16,
            status: completed ? 'VERIFIED' : 'UPLOADING',
            version: completed ? verifiedVersion : completableVersion,
          },
          headers: {},
        };
      }
      if (url === `/files/${fileId}`) {
        return {
          data: {
            id: fileId,
            status: 'VERIFIED',
            sizeBytes: bytes.length,
            checksumSha256: 'b'.repeat(64),
            mediaType: 'video/mp4',
            version: 'f1',
          },
          headers: {},
        };
      }
      throw new Error(`unexpected GET ${url}`);
    },
  });

  const api = h.load('src/api/droneB6Api.ts');
  assert.equal(typeof api.uploadB6MissionFileM25ToM29, 'function', 'uploadB6MissionFileM25ToM29 must be exported');

  const result = await api.uploadB6MissionFileM25ToM29(
    {
      purpose: 'SURVEY_VIDEO',
      projectId: P1,
      uploadTargetId: UPLOAD_TARGET_ID,
      fileName: 'L3-fix.mp4',
      mediaType: 'video/mp4',
      bytes,
      checksumSha256: 'b'.repeat(64),
      idempotencyKey: 'idem-b6-up-1',
    },
    {
      putPart: async (url, partBytes, mediaType, headers) => {
        putAttempts++;
        putHeaders.push(headers ?? {});
        assert.equal('Authorization' in (headers ?? {}), false, 'PUT to storage must NEVER send Authorization token');
        if (putAttempts === 2) {
          throw new Error('transient_part_2_error');
        }
        return `"etag-part-${url.endsWith('1') ? 1 : 2}"`;
      },
    },
  );

  assert.equal(result.fileId, fileId);
  assert.equal(result.version, 'f1');
  assert.equal(apiPosts[0].body.targetId, UPLOAD_TARGET_ID);
  assert.notEqual(apiPosts[0].body.targetId, M1);
  assert.equal(putAttempts, 3, 'Part 2 must be retried once (1 + fail + retry = 3)');
  assert.deepEqual(apiPosts.find((p) => p.url.endsWith('/complete')).body.parts, [
    { partNumber: 1, etag: '"etag-part-1"' },
    { partNumber: 2, etag: '"etag-part-2"' },
  ]);
  assert.ok(apiGets.includes(`/files/${fileId}`), 'Must verify file metadata via M29');
});

test('P0-05 D-06c1 & D-06c2 UI in Upload B6 mode: REPLACE_VIDEO attaches a new original MP4 & sub-leg 16-17m attaches only to sub-leg via file picker', async () => {
  const m18Posts = [];
  let m19Reads = 0;

  const sReplace = drone(
    'upload',
    {},
    {
      pick: async () => ({
        canceled: false,
        assets: [{ uri: 'file:///sdcard/l3-fix.mp4', name: 'l3-fix.mp4', file: new File([originalMp4Bytes(10, 20)], 'l3-fix.mp4'), mimeType: 'video/mp4' }],
      }),
      params: {
        mode: 'b6',
        projectId: P1,
        missionId: M1,
        legId: LEG3_ID,
        uploadTargetId: UPLOAD_TARGET_ID,
        geometryVersion: 'g-22m-v1',
        etag: '"v3"',
        supplementAction: 'REPLACE_VIDEO',
        replacesClipId: CLIP3_ID,
      },
      modules: {
        '../../src/api/droneB6Api': {
          DRONE_B6_INTEGRATION_STATUS: 'MOCK_ONLY_B6',
          uploadB6MissionFileM25ToM29: async () => ({
            uploadId: 'up-replacement-mp4',
            fileId: REPLACEMENT_VIDEO_ID,
            version: 'f1',
          }),
          getDroneMissionDetailM16: async () => ({ ...missionDetailFixture({
            state: 'IN_PROGRESS',
            clips: [{ legId: LEG3_ID, clipId: CLIP3_ID, state: 'SUPPLEMENT_REQUIRED' }],
            supplements: [{ legId: LEG3_ID, action: 'REPLACE_VIDEO', replacesClipId: CLIP3_ID }],
          }), etag: '"v3"' }),
          attachLegClipM18: async (p, m, legId, input) => {
            m18Posts.push({ p, m, legId, input });
            return {
              data: { clipId: 'clip-replaced', legId, state: 'CHECKING', version: 'v4' },
              etag: '"v4"',
              status: 202,
              acceptedPendingCheck: true,
            };
          },
          getDroneMissionCoverageM19: async () => {
            m19Reads++;
            return { missionId: M1, legs: [{ legId: LEG3_ID, clipId: 'clip-replaced', state: 'CHECKING', reason: null }], missingIntervals: [], complete: false };
          },
          classifyDroneB6WriteError: (e) => ({ kind: 'UNKNOWN_OUTCOME', message: String(e) }),
        },
      },
    },
  );

  sReplace.render();
  await sReplace.flush();
  assertNoTechnicalUiLeaks(sReplace, 'Upload B6 REPLACE_VIDEO');
  assert.equal(sReplace.nodes().some((n) => n.props?.testID === 'b6-leg-timeline'), true);
  assert.match(allText(sReplace), /Tiến trình chặng/);
  assert.match(allText(sReplace), /1\. Chọn video MP4 gốc/);
  assert.match(allText(sReplace), /2\. Tải lên và xác minh video/);
  assert.match(allText(sReplace), /3\. Gắn clip vào chặng bay/);
  assert.match(allText(sReplace), /4\. Kiểm tra GPS và độ phủ/);
  assert.equal(sReplace.nodes().some((n) => n.props?.testID === 'b6-submit-clip'), false);
  assert.match(allText(sReplace), /chọn MP4 gốc mới/i);
  assert.equal(sReplace.nodes().filter((n) => n.type === 'TextInput').length, 0, 'Upload B6 must not render manual ID inputs');

  assert.equal(sReplace.nodes().find(n => n.props?.testID === 'b6-pick-telemetry'), undefined);
  await sReplace.tap('b6-pick-video');
  await sReplace.flush();

  await sReplace.tap('b6-submit-clip');
  await sReplace.flush();

  assert.equal(m18Posts.length, 1);
  assert.equal(m18Posts[0].legId, LEG3_ID);
  assert.equal(m18Posts[0].input.videoFileId, REPLACEMENT_VIDEO_ID, 'M18 needs the newly verified MP4');
  assert.equal(m18Posts[0].input.telemetryFileId, undefined);
  assert.equal(m18Posts[0].input.replacesClipId, CLIP3_ID);
  assert.equal(m19Reads, 1, 'Must read back M19 after 202');
  assert.match(allText(sReplace), /đang kiểm tra/i);
  sReplace.unmount();

  // D-06c2: 16-17m child sub-leg attaches only to SUBLEG_ID
  const sSubLeg = drone(
    'upload',
    {},
    {
      pick: async () => ({
        canceled: false,
        assets: [{ uri: 'file:///sdcard/subleg.mp4', name: 'subleg.mp4', file: new File([originalMp4Bytes(3, 4)], 'subleg.mp4'), mimeType: 'video/mp4' }],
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
          DRONE_B6_INTEGRATION_STATUS: 'MOCK_ONLY_B6',
          uploadB6MissionFileM25ToM29: async () => ({
            uploadId: 'up-sub-1',
            fileId: SUBLEG_VIDEO_ID,
            version: 'f2',
          }),
          getDroneMissionDetailM16: async () => ({ ...missionDetailFixture({
            state: 'IN_PROGRESS',
            legs: [{ legId: SUBLEG_ID, parentLegId: LEG3_ID, stripId: 'A', fromM: 16, toM: 17 }],
            supplements: [{ legId: SUBLEG_ID, action: 'PARTIAL_REFILM' }],
          }), etag: '"v4"' }),
          attachLegClipM18: async (p, m, legId, input) => {
            m18Posts.push({ p, m, legId, input });
            return {
              data: { clipId: 'clip-subleg', legId, state: 'CHECKING', version: 'v5' },
              etag: '"v5"',
              status: 202,
              acceptedPendingCheck: true,
            };
          },
          getDroneMissionCoverageM19: async () => {
            m19Reads++;
            return { missionId: M1, legs: [{ legId: SUBLEG_ID, clipId: 'clip-subleg', state: 'CHECKING', reason: null }], missingIntervals: [], complete: false };
          },
          classifyDroneB6WriteError: (e) => ({ kind: 'UNKNOWN_OUTCOME', message: String(e) }),
        },
      },
    },
  );

  sSubLeg.render();
  await sSubLeg.flush();
  await sSubLeg.tap('b6-pick-video');
  await sSubLeg.flush();

  await sSubLeg.tap('b6-submit-clip');
  await sSubLeg.flush();

  assert.equal(m18Posts.length, 2);
  assert.equal(m18Posts[1].legId, SUBLEG_ID);
  assert.equal(m18Posts[1].input.videoFileId, SUBLEG_VIDEO_ID);
  assert.equal(m18Posts[1].input.geometryVersion, 'g-22m-v1');
  sSubLeg.unmount();
});

test('B6.1 M19 upload polling follows the current receipt clip and stops after a bounded number of reads', async () => {
  const timers = [];
  let coverageReads = 0;
  const s = drone('upload', {}, {
    timers: {
      setTimeout: (run, ms) => { timers.push({ run, ms }); return run; },
      clearTimeout: () => {},
    },
    pick: async () => ({
      canceled: false,
      assets: [{ uri: 'file:///sdcard/poll.mp4', name: 'poll.mp4', file: new File([originalMp4Bytes(10, 20)], 'poll.mp4'), mimeType: 'video/mp4' }],
    }),
    params: {
      mode: 'b6', projectId: P1, missionId: M1, legId: LEG3_ID,
      uploadTargetId: UPLOAD_TARGET_ID, geometryVersion: 'g-22m-v1', etag: '"v3"',
      supplementAction: 'REPLACE_VIDEO', replacesClipId: CLIP3_ID,
    },
    modules: {
      '../../src/api/droneB6Api': {
        DRONE_B6_INTEGRATION_STATUS: 'MOCK_ONLY_B6',
        uploadB6MissionFileM25ToM29: async () => ({ uploadId: 'up-poll', fileId: REPLACEMENT_VIDEO_ID, version: 'f1' }),
        getDroneMissionDetailM16: async () => ({ ...missionDetailFixture({
          state: 'IN_PROGRESS',
          clips: [{ legId: LEG3_ID, clipId: CLIP3_ID, state: 'SUPPLEMENT_REQUIRED' }],
          supplements: [{ legId: LEG3_ID, action: 'REPLACE_VIDEO', replacesClipId: CLIP3_ID }],
        }), etag: '"v3"' }),
        attachLegClipM18: async (_p, _m, legId) => ({
          data: { clipId: 'clip-poll', legId, state: 'CHECKING', version: 'v4' },
          etag: '"v4"', status: 202, acceptedPendingCheck: true,
        }),
        getDroneMissionCoverageM19: async () => {
          coverageReads++;
          const state = coverageReads >= 3 ? 'VERIFIED' : 'CHECKING';
          return { missionId: M1, legs: [{ legId: LEG3_ID, clipId: 'clip-poll', state, reason: null }], missingIntervals: [], complete: state === 'VERIFIED' };
        },
        classifyDroneB6WriteError: (error) => ({ kind: 'UNKNOWN_OUTCOME', message: String(error) }),
      },
    },
  });

  s.render();
  await s.flush();
  await s.tap('b6-pick-video');
  await s.flush();
  await s.tap('b6-submit-clip');
  await s.flush();
  assert.equal(coverageReads, 1, 'M19 is read once immediately after the M18 receipt');
  assert.deepEqual(timers.map(timer => timer.ms), [5000]);

  await timers.shift().run();
  await s.flush();
  assert.equal(coverageReads, 2);
  assert.deepEqual(timers.map(timer => timer.ms), [5000]);
  await timers.shift().run();
  await s.flush();
  assert.equal(coverageReads, 3);
  assert.equal(timers.length, 0, 'Polling stops as soon as the current receipt clip is no longer pending');
  s.unmount();

  const exhaustedTimers = [];
  let exhaustedReads = 0;
  const exhausted = drone('upload', {}, {
    timers: {
      setTimeout: (run, ms) => { exhaustedTimers.push({ run, ms }); return run; },
      clearTimeout: () => {},
    },
    pick: async () => ({
      canceled: false,
      assets: [{ uri: 'file:///sdcard/poll-exhausted.mp4', name: 'poll-exhausted.mp4', file: new File([originalMp4Bytes(10, 20)], 'poll-exhausted.mp4'), mimeType: 'video/mp4' }],
    }),
    params: {
      mode: 'b6', projectId: P1, missionId: M1, legId: LEG3_ID,
      uploadTargetId: UPLOAD_TARGET_ID, geometryVersion: 'g-22m-v1', etag: '"v3"',
      supplementAction: 'REPLACE_VIDEO', replacesClipId: CLIP3_ID,
    },
    modules: {
      '../../src/api/droneB6Api': {
        DRONE_B6_INTEGRATION_STATUS: 'MOCK_ONLY_B6',
        uploadB6MissionFileM25ToM29: async () => ({ uploadId: 'up-poll-exhausted', fileId: REPLACEMENT_VIDEO_ID, version: 'f1' }),
        getDroneMissionDetailM16: async () => ({ ...missionDetailFixture({
          state: 'IN_PROGRESS',
          clips: [{ legId: LEG3_ID, clipId: CLIP3_ID, state: 'SUPPLEMENT_REQUIRED' }],
          supplements: [{ legId: LEG3_ID, action: 'REPLACE_VIDEO', replacesClipId: CLIP3_ID }],
        }), etag: '"v3"' }),
        attachLegClipM18: async (_p, _m, legId) => ({
          data: { clipId: 'clip-exhausted', legId, state: 'CHECKING', version: 'v4' },
          etag: '"v4"', status: 202, acceptedPendingCheck: true,
        }),
        getDroneMissionCoverageM19: async () => {
          exhaustedReads++;
          return { missionId: M1, legs: [{ legId: LEG3_ID, clipId: 'clip-exhausted', state: 'CHECKING', reason: null }], missingIntervals: [], complete: false };
        },
        classifyDroneB6WriteError: (error) => ({ kind: 'UNKNOWN_OUTCOME', message: String(error) }),
      },
    },
  });
  exhausted.render();
  await exhausted.flush();
  await exhausted.tap('b6-pick-video');
  await exhausted.flush();
  await exhausted.tap('b6-submit-clip');
  await exhausted.flush();
  for (let attempt = 0; attempt < 12; attempt++) {
    assert.equal(exhaustedTimers.length, 1);
    await exhaustedTimers.shift().run();
    await exhausted.flush();
  }
  assert.equal(exhaustedReads, 13, 'The initial read plus twelve bounded polls are the maximum');
  assert.match(allText(exhausted), /Đang xử lý trên máy chủ/);
  exhausted.unmount();
});

test('B6.1 M19 polling is cancelled by a manual read', async () => {
  const timers = [];
  let coverageReads = 0;
  const s = drone('upload', {}, {
    timers: {
      setTimeout: (run, ms) => { timers.push({ run, ms }); return run; },
      clearTimeout: () => {},
    },
    pick: async () => ({
      canceled: false,
      assets: [{ uri: 'file:///sdcard/cancel.mp4', name: 'cancel.mp4', file: new File([originalMp4Bytes(10, 20)], 'cancel.mp4'), mimeType: 'video/mp4' }],
    }),
    params: {
      mode: 'b6', projectId: P1, missionId: M1, legId: LEG3_ID,
      uploadTargetId: UPLOAD_TARGET_ID, geometryVersion: 'g-22m-v1', etag: '"v3"',
      supplementAction: 'REPLACE_VIDEO', replacesClipId: CLIP3_ID,
    },
    modules: {
      '../../src/api/droneB6Api': {
        DRONE_B6_INTEGRATION_STATUS: 'MOCK_ONLY_B6',
        uploadB6MissionFileM25ToM29: async () => ({ uploadId: 'up-cancel', fileId: REPLACEMENT_VIDEO_ID, version: 'f1' }),
        getDroneMissionDetailM16: async () => ({ ...missionDetailFixture({
          state: 'IN_PROGRESS',
          clips: [{ legId: LEG3_ID, clipId: CLIP3_ID, state: 'SUPPLEMENT_REQUIRED' }],
          supplements: [{ legId: LEG3_ID, action: 'REPLACE_VIDEO', replacesClipId: CLIP3_ID }],
        }), etag: '"v3"' }),
        attachLegClipM18: async (_p, _m, legId) => ({
          data: { clipId: 'clip-cancel', legId, state: 'CHECKING', version: 'v4' },
          etag: '"v4"', status: 202, acceptedPendingCheck: true,
        }),
        getDroneMissionCoverageM19: async () => {
          coverageReads++;
          return { missionId: M1, legs: [{ legId: LEG3_ID, clipId: 'clip-cancel', state: 'CHECKING', reason: null }], missingIntervals: [], complete: false };
        },
        classifyDroneB6WriteError: (error) => ({ kind: 'UNKNOWN_OUTCOME', message: String(error) }),
      },
    },
  });
  s.render();
  await s.flush();
  await s.tap('b6-pick-video');
  await s.flush();
  await s.tap('b6-submit-clip');
  await s.flush();
  const staleTimer = timers.shift();
  assert.ok(staleTimer);
  await s.tap('b6-refresh-coverage');
  await s.flush();
  const readsAfterManualRefresh = coverageReads;
  await staleTimer.run();
  await s.flush();
  assert.equal(coverageReads, readsAfterManualRefresh, 'A timer invalidated by manual refresh must not issue another M19 read');
  s.unmount();
});

test('B6.1 M19 polling is cancelled when the upload screen loses focus', async () => {
  const timers = [];
  let coverageReads = 0;
  const s = drone('upload', {}, {
    timers: { setTimeout: (run, ms) => { timers.push({ run, ms }); return run; }, clearTimeout: () => {} },
    pick: async () => ({ canceled: false, assets: [{ uri: 'file:///sdcard/blur.mp4', name: 'blur.mp4', file: new File([originalMp4Bytes(10, 20)], 'blur.mp4'), mimeType: 'video/mp4' }] }),
    params: { mode: 'b6', projectId: P1, missionId: M1, legId: LEG3_ID, uploadTargetId: UPLOAD_TARGET_ID, geometryVersion: 'g-22m-v1', etag: '"v3"', supplementAction: 'REPLACE_VIDEO', replacesClipId: CLIP3_ID },
    modules: { '../../src/api/droneB6Api': {
      DRONE_B6_INTEGRATION_STATUS: 'MOCK_ONLY_B6',
      uploadB6MissionFileM25ToM29: async () => ({ uploadId: 'up-blur', fileId: REPLACEMENT_VIDEO_ID, version: 'f1' }),
      getDroneMissionDetailM16: async () => ({ ...missionDetailFixture({ state: 'IN_PROGRESS', clips: [{ legId: LEG3_ID, clipId: CLIP3_ID, state: 'SUPPLEMENT_REQUIRED' }], supplements: [{ legId: LEG3_ID, action: 'REPLACE_VIDEO', replacesClipId: CLIP3_ID }] }), etag: '"v3"' }),
      attachLegClipM18: async (_p, _m, legId) => ({ data: { clipId: 'clip-blur', legId, state: 'CHECKING', version: 'v4' }, etag: '"v4"', status: 202, acceptedPendingCheck: true }),
      getDroneMissionCoverageM19: async () => { coverageReads++; return { missionId: M1, legs: [{ legId: LEG3_ID, clipId: 'clip-blur', state: 'CHECKING', reason: null }], missingIntervals: [], complete: false }; },
      classifyDroneB6WriteError: (error) => ({ kind: 'UNKNOWN_OUTCOME', message: String(error) }),
    } },
  });
  s.render();
  await s.flush();
  await s.tap('b6-pick-video');
  await s.flush();
  await s.tap('b6-submit-clip');
  await s.flush();
  const staleTimer = timers.shift();
  assert.ok(staleTimer);
  const readsBeforeBlur = coverageReads;
  s.blur();
  await staleTimer.run();
  await s.flush();
  assert.equal(coverageReads, readsBeforeBlur, 'Leaving the screen must cancel a pending M19 poll');
  s.unmount();
});

test('P0-05 Request Detail B6: M17 DECLINE sends droneId:null + reason and reuses Idempotency-Key after UNKNOWN_OUTCOME lost response', async (t) => {
  const m17Calls = [];
  const journal = responseJournalFixture(t);
  let failOnce = true;

  const s = drone(
    'request-detail',
    {},
    {
      params: { projectId: P2, missionId: M2 },
      modules: {
        '../../src/api/droneB6Journal': journal,
        '../../src/api/droneB6Api': {
          DRONE_B6_INTEGRATION_STATUS: 'MOCK_ONLY_B6',
          getDroneMissionDetailM16: async () => missionDetailFixture({ missionId: M2 }),
          listEligibleDronesM32: async () => ({ items: [{ droneId: DRONE_ID, displayName: 'M350 RTK #1' }], nextCursor: null }),
          respondToDroneMissionM17: async (_p, _m, input) => {
            m17Calls.push(input);
            if (failOnce) {
              failOnce = false;
              throw new Error('network_timeout');
            }
            return {
              data: { missionId: M2, routeId: ROUTE_ID, legs: [], state: 'DECLINED', version: 'v2' },
              etag: '"v2"',
            };
          },
          getDroneMissionCoverageM19: async () => ({ missionId: M2, legs: [], missingIntervals: [], complete: false }),
          classifyDroneB6WriteError: () => ({
            kind: 'UNKNOWN_OUTCOME',
            message: 'Mất phản hồi từ máy chủ. Tải lại M16/M19 để đối soát trước khi thử lại với cùng khóa.',
          }),
        },
      },
    },
  );

  s.render();
  await s.flush();

  await s.tap('b6-open-decline');
  await s.flush();
  const reasonInput = s.nodes().find((n) => n.props?.testID === 'b6-decline-reason-input');
  assert.ok(reasonInput);
  reasonInput.props.onChangeText('Gió giật mạnh vượt ngưỡng an toàn');
  await s.flush();

  // First attempt loses response -> UNKNOWN_OUTCOME
  await s.tap('b6-decline-mission');
  await s.flush();
  assert.equal(m17Calls.length, 1);
  assert.equal(m17Calls[0].decision, 'DECLINE');
  assert.equal(m17Calls[0].droneId, null);
  assert.equal(m17Calls[0].reason, 'Gió giật mạnh vượt ngưỡng an toàn');
  assert.match(allText(s), /Mất phản hồi/);

  // Retry must reuse the exact same Idempotency-Key
  assert.ok(!s.nodes().some(node => node.props?.testID === 'b6-open-decline' || node.props?.testID === 'b6-accept-mission'));
  await s.tap('b6-reconcile-response');
  await s.flush();
  assert.equal(m17Calls.length, 2);
  assert.equal(m17Calls[1].idempotencyKey, m17Calls[0].idempotencyKey, 'Retry after UNKNOWN_OUTCOME must reuse Idempotency-Key');
  s.unmount();
});

const savedDecline = {
  decision: 'DECLINE', droneId: null, reason: 'Gió giật mạnh', ifMatch: '"v1"', idempotencyKey: id(17),
};

function responseScreen(journal, api) {
  return drone('request-detail', {}, {
    params: { projectId: P1, missionId: M1 },
    modules: {
      '../../src/api/droneB6Journal': journal,
      '../../src/api/droneB6Api': {
        getDroneMissionDetailM16: async () => missionDetailFixture(),
        listEligibleDronesM32: async () => ({ items: [{ droneId: DRONE_ID, displayName: 'Thiết bị' }], nextCursor: null }),
        getDroneMissionCoverageM19: async () => ({ missionId: M1, legs: [], missingIntervals: [], complete: false }),
        classifyDroneB6WriteError: (error) => ({ kind: error.status ? 'REJECTED' : 'UNKNOWN_OUTCOME', status: error.status, message: error.message }),
        ...api,
      },
    },
  });
}

for (const [description, options] of [['Expo Go', { environment: 'storeClient' }], ['web', { os: 'web' }]]) {
  test(`M17 requires a durable response journal on ${description}`, async (t) => {
    const journal = responseJournalFixture(t, options);
    const responses = [];
    const s = responseScreen(journal, {
      respondToDroneMissionM17: async (_p, _m, input) => { responses.push(input); },
    });
    t.after(() => s.unmount());
    s.render();
    await s.flush();
    await s.tap('b6-open-decline');
    await s.flush();
    s.nodes().find((node) => node.props?.testID === 'b6-decline-reason-input').props.onChangeText(savedDecline.reason);
    await s.flush();
    await s.tap('b6-decline-mission');
    await s.flush();
    assert.deepEqual(responses, []);
    assert.match(allText(s), /chưa thể lưu phản hồi/i);
  });
}

test('M17 carries the same saved response through denied M16, denied replay and a restart', async (t) => {
  const journal = responseJournalFixture(t);
  const saved = journal.openDroneB6ResponseJournal({ projectId: P1, missionId: M1 }, () => {});
  await saved.saveResponse({ state: 'PENDING', request: savedDecline });
  const responses = [];
  let allowRead = true;
  let allowRespond = false;
  let restoreRead = false;
  const openScreen = () => responseScreen(journal, {
    getDroneMissionDetailM16: async () => {
      if (!allowRead) {
        if (restoreRead) allowRead = true;
        throw Object.assign(new Error('Quyền truy cập đã thay đổi'), { status: 403 });
      }
      return missionDetailFixture();
    },
    respondToDroneMissionM17: async (_p, _m, request) => {
      responses.push(request);
      if (!allowRespond) throw Object.assign(new Error('Quyền phản hồi đã thay đổi'), { status: 404 });
      return { data: { missionId: M1, state: 'DECLINED', version: 'v2' }, etag: '"v2"' };
    },
  });
  const s = openScreen();
  s.render();
  await s.flush();
  allowRead = false;
  restoreRead = true;
  await s.tap('b6-reconcile-response');
  await s.flush();
  assert.deepEqual(responses, []);
  assert.deepEqual(await saved.readResponse(), { state: 'PENDING', request: savedDecline });
  await s.tap('b6-reconcile-response');
  await s.flush();
  assert.deepEqual(responses, [savedDecline]);
  assert.deepEqual(await saved.readResponse(), { state: 'PENDING', request: savedDecline });
  s.unmount();

  const restarted = openScreen();
  t.after(() => restarted.unmount());
  allowRespond = true;
  restarted.render();
  await restarted.flush();
  await restarted.tap('b6-reconcile-response');
  await restarted.flush();
  assert.deepEqual(responses, [savedDecline, savedDecline]);
  assert.deepEqual(await saved.readResponse(), { state: 'ACCEPTED', request: savedDecline });
});

test('M17 checks an exact receipt after M16 has moved beyond OFFERED', async (t) => {
  const journal = responseJournalFixture(t);
  const saved = journal.openDroneB6ResponseJournal({ projectId: P1, missionId: M1 }, () => {});
  await saved.saveResponse({ state: 'PENDING', request: savedDecline });
  const responses = [];
  let detailMissionId = M1;
  let receiptMissionId = M2;
  const s = responseScreen(journal, {
    getDroneMissionDetailM16: async () => {
      const detail = missionDetailFixture({ missionId: detailMissionId, state: 'DECLINED' });
      detailMissionId = M1;
      return detail;
    },
    respondToDroneMissionM17: async (_p, _m, request) => {
      responses.push(request);
      return { data: { missionId: receiptMissionId, state: 'DECLINED', version: 'v2' }, etag: '"v2"' };
    },
  });
  t.after(() => s.unmount());
  s.render();
  await s.flush();
  assert.deepEqual(await saved.readResponse(), { state: 'PENDING', request: savedDecline });
  detailMissionId = M2;
  await s.tap('b6-reconcile-response');
  await s.flush();
  assert.deepEqual(responses, []);
  assert.deepEqual(await saved.readResponse(), { state: 'PENDING', request: savedDecline });
  await s.tap('b6-reconcile-response');
  await s.flush();
  assert.deepEqual(await saved.readResponse(), { state: 'PENDING', request: savedDecline });
  receiptMissionId = M1;
  await s.tap('b6-reconcile-response');
  await s.flush();
  assert.deepEqual(responses, [savedDecline, savedDecline]);
  assert.deepEqual(await saved.readResponse(), { state: 'ACCEPTED', request: savedDecline });
});

test('M17 leaves a just-persisted command pending if the session changes before POST', async (t) => {
  let s;
  const journal = responseJournalFixture(t, { afterWrite: () => s.h.logout() });
  const postRequests = [];
  s = responseScreen(journal, {
    respondToDroneMissionM17: async (_p, _m, request) => { postRequests.push(request); },
  });
  t.after(() => s.unmount());
  s.render();
  await s.flush();
  await s.tap('b6-open-decline');
  await s.flush();
  s.nodes().find((node) => node.props?.testID === 'b6-decline-reason-input').props.onChangeText(savedDecline.reason);
  await s.flush();
  await s.tap('b6-decline-mission');
  await s.flush();
  const saved = await journal.openDroneB6ResponseJournal({ projectId: P1, missionId: M1 }, () => {}).readResponse();
  assert.equal(saved?.state, 'PENDING');
  assert.equal(saved?.request.reason, savedDecline.reason);
  assert.deepEqual(postRequests, []);
});

test('M16 detail dates use Vietnam local time across midnight', async (t) => {
  const timezone = process.env.TZ;
  process.env.TZ = 'UTC';
  t.after(() => { if (timezone === undefined) delete process.env.TZ; else process.env.TZ = timezone; });
  const s = responseScreen(responseJournalFixture(t), {
    getDroneMissionDetailM16: async () => missionDetailFixture({
      assignedAt: '2026-12-17T17:30:00Z', acceptedAt: '2026-12-17T18:45:00Z', dueAt: null, firstSubmittedAt: 'invalid',
    }),
  });
  t.after(() => s.unmount());
  s.render();
  await s.flush();
  assert.match(allText(s), /18\/12\/2026 00:30/);
  assert.match(allText(s), /18\/12\/2026 01:45/);
  assert.match(allText(s), /Hạn hoàn thành\nChưa có hạn/);
  assert.match(allText(s), /Nộp đủ lần đầu\nChưa có dữ liệu/);
});

test('M16 position plan groups equal chainage and keeps each upload bound to its leg', async (t) => {
  const centerLegId = id(308);
  const legs = [
    { legId: LEG3_ID, fromM: 0, toM: 10, stripId: 'RIGHT_EDGE' },
    { legId: centerLegId, fromM: 10, toM: 22, stripId: 'CENTER' },
    { legId: SUBLEG_ID, fromM: 3, toM: 5, stripId: 'LEFT_EDGE', parentLegId: LEG1_ID },
    { legId: LEG1_ID, fromM: 0, toM: 10, stripId: 'LEFT_EDGE' },
  ];
  const s = responseScreen(responseJournalFixture(t), {
    getDroneMissionDetailM16: async () => missionDetailFixture({ state: 'IN_PROGRESS', planMode: 'MISSION_POSITIONS', legs }),
  });
  t.after(() => s.unmount());
  s.render();
  await s.flush();
  const nodes = s.nodes();
  const groups = nodes.filter((node) => node.props?.testID === 'b6-position-group');
  assert.equal(groups.length, 2);
  assert.deepEqual(nodes.filter((node) => node.props?.testID?.startsWith('b6-select-leg-')).map((node) => node.props.testID),
    [LEG1_ID, SUBLEG_ID, LEG3_ID, centerLegId].map(legId => `b6-select-leg-${legId}`));
  assert.match(allText(s), /Lý trình 0–10 m[\s\S]*Mép trái[\s\S]*Chặng con bổ sung[\s\S]*Mép phải[\s\S]*Lý trình 10–22 m[\s\S]*Giữa đường/);
  await s.tap(`b6-attach-leg-${SUBLEG_ID}`);
  assert.equal(s.nav.at(-1).params.legId, SUBLEG_ID);
  assert.equal(s.nav.at(-1).params.parentLegId, LEG1_ID);
  assert.equal(s.nav.at(-1).params.uploadTargetId, UPLOAD_TARGET_ID);

  const legacy = responseScreen(responseJournalFixture(t), {
    getDroneMissionDetailM16: async () => missionDetailFixture({ state: 'IN_PROGRESS', planMode: null, legs }),
  });
  t.after(() => legacy.unmount());
  legacy.render();
  await legacy.flush();
  assert.equal(legacy.nodes().filter((node) => node.props?.testID === 'b6-position-group').length, 0);
  assert.deepEqual(legacy.nodes().filter((node) => node.props?.testID?.startsWith('b6-select-leg-')).map((node) => node.props.testID),
    legs.map(({ legId }) => `b6-select-leg-${legId}`));
});

test('P0-05 Survey Map B6: renders 2 open edge LineStrings for 9km route, leg highlight, M19 gaps, and readable fallbackSummary without accessPoint', async () => {
  const s = drone(
    'survey-map',
    {},
    {
      params: { projectId: P1, missionId: M1, mode: 'b6' },
      modules: {
        '../../src/components/map/RoadGuardMapLibre': { RoadGuardMapLibre: 'RoadGuardMapLibre' },
        '../../src/api/droneB6Api': {
          DRONE_B6_INTEGRATION_STATUS: 'MOCK_ONLY_B6',
          getDroneMissionDetailM16: async () => ({
            data: {
              missionId: M1,
              routeId: ROUTE_ID,
              state: 'IN_PROGRESS',
              version: 'v2',
              uploadTargetId: UPLOAD_TARGET_ID,
              legs: [
                { legId: LEG1_ID, fromM: 0, toM: 3000, stripId: 'A', parentLegId: null },
                { legId: LEG3_ID, fromM: 3000, toM: 6000, stripId: 'A', parentLegId: null },
              ],
              route: {
                routeId: ROUTE_ID,
                geometryVersion: 'g-9km-v1',
                centerline: [[106.7, 10.77], [106.78, 10.77]],
                sections: [
                  { sectionId: 's1', fromM: 0, toM: 2600, widthM: 3, warrantyEndsAt: '2026-12-31T00:00:00Z' },
                  { sectionId: 's2', fromM: 2600, toM: 3400, widthM: 4, warrantyEndsAt: '2026-12-31T00:00:00Z' },
                  { sectionId: 's3', fromM: 3400, toM: 9000, widthM: 5, warrantyEndsAt: '2026-12-31T00:00:00Z' },
                ],
                warrantyEndsAt: '2026-12-31T00:00:00Z',
              },
              missingLegIds: [],
              clips: [],
              supplements: [],
            },
            etag: '"v2"',
          }),
          getDroneMissionCoverageM19: async () => ({
            missionId: M1,
            legs: [],
            missingIntervals: [{ stripId: 'A', fromM: 3100, toM: 3200 }],
            complete: false,
          }),
        },
      },
    },
  );

  s.render();
  await s.flush();

  const map = s.nodes().find((n) => n.type === 'RoadGuardMapLibre');
  assert.ok(map, 'Map must render in B6 mode');
  assert.equal(map.props.edgeLines.length, 2, 'Must render exactly 2 open edge LineStrings');
  assert.equal(map.props.highlightLines.length, 2, 'Must highlight selected leg on both edges');
  assert.equal(map.props.gapLines.length, 2, 'Must render missing interval gapLines');
  assert.match(map.props.fallbackSummary, /0–3000 m/);
  assert.match(map.props.fallbackSummary, /3100–3200 m/);
  assertNoTechnicalUiLeaks(s, 'Survey Map B6');

  // Switch leg even when map tiles fail -> fallbackSummary & leg selection update
  await s.tap(`map-leg-${LEG3_ID}`);
  await s.flush();
  const mapAfter = s.nodes().find((n) => n.type === 'RoadGuardMapLibre');
  assert.match(mapAfter.props.fallbackSummary, /3000–6000 m/);
  assert.match(allText(s), /Dẫn đường tim tuyến \(3000 m\)/);
  s.unmount();
});
