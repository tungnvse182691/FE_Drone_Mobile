const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const id = n => '10000000-0000-4000-8000-' + String(n).padStart(12, '0');
const owner = { actor: id(1), role: 'REPAIR_CREW', environment: 'env', scope: 'session', partition: 'partition' };
const projectId = id(2), batchId = id(3), groupId = id(4);
const item = { id: id(5), fieldTaskId: id(6), defectId: id(7), assignedToUserId: owner.actor,
  version: 'task', status: 'NewAssigned', measurementScope: 'Đo chiều dài', requiredMeasurementType: 1 };
const batch = { id: batchId, projectId, groupId, assignedCrewId: id(8), parentBatchId: id(9),
  dueAt: '2026-12-23T10:00:00Z', version: 'batch', progressScope: 'VISIBLE_TASKS',
  progress: { assignedCount: 1, submittedCount: 0, pmConfirmedCount: 0, reworkCount: 0 }, items: [item] };

function load(file, mocks) {
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
  }).outputText;
  const result = {};
  new Function('exports', 'require', code)(result, name => {
    assert.ok(name in mocks, name);
    return mocks[name];
  });
  return result;
}

function fixture() {
  const calls = [], state = { current: true, data: batch, listeners: new Set() };
  const api = load('src/api/crewGroupBatch.ts', {
    './client': { apiClient: { get: async (...args) => {
      calls.push(args);
      return { data: state.data };
    } } },
    './crewApi': { isCrewResourceId: x => typeof x === 'string' && /^10000000-0000-4000-8000-\d{12}$/.test(x) },
    '../offline/upload-queue': { sameQueueIdentity: () => state.current },
    '../store/auth': { useAuthStore: { subscribe(fn) {
      state.listeners.add(fn);
      return () => state.listeners.delete(fn);
    } } },
    '../types/enums': { RoleCode: { REPAIR_CREW: 'REPAIR_CREW' } },
    '../constants/routes': { CREW_WO_DETAIL: '/(crew)/wo-detail' },
  });
  return { ...api, state, calls };
}

test('B03 passes the server cursor as afterId, scoped to project/group, and keeps null termination', async () => {
  const f = fixture(), signal = new AbortController().signal;
  f.state.data = { items: [batch], nextCursor: id(15) };
  const page = await f.readCrewBatches(owner, { projectId, groupId }, signal);
  f.state.data = { items: [], nextCursor: null };
  const end = await f.readCrewBatches(owner, { projectId, groupId, afterId: page.nextCursor }, signal);
  assert.equal(end.nextCursor, null);
  assert.equal(f.calls[0][0], '/projects/' + projectId + '/measurement-batches');
  assert.deepEqual(f.calls[1][1], { params: { groupId, afterId: id(15), limit: 50 }, signal });
  assert.equal(page.items[0].parentBatchId, id(9));
});

test('B03/B04 tolerate omitted nullable metadata without inferring ownership from the batch', async () => {
  const f = fixture();
  const { assignedToUserId, ...withoutAssignee } = item;
  const { parentBatchId, ...original } = batch;
  f.state.data = { items: [{ ...original, items: [withoutAssignee] }] };
  const page = await f.readCrewBatches(owner, { projectId });
  assert.equal(page.nextCursor, null);
  assert.equal(page.items[0].items[0].assignedToUserId, undefined);
  f.state.data = { ...original, parentBatchId: null, instructions: null, items: [{ ...item, assignedToUserId: null }] };
  const detail = await f.readCrewBatch(owner, projectId, batchId);
  assert.equal(detail.items[0].assignedToUserId, null);
  assert.deepEqual(f.fieldRoute(detail, detail.items[0]).params, { projectId, id: item.fieldTaskId });
  f.state.data = { ...original, items: [{ ...item, assignedToUserId: '' }] };
  await assert.rejects(f.readCrewBatch(owner, projectId, batchId));
});

test('B04 follows current assignee, never the original Crew or the paths in the response', async () => {
  const f = fixture();
  const detail = await f.readCrewBatch(owner, projectId, batchId);
  assert.equal(f.calls[0][0], '/projects/' + projectId + '/measurement-batches/' + batchId);
  assert.deepEqual(f.fieldRoute(detail, detail.items[0]), {
    pathname: '/(crew)/wo-detail', params: { projectId, id: item.fieldTaskId },
  });
  for (const patch of [{ projectId: id(99) }, { id: id(99) }, { progressScope: 'ENTIRE_BATCH' },
    { items: [{ ...item, assignedToUserId: id(8) }] }, { items: [] }, { items: [item, item] },
    { items: [{ ...item, fieldTaskId: null }] }, { parentBatchId: batchId }]) {
    f.state.data = { ...batch, ...patch };
    await assert.rejects(f.readCrewBatch(owner, projectId, batchId));
  }
});

test('session change, abort and non-Crew identities fail closed', async () => {
  const f = fixture(), controller = new AbortController();
  await assert.rejects(f.readCrewBatch({ ...owner, role: 'REPORTER' }, projectId, batchId));
  await assert.rejects(f.readCrewBatch(owner, '../other', batchId));
  assert.equal(f.calls.length, 0);
  const pending = f.readCrewBatch(owner, projectId, batchId);
  f.state.current = false;
  await assert.rejects(pending);
  f.state.current = true;
  const aborted = f.readCrewBatch(owner, projectId, batchId, controller.signal);
  controller.abort();
  await assert.rejects(aborted);
  const bounced = f.readCrewBatch(owner, projectId, batchId);
  f.state.current = false;
  f.state.listeners.forEach(fn => fn());
  f.state.current = true;
  await assert.rejects(bounced);
  assert.equal(f.state.listeners.size, 0);
});

test('reject crossed group, duplicate rows, invalid or looping cursor and distinguish disabled from missing', async () => {
  const f = fixture();
  for (const data of [{ items: [batch], nextCursor: id(15) }, { items: [batch], nextCursor: 'invalid' },
    { items: [batch, batch], nextCursor: null }, { items: [{ ...batch, groupId: id(20) }], nextCursor: null }]) {
    f.state.data = data;
    await assert.rejects(f.readCrewBatches(owner, { projectId, groupId, afterId: id(15) }));
  }
  const error = (status, code) => ({ response: { status, data: { code } } });
  assert.match(f.batchReadError(error(404, 'feature_disabled')), /chưa được bật/i);
  assert.doesNotMatch(f.batchReadError(error(404, 'not_found')), /chưa được bật/i);
  assert.match(f.batchReadError(error(403, 'access_forbidden')), /quyền/);
});

test('query keys separate sessions, actors, environments, projects, filters and batch detail', async () => {
  const api = fixture();
  const hooks = load('src/hooks/useCrewGroupBatch.ts', {
    '@tanstack/react-query': { useQuery: x => x, useInfiniteQuery: x => x },
    '../api/crewApi': { listCrewProjectsReal: async params => params },
    '../api/crewGroupBatch': api,
  });
  const filter = { projectId, groupId };
  const list = hooks.useCrewBatches(owner, filter);
  for (const change of [{ scope: 'new' }, { actor: id(11) }, { environment: 'other' }]) {
    assert.notDeepEqual(hooks.useCrewBatches({ ...owner, ...change }, filter).queryKey, list.queryKey);
  }
  for (const change of [{ projectId: id(12) }, { groupId: id(13) }]) {
    const changed = hooks.useCrewBatches(owner, { ...filter, ...change });
    assert.notDeepEqual(changed.queryKey, list.queryKey);
    assert.equal(changed.initialPageParam, undefined);
  }
  const detail = hooks.useCrewBatch(owner, projectId, batchId);
  assert.notDeepEqual(detail.queryKey, list.queryKey);
  assert.equal(detail.refetchOnMount, 'always');
  assert.equal(detail.gcTime, 0);
  assert.equal(detail.retry, false);
  assert.equal(list.getNextPageParam({ nextCursor: null }), undefined);
  api.state.data = { items: [], nextCursor: null };
  await list.queryFn({ pageParam: list.getNextPageParam({ nextCursor: id(15) }) });
  assert.equal(api.calls[0][1].params.afterId, id(15));
  const projects = hooks.useBatchProjects(owner);
  assert.deepEqual(await projects.queryFn({ pageParam: 'opaque' }), { cursor: 'opaque', limit: 25 });
});

test('Crew opens project, batch, FIELD and returns to refreshed detail without retaining access after reassign', () => {
  const api = fixture(), slots = [], navigation = [], project = { projectId, name: 'Dự án thử', projectCode: 'P' };
  let index, focus, hardwareBack, readCount = 0, detail = { data: batch };
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState(initial) {
      const slot = index++;
      if (!(slot in slots)) slots[slot] = initial;
      return [slots[slot], value => { slots[slot] = value; }];
    },
    useCallback: fn => fn,
  };
  const pages = items => ({ data: { pages: [{ items, nextCursor: null }] } });
  const module = load('app/(crew)/group-batches.tsx', {
    react: { ...react, default: react },
    'react-native': { BackHandler: { addEventListener: (_, fn) => { hardwareBack = fn; return { remove() {} }; } },
      StyleSheet: { create: x => x }, FlatList: 'list', Pressable: 'press', Text: 'text', View: 'view' },
    'expo-router': { useFocusEffect: fn => { focus = fn; }, useRouter: () => ({ push: p => navigation.push(p) }) },
    '@expo/vector-icons': { MaterialIcons: 'icon' },
    '../../src/components/AppHeader': { AppHeader: 'header' },
    '../../src/components/Card': { Card: 'card' },
    '../../src/components/Button': { Button: 'button' },
    '../../src/components/SafeAreaScreen': { SafeAreaScreen: 'screen' },
    '../../src/constants/routes': { CREW_TASKS: '/(crew)/tasks' },
    '../../src/design-tokens': { spacing: {}, warmColors: {}, warmTypography: {} },
    '../../src/store/auth': { useAuthStore: () => ({ user: { role_code: owner.role } }) },
    '../../src/types/enums': { RoleCode: { REPAIR_CREW: owner.role } },
    '../../src/offline/upload-queue': { currentQueueIdentity: () => owner, sameQueueIdentity: () => api.state.current },
    '../../src/utils/crew-field-presentation': { fieldMeasurementTitle: String, formatVietnamDateTime: String, fieldTaskStatusLabel: String },
    '../../src/api/crewGroupBatch': api,
    '../../src/hooks/useCrewGroupBatch': {
      useBatchProjects: () => pages([project]),
      useCrewBatches: (_, filter) => { assert.equal(filter.projectId, projectId); return pages([batch]); },
      useCrewBatch: (_, p, b) => { assert.deepEqual([p, b], [projectId, batchId]); readCount++; return detail; },
    },
  });
  function expand(node) {
    while (typeof node?.type === 'function') node = node.type(node.props);
    return node;
  }
  function render() {
    index = 0;
    const screen = expand(module.default());
    return expand(screen.props.children[0]);
  }
  function tap(list) {
    const row = expand(list.props.renderItem({ item: list.props.data[0] }));
    row.props.onPress();
  }
  assert.equal(render(), null);
  focus();
  tap(render());
  tap(render());
  const list = render();
  assert.equal(list.props.keyExtractor(item), item.id);
  const blur = focus();
  tap(list);
  assert.deepEqual(navigation, [{ pathname: '/(crew)/wo-detail', params: { projectId, id: item.fieldTaskId } }]);
  blur();
  assert.equal(render(), null);
  detail = { data: batch, error: { response: { status: 403 } } };
  focus();
  const denied = render();
  assert.equal(denied.type, 'card');
  assert.match(denied.props.children[0].props.children[0], /quyền/);
  assert.equal(readCount, 2);
  assert.equal(hardwareBack(), true);
  assert.equal(render().props.data[0].id, batchId);
  api.state.current = false;
  tap(list);
  assert.equal(navigation.length, 1);
});
