'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { drone, id } = require('./package45-drone.test.cjs');
const { deferred } = require('./helpers/roadfe-screen.cjs');

const P1 = '6aa0c5d5-bc32-5ba5-b5db-366760cad63f';
const P2 = '7bb1d6e6-cd43-4cb6-a6ec-477871dbe74a';
const M1 = 'f22c7056-511b-428e-a5d0-2d1883b0f552';
const M2 = 'a33d8167-622c-439f-b6e1-3e2994c1a663';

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

function surveyTask(projectId, taskId, status = 'NEW_ASSIGNED', extra = {}) {
  return { id: taskId, projectId, operatorId: id(1), status, projectName: 'Dự án khảo sát', ...extra };
}

test('Requests uses Survey V2 only, keeps duplicate names distinct, and retries without fallback', async () => {
  const routes = [];
  const searches = [];
  let surveyCalls = 0;
  let failSurvey = false;
  let pendingSearch;

  const s = drone(
    'requests',
    {},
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
    },
  );
  s.h.client.get = async (url, { params }) => {
    assert.equal(url, '/me/survey-tasks');
    surveyCalls++;
    searches.push(params.search);
    if (failSurvey) throw new Error('survey_unavailable');
    const tasks = [surveyTask(P1, M1), surveyTask(P2, M2)];
    return { data: { items: params.search ? tasks.filter(task => task.id === params.search) : tasks, nextCursor: null } };
  };

  s.render();
  await s.flush();

  assert.equal(surveyCalls, 1);
  assertNoTechnicalUiLeaks(s, 'Requests Survey V2');

  const row1 = s.nodes().find((n) => n.props?.testID === `survey-task-${P1}-${M1}`);
  const row2 = s.nodes().find((n) => n.props?.testID === `survey-task-${P2}-${M2}`);
  assert.ok(row1 && row2, 'Tasks in projects with the same name must render distinctly');
  const search = s.nodes().find(node => node.props?.testID === 'b6-survey-search');
  search.props.onChangeText(M2);
  await s.flush();
  assert.ok(!s.nodes().some(node => node.props?.testID === `survey-task-${P2}-${M2}`));
  pendingSearch();
  await s.flush();
  assert.equal(searches.at(-1), M2);
  assert.ok(s.nodes().some(node => node.props?.testID === `survey-task-${P2}-${M2}`));
  assert.ok(!s.nodes().some(node => node.props?.testID === `survey-task-${P1}-${M1}`));

  await s.tap(`survey-task-${P2}-${M2}`);
  assert.deepEqual(JSON.parse(JSON.stringify(routes.at(-1))), {
    pathname: '/(drone)/request-detail',
    params: { projectId: P2, surveyTaskId: M2 },
  });

  search.props.onChangeText('dai lan phai');
  await s.flush();
  pendingSearch();
  await s.flush();
  assert.ok(!s.nodes().some(node => node.props?.testID === `survey-task-${P2}-${M2}`));
  assert.ok(!s.nodes().some(node => node.props?.testID === `survey-task-${P1}-${M1}`));

  failSurvey = true;
  await s.tap('b6-missions-refresh');
  await s.flush();
  const retry = s.nodes().find((n) => n.props?.testID === 'b6-missions-retry');
  assert.ok(retry, 'Survey error must render Thử lại');

  failSurvey = false;
  retry.props.onPress();
  await s.flush();
  assert.equal(surveyCalls, 5);
  s.unmount();
});

test('Requests waiting filter offers five radios and sorts Survey V2 waiting assignments by deadline', async () => {
  const tasks = [
    surveyTask(P1, M1, 'NEW_ASSIGNED', { dueAt: '2999-01-03T00:00:00Z' }),
    surveyTask(P2, M2, 'REASSIGNED', { dueAt: '2000-01-02T00:00:00Z' }),
    surveyTask(P1, id(3), 'ACCEPTED'),
    surveyTask(P1, id(4), 'IN_PROGRESS'),
    surveyTask(P1, id(5), 'SUBMITTED'),
    surveyTask(P1, id(6), 'REJECTED'),
    surveyTask(P1, id(7), 'CANCELLED'),
    surveyTask(P1, id(8), 'SUPPLEMENT_REQUIRED'),
    surveyTask(P1, id(9), 'COMPLETED'),
  ];
  const calls = [];
  const s = drone('requests');
  s.h.client.get = async (url, { params }) => {
    assert.equal(url, '/me/survey-tasks');
    calls.push(params);
    return { data: { items: params.statusGroup === 'WAITING' ? tasks.slice(0, 2) : tasks, nextCursor: null } };
  };
  const controls = role => s.nodes().filter(n => n.props?.accessibilityRole === role);
  const label = control => {
    const text = [control.props.children].flat().find(child => child.type === 'Text');
    return [text.props.children].flat().join('');
  };
  const select = async (role, name) => {
    const control = controls(role).find(item => label(item) === name);
    assert.ok(control, `${role}: ${name}`);
    control.props.onPress();
    await s.flush();
  };
  const listIds = () => s.nodes().map(n => n.props?.testID).filter(value => value?.startsWith('survey-task-'));
  const row = ({ projectId, id: taskId }) => `survey-task-${projectId}-${taskId}`;
  s.render();
  await s.flush();
  assert.deepEqual(controls('tab').map(label), ['Đang mở', 'Đã nộp', 'Khác']);
  assert.equal(listIds().length, 5);
  assert.match(allText(s), /2 chuyến chờ nhận/);
  assert.match(allText(s), /Đang thực hiện/);
  assert.match(allText(s), /Cần bổ sung/);

  await s.tap('b6-survey-filter');
  await s.flush();
  assert.deepEqual(controls('radio').map(label), ['Đang mở', 'Chờ tiếp nhận', 'Đã nộp', 'Khác', 'Quá hạn']);
  await select('radio', 'Chờ tiếp nhận');
  assert.equal(calls.at(-1).statusGroup, 'WAITING');
  assert.equal(controls('radio').length, 0);
  assert.deepEqual(controls('tab').filter(n => n.props.accessibilityState.selected).map(label), ['Đang mở']);
  assert.match(allText(s), /Chờ tiếp nhận · 2/);
  assert.deepEqual(listIds(), [row(tasks[1]), row(tasks[0])]);
  await s.tap(row(tasks[1]));
  assert.deepEqual(JSON.parse(JSON.stringify(s.nav.at(-1))), {
    pathname: '/(drone)/request-detail', params: { projectId: P2, surveyTaskId: M2 },
  });

  await s.tap('b6-survey-filter');
  await s.flush();
  assert.deepEqual(controls('radio').filter(n => n.props.accessibilityState.checked).map(label), ['Chờ tiếp nhận']);
  s.nodes().find(n => n.props?.testID === 'b6-survey-filter-sheet').props.onClose();
  await s.flush();
  assert.match(allText(s), /Chờ tiếp nhận · 2/);
  await select('tab', 'Đang mở');
  assert.equal(listIds().length, 5);
  assert.match(allText(s), /Đang mở · 5/);

  await s.tap('b6-survey-filter');
  await s.flush();
  await select('radio', 'Quá hạn');
  assert.deepEqual(listIds(), [row(tasks[1])]);
  await select('tab', 'Đã nộp');
  assert.deepEqual(listIds(), [row(tasks[4])]);
  await select('tab', 'Khác');
  assert.deepEqual(listIds(), [row(tasks[5]), row(tasks[6]), row(tasks[8])]);
  assert.match(allText(s), /Đã từ chối/);
  assert.match(allText(s), /Hoàn tất/);
  s.unmount();
});

test('Requests waiting filter preserves Survey V2 search and cursor, refetches on focus and discards old-session pages', async () => {
  const offered = surveyTask(P1, M1, 'NEW_ASSIGNED', { projectName: 'Kênh Đông' });
  const accepted = surveyTask(P2, M2, 'ACCEPTED');
  const latePage = deferred();
  const calls = [];
  let focused = true;
  let received = false;
  let runDebounce;
  const s = drone('requests', {}, {
    moduleFactories: {
      'expo-router': ({ react, modules }) => ({
        ...modules['expo-router'],
        useFocusEffect: fn => react.useEffect(() => focused ? fn() : undefined, [focused, fn]),
      }),
    },
    timers: {
      setTimeout: (fn, delay) => {
        assert.equal(delay, 300);
        runDebounce = fn;
        return fn;
      },
      clearTimeout: fn => { if (runDebounce === fn) runDebounce = undefined; },
    },
  });
  let pendingPageSignal;
  s.h.client.get = async (url, { params, signal }) => {
    assert.equal(url, '/me/survey-tasks');
    calls.push(Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined)));
    const { cursor, search, statusGroup } = params;
    if (cursor === 'next') return { data: { items: [offered], nextCursor: null } };
    if (cursor === 'late') {
      pendingPageSignal = signal;
      return latePage.promise;
    }
    if (statusGroup === 'WAITING') {
      return { data: { items: [], nextCursor: search ? (received ? 'late' : 'next') : null } };
    }
    return { data: { items: search ? [offered] : [accepted], nextCursor: null } };
  };
  const searchBox = () => s.nodes().find(n => n.props?.testID === 'b6-survey-search');
  const visible = testID => s.nodes().some(n => n.props?.testID === testID);
  s.render();
  await s.flush();
  searchBox().props.onChangeText('Kênh Đông');
  await s.flush();
  runDebounce();
  await s.flush();
  await s.tap('b6-survey-filter');
  await s.flush();
  const waitingOption = s.nodes().find(n => n.props?.accessibilityRole === 'radio' && [n.props.children[0].props.children].flat().join('') === 'Chờ tiếp nhận');
  assert.ok(waitingOption);
  waitingOption.props.onPress();
  await s.flush();
  assert.match(allText(s), /Chờ tiếp nhận · 0/);
  assert.match(allText(s), /trong các trang đã tải/);
  assert.ok(visible('b6-survey-load-more'));
  assert.equal(searchBox().props.value, 'Kênh Đông');
  assert.deepEqual(calls.at(-1), { limit: 50, search: 'Kênh Đông', statusGroup: 'WAITING' });
  await s.tap('b6-survey-load-more');
  await s.flush();
  assert.deepEqual(calls.at(-1), { cursor: 'next', limit: 50, search: 'Kênh Đông', statusGroup: 'WAITING' });
  assert.match(allText(s), /Chờ tiếp nhận · 1/);
  assert.ok(visible(`survey-task-${P1}-${M1}`));

  focused = false;
  s.render();
  received = true;
  focused = true;
  s.render();
  await s.flush();
  assert.deepEqual(calls.at(-1), { limit: 50, search: 'Kênh Đông', statusGroup: 'WAITING' });
  assert.match(allText(s), /Chờ tiếp nhận · 0/);
  assert.ok(!visible(`survey-task-${P1}-${M1}`));

  await s.tap('b6-survey-load-more');
  assert.deepEqual(calls.at(-1), { cursor: 'late', limit: 50, search: 'Kênh Đông', statusGroup: 'WAITING' });
  s.h.login('DRONE_OPERATOR', id(18));
  s.render();
  assert.equal(pendingPageSignal.aborted, true);
  latePage.resolve({ data: { items: [offered], nextCursor: null } });
  await s.flush();
  assert.equal(searchBox().props.value, '');
  assert.deepEqual(calls.at(-1), { limit: 50, statusGroup: 'WAITING' });
  assert.ok(!visible(`survey-task-${P1}-${M1}`));
  s.unmount();
});

test('Survey V2 list and waiting sheet preserve task identity without displaying an internal ID', async () => {
  const requests = drone('requests');
  requests.h.client.get = async () => ({
    data: { items: [surveyTask(P1, M1, 'NEW_ASSIGNED', { projectName: null })], nextCursor: null },
  });
  requests.render();
  await requests.flush();
  assert.match(allText(requests), /Chuyến bay khảo sát/);
  await requests.tap('b6-survey-waiting');
  await requests.flush();
  assert.equal(allText(requests).split('Chuyến bay khảo sát').length - 1, 2);
  assert.ok(!allText(requests).includes(M1));
  await requests.tap(`survey-task-${P1}-${M1}`);
  assert.equal(requests.nav.at(-1).params.surveyTaskId, M1);
  assert.equal(requests.nav.at(-1).params.projectId, P1);
  requests.unmount();
});

test('Survey V2 detail reads only its own task, clears stale results and fails closed on mixed route identities', async () => {
  const pending = deferred();
  const seen = [];
  const s = drone('request-detail', {}, {
    exportName: 'SurveyTaskDetail', expose: 'SurveyTaskDetail', props: { params: { projectId: P1, surveyTaskId: M1 } },
  });
  s.h.client.get = async (url, { signal }) => {
    assert.equal(url, `/survey-tasks/${M1}`);
    seen.push(signal);
    if (seen.length === 2) return pending.promise;
    if (seen.length > 2) throw { response: { status: 403 } };
    return { data: surveyTask(P1, M1, 'ACCEPTED', { projectName: 'Dự án đúng quyền' }), headers: {} };
  };
  s.render();
  await s.flush();
  assert.equal(seen.length, 1);
  assert.match(allText(s), /Dự án đúng quyền/);
  assert.match(allText(s), /Đã nhận/);
  assert.doesNotMatch(allText(s), /Từ chối|Nộp video/);

  s.h.login('DRONE_OPERATOR', id(18));
  s.render();
  await s.flush();
  assert.equal(seen.length, 2);
  assert.doesNotMatch(allText(s), /Dự án đúng quyền/);

  s.h.login('DRONE_OPERATOR', id(19));
  s.render();
  await s.flush();
  assert.equal(seen.length, 3);
  assert.equal(seen[1].aborted, true);
  pending.resolve({ data: surveyTask(P1, M1, 'ACCEPTED', { projectName: 'Dự án phiên cũ', operatorId: id(18) }), headers: {} });
  await s.flush();
  assert.match(allText(s), /Nhiệm vụ không còn khả dụng trong phiên này/);
  assert.doesNotMatch(allText(s), /Dự án đúng quyền|Dự án phiên cũ/);
  s.unmount();

  const mixed = drone('request-detail', {}, { params: { projectId: P1, surveyTaskId: M1, missionId: M2 } });
  let mixedReads = 0;
  mixed.h.client.get = async () => { mixedReads++; throw new Error('unexpected_read'); };
  mixed.render();
  await mixed.flush();
  assert.equal(mixedReads, 0);
  assert.match(allText(mixed), /Liên kết chuyến bay không còn khả dụng/);
  mixed.unmount();
});

test('Survey V2 detail offers scoped accept and decline, then hides actions after a verified receipt', async () => {
  const etag = '"AAAAAAAAAAE="';
  const version = 'AAAAAAAAAAE=';
  const response = deferred();
  const commands = [];
  const s = drone('request-detail', {}, {
    exportName: 'SurveyTaskDetail', expose: 'SurveyTaskDetail', props: { params: { projectId: P1, surveyTaskId: M1 } },
    modules: {
      '../../src/api/droneSurveyResponse': {
        surveyResponseAvailable: true,
        surveyTaskCanRespond: (task, versionTag) => task.status === 'REASSIGNED' && versionTag === etag,
        readPendingSurveyResponse: async () => null,
        respondToSurveyTask: (authority, decision) => { commands.push([authority, decision]); return response.promise; },
      },
    },
  });
  s.h.client.get = async () => ({ data: surveyTask(P1, M1, 'REASSIGNED', { version }), headers: { etag } });
  s.render();
  await s.flush();
  await s.tap('survey-open-decline');
  await s.flush();
  const input = s.nodes().find(n => n.props?.testID === 'survey-decline-reason');
  assert.ok(input);
  assert.ok(s.nodes().find(n => n.props?.testID === 'survey-decline-task').props.disabled);
  input.props.onChangeText('  Gió mạnh  ');
  await s.flush();
  await s.tap('survey-decline-task');
  await s.flush();
  assert.equal(commands.length, 1);
  const [authority, decision] = commands[0];
  assert.ok(authority.isCurrent());
  assert.equal(authority.projectId, P1);
  assert.equal(authority.taskId, M1);
  assert.equal(decision.operation, 'decline');
  assert.equal(decision.reason, 'Gió mạnh');
  assert.equal(decision.etag, etag);
  assert.ok(s.nodes().find(n => n.props?.testID === 'survey-accept-task').props.disabled);
  response.resolve({ data: surveyTask(P1, M1, 'REJECTED'), etag: '"AAAAAAAAAAI="' });
  await s.flush();
  assert.match(allText(s), /Đã từ chối/);
  assert.ok(!s.nodes().some(n => n.props?.testID === 'survey-accept-task'));
  s.unmount();
});

test('Survey V2 detail hides writes without a version, on access loss and after session switch', async () => {
  const etag = '"AAAAAAAAAAE="';
  const version = 'AAAAAAAAAAE=';
  const send = deferred();
  let calls = 0;
  let reads = 0;
  let dispatched;
  const s = drone('request-detail', {}, {
    exportName: 'SurveyTaskDetail', expose: 'SurveyTaskDetail', props: { params: { projectId: P1, surveyTaskId: M1 } },
    modules: {
      '../../src/api/droneSurveyResponse': {
        surveyResponseAvailable: true,
        surveyTaskCanRespond: (task, versionTag) => task.status === 'REASSIGNED' && versionTag === etag,
        readPendingSurveyResponse: async () => null,
        surveyResponseHttpStatus: error => error.response?.status,
        respondToSurveyTask: (authority) => {
          if (++calls === 1) throw { response: { status: 403 } };
          dispatched = authority;
          return send.promise;
        },
      },
    },
  });
  const button = () => s.nodes().find(n => n.props?.testID === 'survey-accept-task');
  s.h.client.get = async () => ({
    data: surveyTask(P1, M1, 'REASSIGNED', { version, operatorId: s.h.getAuth().user.id }),
    headers: ++reads === 1 ? {} : { etag },
  });
  s.render();
  await s.flush();
  assert.equal(button(), undefined);
  s.h.login('DRONE_OPERATOR', id(18));
  s.render();
  await s.flush();
  assert.ok(button());
  await s.tap('survey-accept-task');
  await s.flush();
  assert.match(allText(s), /Nhiệm vụ không còn khả dụng/);
  assert.equal(button(), undefined);
  s.h.login('DRONE_OPERATOR', id(19));
  s.render();
  await s.flush();
  await s.tap('survey-accept-task');
  await s.flush();
  assert.ok(dispatched.isCurrent());
  s.h.login('DRONE_OPERATOR', id(20));
  s.render();
  await s.flush();
  assert.equal(dispatched.isCurrent(), false);
  assert.equal(dispatched.signal.aborted, true);
  send.resolve({ data: surveyTask(P1, M1, 'ACCEPTED', { projectName: 'Biên nhận phiên cũ' }), etag });
  await s.flush();
  assert.doesNotMatch(allText(s), /Biên nhận phiên cũ|Đã nhận/);
  s.unmount();
});

test('Drone UI static invariants: zero CrewMotion cross-role import, zero Ionicons/Bản mẫu, profile uses profileApi and hides UUID', () => {
  const fs = require('node:fs'), path = require('node:path');
  const root = process.cwd();
  const droneScreenDir = path.join(root, 'app', '(drone)');
  const droneFiles = fs.readdirSync(droneScreenDir).filter((f) => f.endsWith('.tsx'));

  for (const file of droneFiles) {
    const content = fs.readFileSync(path.join(droneScreenDir, file), 'utf8');
    assert.doesNotMatch(content, /CrewMotion/, `${file} must not import CrewMotion`);
    assert.doesNotMatch(content, /droneB6|DroneB6|listDroneMissionsM15|getDroneMissionDetailM16/);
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
