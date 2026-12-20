const test = require('node:test');
const assert = require('node:assert/strict');
const { screen, harness, deferred } = require('./helpers/roadfe-screen.cjs');

const actorA = '00000000-0000-4000-8000-0000000000a1';
const actorB = '00000000-0000-4000-8000-0000000000b2';
const projectId = '00000000-0000-4000-8000-000000000002';
const taskIdA = '00000000-0000-4000-8000-000000000011';
const assignmentIdA = '00000000-0000-4000-8000-000000000021';
const taskIdB = '00000000-0000-4000-8000-000000000012';
const assignmentIdB = '00000000-0000-4000-8000-000000000022';

const texts = s => s.nodes().filter(n => n.type === 'Text').map(n => n.props.children.flat(Infinity).join('')).join('\n');
const componentMocks = Object.fromEntries(
  ['AppHeader', 'Card', 'EmptyState', 'FAB'].map(name => ['../../src/components/' + name, { [name]: name }]),
);
const networkError = Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK' });

function makeBundle({
  actor = actorA,
  project = projectId,
  taskId = taskIdA,
  assignmentId = assignmentIdA,
  taskCode = '46HZQ',
  kind = 'FIELD',
  state = 'IN_PROGRESS',
  version = 'AAAAAAAAAAI=',
  round = 1,
} = {}) {
  return {
    snapshotId: '00000000-0000-4000-8000-000000000099',
    round,
    task: {
      projectId: project,
      taskId,
      assignmentId,
      crewId: actor,
      taskCode,
      kind,
      state,
      version,
      round,
      endsAt: '2026-12-20T10:00:00Z',
      assignedAt: '2026-12-17T08:00:00Z',
      actions: ['WORK'],
    },
    defects: [],
    evidenceRefs: [],
  };
}

function mountTasks({
  actor = actorA,
  scopeTag = 's1',
  queryState = {},
  bundlesByScope = {},
  listBundlesImpl,
  signedRows = [],
  sameIdentityImpl,
  timers,
} = {}) {
  const api = harness({ modules: { axios: require('axios') } }).load('src/api/crewApi.ts');
  const query = {
    data: undefined,
    isPending: false,
    isFetching: false,
    isError: false,
    error: null,
    hasNextPage: false,
    dataUpdatedAt: 0,
    errorUpdatedAt: 1,
    refetch() {},
    fetchNextPage() {},
    ...queryState,
  };
  let currentActor = actor;
  let currentScopeTag = scopeTag;
  const bundleCalls = [];
  const scopeCalls = [];
  const makeIdentity = () => (currentActor ? {
    actor: currentActor,
    role: 'REPAIR_CREW',
    environment: 'https://api.example.test',
    scope: JSON.stringify([currentActor, currentScopeTag]),
    partition: 'h01:' + JSON.stringify(['https://api.example.test', currentActor, 'REPAIR_CREW']),
  } : null);

  const s = screen('app/(crew)/tasks.tsx', {
    timers,
    moduleFactories: {
      'react-native': ({ modules }) => ({
        ...modules['react-native'],
        Keyboard: { ...modules['react-native'].Keyboard, dismiss() {} },
        Clipboard: { setString() {} },
        AccessibilityInfo: {
          announceForAccessibility() {},
          isReduceMotionEnabled: () => Promise.resolve(true),
          addEventListener: () => ({ remove() {} }),
        },
      }),
    },
    modules: {
      '../../src/api/crewOfflineInbox': { signedInbox: async () => signedRows },
      '../../src/components/crew/CrewHomeTaskPressable': { CrewHomeTaskPressable: 'Pressable' },
      '../../src/components/crew/CrewR4TaskWorkflowPanel': { CrewR4TaskWorkflowPanel: 'CrewR4TaskWorkflowPanel' },
      '@tanstack/react-query': {
        useQueryClient: () => ({ resetQueries() {}, getQueryData() { return undefined; } }),
        useInfiniteQuery: () => query,
      },
      '../../src/api/authApi': {
        passwordSessionIdentity: token => (token && currentActor ? JSON.stringify([currentActor, currentScopeTag]) : null),
      },
      '../../src/api/client': {
        apiClient: { defaults: { baseURL: 'https://api.example.test' } },
      },
      '../../src/api/crewApi': api,
      '../../src/offline/upload-queue': {
        currentQueueIdentity: () => makeIdentity(),
        sameQueueIdentity: (candidate, current = makeIdentity()) => {
          if (sameIdentityImpl) return sameIdentityImpl(candidate, current);
          return !!current && ['actor', 'role', 'environment', 'scope', 'partition'].every(k => candidate[k] === current[k]);
        },
      },
      '../../src/api/crewTaskR4BundleStore': {
        buildCrewR4AccountScope: id => {
          const scope = `${id.environment.trim().toLowerCase()}|${id.actorId.trim().toLowerCase()}|${id.role.trim().toUpperCase()}`;
          scopeCalls.push(scope);
          return scope;
        },
        openDefaultCrewR4SqlitePort: async () => ({ __port: true }),
        listStoredCrewR4TaskBundles: async (port, id) => {
          bundleCalls.push({ port, id });
          if (listBundlesImpl) return listBundlesImpl(port, id);
          const scope = `${id.environment.trim().toLowerCase()}|${id.actorId.trim().toLowerCase()}|${id.role.trim().toUpperCase()}`;
          return bundlesByScope[scope] ?? [];
        },
      },
      ...componentMocks,
    },
  });

  if (actor) {
    s.h.login('REPAIR_CREW', actor);
  }
  s.render();
  return {
    s,
    query,
    bundleCalls,
    scopeCalls,
    switchAccount(nextActor, nextScopeTag = 's2') {
      currentActor = nextActor;
      currentScopeTag = nextScopeTag;
      if (nextActor) {
        s.h.login('REPAIR_CREW', nextActor);
      } else {
        s.h.logout();
      }
      s.render();
    },
  };
}

test('signed snapshot uses its own task, assignment and snapshot route instead of R4 recovery', async () => {
  const f = mountTasks({queryState:{isError:true,error:networkError},signedRows:[{
    id:taskIdA, projectId, assignmentId:assignmentIdA, crewId:actorA, assignmentStatus:'ACTIVE',
    version:'AAAAAAAAAAI=', signedSnapshotId:taskIdB, status:'InProgress',rawMode:'MEASURE_ONLY',
    wo_code:'46HZQ', due_label:'',title:'',isHistory:false,
  }]});
  await f.s.flush();
  const open=f.s.nodes().find(n=>n.props.accessibilityLabel?.startsWith('Mở nhiệm vụ '));
  assert.ok(open);open.props.onPress();
  const target=f.s.nav.at(-1);
  assert.equal(target.pathname,'/(crew)/wo-detail');
  assert.deepEqual({...target.params},{id:taskIdA,projectId,assignmentId:assignmentIdA,snapshotId:taskIdB,offline:'1'});
  f.s.unmount();
});

test('cold-start offline fallback shows current account stored bundles and opens exact (projectId, taskId) in CrewR4TaskWorkflowPanel', async () => {
  const scopeA = `https://api.example.test|${actorA}|REPAIR_CREW`;
  const bundleA = makeBundle({ taskCode: '46HZQ', version: 'AAAAAAAAAAU=' });
  const foreignBundle = makeBundle({
    actor: actorB,
    taskId: taskIdB,
    assignmentId: assignmentIdB,
    taskCode: 'A5QPM',
  });
  const f = mountTasks({
    actor: actorA,
    queryState: { isError: true, error: networkError },
    bundlesByScope: { [scopeA]: [bundleA, foreignBundle] },
  });

  await f.s.flush();
  const rendered = texts(f.s);
  assert.equal(f.bundleCalls.length, 1);
  assert.equal(f.bundleCalls[0].id.actorId, actorA);
  assert.equal(f.scopeCalls[0], scopeA);
  assert.match(rendered, /Đang ngoại tuyến · hiển thị nhiệm vụ đã tải trên thiết bị/);
  assert.match(rendered, /46HZQ/);
  assert.doesNotMatch(rendered, /A5QPM/);

  const openButton = f.s.nodes().find(
    n => n.type === 'Pressable' && n.props.accessibilityLabel === 'Mở nhiệm vụ Xác minh hiện trường',
  );
  assert.ok(openButton, 'offline task card should be pressable');
  assert.equal(openButton.props.disabled, false);
  openButton.props.onPress();
  f.s.render();

  const sheet = f.s.nodes().find(n => n.type === 'CrewR4TaskWorkflowPanel');
  assert.ok(sheet, 'opening stored offline task should render CrewR4TaskWorkflowPanel');
  assert.equal(sheet.props.projectId, projectId);
  assert.equal(sheet.props.taskId, taskIdA);
  assert.equal(sheet.props.presentation, 'sheet');
  f.s.unmount();
});

test('the offline list rechecks authority when the task detail closes', async () => {
  const allowed = makeBundle({ taskId: taskIdB, assignmentId: assignmentIdB, taskCode: 'K7M3P' });
  let bundles = [makeBundle(), allowed];
  const f = mountTasks({
    queryState: { isError: true, error: networkError },
    listBundlesImpl: async () => bundles,
  });
  await f.s.flush();
  const task = f.s.nodes().find(n => n.props.accessibilityLabel === 'Mở nhiệm vụ Xác minh hiện trường');
  task.props.onPress();
  f.s.render();
  const sheet = f.s.nodes().find(n => n.type === 'CrewR4TaskWorkflowPanel');
  assert.equal(sheet.props.taskId, taskIdA);

  bundles = [allowed];
  sheet.props.onClose();
  f.s.render();
  await f.s.flush();
  assert.equal(f.bundleCalls.length, 2);
  assert.doesNotMatch(texts(f.s), /46HZQ/);
  assert.match(texts(f.s), /K7M3P/);
  f.s.unmount();
});

test('CP10 offline Tasks match the entire real code or compact UUID and show a label when code is missing', async () => {
  const scope = `https://api.example.test|${actorA}|REPAIR_CREW`;
  const callbacks = new Set();
  const f = mountTasks({
    queryState: { isError: true, error: networkError },
    bundlesByScope: { [scope]: [makeBundle(), makeBundle({taskId:taskIdB,assignmentId:assignmentIdB,taskCode:null})] },
    timers: {setTimeout(fn) { callbacks.add(fn); return fn; }, clearTimeout(fn) { callbacks.delete(fn); }},
  });
  const search = value => {
    f.s.nodes().find(n=>n.type==='TextInput').props.onChangeText(value);
    f.s.render();
    for(const run of [...callbacks]) run();
    f.s.render();
  };
  try {
    await f.s.flush();
    assert.match(texts(f.s),/46HZQ/);
    assert.match(texts(f.s),/Nhiệm vụ hiện trường/);
    search('46HZ'); assert.doesNotMatch(texts(f.s),/46HZQ/);
    search('46hzq'); assert.match(texts(f.s),/46HZQ/);
    search(taskIdB.replaceAll('-',''));
    assert.match(texts(f.s),/Nhiệm vụ hiện trường/);
    assert.doesNotMatch(texts(f.s),/46HZQ/);
    assert.equal(f.s.nodes().some(n=>n.props.accessibilityLabel?.startsWith('Sao chép mã nhiệm vụ')),false);
  } finally {f.s.unmount();}
});

test('a pending first M01 shows the scoped download and a late 401 or 403 closes it', async () => {
  const scope = `https://api.example.test|${actorA}|REPAIR_CREW`;
  for (const status of [401, 403]) {
    const f = mountTasks({
      queryState: { isPending: true, isFetching: true },
      bundlesByScope: { [scope]: [makeBundle()] },
    });
    await f.s.flush();
    assert.equal(f.bundleCalls.length, 1);
    assert.match(texts(f.s), /Đang cập nhật phân công/);
    assert.match(texts(f.s), /46HZQ/);
    assert.doesNotMatch(texts(f.s), /Đang ngoại tuyến/);
    const open = f.s.nodes().find(n => n.props.accessibilityLabel === 'Mở nhiệm vụ Xác minh hiện trường');
    open.props.onPress();
    f.s.render();
    assert.ok(f.s.nodes().some(n => n.type === 'CrewR4TaskWorkflowPanel'));

    Object.assign(f.query, { isPending: false, isFetching: false, isError: true, error: { response: { status } } });
    f.s.render();
    assert.doesNotMatch(texts(f.s), /46HZQ/);
    assert.ok(!f.s.nodes().some(n => n.type === 'CrewR4TaskWorkflowPanel'));
    f.s.unmount();
  }
});

test('a successful empty M01 supersedes a download shown during the cold start', async () => {
  const scope = `https://api.example.test|${actorA}|REPAIR_CREW`;
  const f = mountTasks({
    queryState: { isPending: true, isFetching: true },
    bundlesByScope: { [scope]: [makeBundle()] },
  });
  await f.s.flush();
  assert.match(texts(f.s), /46HZQ/);
  Object.assign(f.query, { isPending: false, isFetching: false, data: { pages: [{ items: [], tasks: [] }] } });
  f.s.render();
  assert.doesNotMatch(texts(f.s), /46HZQ/);
  assert.ok(f.s.nodes().some(n => n.type === 'EmptyState' && n.props.title === 'Không có công việc trong bộ lọc này'));
  f.s.unmount();
});

test('offline fallback clears immediately on account switch/logout and discards stale in-flight SQLite reads', async () => {
  const scopeA = `https://api.example.test|${actorA}|REPAIR_CREW`;
  const scopeB = `https://api.example.test|${actorB}|REPAIR_CREW`;
  const gate = deferred();
  const bundleA = makeBundle({ actor: actorA, taskId: taskIdA, assignmentId: assignmentIdA, taskCode: '46HZQ' });
  const bundleB = makeBundle({ actor: actorB, taskId: taskIdB, assignmentId: assignmentIdB, taskCode: 'ACCTB' });

  let calls = 0;
  const f = mountTasks({
    actor: actorA,
    queryState: { isError: true, error: networkError },
    listBundlesImpl: async (_port, id) => {
      calls += 1;
      if (calls === 1) return [bundleA];
      if (id.actorId === actorB) {
        return gate.promise;
      }
      return [];
    },
  });

  await f.s.flush();
  assert.match(texts(f.s), /46HZQ/);

  // Switch to actorB while actorB's SQLite read is still pending: actorA's task must vanish immediately.
  f.switchAccount(actorB, 's2');
  assert.doesNotMatch(texts(f.s), /46HZQ/);

  // Logout before actorB's SQLite read resolves: stale in-flight result must be discarded.
  f.switchAccount(null, 's3');
  gate.resolve([bundleB]);
  await f.s.flush();
  assert.doesNotMatch(texts(f.s), /46HZQ|ACCTB/);
  assert.equal(scopeA !== scopeB, true);
  f.s.unmount();
});

test('401 and 403 authoritative errors never load or display stored offline bundles', async () => {
  const scopeA = `https://api.example.test|${actorA}|REPAIR_CREW`;
  const bundleA = makeBundle({ taskCode: '46HZQ' });

  for (const status of [401, 403]) {
    const f = mountTasks({
      actor: actorA,
      queryState: { isError: true, error: { response: { status } } },
      bundlesByScope: { [scopeA]: [bundleA] },
    });
    await f.s.flush();
    assert.equal(f.bundleCalls.length, 0, `HTTP ${status} must not query offline bundles`);
    assert.doesNotMatch(texts(f.s), /46HZQ|Đang ngoại tuyến/);
    assert.ok(
      f.s.nodes().some(n => n.type === 'EmptyState' && n.props.title === 'Lỗi tải danh sách nhiệm vụ'),
      `HTTP ${status} should display error EmptyState`,
    );
    f.s.unmount();
  }
});

test('online M01 success never mixes stale offline bundles into the task list', async () => {
  const scopeA = `https://api.example.test|${actorA}|REPAIR_CREW`;
  const staleOfflineBundle = makeBundle({
    taskId: taskIdB,
    assignmentId: assignmentIdB,
    taskCode: '2Y6TR',
    version: 'AAAAAAAAAAE=',
  });
  const onlineSummary = {
    projectId,
    taskId: taskIdA,
    assignmentId: assignmentIdA,
    crewId: actorA,
    taskCode: '7A3MZ',
    kind: 'FIELD',
    state: 'ACCEPTED',
    version: 'AAAAAAAAAAk=',
    endsAt: '2026-12-20T10:00:00Z',
    assignedAt: '2026-12-17T08:00:00Z',
  };

  // Case 1: Online M01 returns items -> never mix offline bundle.
  const withItems = mountTasks({
    actor: actorA,
    queryState: {
      isError: false,
      data: { pages: [{ tasks: [{ ...onlineSummary, id: taskIdA, wo_code: onlineSummary.taskCode,
        rawMode: 'MEASURE_ONLY', status: 'Accepted', assignmentStatus: 'ACTIVE', due_label: onlineSummary.endsAt }],
        asOf: '2026-12-17T09:00:00Z' }] },
    },
    bundlesByScope: { [scopeA]: [staleOfflineBundle] },
  });
  await withItems.s.flush();
  assert.equal(withItems.bundleCalls.length, 0);
  assert.match(texts(withItems.s), /7A3MZ/);
  assert.doesNotMatch(texts(withItems.s), /2Y6TR/);
  withItems.s.unmount();

  // Case 2: Online M01 returns empty list -> authoritative empty, never backfill offline bundle.
  const emptyOnline = mountTasks({
    actor: actorA,
    queryState: {
      isError: false,
      data: { pages: [{ items: [], tasks: [], asOf: '2026-12-17T09:00:00Z' }] },
    },
    bundlesByScope: { [scopeA]: [staleOfflineBundle] },
  });
  await emptyOnline.s.flush();
  assert.equal(emptyOnline.bundleCalls.length, 0);
  assert.doesNotMatch(texts(emptyOnline.s), /2Y6TR/);
  assert.ok(emptyOnline.s.nodes().some(n => n.type === 'EmptyState' && n.props.title === 'Không có công việc trong bộ lọc này'));
  emptyOnline.s.unmount();
});
