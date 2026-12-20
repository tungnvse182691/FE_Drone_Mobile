'use strict';
/**
 * Crew R4 UI / Interaction-to-HTTP Tests (P0-01)
 * Verifies real Crew screens (home.tsx, tasks.tsx, useCrewR4TaskFlow.ts) from user action
 * to exact HTTP request:
 *   - M01 GET /me/crew-tasks (NEVER /me/inspection-tasks)
 *   - 503 error state + Retry button re-invoking M01 -> 200 real rows
 *   - Row selection carries exact (projectId, taskId) to wo-detail for M02
 *   - M02 -> M03/M04 online-only, lost-response M02 reconciliation, B accept-only
 *   - M05/M06 bundle persistence via crewTaskR4BundleStore (real node:sqlite + real disk file)
 *   - M07/M08/M09/M10, SURVEY zero-findings, NORMAL round 2 requiredResultIds, 60m/120m GPS check
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const ts = require('typescript');
const axios = require('axios');
const { DatabaseSync } = require('node:sqlite');

const PROJECT_ID = '72f84201-c001-4000-8000-000000000002';
const ROUTE_ID = '70000000-0000-4000-8000-000000000002';
const TASK_ID = '70000000-0000-4000-8000-000000000003';
const CREW_A = '70000000-0000-4000-8000-000000000004';
const CREW_B = '70000000-0000-4000-8000-000000000005';
const ASSIGN_A = '70000000-0000-4000-8000-000000000006';
const ASSIGN_B = '70000000-0000-4000-8000-000000000072';
const REV_V1 = '70000000-0000-4000-8000-000000000010';
const DEVICE_ID = '70000000-0000-4000-8000-000000000026';
const SNAPSHOT_1 = '70000000-0000-4000-8000-000000000023';
const ANCHOR_1 = '70000000-0000-4000-8000-000000000073';
const REF_FILE_1 = '70000000-0000-4000-8000-000000000091';

function ok(config, data, status = 200, etag = null) {
  return { status, statusText: String(status), data, headers: etag ? { etag } : {}, config };
}

function problem(config, status, code) {
  return new axios.AxiosError(
    `HTTP ${status}`,
    'ERR_BAD_RESPONSE',
    config,
    {},
    {
      status,
      statusText: String(status),
      data: { status, code, correlationId: `corr-${code}` },
      headers: {},
      config,
    },
  );
}

function makeR4TaskSummary(overrides = {}) {
  return {
    taskId: TASK_ID,
    projectId: PROJECT_ID,
    routeId: ROUTE_ID,
    kind: 'MEASURE',
    state: 'OFFERED',
    assignmentId: ASSIGN_A,
    crewId: CREW_A,
    revisionId: REV_V1,
    assignedAt: '2026-12-13T00:00:00Z',
    endsAt: '2026-12-18T00:00:00Z',
    transferCount: 0,
    version: 'AAAAAAAAAAE=',
    actions: ['ACCEPT', 'DECLINE'],
    packageId: null,
    ...overrides,
  };
}

/**
 * Minimal React + TanStack Query + real axios apiClient harness that executes
 * shipped TSX components (`app/(crew)/tasks.tsx`, `app/(crew)/home.tsx`) and
 * captures every real HTTP call made through `apiClient`.
 */
function createCrewUiHarness(httpAdapter, actorId = CREW_A, harnessOpts = {}) {
  const httpCalls = [];
  const navPushes = [];
  const client = axios.create({ baseURL: 'http://mock.local/api/v1' });
  client.defaults.adapter = async (config) => {
    httpCalls.push({
      method: (config.method || 'get').toUpperCase(),
      url: config.url,
      params: config.params ?? null,
      body: config.data ? JSON.parse(config.data) : null,
      ifMatch: config.headers?.get?.('If-Match') ?? config.headers?.['If-Match'] ?? null,
      idempotencyKey: config.headers?.get?.('Idempotency-Key') ?? config.headers?.['Idempotency-Key'] ?? null,
    });
    return httpAdapter(config, httpCalls.length);
  };

  let cursor = 0;
  let slots = [];
  let effects = [];
  let dirty = false;
  let tree = null;
  let currentComponent = null;
  const queryCache = new Map();
  const changed = (a, b) => !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]));

  const react = {
    Fragment: 'Fragment',
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState: (initial) => {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [
        slots[i],
        (next) => {
          const value = typeof next === 'function' ? next(slots[i]) : next;
          if (!Object.is(value, slots[i])) {
            slots[i] = value;
            dirty = true;
          }
        },
      ];
    },
    useRef: (val) => {
      const i = cursor++;
      if (!(i in slots)) slots[i] = { current: val };
      return slots[i];
    },
    useCallback: (fn, deps) => {
      const i = cursor++;
      if (!slots[i] || changed(slots[i].deps, deps)) slots[i] = { deps, fn };
      return slots[i].fn;
    },
    useMemo: (fn, deps) => {
      const i = cursor++;
      if (!slots[i] || changed(slots[i].deps, deps)) slots[i] = { deps, value: fn() };
      return slots[i].value;
    },
    useEffect: (fn, deps) => {
      const i = cursor++;
      if (!slots[i] || changed(slots[i].deps, deps)) {
        const old = slots[i];
        slots[i] = { deps, cleanup: old?.cleanup };
        effects.push(() => {
          old?.cleanup?.();
          slots[i].cleanup = fn();
        });
      }
    },
  };

  // Lightweight live useInfiniteQuery / useQuery backed by real queryFn execution
  function useInfiniteQuery(opts) {
    const key = JSON.stringify(opts.queryKey);
    const [, setTick] = react.useState(0);
    const entry = queryCache.get(key) ?? {
      data: undefined,
      error: null,
      isPending: true,
      isFetching: false,
      isFetchingNextPage: false,
      isError: false,
      hasNextPage: false,
      fetchStatus: 'idle',
      started: false,
    };
    queryCache.set(key, entry);

    const runFetch = async (pageParam = opts.initialPageParam, append = false) => {
      if (opts.enabled === false) return;
      entry.isFetching = true;
      entry.fetchStatus = 'fetching';
      setTick((t) => t + 1);
      try {
        const page = await opts.queryFn({ pageParam, signal: new AbortController().signal });
        const pages = append && entry.data ? [...entry.data.pages, page] : [page];
        const pageParams = append && entry.data ? [...entry.data.pageParams, pageParam] : [pageParam];
        entry.data = { pages, pageParams };
        entry.error = null;
        entry.isError = false;
        entry.isPending = false;
        const next = opts.getNextPageParam ? opts.getNextPageParam(page, pages, pageParam, pageParams) : undefined;
        entry.hasNextPage = next != null;
      } catch (err) {
        entry.error = err;
        entry.isError = true;
        entry.isPending = false;
      } finally {
        entry.isFetching = false;
        entry.fetchStatus = 'idle';
        setTick((t) => t + 1);
      }
    };

    const refetch = react.useCallback(() => runFetch(opts.initialPageParam, false), [key, opts.enabled]);

    if (opts.enabled !== false && !entry.started) {
      entry.started = true;
      void runFetch(opts.initialPageParam, false);
    }

    return {
      ...entry,
      refetch,
      fetchNextPage: async () => {
        const pages = entry.data?.pages ?? [];
        const last = pages[pages.length - 1];
        const next = opts.getNextPageParam ? opts.getNextPageParam(last, pages, entry.data?.pageParams.at(-1), entry.data?.pageParams ?? []) : undefined;
        if (next != null) await runFetch(next, true);
      },
    };
  }

  function useQuery(opts) {
    if (harnessOpts.liveReadQuery) {
      const result = useInfiniteQuery({ ...opts, initialPageParam: null });
      return { ...result, data: result.data?.pages[0] };
    }
    return { data: undefined, error: null, isError: false, isPending: false, isFetching: false, refetch: async () => ({ isSuccess: false }) };
  }

  const queryClient = {
    getQueryData: () => undefined,
    setQueryData: () => {},
    resetQueries: async () => {},
    invalidateQueries: async () => {},
  };

  const authState = {
    user: { id: actorId, role_code: 'REPAIR_CREW', must_change_password: false, full_name: 'KTV Hoàng Hải', employee_code: 'NV-001' },
    token: 'mock-jwt-token',
    status: 'AUTHENTICATED',
  };
  const authListeners = new Set();
  const useAuthStore = Object.assign((sel) => sel(authState), {
    getState: () => authState,
    subscribe(listener) {
      authListeners.add(listener);
      return () => authListeners.delete(listener);
    },
  });

  let queueIdentity = { actor: actorId, role: 'REPAIR_CREW', environment: client.defaults.baseURL,
    scope: JSON.stringify([actorId, 'sid-1']), partition: `part-${actorId}` };
  const modules = new Map();
  let uuidSeq = 1;

  function loadTs(rel, extraMocks = {}) {
    if (modules.has(rel)) return modules.get(rel).exports;
    const mod = { exports: {} };
    modules.set(rel, mod);
    const full = path.join(__dirname, '..', rel);
    const js = ts.transpileModule(fs.readFileSync(full, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;

    const resolveRel = (fromRel, req) => {
      const dir = path.dirname(fromRel);
      const base = path.normalize(path.join(dir, req)).replace(/\\/g, '/');
      for (const ext of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
        const candidate = base + ext;
        const abs = path.join(__dirname, '..', candidate);
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return candidate;
      }
      return null;
    };

    const native = {
      StyleSheet: { create: (o) => o, absoluteFill: {} },
      Platform: { OS: 'android', select: (o) => o.default ?? o.android },
      AccessibilityInfo: { addEventListener: () => ({ remove() {} }), isReduceMotionEnabled: async () => true, announceForAccessibility: () => {} },
      AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
      Clipboard: { setString: () => {} },
      Keyboard: { dismiss: () => {} },
      useWindowDimensions: () => ({ width: 390, height: 844, scale: 1, fontScale: 1 }),
      View: 'View', Text: 'Text', Pressable: 'Pressable', ScrollView: 'ScrollView',
      TextInput: 'TextInput', Modal: 'Modal', KeyboardAvoidingView: 'KeyboardAvoidingView',
      ActivityIndicator: 'ActivityIndicator', Image: 'Image', ImageBackground: 'ImageBackground',
    };

    vm.runInNewContext(js, {
      module: mod,
      exports: mod.exports,
      React: react,
      BigInt,
      Date,
      Intl,
      Map,
      Set,
      Uint8Array,
      ArrayBuffer,
      Uint32Array,
      DataView,
      TextEncoder,
      TextDecoder,
      URL,
      AbortController,
      setTimeout,
      clearTimeout,
      setInterval: (...args) => setInterval(...args).unref(),
      clearInterval,
      ...(harnessOpts.globals || {}),
      require: (name) => {
        if (extraMocks[name]) return extraMocks[name];
        if (name === 'react') return { ...react, default: react };
        if (name === 'react-native') return native;
        if (name === 'axios') return axios;
        if (name === 'node:os') return os;
        if (name === 'node:path') return path;
        if (name === 'node:crypto') return crypto;
        if (name === 'expo-file-system') {
          if (harnessOpts.expoFsMock) return harnessOpts.expoFsMock;
          return {
            Paths: { document: harnessOpts.documentPath },
            Directory: class {
              constructor(...segments) { this.uri = path.join(...segments); }
              get exists() { return fs.existsSync(this.uri); }
              create() { fs.mkdirSync(this.uri, { recursive: true }); }
            },
            File: class {
              constructor(parent, name) { this.uri = name ? path.join(parent.uri, name) : parent; }
              get exists() { return fs.existsSync(this.uri); }
              write(bytes) { fs.writeFileSync(this.uri, bytes); }
              async bytes() { return fs.readFileSync(this.uri); }
              async arrayBuffer() { const bytes = fs.readFileSync(this.uri); return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); }
            },
          };
        }
        if (name === 'expo-modules-core') return { requireOptionalNativeModule: () => null };
        if (name === 'expo-secure-store') return harnessOpts.secureStore ?? {
          getItemAsync: async () => null, setItemAsync: async () => {},
        };
        if (name === 'expo-crypto') return harnessOpts.expoCryptoMock ??
          { CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, digestStringAsync: async () => 'a'.repeat(64) };
        if (name === '../offline/database' || name.endsWith('/offline/database')) {
          if (harnessOpts.openSqlite) {
            return { openDatabase: harnessOpts.openSqlite, initDatabase: async () => {} };
          }
          if (harnessOpts.sqlitePort) {
            return { openDatabase: () => harnessOpts.sqlitePort, initDatabase: async () => {} };
          }
          return { openDatabase: () => ({}), initDatabase: async () => {} };
        }
        if (name.endsWith('/components/InputField')) return { InputField: (p) => react.createElement('InputField', p) };
        if (name === '@tanstack/react-query') return { useInfiniteQuery, useQuery, useQueryClient: () => queryClient };
        if (name === 'expo-router') {
          return {
            useRouter: () => ({ push: (p) => navPushes.push(p), replace: (p) => navPushes.push(p) }),
            useFocusEffect: (fn) => react.useEffect(() => fn(), [fn]),
            useLocalSearchParams: () => harnessOpts.routeParams ?? {},
            usePathname: () => '/(crew)/tasks',
          };
        }
        if (name === '@expo/vector-icons') return { MaterialIcons: 'MaterialIcons' };
        if (name === 'react-native-webview') return { WebView: 'WebView' };
        if (name === 'react-native-safe-area-context') return { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, bottom: harnessOpts.bottomInset ?? 0, left: 0, right: 0 }) };
        if (name.endsWith('/api/client') || name === './client') return { apiClient: client, API_BASE_URL: client.defaults.baseURL };
        if (name.endsWith('/store/auth')) return { useAuthStore };
        if (name.endsWith('/api/authApi')) return { passwordSessionIdentity: token => token ? queueIdentity.scope : null };
        if (name.endsWith('/utils/uuid')) return { uuidv4: () => `00000000-0000-4000-8000-${String(uuidSeq++).padStart(12, '0')}` };
        if (name.endsWith('/design-tokens')) return require('./helpers/design-tokens.cjs');
        if (name.endsWith('/SafeAreaScreen')) return { SafeAreaScreen: ({ children, ...props }) => react.createElement('SafeAreaScreen', props, children) };
        if (name.endsWith('/AppHeader')) return { AppHeader: 'AppHeader' };
        if (name.endsWith('/Card')) return { Card: ({ children, ...p }) => react.createElement('Card', p, children) };
        if (name.endsWith('/Chip')) return { Chip: 'Chip' };
        if (name.endsWith('/EmptyState')) return { EmptyState: (p) => react.createElement('EmptyState', p) };
        if (name.endsWith('/FAB')) return { FAB: 'FAB' };
        if (name.endsWith('/Button')) return { Button: (p) => react.createElement('Button', p) };
        if (name.endsWith('/ViewFinder')) return { ViewFinder: 'ViewFinder' };
        if (name === './CrewTaskMap') return { CrewTaskMap: 'CrewTaskMap' };
        if (name.endsWith('/InputField')) return { InputField: (p) => react.createElement('InputField', p) };
        if (name.endsWith('/CrewTaskStatus')) return { CrewTaskStatus: 'CrewTaskStatus' };
        if (name.endsWith('/DisplayCodeText')) return { DisplayCodeText: (p) => react.createElement('DisplayCodeText', p) };
        if (name.endsWith('/components/crew/CrewMotion')) return { CrewPressable: 'CrewPressable', CrewContentTransition: ({ children }) => react.createElement('CrewContentTransition', {}, children) };
        if (name.endsWith('/components/crew/CrewHomeTaskPressable')) return { CrewHomeTaskPressable: 'CrewHomeTaskPressable' };
        if (name.endsWith('/components/crew/crewAdaptiveLayout')) return { crewAdaptiveLayout: () => ({ compact: false, inset: 16, stackedHomeMetrics: false }) };
        if (name.endsWith('/offline/upload-queue') || name === './upload-queue') return {
          currentQueueIdentity: () => queueIdentity,
          sameQueueIdentity: (expected, actual = queueIdentity) => expected?.actor === actual?.actor && expected?.scope === actual?.scope,
        };
        if (name.endsWith('/api/crewOfflineEditorSource')) return { retainCrewEditorSource: async () => false, readCrewEditorSource: async () => { throw new Error('unused'); } };
        if (name.endsWith('/hooks/useCrewFieldTaskRecovery')) return { useCrewFieldTaskRecovery: () => ({ items: [] }) };
        if (name.endsWith('/api/crewFieldTaskRecovery')) return { fieldRecoveryDestination: () => ({}), fieldRecoveryForTask: () => null, fieldRecoverySummary: () => '', fieldRecoveryTitle: () => '' };
        if (name.endsWith('/assets/reporter/terrain-road.png')) return 1;
        const resolved = resolveRel(rel, name);
        if (resolved) return loadTs(resolved, extraMocks);
        throw new Error(`Unmocked require(${name}) from ${rel}`);
      },
    }, { filename: rel });
    return mod.exports;
  }

  function renderComponent(Component) {
    currentComponent = Component;
    cursor = 0;
    effects = [];
    dirty = false;
    tree = expand(Component({}));
    if (harnessOpts.cleanupUnusedHooks) {
      for (const slot of slots.splice(cursor)) slot?.cleanup?.();
    }
    const pending = effects;
    effects = [];
    for (const eff of pending) eff();
    return tree;
  }

  function expand(node) {
    if (node == null || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(expand);
    if (typeof node.type === 'function') {
      return expand(node.type(node.props));
    }
    if (node.props?.children !== undefined) {
      return { ...node, props: { ...node.props, children: expand(node.props.children) } };
    }
    return node;
  }

  async function flush(rounds = 4) {
    for (let i = 0; i < rounds; i++) {
      await new Promise((r) => setImmediate(r));
      if (dirty && currentComponent) {
        renderComponent(currentComponent);
      }
    }
    if (currentComponent) renderComponent(currentComponent);
  }

  function collectNodes(root = tree, out = []) {
    if (!root || typeof root !== 'object') return out;
    if (Array.isArray(root)) {
      for (const item of root) collectNodes(item, out);
      return out;
    }
    out.push(root);
    if (root.props?.children) collectNodes(root.props.children, out);
    return out;
  }

  function allText() {
    return collectNodes()
      .filter((n) => n.type === 'Text')
      .map((n) => {
        const c = n.props?.children;
        return Array.isArray(c) ? c.flat(Infinity).join('') : String(c ?? '');
      })
      .join(' ');
  }

  function changeSession(actor, sid) {
    authState.user = { ...authState.user, id: actor };
    authState.token = sid;
    queueIdentity = { ...queueIdentity, actor, scope: JSON.stringify([actor, sid]), partition: `part-${actor}` };
    for (const listener of authListeners) listener();
  }
  return { loadTs, renderComponent, flush, collectNodes, allText, httpCalls, navPushes, authState, apiClient: client, changeSession };
}

// ---------------------------------------------------------------------------
const CP04B_AS_OF = '2026-12-20T10:00:00Z';
function inspectionRow(fields = {}) {
  return { id: TASK_ID, projectId: PROJECT_ID, crewId: CREW_A, assignmentId: ASSIGN_A, taskCode: 'XZ4KM',
    assignmentStatus: 'ACTIVE', acceptanceOutcome: 'PENDING', isHistory: false, mode: null,
    status: 'NEWASSIGNED', version: 'AAAAAAAAAAE=', defectIds: [], policyVersionId: null, dueAt: null, ...fields };
}
function inspectionDetail(fields = {}) {
  return { id: TASK_ID, projectId: PROJECT_ID, assignmentId: ASSIGN_A, assignedToUserId: CREW_A,
    taskCode: 'XZ4KM', mode: 'MEASURE_ONLY', status: 'NewAssigned', version: 'AAAAAAAAAAE=', ...fields };
}

// CP04b: list retry and read-only task detail use the pinned Crew contract.
// ---------------------------------------------------------------------------

test('[CP04b] Crew Tasks retries API-037 and opens API-080 with the same task and project', async () => {
  let attempt = 0;
  const h = createCrewUiHarness(async (config) => {
    if (config.url === '/me/inspection-tasks') {
      attempt += 1;
      if (attempt === 1) throw problem(config, 503, 'service_unavailable');
      return ok(config, { items: [inspectionRow()], nextCursor: null, asOf: CP04B_AS_OF });
    }
    if (config.url === `/projects/${PROJECT_ID}/field-inspection-tasks/${TASK_ID}`) {
      return ok(config, inspectionDetail(), 200, '"AAAAAAAAAAE="');
    }
    throw new Error(`FORBIDDEN LEGACY OR UNEXPECTED URL: ${config.method} ${config.url}`);
  }, CREW_A, { liveReadQuery: true, cleanupUnusedHooks: true });

  const tasksMod = h.loadTs('app/(crew)/tasks.tsx');
  h.renderComponent(tasksMod.default);
  await h.flush();

  assert.equal(h.httpCalls.length, 1);
  assert.equal(h.httpCalls[0].method, 'GET');
  assert.equal(h.httpCalls[0].url, '/me/inspection-tasks');
  assert.equal(h.httpCalls[0].params.statusGroup, 'INCOMPLETE');

  const listControls = h.collectNodes();
  const searchLabel = 'Tìm theo mã nhiệm vụ hoặc UUID';
  const searchIndex = listControls.findIndex(n => n.props?.placeholder === searchLabel);
  assert.ok(searchIndex >= 0, 'Search must advertise the supported task code or UUID');
  assert.equal(listControls[searchIndex].props.accessibilityLabel, searchLabel);
  const tabIndex = listControls.findIndex(n => n.props?.accessibilityRole === 'tab');
  assert.ok(tabIndex > searchIndex, 'The search and filters must appear before the task segments');

  // 503 MUST render clear error and Retry action (EmptyState actionLabel='Thử lại')
  const nodesAfter503 = h.collectNodes();
  const emptyError = nodesAfter503.find((n) => n.type === 'EmptyState' && /503|không khả dụng/i.test(String(n.props?.message ?? '')));
  assert.ok(emptyError, 'Expected EmptyState with 503 error message on CrewTasksScreen');
  assert.equal(emptyError.props.actionLabel, 'Thử lại');
  assert.equal(typeof emptyError.props.onAction, 'function');

  // User clicks Retry -> calls API-037 again -> 200
  emptyError.props.onAction();
  await h.flush();

  assert.equal(h.httpCalls.length, 2);
  assert.equal(h.httpCalls[1].url, '/me/inspection-tasks');

  // Real row is rendered and tapping it opens the detail bottom sheet & calls API-080 with exact (projectId, taskId)
  const taskButton = h.collectNodes().find((n) => n.type === 'CrewHomeTaskPressable' && typeof n.props?.onPress === 'function');
  assert.ok(taskButton, 'Expected real R4 task row to render after API-037 200');
  taskButton.props.onPress();
  await h.flush();

  const detailCall = h.httpCalls.find((c) => c.url === `/projects/${PROJECT_ID}/field-inspection-tasks/${TASK_ID}`);
  assert.ok(detailCall, 'Expected API-080 GET /projects/{projectId}/field-inspection-tasks/{taskId} when opening detail sheet');
  assert.equal(detailCall.method, 'GET');
  assert.match(h.allText(), /Đo kiểm hiện trường/);
  assert.equal(h.collectNodes().some(node => ['Nhận nhiệm vụ', 'Bắt đầu', 'Gửi hồ sơ'].includes(node.props.title)), false);
  assert.ok(h.httpCalls.every(call => call.method === 'GET'));

  // Closing the detail sheet returns to the list without losing state
  const closeBtn = h.collectNodes().find((n) => n.props?.accessibilityLabel === 'Đóng chi tiết nhiệm vụ' && typeof n.props?.onPress === 'function');
  assert.ok(closeBtn, 'Expected close button on detail sheet');
  closeBtn.props.onPress();
  await h.flush();
  assert.ok(h.collectNodes().some((n) => n.type === 'CrewHomeTaskPressable'), 'List row remains mounted after closing sheet');
});

// ---------------------------------------------------------------------------
// 2. P0-01 RED/GREEN: CrewHomeScreen calls M01 GET /me/crew-tasks, handles 503 + Retry,
//    and navigates "Xem tất cả" -> /(crew)/tasks
test('[CP04b] Crew screens clear denied reads and retry a temporary detail failure', async t => {
  const errors = [
    [401, 'unauthorized', /đăng nhập lại/],
    [403, 'access_forbidden', /không có quyền/],
    [404, 'not_found', /Không tìm thấy/],
    [503, 'service_unavailable', /503|không khả dụng/i],
  ];
  for (const [status, code, message] of errors) {
    await t.test(`HTTP ${status}`, async () => {
      const h = createCrewUiHarness((config, count) => {
        assert.equal(config.method, 'get');
        assert.equal(config.url, `/projects/${PROJECT_ID}/field-inspection-tasks/${TASK_ID}`);
        if (count === 1) throw problem(config, status, code);
        return ok(config, inspectionDetail({ mode: null }), 200, '"AAAAAAAAAAE="');
      }, CREW_A, { liveReadQuery: true, routeParams: { projectId: PROJECT_ID, id: TASK_ID } });
      h.renderComponent(h.loadTs('app/(crew)/wo-detail.tsx').default);
      await h.flush();
      assert.equal(h.httpCalls.length, 1);
      assert.match(h.allText(), message);
      assert.doesNotMatch(h.allText(), /XZ4KM/);
      const retry = h.collectNodes().find(node => node.props.title === 'Thử lại');
      assert.equal(!!retry, status === 503);
      if (retry) {
        retry.props.onPress();
        await h.flush();
        assert.match(h.allText(), /XZ4KM/);
        assert.match(h.allText(), /Chưa xác định loại công việc/);
      }

      const list = createCrewUiHarness((config, count) => {
        assert.equal(config.method, 'get');
        assert.equal(config.url, '/me/inspection-tasks');
        if (count === 1) return ok(config, { items: [inspectionRow()], nextCursor: null, asOf: CP04B_AS_OF });
        throw problem(config, status, code);
      });
      list.renderComponent(list.loadTs('app/(crew)/tasks.tsx').default);
      await list.flush();
      assert.match(list.allText(), /XZ4KM/);
      list.collectNodes().find(node => node.props.accessibilityLabel === 'Tải lại nhiệm vụ').props.onPress();
      await list.flush();
      assert.doesNotMatch(list.allText(), /XZ4KM/);
      const error = list.collectNodes().find(node => node.props.title === 'Lỗi tải danh sách nhiệm vụ');
      assert.match(error.props.message, message);
    });
  }
});

test('[CP04b] Crew detail rejects mismatched authority, ETag and an in-flight session change', async t => {
  const detailUrl = `/projects/${PROJECT_ID}/field-inspection-tasks/${TASK_ID}`;
  for (const [name, fields, etag = '"AAAAAAAAAAE="'] of [
    ['actor', { assignedToUserId: CREW_B }],
    ['project', { projectId: CREW_B }],
    ['task', { id: CREW_B }],
    ['assignment', { assignmentId: ASSIGN_B }],
    ['ETag', {}, '"AAAAAAAAAAM="'],
    ['weak ETag', {}, 'W/"AAAAAAAAAAE="'],
    ['invalid row version', { version: 'broken' }, '"broken"'],
    ['session', {}],
  ]) {
    await t.test(name, async () => {
      let release;
      const h = createCrewUiHarness(config => {
        assert.equal(config.method, 'get');
        assert.equal(config.url, detailUrl);
        const response = ok(config, inspectionDetail(fields), 200, etag);
        if (name !== 'session') return response;
        return new Promise(resolve => { release = () => resolve(response); });
      }, CREW_A, { liveReadQuery: true });
      const { CrewInspectionTaskReadPanel } = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
      h.renderComponent(() => CrewInspectionTaskReadPanel({ projectId: PROJECT_ID, taskId: TASK_ID, assignmentId: ASSIGN_A }));
      await h.flush();
      if (name === 'session') {
        assert.match(h.allText(), /Đang tải thông tin nhiệm vụ/);
        h.changeSession(CREW_B, 'other-actor');
        h.changeSession(CREW_A, 'sid-1');
        release();
        await h.flush();
      }
      const expected = name === 'assignment' ? /Phân công vừa thay đổi/ : /Không tải được dữ liệu nhiệm vụ/;
      assert.match(h.allText(), expected);
      assert.doesNotMatch(h.allText(), /XZ4KM/);
      assert.equal(h.httpCalls.length, 1);
    });
  }
});

// ---------------------------------------------------------------------------

test('[CP04c] Crew Home retries API-037 and opens the read-only sheet with the listed assignment', async () => {
  let attempt = 0;
  const detailUrl = `/projects/${PROJECT_ID}/field-inspection-tasks/${TASK_ID}`;
  const h = createCrewUiHarness(async (config) => {
    assert.equal(config.method, 'get');
    if (config.url === '/me/inspection-tasks') {
      attempt += 1;
      if (attempt === 1) throw problem(config, 503, 'service_unavailable');
      const next = config.params?.cursor === 'second-home-page';
      return ok(config, { items: next ? [] : [inspectionRow()], nextCursor: next ? null : 'second-home-page', asOf: CP04B_AS_OF });
    }
    if (config.url === detailUrl) return ok(config, inspectionDetail(), 200, '"AAAAAAAAAAE="');
    throw new Error(`FORBIDDEN LEGACY OR UNEXPECTED URL: ${config.method} ${config.url}`);
  }, CREW_A, { liveReadQuery: true, cleanupUnusedHooks: true });

  const homeMod = h.loadTs('app/(crew)/home.tsx');
  h.renderComponent(homeMod.default);
  await h.flush();

  assert.equal(h.httpCalls.length, 1);
  assert.equal(h.httpCalls[0].url, '/me/inspection-tasks');
  assert.match(h.allText(), /503|không khả dụng/i);

  // User presses Retry button on Home
  const retryBtn = h.collectNodes().find((n) => n.props?.accessibilityLabel === 'Thử lại' && typeof n.props?.onPress === 'function');
  assert.ok(retryBtn, 'Expected Thử lại button on Home after 503');
  retryBtn.props.onPress();
  await h.flush();

  assert.equal(h.httpCalls.length, 2);
  assert.equal(h.httpCalls[1].url, '/me/inspection-tasks');
  h.collectNodes().find(node => node.props?.title === 'Tải thêm').props.onPress();
  await h.flush();
  assert.equal(h.httpCalls[2].params.cursor, 'second-home-page');
  h.collectNodes().find(node => node.props?.testID === `crew-home-task-${TASK_ID}`).props.onPress();
  await h.flush();
  assert.equal(h.httpCalls[3].url, detailUrl);
  assert.match(h.allText(), /Đo kiểm hiện trường/);
  assert.ok(!h.collectNodes().some(node => ['Nhận nhiệm vụ', 'Bắt đầu', 'Gửi hồ sơ'].includes(node.props?.title)));
  h.changeSession(CREW_A, 'other-session');
  await h.flush();
  assert.ok(!h.collectNodes().some(node => node.props?.accessibilityLabel === 'Đóng chi tiết nhiệm vụ'));

  // Press "Xem tất cả"
  const seeAll = h.collectNodes().find((n) => n.props?.accessibilityLabel === 'Xem tất cả nhiệm vụ');
  assert.ok(seeAll);
  seeAll.props.onPress();
  assert.equal(h.navPushes[0], '/(crew)/tasks');
});

// ---------------------------------------------------------------------------
test('[CP04c] standalone Crew map reads assigned API-080 and matching WGS84 geometry only', async t => {
  const detailUrl = `/projects/${PROJECT_ID}/field-inspection-tasks/${TASK_ID}`;
  const routeVersionId = ASSIGN_B;
  const segmentSetId = CREW_B;
  const shape = { type: 'LineString', coordinates: [[106.6, 10.7], [106.61, 10.71]] };
  for (const scenario of ['valid', 'geometry_409', 'etag', 'segment', 'assignment', 'actor', 'aba', 401, 403, 404, 503]) {
    await t.test(String(scenario), async () => {
      let release;
      let currentAssignment = ASSIGN_A;
      const h = createCrewUiHarness(async config => {
        assert.equal(config.method, 'get');
        if (config.url === detailUrl) {
          if (typeof scenario === 'number') throw problem(config, scenario, 'read_denied');
          return ok(config, inspectionDetail({ routeVersionId, segmentSetId,
            assignmentId: scenario === 'assignment' ? null : currentAssignment,
            assignedToUserId: scenario === 'actor' ? CREW_B : CREW_A,
            defectTarget: { longitude: 106.6, latitude: 10.7 },
          }), 200, '"AAAAAAAAAAE="');
        }
        assert.equal(config.url, `${detailUrl}/geometry`);
        if (scenario === 'geometry_409') throw problem(config, 409, 'source_not_ready');
        const response = ok(config, {
          schemaVersion: 1, projectId: PROJECT_ID, taskId: TASK_ID, routeVersionId,
          segmentSetId: scenario === 'segment' ? CREW_A : segmentSetId, segments: [],
          route: { spatialSrid: 4326, wkt: 'LINESTRING EMPTY', wgs84Geometry: shape },
        }, 200, scenario === 'etag' ? '"AAAAAAAAAAI="' : '"AAAAAAAAAAE="');
        if (scenario !== 'aba') return response;
        return new Promise(resolve => { release = () => resolve(response); });
      }, CREW_A, { routeParams: { projectId: PROJECT_ID, id: TASK_ID } });
      h.loadTs('src/components/crew/CrewTaskMap.tsx', {
        './CrewMotion': { CrewPressable: 'CrewPressable' },
        '../map/RoadGuardMapLibre': { RoadGuardMapLibre: 'RoadGuardMapLibre' },
        './CrewLocationDirections': { CrewLocationDirections: 'CrewLocationDirections' },
      });
      h.renderComponent(h.loadTs('app/(crew)/task-map.tsx').default);
      await h.flush();
      if (scenario === 'aba') {
        assert.equal(typeof release, 'function');
        h.changeSession(CREW_B, 'other-actor');
        h.changeSession(CREW_A, 'sid-1');
        release();
        await h.flush();
      }
      const expectedPaths = [detailUrl];
      if (['valid', 'geometry_409', 'segment', 'etag', 'aba'].includes(scenario)) expectedPaths.push(`${detailUrl}/geometry`);
      assert.deepEqual(h.httpCalls.map(call => call.url), expectedPaths);
      const map = h.collectNodes().find(node => node.type === 'RoadGuardMapLibre');
      if (scenario === 'valid') {
        assert.deepEqual(JSON.parse(JSON.stringify(map?.props.routeCoordinates)), shape.coordinates);
        assert.deepEqual(JSON.parse(JSON.stringify(map.props.markers[0].coordinate)), [106.6, 10.7]);
        const directions = h.collectNodes().find(node => node.type === 'CrewLocationDirections');
        const point = map.props.markers[0];
        assert.equal(await directions.props.revalidate(point), true);
        currentAssignment = ASSIGN_B;
        assert.equal(await directions.props.revalidate(point), false);
        await h.flush();
        assert.equal(h.collectNodes().find(node => node.type === 'RoadGuardMapLibre'), undefined);
        assert.deepEqual(h.httpCalls.slice(2).map(call => call.url), [...expectedPaths, ...expectedPaths]);
      } else {
        assert.equal(map, undefined);
      }
      if (scenario === 'geometry_409') assert.match(h.allText(), /Dữ liệu tuyến chưa sẵn sàng/);
    });
  }
});

// 3. P0-01: Full R4 Task Flow (M02 -> M03/M04 online-only, lost-response M02 reconcile,
//    M05/M06 real SQLite + disk bundle store, M07/M08/M09/M10)
// ---------------------------------------------------------------------------

test('[MOCK][M03] prepares all M05/M06 evidence before M03, replays the same durable command and recovers from M02', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crew-r4-ui-'));
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE local_draft (id TEXT PRIMARY KEY, kind TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);`);
  const sqlitePort = {
    execAsync: async (sql) => { db.exec(sql); },
    runAsync: async (sql, ...params) => db.prepare(sql).run(...params),
    getFirstAsync: async (sql, ...params) => db.prepare(sql).get(...params) ?? null,
    getAllAsync: async (sql, ...params) => db.prepare(sql).all(...params),
  };

  const refBytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
  const refSha = crypto.createHash('sha256').update(refBytes).digest('hex');
  let preparationCount = 0;
  const currentToken = () => 'server-ticket-fixture-' + preparationCount;
  const currentReceipt = () => 'server-receipt-fixture-' + preparationCount;
  const currentCiphertext = () => new Uint8Array(36).fill(preparationCount);
  const taskUrl = `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}`;
  const evidenceUrl = `${taskUrl}/evidence/${REF_FILE_1}`;
  const contentUrl = `${evidenceUrl}/content?proof=server-proof-fixture`;
  let provideReceipt = false;

  let acceptCalls = 0;
  let rejectFirstDispatch = true;
  let taskState = 'OFFERED';
  const h = createCrewUiHarness(async (config) => {
    if (config.method === 'get' && config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}`) {
      return ok(config, {
        ...makeR4TaskSummary({
          state: taskState,
          version: taskState === 'ACCEPTED' ? 'AAAAAAAAAAI=' : 'AAAAAAAAAAE=',
          actions: taskState === 'ACCEPTED' ? ['DOWNLOAD', 'WORK'] : ['ACCEPT', 'DECLINE'],
        }),
        defects: [],
      }, 200, taskState === 'ACCEPTED' ? '"AAAAAAAAAAI="' : '"AAAAAAAAAAE="');
    }
    if (config.method === 'post' && config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/accept`) {
      const saved = db.prepare("SELECT payload FROM local_draft WHERE kind = 'crew-r4-accept'").get();
      assert.deepEqual(JSON.parse(saved.payload).request, JSON.parse(config.data));
      assert.equal(JSON.parse(saved.payload).dispatchStarted, true);
      acceptCalls += 1;
      if (rejectFirstDispatch) {
        rejectFirstDispatch = false;
        throw new axios.AxiosError('preparation_invalid', undefined, config, undefined, ok(config, { code: 'preparation_invalid' }, 409));
      }
      if (acceptCalls === 2 || acceptCalls === 3) throw Error('network_timeout_before_accept');
      if (acceptCalls === 4) {
        throw new axios.AxiosError('preparation_invalid', undefined, config, undefined, ok(config, { code: 'preparation_invalid' }, 409));
      }
      // A gateway timeout can arrive after the server has accepted the task.
      taskState = 'ACCEPTED';
      throw new axios.AxiosError('network_timeout_after_accept', undefined, config, undefined, ok(config, {}, 408));
    }
    if (config.method === 'get' && config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/bundle`) {
      if (taskState === 'OFFERED') {
        assert.deepEqual({ ...config.params }, { assignmentId: ASSIGN_A, deviceId: DEVICE_ID });
        preparationCount += 1;
        return ok(config, { task: makeR4TaskSummary(), preparationToken: currentToken(),
          evidenceRefs: [{ fileId: REF_FILE_1 }, { fileId: REF_FILE_1.toUpperCase() }] }, 200, '"AAAAAAAAAAE="');
      }
      return ok(config, {
        task: makeR4TaskSummary({ state: 'ACCEPTED', version: 'AAAAAAAAAAI=', actions: ['DOWNLOAD', 'WORK'] }),
        route: { routeId: ROUTE_ID, geometryVersion: 'v1', centerline: [[106.7, 10.77], [106.71, 10.78]], sections: [{ sectionId: 'sec-1', fromM: 0, toM: 1000, widthM: 5 }] },
        policy: { revisionId: REV_V1, revisionNo: 1, effectiveAt: '2026-12-12T23:45:00Z', rules: [], methods: [], validUntil: null },
        defects: [],
        verificationTargets: [],
        approvedItems: [],
        photoRules: { observationMin: 3, measurementMin: 3, repairBeforeMin: 3, repairAfterMin: 3, sameVisitBeforeReuse: true, allowPostSealAdditions: false },
        fastTrackWindows: [{ sectionId: 'sec-1', startBefore: '2026-12-16T00:00:00Z' }],
        evidenceRefs: [{ fileId: REF_FILE_1, sourceId: 'src-1' }],
        round: 1,
        roundDueAt: '2026-12-18T00:00:00Z',
        normalContinuation: false,
        snapshotId: SNAPSHOT_1,
        timeAnchorId: ANCHOR_1,
        deviceId: DEVICE_ID,
        serverTime: '2026-12-13T01:00:00Z',
        validUntil: '2026-12-15T00:00:00Z',
      }, 200, '"AAAAAAAAAAI="');
    }
    if (config.method === 'get' && config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/evidence/${REF_FILE_1}`) {
      if (taskState === 'OFFERED') assert.equal(config.headers.get('X-Crew-Preparation'), currentToken());
      return ok(config, {
        contentUrl: taskState === 'OFFERED' ? '/api/v1' + contentUrl : 'http://storage.local/ref-1.png',
        expiresAt: '2026-12-14T00:00:00Z',
        mediaType: 'image/png',
        checksumSha256: refSha,
      });
    }
    if (config.method === 'get' && config.url === contentUrl) {
      assert.equal(config.headers.get('X-Crew-Preparation'), currentToken());
      return { ...ok(config, currentCiphertext().buffer), headers: provideReceipt ? { 'X-Crew-Receipt': currentReceipt() } : {} };
    }
    throw new Error(`Unexpected ${config.method} ${config.url}`);
  });

  try {
    const flowMod = h.loadTs('src/hooks/useCrewR4TaskFlow.ts');
    const identity = h.loadTs('src/offline/upload-queue.ts').currentQueueIdentity();
    const accountScope = 'http://mock.local/api/v1|' + CREW_A + '|REPAIR_CREW';
    const files = new Map();
    let brokenRead = 'unreadable';
    const commandOptions = {
      projectId: PROJECT_ID, taskId: TASK_ID, assignmentId: ASSIGN_A, identity, port: sqlitePort,
      resolveDevice: async () => ({ deviceId: DEVICE_ID, registrationId: 'fixture-registration' }),
      openFiles: async () => ({
        write: (id, bytes) => files.set(id, bytes),
        read: async id => {
          if (brokenRead === 'unreadable') throw Error('EACCES');
          if (brokenRead === 'missing') throw Error('ENOENT');
          if (brokenRead === 'corrupt') return new Uint8Array(36);
          return files.get(id);
        },
      }),
      isOnline: true,
    };

    // 1. Offline accept MUST be blocked (never POSTs, never queues)
    await assert.rejects(
      () => flowMod.acceptAndReconcileCrewTaskR4({ ...commandOptions, isOnline: false }),
      /crew_r4_accept_online_only/,
    );
    assert.equal(acceptCalls, 0);

    await assert.rejects(flowMod.acceptAndReconcileCrewTaskR4(commandOptions), /crew_r4_preparation_file_invalid/);
    assert.equal(acceptCalls, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM local_draft').get().n, 0);
    provideReceipt = true;
    const readAttempt = () => JSON.parse(db.prepare('SELECT payload FROM local_draft').get().payload);
    let previousAttempt;
    for (const mode of ['unreadable', 'missing', 'corrupt']) {
      brokenRead = mode;
      const recoveryStart = h.httpCalls.length;
      await assert.rejects(flowMod.acceptAndReconcileCrewTaskR4(commandOptions), /crew_r4_preparation_file_invalid/);
      const prepared = readAttempt();
      assert.equal(prepared.dispatchStarted, false);
      assert.equal(acceptCalls, 0);
      if (previousAttempt) {
        assert.notEqual(prepared.key, previousAttempt.key);
        assert.notDeepEqual(prepared.request, previousAttempt.request);
        assert.deepEqual(h.httpCalls.slice(recoveryStart).map(({ url }) => url),
          [taskUrl, taskUrl, taskUrl + '/bundle', evidenceUrl, contentUrl]);
      }
      previousAttempt = prepared;
    }
    brokenRead = null;
    await assert.rejects(flowMod.acceptAndReconcileCrewTaskR4(commandOptions), /preparation_invalid/);
    const rejected = readAttempt();
    assert.equal(rejected.rejected, true);

    const start = h.httpCalls.length;
    await assert.rejects(flowMod.acceptAndReconcileCrewTaskR4(commandOptions), /network_timeout_before_accept/);
    assert.deepEqual(h.httpCalls.slice(start).map(({ url }) => url),
      [taskUrl, taskUrl + '/bundle', evidenceUrl, contentUrl, taskUrl + '/accept', taskUrl]);
    const unknown = readAttempt();
    assert.notEqual(unknown.key, rejected.key);
    brokenRead = 'missing';
    const unknownStart = h.httpCalls.length;
    await assert.rejects(flowMod.acceptAndReconcileCrewTaskR4({
      ...commandOptions, openFiles: async () => { throw Error('ENOENT'); },
    }), /network_timeout_before_accept/);
    assert.deepEqual(h.httpCalls.slice(unknownStart).map(({ url }) => url), [taskUrl, taskUrl + '/accept', taskUrl]);
    assert.deepEqual(readAttempt(), unknown);
    await assert.rejects(flowMod.acceptAndReconcileCrewTaskR4(commandOptions), /preparation_invalid/);
    assert.deepEqual(readAttempt(), { ...unknown, rejected: true });
    const [, first, replay, rejectedReplay] = h.httpCalls.filter(({ url }) => url === taskUrl + '/accept');
    assert.deepEqual(replay, first);
    assert.deepEqual(rejectedReplay, first);
    assert.equal(first.ifMatch, '"AAAAAAAAAAE="');

    brokenRead = null;
    const retryStart = h.httpCalls.length;
    const accepted = await flowMod.acceptAndReconcileCrewTaskR4(commandOptions);
    assert.deepEqual(h.httpCalls.slice(retryStart).map(({ url }) => url),
      [taskUrl, taskUrl + '/bundle', evidenceUrl, contentUrl, taskUrl + '/accept', taskUrl]);
    assert.notEqual(readAttempt().key, unknown.key);
    assert.deepEqual(readAttempt().request.preparedFiles, [{ fileId: REF_FILE_1,
      sha256: crypto.createHash('sha256').update(currentCiphertext()).digest('hex'), receipt: currentReceipt() }]);
    brokenRead = 'missing';
    await flowMod.acceptAndReconcileCrewTaskR4(commandOptions);
    assert.equal(acceptCalls, 5);
    assert.equal(accepted.reconciledFromM02, true);
    assert.equal(accepted.task.state, 'ACCEPTED');

    // 3. Prepare offline bundle (M05 + M06) using Anti's crewTaskR4BundleStore
    const prep = await flowMod.prepareCrewTaskBundleOfflineR4({
      port: sqlitePort,
      accountScope,
      projectId: PROJECT_ID,
      taskId: TASK_ID,
      assignmentId: ASSIGN_A,
      downloadBytes: async () => refBytes,
      writeLocalFile: async (fileId, bytes) => {
        const dest = path.join(tmpDir, `${fileId}.png`);
        fs.writeFileSync(dest, bytes);
        return dest;
      },
      sha256Bytes: async (bytes) => crypto.createHash('sha256').update(bytes).digest('hex'),
    });
    assert.equal(prep.offlineReady, true);
    assert.equal(prep.readinessStatus, 'OFFLINE_READY');

    // 4. Reopen offline (zero network) -> still OFFLINE_READY when file exists
    const offlineOk = await flowMod.readCrewTaskOfflineStateR4(sqlitePort, accountScope, PROJECT_ID, TASK_ID);
    assert.equal(offlineOk.offlineReady, true);

    // 5. Simulate missing/deleted evidence file on disk -> fail closed to INCOMPLETE and explain missing file
    fs.unlinkSync(path.join(tmpDir, `${REF_FILE_1}.png`));
    const offlineMissing = await flowMod.readCrewTaskOfflineStateR4(sqlitePort, accountScope, PROJECT_ID, TASK_ID);
    assert.equal(offlineMissing.offlineReady, false);
    assert.equal(offlineMissing.readinessStatus, 'INCOMPLETE');
    assert.deepEqual(Array.from(offlineMissing.missingFileIds), [REF_FILE_1]);
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('[FIELD] one reference is prepared before M03 and decrypted once without redundant plaintext hashing', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('CREATE TABLE local_draft (id TEXT PRIMARY KEY, kind TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)');
  const stats = new Map();
  let phase = 'before-M03';
  let networkDown = false;
  let accepted = false;
  let preparedCiphertext;
  let plaintextOnDisk;
  const measured = (step, operation) => {
    const key = phase + '/' + step;
    const statsForStep = stats.get(key) ?? { count: 0, ms: 0 };
    stats.set(key, statsForStep);
    statsForStep.count++;
    const start = performance.now();
    return Promise.resolve().then(operation).finally(() => { statsForStep.ms += performance.now() - start; });
  };
  const port = {
    execAsync: async sql => db.exec(sql),
    runAsync: (sql, ...args) => measured('sqlite-write', () => db.prepare(sql).run(...args)),
    getFirstAsync: (sql, ...args) => measured('sqlite-read', () => db.prepare(sql).get(...args) ?? null),
    getAllAsync: async (sql, ...args) => db.prepare(sql).all(...args),
  };
  const raw = new Uint8Array(256 * 1024).fill(7);
  const activationKey = Buffer.alloc(32, 11);
  const nonce = Buffer.alloc(12, 19);
  const cipher = crypto.createCipheriv('aes-256-gcm', activationKey, nonce);
  const encrypted = Buffer.concat([cipher.update(raw), cipher.final()]);
  const tag = cipher.getAuthTag();
  const ciphertext = Uint8Array.from(Buffer.concat([nonce, encrypted, tag]));
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  const taskUrl = `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}`;
  const evidenceUrl = taskUrl + '/evidence/' + REF_FILE_1;
  const contentUrl = evidenceUrl + '/content?proof=fixture';
  const offer = makeR4TaskSummary({ kind: 'FIELD' });
  const task = { ...offer, state: 'ACCEPTED', version: 'AAAAAAAAAAI=', actions: ['DOWNLOAD', 'WORK'] };
  const bundle = {
    task, round: 1, snapshotId: SNAPSHOT_1, timeAnchorId: ANCHOR_1, deviceId: DEVICE_ID,
    route: {}, policy: { revisionId: REV_V1 }, photoRules: {},
    defects: [], verificationTargets: [], approvedItems: [], fastTrackWindows: [],
    evidenceRefs: [{ fileId: REF_FILE_1 }],
  };
  const h = createCrewUiHarness(async config => {
    if (config.url === taskUrl) return measured('M02', () => ok(config, offer));
    if (config.url === taskUrl + '/bundle') return measured('M05', () => accepted
      ? ok(config, bundle, 200, '"AAAAAAAAAAI="')
      : ok(config, { task: offer, preparationToken: 'fixture', evidenceRefs: bundle.evidenceRefs }, 200, '"AAAAAAAAAAE="'));
    if (config.url === evidenceUrl) return measured('M06-metadata', () => ok(config, {
      contentUrl: '/api/v1' + contentUrl, mediaType: 'image/jpeg', checksumSha256: hash, expiresAt: '2099-01-01T00:00:00Z',
    }));
    if (config.url === contentUrl) return measured('M06-content', () => {
      if (networkDown) throw Error('Network Error');
      const response = ok(config, accepted ? raw.buffer : ciphertext.buffer);
      return accepted ? response : { ...response, headers: { 'X-Crew-Receipt': 'fixture-receipt' } };
    });
    if (config.url === taskUrl + '/accept') return measured('M03', () => {
      const persisted = JSON.parse(db.prepare("SELECT payload FROM local_draft WHERE kind = 'crew-r4-accept'").get().payload);
      assert.equal(persisted.dispatchStarted, true);
      assert.equal(persisted.request.preparedFiles[0].sha256, crypto.createHash('sha256').update(ciphertext).digest('hex'));
      accepted = true;
      return ok(config, { ...task, activationKey: activationKey.toString('base64') }, 200, '"AAAAAAAAAAI="');
    });
    throw Error('Unexpected HTTP operation');
  }, CREW_A, {
    expoCryptoMock: {
      CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
      digest: (_algorithm, bytes) => measured(bytes.length === raw.length ? 'plain-sha' : 'cipher-sha',
        () => Uint8Array.from(crypto.createHash('sha256').update(bytes).digest()).buffer),
      AESEncryptionKey: { import: async value => Buffer.from(value, 'base64') },
      AESSealedData: { fromParts: (iv, sealed, tagLength) => {
        assert.deepEqual(Buffer.from(iv), nonce);
        assert.equal(tagLength, 16);
        assert.equal(sealed.length, encrypted.length + tagLength);
        return { iv, sealed, tagLength };
      } },
      aesDecryptAsync: ({ iv, sealed, tagLength }, key) => measured('decrypt', () => {
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
        decipher.setAuthTag(sealed.slice(-tagLength));
        return Buffer.concat([decipher.update(sealed.slice(0, -tagLength)), decipher.final()]);
      }),
    },
  });
  const flow = h.loadTs('src/hooks/useCrewR4TaskFlow.ts');
  const { downloadCrewR4EvidenceContent } = h.loadTs('src/api/crewTaskR4Api.ts');
  const { decryptCrewR4PreparedEvidence } = h.loadTs('src/api/crewTaskR4BundleStore.ts');
  await assert.rejects(decryptCrewR4PreparedEvidence(ciphertext.slice(0, 28), activationKey.toString('base64')),
    /crew_r4_preparation_file_invalid/);
  const identity = h.loadTs('src/offline/upload-queue.ts').currentQueueIdentity();
  const command = await flow.acceptAndReconcileCrewTaskR4({
    projectId: PROJECT_ID, taskId: TASK_ID, assignmentId: ASSIGN_A, identity, port, isOnline: true,
    resolveDevice: async () => ({ deviceId: DEVICE_ID, registrationId: 'fixture-device' }),
    openFiles: async () => ({
      write: (_id, bytes) => measured('prepared-disk-write', async () => {
        await new Promise(resolve => setImmediate(resolve));
        preparedCiphertext = bytes;
      }),
      read: () => measured('prepared-disk-read', () => preparedCiphertext),
    }),
  });
  assert.equal(typeof command.readPreparedEvidence, 'function');
  const progress = [];
  const prepare = (readPreparedEvidence = command.readPreparedEvidence) => flow.prepareCrewTaskBundleOfflineR4({
    port, projectId: PROJECT_ID, taskId: TASK_ID, assignmentId: ASSIGN_A, deviceId: DEVICE_ID,
    accountScope: 'http://mock.local/api/v1|' + CREW_A + '|REPAIR_CREW',
    downloadBytes: downloadCrewR4EvidenceContent, readPreparedEvidence,
    writeLocalFile: (_id, bytes) => measured('reference-write', () => {
      plaintextOnDisk = Uint8Array.from(bytes);
      return 'fixture-photo';
    }),
    verifyFile: (_uri, expected) => measured('reference-disk-read+sha',
      () => !!plaintextOnDisk && crypto.createHash('sha256').update(plaintextOnDisk).digest('hex') === expected),
    onProgress: (done, total) => {
      if (done === 1) assert.ok(db.prepare("SELECT id FROM local_draft WHERE kind = 'crew_r4_evidence'").get());
      progress.push([done, total]);
    },
  });
  phase = 'accepted-cold';
  assert.equal((await prepare()).offlineReady, true);
  assert.deepEqual(progress.splice(0), [[0, 1], [1, 1]]);
  phase = 'accepted-warm';
  assert.equal((await prepare()).offlineReady, true);
  assert.deepEqual(progress.splice(0), [[1, 1]]);
  plaintextOnDisk = undefined;
  preparedCiphertext = ciphertext.slice();
  preparedCiphertext[preparedCiphertext.length - 1] ^= 1;
  networkDown = true;
  phase = 'network-loss';
  assert.equal((await prepare()).offlineReady, false);
  assert.deepEqual(progress.splice(0), [[0, 1]]);
  networkDown = false;
  phase = 'retry-content';
  assert.equal((await prepare()).offlineReady, true);
  assert.deepEqual(progress, [[0, 1], [1, 1]]);
  const count = (stage, step) => stats.get(stage + '/' + step)?.count ?? 0;
  if (process.env.ROADGUARD_FIELD_TIMING === '1') {
    t.diagnostic(JSON.stringify(Object.fromEntries([...stats].map(([key, { count, ms }]) => [key, { count, ms: +ms.toFixed(3) }]))));
  }
  assert.equal(count('before-M03', 'cipher-sha'), 2);
  for (const step of ['M02', 'M05', 'M06-metadata', 'M06-content', 'M03', 'prepared-disk-write', 'prepared-disk-read']) {
    assert.equal(count('before-M03', step), 1, step);
  }
  assert.equal(count('accepted-cold', 'M05'), 1);
  assert.equal(count('accepted-cold', 'M06-metadata'), 1);
  assert.equal(count('accepted-cold', 'M06-content'), 0);
  assert.equal(count('accepted-cold', 'decrypt'), 1);
  assert.equal(count('accepted-cold', 'plain-sha'), 1);
  assert.equal(count('accepted-cold', 'reference-disk-read+sha'), 2);
  assert.equal(count('accepted-warm', 'M06-metadata'), 0);
  assert.equal(count('accepted-warm', 'reference-disk-read+sha'), 2);
  assert.equal(count('network-loss', 'M06-content'), 1);
  assert.equal(count('retry-content', 'M06-content'), 1);
  assert.equal(count('retry-content', 'plain-sha'), 1);
  assert.equal(h.httpCalls.filter(({ method }) => method === 'POST').length, 1);
});

test('[FIELD manual] accepted task recovers from 1/3 without downloading verified photos or replaying M03', async (t) => {
  const { tmpDir, port, cleanup } = createTempSqlitePort('crew-r4-manual-');
  t.after(cleanup);
  const photo = new Uint8Array(4 * 1024 * 1024).fill(73);
  const corrupt = Uint8Array.from(photo);
  corrupt[0] ^= 1;
  const refIds = [REF_FILE_1, '70000000-0000-4000-8000-000000000092', '70000000-0000-4000-8000-000000000093'];
  const files = new Map();
  const digest = bytes => crypto.createHash('sha256').update(bytes).digest();
  const hash = digest(photo).toString('hex');
  const task = makeR4TaskSummary({ kind: 'FIELD', state: 'ACCEPTED', actions: ['DOWNLOAD', 'WORK'] });
  const bundle = { task, round: 1, snapshotId: SNAPSHOT_1, timeAnchorId: ANCHOR_1, deviceId: DEVICE_ID,
    route: { centerline: [], sections: [] }, policy: { revisionId: REV_V1 }, photoRules: {}, defects: [], verificationTargets: [],
    approvedItems: [], fastTrackWindows: [], evidenceRefs: refIds.map(fileId => ({ fileId })) };
  const taskUrl = `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}`;
  let heldContent;
  let failWrite = false;
  let metadataIds = [];
  let contentIds = [];
  let writeIds = [];
  let phase;
  const timings = {};
  const measure = async (step, work) => {
    if (!phase) return work();
    const entry = timings[phase][step] ??= { count: 0, ms: 0 };
    const start = performance.now();
    entry.count++;
    try { return await work(); } finally { entry.ms += performance.now() - start; }
  };
  const start = name => { phase = name; timings[name] = {}; return performance.now(); };
  const elapsed = (name, began) => { timings[phase][name] = { count: 1, ms: performance.now() - began }; };
  const countedPort = { ...port,
    getFirstAsync: (...args) => measure('sqlite-read', () => port.getFirstAsync(...args)),
    runAsync: (...args) => measure('sqlite-write', () => port.runAsync(...args)),
  };
  const h = createCrewUiHarness(async config => {
    assert.equal(config.method, 'get');
    if (config.url === taskUrl) return ok(config, { ...task, defects: [] });
    if (config.url === taskUrl + '/bundle') return measure('M05', () => ok(config, bundle));
    for (const id of refIds) {
      const evidenceUrl = taskUrl + '/evidence/' + id;
      const contentUrl = evidenceUrl + '/content?proof=fixture';
      if (config.url === evidenceUrl) return measure('M06-metadata', () => {
        metadataIds.push(id);
        return ok(config, { contentUrl: '/api/v1' + contentUrl, mediaType: 'image/jpeg',
          checksumSha256: hash, expiresAt: '2099-01-01T00:00:00Z' });
      });
      if (config.url === contentUrl) return measure('M06-content', async () => {
        contentIds.push(id);
        if (heldContent) await heldContent;
        if (phase === 'cold' && id === refIds[2]) throw Error('Network Error');
        return ok(config, phase === 'cold' && id === refIds[1] ? corrupt.buffer : photo.buffer);
      });
    }
    assert.fail('Unexpected FIELD request');
  }, CREW_A, {
    sqlitePort: countedPort,
    expoFsMock: {
      Paths: { document: tmpDir },
      Directory: class {
        constructor(...segments) { this.uri = path.join(...segments); }
        get exists() { return fs.existsSync(this.uri); }
        create() { fs.mkdirSync(this.uri, { recursive: true }); }
      },
      File: class {
        constructor(parent, name) { this.uri = name ? path.join(parent.uri, name) : parent; }
        get exists() { return fs.existsSync(this.uri); }
        async bytes() { return measure('disk-read', () => fs.readFileSync(this.uri)); }
        async write(bytes) {
          const id = path.basename(this.uri, '.jpg');
          writeIds.push(id);
          if (phase !== 'cold') await new Promise(resolve => setImmediate(resolve));
          if (failWrite) throw Error('Native write failed');
          const began = performance.now();
          fs.writeFileSync(this.uri, bytes);
          files.set(id, this.uri);
          const entry = timings[phase]['disk-write'] ??= { count: 0, ms: 0 };
          entry.count++;
          entry.ms += performance.now() - began;
        }
      },
    },
    expoCryptoMock: { CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
      digest: (_algo, bytes) => measure(bytes.length === photo.length ? 'photo-sha' : 'scope-sha',
        () => Uint8Array.from(digest(bytes)).buffer),
    },
  });
  const device = { id: DEVICE_ID, deviceId: DEVICE_ID };
  h.loadTs('src/hooks/useCrewR4TaskFlow.ts', {
    '../api/crewOfflineDevice': { inspectOfflineDevice: async () => ({ deviceId: DEVICE_ID, capability: {} }),
      saveCrewR4BundleSource: async () => {},
    },
    '../api/crewOfflineWorkflow': { requireOfflineNativeAcceptance: async () => {}, validateDevice: () => {},
      readOfflineResource: async () => device,
    },
    '../api/crewOfflineJournal': { openOfflineJournal: async identity => ({ list: async () => [
      { identity, projectId: PROJECT_ID, proof: { kind: 'enrollment' }, phase: 'RECONCILED', receipt: device },
    ] }) },
  });
  const { useCrewR4TaskFlow } = h.loadTs('src/hooks/useCrewR4TaskFlow.ts');
  const { downloadCrewR4EvidenceContent } = h.loadTs('src/api/crewTaskR4Api.ts');
  const panel = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  let flow;
  h.renderComponent(() => {
    flow = useCrewR4TaskFlow(PROJECT_ID, TASK_ID);
    return panel.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, flowOverride: flow, presentation: 'sheet' });
  });
  await h.flush(8);
  const press = () => {
    const button = h.collectNodes().find(node => node.type === 'Button' && node.props.title === 'Chuẩn bị ngoại tuyến');
    assert.ok(button && !button.props.disabled);
    button.props.onPress();
  };
  let releaseContent;
  heldContent = new Promise(resolve => { releaseContent = resolve; });
  let began = start('cold');
  press();
  await h.flush(8);
  assert.match(h.allText(), /Đang tải 0\/3 ảnh đối chiếu/);
  elapsed('press-to-visible-progress', began);
  assert.equal(flow.bundleRecord?.offlineReady ?? false, false);
  releaseContent();
  await h.flush(16);
  assert.equal(flow.bundleRecord?.offlineReady, false);
  assert.match(h.allText(), /Đã lưu 1\/3 ảnh đối chiếu/);
  assert.match(h.allText(), /1 tệp chưa tải được, 1 tệp sai mã kiểm tra/);
  assert.deepEqual(metadataIds, refIds);
  assert.deepEqual(contentIds, refIds);
  assert.deepEqual(writeIds, refIds.slice(0, 1));
  elapsed('press-to-incomplete', began);

  metadataIds = [];
  contentIds = [];
  writeIds = [];
  began = start('retry');
  press();
  await h.flush(16);
  elapsed('press-to-ready', began);
  assert.deepEqual(metadataIds, refIds.slice(1));
  assert.deepEqual(contentIds, refIds.slice(1));
  assert.deepEqual(writeIds, refIds.slice(1));
  assert.equal(flow.bundleRecord?.offlineReady, true);

  began = start('warm');
  // Once ready the panel offers work. Invoke the same hook action to measure preparation with a warm disk cache.
  await flow.downloadBundle({ downloadBytes: downloadCrewR4EvidenceContent });
  await h.flush(8);
  assert.equal(flow.bundleRecord?.offlineReady, true);
  elapsed('action-to-ready', began);
  start('tamper-after-progress');
  await flow.downloadBundle({ downloadBytes: downloadCrewR4EvidenceContent, onProgress: (done, total) => {
    assert.equal(done, total);
    fs.writeFileSync(files.get(REF_FILE_1), corrupt);
  } });
  await h.flush(8);
  assert.equal(flow.bundleRecord?.offlineReady, false);
  failWrite = true;
  began = start('write-rejection');
  press();
  await h.flush(8);
  assert.equal(flow.bundleRecord?.offlineReady, false);
  assert.match(h.allText(), /Đã lưu 2\/3 ảnh đối chiếu/);
  assert.match(h.allText(), /1 tệp chưa ghi được trên thiết bị/);
  elapsed('press-to-incomplete', began);
  failWrite = false;
  began = start('retry-write');
  press();
  await h.flush(8);
  assert.equal(flow.bundleRecord?.offlineReady, true);
  elapsed('press-to-ready', began);
  if (process.env.ROADGUARD_FIELD_TIMING === '1') t.diagnostic(JSON.stringify(timings));
  const count = (name, step) => timings[name][step]?.count ?? 0;
  for (const name of Object.keys(timings)) assert.equal(count(name, 'M05'), 1, name);
  assert.equal(count('retry', 'M06-metadata'), 2);
  assert.equal(count('retry', 'M06-content'), 2);
  assert.equal(count('cold', 'disk-write'), 1);
  assert.equal(count('cold', 'disk-read'), 2);
  assert.equal(count('cold', 'photo-sha'), 4);
  assert.equal(count('warm', 'M06-metadata'), 0);
  assert.equal(count('warm', 'M06-content'), 0);
  assert.equal(count('warm', 'disk-read'), 6);
  assert.equal(count('warm', 'photo-sha'), 6);
  assert.equal(count('tamper-after-progress', 'M06-content'), 0);
  assert.equal(count('tamper-after-progress', 'disk-read'), 6);
  assert.equal(count('write-rejection', 'disk-write'), 0);
  assert.equal(count('retry', 'disk-write'), 2);
  assert.equal(count('retry', 'scope-sha'), 1);
  assert.equal(count('retry', 'disk-read'), 6);
  assert.equal(count('retry', 'photo-sha'), 8);
  assert.ok(h.httpCalls.every(call => call.method === 'GET'));
});

test('[MOCK][P0-01] finalizeCrewTaskR4 enforces SURVEY zeroFindings M09, NORMAL round 2 requiredResultIds-only M10 (no D1/D4), and 60m/120m GPS check', async () => {
  const h = createCrewUiHarness(async (config) => {
    if (config.method === 'post' && config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/complete`) {
      return ok(config, {
        taskId: TASK_ID, state: 'COMPLETED', version: 'AAAAAAAAAAM=', routeReleased: true,
        timing: { dueAt: '2026-12-18T00:00:00Z', finishedAt: '2026-12-15T10:00:00Z', receivedAt: '2026-12-15T10:01:00Z', workLate: false, syncLate: false, lateReason: null },
      }, 200, '"AAAAAAAAAAM="');
    }
    if (config.method === 'post' && config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/submit-normal`) {
      return ok(config, {
        taskId: TASK_ID, state: 'SUBMITTED', normalReviewReady: true,
        version: 'AAAAAAAAAAQ=', routeReleased: false,
        timing: { dueAt: '2026-12-18T00:00:00Z', finishedAt: '2026-12-19T10:00:00Z', receivedAt: '2026-12-19T10:05:00Z', workLate: true, syncLate: true, lateReason: 'Mưa lớn' },
      }, 200, '"AAAAAAAAAAQ="');
    }
    throw new Error(`Unexpected ${config.method} ${config.url}`);
  });

  const flowMod = h.loadTs('src/hooks/useCrewR4TaskFlow.ts');

  // 1. SURVEY 0 findings sends M09 with [] + zeroFindings=true
  const surveyDone = await flowMod.finalizeCrewTaskR4({
    kind: 'SURVEY',
    projectId: PROJECT_ID,
    taskId: TASK_ID,
    assignmentId: ASSIGN_A,
    etag: '"AAAAAAAAAAI="',
    finishedAt: '2026-12-15T10:00:00Z',
    zeroFindings: true,
  });
  assert.equal(surveyDone.data.state, 'COMPLETED');
  assert.deepEqual(h.httpCalls[0].body.resultIds, []);
  assert.equal(h.httpCalls[0].body.zeroFindings, true);

  // 2. NORMAL round 2 blocked when pendingDefectIds or pendingVerificationTargetIds non-empty
  const progressRound2Blocked = {
    taskId: TASK_ID, assignmentId: ASSIGN_A, round: 2,
    receivedIds: ['r-d1-inherited', 'r-d2-r2', 'r-d4-ft'],
    pendingDefectIds: [],
    pendingVerificationTargetIds: ['target-d3'],
    reworkDefectIds: ['d2'],
    requiredResultIds: ['r-d2-r2', 'r-d3-r2'],
    submitted: false, version: 'AAAAAAAAAAM=', nextRound: null, nextEndsAt: null,
    routeReleased: false, roundDueAt: '2026-12-18T00:00:00Z', batches: [], history: [], timing: null,
  };
  await assert.rejects(
    () => flowMod.finalizeCrewTaskR4({
      kind: 'NORMAL',
      projectId: PROJECT_ID,
      taskId: TASK_ID,
      assignmentId: ASSIGN_A,
      etag: '"AAAAAAAAAAM="',
      finishedAt: '2026-12-19T10:00:00Z',
      lateReason: 'Mưa lớn',
      progress: progressRound2Blocked,
    }),
    /package_incomplete/,
  );

  // 3. NORMAL round 2 ready -> submits ONLY requiredResultIds (D2, D3), late submission accepted, route stays locked
  const progressRound2Ready = { ...progressRound2Blocked, pendingVerificationTargetIds: [] };
  const normalSub = await flowMod.finalizeCrewTaskR4({
    kind: 'NORMAL',
    projectId: PROJECT_ID,
    taskId: TASK_ID,
    assignmentId: ASSIGN_A,
    etag: '"AAAAAAAAAAM="',
    finishedAt: '2026-12-19T10:00:00Z',
    lateReason: 'Mưa lớn',
    progress: progressRound2Ready,
  });
  assert.equal(normalSub.data.state, 'SUBMITTED');
  assert.equal(normalSub.data.routeReleased, false);
  assert.deepEqual(h.httpCalls[1].body.resultIds, ['r-d2-r2', 'r-d3-r2']);

  // 4. NORMAL after-repair GPS accuracy (0-60m) separate from distance (<=60m OK, >60-120m WARNING, >120m BLOCKED_OUTSIDE)
  const okGps = flowMod.evaluateNormalAfterPhotoGpsR4(12, 45);
  assert.equal(okGps.accuracyOk, true);
  assert.equal(okGps.distanceClass, 'OK');
  assert.equal(okGps.allowSubmit, true);

  const warnGps = flowMod.evaluateNormalAfterPhotoGpsR4(15, 85);
  assert.equal(warnGps.accuracyOk, true);
  assert.equal(warnGps.distanceClass, 'WARNING');
  assert.equal(warnGps.allowSubmit, true);

  const blockedOutside = flowMod.evaluateNormalAfterPhotoGpsR4(10, 125);
  assert.equal(blockedOutside.accuracyOk, true);
  assert.equal(blockedOutside.distanceClass, 'BLOCKED_OUTSIDE');
  assert.equal(blockedOutside.allowSubmit, false);
  assert.equal(blockedOutside.keepDraft, true);

  const badAccuracy = flowMod.evaluateNormalAfterPhotoGpsR4(60.1, 10);
  assert.equal(badAccuracy.accuracyOk, false);
  assert.equal(badAccuracy.allowSubmit, false);
  assert.equal(badAccuracy.keepDraft, true);
});

// ---------------------------------------------------------------------------
// 5. Preview 390px UI Alignment: Zero technical leakage + exact single CTA per state
//    Matches RoadGuard-Crew-Preview-390.html lines 2550–2577, 2913–2937
// ---------------------------------------------------------------------------

test('[MOCK][UI-PREVIEW] CrewR4TaskWorkflowPanel hides all technical IDs/API codes and renders exact Vietnamese CTA per state', () => {
  const h = createCrewUiHarness(async () => {
    throw new Error('no network');
  });
  const panelMod = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  let submittedPhotoReads = 0;

  const makeFlow = (detail, bundleRecord = null, progress = null) => ({
    detail: { ...makeR4TaskSummary(), defects: [], ...detail },
    etag: '"AAAAAAAAAAE="',
    bundleRecord,
    missingFileIds: bundleRecord && !bundleRecord.offlineReady ? [REF_FILE_1] : [],
    progress,
    loading: false,
    busy: false,
    error: null,
    notice: null,
    refresh: async () => {},
    accept: async () => {},
    decline: async () => {},
    downloadBundle: async () => {},
    loadProgress: async () => {},
    finishWork: async () => {},
    readSubmittedPhotos: async () => { submittedPhotoReads++; return []; },
    readSubmittedPhotoPreview: async () => assert.fail('The list is empty'),
  });

  const makeReadyBundle = (kind) => ({
    assignmentId: ASSIGN_A,
    offlineReady: true,
    readinessStatus: 'OFFLINE_READY',
    bundle: {
      task: makeR4TaskSummary({ kind, state: 'ACCEPTED' }),
      route: { routeId: ROUTE_ID, geometryVersion: 'v1', centerline: [], sections: [{ sectionId: 's1', fromM: 0, toM: 500, widthM: 5 }] },
      policy: { revisionId: REV_V1, revisionNo: 1, effectiveAt: '2026-12-12T23:45:00Z', rules: [], methods: [], validUntil: null },
      evidenceRefs: kind === 'SURVEY' ? [] : [{ fileId: REF_FILE_1, sourceId: 'src-1' }],
    },
  });

  const assertNoTechLeak = (label) => {
    const text = h.allText();
    const buttonTitles = h.collectNodes()
      .filter((n) => n.type === 'Button' && n.props?.title)
      .map((n) => String(n.props.title))
      .join(' ');
    const combined = `${text} ${buttonTitles}`;
    assert.doesNotMatch(combined, new RegExp(TASK_ID, 'i'), `${label}: raw taskId UUID leaked`);
    assert.doesNotMatch(combined, new RegExp(REV_V1, 'i'), `${label}: raw revisionId UUID leaked`);
    assert.doesNotMatch(combined, new RegExp(REF_FILE_1, 'i'), `${label}: raw fileId UUID leaked`);
    assert.doesNotMatch(combined, /\b(M0[1-9]|M10|M31|R4|B3\/B4|ETag|revisionId|taskId)\b/, `${label}: technical API code leaked`);
    return { text, buttonTitles };
  };

  // 1. OFFERED (Crew A: ACCEPT + DECLINE)
  h.renderComponent(() => panelMod.CrewR4TaskWorkflowPanel({
    projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet',
    flowOverride: makeFlow({ state: 'OFFERED', actions: ['ACCEPT', 'DECLINE'] }),
  }));
  let out = assertNoTechLeak('OFFERED-A');
  assert.match(out.buttonTitles, /Nhận nhiệm vụ/);
  assert.match(out.buttonTitles, /Từ chối/);

  // 2. OFFERED (Replacement Crew B: ACCEPT only, no Decline)
  h.renderComponent(() => panelMod.CrewR4TaskWorkflowPanel({
    projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet',
    flowOverride: makeFlow({ state: 'OFFERED', transferCount: 1, actions: ['ACCEPT'] }),
  }));
  out = assertNoTechLeak('OFFERED-B');
  assert.match(out.buttonTitles, /Nhận nhiệm vụ/);
  assert.doesNotMatch(out.buttonTitles, /Từ chối/);
  assert.match(out.text, /Phân công thay thế/);

  // 3. ACCEPTED without offline bundle -> Chuẩn bị ngoại tuyến
  h.renderComponent(() => panelMod.CrewR4TaskWorkflowPanel({
    projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet',
    flowOverride: makeFlow({ state: 'ACCEPTED', actions: ['DOWNLOAD', 'WORK'] }, { offlineReady: false, readinessStatus: 'INCOMPLETE', bundle: { route: { sections: [] }, evidenceRefs: [{ fileId: REF_FILE_1 }] } }),
  }));
  out = assertNoTechLeak('AWAITING-BUNDLE');
  assert.match(out.buttonTitles, /Chuẩn bị ngoại tuyến/);

  // 4. ACCEPTED + OFFLINE_READY for each kind (SURVEY, MEASURE, FIELD, NORMAL)
  const expectedByKind = [
    ['SURVEY', 'Mở chuyến khảo sát'],
    ['MEASURE', 'Đo tại hiện trường'],
    ['FIELD', 'Xác minh điểm'],
    ['NORMAL', 'Xem gói sửa chữa'],
  ];
  for (const [kind, expectedLabel] of expectedByKind) {
    const resolved = panelMod.resolveCrewR4PrimaryAction(
      { state: 'ACCEPTED', kind, actions: ['WORK'] },
      { offlineReady: true },
    );
    assert.equal(resolved.kind, 'work');
    assert.equal(resolved.label, expectedLabel);
    assert.equal(resolved.route, undefined, 'R4 work opens inline');

    h.renderComponent(() => panelMod.CrewR4TaskWorkflowPanel({
      projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet',
      flowOverride: makeFlow({ state: 'ACCEPTED', kind, actions: ['WORK'] }, makeReadyBundle(kind)),
    }));
    out = assertNoTechLeak(`READY-${kind}`);
    assert.match(out.buttonTitles, new RegExp(expectedLabel));
    assert.match(out.text, /Bản đồ/);
    assert.match(out.text, /Nhật ký/);
    if (kind === 'MEASURE' || kind === 'FIELD') {
      assert.match(out.text, /Ảnh đối chiếu/);
    }
  }

  for (const changed of [{ assignmentId: ASSIGN_B, crewId: CREW_B }, { crewId: CREW_B }, { version: 'AAAAAAAAAAI=' }]) {
    h.renderComponent(() => panelMod.CrewR4TaskWorkflowPanel({
      projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet',
      flowOverride: makeFlow({ state: 'ACCEPTED', kind: 'FIELD', actions: ['WORK'], ...changed }, makeReadyBundle('FIELD')),
    }));
    assert.doesNotMatch(assertNoTechLeak('STALE-REFERENCE').text, /Sẵn sàng/);
    assert.ok(!h.collectNodes().some(n => n.props?.accessibilityLabel === 'Xem ảnh đối chiếu của quản lý'));
  }

  const acceptedFlow = makeFlow({ state: 'ACCEPTED', kind: 'NORMAL', actions: ['WORK'] }, makeReadyBundle('NORMAL'));
  const renderAccepted = () => panelMod.CrewR4TaskWorkflowPanel({
    projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet', flowOverride: acceptedFlow,
  });
  h.renderComponent(renderAccepted);
  h.collectNodes().find(node => node.props.accessibilityLabel === 'Nhật ký').props.onPress();
  h.renderComponent(renderAccepted);
  out = assertNoTechLeak('ACCEPTED-TIMELINE');
  assert.match(out.text, /Nhật ký thực hiện/);
  assert.doesNotMatch(out.buttonTitles, /Xem ảnh hồ sơ trên máy/);
  assert.equal(submittedPhotoReads, 0);
  h.collectNodes().find(node => node.props.accessibilityLabel === 'Nhật ký').props.onPress();

  // 5. An accepted M10 is waiting for review. A local queued task still opens Sync.
  h.renderComponent(() => panelMod.CrewR4TaskWorkflowPanel({
    projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet',
    flowOverride: makeFlow({ state: 'SUBMITTED', actions: [] }, makeReadyBundle('NORMAL')),
  }));
  out = assertNoTechLeak('SUBMITTED');
  assert.match(out.buttonTitles, /Xem nhật ký|Đóng nhật ký/);
  assert.match(out.buttonTitles, /Xem ảnh hồ sơ trên máy/);
  assert.doesNotMatch(out.buttonTitles, /Xem hàng đợi|Nộp kết quả sửa chữa/);
  assert.ok(h.collectNodes().some(node => node.type === 'CrewTaskStatus' && node.props.label === 'Chờ duyệt kết quả'));
  assert.doesNotMatch(out.text, /Quá hạn/);

  const completed = makeFlow({ kind: 'FIELD', state: 'COMPLETED', actions: [], taskCode: '5SEV9',
    round: 1, verificationTargetCount: 1, assignedAt: '2026-12-18T10:51:00Z', endsAt: '2026-12-24T10:00:00Z' });
  const renderCompleted = () => panelMod.CrewR4TaskWorkflowPanel({
    projectId: PROJECT_ID, taskId: TASK_ID, flowOverride: completed,
  });
  h.renderComponent(renderCompleted);
  out = assertNoTechLeak('COMPLETED-FIELD');
  assert.match(out.text, /5SEV9.*Xác minh hiện trường.*Giao lúc.*17:51.*Hạn nộp.*17:00/);
  assert.doesNotMatch(out.text, /1 điểm xác minh|Ngoại tuyến|Quá hạn/);
  assert.ok(h.collectNodes().some(node => node.type === 'CrewTaskStatus' && node.props.label === 'Hoàn thành nhiệm vụ'));
  assert.match(out.buttonTitles, /Xem ảnh hồ sơ trên máy/);
  assert.doesNotMatch(out.buttonTitles, /Xác minh điểm|Gửi hồ sơ/);
  assert.doesNotMatch(out.text, /Nhật ký thực hiện/);
  const completedTimeline = h.collectNodes().find(node => node.type === 'Button' && node.props.title === 'Xem nhật ký');
  assert.equal(completedTimeline?.props.variant, 'secondary');
  completedTimeline.props.onPress();
  h.renderComponent(renderCompleted);
  assert.match(h.allText(), /Nhật ký thực hiện/);
  h.collectNodes().find(node => node.type === 'Button' && node.props.title === 'Đóng nhật ký').props.onPress();

  for (const [kind, label] of [['SURVEY', 'Khảo sát tuyến'], ['MEASURE', 'Đo kiểm hiện trường'], ['NORMAL', 'Sửa chữa theo kế hoạch']]) {
    h.renderComponent(() => panelMod.CrewR4TaskWorkflowPanel({
      projectId: PROJECT_ID, taskId: TASK_ID,
      flowOverride: makeFlow({ kind, state: 'COMPLETED', actions: [], round: kind === 'NORMAL' ? 2 : 1, defectCount: 3 }),
    }));
    out = assertNoTechLeak(`COMPLETED-${kind}`);
    assert.ok(out.text.includes(label));
    assert.match(out.buttonTitles, /Xem nhật ký.*Xem ảnh hồ sơ trên máy/);
    if (kind === 'NORMAL') assert.match(out.text, /Vòng 2 · 3 lỗi/);
    else assert.doesNotMatch(out.text, /Vòng 1 · 3 lỗi/);
  }

  h.renderComponent(() => panelMod.CrewR4TaskWorkflowPanel({
    projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet',
    flowOverride: makeFlow({ state: 'QUEUED', kind: 'NORMAL', actions: [] }, makeReadyBundle('NORMAL')),
  }));
  out = assertNoTechLeak('QUEUED');
  assert.match(out.buttonTitles, /Xem hàng đợi/);
  const queueBtn = h.collectNodes().find((n) => n.type === 'Button' && n.props?.title === 'Xem hàng đợi');
  assert.ok(queueBtn);
  queueBtn.props.onPress();
  assert.equal(h.navPushes[h.navPushes.length - 1], '/(crew)/sync');
});

// ---------------------------------------------------------------------------
// 6. P0.1 RED/GREEN: Crew accept uses real registered deviceId (distinct from registrationId),
//    NEVER generates random UUID on mount, blocks offline without queueing,
//    blocks revoked device with guidance, isolates accounts, reconciles M02 on lost response
// ---------------------------------------------------------------------------

test('[MOCK][P0.1] Crew accept resolves real registered deviceId (never random UUID), handles reopen, account switch, revoked device, offline, and lost response', async () => {
  const REG_ID_A = '70000000-0000-4000-8000-000000000801';
  const DEV_ID_A = '70000000-0000-4000-8000-000000000802';
  const REG_ID_B = '70000000-0000-4000-8000-000000000803';
  const DEV_ID_B = '70000000-0000-4000-8000-000000000804';

  // Source invariant: CrewR4TaskWorkflowPanel must NEVER generate a random deviceId or hardcode isOnline=true
  const panelSource = fs.readFileSync(
    path.join(__dirname, '..', 'src/components/crew/CrewR4TaskWorkflowPanel.tsx'),
    'utf8',
  );
  assert.doesNotMatch(panelSource, /useState\(\(\)\s*=>\s*uuidv4\(\)\)/, 'Panel must not create random UUID deviceId');
  assert.doesNotMatch(panelSource, /flow\.accept\([^)]*,\s*true\)/, 'Panel must not hardcode isOnline=true');

  // Helper to build a fake device resolver + journal state per account
  function makeDeviceMocks(config) {
    const { actorId, deviceId, registrationId, revoked = false, nativeBlocked = false } = config;
    const identity = {
      actor: actorId,
      role: 'REPAIR_CREW',
      environment: 'http://mock.local/api/v1',
      scope: JSON.stringify([actorId, 'sid-1']),
      partition: `part-${actorId}`,
    };
    const rows = [];
    const journal = {
      list: async () => [...rows],
      prepare: async (rec) => {
        const stored = { ...rec, phase: 'PREPARED', receipt: null };
        rows.push(stored);
        return stored;
      },
      transition: async (rec, phase, receipt) => {
        const idx = rows.findIndex((r) => r.id === rec.id);
        const updated = { ...rec, phase, receipt: receipt ?? rec.receipt };
        if (idx >= 0) rows[idx] = updated;
        return updated;
      },
    };
    return {
      identity,
      rows,
      extraMocks: {
        '../offline/upload-queue': {
          currentQueueIdentity: () => identity,
          sameQueueIdentity: (a, b = identity) => a?.actor === b?.actor && a?.scope === b?.scope,
        },
        '../api/crewOfflineJournal': {
          openOfflineJournal: async () => journal,
          sameOfflinePartition: (a, b) => a?.partition === b?.partition,
        },
        '../api/crewOfflineDevice': {
          inspectOfflineDevice: async () => ({
            deviceId: nativeBlocked ? null : deviceId,
            capability: { available: !nativeBlocked, keysetStatus: nativeBlocked ? 'MISSING' : 'READY' },
          }),
          prepareCrewR4DeviceEnrollment: async (id, projId) => {
            if (nativeBlocked) throw new Error('BLOCKED_NATIVE');
            return journal.prepare({
              id: `enroll-${id.actor}`,
              identity: id,
              projectId: projId,
              path: `/projects/${projId}/offline/devices`,
              key: `key-${id.actor}`,
              body: JSON.stringify({ deviceId, signingPublicKey: 'pk-s', encryptionPublicKey: 'pk-e' }),
              proof: { kind: 'enrollment', r4: true },
            });
          },
          reconcileDeviceIntent: async (rec) => {
            const receipt = rec.receipt;
            if (revoked || receipt.revokedAt !== null) throw new Error('offline_device_invalid_or_revoked');
            return journal.transition(rec, 'RECONCILED', receipt);
          },
          recoverInterruptedDeviceIntent: async (rec) => {
            if (revoked) throw new Error('offline_device_invalid_or_revoked');
            return journal.transition(rec, 'RECONCILED', {
              id: registrationId,
              projectId: PROJECT_ID,
              actorId,
              deviceId,
              role: 'RepairCrew',
              signingPublicKey: 'pk-s',
              encryptionPublicKey: 'pk-e',
              revokedAt: null,
            });
          },
        },
        '../api/crewOfflineWorkflow': {
          dispatchOfflineIntent: async (rec) => {
            const receipt = {
              id: registrationId,
              projectId: rec.projectId,
              actorId,
              deviceId,
              role: 'RepairCrew',
              signingPublicKey: 'pk-s',
              encryptionPublicKey: 'pk-e',
              revokedAt: revoked ? '2026-12-14T00:00:00Z' : null,
            };
            return journal.transition(rec, 'RECEIVED', receipt);
          },
          readOfflineResource: async (_id, projId, _kind, regId) => ({
            id: regId,
            projectId: projId,
            actorId,
            deviceId,
            role: 'RepairCrew',
            signingPublicKey: 'pk-s',
            encryptionPublicKey: 'pk-e',
            revokedAt: revoked ? '2026-12-14T00:00:00Z' : null,
          }),
          validateDevice: (dev, id, regId, devId) => {
            if (!dev || dev.id !== regId || dev.actorId !== id.actor || dev.revokedAt !== null || (devId && dev.deviceId !== devId)) {
              throw new Error('offline_device_invalid_or_revoked');
            }
          },
          requireOfflineNativeAcceptance: async () => {
            if (nativeBlocked) throw new Error('BLOCKED_NATIVE');
          },
        },
      },
    };
  }

  // Case A: First open enrolls device -> M03 receives real deviceId (NOT registrationId, NOT random UUID)
  // Re-opening screen reuses the exact same deviceId
  let onlineFlag = true;
  let acceptAttempts = 0;
  let lostResponseMode = false;
  const hA = createCrewUiHarness(
    async (config) => {
      if (config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}` && config.method === 'get') {
        const state = acceptAttempts > 0 ? 'ACCEPTED' : 'OFFERED';
        return ok(config, { ...makeR4TaskSummary({ state }), defects: [] }, 200, '"AAAAAAAAAAE="');
      }
      if (config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/bundle`) {
        assert.equal(config.params.deviceId, DEV_ID_A);
        return ok(config, { task: makeR4TaskSummary(), preparationToken: 'server-empty-manifest-fixture', evidenceRefs: [] });
      }
      if (config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/accept`) {
        acceptAttempts += 1;
        if (lostResponseMode) throw new Error('Network Error');
        return ok(config, makeR4TaskSummary({ state: 'ACCEPTED', version: 'AAAAAAAAAAI=' }), 200, '"AAAAAAAAAAI="');
      }
      throw new Error(`Unexpected ${config.method} ${config.url}`);
    },
    CREW_A,
    { globals: { navigator: { get onLine() { return onlineFlag; } } } },
  );
  const mocksA = makeDeviceMocks({ actorId: CREW_A, deviceId: DEV_ID_A, registrationId: REG_ID_A });
  const flowA = hA.loadTs('src/hooks/useCrewR4TaskFlow.ts', mocksA.extraMocks);

  assert.equal(typeof flowA.resolveRegisteredCrewR4Device, 'function', 'resolveRegisteredCrewR4Device must be exported');
  await assert.rejects(
    () => flowA.resolveRegisteredCrewR4Device(PROJECT_ID, { expectedRegistrationId: REG_ID_A }),
    /offline_registration_reconciliation_required/,
  );
  const dev1 = await flowA.resolveRegisteredCrewR4Device(PROJECT_ID);
  assert.equal(dev1.deviceId, DEV_ID_A);
  assert.equal(dev1.registrationId, REG_ID_A);
  assert.notEqual(dev1.deviceId, dev1.registrationId, 'deviceId must be distinct from registrationId');

  // Reopen: resolves exact same deviceId
  await assert.rejects(
    () => flowA.resolveRegisteredCrewR4Device(PROJECT_ID, { expectedRegistrationId: REG_ID_B }),
    /offline_registration_reconciliation_required/,
  );
  const dev2 = await flowA.resolveRegisteredCrewR4Device(PROJECT_ID, { expectedRegistrationId: REG_ID_A });
  assert.equal(dev2.deviceId, DEV_ID_A);
  assert.equal(dev2.registrationId, REG_ID_A);

  // Case B: Offline before clicking -> fails closed with zero M03 POST
  onlineFlag = false;
  await assert.rejects(
    () => flowA.resolveRegisteredCrewR4Device(PROJECT_ID, { isOnline: false }),
    /crew_r4_accept_online_only/,
  );
  onlineFlag = true;

  // Case C: Lost response after BE accepts -> reconciles via M02, NEVER sends a second M03 POST
  lostResponseMode = true;
  const acceptanceDb = new DatabaseSync(':memory:');
  acceptanceDb.exec('CREATE TABLE local_draft (id TEXT PRIMARY KEY, kind TEXT, payload TEXT, created_at TEXT, updated_at TEXT)');
  const acceptancePort = {
    getFirstAsync: async (sql, ...args) => acceptanceDb.prepare(sql).get(...args),
    runAsync: async (sql, ...args) => acceptanceDb.prepare(sql).run(...args),
  };
  const reconciled = await flowA.acceptAndReconcileCrewTaskR4({
    projectId: PROJECT_ID,
    taskId: TASK_ID,
    assignmentId: ASSIGN_A,
    identity: hA.loadTs('src/offline/upload-queue.ts').currentQueueIdentity(),
    resolveDevice: async () => dev1,
    port: acceptancePort,
    openFiles: async () => ({ write: () => assert.fail('Empty manifest must not write files'),
      read: () => assert.fail('Empty manifest must not read files') }),
    isOnline: true,
  }).finally(() => acceptanceDb.close());
  assert.equal(reconciled.reconciledFromM02, true);
  assert.equal(reconciled.task.state, 'ACCEPTED');
  const acceptPosts = hA.httpCalls.filter((c) => c.url.endsWith('/accept'));
  assert.equal(acceptPosts.length, 1, 'Must NOT send a second M03 POST after lost response');
  assert.equal(acceptPosts[0].body.deviceId, DEV_ID_A, 'M03 payload must use registered deviceId');
  assert.deepEqual(acceptPosts[0].body.preparedFiles, []);

  // Case D: Account switch (Crew B) -> gets Crew B deviceId, completely isolated from Crew A
  const hB = createCrewUiHarness(async () => { throw new Error('unused'); }, CREW_B);
  const mocksB = makeDeviceMocks({ actorId: CREW_B, deviceId: DEV_ID_B, registrationId: REG_ID_B });
  const flowB = hB.loadTs('src/hooks/useCrewR4TaskFlow.ts', mocksB.extraMocks);
  const devB = await flowB.resolveRegisteredCrewR4Device(PROJECT_ID);
  assert.equal(devB.deviceId, DEV_ID_B);
  assert.notEqual(devB.deviceId, DEV_ID_A);

  // Case E: Revoked device -> fails closed BEFORE M03, gives Vietnamese guidance
  const hRev = createCrewUiHarness(async () => { throw new Error('M03 must not be called'); }, CREW_A);
  const mocksRev = makeDeviceMocks({ actorId: CREW_A, deviceId: DEV_ID_A, registrationId: REG_ID_A, revoked: true });
  const flowRev = hRev.loadTs('src/hooks/useCrewR4TaskFlow.ts', mocksRev.extraMocks);
  await assert.rejects(
    () => flowRev.resolveRegisteredCrewR4Device(PROJECT_ID),
    /offline_device_invalid_or_revoked/,
  );
  assert.equal(hRev.httpCalls.length, 0, 'Revoked device must block M03 before HTTP POST');
  const apiMod = hRev.loadTs('src/api/crewTaskR4Api.ts');
  const classifiedRev = apiMod.classifyCrewR4Error(new Error('offline_device_invalid_or_revoked'));
  assert.match(classifiedRev.message, /thu hồi|đăng ký thiết bị/i);
});

// ---------------------------------------------------------------------------
// 7. P0.2 RED/GREEN: Default SHA-256 (abc -> ba7816bf...) + default SDK 58/Node writer
//    + cold-start offline restores BOTH bundle AND detail (intact, missing, same-size tamper, round 2)
// ---------------------------------------------------------------------------

test('[MOCK][P0.2] Crew bundle download uses default sha256BytesStrict & createDefaultCrewR4LocalFileWriter; cold-start offline restores both bundle and detail', async () => {
  const panelSource = fs.readFileSync(
    path.join(__dirname, '..', 'src/components/crew/CrewR4TaskWorkflowPanel.tsx'),
    'utf8',
  );
  assert.doesNotMatch(panelSource, /digestStringAsync/, 'Panel must not hash hex strings with Crypto.digestStringAsync');
  assert.doesNotMatch(panelSource, /makeDirectoryAsync|writeAsStringAsync/, 'Panel must not call legacy throwing expo-file-system root functions');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crew-r4-p02-'));
  const dbPath = path.join(tmpDir, 'r4.sqlite');
  const db = new DatabaseSync(dbPath);
  db.exec(`CREATE TABLE IF NOT EXISTS local_draft (id TEXT PRIMARY KEY, kind TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
  const port = {
    execAsync: async (sql) => { db.exec(sql); },
    runAsync: async (sql, ...params) => db.prepare(sql).run(...params),
    getFirstAsync: async (sql, ...params) => db.prepare(sql).get(...params) ?? null,
    getAllAsync: async (sql, ...params) => db.prepare(sql).all(...params),
  };

  try {
    const imgBytes = Buffer.from('abc');
    const expectedAbcSha = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
    assert.equal(crypto.createHash('sha256').update(imgBytes).digest('hex'), expectedAbcSha);

    let offline = false;
    let currentRound = 1;
    let currentVersion = 'AAAAAAAAAAI=';

    const makeBundle = (round, version) => ({
      task: makeR4TaskSummary({ kind: 'MEASURE', state: 'ACCEPTED', version, actions: ['WORK', 'DOWNLOAD'] }),
      route: { routeId: ROUTE_ID, geometryVersion: 'v1', centerline: [[106.6, 10.7]], sections: [{ sectionId: 's1', fromM: 0, toM: 500, widthM: 5 }] },
      policy: { revisionId: REV_V1, revisionNo: 1, effectiveAt: '2026-12-12T23:45:00Z', rules: [], methods: [], validUntil: null },
      defects: [{ defectId: '70000000-0000-4000-8000-000000000055', code: 'POTHOLE', point: { latitude: 10.7, longitude: 106.6, accuracyMeters: 5 }, photoFileIds: [REF_FILE_1] }],
      verificationTargets: [],
      approvedItems: [],
      photoRules: { observationMin: 3, measurementMin: 3, repairBeforeMin: 3, repairAfterMin: 3, sameVisitBeforeReuse: true, allowPostSealAdditions: false },
      fastTrackWindows: [{ sectionId: 's1', startBefore: '2026-12-20T00:00:00Z' }],
      evidenceRefs: [{ fileId: REF_FILE_1, sourceId: 'src-1' }],
      round,
      roundDueAt: '2026-12-18T00:00:00Z',
      normalContinuation: false,
      snapshotId: SNAPSHOT_1,
      timeAnchorId: ANCHOR_1,
      deviceId: DEVICE_ID,
      serverTime: '2026-12-14T00:00:00Z',
    });

    const adapter = async (config) => {
      if (offline) throw new Error('Network Error');
      if (config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}`) {
        return ok(config, { ...makeR4TaskSummary({ kind: 'MEASURE', state: 'ACCEPTED', version: currentVersion }), defects: [] }, 200, `"${currentVersion}"`);
      }
      if (config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/bundle`) {
        return ok(config, makeBundle(currentRound, currentVersion), 200, `"${currentVersion}"`);
      }
      if (config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/evidence/${REF_FILE_1}`) {
        return ok(config, { contentUrl: 'http://storage.local/ref1.jpg', expiresAt: '2026-12-15T00:00:00Z', mediaType: 'image/jpeg', checksumSha256: expectedAbcSha });
      }
      throw new Error(`Unexpected ${config.url}`);
    };

    const h1 = createCrewUiHarness(adapter, CREW_A, {
      sqlitePort: port,
      documentPath: tmpDir,
      globals: {
        fetch: async () => ({ ok: true, status: 200, arrayBuffer: async () => imgBytes.buffer.slice(imgBytes.byteOffset, imgBytes.byteOffset + imgBytes.byteLength) }),
      },
    });
    const storeMod = h1.loadTs('src/api/crewTaskR4BundleStore.ts');
    assert.equal(await storeMod.sha256BytesStrict(new Uint8Array(imgBytes)), expectedAbcSha);

    const flowMod = h1.loadTs('src/hooks/useCrewR4TaskFlow.ts');
    const scope = storeMod.buildCrewR4AccountScope({ environment: 'http://mock.local/api/v1', actorId: CREW_A, role: 'REPAIR_CREW' });

    // Download via default sha256BytesStrict + default createDefaultCrewR4LocalFileWriter (NO custom hash/writer mock!)
    const prep = await flowMod.prepareCrewTaskBundleOfflineR4({
      port,
      accountScope: scope,
      projectId: PROJECT_ID,
      taskId: TASK_ID,
      assignmentId: ASSIGN_A,
      downloadBytes: async () => new Uint8Array(imgBytes),
    });
    assert.equal(prep.offlineReady, true);
    const localPath = prep.record.verifiedEvidence[REF_FILE_1].localPath;
    assert.ok(fs.existsSync(localPath), 'Default writer must write real file to disk');

    // Cold-start offline with intact file -> restores BOTH bundleRecord AND detail!
    offline = true;
    const hCold = createCrewUiHarness(adapter, CREW_A, { sqlitePort: port, documentPath: tmpDir });
    const panelMod = hCold.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
    hCold.renderComponent(() => panelMod.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet' }));
    await hCold.flush(6);
    const intactText = hCold.allText();
    const intactBtns = hCold.collectNodes().filter((n) => n.type === 'Button').map((n) => n.props.title).join(' ');
    assert.match(intactText, /Sẵn sàng/, 'Cold-start offline with intact file must restore detail & show Sẵn sàng');
    assert.match(intactBtns, /Đo tại hiện trường/, 'Cold-start offline must restore valid work action');

    // Cold-start offline with SAME-SIZE TAMPERED file ("abd" vs "abc") -> INCOMPLETE, detail still restored, local drafts preserved
    fs.writeFileSync(localPath, Buffer.from('abd'));
    const hTamper = createCrewUiHarness(adapter, CREW_A, { sqlitePort: port, documentPath: tmpDir });
    const panelTamper = hTamper.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
    hTamper.renderComponent(() => panelTamper.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet' }));
    await hTamper.flush(6);
    const tamperText = hTamper.allText();
    const tamperBtns = hTamper.collectNodes().filter((n) => n.type === 'Button').map((n) => n.props.title).join(' ');
    assert.match(tamperText, /Chưa tải đủ|tệp/i, 'Tampered same-size file must fail closed to INCOMPLETE');
    assert.match(tamperBtns, /Chuẩn bị ngoại tuyến/, 'Tampered file must prompt re-download');
    assert.match(tamperText, /giữ nguyên/i, 'Must reassure Crew that captured local data is preserved');

    // Cold-start offline with MISSING file -> INCOMPLETE
    fs.unlinkSync(localPath);
    const offlineMissing = await flowMod.readCrewTaskOfflineStateR4(port, scope, PROJECT_ID, TASK_ID);
    assert.equal(offlineMissing.offlineReady, false);
    assert.deepEqual([...offlineMissing.missingFileIds], [REF_FILE_1]);

    // Round transition (round 1 -> round 2) online re-downloads into round-2 partitioned cache
    offline = false;
    currentRound = 2;
    currentVersion = 'AAAAAAAAAAM=';
    const prepR2 = await flowMod.prepareCrewTaskBundleOfflineR4({
      port,
      accountScope: scope,
      projectId: PROJECT_ID,
      taskId: TASK_ID,
      assignmentId: ASSIGN_A,
      downloadBytes: async () => new Uint8Array(imgBytes),
    });
    assert.equal(prepR2.offlineReady, true);
    assert.equal(prepR2.record.round, 2);
    assert.match(prepR2.record.verifiedEvidence[REF_FILE_1].localPath, /r2/);
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// 8. P0.3 Mock transport at the signed-photo verification boundary. Native signing and
//    the M30 transfer are exercised separately using their own explicit mocks.
test('[MOCK][P0.3] Verified photos produce exact M07 replay, M08 readback and M09 Fast Track completion', async () => {
  const m07Calls = [];
  let failFirstM07 = true;
  const h = createCrewUiHarness(async (config) => {
    if (config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/result-batches`) {
      const body = JSON.parse(config.data);
      m07Calls.push({ body, key: config.headers['Idempotency-Key'] });
      if (failFirstM07) {
        failFirstM07 = false;
        throw new Error('Network Error');
      }
      return ok(config, {
        batchId: body.batchId,
        receipts: body.entries.map((e, idx) => ({
          clientResultId: e.clientResultId,
          resultId: `res-${idx + 1}`,
          defectId: e.defectId ?? 'def-new-1',
          status: 'ACCEPTED',
          code: null,
          localDefectId: e.localDefectId ?? null,
          timing: null,
        })),
        normalReviewReady: false,
        routeReleased: false,
      });
    }
    if (config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/progress`) {
      return ok(config, {
        taskId: TASK_ID, assignmentId: ASSIGN_A, round: 1,
        receivedIds: ['res-1'], pendingDefectIds: [], pendingVerificationTargetIds: [],
        reworkDefectIds: [], requiredResultIds: ['res-1'], submitted: false,
        version: 'AAAAAAAAAAN=', nextRound: null, nextEndsAt: null, routeReleased: false,
        roundDueAt: '2026-12-18T00:00:00Z', batches: [], history: [], timing: null,
      }, 200, '"AAAAAAAAAAN="');
    }
    if (config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/complete`) {
      return ok(config, { taskId: TASK_ID, state: 'COMPLETED', version: 'AAAAAAAAAAO=', routeReleased: true, timing: { dueAt: '2026-12-18T00:00:00Z', finishedAt: '2026-12-14T09:30:00Z', receivedAt: '2026-12-14T09:31:00Z', workLate: false, syncLate: false, lateReason: null } }, 200, '"AAAAAAAAAAO="');
    }
    throw new Error(`Unexpected ${config.method} ${config.url}`);
  });

  const flowMod = h.loadTs('src/hooks/useCrewR4TaskFlow.ts');
  assert.equal(typeof flowMod.syncAndSubmitCrewTaskR4, 'function', 'syncAndSubmitCrewTaskR4 must be exported');

  const beforePhotos = [1, 2, 3].map((n) => ({
    fileId: '',
    captureOriginId: `cap-before-${n}`,
    checksumSha256: String(n).repeat(64),
    capture: { latitude: 10.7, longitude: 106.6, accuracyMeters: 8, capturedAt: `2026-12-14T09:0${n}:00Z` },
  }));
  const afterPhotos = [1, 2, 3].map((n) => ({
    fileId: '',
    captureOriginId: `cap-after-${n}`,
    checksumSha256: String(n + 3).repeat(64),
    capturedAt: `2026-12-14T09:2${n}:00Z`,
  }));

  const bundle = {
    task: makeR4TaskSummary({ kind: 'MEASURE', state: 'ACCEPTED', version: 'AAAAAAAAAAI=' }),
    route: { routeId: ROUTE_ID, geometryVersion: 'v1', centerline: [[106.599, 10.7], [106.601, 10.7]], sections: [{ sectionId: 's1', fromM: 0, toM: 500, widthM: 5, warrantyEndsAt: '2026-12-20T00:00:00Z' }] },
    policy: {
      revisionId: REV_V1, revisionNo: 1, effectiveAt: '2026-12-12T23:45:00Z', validUntil: null,
      rules: [{ code: 'POTHOLE', mode: 'CONDITIONAL', maxLengthMm: 500, maxWidthMm: 500, maxDepthMm: 100, maxVolumeM3: '0.025000000', checkIds: ['dry_base'], methodRef: 'M-FT-1' }],
      methods: [{ ref: 'M-FT-1', text: 'Vá nguội BTXM' }],
    },
    defects: [{ defectId: '70000000-0000-4000-8000-000000000055', code: 'POTHOLE', point: { latitude: 10.7, longitude: 106.6, accuracyMeters: 5 }, photoFileIds: [] }],
    verificationTargets: [],
    approvedItems: [],
    photoRules: { observationMin: 3, measurementMin: 3, repairBeforeMin: 3, repairAfterMin: 3, sameVisitBeforeReuse: true, allowPostSealAdditions: false },
    fastTrackWindows: [{ sectionId: 's1', startBefore: '2026-12-20T00:00:00Z' }],
    evidenceRefs: [],
    round: 1,
    roundDueAt: '2026-12-18T00:00:00Z',
    normalContinuation: false,
    snapshotId: SNAPSHOT_1,
    timeAnchorId: ANCHOR_1,
    deviceId: DEVICE_ID,
    serverTime: '2026-12-14T00:00:00Z',
  };

  const resolvePhoto = async (_entry, photo) => ({ ...photo, fileId: `file-${photo.captureOriginId}` });
  const submissionArgs = {
    bundle, verifiedDeviceId: DEVICE_ID, etag: '"AAAAAAAAAAI="',
    batchId: '70000000-0000-4000-8000-000000000901', idempotencyKey: '70000000-0000-4000-8000-000000000902', resolvePhoto,
    entries: [{
      clientResultId: '70000000-0000-4000-8000-000000000910',
      kind: 'FAST_TRACK', defectId: bundle.defects[0].defectId, code: 'POTHOLE',
      measurements: { lengthMm: 300, widthMm: 200, depthMm: 50, checklist: { dry_base: true } },
      before: beforePhotos, after: afterPhotos,
    }],
  };
  await assert.rejects(() => flowMod.syncAndSubmitCrewTaskR4({ ...submissionArgs, resolvePhoto: undefined }), /crew_signed_photo_required/);
  assert.equal(m07Calls.length, 0);
  await assert.rejects(() => flowMod.syncAndSubmitCrewTaskR4(submissionArgs), /Network Error/);
  assert.deepEqual(h.httpCalls.map((call) => call.method), ['POST', 'GET']);
  const done = await flowMod.syncAndSubmitCrewTaskR4({ ...submissionArgs, reconcileFirst: true });
  assert.deepEqual(h.httpCalls.map((call) => call.method), ['POST', 'GET', 'GET', 'POST', 'GET', 'POST']);
  assert.equal(m07Calls.length, 2);
  assert.deepEqual(m07Calls[0], m07Calls[1], 'Ambiguous response preserves the original full request');
  const sentEntry = m07Calls[1].body.entries[0];
  assert.equal(sentEntry.measurements.volumeM3, '0.003000000');
  assert.equal(sentEntry.performedAt, '2026-12-14T09:03:00Z');
  assert.equal(sentEntry.finishedAt, '2026-12-14T09:23:00Z');
  assert.ok(sentEntry.before.every((photo) => photo.fileId.startsWith('file-') && !('checksumSha256' in photo)));
  assert.equal(done.finalized.data.state, 'COMPLETED');
  await assert.rejects(
    () => flowMod.syncAndSubmitCrewTaskR4({ ...submissionArgs, verifiedDeviceId: '70000000-0000-4000-8000-000000009999' }),
    /offline_device_mismatch/,
  );
});

test('[MOCK][P0.3] A lost M07 response reconciles exact M08 round and batch receipts without another write', async () => {
  const batch = {
    assignmentId: ASSIGN_A, deviceId: DEVICE_ID, snapshotId: SNAPSHOT_1, revisionId: REV_V1,
    timeAnchorId: ANCHOR_1, batchId: 'batch-1', entries: [{
      clientResultId: 'client-row', kind: 'OBSERVATION',
      before: [1, 2, 3].map((index) => ({ fileId: `file-${index}`, captureOriginId: `origin-${index}`,
        capture: { latitude: 10.7, longitude: 106.6, accuracyMeters: 5, capturedAt: `2026-12-14T09:0${index}:00Z` } })),
    }],
  };
  const receipt = { clientResultId: 'client-row', resultId: 'server-row', status: 'ACCEPTED' };
  const taskUrl = `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}`;
  let round = 2;
  const h = createCrewUiHarness(async (config) => {
    if (config.url === `${taskUrl}/result-batches`) throw Error('network_timeout_after_m07');
    if (config.url === `${taskUrl}/progress`) return ok(config, {
      taskId: TASK_ID, assignmentId: ASSIGN_A, round, receivedIds: ['server-row'],
      batches: [{ batchId: batch.batchId, receipts: [receipt] }],
    });
    throw Error(`Unexpected HTTP ${config.method} ${config.url}`);
  });
  const { submitBatchAndInspectReceiptsR4 } = h.loadTs('src/hooks/useCrewR4TaskFlow.ts');
  const sent = await submitBatchAndInspectReceiptsR4(PROJECT_ID, TASK_ID, batch, 'request-key', () => {}, 2);
  assert.equal(sent.accepted[0].resultId, 'server-row');
  assert.deepEqual(h.httpCalls.map((call) => call.method), ['POST', 'GET']);
  assert.deepEqual(h.httpCalls[1].params, { assignmentId: ASSIGN_A, round: 2, batchId: batch.batchId });
  round = 1;
  await assert.rejects(() => submitBatchAndInspectReceiptsR4(PROJECT_ID, TASK_ID, batch, 'request-key', () => {}, 2, true), /crew_results_pending/);
  assert.deepEqual(h.httpCalls.map((call) => call.method), ['POST', 'GET', 'GET']);
});

// ---------------------------------------------------------------------------
// 9. P1 RED/GREEN: CrewHomeScreen matches RoadGuard-Crew-Preview-390.html
//    Compact header, today progress, week calendar, 2 quick links (Nhận việc, Chụp ảnh),
//    and unified bottom sheet (CrewR4TaskWorkflowPanel presentation="sheet") preserving state on close
// ---------------------------------------------------------------------------

test('[MOCK][P1] CrewHomeScreen renders compact progress, week calendar, 2 quick links, and opens unified detail sheet preserving state', async () => {
  const h = createCrewUiHarness(async (config) => {
    if (config.url === '/me/inspection-tasks') {
      return ok(config, { items: [inspectionRow()], nextCursor: null, asOf: CP04B_AS_OF });
    }
    if (config.url === `/projects/${PROJECT_ID}/field-inspection-tasks/${TASK_ID}`) {
      return ok(config, inspectionDetail(), 200, '"AAAAAAAAAAE="');
    }
    throw new Error(`Unexpected ${config.url}`);
  }, CREW_A, { liveReadQuery: true, cleanupUnusedHooks: true });

  const homeMod = h.loadTs('app/(crew)/home.tsx');
  h.renderComponent(homeMod.default);
  await h.flush();

  const text = h.allText();
  const nodes = h.collectNodes();

  assert.ok(nodes.some((n) => n.props?.testID === 'crew-home-agenda-art'));
  assert.ok(!nodes.some((n) => n.props?.testID === 'crew-home-terrain-hero'));
  // Has today progress, week calendar, and 2 quick links
  assert.match(text, /Tiến độ hôm nay/);
  assert.match(text, /Hôm nay/);
  assert.ok(nodes.some((n) => n.props?.accessibilityLabel === 'Tuần trước'), 'Week calendar must have previous week control');
  assert.ok(nodes.some((n) => n.props?.accessibilityLabel === 'Tuần sau'), 'Week calendar must have next week control');
  assert.ok(nodes.some((n) => n.props?.accessibilityLabel === 'Nhận việc'), 'Home must have Nhận việc quick link');
  assert.ok(nodes.some((n) => n.props?.accessibilityLabel === 'Chọn nhiệm vụ để chụp ảnh'), 'Home must have Chụp ảnh quick link');

  // Tapping a task opens the unified bottom sheet Modal instead of navigating away to wo-detail
  const taskCard = nodes.find((n) => n.type === 'CrewHomeTaskPressable');
  assert.ok(taskCard, 'Home must render task item');
  const pushesBefore = h.navPushes.length;
  taskCard.props.onPress();
  await h.flush();

  assert.equal(h.navPushes.length, pushesBefore, 'Home task press must open unified sheet, not push wo-detail');
  assert.ok(
    h.collectNodes().some((n) => n.type === 'Modal'),
    'Home must render unified CrewR4TaskWorkflowPanel sheet in Modal',
  );
  assert.ok(
    h.httpCalls.some((c) => c.method === 'GET' && c.url === `/projects/${PROJECT_ID}/field-inspection-tasks/${TASK_ID}`),
    'Opening unified sheet from Home must call API-080',
  );
});
test('[P0.1] An offered task without an ACCEPT action never exposes the accept command', () => {
  const h = createCrewUiHarness(async () => { throw new Error('Unexpected HTTP'); });
  const panel = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  const detail = makeR4TaskSummary({ state: 'OFFERED', actions: [] });
  assert.notEqual(panel.resolveCrewR4PrimaryAction(detail, null).kind, 'accept');
});

test('[P0.2] A ready bundle for the previous assignment cannot open the workspace', () => {
  const h = createCrewUiHarness(async () => { throw new Error('Unexpected HTTP'); });
  const panel = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  const detail = makeR4TaskSummary({ state: 'ACCEPTED', assignmentId: ASSIGN_B, actions: ['WORK', 'DOWNLOAD'] });
  const oldBundle = { offlineReady: true, projectId: PROJECT_ID, taskId: TASK_ID, assignmentId: ASSIGN_A, round: 1 };
  assert.equal(panel.resolveCrewR4PrimaryAction(detail, oldBundle).kind, 'prepare_offline');
});

test('[P0.3] The R4 camera opens with flash off and toggles it without adding evidence', async () => {
  const h = createCrewUiHarness(async () => { throw new Error('Unexpected HTTP'); });
  const panel = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  const task = makeR4TaskSummary({ kind: 'SURVEY', state: 'ACCEPTED', actions: ['WORK', 'DOWNLOAD'] });
  const bundleRecord = {
    offlineReady: true, projectId: PROJECT_ID, taskId: TASK_ID, assignmentId: ASSIGN_A, round: 1,
    bundle: { task, round: 1, route: { sections: [] }, evidenceRefs: [], defects: [] },
  };
  const flow = {
    detail: { ...task, defects: [] }, bundleRecord, missingFileIds: [], progress: null,
    loading: false, busy: false, error: null, notice: null, readWorkDraft: async () => null, captureWorkPhoto: async () => { throw new Error('Shutter was never pressed'); },
  };
  const render = () => panel.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet', flowOverride: flow });
  const button = (title) => h.collectNodes().find((n) => n.type === 'Button' && n.props.title === title);
  h.renderComponent(render);
  button('Mở chuyến khảo sát').props.onPress();
  await h.flush();
  button('Thêm ảnh hiện trường (0/5)').props.onPress();
  h.renderComponent(render);
  assert.ok(button('Đóng máy ảnh'), 'camera controls must open');
  const camera = () => h.collectNodes().find((node) => node.type === 'ViewFinder');
  assert.equal(camera().props.flashMode, 'off');
  assert.equal(camera().props.rightControl.props.accessibilityLabel, 'Bật đèn flash');
  camera().props.rightControl.props.onPress();
  h.renderComponent(render);
  assert.equal(camera().props.flashMode, 'on');
  assert.equal(camera().props.rightControl.props.accessibilityLabel, 'Tắt đèn flash');
  camera().props.onShootingChange(true);
  h.renderComponent(render);
  assert.equal(camera().props.rightControl.props.disabled, true);
  camera().props.onShootingChange(false);
  h.renderComponent(render);
  camera().props.rightControl.props.onPress();
  h.renderComponent(render);
  assert.equal(camera().props.flashMode, 'off');
  const modal = () => h.collectNodes().find(node => node.type === 'Modal');
  assert.equal(h.collectNodes().filter(node => node.type === 'Modal').length, 1);
  camera().props.onFacingChange('front');
  h.renderComponent(render);
  assert.equal(camera().props.facing, 'front');
  assert.equal(camera().props.rightControl.props.disabled, true);
  camera().props.onFacingChange('back');
  h.renderComponent(render);
  assert.equal(camera().props.facing, 'back');
  assert.equal(camera().props.flashMode, 'off');
  modal().props.onRequestClose();
  h.renderComponent(render);
  assert.equal(camera(), undefined);
  assert.ok(button('Thêm ảnh hiện trường (0/5)'), 'returning keeps the open workspace and does not create evidence');

  const map = () => h.collectNodes().find(node => node.type === 'CrewTaskMap');
  const pushCount = h.navPushes.length;
  const mapButton = () => h.collectNodes().find(node => node.props?.accessibilityLabel === 'Bản đồ');
  mapButton().props.onPress();
  await h.flush();
  assert.equal(map().props.taskId, TASK_ID);
  assert.equal(map().props.projectId, PROJECT_ID);
  assert.equal(h.navPushes.length, pushCount);
  map().props.onBack();
  h.renderComponent(render);
  assert.equal(map(), undefined);
  assert.ok(button('Thêm ảnh hiện trường (0/5)'));

  mapButton().props.onPress();
  await h.flush();
  assert.ok(map());
  modal().props.onRequestClose();
  h.renderComponent(render);
  assert.equal(map(), undefined);
  assert.ok(button('Thêm ảnh hiện trường (0/5)'));
});
test('[MOCK NATIVE + SQLITE][P0.3] Camera JPEG is sealed and signed through the R4 protocol for exactly one row', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE local_draft (id TEXT PRIMARY KEY, kind TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)');
  const sqlitePort = {
    runAsync: async (sql, ...args) => db.prepare(sql).run(...args),
    getFirstAsync: async (sql, ...args) => db.prepare(sql).get(...args) ?? null,
    getAllAsync: async (sql, ...args) => db.prepare(sql).all(...args),
  };
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x6f, 0xff, 0xd9]);
  const hash = crypto.createHash('sha256').update(jpeg).digest('hex');
  const registrationId = '70000000-0000-4000-8000-000000000111';
  const kms = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const signingPublicKey = kms.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const device = { id: registrationId, deviceId: DEVICE_ID, signingPublicKey, encryptionPublicKey: 'encryption-key' };
  const identity = { actor: CREW_A, role: 'REPAIR_CREW', environment: 'http://mock.local/api/v1', scope: JSON.stringify([CREW_A, 'sid-1']), partition: `part-${CREW_A}` };
  const bundle = { round: 2, serverTime: '2026-12-14T09:00:00Z', deviceId: DEVICE_ID, snapshotId: SNAPSHOT_1, timeAnchorId: ANCHOR_1,
    task: makeR4TaskSummary({ kind: 'FIELD', state: 'ACCEPTED', version: 'AAAAAAAAAAI=' }) };
  const source = { deviceRegistrationId: registrationId, deviceId: DEVICE_ID, projectId: PROJECT_ID, taskId: TASK_ID,
    state: 'ACCEPTED', acceptedAt: bundle.serverTime, assignmentId: ASSIGN_A, round: 2, snapshotId: SNAPSHOT_1, taskVersion: bundle.task.version,
    revisionId: REV_V1, timeAnchorId: ANCHOR_1 };
  const journalRows = [];
  const journal = {
    list: async () => journalRows,
    prepare: async (row) => { journalRows.push({ ...row, phase: 'PREPARED' }); return journalRows.at(-1); },
  };
  let sealed = 0;
  const harness = createCrewUiHarness(async () => { throw new Error('Camera staging must be offline'); }, CREW_A, {
    sqlitePort, expoFsMock: { File: class { async arrayBuffer() { return jpeg.slice().buffer; } } },
  });
  const offlineDevice = {
    inspectOfflineDevice: async () => ({ deviceId: DEVICE_ID, capability: { available: true } }),
    readCrewR4OfflineSource: async () => ({ device, source }),
    deviceBinding: () => ({}),
    crewOfflineNative: () => ({
      publicKeys: async () => device,
      signManifest: async (_, manifest) => crypto.sign('sha256', Buffer.from(manifest),
        { key: kms.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64'),
      verifyManifest: async (_, manifest, signature) => crypto.verify('sha256', Buffer.from(manifest),
        { key: kms.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64')),
    }),
  };
  const workflow = {
    requireOfflineNativeAcceptance: async () => {},
    validateDevice: (actual, actor, registration, install) => {
      assert.equal(actual.id, registration);
      assert.equal(actor.actor, CREW_A);
      assert.equal(actual.deviceId, install);
    },
    offlineProjectPath: (project) => `/projects/${project}/offline`,
  };
  const journalMock = { openOfflineJournal: async () => journal };
  const helper = harness.loadTs('src/api/crewR4WorkDraft.ts', {
    './crewOfflineDevice': offlineDevice, '../api/crewOfflineDevice': offlineDevice,
    './crewOfflineWorkflow': workflow, '../api/crewOfflineWorkflow': workflow,
    './crewOfflineJournal': journalMock, '../api/crewOfflineJournal': journalMock,
    './crewMediaVault': { readCrewPhotoBytes: async () => jpeg.slice(), sealCrewPhoto: async (_actor, file, isCurrent, assetId) => {
      assert.equal(file.checksum, hash);
      assert.equal(file.uri, 'file:///camera.jpg');
      assert.equal(isCurrent(), true);
      sealed++;
      return { assetId, sizeBytes: file.size, checksumSha256: file.checksum };
    } },
  });
  try {
    const args = { identity, bundle, rowKey: 'point:1', registrationId, phase: 'before', omitGps: false,
      photo: { uri: 'file:///camera.jpg' },
      metadata: { capturedAt: '2026-12-14T09:04:13.515Z', coordinates: { latitude: 10.701, longitude: 106.603, accuracyMeters: 8 } } };
    await assert.rejects(() => helper.stageCrewR4WorkPhoto({ ...args, metadata: { ...args.metadata, coordinates: null } }), /gps_invalid/);
    assert.equal(sealed, 0);
    const staged = await helper.stageCrewR4WorkPhoto(args);
    assert.equal(sealed, 1);
    assert.equal(journalRows.length, 1);
    const signed = JSON.parse(journalRows[0].body).operations[0];
    assert.equal(signed.originId, signed.effectId);
    assert.notEqual(signed.originId, staged.clientResultId);
    assert.equal(signed.crewCapture.clientResultId, staged.clientResultId);
    assert.equal(signed.crewCapture.checksumSha256, hash);
    assert.equal(signed.crewCapture.round, 2);
    assert.equal(signed.crewCapture.accuracyMeters, 8);
    assert.equal(Date.parse(signed.crewCapture.capturedAt), Date.parse(args.metadata.capturedAt));
    assert.equal((await helper.readCrewR4WorkDraft(identity, bundle, 'point:1')).captures[0].evidence.captureOriginId, signed.crewCapture.captureOriginId);
    assert.equal(await helper.readCrewR4WorkDraft(identity, bundle, 'point:2'), null);
    assert.equal((await helper.listCrewR4WorkDrafts(identity, bundle)).length, 1);
    await assert.rejects(() => helper.stageCrewR4WorkPhoto(args), /photo_set_incomplete/);
    assert.equal(journalRows.length, 1);
  } finally {
    db.close();
  }
});
test('[MOCK][P0.3] FIELD confirms the selected BE point with the bound result identity and current outcome', async () => {
  const h = createCrewUiHarness(async () => { throw new Error('Unexpected HTTP in UI oracle'); });
  const panel = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  const task = makeR4TaskSummary({ kind: 'FIELD', state: 'ACCEPTED', actions: ['WORK', 'DOWNLOAD'] });
  const state = {
    captures: [1, 2, 3].map((index) => ({ phase: 'before', evidence: {
      fileId: '', captureOriginId: `origin-${index}`,
      capture: { latitude: 10.7, longitude: 106.6, accuracyMeters: 5, capturedAt: `2026-12-14T09:0${index}:00Z` },
    } })),
    clientResultId: 'result-for-point-two',
  };
  let submitted;
  let finalized = false;
  const reads = [];
  const removed = [];
  let finishPreview;
  const flow = {
    detail: { ...task, defects: [] }, missingFileIds: [], progress: null, loading: false, busy: false, error: null, notice: null,
    bundleRecord: { offlineReady: true, round: 1, assignmentId: ASSIGN_A, bundle: {
      task, round: 1, snapshotId: SNAPSHOT_1, route: { centerline: [], sections: [] }, evidenceRefs: [], defects: [],
      verificationTargets: [{ pointId: 'first-point', note: 'Điểm đầu' }, { pointId: 'second-point', note: 'Điểm cuối' }],
    } },
    readWorkDraft: async (key) => key === 'point:second-point' ? state : null,
    workSessionScope: 'session-one',
    readWorkPhotoPreview: (key, id) => {
      reads.push([key, id]);
      return new Promise(resolve => { finishPreview = resolve; });
    },
    removeWorkPhoto: async (key, id) => { removed.push([key, id]); return state; },
    captureWorkPhoto: async () => state,
    submitWorkResult: async (args) => { submitted = args; return true; },
    finishWork: async () => { finalized = true; },
  };
  h.renderComponent(() => panel.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, flowOverride: flow, presentation: 'sheet' }));
  const button = (title) => h.collectNodes().find((node) => node.type === 'Button' && node.props.title === title);
  button('Xác minh điểm').props.onPress();
  await h.flush();
  const pressable = (label) => h.collectNodes().find((node) => node.type === 'Pressable' && node.props.accessibilityLabel === label);
  assert.equal(button('Xác minh điểm'), undefined);
  assert.ok(button('Về thông tin nhiệm vụ'));
  assert.equal(h.collectNodes().filter(node => node.props.accessibilityLabel === 'Bản đồ').length, 1);
  assert.equal(button('Chụp thêm'), undefined);
  const target = h.collectNodes().find((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'Điểm cuối');
  assert.ok(target);
  target.props.onPress();
  await h.flush();
  assert.ok(button('Chụp thêm'));
  const photoSection = h.collectNodes().find(node => node.props.testID === 'crew-work-photo-section');
  photoSection.props.onLayout({ nativeEvent: { layout: { width: 306 } } });
  await h.flush();
  for (let index = 1; index <= 3; index++) {
    const style = Object.assign({}, ...pressable(`Xem ảnh hiện trường ${index}`).props.style({ pressed: false }).filter(Boolean));
    assert.deepEqual([style.width, style.height], [96, 70]);
  }
  const outcomes = h.collectNodes().find((node) => node.props.testID === 'crew-field-outcomes');
  assert.equal(outcomes.props.style.flexDirection, 'column');
  for (const label of ['Có lỗi', 'Không có lỗi', 'Chưa đủ dữ liệu']) {
    assert.ok(pressable(label).props.style({ pressed: false }).some(style => style?.minHeight >= 48));
  }
  assert.equal(reads.length, 0, 'opening a row does not decrypt the photo set');
  pressable('Xem ảnh hiện trường 2').props.onPress();
  await h.flush();
  assert.deepEqual(reads, [['point:second-point', 'origin-2']]);
  button('Đóng ảnh').props.onPress();
  await h.flush();
  pressable('Điểm đầu').props.onPress();
  await h.flush();
  finishPreview('data:image/jpeg;base64,OLD');
  await h.flush();
  assert.ok(button('Chụp thêm'));
  assert.equal(h.collectNodes().some(node => node.props.testID === 'crew-work-photo-grid'), false);
  assert.equal(h.collectNodes().some(node => node.props.source?.uri?.endsWith(',OLD')), false);
  pressable('Điểm cuối').props.onPress();
  await h.flush();
  pressable('Xem ảnh hiện trường 2').props.onPress();
  await h.flush();
  button('Bỏ ảnh này').props.onPress();
  await h.flush();
  assert.match(h.allText(), /Bỏ ảnh hiện trường 2 khỏi hồ sơ này\?/);
  assert.deepEqual(removed, []);
  button('Giữ ảnh').props.onPress();
  await h.flush();
  assert.equal(button('Xác nhận bỏ ảnh'), undefined);
  button('Bỏ ảnh này').props.onPress();
  await h.flush();
  button('Xác nhận bỏ ảnh').props.onPress();
  await h.flush();
  assert.deepEqual(removed, [['point:second-point', 'origin-2']]);
  h.collectNodes().find((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'Có lỗi').props.onPress();
  await h.flush();
  button('Gửi hồ sơ').props.onPress();
  await h.flush();
  assert.equal(submitted.rowKey, 'point:second-point');
  assert.equal(submitted.entries[0].verificationTargetId, 'second-point');
  assert.equal(submitted.entries[0].clientResultId, 'result-for-point-two');
  assert.equal(submitted.entries[0].outcome, 'CONFIRMED');
  assert.equal(submitted.entries[0].round, undefined);
  flow.progress = { taskId: TASK_ID, assignmentId: ASSIGN_A, round: 1, pendingVerificationTargetIds: ['first-point'], receivedIds: ['second-result'] };
  await h.flush();
  assert.equal(button('Kết thúc xác minh hiện trường').props.disabled, true);
  assert.equal(h.collectNodes().some((node) => node.props.accessibilityLabel === 'Điểm cuối'), false);
  flow.progress = { ...flow.progress, pendingVerificationTargetIds: [] };
  await h.flush();
  assert.equal(button('Kết thúc xác minh hiện trường').props.disabled, false);
  assert.equal(button('Gửi hồ sơ'), undefined);
  button('Kết thúc xác minh hiện trường').props.onPress();
  await h.flush();
  assert.equal(finalized, true);
});
test('[R4 submitted photos] groups real square thumbnails, opens the exact capture and drops late reads on scope change', async () => {
  const h = createCrewUiHarness(() => assert.fail('Submitted photos are local'), CREW_A, { cleanupUnusedHooks: true });
  const panel = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  const photos = [
    { id: 'new-row', captureOriginId: 'shared-id', phase: 'after', round: 2 },
    { id: 'old-row', captureOriginId: 'shared-id', phase: 'before', round: 1 },
    { id: 'old-row', captureOriginId: 'missing-file', phase: 'before', round: 1 },
    { id: 'new-row', captureOriginId: 'condition-file', phase: 'condition', round: 2 },
  ];
  const thumbnails = ['T0xE', 'Q09ORElUSU9O', 'TkVX'].map(base64 => `data:image/jpeg;base64,${base64}`);
  const original = 'data:image/jpeg;base64,T1JJR0lOQUw=';
  const reads = [];
  let listReads = 0;
  let completeOldPreview;
  let holdPreview = false;
  const flow = {
    detail: makeR4TaskSummary({ kind: 'MEASURE', state: 'COMPLETED', actions: [] }),
    loading: false, busy: false, workSessionScope: 'first-session', missingFileIds: [],
    readSubmittedPhotos: async () => { listReads++; return photos; },
    readSubmittedPhotoPreview: async (id, captureOriginId) => {
      reads.push([id, captureOriginId]);
      if (captureOriginId === 'missing-file') throw Error('Missing local bytes');
      if (holdPreview) return new Promise(resolve => { completeOldPreview = resolve; });
      return original;
    },
  };
  h.renderComponent(() => panel.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, flowOverride: flow, presentation: 'sheet' }));
  const byLabel = label => h.collectNodes().find(node => node.props.accessibilityLabel === label || node.props.title === label);
  const gallery = () => h.collectNodes().find(node => node.props.testID === 'crew-submitted-photo-gallery');
  const decoder = () => h.collectNodes().find(node => node.props.testID === 'crew-thumbnail-decoder');
  const images = () => h.collectNodes().filter(node => node.props.testID === 'crew-submitted-thumbnail');
  assert.equal(listReads, 0);
  byLabel('Xem ảnh hồ sơ trên máy').props.onPress();
  await h.flush();
  assert.equal(listReads, 1);
  assert.match(h.allText(), /Ảnh hồ sơ Vòng 1 Ảnh lúc ghi nhận.*Vòng 2 Ảnh điều kiện.*Ảnh sau sửa/);
  assert.equal((h.allText().match(/Vòng 2/g) ?? []).length, 1);
  assert.equal(reads.length, 0, 'No original is read before the grid and decoder are ready');
  gallery().props.onLayout({ nativeEvent: { layout: { width: 334 } } });
  const first = 'Xem ảnh lúc ghi nhận 1, vòng 1';
  const missing = 'Xem ảnh lúc ghi nhận 2, vòng 1';
  const after = 'Xem ảnh sau sửa 1, vòng 2';
  await h.flush();
  const style = Object.assign({}, ...byLabel(first).props.style({ pressed: false }).filter(Boolean));
  assert.deepEqual([style.width, style.height], [106, 106]);
  const scripts = [];
  holdPreview = true;
  decoder().props.ref.current = { injectJavaScript: script => scripts.push(script) };
  decoder().props.onLoad();
  await h.flush();
  assert.deepEqual(reads, [['old-row', 'shared-id']]);
  byLabel(first).props.onPress();
  await h.flush();
  assert.equal(reads.length, 1, 'A photo opened before the grid is ready joins its thumbnail vault read');
  holdPreview = false;
  completeOldPreview(original);
  await h.flush();
  assert.equal(byLabel('Ảnh lúc ghi nhận 1, vòng 1').props.source.uri, original);
  assert.equal(scripts.length, 0, 'The decoder stops while the selected original is displayed');
  byLabel('Đóng ảnh').props.onPress();
  await h.flush();
  for (let i = 0; i < 3; i++) {
    await h.flush();
    assert.equal(scripts.length, 1, 'Only one original is handed to the decoder at a time');
    const request = Number(scripts.shift().match(/request: (\d+)/)[1]);
    decoder().props.onMessage({ nativeEvent: { data: JSON.stringify({ request, uri: thumbnails[i] }) } });
  }
  await h.flush();
  assert.deepEqual(reads, [
    ['old-row', 'shared-id'], ['old-row', 'shared-id'], ['old-row', 'missing-file'],
    ['new-row', 'condition-file'], ['new-row', 'shared-id'],
  ]);
  assert.deepEqual(images().map(node => node.props.source.uri), thumbnails);
  assert.equal(byLabel(missing).props.accessibilityHint, 'Chưa hiển thị được ảnh thu nhỏ');
  const previewThumbnail = () => h.collectNodes().find(node => node.props.testID === 'crew-submitted-preview-thumbnail');
  holdPreview = true;
  byLabel(first).props.onPress();
  await h.flush();
  assert.deepEqual(reads.at(-1), ['old-row', 'shared-id']);
  assert.equal(previewThumbnail().props.source.uri, thumbnails[0]);
  const finishFirst = completeOldPreview;
  const beforeSwitch = reads.length;
  byLabel(after).props.onPress();
  await h.flush();
  assert.equal(previewThumbnail().props.source.uri, thumbnails[2]);
  assert.equal(reads.length, beforeSwitch, 'The new selection can show immediately without a parallel vault read');
  finishFirst(original);
  await h.flush();
  assert.equal(byLabel('Ảnh lúc ghi nhận 1, vòng 1'), undefined);
  assert.equal(byLabel('Ảnh sau sửa 1, vòng 2'), undefined);
  assert.deepEqual(reads.at(-1), ['new-row', 'shared-id']);

  byLabel('Đóng ảnh').props.onPress();
  await h.flush();
  const beforeReopen = reads.length;
  byLabel(after).props.onPress();
  await h.flush();
  assert.equal(previewThumbnail().props.source.uri, thumbnails[2]);
  assert.equal(reads.length, beforeReopen, 'Reopening joins the same unfinished read');
  completeOldPreview(original);
  holdPreview = false;
  await h.flush();
  const preview = byLabel('Ảnh sau sửa 1, vòng 2');
  assert.equal(preview.props.source.uri, original);
  assert.equal(preview.props.resizeMode, 'contain');
  assert.equal(previewThumbnail().props.source.uri, thumbnails[2], 'Wait for the native image to load before removing the thumbnail');
  preview.props.onLoad();
  await h.flush();
  assert.equal(previewThumbnail(), undefined);
  preview.props.onError();
  await h.flush();
  assert.equal(previewThumbnail().props.source.uri, thumbnails[2]);
  assert.match(h.allText(), /Chưa mở được ảnh gốc trên máy/);
  byLabel('Đóng ảnh').props.onPress();
  await h.flush();
  assert.equal(byLabel('Ảnh sau sửa 1, vòng 2'), undefined);
  byLabel(missing).props.onPress();
  await h.flush();
  assert.match(h.allText(), /Chưa đọc được ảnh đã lưu trên máy/);
  assert.equal(images().length, 3, 'A missing original leaves other thumbnails available');
  byLabel('Đóng ảnh').props.onPress();
  await h.flush();
  holdPreview = true;
  byLabel(first).props.onPress();
  await h.flush();
  assert.deepEqual(reads.at(-1), ['old-row', 'shared-id']);
  assert.ok(byLabel('Đóng ảnh'));
  flow.workSessionScope = 'new-session';
  await h.flush();
  completeOldPreview(original);
  await h.flush();
  assert.equal(gallery(), undefined);
  assert.equal(byLabel('Đóng ảnh'), undefined);
  assert.equal(h.collectNodes().some(node => node.props.source?.uri === original), false);
  assert.equal(images().length, 0);
});

test('[R4 FIELD] five pending photos use serial guarded thumbnails and full preview stays read-only', async () => {
  const h = createCrewUiHarness(() => assert.fail('Preview and draft are local'));
  const panel = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  const task = makeR4TaskSummary({ kind: 'FIELD', state: 'ACCEPTED', actions: ['WORK'] });
  const draft = {
    clientResultId: 'result-one',
    captures: Array.from({ length: 5 }, (_, index) => ({
      phase: 'before', evidence: { captureOriginId: `photo-${index + 1}` },
    })),
  };
  const previewReads = [];
  const original = 'data:image/jpeg;base64,T1JJR0lOQUw=';
  const thumbnail = 'data:image/jpeg;base64,VEhVTUI=';
  let finishThumbnailRead;
  let pauseThumbnailRead = true;
  const flow = {
    detail: task, missingFileIds: [], loading: false, busy: false, workSessionScope: 'first-session',
    bundleRecord: { offlineReady: true, assignmentId: ASSIGN_A, round: 1,
      bundle: { task, snapshotId: SNAPSHOT_1, round: 1, route: { sections: [] },
        evidenceRefs: [{ fileId: REF_FILE_1 }], verificationTargets: [{ pointId: 'only-point', note: 'Điểm được giao' }] },
      verifiedEvidence: {
        [REF_FILE_1]: { fileId: REF_FILE_1, localPath: 'file:///verified-reference.jpg' },
        other: { fileId: 'other', localPath: 'file:///other-reference.jpg' },
      } },
    readWorkDraft: async () => draft,
    readWorkPhotoPreview: async (key, id) => {
      previewReads.push([key, id]);
      if (pauseThumbnailRead) return new Promise(resolve => { finishThumbnailRead = resolve; });
      if (id === 'photo-4') throw Error('missing file');
      return original;
    },
    captureWorkPhoto: async () => assert.fail('A sixth photo cannot be captured'),
    removeWorkPhoto: async () => assert.fail('A pending photo is read-only'),
  };
  h.renderComponent(() => panel.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, flowOverride: flow, presentation: 'sheet' }));
  const byLabel = (label) => h.collectNodes().find(node => node.props.accessibilityLabel === label || node.props.title === label);
  const decoder = () => h.collectNodes().find(node => node.props.testID === 'crew-thumbnail-decoder');
  const thumbnails = () => h.collectNodes().filter(node => node.props.testID === 'crew-work-thumbnail');
  const section = () => h.collectNodes().find(node => node.props.testID === 'crew-work-photo-section');
  const tileStyle = index => Object.assign({}, ...byLabel(`Xem ảnh hiện trường ${index}`).props.style({ pressed: false }).filter(Boolean));
  const decode = [];
  const attachDecoder = () => {
    decoder().props.ref.current = { injectJavaScript: script => decode.push(script) };
    decoder().props.onLoad();
  };
  const deliverThumbnail = (script, { decline = false } = {}) => {
    const revoked = [];
    let result;
    const canvas = { getContext: () => ({ drawImage: () => {} }), toDataURL: () => {
      assert.equal(canvas.width, 320);
      assert.equal(canvas.height, 240);
      return thumbnail;
    } };
    vm.runInNewContext(script, {
      atob, Blob, document: { createElement: () => canvas },
      URL: { createObjectURL: () => 'blob:local', revokeObjectURL: url => revoked.push(url) },
      Image: class {
        naturalWidth = 4000; naturalHeight = 3000;
        set src(url) { assert.equal(url, 'blob:local'); if (decline) this.onerror(); else this.onload(); }
        removeAttribute() {}
      },
      window: { ReactNativeWebView: { postMessage: data => { result = { nativeEvent: { data } }; } } },
    });
    assert.deepEqual(revoked, ['blob:local']);
    assert.equal(canvas.width, 0);
    return result;
  };
  flow.readWorkDraft = async () => ({ ...draft, captures: draft.captures.slice(0, 1) });
  byLabel('Xác minh điểm').props.onPress();
  await h.flush();
  section().props.onLayout({ nativeEvent: { layout: { width: 334 } } });
  await h.flush();
  assert.deepEqual([tileStyle(1).width, tileStyle(1).height], [106, 77]);
  assert.equal(byLabel('Xem ảnh hiện trường 2'), undefined);
  attachDecoder();
  await h.flush();
  assert.equal(previewReads.length, 1);
  byLabel('Xem ảnh hiện trường 1').props.onPress();
  await h.flush();
  assert.equal(previewReads.length, 1, 'A tap joins the same scoped vault read already in flight');
  pauseThumbnailRead = false;
  finishThumbnailRead(original);
  await h.flush();
  assert.equal(byLabel('Ảnh hiện trường 1').props.source.uri, original);
  assert.equal(decode.length, 0, 'No thumbnail competes with a full preview for this image');
  byLabel('Đóng ảnh').props.onPress();
  await h.flush();
  assert.equal(decode.length, 1, 'The thumbnail resumes after closing the full preview');
  decode.length = 0;
  decoder().props.ref.current = null; // The screen harness does not detach native refs on unmount.
  byLabel('Về thông tin nhiệm vụ').props.onPress();
  await h.flush();
  previewReads.length = 0;
  flow.readWorkDraft = async () => draft;
  byLabel('Xác minh điểm').props.onPress();
  await h.flush();
  assert.match(h.allText(), /Điểm được giao/);
  assert.equal(byLabel('Điểm được giao'), undefined);
  assert.equal(byLabel('Đã đủ ảnh').props.disabled, true);
  section().props.onLayout({ nativeEvent: { layout: { width: 334 } } });
  await h.flush();
  assert.equal(h.collectNodes().find(node => node.props.testID === 'crew-work-photo-grid').props.style.gap, 8);
  for (let index = 1; index <= 5; index++) {
    assert.deepEqual([tileStyle(index).width, tileStyle(index).height], [106, 77]);
  }
  assert.ok(h.collectNodes().indexOf(byLabel('Xem ảnh hiện trường 5')) < h.collectNodes().indexOf(byLabel('Đã đủ ảnh')));
  assert.equal(previewReads.length, 0);
  byLabel('Xem ảnh đối chiếu của quản lý').props.onPress();
  await h.flush();
  assert.equal(byLabel('Ảnh đối chiếu 1').props.source.uri, 'file:///verified-reference.jpg');
  assert.equal(byLabel('Ảnh đối chiếu 2'), undefined);
  byLabel('Về thông tin nhiệm vụ').props.onPress();
  await h.flush();
  draft.submission = { entries: [] };
  byLabel('Xác minh điểm').props.onPress();
  await h.flush();
  assert.equal(byLabel('Ảnh đối chiếu 1'), undefined);
  assert.equal(byLabel('Đã đủ ảnh'), undefined);
  assert.ok(byLabel('Gửi lại hồ sơ đã lưu'));
  assert.equal(decoder().props.cacheEnabled, false);
  assert.equal(decoder().props.onShouldStartLoadWithRequest({ url: 'https://example.invalid/' }), false);
  attachDecoder();
  await h.flush();
  assert.deepEqual(previewReads, [['point:only-point', 'photo-1']]);
  assert.equal(decode.length, 1, 'Only one original goes to the decoder at a time');
  decoder().props.onMessage(deliverThumbnail(decode.shift()));
  await h.flush();
  assert.deepEqual(thumbnails().map(node => node.props.source.uri), [thumbnail]);
  assert.equal(thumbnails()[0].props.resizeMode, 'cover');
  assert.deepEqual([thumbnails()[0].props.style.width, thumbnails()[0].props.style.height], ['100%', '100%']);
  assert.deepEqual(previewReads.map(([, id]) => id), ['photo-1', 'photo-2']);
  decoder().props.onMessage(deliverThumbnail(decode.shift(), { decline: true }));
  await h.flush();
  assert.equal(thumbnails().length, 1, 'A decode failure leaves an accessible preview tile');
  decoder().props.onMessage(deliverThumbnail(decode.shift()));
  await h.flush();
  assert.deepEqual(previewReads.map(([, id]) => id), ['photo-1', 'photo-2', 'photo-3', 'photo-4', 'photo-5']);
  const inFlightCallback = decoder().props.onMessage;
  const inFlightResult = deliverThumbnail(decode.shift());
  byLabel('Xem ảnh hiện trường 4').props.onPress();
  await h.flush();
  assert.match(h.allText(), /Chưa đọc được ảnh đã lưu trên máy/);
  byLabel('Đóng ảnh').props.onPress();
  await h.flush();
  byLabel('Xem ảnh hiện trường 5').props.onPress();
  await h.flush();
  assert.deepEqual(previewReads.slice(5), [['point:only-point', 'photo-4'], ['point:only-point', 'photo-5']]);
  assert.equal(byLabel('Ảnh hiện trường 5').props.source.uri, original);
  assert.equal(byLabel('Bỏ ảnh này'), undefined);
  flow.workSessionScope = 'second-session';
  flow.readWorkDraft = async () => null;
  await h.flush();
  inFlightCallback(inFlightResult);
  await h.flush();
  assert.equal(thumbnails().length, 0);
  assert.equal(h.collectNodes().some(node => node.props.source?.uri === original), false);
});

test('[R4 FIELD] a new observation uses a separate draft and leaves the assigned point open', async () => {
  const h = createCrewUiHarness(() => assert.fail('Unexpected HTTP in panel mock'));
  const panel = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  const { assertCrewR4NewWorkSubmission } = h.loadTs('src/api/crewR4WorkDraft.ts');
  const task = makeR4TaskSummary({ kind: 'FIELD', state: 'ACCEPTED', actions: ['WORK'] });
  const coords = { latitude: 10.7, longitude: 106.6, accuracyMeters: 5 };
  const captures = [1, 2, 3].map(index => ({
    phase: 'before', evidence: { captureOriginId: `field-discovery-${index}`,
      capture: { ...coords, capturedAt: `2026-12-14T09:0${index}:00Z` } },
  }));
  const draft = { clientResultId: 'discovery', localDefectId: 'separate-id', captures };
  const bundle = {
    task, snapshotId: SNAPSHOT_1, round: 1,
    route: { sections: [], centerline: [[106.599, 10.7], [106.601, 10.7]] },
    evidenceRefs: [], verificationTargets: [
      { pointId: 'first-field-point', note: 'Điểm đầu' },
      { pointId: ANCHOR_1, note: 'Điểm PM giao' },
    ],
    policy: { rules: [{ code: 'POTHOLE', mode: 'CONDITIONAL' }] },
    measurementRules: [{ code: 'POTHOLE', requiredFields: ['lengthMm', 'widthMm', 'depthMm'], ruleVersion: 1 }],
  };
  const reads = [];
  const commands = [];
  const flow = {
    detail: task, missingFileIds: [], loading: false, busy: false,
    bundleRecord: { offlineReady: true, assignmentId: ASSIGN_A, round: 1, bundle },
    readWorkDraft: async key => {
      reads.push(key);
      return key === 'new-defect:0' ? draft : null;
    },
    submitWorkResult: async command => {
      assertCrewR4NewWorkSubmission(bundle, command.rowKey, draft, command.entries);
      commands.push(command);
      return true;
    },
  };
  h.renderComponent(() => panel.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, flowOverride: flow, presentation: 'sheet' }));
  const control = label => h.collectNodes().find(node => node.props.title === label || node.props.accessibilityLabel === label);
  control('Xác minh điểm').props.onPress();
  await h.flush();
  control('Điểm PM giao').props.onPress();
  await h.flush();
  control('Không có lỗi').props.onPress();
  await h.flush();
  assert.ok(control('Báo lỗi mới'));
  control('Báo lỗi mới').props.onPress();
  await h.flush();
  assert.equal(control('Không có lỗi'), undefined);
  assert.equal(control('Xét điều kiện sửa nhanh'), undefined);
  assert.equal(control('Gửi ghi nhận').props.disabled, true);
  for (const [label, value] of [['Chiều dài (mm)', '300'], ['Chiều rộng (mm)', '250'], ['Chiều sâu (mm)', '40']]) {
    const input = h.collectNodes().find(node => node.type === 'InputField' && node.props.label === label);
    assert.ok(input, label);
    input.props.onChangeText(value);
    await h.flush();
  }
  assert.equal(control('Gửi ghi nhận').props.disabled, false);
  control('Gửi ghi nhận').props.onPress();
  await h.flush();
  assert.equal(commands.length, 1);
  assert.equal(commands[0].rowKey, 'new-defect:0');
  assert.equal(commands[0].entries[0].kind, 'OBSERVATION');
  assert.equal(commands[0].entries[0].localDefectId, 'separate-id');
  assert.equal(commands[0].entries[0].verificationTargetId, undefined);
  assert.equal(commands[0].entries[0].round, undefined);
  assert.equal(commands[0].skipFinalize, true);
  control('Về điểm xác minh').props.onPress();
  await h.flush();
  assert.ok(control('Không có lỗi'));
  assert.equal(reads.at(-1), `point:${ANCHOR_1}`);
});

test('[R4 SURVEY] the original workspace opens one saved photo at a time and separates row receipt from trip completion', async () => {
  const h = createCrewUiHarness(async () => { throw Error('Unexpected HTTP in panel mock'); });
  const panel = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  const task = makeR4TaskSummary({ kind: 'SURVEY', state: 'ACCEPTED', actions: ['WORK'] });
  const captures = Array.from({ length: 5 }, (_, index) => ({
    phase: 'before', evidence: { captureOriginId: `photo-${index + 1}`, capture: {
      latitude: 10.7, longitude: 106.6, accuracyMeters: 5, capturedAt: `2026-12-14T09:0${index}:00Z`,
    } },
  }));
  let draft = { clientResultId: 'result-1', localDefectId: 'defect-1', captures };
  const removed = [];
  const submitted = [];
  const reads = [];
  let finishes = 0;
  let finishSubmission;
  const flow = {
    detail: task, missingFileIds: [], progress: null, loading: false, busy: false,
    bundleRecord: { offlineReady: true, round: 1, assignmentId: ASSIGN_A, bundle: {
      task, round: 1, snapshotId: SNAPSHOT_1, defects: [], verificationTargets: [], approvedItems: [], evidenceRefs: [],
      route: { centerline: [], sections: [] },
    } },
    readWorkDraft: async key => key === 'survey:0' ? draft : null,
    readWorkPhotoPreview: async (row, capture) => { reads.push([row, capture]); return 'data:image/jpeg;base64,YQ=='; },
    removeWorkPhoto: async (key, captureOriginId) => {
      removed.push([key, captureOriginId]);
      draft = { ...draft, captures: draft.captures.filter(photo => photo.evidence.captureOriginId !== captureOriginId) };
      return draft;
    },
    submitWorkResult: input => new Promise(resolve => {
      submitted.push(input);
      finishSubmission = () => {
        draft = { ...draft, submission: { entries: input.entries }, terminal: true };
        flow.progress = { taskId: TASK_ID, assignmentId: ASSIGN_A, round: 1, receivedIds: ['result-1'], submitted: false };
        flow.notice = 'Đã gửi kết quả và đối soát tiến độ.';
        resolve(true);
      };
    }),
    finishWork: async () => { finishes++; },
  };
  h.renderComponent(() => panel.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, flowOverride: flow }));
  const byLabel = (label, root) => h.collectNodes(root).find(node => node.props.title === label || node.props.accessibilityLabel === label);
  const press = async label => {
    const control = byLabel(label);
    assert.ok(control, label);
    assert.notEqual(control.props.disabled, true, label);
    control.props.onPress();
    await h.flush();
  };
  const previews = () => h.collectNodes().filter(node => node.type === 'Image');

  await press('Mở chuyến khảo sát');
  assert.equal(byLabel('Mở chuyến khảo sát').props.variant, 'primary');
  assert.match(h.allText(), /Ghi nhận lỗi khảo sát.*Lỗi mới 1/);
  assert.equal(byLabel('Thêm ảnh hiện trường (5/5)').props.disabled, true);
  assert.ok(byLabel('Bỏ ảnh 5'));
  assert.equal(byLabel('Xem ảnh hiện trường 1'), undefined);
  assert.deepEqual(reads, []);
  assert.equal(previews().length, 0);
  await press('Xem ảnh hiện trường');
  assert.equal(previews().length, 1);
  assert.equal(previews()[0].props.accessibilityLabel, 'Ảnh hiện trường 1/5');
  assert.equal(byLabel('Ảnh liền trước').props.disabled, true);
  assert.deepEqual(reads, [['survey:0', 'photo-1']]);
  await press('Ảnh kế tiếp');
  await press('Ảnh kế tiếp');
  assert.equal(previews().length, 1);
  assert.deepEqual(reads, [['survey:0', 'photo-1'], ['survey:0', 'photo-2'], ['survey:0', 'photo-3']]);
  await press('Bỏ ảnh 3');
  assert.deepEqual(removed, [['survey:0', 'photo-3']]);
  assert.equal(previews().length, 0);
  assert.ok(byLabel('Thêm ảnh hiện trường (4/5)'));
  await press('Mở chuyến khảo sát');
  assert.doesNotMatch(h.allText(), /Ghi nhận lỗi khảo sát/);
  await press('Mở chuyến khảo sát');

  await press('Gửi ghi nhận');
  assert.equal(submitted.length, 1);
  assert.deepEqual(Array.from(submitted[0].entries[0].before, photo => photo.captureOriginId), ['photo-1', 'photo-2', 'photo-4', 'photo-5']);
  submitted[0].onProgress({ phase: 'transferring', acknowledgedBytes: 2000, inFlightBytes: 750, totalBytes: 4000, totalPhotos: 4, activePhotos: [2, 3],
    photoProgress: { 'photo-2': { phase: 'transferring', percent: 75 }, 'photo-4': { phase: 'verifying' } } });
  await h.flush();
  assert.match(h.allText(), /Đang tải ảnh lên.*50%/);
  assert.match(h.allText(), /750 B đang truyền, chờ xác nhận/);
  assert.equal(byLabel('Ảnh hiện trường 2')?.props.accessibilityValue?.text, 'Đang tải ảnh, 75%');
  assert.equal(byLabel('Ảnh hiện trường 3')?.props.accessibilityValue?.text, 'Chờ xác nhận');
  assert.equal(byLabel('Ảnh hiện trường 1')?.props.accessibilityValue, undefined);
  assert.equal(byLabel('Xem ảnh hiện trường').props.disabled, true);
  assert.equal(byLabel('Bỏ ảnh 1').props.disabled, true);
  assert.equal(submitted[0].skipFinalize, true);

  finishSubmission();
  await h.flush();
  assert.match(h.allText(), /Đã gửi kết quả và đối soát tiến độ/);
  assert.equal(byLabel('Ảnh hiện trường 2'), undefined);
  assert.doesNotMatch(h.allText(), /Hoàn thành nhiệm vụ|Đã hoàn thành|Đã kết thúc chuyến/);
  assert.equal(finishes, 0);
  await press('Lỗi trước');
  assert.match(h.allText(), /Ảnh hiện trường đã lưu \(4\/5\)/);
  assert.equal(previews().length, 0);
  await press('Xem ảnh hiện trường');
  assert.equal(previews().length, 1);
  assert.equal(previews()[0].props.accessibilityLabel, 'Ảnh hiện trường 1/4');
  assert.deepEqual(reads.at(-1), ['survey:0', 'photo-1']);
  assert.equal(byLabel('Bỏ ảnh 1'), undefined);
  assert.equal(byLabel('Gửi ghi nhận').props.disabled, true);
  await press('Lỗi tiếp theo');
  assert.equal(previews().length, 0);
  await press('Kết thúc chuyến khảo sát');
  assert.equal(finishes, 1);
});

test('[PM12] SURVEY applies M05 measurement rules before queueing a discovery', async () => {
  const h = createCrewUiHarness(async () => { throw Error('Unexpected HTTP in panel mock'); }, CREW_A, { bottomInset: 36 });
  const panel = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  const task = makeR4TaskSummary({ kind: 'SURVEY', state: 'ACCEPTED', actions: ['WORK'] });
  const bundle = {
    task, round: 1, snapshotId: SNAPSHOT_1, defects: [], verificationTargets: [], approvedItems: [], evidenceRefs: [],
    route: { centerline: [], sections: [] },
    policy: { rules: [{ code: 'POTHOLE', mode: 'CONDITIONAL', checkIds: ['SAFE'] }] },
    measurementRules: [
      { code: 'POTHOLE', requiredFields: ['lengthMm', 'widthMm', 'depthMm'], ruleVersion: 1 },
      { code: 'ALLIGATOR_CRACK', requiredFields: ['areaM2'], ruleVersion: 1 },
      { code: 'LONGITUDINAL_CRACK', requiredFields: ['lengthM', 'maxOpeningMm'], ruleVersion: 1 },
      { code: 'REPAIR_PATCH', requiredFields: [], ruleVersion: 1 },
    ],
  };
  const submitted = [];
  const flow = {
    detail: { ...task, defects: [] }, missingFileIds: [], progress: null, loading: false, busy: false,
    bundleRecord: { offlineReady: true, round: 1, assignmentId: ASSIGN_A, bundle },
    readWorkDraft: async (key) => ({ clientResultId: key, localDefectId: `defect-${key}`, captures: [1, 2, 3].map(index => ({
      phase: 'before', evidence: { captureOriginId: `${key}-${index}`, capture: {
        latitude: 10.7, longitude: 106.6, accuracyMeters: 5, capturedAt: `2026-12-14T09:0${index}:00Z`,
      } },
    })) }),
    submitWorkResult: async ({ entries }) => { submitted.push(entries[0]); return true; },
  };
  h.renderComponent(() => panel.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, flowOverride: flow, presentation: 'sheet' }));
  const button = title => h.collectNodes().find(node => node.type === 'Button' && node.props.title === title);
  const field = label => h.collectNodes().find(node => node.type === 'InputField' && node.props.label === label);
  const input = async (label, value) => { field(label).props.onChangeText(value); await h.flush(); };
  const blur = async label => { field(label).props.onBlur(); await h.flush(); };
  const safety = () => h.collectNodes().find(node => node.props.accessibilityRole === 'checkbox' &&
    node.props.accessibilityLabel === 'Đủ điều kiện an toàn để sửa nhanh');
  const select = async label => {
    h.collectNodes().find(node => node.type === 'Pressable' && node.props.accessibilityLabel === label).props.onPress();
    await h.flush();
  };
  button('Mở chuyến khảo sát').props.onPress();
  await h.flush();

  assert.ok(field('Chiều dài (mm)'), 'M05 required inputs are visible before any Fast Track choice');
  assert.equal(field('Chiều dài (mm)').props.error, undefined, 'An untouched measurement starts neutral');
  assert.equal(field('Chiều dài (mm)').props.appearance, 'default', 'SURVEY keeps the reference input style');
  const sheet = h.collectNodes().find(node => node.type === 'View' && node.props.accessibilityViewIsModal);
  assert.equal(sheet.props.style[1].marginBottom, 36, 'The task sheet leaves room for Android navigation');
  assert.equal(button('Gửi ghi nhận').props.disabled, true);
  assert.doesNotMatch(h.allText(), /Kiểm tra các ô số đo trước khi gửi|\bSAFE\b/);
  assert.equal(button('Xét điều kiện sửa nhanh'), undefined);
  assert.equal(safety().props.accessibilityState.checked, false);
  safety().props.onPress();
  await h.flush();
  assert.equal(safety().props.accessibilityState.checked, true);
  safety().props.onPress();
  await h.flush();
  assert.equal(safety().props.accessibilityState.checked, false);
  await blur('Chiều dài (mm)');
  assert.equal(field('Chiều dài (mm)').props.error, 'Bắt buộc nhập.');
  assert.equal(field('Chiều rộng (mm)').props.error, undefined, 'Only the interacted field shows its error');
  button('Gửi ghi nhận').props.onPress();
  await h.flush();
  assert.equal(submitted.length, 0);

  await input('Chiều dài (mm)', '250');
  await input('Chiều rộng (mm)', '300');
  await input('Chiều sâu (mm)', '50');
  assert.match(field('Chiều dài (mm)').props.error, /chiều rộng/);
  assert.equal(button('Gửi ghi nhận').props.disabled, true);
  await input('Chiều dài (mm)', '500');
  assert.equal(button('Gửi ghi nhận').props.disabled, false);
  button('Gửi ghi nhận').props.onPress();
  await h.flush();
  assert.equal(submitted[0].kind, 'OBSERVATION');
  assert.deepEqual(JSON.parse(JSON.stringify(submitted[0].measurements)), { lengthMm: 500, widthMm: 300, depthMm: 50, volumeM3: '0.007500000' });

  await select('Nứt da cá sấu');
  assert.equal(field('Chiều dài vết nứt (m)'), undefined);
  assert.equal(field('Diện tích (m²)').props.error, undefined);
  assert.equal(safety(), undefined, 'No checklist without an applicable pinned rule');
  assert.equal(button('Gửi ghi nhận').props.disabled, true);
  await input('Diện tích (m²)', '1234567890123456789012345678,9');
  assert.equal(field('Diện tích (m²)').props.error, undefined, 'Input is not flagged before first blur');
  await blur('Diện tích (m²)');
  assert.match(field('Diện tích (m²)').props.error, /tối đa 28 chữ số/);
  assert.equal(button('Gửi ghi nhận').props.disabled, true);
  await input('Diện tích (m²)', '2,125');
  button('Gửi ghi nhận').props.onPress();
  await h.flush();
  assert.equal(submitted[1].measurements.areaM2, '2.125');

  await select('Nứt dọc');
  assert.equal(field('Diện tích (m²)'), undefined);
  await input('Chiều dài vết nứt (m)', '1,25');
  await input('Bề rộng khe nứt tối đa (mm)', '0,5');
  button('Gửi ghi nhận').props.onPress();
  await h.flush();
  assert.deepEqual(JSON.parse(JSON.stringify(submitted[2].measurements)), { lengthM: '1.25', maxOpeningMm: '0.5' });

  await select('Vị trí đã vá sửa');
  assert.equal(field('Chiều dài vết nứt (m)'), undefined);
  assert.equal(button('Gửi ghi nhận').props.disabled, false);
  button('Gửi ghi nhận').props.onPress();
  await h.flush();
  assert.equal(submitted[3].measurements, undefined);

  flow.progress = syncProgress({ batches: [{ batchId: 'rejected-measurement', receipts: [{
    ...syncReceipt('earlier-result', 'REJECTED', null, 'validation_error'),
    issues: [
      { section: 'measurements', field: 'lengthMm', reason: 'required' },
      { section: 'measurements', field: 'widthMm', reason: 'required' },
      { section: 'measurements', field: 'depthMm', reason: 'required' },
    ],
  }] }] });
  h.collectNodes().find(node => node.props.accessibilityLabel === 'Nhật ký').props.onPress();
  await h.flush();
  assert.match(h.allText(), /Thiếu số đo: Chiều dài \(mm\), Chiều rộng \(mm\), Chiều sâu \(mm\)/);
});

test('[MOCK][P0.3] SURVEY and NORMAL keep successive new discoveries independent and leave the main task open', async () => {
  for (const kind of ['SURVEY', 'NORMAL']) {
    const h = createCrewUiHarness(async () => { throw new Error('Unexpected HTTP in panel mock'); });
    const panel = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
    const task = makeR4TaskSummary({ kind, state: 'ACCEPTED', actions: ['WORK', 'DOWNLOAD'] });
    const bundle = {
      task, round: 1, snapshotId: SNAPSHOT_1, evidenceRefs: [], defects: [], verificationTargets: [],
      approvedItems: kind === 'NORMAL' ? [{ defectId: 'defect-a', method: 'planned', checkIds: [] }] : [],
      route: { centerline: [[106.599, 10.7], [106.601, 10.7]], sections: [{
        sectionId: 's1', fromM: 0, toM: 500, widthM: 5, warrantyEndsAt: '2026-12-20T00:00:00Z',
      }] },
      policy: { revisionId: REV_V1, effectiveAt: '2026-12-12T00:00:00Z', methods: [], rules: [{
        code: 'POTHOLE', mode: 'CONDITIONAL', maxLengthMm: 500, maxWidthMm: 500, maxDepthMm: 100,
        maxVolumeM3: '0.025000000', checkIds: ['SAFE'],
      }] },
      fastTrackWindows: [{ sectionId: 's1', startBefore: '2026-12-18T00:00:00Z' }],
    };
    let repair;
    function draft(key) {
      if (key === 'repair:defect-a') return null;
      const before = [1, 2, 3].map((index) => ({ phase: 'before', evidence: {
        fileId: '', captureOriginId: `${key}-before-${index}`,
        capture: { latitude: 10.7, longitude: 106.6, accuracyMeters: 5, capturedAt: `2026-12-14T09:0${index}:00Z` },
      } }));
      const rowRepair = key.endsWith(':0') ? repair : undefined;
      const after = rowRepair?.completedAt ? [1, 2, 3].map((index) => ({ phase: 'after', evidence: {
        fileId: '', captureOriginId: `${key}-after-${index}`, capturedAt: `2026-12-14T09:2${index}:00Z`,
      } })) : [];
      return { localDefectId: `defect-${key}`, clientResultId: `result-${key}`, captures: [...before, ...after], repair: rowRepair };
    }

    const submitted = [];
    let finishFirstSubmission;
    const flow = {
      detail: { ...task, defects: [] }, missingFileIds: [], progress: null, loading: false, busy: false, error: null, notice: null,
      bundleRecord: { offlineReady: true, round: 1, assignmentId: ASSIGN_A, bundle },
      readWorkDraft: async (key) => draft(key),
      readWorkPhotoPreview: async () => 'data:image/jpeg;base64,MOCK',
      removeWorkPhoto: async () => assert.fail('This regression does not discard evidence'),
      confirmBeforePhotos: async (key, mode) => {
        repair = { mode, beforeCaptureIds: draft(key).captures.map(({ evidence }) => evidence.captureOriginId) };
        return draft(key);
      },
      completeRepair: async (key) => {
        repair = { ...repair, completedAt: '2026-12-14T09:10:00Z' };
        return draft(key);
      },
      submitWorkResult: (args) => {
        submitted.push(args);
        return submitted.length === 1
          ? new Promise(resolve => { finishFirstSubmission = () => resolve(true); })
          : Promise.resolve(true);
      },
    };
    h.renderComponent(() => panel.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, flowOverride: flow, presentation: 'sheet' }));
    const button = (title) => h.collectNodes().find((node) => node.type === 'Button' && node.props.title === title);
    button(kind === 'NORMAL' ? 'Xem gói sửa chữa' : 'Mở chuyến khảo sát').props.onPress();
    await h.flush();
    if (kind === 'NORMAL') {
      h.collectNodes().find((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'Ghi nhận lỗi mới').props.onPress();
      await h.flush();
    }
    button('Đo và kiểm tra sửa nhanh').props.onPress();
    await h.flush();
    for (const [label, value] of [['Chiều dài (mm)', '300'], ['Chiều rộng (mm)', '200'], ['Chiều sâu (mm)', '30']]) {
      const field = h.collectNodes().find((node) => node.type === 'InputField' && node.props.label === label);
      assert.equal(field.props.value, '');
      field.props.onChangeText(value);
      await h.flush();
    }
    assert.equal(button('Chuyển sang Sửa nhanh tại chỗ'), undefined, 'Unchecked safety never grants Fast Track');
    h.collectNodes().find((node) => node.props.accessibilityRole === 'checkbox').props.onPress();
    await h.flush();
    button('Chuyển sang Sửa nhanh tại chỗ').props.onPress();
    await h.flush();
    button('Xác nhận ảnh trước sửa').props.onPress();
    await h.flush();
    assert.equal(button(kind === 'SURVEY' ? 'Thêm ảnh sau sửa (0/5)' : 'Chụp thêm ảnh sau sửa'), undefined);
    const photoControl = label => h.collectNodes().find(node => node.props.accessibilityLabel === label);
    if (kind === 'NORMAL') {
      photoControl('Xem ảnh trước sửa 1').props.onPress();
      await h.flush();
      assert.equal(button('Bỏ ảnh này'), undefined);
      button('Đóng ảnh').props.onPress();
      await h.flush();
    }
    button('Đánh dấu đã sửa xong').props.onPress();
    await h.flush();
    if (kind === 'NORMAL') {
      assert.equal(h.collectNodes().filter(node => node.props.testID === 'crew-work-photo-grid').length, 2);
      photoControl('Xem ảnh sau sửa 1').props.onPress();
      await h.flush();
      assert.ok(button('Bỏ ảnh này'));
      button('Đóng ảnh').props.onPress();
      await h.flush();
    }
    button('Gửi ghi nhận').props.onPress();
    await h.flush();
    assert.equal(submitted[0].entries[0].kind, 'FAST_TRACK');
    assert.equal(submitted[0].entries[0].measurements.volumeM3, '0.001800000');
    assert.equal(submitted[0].entries[0].after.every((photo) => !photo.capture), true);
    assert.equal(submitted[0].skipFinalize, true);
    const { before, after } = submitted[0].entries[0];
    submitted[0].onProgress({ phase: 'transferring', acknowledgedBytes: 0, inFlightBytes: 77, totalBytes: 600,
      totalPhotos: 6, activePhotos: [2, 4], photoProgress: {
        [before[1].captureOriginId]: { phase: 'transferring', percent: 34 },
        [after[0].captureOriginId]: { phase: 'transferring', percent: 43 },
      } });
    await h.flush();
    const photoLabelPrefix = kind === 'SURVEY' ? 'Ảnh' : 'Xem ảnh';
    assert.equal(photoControl(photoLabelPrefix + ' trước sửa 2')?.props.accessibilityValue?.text, 'Đang tải ảnh, 34%');
    assert.equal(photoControl(photoLabelPrefix + ' sau sửa 1')?.props.accessibilityValue?.text, 'Đang tải ảnh, 43%');
    assert.equal(photoControl(photoLabelPrefix + ' trước sửa 1')?.props.accessibilityValue, undefined);
    finishFirstSubmission();
    await h.flush();
    button('Gửi ghi nhận').props.onPress();
    await h.flush();
    assert.equal(submitted[1].entries[0].kind, 'OBSERVATION');
    assert.equal(submitted[1].entries[0].after, undefined);
    assert.notEqual(submitted[0].rowKey, submitted[1].rowKey);
    assert.notEqual(submitted[0].entries[0].localDefectId, submitted[1].entries[0].localDefectId);
    assert.equal(submitted[1].skipFinalize, true);
  }
});

test('[R4 MEASURE] uses the assigned defect and pinned measurements without revealing a legacy code UUID', async () => {
  const h = createCrewUiHarness(() => assert.fail('Unexpected HTTP in panel mock'));
  const panel = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  const task = makeR4TaskSummary({ kind: 'MEASURE', state: 'ACCEPTED', actions: ['WORK'] });
  const defect = { defectId: ANCHOR_1, defectCode: REF_FILE_1, code: 'ALLIGATOR_CRACK' };
  const bundle = { task, round: 1, snapshotId: SNAPSHOT_1, defects: [defect],
    evidenceRefs: [], route: { sections: [] }, policy: { rules: [] },
    measurementRules: [{ code: defect.code, requiredFields: ['areaM2'], ruleVersion: 1 }] };
  const captures = [1, 2, 3].map(index => ({
    phase: 'before', evidence: { captureOriginId: `measurement-${index}`, capture: {
      latitude: 10.7, longitude: 106.6, accuracyMeters: 5, capturedAt: `2026-12-14T09:0${index}:00Z`,
    } },
  }));
  let submitted;
  let finishSubmission;
  const flow = {
    detail: task, missingFileIds: [], loading: false, busy: false,
    bundleRecord: { offlineReady: true, assignmentId: ASSIGN_A, round: 1, bundle },
    readWorkDraft: async () => ({ clientResultId: 'measurement-result', captures }),
    readWorkPhotoPreview: async () => 'data:image/jpeg;base64,YQ==',
    submitWorkResult: args => new Promise(resolve => {
      submitted = args;
      finishSubmission = () => resolve(true);
    }),
  };
  h.renderComponent(() => panel.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, flowOverride: flow, presentation: 'sheet' }));
  const button = title => h.collectNodes().find(node => node.type === 'Button' && node.props.title === title);
  button('Đo tại hiện trường').props.onPress();
  await h.flush();
  assert.equal(button('Đo tại hiện trường'), undefined);
  assert.ok(button('Về thông tin nhiệm vụ'));
  assert.doesNotMatch(h.allText(), new RegExp(REF_FILE_1));
  const assigned = h.collectNodes().find(node => node.type === 'Pressable' && node.props.accessibilityLabel?.endsWith(' · Lỗi 1'));
  assigned.props.onPress();
  await h.flush();
  assert.equal(button('Gửi hồ sơ').props.disabled, true);
  const area = h.collectNodes().find(node => node.type === 'InputField' && node.props.label === 'Diện tích (m²)');
  area.props.onChangeText('2,125');
  await h.flush();
  assert.equal(button('Gửi hồ sơ').props.disabled, false);
  button('Gửi hồ sơ').props.onPress();
  await h.flush();
  assert.equal(submitted.rowKey, `defect:${ANCHOR_1}`);
  assert.equal(submitted.entries[0].kind, 'OBSERVATION');
  assert.equal(submitted.entries[0].defectId, ANCHOR_1);
  assert.equal(submitted.entries[0].measurements.areaM2, '2.125');
  submitted.onProgress({ phase: 'transferring', acknowledgedBytes: 0, inFlightBytes: 25, totalBytes: 300,
    totalPhotos: 3, activePhotos: [2], photoProgress: { 'measurement-2': { phase: 'transferring', percent: 25 } } });
  await h.flush();
  const measureTile = index => h.collectNodes().find(node => node.props.accessibilityLabel === `Xem ảnh hiện trường ${index}`);
  assert.equal(measureTile(2)?.props.accessibilityValue?.text, 'Đang tải ảnh, 25%');
  assert.equal(measureTile(1)?.props.accessibilityValue, undefined);
  finishSubmission();
  await h.flush();
  assert.equal(measureTile(2)?.props.accessibilityValue, undefined);
});

test('[MOCK][M03] the Crew screen reconciles acceptance even if the device is unavailable for bundle recovery', async () => {
  const taskUrl = `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}`;
  let state = 'OFFERED';
  let deviceChecks = 0;
  const logs = [];
  const h = createCrewUiHarness(async (config) => {
    assert.equal(config.method, 'get');
    assert.equal(config.url, taskUrl);
    return ok(config, { ...makeR4TaskSummary({ state, endsAt: '2020-01-01T00:00:00Z',
      actions: state === 'OFFERED' ? ['ACCEPT'] : ['DOWNLOAD'] }), defects: [] });
  }, CREW_A, { globals: { navigator: { onLine: true }, __DEV__: false, console: { info: (...args) => logs.push(args) } } });
  const panel = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx', {
    '../api/crewOfflineDevice': {
      inspectOfflineDevice: async () => {
        assert.equal(state, 'ACCEPTED', 'Reconcile M02 before resolving the device');
        deviceChecks += 1;
        throw new Error('offline_device_invalid_or_revoked');
      },
    },
  });
  h.renderComponent(() => panel.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet' }));
  await h.flush();
  const accept = h.collectNodes().find((node) => node.type === 'Button' && node.props.title === 'Nhận nhiệm vụ');
  assert.equal(accept?.props.disabled, false);
  state = 'ACCEPTED';
  accept.props.onPress();
  await h.flush();
  assert.match(h.allText(), /Đã nhận nhiệm vụ. Mở lại gói dữ liệu để tải phần còn thiếu/);
  assert.equal(deviceChecks, 1);
  assert.ok(h.httpCalls.length >= 2);
  assert.ok(h.httpCalls.every(({ method, url }) => method === 'GET' && url === taskUrl));
  assert.ok(!logs.some(([label]) => label === '[Crew accept timing]'), 'production never reports acceptance timing');
});

test('[M03 timing] summarizes one Crew acceptance for three serial references and reports failures without identifiers', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('CREATE TABLE local_draft (id TEXT PRIMARY KEY, kind TEXT, payload TEXT, created_at TEXT, updated_at TEXT)');
  const port = {
    getFirstAsync: async (sql, ...args) => db.prepare(sql).get(...args) ?? null,
    runAsync: async (sql, ...args) => db.prepare(sql).run(...args),
  };
  const sizes = [5177739, 4194304, 3145728];
  const evidenceRefs = sizes.map((_, i) => ({ fileId: `70000000-0000-4000-8000-00000000009${i + 1}` }));
  const ciphertext = sizes.map((size, i) => new Uint8Array(size).fill(i));
  const taskUrl = `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}`;
  const offer = makeR4TaskSummary();
  const task = makeR4TaskSummary({ state: 'ACCEPTED', version: 'AAAAAAAAAAI=', actions: ['DOWNLOAD'] });
  const bundle = { task, round: 1, evidenceRefs };
  const logs = [];
  const disk = new Map();
  const timeline = [];
  const bytesHash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
  let accepted = false;
  let failRead = true;
  let inFlight = 0;
  let peakInFlight = 0;
  const h = createCrewUiHarness(async config => {
    if (config.url === taskUrl) return ok(config, { ...(accepted ? task : offer), defects: [] });
    if (config.url === taskUrl + '/bundle') return accepted
      ? ok(config, bundle)
      : ok(config, { task: offer, preparationToken: 'private-ticket', evidenceRefs }, 200, '"AAAAAAAAAAE="');
    if (config.url === taskUrl + '/accept') {
      const saved = JSON.parse(db.prepare("SELECT payload FROM local_draft WHERE kind = 'crew-r4-accept'").get().payload);
      assert.equal(saved.dispatchStarted, true);
      assert.deepEqual(saved.request, JSON.parse(config.data));
      assert.deepEqual(saved.request.preparedFiles.map(file => file.sha256), ciphertext.map(bytesHash));
      accepted = true;
      return ok(config, { ...task, activationKey: 'private-activation-key' });
    }
    for (const [i, { fileId }] of evidenceRefs.entries()) {
      const url = taskUrl + '/evidence/' + fileId;
      const content = url + '/content?proof=private-proof';
      if (config.url === url) {
        if (!accepted) timeline.push(`meta:${i}`);
        return ok(config, { contentUrl: '/api/v1' + content, checksumSha256: bytesHash(ciphertext[i]),
          expiresAt: '2099-01-01T00:00:00Z', mediaType: 'image/jpeg' });
      }
      if (config.url === content) {
        timeline.push(`content:${i}`);
        peakInFlight = Math.max(peakInFlight, ++inFlight);
        await new Promise(resolve => setImmediate(resolve));
        inFlight--;
        return { ...ok(config, ciphertext[i].buffer), headers: { 'X-Crew-Receipt': 'private-receipt' } };
      }
    }
    assert.fail('Unexpected accept operation');
  }, CREW_A, { globals: { __DEV__: true, performance, console: { info: (...args) => logs.push(args) } },
    expoCryptoMock: { CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
      digest: async (_algorithm, bytes) => Uint8Array.from(crypto.createHash('sha256').update(bytes).digest()).buffer },
  });
  const { useCrewR4TaskFlow } = h.loadTs('src/hooks/useCrewR4TaskFlow.ts', {
    '../api/crewOfflineDevice': {
      inspectOfflineDevice: async () => ({ deviceId: DEVICE_ID, capability: { available: true, keysetStatus: 'READY' } }),
      saveCrewR4BundleSource: async () => {},
    },
    '../api/crewOfflineJournal': { openOfflineJournal: async identity => ({
      list: async () => [{ projectId: PROJECT_ID, identity, proof: { kind: 'enrollment' }, phase: 'RECONCILED',
        receipt: { id: 'private-registration' } }],
    }) },
    '../api/crewOfflineWorkflow': {
      requireOfflineNativeAcceptance: async () => {},
      readOfflineResource: async () => ({ deviceId: DEVICE_ID, id: 'private-registration' }),
      validateDevice: () => {},
    },
    '../api/crewTaskR4BundleStore': {
      buildCrewR4AccountScope: () => 'private-scope',
      openDefaultCrewR4SqlitePort: async () => port,
      readCrewR4OfflineBundle: async () => null,
      recordCrewR4BundleAuthority: async () => 'PERSISTED',
      sha256BytesStrict: async bytes => bytesHash(bytes),
      openCrewR4PreparationFiles: async () => ({
        write: async (id, bytes) => {
          timeline.push(`write:${evidenceRefs.findIndex(file => file.fileId === id)}`);
          disk.set(id, bytes);
        },
        read: async id => {
          if (failRead) throw Error('private-error-file-path');
          return disk.get(id);
        },
      }),
      decryptCrewR4PreparedEvidence: async bytes => bytes,
      createDefaultCrewR4LocalFileWriter: () => () => assert.fail('Bundle writing is stubbed in this hook test'),
      saveAndPrepareCrewR4Bundle: async (_port, _scope, _bundle, _etag, deps) => {
        for (const { fileId } of evidenceRefs) {
          const meta = await deps.fetchEvidenceMeta(PROJECT_ID, TASK_ID, fileId);
          const bytes = await deps.readPreparedEvidence(fileId);
          assert.equal(await deps.sha256Bytes(bytes), meta.checksumSha256);
        }
        return { offlineReady: true };
      },
    },
  });
  let flow;
  h.renderComponent(() => { flow = useCrewR4TaskFlow(PROJECT_ID, TASK_ID); return null; });
  await h.flush();
  const samples = () => logs.filter(([label]) => label === '[Crew accept timing]').map(([, value]) => JSON.parse(value));
  await flow.accept();
  await h.flush();
  assert.equal(samples().length, 1, 'one summary even when local verification aborts M03');
  assert.equal(accepted, false);
  assert.ok(samples()[0].steps.some(step => step.stage === 'cipherReadback' && step.failed),
    JSON.stringify(samples()[0].steps));
  assert.equal(samples()[0].counts.M03, undefined);
  assert.equal(samples()[0].failedStage, 'acceptCommand');
  assert.deepEqual(timeline, [0, 1, 2].flatMap(i => [`meta:${i}`, `content:${i}`, `write:${i}`]));

  failRead = false;
  await flow.accept();
  await h.flush();
  const [, retry] = samples();
  assert.equal(samples().length, 2);
  assert.equal(accepted, true);
  assert.equal(peakInFlight, 1);
  for (const stage of ['cipherReadback', 'cipherReadbackHash', 'M06AcceptedMetadata', 'activationRead', 'activationDecrypt']) {
    assert.equal(retry.counts[stage], 3, stage);
  }
  for (const stage of ['M02Preflight', 'M03', 'M05Accepted', 'M02Readback']) assert.equal(retry.counts[stage], 1, stage);
  assert.equal(retry.counts.M06Content, undefined, 'verified stored ciphertext avoids downloading again on retry');
  assert.ok(retry.bundleReadyMs >= retry.acceptedMs && retry.totalMs >= retry.bundleReadyMs);
  assert.deepEqual(samples()[0].steps.filter(step => step.stage === 'M06Content').map(({ file, bytes }) => [file, bytes]),
    sizes.map((size, i) => [i + 1, size]));
  assert.ok(samples().every(sample => sample.steps.every(step => Number.isFinite(step.elapsedMs) && step.elapsedMs >= 0)));
  assert.doesNotMatch(JSON.stringify(samples()), /private-|https?:|\/projects\/|70000000|handoff/i);
  if (process.env.ROADGUARD_FIELD_TIMING === '1') t.diagnostic(JSON.stringify({ peakInFlight, samples: samples() }));
});

test('[MOCK][P0.3] NORMAL can close from a reopened workspace only after pending rows sync', async (t) => {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec('CREATE TABLE local_draft (id TEXT PRIMARY KEY, kind TEXT, payload TEXT, created_at TEXT, updated_at TEXT)');
  const sqlitePort = {
    getFirstAsync: async (sql, ...args) => sqlite.prepare(sql).get(...args),
    runAsync: async (sql, ...args) => sqlite.prepare(sql).run(...args),
  };
  const task = makeR4TaskSummary({ kind: 'NORMAL', state: 'ACCEPTED', actions: ['WORK'] });
  const taskUrl = `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}`;
  const round = 2;
  const progressVersion = 'AAAAAAAAAAI=';
  const finishedAt = '2026-12-15T07:23:00Z';
  let localDrafts = [{ clientResultId: 'local-discovery', captures: [{}], terminal: false }];
  let progressRound = 1;
  let done = false;
  let hideWorkOnRefresh = false;
  const h = createCrewUiHarness(async (config) => {
    if (config.url === taskUrl) return ok(config, {
      ...task, defects: [], ...(hideWorkOnRefresh ? { state: 'SUBMITTED', actions: [] } : {}),
    }, 200, `"${task.version}"`);
    if (config.url === `${taskUrl}/progress`) return ok(config, {
      taskId: TASK_ID, assignmentId: ASSIGN_A, round: progressRound, submitted: done,
      pendingDefectIds: [], pendingVerificationTargetIds: [], requiredResultIds: ['repair-result'],
      receivedIds: ['discovery-result', 'repair-result'], version: progressVersion, routeReleased: false,
      history: [
        { resultId: 'repair-result', timing: { finishedAt } },
        { resultId: 'discovery-result', timing: { finishedAt: '2026-12-15T08:23:00Z' } },
      ],
    }, 200, `"${progressVersion}"`);
    if (config.url === `${taskUrl}/submit-normal`) {
      done = true;
      throw Error('network_timeout_after_submit');
    }
    throw Error(`Unexpected HTTP ${config.method} ${config.url}`);
  });
  const bundle = {
    task, snapshotId: SNAPSHOT_1, round, defects: [], approvedItems: [], verificationTargets: [],
    evidenceRefs: [], route: { sections: [] }, policy: { rules: [] },
  };
  const record = { assignmentId: ASSIGN_A, offlineReady: true, readinessStatus: 'OFFLINE_READY', round, bundle };
  const panel = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx', {
    '../api/crewTaskR4BundleStore': {
      buildCrewR4AccountScope: () => 'mock-scope', openDefaultCrewR4SqlitePort: async () => sqlitePort,
      readCrewR4OfflineBundle: async () => record,
      recordCrewR4BundleAuthority: async () => 'PERSISTED',
    },
    './crewTaskR4BundleStore': { openDefaultCrewR4SqlitePort: async () => sqlitePort },
    '../api/crewR4WorkDraft': {
      listCrewR4WorkDrafts: async () => localDrafts,
      listCrewR4WorkDraftRows: async () => localDrafts.map((draft) => ({ rowKey: 'local-discovery', draft })),
      readCrewR4WorkDraft: async () => null,
      recoverCrewR4WorkDraft: async () => null,
    },
  });
  h.renderComponent(() => panel.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet' }));
  await h.flush();
  const button = (title) => h.collectNodes().find((node) => node.type === 'Button' && node.props.title === title);
  button('Xem gói sửa chữa').props.onPress();
  await h.flush();
  const submitRound = () => button('Nộp kết quả sửa chữa').props.onPress();

  const writes = () => h.httpCalls.filter((call) => call.method === 'POST');
  const reads = () => h.httpCalls.filter((call) => call.url.endsWith('/progress'));
  submitRound();
  await h.flush();
  assert.equal(reads().length, 0);
  assert.equal(writes().length, 0);

  localDrafts = [{ ...localDrafts[0], terminal: true }];
  submitRound();
  await h.flush();
  assert.equal(reads().length, 1);
  assert.equal(writes().length, 0, 'Never close from mismatched readback');

  progressRound = round;
  submitRound();
  await h.flush();
  assert.deepEqual(reads()[1].params, { assignmentId: ASSIGN_A, round });
  assert.deepEqual(reads()[2].params, { assignmentId: ASSIGN_A, round });
  assert.equal(writes().length, 1);
  assert.equal(sqlite.prepare('SELECT count(*) AS count FROM local_draft').get().count, 1);
  assert.equal(writes()[0].ifMatch, `"${progressVersion}"`);
  assert.deepEqual(writes()[0].body, { assignmentId: ASSIGN_A, round, resultIds: ['repair-result'], lateReason: null, finishedAt: new Date(finishedAt).toISOString() });

  hideWorkOnRefresh = true;
  submitRound();
  await h.flush();
  assert.ok(reads().slice(2).every(({ params }) => params.round === round && params.assignmentId === ASSIGN_A));
  assert.equal(writes().length, 1, 'M08 reconciles a lost response before attempting another M10');
  assert.match(h.allText(), /Đã nộp kết quả sửa chữa/);
});

test('[MOCK][P0.3] Crew keeps editable row fields through sheet close and isolates them by point', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE local_draft (id TEXT PRIMARY KEY, kind TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)');
  const sqlitePort = {
    getFirstAsync: async (sql, ...params) => db.prepare(sql).get(...params) ?? null,
    runAsync: async (sql, ...params) => db.prepare(sql).run(...params),
  };
  const task = makeR4TaskSummary({ kind: 'FIELD', state: 'ACCEPTED', actions: ['WORK'] });
  const bundle = {
    task, round: 1, snapshotId: SNAPSHOT_1, evidenceRefs: [], defects: [], approvedItems: [],
    verificationTargets: [{ pointId: 'one', note: 'Điểm một' }, { pointId: 'two', note: 'Điểm hai' }],
    route: { sections: [] }, policy: { rules: [] },
  };
  const identity = { actor: CREW_A, role: 'REPAIR_CREW', environment: 'http://mock.local/api/v1', scope: JSON.stringify([CREW_A, 'sid-1']), partition: `part-${CREW_A}` };
  const setup = async (onClose) => {
    const h = createCrewUiHarness(async () => { throw Error('No HTTP'); }, CREW_A, { sqlitePort });
    const panel = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
    const storage = h.loadTs('src/api/crewR4WorkDraft.ts');
    const flow = {
      detail: { ...task, defects: [] }, missingFileIds: [], progress: null, loading: false, busy: false, error: null, notice: null,
      bundleRecord: { offlineReady: true, round: 1, assignmentId: ASSIGN_A, bundle },
      readWorkDraft: async () => null,
      readWorkFields: async (key) => storage.readCrewR4WorkFields(identity, bundle, key),
      saveWorkFields: async (key, fields) => storage.writeCrewR4WorkFields(identity, bundle, key, fields),
    };
    h.renderComponent(() => panel.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, flowOverride: flow, presentation: 'sheet', onClose }));
    h.collectNodes().find((node) => node.type === 'Button' && node.props.title === 'Xác minh điểm').props.onPress();
    await h.flush();
    return {
      ...h,
      button: (label) => h.collectNodes().find((node) => node.type === 'Pressable' && node.props.accessibilityLabel === label),
      note: () => h.collectNodes().find((node) => node.type === 'InputField' && node.props.label === 'Ghi chú hiện trường'),
    };
  };
  try {
    let closed = false;
    const first = await setup(() => { closed = true; });
    first.button('Điểm một').props.onPress();
    await first.flush();
    first.note().props.onChangeText('cần kiểm tra đoạn giữa');
    first.button('Không có lỗi').props.onPress();
    first.button('Đóng chi tiết nhiệm vụ').props.onPress();
    await first.flush();
    assert.equal(closed, true);

    const reopened = await setup();
    reopened.button('Điểm hai').props.onPress();
    await reopened.flush();
    assert.equal(reopened.note().props.value, '');
    reopened.button('Điểm một').props.onPress();
    await reopened.flush();
    assert.equal(reopened.note().props.value, 'cần kiểm tra đoạn giữa');
    assert.equal(reopened.button('Không có lỗi').props.accessibilityState.checked, true);
  } finally {
    db.close();
  }
});

test('[MOCK][M07/M08] persists verified request before dispatch and reconciles before reopening any photo', async () => {
  const taskUrl = `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}`;
  const entry = verificationSyncEntry('P1');
  let submission = { batchId: 'A', entries: [entry], lateReason: null };
  const events = [];
  let available = false;
  let receipt;
  const h = createCrewUiHarness(async (config) => {
    if (config.url === `${taskUrl}/result-batches`) {
      events.push('M07');
      const body = JSON.parse(config.data);
      assert.deepEqual(submission.attempts[0].request, body);
      assert.equal(submission.attempts[0].idempotencyKey, config.headers.get('Idempotency-Key'));
      receipt = syncReceipt(entry.clientResultId, 'ACCEPTED', 'result-P1');
      throw Error('lost M07 response');
    }
    if (config.url === `${taskUrl}/progress`) {
      events.push('M08');
      if (!available) throw Error('M08 unreachable');
      return ok(config, syncProgress({ receivedIds: ['result-P1'], batches: [{ batchId: 'A', receipts: [receipt] }] }));
    }
    throw Error(`Unexpected ${config.method} ${config.url}`);
  });
  const { syncAndSubmitCrewTaskR4 } = h.loadTs('src/hooks/useCrewR4TaskFlow.ts');
  const submit = (resolvePhoto) => syncAndSubmitCrewTaskR4({
    bundle: syncFieldBundle(), verifiedDeviceId: DEVICE_ID, entries: submission.entries, batchId: 'A', idempotencyKey: 'A-key',
    skipFinalize: true, resolvePhoto,
    journal: { submission, save: async (next) => { submission = JSON.parse(JSON.stringify(next)); } },
  });
  await assert.rejects(submit(async (_row, photo) => {
    events.push('photo');
    return { ...photo, fileId: `verified-${photo.captureOriginId}`, fileVersion: 'v1' };
  }), /(M08 unreachable|lost M07 response)/);
  assert.deepEqual(events, ['photo', 'photo', 'photo', 'M07', 'M08']);
  await assert.rejects(submit(async () => assert.fail('M08 must run before any photo access')), /M08 unreachable/);
  available = true;
  const reconciled = await submit(async () => assert.fail('An accepted row needs no local photo'));
  assert.deepEqual(events, ['photo', 'photo', 'photo', 'M07', 'M08', 'M08', 'M08']);
  assert.equal(reconciled.progress.receivedIds[0], 'result-P1');
  assert.equal(submission.receipts[0].status, 'ACCEPTED');
});

test('[MOCK][M07/M08] retries only restored rows, replays ambiguous C exactly, preserves a rejection', async () => {
  const taskUrl = `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}`;
  const entries = ['P1', 'P2', 'P3'].map(verificationSyncEntry);
  let submission = { batchId: 'A', lateReason: null, entries };
  let readiness = 'v1';
  const stored = new Map();
  const sends = [];
  const h = createCrewUiHarness(async (config) => {
    if (config.url === `${taskUrl}/result-batches`) {
      const body = JSON.parse(config.data);
      sends.push({ body, key: config.headers.get('Idempotency-Key') });
      if (sends.length === 3) throw Error('lost before C receipt');
      const receipts = body.entries.map(({ clientResultId }) => {
        if (clientResultId === 'client-P3') return syncReceipt(clientResultId, 'REJECTED', null, 'gps_invalid');
        if (clientResultId === 'client-P2' && sends.length < 4) return syncReceipt(clientResultId, 'RETRY', null, 'file_not_ready');
        return syncReceipt(clientResultId, 'ACCEPTED', `result-${clientResultId}`);
      });
      stored.set(body.batchId, receipts);
      return ok(config, { batchId: body.batchId, receipts, normalReviewReady: false, routeReleased: false });
    }
    if (config.url === `${taskUrl}/progress`) {
      const batches = [...stored].filter(([batchId]) => !config.params.batchId || config.params.batchId === batchId)
        .map(([batchId, receipts]) => ({ batchId, receipts }));
      const receivedIds = [...stored.values()].flat().filter((r) => r.status === 'ACCEPTED').map((r) => r.resultId);
      return ok(config, syncProgress({ receivedIds, batches }));
    }
    throw Error(`Unexpected ${config.method} ${config.url}`);
  });
  const { syncAndSubmitCrewTaskR4 } = h.loadTs('src/hooks/useCrewR4TaskFlow.ts');
  const submit = (resolvePhoto = async () => assert.fail('Retry must preserve original verified evidence')) => syncAndSubmitCrewTaskR4({
    bundle: syncFieldBundle(), verifiedDeviceId: DEVICE_ID, entries, batchId: 'A', idempotencyKey: 'A-key',
    skipFinalize: true, resolvePhoto, readRetryFileVersion: async () => readiness,
    journal: { submission, save: async (next) => { submission = JSON.parse(JSON.stringify(next)); } },
  });
  await assert.rejects(submit(async (_row, photo) => ({ ...photo, fileId: `verified-${photo.captureOriginId}`, fileVersion: 'v1' })), /gps_invalid/);
  assert.equal(sends.length, 1);
  assert.deepEqual(submission.receipts.map((r) => r.status), ['ACCEPTED', 'RETRY', 'REJECTED']);
  await assert.rejects(submit(), /gps_invalid/);
  assert.equal(sends.length, 1, 'The same file versions do not resolve file_not_ready');
  readiness = 'v2';
  await assert.rejects(submit(), /gps_invalid/);
  assert.equal(sends.length, 2);
  readiness = 'v3';
  await assert.rejects(submit(), /lost before C receipt/);
  await assert.rejects(submit(), /gps_invalid/);
  assert.equal(sends.length, 4);
  assert.deepEqual(sends[2], sends[3], 'C replays with identical content and key');
  assert.notEqual(sends[0].key, sends[1].key);
  assert.notEqual(sends[1].key, sends[2].key);
  assert.deepEqual(sends[2].body.entries, [sends[0].body.entries[1]]);
  assert.equal(submission.receipts.find((r) => r.clientResultId === 'client-P2').status, 'ACCEPTED');
});

test('[MOCK][M08] legacy FIELD recovery subtracts only accepted results tied to each target', () => {
  const h = createCrewUiHarness(() => assert.fail('FIELD readback operates on scoped M08 data'));
  const { withCrewFieldProgress, readCrewR4DraftReceipts } = h.loadTs('src/api/crewR4SubmissionJournal.ts');
  const bundle = syncFieldBundle();
  const accepted = syncReceipt('client-P1', 'ACCEPTED', 'result-P1');
  const pending = withCrewFieldProgress(bundle, syncProgress({
    receivedIds: ['result-P1', 'unrelated-result'],
    batches: [{ batchId: 'A', receipts: [accepted] }],
  }), [{ clientResultId: 'client-P1', submission: { batchId: 'A', entries: [verificationSyncEntry('P1')] } }]);
  assert.deepEqual([...pending.pendingVerificationTargetIds], ['P2']);
  const unproven = withCrewFieldProgress(bundle, syncProgress({
    receivedIds: ['different-result'], batches: [{ batchId: 'A', receipts: [accepted] }],
  }), [{ clientResultId: 'client-P1', submission: { batchId: 'A', entries: [verificationSyncEntry('P1')] } }]);
  assert.deepEqual([...unproven.pendingVerificationTargetIds], ['P1', 'P2']);
  const conflicting = syncReceipt('client-P1', 'ACCEPTED', 'different-result');
  const prior = { batchId: 'A', entries: [verificationSyncEntry('P1')], receipts: [accepted] };
  const readback = syncProgress({
    receivedIds: ['different-result'], batches: [{ batchId: 'A', receipts: [conflicting] }],
  });
  assert.equal(readCrewR4DraftReceipts(prior, readback)[0].resultId, 'result-P1');
  assert.throws(() => readCrewR4DraftReceipts(prior, {
    ...readback, batches: [...readback.batches, { batchId: 'A', receipts: [accepted] }],
  }), /crew_results_pending/);
  const corrected = withCrewFieldProgress(bundle, syncProgress({ pendingVerificationTargetIds: ['P1'] }), []);
  assert.deepEqual([...corrected.pendingVerificationTargetIds], ['P1']);
});

test('[MOCK][M08/M09] recovers finalization across reopen with a durable exact request and no M07', async () => {
  const taskUrl = `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}`;
  const writes = [];
  const drafts = ['P1', 'P2'].map((point) => ({
    terminal: true,
    submission: { entries: [verificationSyncEntry(point)], receipts: [syncReceipt(`client-${point}`, 'ACCEPTED', `result-${point}`)] },
  }));
  let finalSnapshot;
  let finished = false;
  let currentTargets = ['P2'];
  let progressVersion = 'AAAAAAAAAAI=';
  const h = createCrewUiHarness(async (config) => {
    if (config.url === `${taskUrl}/progress`) return ok(config, syncProgress({
      receivedIds: ['result-P1', 'result-P2'], pendingVerificationTargetIds: currentTargets,
      version: progressVersion, submitted: finished, routeReleased: finished,
    }), 200, `"${progressVersion}"`);
    if (config.url === `${taskUrl}/complete`) {
      const actual = { body: JSON.parse(config.data), ifMatch: config.headers.get('If-Match'), key: config.headers.get('Idempotency-Key') };
      writes.push(actual);
      assert.deepEqual(actual, { body: finalSnapshot.request, ifMatch: finalSnapshot.ifMatch, key: finalSnapshot.idempotencyKey });
      if (writes.length === 2) finished = true;
      throw Error('lost M09 response');
    }
    throw Error(`Unexpected ${config.method} ${config.url}`);
  });
  const { finishCrewWorkR4 } = h.loadTs('src/api/crewR4SubmissionJournal.ts');
  const finish = () => finishCrewWorkR4({
    bundle: syncFieldBundle(), drafts, assertCurrent() {},
    journal: { read: async () => finalSnapshot, save: async (value) => { finalSnapshot = JSON.parse(JSON.stringify(value)); } },
  });
  await assert.rejects(finish(), /crew_results_pending/);
  assert.equal(writes.length, 0);
  currentTargets = [];
  await assert.rejects(finish(), /lost M09 response/);
  progressVersion = 'AAAAAAAAAAM=';
  const reconciled = await finish();
  assert.equal(reconciled.progress.submitted, true);
  assert.equal(reconciled.completion, null);
  assert.deepEqual(writes[0], writes[1]);
  assert.equal(writes[0].body.zeroFindings, false);
  assert.deepEqual(writes[0].body.resultIds, ['result-P1', 'result-P2']);
  const recovered = await finish();
  assert.equal(recovered.progress.submitted, true);
  assert.equal(writes.length, 2);
});

function verificationSyncEntry(point) {
  return {
    clientResultId: `client-${point}`, kind: 'VERIFICATION', verificationTargetId: point, outcome: 'NO_DEFECT',
    before: [1, 2, 3].map((number) => ({
      fileId: '', captureOriginId: `${point}-origin-${number}`, checksumSha256: String(number).repeat(64),
      capture: { latitude: 10.7, longitude: 106.6, accuracyMeters: 5, capturedAt: `2026-12-15T08:0${number}:00Z` },
    })),
  };
}

function syncFieldBundle() {
  return {
    task: makeR4TaskSummary({ kind: 'FIELD', state: 'ACCEPTED' }),
    deviceId: DEVICE_ID, snapshotId: SNAPSHOT_1, timeAnchorId: ANCHOR_1, round: 1,
    verificationTargets: [{ pointId: 'P1' }, { pointId: 'P2' }], defects: [],
  };
}

function syncReceipt(clientResultId, status, resultId, code = null) {
  return { clientResultId, status, resultId, code, defectId: null, localDefectId: null, timing: null };
}

function syncProgress(overrides) {
  return {
    taskId: TASK_ID, assignmentId: ASSIGN_A, round: 1, version: 'AAAAAAAAAAI=', submitted: false,
    receivedIds: [], pendingDefectIds: [], pendingVerificationTargetIds: [], reworkDefectIds: [], requiredResultIds: [],
    batches: [], history: [], nextRound: null, nextEndsAt: null, routeReleased: false, roundDueAt: null, timing: null,
    ...overrides,
  };
}

test('[R4] a replacement never declines even if shown stale A permissions; unknown counts stay absent',()=>{
 const h=createCrewUiHarness(async()=>{throw Error('no network');});
 const panel=h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
 const flow=h.loadTs('src/hooks/useCrewR4TaskFlow.ts');
 const summary=makeR4TaskSummary({state:'OFFERED',transferCount:1,actions:['ACCEPT','DECLINE']});
 assert.equal(panel.resolveCrewR4PrimaryAction(summary,null).allowDecline,false);
 const card=flow.crewTaskFromR4Summary(summary);
 assert.equal(card.assignedAt,summary.assignedAt);
 assert.equal(card.acceptedAt,null);
 assert.equal(card.batch_size,undefined);
 const {crewTaskScopeLabel}=h.loadTs('src/components/crew/crewHomeTones.ts');
 assert.equal(crewTaskScopeLabel(card),'');
 const current=flow.crewTaskFromR4Summary({...summary,round:2,defectCount:0,verificationTargetCount:3});
 assert.equal(crewTaskScopeLabel(current),'Vòng 2 · 0 lỗi · 3 điểm xác minh');
 assert.equal(crewTaskScopeLabel({round:0,defectCount:null,verificationTargetCount:0}),'0 điểm xác minh');
});

test('[R4] Crew upload shows acknowledged bytes and separates verification from an accepted result',()=>{
 const h=createCrewUiHarness(async()=>{throw Error('no network');});
 const {CrewSubmissionProgress}=h.loadTs('src/components/crew/CrewSubmissionProgress.tsx');
 const api=h.loadTs('src/api/crewTaskR4Api.ts');
 const transfer={phase:'transferring',acknowledgedBytes:2000,totalBytes:6000,totalPhotos:3,activePhotos:[2,3]};
 h.renderComponent(()=>CrewSubmissionProgress({progress:transfer,running:true}));
 assert.match(h.allText(),/Đang tải ảnh lên.*33%.*Ảnh 2, 3 \/ 3.*2 KB \/ 6 KB/);
 const verification={...transfer,phase:'verifying',acknowledgedBytes:6000,activePhotos:[]};
 h.renderComponent(()=>CrewSubmissionProgress({progress:verification,running:true}));
 assert.match(h.allText(),/Đang xác minh ảnh.*100%/);
 assert.doesNotMatch(h.allText(),/Đã gửi/);
 h.renderComponent(()=>CrewSubmissionProgress({progress:verification,running:false}));
 assert.match(h.allText(),/Đang chờ xác minh ảnh.*100%/);
 const pending=api.classifyCrewR4Error(Error('crew_r4_verification_pending'));
 assert.equal(pending.retryable,true);
 assert.match(pending.message,/Tiếp tục kiểm tra/);
});

test('[R4 FIELD] each uploading thumbnail follows its capture across retry and session change', async () => {
  const h = createCrewUiHarness(() => assert.fail('The UI test uses a local draft'));
  const panel = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  const task = makeR4TaskSummary({ kind: 'FIELD', state: 'ACCEPTED', actions: ['WORK'] });
  const draft = { clientResultId: 'result', submission: { entries: [] }, captures: ['a', 'b', 'c'].map(captureOriginId => ({
    phase: 'before', evidence: { captureOriginId },
  })) };
  let update, finish;
  const flow = {
    detail: task, missingFileIds: [], busy: false, loading: false, workSessionScope: 'first-session',
    bundleRecord: { offlineReady: true, round: 1, assignmentId: ASSIGN_A, bundle: {
      task, round: 1, snapshotId: SNAPSHOT_1, route: { sections: [] }, evidenceRefs: [], verificationTargets: [{ pointId: 'point' }],
    } },
    readWorkDraft: async () => draft,
    readWorkPhotoPreview: async () => null,
    submitWorkResult: ({ onProgress }) => new Promise(resolve => { update = onProgress; finish = resolve; }),
  };
  h.renderComponent(() => panel.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, flowOverride: flow }));
  const byLabel = label => h.collectNodes().find(node => node.props.title === label || node.props.accessibilityLabel === label);
  const tile = i => byLabel(`Xem ảnh hiện trường ${i}`)?.props.accessibilityValue?.text;
  const submit = async () => { byLabel('Gửi lại hồ sơ đã lưu').props.onPress(); await h.flush(); };
  const aggregate = { phase: 'transferring', acknowledgedBytes: 0, totalBytes: 120, totalPhotos: 3, activePhotos: [1, 2] };
  byLabel('Xác minh điểm').props.onPress();
  await h.flush();
  await submit();
  const firstUpdate = update;
  update({ ...aggregate, photoProgress: { b: { phase: 'transferring', percent: 45 }, a: { phase: 'transferring' } } });
  await h.flush();
  assert.deepEqual([tile(1), tile(2), tile(3)], ['Đang tải ảnh', 'Đang tải ảnh, 45%', undefined]);
  assert.match(h.allText(), /Đang tải ảnh lên.*0%/);
  update({ ...aggregate, photoProgress: { b: { phase: 'verifying' }, a: { phase: 'transferring', percent: 50 } } });
  await h.flush();
  assert.deepEqual([tile(1), tile(2)], ['Đang tải ảnh, 50%', 'Chờ xác nhận']);
  update({ phase: 'submitting', transfer: { ...aggregate, photoProgress: { b: { phase: 'verifying' } } } });
  await h.flush();
  assert.deepEqual([tile(1), tile(2)], [undefined, undefined], 'M07 has separate progress from the photo transfer');
  finish(false);
  await h.flush();
  assert.deepEqual([tile(1), tile(2)], [undefined, undefined]);

  await submit();
  firstUpdate({ ...aggregate, photoProgress: { a: { phase: 'transferring', percent: 99 } } });
  await h.flush();
  assert.equal(tile(1), undefined, 'Late callbacks from the previous attempt stay hidden');
  update({ ...aggregate, photoProgress: { b: { phase: 'transferring', percent: 25 } } });
  await h.flush();
  assert.equal(tile(2), 'Đang tải ảnh, 25%');
  flow.workSessionScope = 'second-session';
  await h.flush();
  assert.deepEqual([tile(1), tile(2), tile(3)], [undefined, undefined, undefined]);
  finish(false);
  await h.flush();
});

test('[R4 SURVEY] manual photo upload is explicit, scoped to one photo, and leaves the editor open', async () => {
  const h = createCrewUiHarness(() => assert.fail('The UI test uses a local draft'));
  const panel = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  const task = makeR4TaskSummary({ kind: 'SURVEY', state: 'ACCEPTED', actions: ['WORK'] });
  const captures = ['a', 'b'].map(captureOriginId => ({ phase: 'before', evidence: { captureOriginId } }));
  const calls = [];
  let job;
  const flow = {
    detail: task, missingFileIds: [], busy: false, loading: false, workSessionScope: 'crew-session-one',
    bundleRecord: { offlineReady: true, round: 1, assignmentId: ASSIGN_A, bundle: {
      task, round: 1, snapshotId: SNAPSHOT_1, route: { sections: [] }, evidenceRefs: [],
    } },
    readWorkDraft: async () => ({ captures }),
    readWorkPhotoPreview: async () => 'data:image/jpeg;base64,YQ==',
    removeWorkPhoto: async () => ({ captures }),
    captureWorkPhoto: () => assert.fail('Upload must not open the camera'),
    submitWorkResult: () => assert.fail('Upload must not submit the result'),
    uploadWorkPhoto: (row, id, update) => {
      calls.push([row, id]);
      job = { ...Promise.withResolvers(), update };
      return job.promise;
    },
  };
  h.renderComponent(() => panel.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, flowOverride: flow }));
  const byLabel = label => h.collectNodes().find(node => node.props.title === label || node.props.accessibilityLabel === label);
  byLabel('Mở chuyến khảo sát').props.onPress();
  await h.flush();
  assert.deepEqual(calls, []);
  const tap = byLabel('Tải ảnh hiện trường 2').props.onPress;
  tap(); tap();
  await h.flush();
  assert.deepEqual(calls, [['survey:0', 'b']]);
  assert.equal(byLabel('Thêm ảnh hiện trường (2/5)').props.disabled, false);
  assert.equal(byLabel('Bỏ ảnh 1').props.disabled, false);
  job.update({ photoProgress: { b: { phase: 'transferring', percent: 37 } } });
  await h.flush();
  assert.equal(byLabel('Xem ảnh hiện trường 2').props.accessibilityValue.text, 'Đang tải ảnh, 37%');
  assert.equal(byLabel('Xem ảnh hiện trường 1').props.accessibilityValue, undefined);
  job.reject(Error('network'));
  await h.flush();
  byLabel('Thử tải lại ảnh hiện trường 2').props.onPress();
  await h.flush();
  job.update({ photoProgress: { b: { phase: 'verifying' } } });
  await h.flush();
  assert.equal(byLabel('Xem ảnh hiện trường 2').props.accessibilityValue.text, 'Chờ xác nhận');
  job.resolve();
  await h.flush();
  assert.ok(byLabel('Ảnh hiện trường 2 đã tải'));
  flow.workSessionScope = 'crew-session-two';
  await h.flush();
  assert.equal(byLabel('Ảnh hiện trường 2 đã tải'), undefined);
});

test('[R4] A saved Crew submission has one spinner while retry, finish and secondary actions are disabled', async () => {
  const h = createCrewUiHarness(async () => { throw Error('no network'); });
  const panel = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  const task = makeR4TaskSummary({ kind: 'SURVEY', state: 'ACCEPTED', actions: ['WORK'] });
  const draft = { captures: [], submission: { entries: [] } };
  let update;
  let finishRetry;
  const flow = {
    detail: task, missingFileIds: [], progress: null, loading: false, busy: false, error: null, notice: null,
    bundleRecord: { offlineReady: true, round: 1, assignmentId: ASSIGN_A, bundle: {
      task, round: 1, snapshotId: SNAPSHOT_1, route: { centerline: [], sections: [] }, evidenceRefs: [],
      defects: [], verificationTargets: [],
    } },
    readWorkDraft: async () => draft,
    submitWorkResult: ({ onProgress }) => new Promise(resolve => {
      flow.busy = true;
      update = onProgress;
      finishRetry = () => { flow.busy = false; resolve(false); };
    }),
  };
  h.renderComponent(() => panel.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, flowOverride: flow }));
  const byLabel = label => h.collectNodes().find(node => node.props.title === label || node.props.accessibilityLabel === label);
  const countSpinners = () => h.collectNodes().filter(node =>
    node.type === 'ActivityIndicator' || (node.type === 'Button' && node.props.loading)).length;
  byLabel('Mở chuyến khảo sát').props.onPress();
  await h.flush();
  byLabel('Gửi lại hồ sơ đã lưu').props.onPress();
  await h.flush();
  assert.match(h.allText(), /Đang đồng bộ hồ sơ đã lưu/);
  assert.equal(countSpinners(), 1);

  update({ phase: 'transferring', acknowledgedBytes: 2000, totalBytes: 6000, totalPhotos: 3, activePhotos: [2] });
  await h.flush();
  assert.match(h.allText(), /Đang tải ảnh lên.*33%.*Ảnh 2 \/ 3.*2 KB \/ 6 KB/);
  assert.equal(countSpinners(), 1);
  for (const label of ['Gửi lại hồ sơ đã lưu', 'Kết thúc chuyến không phát hiện lỗi', 'Bản đồ', 'Nhật ký']) {
    assert.equal(byLabel(label).props.disabled, true, label);
    assert.notEqual(byLabel(label).props.loading, true, label);
  }

  update({ phase: 'verifying', acknowledgedBytes: 6000, totalBytes: 6000, totalPhotos: 3, activePhotos: [] });
  await h.flush();
  assert.match(h.allText(), /Đang xác minh ảnh.*100%/);
  assert.equal(countSpinners(), 1);
  finishRetry();
  await h.flush();
  assert.equal(countSpinners(), 0);
  assert.equal(byLabel('Gửi lại hồ sơ đã lưu').props.disabled, false);
});

// ---------------------------------------------------------------------------
// P1 Offline 46HZQ Regression Suite: prompt offline open, error distinction,
// identity isolation, 401/403/revoked non-fallback, online reconciliation,
// and malformed M02/M03/M05 response guards.
// ---------------------------------------------------------------------------

async function seedStoredOfflineBundle(tmpDir, port, actorId = CREW_A, overrides = {}) {
  const imgBytes = Buffer.from('abc');
  const expectedSha = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
  const version = overrides.version ?? 'AAAAAAAAAAI=';
  const assignmentId = overrides.assignmentId ?? ASSIGN_A;
  const bundle = {
    task: makeR4TaskSummary({
      kind: 'MEASURE',
      state: 'ACCEPTED',
      crewId: actorId,
      assignmentId,
      version,
      actions: ['WORK', 'DOWNLOAD'],
      ...(overrides.task || {}),
    }),
    route: { routeId: ROUTE_ID, geometryVersion: 'v1', centerline: [[106.6, 10.7]], sections: [{ sectionId: 's1', fromM: 0, toM: 500, widthM: 5 }] },
    policy: { revisionId: REV_V1, revisionNo: 1, effectiveAt: '2026-12-12T23:45:00Z', rules: [], methods: [], validUntil: null },
    defects: [{ defectId: '70000000-0000-4000-8000-000000000055', code: 'POTHOLE', point: { latitude: 10.7, longitude: 106.6, accuracyMeters: 5 }, photoFileIds: [REF_FILE_1] }],
    verificationTargets: [],
    approvedItems: [],
    photoRules: { observationMin: 3, measurementMin: 3, repairBeforeMin: 3, repairAfterMin: 3, sameVisitBeforeReuse: true, allowPostSealAdditions: false },
    fastTrackWindows: [{ sectionId: 's1', startBefore: '2026-12-20T00:00:00Z' }],
    evidenceRefs: [{ fileId: REF_FILE_1, sourceId: 'src-1' }],
    round: 1,
    roundDueAt: '2026-12-18T00:00:00Z',
    normalContinuation: false,
    snapshotId: SNAPSHOT_1,
    timeAnchorId: ANCHOR_1,
    deviceId: DEVICE_ID,
    serverTime: '2026-12-14T00:00:00Z',
  };
  const seedHarness = createCrewUiHarness(async (config) => {
    if (config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/bundle`) {
      return ok(config, bundle, 200, `"${version}"`);
    }
    if (config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/evidence/${REF_FILE_1}`) {
      return ok(config, { contentUrl: 'http://storage.local/ref1.jpg', expiresAt: '2099-12-15T00:00:00Z', mediaType: 'image/jpeg', checksumSha256: expectedSha });
    }
    throw new Error(`Unexpected seed URL: ${config.url}`);
  }, actorId, { sqlitePort: port, documentPath: tmpDir });

  const storeMod = seedHarness.loadTs('src/api/crewTaskR4BundleStore.ts');
  const flowMod = seedHarness.loadTs('src/hooks/useCrewR4TaskFlow.ts');
  const scope = storeMod.buildCrewR4AccountScope({ environment: 'http://mock.local/api/v1', actorId, role: 'REPAIR_CREW' });
  const prep = await flowMod.prepareCrewTaskBundleOfflineR4({
    port,
    accountScope: scope,
    projectId: PROJECT_ID,
    taskId: TASK_ID,
    assignmentId,
    downloadBytes: async () => new Uint8Array(imgBytes),
  });
  assert.equal(prep.offlineReady, true);
  return { scope, localPath: prep.record.verifiedEvidence[REF_FILE_1].localPath, bundle, imgBytes };
}

function createTempSqlitePort(prefix) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const db = new DatabaseSync(path.join(tmpDir, 'r4.sqlite'));
  db.exec(`CREATE TABLE IF NOT EXISTS local_draft (id TEXT PRIMARY KEY, kind TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
  const port = {
    raw: db,
    execAsync: async (sql) => { db.exec(sql); },
    runAsync: async (sql, ...params) => db.prepare(sql).run(...params),
    getFirstAsync: async (sql, ...params) => db.prepare(sql).get(...params) ?? null,
    getAllAsync: async (sql, ...params) => db.prepare(sql).all(...params),
  };
  return {
    tmpDir,
    port,
    cleanup: () => {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

test('[CP04b] Completed tasks use API-037 paging, wire modes and scoped code or UUID search', async () => {
  const zeroId = '70000000-0000-4000-8000-000000000070';
  const completed = inspectionRow({ status: 'COMPLETED', acceptanceOutcome: 'ACCEPTED', taskCode: 'XWDCM', mode: 'NORMAL' });
  const zero = inspectionRow({ status: 'COMPLETED', acceptanceOutcome: 'ACCEPTED', id: zeroId, assignmentId: ASSIGN_B, taskCode: 'ZER2A' });
  const fast = inspectionRow({ status: 'COMPLETED', acceptanceOutcome: 'ACCEPTED', assignmentId: PROJECT_ID,
    id: '70000000-0000-4000-8000-000000000071', taskCode: 'FTR2A', mode: 'CONDITIONAL_FT' });
  const online = { onLine: true };
  const debounce = new Map();
  let resolveOld;
  let holdNext = false;
  const h = createCrewUiHarness(config => {
    assert.equal(config.method, 'get');
    assert.equal(config.url, '/me/inspection-tasks', 'No per-task detail fanout');
    const response = (items, nextCursor = null) => ok(config, { items, nextCursor, asOf: CP04B_AS_OF });
    const { statusGroup, cursor, search, mode } = config.params;
    if (holdNext) {
      holdNext = false;
      return new Promise(resolve => { resolveOld = () => resolve(response([completed])); });
    }
    if (statusGroup === 'INCOMPLETE') return response([]);
    assert.equal(statusGroup, 'COMPLETED');
    if (mode) {
      assert.equal(mode, 'CONDITIONAL_FT');
      return response([fast]);
    }
    if (search) {
      assert.equal(search, 'wdc');
      assert.equal(cursor, undefined);
      return response([completed]);
    }
    if (cursor) {
      assert.equal(cursor, 'completed-page-2');
      return response([zero, fast]);
    }
    return response([completed], 'completed-page-2');
  }, CREW_A, { globals: {
    navigator: online,
    setTimeout(callback, delay) {
      if (delay !== 350) return setTimeout(callback, delay).unref();
      const id = Symbol();
      debounce.set(id, callback);
      return id;
    },
    clearTimeout(id) {
      if (typeof id === 'symbol') debounce.delete(id);
      else clearTimeout(id);
    },
  } });
  const control = label => h.collectNodes().find(node => node.props.accessibilityLabel === label || node.props.title === label);
  const typeSearch = async value => {
    control('Tìm theo mã nhiệm vụ hoặc UUID').props.onChangeText(value);
    await h.flush();
    for (const run of debounce.values()) run();
    await h.flush();
  };

  h.renderComponent(h.loadTs('app/(crew)/tasks.tsx').default);
  await h.flush();
  assert.deepEqual(h.httpCalls.map(call => call.params.statusGroup), ['INCOMPLETE']);
  control('Hoàn thành').props.onPress();
  await h.flush();
  assert.match(h.allText(), /XWDCM|Sửa chữa theo kế hoạch/);
  assert.equal(h.httpCalls.at(-1).params.statusGroup, 'COMPLETED');
  control('Tải thêm').props.onPress();
  await h.flush();
  assert.match(h.allText(), /ZER2A/);
  assert.match(h.allText(), /Chưa xác định loại công việc/);
  assert.match(h.allText(), /Sửa chữa nhanh có điều kiện/);
  assert.equal(h.httpCalls.at(-1).params.cursor, 'completed-page-2');

  control('Bộ lọc').props.onPress();
  await h.flush();
  control('Sửa chữa nhanh có điều kiện').props.onPress();
  await h.flush();
  assert.equal(h.httpCalls.at(-1).params.mode, 'CONDITIONAL_FT');
  assert.equal(h.httpCalls.at(-1).params.cursor, undefined);
  assert.doesNotMatch(h.allText(), /XWDCM|ZER2A/);
  control('Xóa lọc').props.onPress();
  await h.flush();
  control('Hoàn tất').props.onPress();
  await h.flush();

  await typeSearch('wdc');
  assert.match(h.allText(), /XWDCM/);
  assert.doesNotMatch(h.allText(), /ZER2A/);
  assert.equal(h.httpCalls.at(-1).params.search, 'wdc');

  await typeSearch(zeroId.replaceAll('-', '').toUpperCase());
  assert.doesNotMatch(h.allText(), /XWDCM|ZER2A/);
  assert.equal(h.httpCalls.at(-1).params.search, undefined, 'API-037 searches TaskCode only');
  assert.ok(control('Tải thêm'), 'An empty UUID match on page one leaves later pages reachable');
  control('Tải thêm').props.onPress();
  await h.flush();
  assert.match(h.allText(), /ZER2A/);
  assert.doesNotMatch(h.allText(), /XWDCM|FTR2A/);

  const reads = h.httpCalls.length;
  online.onLine = false;
  control('Tải lại nhiệm vụ').props.onPress();
  await h.flush();
  assert.match(control('Lỗi tải danh sách nhiệm vụ').props.message, /Cần kết nối mạng/);
  assert.doesNotMatch(h.allText(), /XWDCM|ZER2A/);
  assert.equal(h.httpCalls.length, reads);

  online.onLine = true;
  holdNext = true;
  control('Tải lại nhiệm vụ').props.onPress();
  await h.flush();
  assert.equal(typeof resolveOld, 'function');
  h.changeSession(CREW_B, 'other-actor');
  h.changeSession(CREW_A, 'sid-1');
  resolveOld();
  await h.flush();
  assert.doesNotMatch(h.allText(), /XWDCM|ZER2A/);
  assert.ok(control('Lỗi tải danh sách nhiệm vụ'));
});

test('[XWDCM] First FIELD capture and draft retry confirm only the bound source after a session change', async (t) => {
  const cases = [
    { name: 'online first photo' },
    { name: 'online empty draft retry', retry: true },
    { name: 'same session offline', sameSession: true, offline: true },
    { name: 'new session offline', offline: true, error: /offline_session_changed/ },
    { name: 'offline draft retry', offline: true, retry: true, error: /offline_session_changed/ },
    { name: 'retry after connection returns', offline: true, reconnect: true, retry: true },
    { name: 'superseded M02', replacement: true, error: /offline_r4_source_required/ },
    { name: 'missing round in M02', missingRound: true, error: /offline_r4_source_required/ },
    { name: 'revoked assignment', revokedAssignment: true, error: /403/ },
    { name: 'saved source changes during GET', replaceSource: true, error: /offline_r4_source_required/ },
    { name: 'wrong enrollment', wrongEnrollment: true, error: /offline_registration_reconciliation_required/ },
    { name: 'wrong installation', wrongDevice: true, error: /offline_device_mismatch/ },
    { name: 'revoked registration', revoked: true, error: /offline_device_invalid_or_revoked/ },
    { name: 'session changes during GET', switchOnDevice: true, error: /session_changed|crew_session_invalid/ },
  ];
  for (const scenario of cases) await t.test(scenario.name, async (st) => {
    const { tmpDir, port, cleanup } = createTempSqlitePort('crew-r4-xwdcm-');
    st.after(cleanup);
    port.withExclusiveTransactionAsync = async (fn) => {
      port.raw.exec('BEGIN IMMEDIATE');
      try {
        await fn(port);
        port.raw.exec('COMMIT');
      } catch (error) {
        port.raw.exec('ROLLBACK');
        throw error;
      }
    };
    const { bundle } = await seedStoredOfflineBundle(tmpDir, port, CREW_A, { task: { kind: 'FIELD' } });
    const registrationId = '70000000-0000-4000-8000-000000000111';
    const device = {
      id: registrationId, projectId: PROJECT_ID, deviceId: DEVICE_ID, actorId: CREW_A, role: 'RepairCrew',
      signingPublicKey: 'signing-fixture', encryptionPublicKey: 'encryption-fixture', keyFingerprint: 'fixture-fingerprint',
      registeredAt: bundle.serverTime, revision: 1, revokedAt: null,
    };
    const oldOwner = { actor: CREW_A, role: 'REPAIR_CREW', environment: 'http://mock.local/api/v1',
      scope: JSON.stringify([CREW_A, 'sid-1']), partition: `part-${CREW_A}` };
    const taskPath = `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}`;
    const devicePath = `/projects/${PROJECT_ID}/offline/devices`;
    let detailReads = 0;
    let deviceReads = 0;
    const navigator = { onLine: !scenario.offline };
    const h = createCrewUiHarness(async (config) => {
      assert.equal(config.method, 'get');
      if (config.url === taskPath) {
        detailReads++;
        if (scenario.revokedAssignment && detailReads > 1) throw problem(config, 403, 'assignment_revoked');
        const replacement = scenario.replacement && detailReads > 1 ? { assignmentId: ASSIGN_B } : {};
        const round = scenario.missingRound && detailReads > 1 ? undefined : bundle.round;
        return ok(config, { ...bundle.task, ...replacement, round, defects: bundle.defects }, 200, `"${bundle.task.version}"`);
      }
      assert.equal(config.url, `${devicePath}/${registrationId}`);
      deviceReads++;
      if (scenario.switchOnDevice) h.changeSession(CREW_A, 'sid-3');
      if (scenario.replaceSource) {
        const journal = await journals.openOfflineJournal(owner);
        await journal.saveR4TaskSource(offlineDevice.validateCrewR4BundlePayload({
          ...bundle, task: { ...bundle.task, assignmentId: ASSIGN_B, version: 'AAAAAAAAAAM=' },
        }, owner, PROJECT_ID, registrationId, DEVICE_ID));
      }
      return ok(config, { ...device, revokedAt: scenario.revoked ? bundle.serverTime : null });
    }, CREW_A, { sqlitePort: port, documentPath: tmpDir, globals: { navigator } });
    const journals = h.loadTs('src/api/crewOfflineJournal.ts');
    const oldJournal = await journals.openOfflineJournal(oldOwner);
    const enrollment = await oldJournal.prepare({
      id: '70000000-0000-4000-8000-000000000112', identity: oldOwner, projectId: PROJECT_ID, path: devicePath, key: 'fixture-enrollment',
      body: JSON.stringify({ deviceId: DEVICE_ID, signingPublicKey: device.signingPublicKey, encryptionPublicKey: device.encryptionPublicKey }),
      proof: { kind: 'enrollment', r4: true },
    });
    const inFlight = await oldJournal.transition(enrollment, 'IN_FLIGHT');
    const received = await oldJournal.transition(inFlight, 'RECEIVED', device);
    await oldJournal.transition(received, 'RECONCILED', device);
    const offlineDevice = h.loadTs('src/api/crewOfflineDevice.ts');
    await oldJournal.saveR4TaskSource(offlineDevice.validateCrewR4BundlePayload(
      bundle, oldOwner, PROJECT_ID, scenario.wrongEnrollment ? ASSIGN_B : registrationId, DEVICE_ID,
    ));
    const owner = { ...oldOwner, scope: JSON.stringify([CREW_A, 'sid-2']) };
    if (!scenario.sameSession) h.changeSession(CREW_A, 'sid-2');
    const drafts = h.loadTs('src/api/crewR4WorkDraft.ts');
    let staged = 0;
    const flow = h.loadTs('src/hooks/useCrewR4TaskFlow.ts', {
      '../api/crewOfflineDevice': { ...offlineDevice,
        inspectOfflineDevice: async () => ({ deviceId: scenario.wrongDevice ? ASSIGN_B : DEVICE_ID }),
        crewOfflineNative: () => ({ publicKeys: async () => device }),
      },
      '../api/crewOfflineWorkflow': { ...h.loadTs('src/api/crewOfflineWorkflow.ts'), requireOfflineNativeAcceptance: async () => {} },
      '../api/crewR4WorkDraft': { ...drafts,
        stageCrewR4WorkPhoto: async (input) => {
          assert.equal(input.registrationId, registrationId);
          const journal = await journals.openOfflineJournal(input.identity);
          assert.equal((await journal.readR4TaskSource(PROJECT_ID, TASK_ID)).snapshotId, bundle.snapshotId);
          staged++;
        },
      },
    });
    let current;
    h.renderComponent(() => { current = flow.useCrewR4TaskFlow(PROJECT_ID, TASK_ID); return null; });
    await h.flush(6);
    assert.equal(current.access, scenario.offline ? 'offline' : 'server');
    assert.equal(current.bundleRecord?.offlineReady, true);
    const row = `field:${bundle.defects[0].defectId}`;
    const invoke = () => scenario.retry ? current.readWorkDraft(row) :
      current.captureWorkPhoto({ uri: 'file:///fixture.jpg' }, undefined, 'before', false, row);
    if (scenario.reconnect) {
      await assert.rejects(invoke, /offline_session_changed/);
      assert.equal(h.httpCalls.length, 0);
      navigator.onLine = true;
    }
    if (scenario.error) await assert.rejects(invoke, scenario.error);
    else await invoke();
    assert.equal(staged, scenario.error || scenario.retry ? 0 : 1);
    assert.equal(detailReads, scenario.reconnect ? 1 : scenario.offline ? 0 : 2);
    assert.equal(deviceReads, (scenario.offline && !scenario.reconnect) || scenario.replacement || scenario.missingRound || scenario.revokedAssignment ||
      scenario.wrongEnrollment || scenario.wrongDevice ? 0 : 1);

    const currentOwner = scenario.switchOnDevice ? { ...owner, scope: JSON.stringify([CREW_A, 'sid-3']) } :
      scenario.sameSession ? oldOwner : owner;
    const journal = await journals.openOfflineJournal(currentOwner);
    const confirms = (await journal.list()).filter((record) => record.proof.kind === 'session-confirm');
    assert.equal(confirms.length, scenario.error || scenario.sameSession ? 0 : 1);
    if (confirms.length) assert.equal(confirms[0].proof.registrationId, registrationId);
    if (scenario.retry && !scenario.error) {
      await current.captureWorkPhoto({ uri: 'file:///fixture.jpg' }, undefined, 'before', false, row);
      assert.equal(staged, 1);
      assert.equal(deviceReads, 1);
    }
  });
});

test('[P1][46HZQ] Offline open from Home/Tasks sheet AND Sync screen opens promptly even while M02 hangs or times out, and skips HTTP when navigator.onLine is false', async (t) => {
  const { tmpDir, port, cleanup } = createTempSqlitePort('crew-r4-p1-open-');
  t.after(cleanup);
  await seedStoredOfflineBundle(tmpDir, port, CREW_A);

  // 1. Explicitly offline (navigator.onLine = false): zero HTTP calls, opens immediately in sheet mode
  const hOfflineSheet = createCrewUiHarness(async () => {
    throw new Error('HTTP must not be called when navigator.onLine === false');
  }, CREW_A, { sqlitePort: port, documentPath: tmpDir, globals: { navigator: { onLine: false } } });
  const sheetMod = hOfflineSheet.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  hOfflineSheet.renderComponent(() => sheetMod.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet' }));
  await hOfflineSheet.flush(6);
  assert.equal(hOfflineSheet.httpCalls.length, 0, 'Must not fire M02 when explicitly offline');
  assert.doesNotMatch(hOfflineSheet.allText(), /Đang tải thông tin nhiệm vụ/);
  assert.match(hOfflineSheet.allText(), /Sẵn sàng/);
  assert.match(hOfflineSheet.allText(), /xác minh ngoại tuyến/);

  // 2. React Native offline (navigator.onLine is undefined -> detectCrewR4Online() is true) with HANGING M02:
  //    MUST render stored bundle immediately without getting stuck on "Đang tải thông tin nhiệm vụ…"!
  let rejectM02;
  const hHangingScreen = createCrewUiHarness(
    () => new Promise((_resolve, reject) => { rejectM02 = reject; }),
    CREW_A,
    { sqlitePort: port, documentPath: tmpDir },
  );
  const screenMod = hHangingScreen.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  hHangingScreen.renderComponent(() => screenMod.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'screen' }));
  await hHangingScreen.flush(4);
  // M02 is STILL hanging/unresolved, yet the Sync wo-detail screen MUST already show the task!
  assert.equal(hHangingScreen.httpCalls.length, 1);
  assert.doesNotMatch(hHangingScreen.allText(), /Đang tải thông tin nhiệm vụ/, 'Must not hang on loading spinner while M02 is slow/offline');
  assert.match(hHangingScreen.allText(), /Sẵn sàng/);
  assert.match(hHangingScreen.allText(), /Đang kiểm tra phân công/);
  assert.ok(!hHangingScreen.collectNodes().some((n) => n.type === 'Button' && n.props.title === 'Đo tại hiện trường'));

  // When M02 eventually fails with HTTP 408 timeout, stored bundle stays open with offline notice
  rejectM02(problem({ url: `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}` }, 408, 'request_timeout'));
  await hHangingScreen.flush(6);
  assert.match(hHangingScreen.allText(), /Sẵn sàng/);
  assert.match(hHangingScreen.allText(), /xác minh ngoại tuyến/);
  assert.ok(hHangingScreen.collectNodes().some((n) => n.type === 'Button' && n.props.title === 'Đo tại hiện trường'));
  assert.doesNotMatch(hHangingScreen.allText(), /Không thể hoàn tất thao tác/);
});

test('[CP04] Late M02 from a prior session cannot display or authorize its cached assignment', async (t) => {
  const { tmpDir, port, cleanup } = createTempSqlitePort('crew-r4-cp04-session-');
  t.after(cleanup);
  await seedStoredOfflineBundle(tmpDir, port, CREW_A);
  let resolvePrior;
  const h = createCrewUiHarness((config) => {
    if (resolvePrior) return Promise.reject(problem(config, 403, 'access_forbidden'));
    return new Promise((resolve) => {
      resolvePrior = () => resolve(ok(config, { ...makeR4TaskSummary({ actions: ['WORK'] }), defects: [] }));
    });
  }, CREW_A, { sqlitePort: port, documentPath: tmpDir });
  const flow = h.loadTs('src/hooks/useCrewR4TaskFlow.ts');
  let current;
  h.renderComponent(() => { current = flow.useCrewR4TaskFlow(PROJECT_ID, TASK_ID); return null; });
  await h.flush(6);
  assert.equal(current.access, 'checking');
  assert.equal(current.detail?.crewId, CREW_A);
  h.changeSession(CREW_B, 'second-session');
  await h.flush(6);
  resolvePrior();
  await h.flush(6);
  assert.equal(current.access, 'unavailable');
  assert.equal(current.detail, null);
  assert.equal(current.bundleRecord, null);
  assert.ok(h.httpCalls.every((call) => call.method === 'GET'));
});

test('[CP04] A replacement seen in M02 suppresses the superseded bundle on a cold offline reopen', async (t) => {
  const { tmpDir, port, cleanup } = createTempSqlitePort('crew-r4-cp04-replaced-');
  t.after(cleanup);
  const { localPath, scope } = await seedStoredOfflineBundle(tmpDir, port, CREW_A);
  let resolveDetail;
  let response = { assignmentId: ASSIGN_B, version: 'AAAAAAAAAAM=' };
  const h = createCrewUiHarness((config) => new Promise((resolve) => {
    resolveDetail = () => resolve(ok(config, { ...makeR4TaskSummary({
      ...response, state: 'ACCEPTED', actions: ['DOWNLOAD', 'WORK'],
    }), defects: [] }));
  }), CREW_A, { sqlitePort: port, documentPath: tmpDir });
  const flow = h.loadTs('src/hooks/useCrewR4TaskFlow.ts');
  let current;
  h.renderComponent(() => { current = flow.useCrewR4TaskFlow(PROJECT_ID, TASK_ID); return null; });
  await h.flush(6);
  assert.equal(current.detail?.assignmentId, ASSIGN_A);
  assert.equal(current.detail?.actions.length, 0);
  resolveDetail();
  await h.flush(6);
  assert.equal(current.detail?.assignmentId, ASSIGN_B);
  assert.equal(current.bundleRecord, null);
  response = { assignmentId: ASSIGN_A, version: 'AAAAAAAAAAI=' };
  const refreshing = current.refresh();
  await h.flush();
  resolveDetail();
  await refreshing;
  await h.flush();
  assert.equal(current.access, 'unavailable', 'An older response cannot become server authority');
  assert.equal(current.detail, null);
  const reopened = await flow.readCrewTaskOfflineStateR4(port, scope, PROJECT_ID, TASK_ID);
  assert.equal(reopened.record, null);
  assert.equal(fs.existsSync(localPath), true);
  assert.ok(h.httpCalls.every((call) => call.method === 'GET'));
});

test('[CP04][PM11] Incident cards honor M08 actions and a new attempt cannot use a previous local set', async () => {
  const h = createCrewUiHarness(async () => { throw Error('Unexpected HTTP'); });
  const task = makeR4TaskSummary({ state: 'ACCEPTED', kind: 'SURVEY', actions: ['WORK'], round: 1 });
  const bundle = { task, round: 1, snapshotId: SNAPSHOT_1, route: { sections: [] }, evidenceRefs: [] };
  let completeRead;
  let reportTransfer, failTransfer;
  const incident = {
    incidentId: 'incident-1', clientResultId: 'original-1', code: 'UNRECOGNIZED_CODE', state: 'OPEN', actions: [],
    requestedAt: '2026-12-17T00:00:00Z', point: { latitude: 10.9, longitude: 106.4 },
  };
  const flow = {
    access: 'server', detail: { ...task, defects: [] },
    bundleRecord: { bundle, assignmentId: ASSIGN_A, round: 1, offlineReady: true },
    progress: { taskId: TASK_ID, assignmentId: ASSIGN_A, round: 1, incidents: [incident], receivedIds: [] },
    workSessionScope: 'crew-scope', missingFileIds: [],
    loadProgress: async () => {},
    readConditionDraft: (active) => active.verificationAttemptId === 'attempt-1'
      ? new Promise(resolve => { completeRead = () => resolve({ captureIds: ['one', 'two', 'three'], locked: false }); })
      : Promise.resolve({ captureIds: [], locked: false }),
    submitConditionPhotos: (_, onProgress) => new Promise((_, reject) => {
      reportTransfer = onProgress;
      failTransfer = reject;
    }), captureConditionPhoto: async () => {},
  };
  const panel = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  h.renderComponent(() => panel.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, flowOverride: flow }));
  const button = (title) => h.collectNodes().find((node) => node.type === 'Button' && node.props.title === title);
  const show = async (overrides) => {
    flow.progress = { ...flow.progress, incidents: [{ ...incident, ...overrides }] };
    await h.flush();
  };
  assert.match(h.allText(), /Chờ PM yêu cầu xác minh/);
  assert.doesNotMatch(h.allText(), /UNRECOGNIZED_CODE|original-1|incident-1/);
  assert.equal(button('Mở bộ ảnh hiện trạng'), undefined);
  await show({ state: 'VERIFY_REQUIRED', verificationAttemptId: 'attempt-1' });
  assert.equal(button('Mở bộ ảnh hiện trạng'), undefined, 'State alone does not grant capture');
  await show({ state: 'VERIFY_REQUIRED', verificationAttemptId: 'attempt-1', actions: ['SUBMIT_VERIFICATION'] });
  button('Mở bộ ảnh hiện trạng').props.onPress();
  await h.flush();
  assert.match(h.allText(), /Đang đọc bộ ảnh trên máy/);
  completeRead();
  await h.flush();
  assert.equal(button('Gửi ảnh hiện trạng').props.disabled, false);
  button('Chụp ảnh hiện trạng').props.onPress();
  await h.flush();
  assert.ok(h.collectNodes().some(node => node.type === 'ViewFinder'));
  flow.access = 'offline';
  await h.flush();
  assert.ok(!h.collectNodes().some(node => node.type === 'ViewFinder'));
  flow.access = 'server';
  await h.flush();
  assert.ok(!h.collectNodes().some(node => node.type === 'ViewFinder'));
  assert.ok(button('Mở bộ ảnh hiện trạng'));
  button('Mở bộ ảnh hiện trạng').props.onPress();
  await h.flush();
  completeRead();
  await h.flush();
  button('Gửi ảnh hiện trạng').props.onPress();
  await h.flush();
  const transfer = { phase: 'transferring', acknowledgedBytes: 30, inFlightBytes: 12, totalBytes: 90, totalPhotos: 3, activePhotos: [1, 3],
    photoProgress: { one: { phase: 'verifying' }, three: { phase: 'transferring', percent: 40 } } };
  reportTransfer(transfer);
  await h.flush();
  const conditionTile = index => h.collectNodes().find(node => node.props.accessibilityLabel === `Ảnh hiện trạng ${index}`);
  assert.equal(conditionTile(1)?.props.accessibilityValue?.text, 'Chờ xác nhận');
  assert.equal(conditionTile(3)?.props.accessibilityValue?.text, 'Đang tải ảnh, 40%');
  assert.equal(conditionTile(2)?.props.accessibilityValue, undefined);
  failTransfer(Error('Network Error'));
  await h.flush();
  assert.equal(conditionTile(1), undefined, 'Stopped transfer hides the tiles before draft readback completes');
  reportTransfer(transfer);
  await h.flush();
  assert.equal(conditionTile(3), undefined, 'Settled attempt cannot republish stale progress');
  completeRead();
  await h.flush();
  await show({ state: 'VERIFY_REQUIRED', verificationAttemptId: 'attempt-2', actions: ['SUBMIT_VERIFICATION'] });
  assert.equal(button('Gửi ảnh hiện trạng'), undefined);
  button('Mở bộ ảnh hiện trạng').props.onPress();
  await h.flush();
  assert.equal(button('Gửi ảnh hiện trạng').props.disabled, true);
  await show({ state: 'REVIEW_REQUIRED' });
  assert.match(h.allText(), /Chờ PM xem xét/);
  assert.equal(button('Chụp ảnh hiện trạng'), undefined);
  await show({ state: 'CONCLUDED' });
  assert.match(h.allText(), /PM đã kết luận/);
  await show({ state: 'RECOVERED' });
  assert.match(h.allText(), /tiếp nhận lại hồ sơ gốc/);
});

test('[P1][46HZQ] Clearly distinguishes NOT_DOWNLOADED, MISSING_FILES, CHECKSUM_MISMATCH, and STORAGE_READ_ERROR offline', async (t) => {
  const { tmpDir, port, cleanup } = createTempSqlitePort('crew-r4-p1-distinguish-');
  t.after(cleanup);

  // 1. NOT_DOWNLOADED: no bundle in SQLite -> distinct message, never OFFLINE_READY
  const hNotDownloaded = createCrewUiHarness(async () => {
    throw new Error('Network Error');
  }, CREW_A, { sqlitePort: port, documentPath: tmpDir });
  const panelNotDownloaded = hNotDownloaded.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  hNotDownloaded.renderComponent(() => panelNotDownloaded.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet' }));
  await hNotDownloaded.flush(6);
  assert.match(hNotDownloaded.allText(), /chưa có gói ngoại tuyến dùng được/i);
  assert.doesNotMatch(hNotDownloaded.allText(), /Sẵn sàng/);

  // Seed valid bundle for file/checksum/storage tests
  const { scope, localPath } = await seedStoredOfflineBundle(tmpDir, port, CREW_A);

  // 2. CHECKSUM_MISMATCH: tamper file bytes (same length) -> distinct checksum message, fails closed
  fs.writeFileSync(localPath, Buffer.from('xyz'));
  const hMismatch = createCrewUiHarness(async () => {
    throw new Error('Network Error');
  }, CREW_A, { sqlitePort: port, documentPath: tmpDir });
  const flowMismatch = hMismatch.loadTs('src/hooks/useCrewR4TaskFlow.ts');
  const stateMismatch = await flowMismatch.readCrewTaskOfflineStateR4(port, scope, PROJECT_ID, TASK_ID);
  assert.equal(stateMismatch.offlineReady, false);
  assert.equal(stateMismatch.offlineReason, 'CHECKSUM_MISMATCH');
  assert.deepEqual([...stateMismatch.mismatchedFileIds], [REF_FILE_1]);

  const panelMismatch = hMismatch.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  hMismatch.renderComponent(() => panelMismatch.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet' }));
  await hMismatch.flush(6);
  assert.match(hMismatch.allText(), /không khớp mã kiểm tra|sai mã kiểm tra/i);
  assert.match(hMismatch.allText(), /giữ nguyên/i);
  assert.doesNotMatch(hMismatch.allText(), /Sẵn sàng/);

  // 3. MISSING_FILES: delete evidence file from disk -> distinct missing-file message, fails closed
  fs.unlinkSync(localPath);
  const stateMissing = await flowMismatch.readCrewTaskOfflineStateR4(port, scope, PROJECT_ID, TASK_ID);
  assert.equal(stateMissing.offlineReady, false);
  assert.equal(stateMissing.offlineReason, 'MISSING_FILES');
  assert.deepEqual([...stateMissing.mismatchedFileIds], []);
  assert.deepEqual([...stateMissing.missingFileIds], [REF_FILE_1]);

  const hMissing = createCrewUiHarness(async () => {
    throw new Error('Network Error');
  }, CREW_A, { sqlitePort: port, documentPath: tmpDir });
  const panelMissing = hMissing.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  hMissing.renderComponent(() => panelMissing.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet' }));
  await hMissing.flush(6);
  assert.match(hMissing.allText(), /Thiếu 1 tệp tham chiếu/i);
  assert.doesNotMatch(hMissing.allText(), /sai mã kiểm tra/i);
  assert.match(hMissing.allText(), /giữ nguyên/i);

  // 4. STORAGE_READ_ERROR: SQLite throws during read -> distinct storage error (NOT "chưa được tải")
  const failingPort = {
    execAsync: async () => { throw new Error('SQLITE_CORRUPT'); },
    runAsync: async () => { throw new Error('SQLITE_CORRUPT'); },
    getFirstAsync: async () => { throw new Error('SQLITE_CORRUPT'); },
    getAllAsync: async () => { throw new Error('SQLITE_CORRUPT'); },
  };
  const hStorageErr = createCrewUiHarness(async () => {
    throw new Error('Network Error');
  }, CREW_A, { sqlitePort: failingPort, documentPath: tmpDir });
  const panelStorageErr = hStorageErr.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  hStorageErr.renderComponent(() => panelStorageErr.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet' }));
  await hStorageErr.flush(6);
  assert.match(hStorageErr.allText(), /Không thể đọc gói nhiệm vụ đã lưu/i);
  assert.doesNotMatch(hStorageErr.allText(), /chưa được tải gói ngoại tuyến/i);

  // 5. Corrupted JSON in local_draft row -> also classified as STORAGE_READ_ERROR (not NOT_DOWNLOADED)
  port.raw.prepare(`UPDATE local_draft SET payload = '{bad-json' WHERE kind = 'crew_r4_bundle'`).run();
  const hCorruptJson = createCrewUiHarness(async () => {
    throw new Error('Network Error');
  }, CREW_A, { sqlitePort: port, documentPath: tmpDir });
  const panelCorruptJson = hCorruptJson.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  hCorruptJson.renderComponent(() => panelCorruptJson.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet' }));
  await hCorruptJson.flush(6);
  assert.match(hCorruptJson.allText(), /Không thể đọc gói nhiệm vụ đã lưu/i);
});

test('[P1][46HZQ] Account switch / wrong identity isolation: Crew B NEVER sees Crew A offline bundle', async (t) => {
  const { tmpDir, port, cleanup } = createTempSqlitePort('crew-r4-p1-iso-');
  t.after(cleanup);
  await seedStoredOfflineBundle(tmpDir, port, CREW_A);

  // Crew B opens the same (projectId, taskId) offline -> MUST get NOT_DOWNLOADED, never Crew A's task
  const hCrewB = createCrewUiHarness(async () => {
    throw new Error('Network Error');
  }, CREW_B, { sqlitePort: port, documentPath: tmpDir, globals: { navigator: { onLine: false } } });
  const panelB = hCrewB.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  hCrewB.renderComponent(() => panelB.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet' }));
  await hCrewB.flush(6);
  assert.match(hCrewB.allText(), /chưa có gói ngoại tuyến dùng được/i);
  assert.doesNotMatch(hCrewB.allText(), /Sẵn sàng|Đo tại hiện trường/);
});

test('[P1][46HZQ] 401, 403, and assignment_revoked NEVER fallback to offline bundle even when valid bundle exists on disk', async (t) => {
  const { tmpDir, port, cleanup } = createTempSqlitePort('crew-r4-p1-auth-');
  t.after(cleanup);
  await seedStoredOfflineBundle(tmpDir, port, CREW_A);

  for (const [label, responder, expectedPattern] of [
    ['HTTP 401', (cfg) => { throw problem(cfg, 401, 'unauthenticated'); }, /Phiên đăng nhập không còn hợp lệ/],
    ['HTTP 403', (cfg) => { throw problem(cfg, 403, 'access_forbidden'); }, /không có quyền/i],
    ['assignment_revoked', (cfg) => { throw problem(cfg, 409, 'assignment_revoked'); }, /thu hồi|không còn/i],
    ['M02 foreign crewId', (cfg) => ok(cfg, { ...makeR4TaskSummary({ crewId: CREW_B, state: 'ACCEPTED', actions: ['WORK'] }), defects: [] }, 200, '"AAAAAAAAAAI="'), /thu hồi|không còn/i],
  ]) {
    const h = createCrewUiHarness(async (config) => responder(config), CREW_A, { sqlitePort: port, documentPath: tmpDir });
    const panel = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
    h.renderComponent(() => panel.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet' }));
    await h.flush(6);
    const text = h.allText();
    assert.match(text, expectedPattern, `${label}: must display auth/revoked error`);
    assert.doesNotMatch(text, /Sẵn sàng/, `${label}: MUST NOT fallback to offline bundle`);
    assert.ok(!h.collectNodes().some((n) => n.type === 'Button' && n.props.title === 'Đo tại hiện trường'), `${label}: MUST NOT expose WORK CTA`);
  }
});

test('[CP04.1] M02 denial closes the task after SQLite open fails and survives a cold start with no network', async (t) => {
  const { tmpDir, port, cleanup } = createTempSqlitePort('crew-r4-cp041-authority-');
  t.after(cleanup);
  await seedStoredOfflineBundle(tmpDir, port, CREW_A);
  const vault = new Map();
  const secureStore = {
    getItemAsync: async key => vault.get(key) ?? null,
    setItemAsync: async (key, value) => { vault.set(key, value); },
  };
  let sqliteReady = false;
  const navigator = { onLine: true };
  const h = createCrewUiHarness(async (config) => {
    throw problem(config, 403, 'access_forbidden');
  }, CREW_A, {
    openSqlite: () => {
      if (!sqliteReady) throw Error('SQLite unavailable');
      return port;
    },
    documentPath: tmpDir, globals: { navigator }, secureStore,
  });
  const flow = h.loadTs('src/hooks/useCrewR4TaskFlow.ts');
  let current;
  h.renderComponent(() => { current = flow.useCrewR4TaskFlow(PROJECT_ID, TASK_ID); return null; });
  await h.flush(6);
  assert.equal(current.access, 'unavailable');
  assert.equal(current.detail, null);
  assert.equal(port.raw.prepare('SELECT count(*) AS count FROM local_draft WHERE kind = ?')
    .get('crew_r4_bundle_authority').count, 0);

  sqliteReady = true;
  navigator.onLine = false;
  await current.refresh();
  await h.flush(6);
  assert.equal(current.access, 'unavailable', 'same-process offline retry must not restore revoked access');

  const cold = createCrewUiHarness(async () => assert.fail('Unexpected network call'), CREW_A, {
    sqlitePort: port, documentPath: tmpDir, globals: { navigator }, secureStore,
  });
  const coldFlow = cold.loadTs('src/hooks/useCrewR4TaskFlow.ts');
  cold.renderComponent(() => { current = coldFlow.useCrewR4TaskFlow(PROJECT_ID, TASK_ID); return null; });
  await cold.flush(6);
  assert.equal(current.access, 'unavailable');
  assert.equal(current.bundleRecord, null);
  assert.equal(cold.httpCalls.length, 0);
  assert.equal((await cold.loadTs('app/(crew)/tasks.tsx').loadScopedOfflineCrewTasks()).length, 0);
});

test('[P1][46HZQ] Reconnect online reconciles cleanly and preserves stored bundle & local drafts without auto-replaying mutations', async (t) => {
  const { tmpDir, port, cleanup } = createTempSqlitePort('crew-r4-p1-reconnect-');
  t.after(cleanup);
  await seedStoredOfflineBundle(tmpDir, port, CREW_A);

  // Insert a local draft row to confirm it is preserved across offline open + online reconnect
  port.raw.prepare(`INSERT INTO local_draft (id, kind, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`)
    .run('crew-local-draft-sentinel', 'crew_r4_work_fields', JSON.stringify({ note: 'keep-me' }), '2026-12-17T00:00:00Z', '2026-12-17T00:00:00Z');

  let online = false;
  const h = createCrewUiHarness(async (config) => {
    if (!online) throw new Error('Network Error');
    if (config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}`) {
      return ok(config, {
        ...makeR4TaskSummary({ kind: 'MEASURE', state: 'ACCEPTED', version: 'AAAAAAAAAAI=', actions: ['WORK', 'DOWNLOAD'] }),
        defects: [],
      }, 200, '"AAAAAAAAAAI="');
    }
    throw new Error(`Unexpected mutation or URL during refresh: ${config.method} ${config.url}`);
  }, CREW_A, { sqlitePort: port, documentPath: tmpDir });

  let latestFlow = null;
  const flowMod = h.loadTs('src/hooks/useCrewR4TaskFlow.ts');
  h.renderComponent(() => {
    latestFlow = flowMod.useCrewR4TaskFlow(PROJECT_ID, TASK_ID);
    return null;
  });
  await h.flush(6);
  assert.ok(latestFlow.detail && latestFlow.bundleRecord?.offlineReady, 'Offline open restores valid bundle');
  assert.match(latestFlow.notice ?? '', /xác minh ngoại tuyến/);

  // Reconnect online and refresh
  online = true;
  await latestFlow.refresh();
  await h.flush(6);
  assert.equal(latestFlow.error, null);
  assert.equal(latestFlow.bundleRecord?.offlineReady, true);
  assert.equal(latestFlow.detail?.state, 'ACCEPTED');
  assert.equal(latestFlow.notice, null, 'Online reconciliation clears offline-only banner');
  // Verify ZERO mutation HTTP calls (no POST to M03/M07/M09/M10)
  assert.ok(h.httpCalls.every((c) => c.method === 'GET'), 'Reconnect MUST NEVER auto-replay mutations');
  // Verify local draft sentinel is untouched
  const sentinel = port.raw.prepare(`SELECT payload FROM local_draft WHERE id = ?`).get('crew-local-draft-sentinel');
  assert.equal(JSON.parse(sentinel.payload).note, 'keep-me');
});

test('[P1][46HZQ] Malformed M02, M03, and M05 responses fail closed and NEVER fallback to offline bundle', async (t) => {
  const { tmpDir, port, cleanup } = createTempSqlitePort('crew-r4-p1-malformed-');
  t.after(cleanup);
  await seedStoredOfflineBundle(tmpDir, port, CREW_A);

  // 1. Malformed M02 responses MUST NOT fallback to offline bundle
  const badM02Payloads = [
    null,
    'not-an-object',
    { ...makeR4TaskSummary({ state: '' }), defects: [] },
    { ...makeR4TaskSummary({ actions: 'WORK' }), defects: [] },
    { ...makeR4TaskSummary({ taskId: '70000000-0000-4000-8000-000000009999' }), defects: [] },
    { ...makeR4TaskSummary({ projectId: '72f84201-c001-4000-8000-000000009999' }), defects: [] },
  ];
  for (const payload of badM02Payloads) {
    const h = createCrewUiHarness(async (config) => ok(config, payload, 200, '"AAAAAAAAAAI="'), CREW_A, {
      sqlitePort: port,
      documentPath: tmpDir,
    });
    const panel = h.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
    h.renderComponent(() => panel.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet' }));
    await h.flush(6);
    assert.doesNotMatch(h.allText(), /Sẵn sàng/, `Malformed M02 (${JSON.stringify(payload)}) MUST NOT fallback to offline bundle`);
    assert.ok(h.collectNodes().some((n) => n.type === 'Button' && n.props.title === 'Thử lại'));
  }

  // 2. Malformed M05 response in prepareCrewTaskBundleOfflineR4 fails closed
  const hBadM05 = createCrewUiHarness(async (config) => {
    if (config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/bundle`) {
      return ok(config, { task: { ...makeR4TaskSummary({ state: '', actions: null }) } }, 200, '"AAAAAAAAAAI="');
    }
    throw new Error(`Unexpected ${config.url}`);
  }, CREW_A, { sqlitePort: port, documentPath: tmpDir });
  const flowBadM05 = hBadM05.loadTs('src/hooks/useCrewR4TaskFlow.ts');
  const storeBadM05 = hBadM05.loadTs('src/api/crewTaskR4BundleStore.ts');
  const scope = storeBadM05.buildCrewR4AccountScope({ environment: 'http://mock.local/api/v1', actorId: CREW_A, role: 'REPAIR_CREW' });
  await assert.rejects(
    flowBadM05.prepareCrewTaskBundleOfflineR4({
      port,
      accountScope: scope,
      projectId: PROJECT_ID,
      taskId: TASK_ID,
      assignmentId: ASSIGN_A,
      downloadBytes: async () => new Uint8Array([1, 2, 3]),
    }),
    /crew_r4_response_invalid/,
  );

  // 3. Malformed M03 response (missing state / non-array actions) fails closed with crew_r4_response_invalid
  const hBadM03 = createCrewUiHarness(async (config) => {
    if (config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}`) {
      return ok(config, { ...makeR4TaskSummary({ state: 'OFFERED', actions: ['ACCEPT'] }), defects: [] }, 200, '"AAAAAAAAAAE="');
    }
    if (config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/bundle`) {
      return ok(config, {
        task: makeR4TaskSummary({ state: 'OFFERED', actions: ['ACCEPT'] }),
        evidenceRefs: [],
        preparationToken: 'prep-tok-1',
      }, 200, '"AAAAAAAAAAE="');
    }
    if (config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/accept`) {
      return ok(config, { ...makeR4TaskSummary({ state: '', actions: 'WORK' }) }, 200, '"AAAAAAAAAAI="');
    }
    throw new Error(`Unexpected ${config.url}`);
  }, CREW_A, { sqlitePort: port, documentPath: tmpDir });
  const flowBadM03 = hBadM03.loadTs('src/hooks/useCrewR4TaskFlow.ts');
  const queueMod = hBadM03.loadTs('src/offline/upload-queue.ts');
  await assert.rejects(
    flowBadM03.acceptAndReconcileCrewTaskR4({
      projectId: PROJECT_ID,
      taskId: TASK_ID,
      assignmentId: ASSIGN_A,
      identity: queueMod.currentQueueIdentity(),
      isOnline: true,
      port,
      resolveDevice: async () => ({ deviceId: DEVICE_ID, registrationId: 'reg-1' }),
    }),
    /crew_r4_response_invalid/,
  );
});
