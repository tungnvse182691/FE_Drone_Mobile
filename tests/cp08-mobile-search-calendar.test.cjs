'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { harness, screen } = require('./helpers/roadfe-screen.cjs');

const missionId = 'f22c7056-511b-428e-a5d0-2d1883b0f552';
const projectId = '6aa0c5d5-bc32-5ba5-b5db-366760cad63f';
const shortCode = 'K7M3P';
const otherId = 'a33d8167-622c-439f-b6e1-3e2994c1a663';
const mission = { missionId, projectId, missionCode: shortCode, state: 'ACCEPTED', legs: [] };
const byId = (s, id) => s.nodes().find(node => node.props?.testID === id);
const input = (s) => s.nodes().find(node => node.type === 'TextInput');
const row = (s, id = missionId) => byId(s, `b6-mission-${projectId}-${id}`);
const text = (s) => s.nodes().filter(node => node.type === 'Text')
  .map(node => node.props.children.flat().filter(value => typeof value !== 'object').join('')).join('\n');

function clock(instant = '2026-12-20T16:59:58Z') {
  let now = Date.parse(instant);
  let next = 0;
  const jobs = new Map();
  return {
    timers: {
      Date: class extends Date {
        constructor(...args) { super(...(args.length ? args : [now])); }
        static now() { return now; }
      },
      setTimeout(fn, delay) { jobs.set(++next, { fn, delay }); return next; },
      clearTimeout(id) { jobs.delete(id); },
    },
    setTime(instant) { now = Date.parse(instant); },
    runDelay(delay) {
      for (const [id, job] of [...jobs]) if (job.delay === delay) { jobs.delete(id); job.fn(); }
    },
  };
}

function operator(file, time, listDroneMissionsM15, params = {}) {
  const { vietnamDayKey } = harness().load('src/hooks/useVietnamMidnightRefresh.ts');
  const s = screen(`app/(drone)/${file}.tsx`, {
    params,
    timers: time.timers,
    modules: {
      '../../src/components/AppHeader': { AppHeader: 'AppHeader' },
      '../../src/components/Card': { Card: 'Card' },
      '../../src/components/EmptyState': { EmptyState: 'EmptyState' },
      '../../src/components/drone/OperatorTaskRow': { OperatorTaskSkeleton: 'OperatorTaskSkeleton' },
      '../../src/api/droneB6Api': {
        listDroneMissionsM15,
        getDroneMissionDetailM16: async () => assert.fail('Mission lists must only read M15'),
        getDroneMissionCoverageM19: async () => assert.fail('Mission lists must only read M15'),
      },
    },
    moduleFactories: {
      '../../src/hooks/useVietnamMidnightRefresh': () => ({
        vietnamDayKey,
        useVietnamMidnightRefresh: (_enabled, refresh) => { s.refreshDay = refresh; },
      }),
    },
  });
  s.h.login('DRONE_OPERATOR', projectId);
  return s;
}

test('M15 and M16 plan mode retains exact legs and groups position slots without losing children', async () => {
  const leg = (legId, fromM, toM, stripId, parentLegId) => ({ legId, fromM, toM, stripId, parentLegId });
  const legs = [leg('center', 3000, 4000, 'CENTER'), leg('right', 0, 3000, 'RIGHT_LANE'),
    leg('orphan', 10, 20, 'LEFT_LANE', 'missing'), leg('redo', 50, 70, 'LEFT_LANE', 'left'),
    leg('left', 0, 3000, 'LEFT_LANE')];
  const wire = { ...mission, planMode: 'MISSION_POSITIONS', legs };
  const h = harness();
  h.client.get = async (path) => ({ data: path === '/me/drone-missions' ? { items: [wire] } : wire, headers: {} });
  const api = h.load('src/api/droneB6Api.ts');
  const geometry = h.load('src/api/droneB6Geometry.ts');
  const list = await api.listDroneMissionsM15();
  const detail = await api.getDroneMissionDetailM16(projectId, missionId);
  assert.equal(list.items[0].planMode, 'MISSION_POSITIONS');
  assert.equal(detail.data.planMode, 'MISSION_POSITIONS');
  const groupedIds = mode => JSON.stringify(geometry.groupDroneB6Legs(detail.data.legs, mode)
    .map(group => group.map(({ legId }) => legId)));
  assert.equal(groupedIds(detail.data.planMode), JSON.stringify([['left', 'redo', 'right'], ['center'], ['orphan']]));
  for (const fallback of [undefined, null, 'FUTURE_MODE']) {
    assert.equal(groupedIds(fallback), JSON.stringify(legs.map(({ legId }) => [legId])));
  }
});

test('Operator Home labels deadlines in Vietnam time and follows rollover only in the default week', async (t) => {
  const time = clock();
  const s = operator('home', time, async () => ({ items: [
    { ...mission, dueAt: '2026-12-20T17:15:00Z', firstSubmittedAt: '2026-12-20T16:30:00Z' },
    { ...mission, missionId: otherId, dueAt: '2026-12-20T15:30:00Z', isLate: true },
  ], nextCursor: null }));
  t.after(() => s.unmount());
  s.render();
  await s.flush();
  assert.equal(byId(s, 'b6-cal-day-0').props.accessibilityLabel, 'T2 ngày 14');
  assert.doesNotMatch(text(s), /00:15/);
  assert.doesNotMatch(text(s), /độ phủ|nộp bù/i);
  assert.equal(byId(s, 'b6-scope-gap').props.accessibilityLabel, 'Quá hạn: 1');
  await s.tap('b6-quick-supplement');
  assert.equal(JSON.stringify(s.nav.at(-1)), JSON.stringify({ pathname: '/(drone)/requests', params: { filter: 'submitted' } }));
  time.setTime('2026-12-20T17:00:01Z');
  s.refreshDay();
  await s.flush();
  assert.equal(byId(s, 'b6-cal-day-0').props.accessibilityLabel, 'T2 ngày 21');
  assert.equal(byId(s, 'b6-cal-day-0').props.accessibilityState.selected, true);
  assert.match(text(s), /00:15/);
  assert.ok(s.nodes().some(node => node.props?.accessibilityLabel === '1/1 chuyến đến hạn đã nộp clip'));
  await s.tap('b6-cal-prev');
  await s.flush();
  time.setTime('2026-12-27T17:00:01Z');
  s.refreshDay();
  await s.flush();
  assert.equal(byId(s, 'b6-cal-day-0').props.accessibilityLabel, 'T2 ngày 14');
  await s.tap('b6-cal-today');
  await s.flush();
  assert.equal(byId(s, 'b6-cal-day-0').props.accessibilityLabel, 'T2 ngày 28');
});

test('Operator search trusts exact M15 UUID and code hits and offers the next page through a local status filter', async (t) => {
  const time = clock();
  const calls = [];
  let failPage = true;
  const s = operator('requests', time, async (cursor, _limit, search) => {
    calls.push([cursor, search]);
    if (search === missionId || search === shortCode) return { items: [mission], nextCursor: null };
    if (cursor === 'opaque' && failPage) throw new Error('fixture network error');
    if (cursor === 'opaque') return { items: [mission], nextCursor: null };
    return { items: [{ ...mission, missionId: otherId, firstSubmittedAt: '2026-12-20T16:30:00Z' }], nextCursor: 'opaque' };
  });
  t.after(() => s.unmount());
  s.render();
  await s.flush();
  assert.ok(!row(s, otherId));
  await s.tap('b6-survey-load-more');
  await s.flush();
  assert.match(text(s), /Không tải thêm được chuyến bay/);
  failPage = false;
  await s.tap('b6-survey-load-more');
  await s.flush();
  assert.deepEqual(calls.slice(1, 3), [['opaque', undefined], ['opaque', undefined]]);
  assert.ok(row(s));
  assert.match(input(s).props.placeholder, /mã chuyến.*UUID/i);
  for (const value of [missionId, shortCode]) {
    input(s).props.onChangeText(` ${value} `);
    s.render();
    assert.ok(!row(s), 'hide previous query results while debouncing');
    time.runDelay(300);
    await s.flush();
    assert.ok(row(s), 'render an exact server match');
    assert.deepEqual(calls.at(-1), [null, value]);
  }
  input(s).props.onChangeText(otherId);
  s.render();
  s.h.login('DRONE_OPERATOR', otherId);
  time.runDelay(300);
  s.render();
  await s.flush();
  assert.ok(!calls.some(([,search]) => search === otherId));
  assert.equal(input(s).props.value, '');
  assert.doesNotMatch(text(s), /đạt độ phủ/i);
});

test('Operator review shortcut lands in submitted missions using M15 firstSubmittedAt', async (t) => {
  const time = clock();
  const s = operator('requests', time, async () => ({ items: [mission, {
    ...mission, missionId: otherId, firstSubmittedAt: '2026-12-20T16:30:00Z',
  }], nextCursor: null }), { filter: 'submitted' });
  t.after(() => s.unmount());
  s.render();
  await s.flush();
  assert.ok(row(s, otherId));
  assert.ok(!row(s));
  assert.match(text(s), /Đã nộp clip/);
  assert.doesNotMatch(text(s), /độ phủ|nộp bù/i);
});

test('Reporter search trusts exact GET /reports results and keeps pagination reachable through empty status filters', async (t) => {
  const time = clock();
  const report = { id: missionId, reportCode: shortCode, description: 'Ổ gà trên đường', publicStatus: 'PROCESSING',
    createdAt: '2026-12-20T12:00:00Z', evidence: [], supplements: [] };
  const searches = [];
  let loads = 0;
  const refetch = async () => {};
  const s = screen('app/(reporter)/track.tsx', {
    timers: time.timers,
    modules: {
      '@tanstack/react-query': {
        useInfiniteQuery: ({ search, enabled }) => {
          if (enabled) searches.push(search);
          const items = ['', missionId, shortCode].includes(search) ? [report] : [];
          return { refetch, hasNextPage: !search, fetchNextPage: () => { loads++; }, data: { pages: [{ items }] } };
        },
      },
      '../../src/api/authApi': { passwordSessionIdentity: token => token || null },
      '../../src/api/reporterApi': {
        reporterReportsOptions: (_scope, search) => ({ search }),
        canShowReportPages: () => true,
        reportItemsFromPages: pages => pages.flatMap(page => page.items),
      },
      '../../src/hooks/useReporterListProgress': {
        useReporterListProgress: () => ({ byId: {}, reload: refetch }),
      },
      '../../src/components/Card': { Card: 'Card' },
      '../../src/components/EmptyState': { EmptyState: 'EmptyState' },
    },
  });
  t.after(() => s.unmount());
  s.h.login('REPORTER', projectId);
  const reports = () => s.nodes().find(node => node.type === 'FlatList').props.data;
  s.render();
  await s.tap('reporter-track-filter-completed');
  await s.flush();
  assert.equal(reports().length, 0);
  s.press('Tải thêm phản ánh');
  assert.equal(loads, 1);
  await s.tap('reporter-track-filter-all');
  await s.flush();
  for (const value of [missionId, shortCode]) {
    input(s).props.onChangeText(` ${value} `);
    s.render();
    assert.equal(reports().length, 0);
    assert.ok(!s.nodes().some(node => node.props?.title === 'Tải thêm phản ánh'));
    time.runDelay(300);
    await s.flush();
    assert.equal(reports()[0]?.id, missionId, 'render an exact server match');
    assert.equal(searches.at(-1), value);
  }
  assert.match(input(s).props.placeholder, /mã phản ánh.*UUID/i);
  input(s).props.onChangeText(otherId);
  s.render();
  s.h.login('REPORTER', otherId);
  time.runDelay(300);
  s.render();
  await s.flush();
  assert.ok(!searches.includes(otherId));
  assert.equal(input(s).props.value, '');
});
