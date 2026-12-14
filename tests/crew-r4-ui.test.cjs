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
        entry.data = { pages, pageParams: [pageParam] };
        entry.error = null;
        entry.isError = false;
        entry.isPending = false;
        const next = opts.getNextPageParam ? opts.getNextPageParam(page, pages) : undefined;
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
        const next = opts.getNextPageParam ? opts.getNextPageParam(last, pages) : undefined;
        if (next != null) await runFetch(next, true);
      },
    };
  }

  function useQuery() {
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
  const useAuthStore = Object.assign((sel) => sel(authState), { getState: () => authState });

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
      TextInput: 'TextInput', Modal: 'Modal', ActivityIndicator: 'ActivityIndicator', ImageBackground: 'ImageBackground',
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
      Uint32Array,
      DataView,
      TextEncoder,
      TextDecoder,
      URL,
      AbortController,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      ...(harnessOpts.globals || {}),
      require: (name) => {
        if (extraMocks[name]) return extraMocks[name];
        if (name === 'react') return { ...react, default: react };
        if (name === 'react-native') return native;
        if (name === 'axios') return axios;
        if (name === 'node:fs') return fs;
        if (name === 'node:os') return os;
        if (name === 'node:path') return path;
        if (name === 'node:crypto') return crypto;
        if (name === 'expo-file-system') {
          if (harnessOpts.expoFsMock) return harnessOpts.expoFsMock;
          return {
            documentDirectory: '/tmp/',
            makeDirectoryAsync: async () => { throw new Error('expo-file-system legacy makeDirectoryAsync removed in SDK 58'); },
            writeAsStringAsync: async () => { throw new Error('expo-file-system legacy writeAsStringAsync removed in SDK 58'); },
          };
        }
        if (name === 'expo-modules-core') return { requireOptionalNativeModule: () => null };
        if (name === 'expo-secure-store') return { getItemAsync: async () => null, setItemAsync: async () => {} };
        if (name === 'expo-crypto') return { CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, digestStringAsync: async () => 'a'.repeat(64) };
        if (name === '../offline/database' || name.endsWith('/offline/database')) {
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
            useLocalSearchParams: () => ({}),
            usePathname: () => '/(crew)/tasks',
          };
        }
        if (name === '@expo/vector-icons') return { MaterialIcons: 'MaterialIcons' };
        if (name === 'react-native-safe-area-context') return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
        if (name.endsWith('/api/client') || name === './client') return { apiClient: client };
        if (name.endsWith('/store/auth')) return { useAuthStore };
        if (name.endsWith('/api/authApi')) return { passwordSessionIdentity: () => JSON.stringify([actorId, 'sid-1']) };
        if (name.endsWith('/utils/uuid')) return { uuidv4: () => `00000000-0000-4000-8000-${String(uuidSeq++).padStart(12, '0')}` };
        if (name.endsWith('/design-tokens')) return require('./helpers/design-tokens.cjs');
        if (name.endsWith('/SafeAreaScreen')) return { SafeAreaScreen: ({ children }) => react.createElement('SafeAreaScreen', {}, children) };
        if (name.endsWith('/AppHeader')) return { AppHeader: 'AppHeader' };
        if (name.endsWith('/Card')) return { Card: ({ children, ...p }) => react.createElement('Card', p, children) };
        if (name.endsWith('/Chip')) return { Chip: 'Chip' };
        if (name.endsWith('/EmptyState')) return { EmptyState: (p) => react.createElement('EmptyState', p) };
        if (name.endsWith('/FAB')) return { FAB: 'FAB' };
        if (name.endsWith('/Button')) return { Button: (p) => react.createElement('Button', p) };
        if (name.endsWith('/InputField')) return { InputField: (p) => react.createElement('InputField', p) };
        if (name.endsWith('/CrewTaskStatus')) return { CrewTaskStatus: 'CrewTaskStatus' };
        if (name.endsWith('/DisplayCodeText')) return { DisplayCodeText: (p) => react.createElement('DisplayCodeText', p) };
        if (name.endsWith('/components/crew/CrewMotion')) return { CrewPressable: 'CrewPressable', CrewContentTransition: ({ children }) => react.createElement('CrewContentTransition', {}, children) };
        if (name.endsWith('/components/crew/CrewHomeTaskPressable')) return { CrewHomeTaskPressable: 'CrewHomeTaskPressable' };
        if (name.endsWith('/components/crew/crewHomeTones')) return { crewHomeModeTone: () => ({ border: '#000', background: '#fff', foreground: '#000' }) };
        if (name.endsWith('/components/crew/crewAdaptiveLayout')) return { crewAdaptiveLayout: () => ({ compact: false, inset: 16, stackedHomeMetrics: false }) };
        if (name.endsWith('/offline/upload-queue')) return { currentQueueIdentity: () => null };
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

  return { loadTs, renderComponent, flush, collectNodes, allText, httpCalls, navPushes, authState, apiClient: client };
}

// ---------------------------------------------------------------------------
// 1. P0-01 RED/GREEN: CrewTasksScreen calls M01 GET /me/crew-tasks (NEVER legacy),
//    handles 503 with error + Retry button, then 200 renders real row and opens M02
// ---------------------------------------------------------------------------

test('[MOCK][P0-01] CrewTasksScreen calls M01 GET /me/crew-tasks (never /me/inspection-tasks), shows 503 + Retry, retries M01 -> 200, opens detail sheet calling M02 with same (projectId, taskId)', async () => {
  let attempt = 0;
  const h = createCrewUiHarness(async (config) => {
    if (config.url === '/me/crew-tasks') {
      attempt += 1;
      if (attempt === 1) throw problem(config, 503, 'service_unavailable');
      return ok(config, { items: [makeR4TaskSummary()], nextCursor: null });
    }
    if (config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}`) {
      return ok(config, { ...makeR4TaskSummary(), defects: [] }, 200, '"AAAAAAAAAAE="');
    }
    throw new Error(`FORBIDDEN LEGACY OR UNEXPECTED URL: ${config.method} ${config.url}`);
  });

  const tasksMod = h.loadTs('app/(crew)/tasks.tsx');
  h.renderComponent(tasksMod.default);
  await h.flush();

  // First call MUST be M01 /me/crew-tasks, NEVER /me/inspection-tasks
  assert.equal(h.httpCalls.length, 1);
  assert.equal(h.httpCalls[0].method, 'GET');
  assert.equal(h.httpCalls[0].url, '/me/crew-tasks');
  assert.equal(h.httpCalls.some((c) => c.url.includes('inspection-tasks')), false);

  // 503 MUST render clear error and Retry action (EmptyState actionLabel='Thử lại')
  const nodesAfter503 = h.collectNodes();
  const emptyError = nodesAfter503.find((n) => n.type === 'EmptyState' && /503|không khả dụng/i.test(String(n.props?.message ?? '')));
  assert.ok(emptyError, 'Expected EmptyState with 503 error message on CrewTasksScreen');
  assert.equal(emptyError.props.actionLabel, 'Thử lại');
  assert.equal(typeof emptyError.props.onAction, 'function');

  // User clicks Retry -> calls M01 again -> 200
  emptyError.props.onAction();
  await h.flush();

  assert.equal(h.httpCalls.length, 2);
  assert.equal(h.httpCalls[1].url, '/me/crew-tasks');

  // Real row is rendered and tapping it opens the detail bottom sheet & calls M02 with exact (projectId, taskId)
  const taskButton = h.collectNodes().find((n) => n.type === 'CrewHomeTaskPressable' && typeof n.props?.onPress === 'function');
  assert.ok(taskButton, 'Expected real R4 task row to render after M01 200');
  taskButton.props.onPress();
  await h.flush();

  const m02Call = h.httpCalls.find((c) => c.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}`);
  assert.ok(m02Call, 'Expected M02 GET /projects/{projectId}/crew-tasks/{taskId} when opening detail sheet');
  assert.equal(m02Call.method, 'GET');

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
// ---------------------------------------------------------------------------

test('[MOCK][P0-01] CrewHomeScreen calls M01 GET /me/crew-tasks (never /me/inspection-tasks), retries after 503, navigates Xem tất cả', async () => {
  let attempt = 0;
  const h = createCrewUiHarness(async (config) => {
    if (config.url === '/me/crew-tasks') {
      attempt += 1;
      if (attempt === 1) throw problem(config, 503, 'service_unavailable');
      return ok(config, { items: [makeR4TaskSummary()], nextCursor: null });
    }
    throw new Error(`FORBIDDEN LEGACY OR UNEXPECTED URL: ${config.method} ${config.url}`);
  });

  const homeMod = h.loadTs('app/(crew)/home.tsx');
  h.renderComponent(homeMod.default);
  await h.flush();

  assert.equal(h.httpCalls.length, 1);
  assert.equal(h.httpCalls[0].url, '/me/crew-tasks');
  assert.match(h.allText(), /503|không khả dụng/i);

  // User presses Retry button on Home
  const retryBtn = h.collectNodes().find((n) => n.props?.accessibilityLabel === 'Thử lại' && typeof n.props?.onPress === 'function');
  assert.ok(retryBtn, 'Expected Thử lại button on Home after 503');
  retryBtn.props.onPress();
  await h.flush();

  assert.equal(h.httpCalls.length, 2);
  assert.equal(h.httpCalls[1].url, '/me/crew-tasks');

  // Press "Xem tất cả"
  const seeAll = h.collectNodes().find((n) => n.props?.accessibilityLabel === 'Xem tất cả nhiệm vụ');
  assert.ok(seeAll);
  seeAll.props.onPress();
  assert.equal(h.navPushes[0], '/(crew)/tasks');
});

// ---------------------------------------------------------------------------
// 3. P0-01: Full R4 Task Flow (M02 -> M03/M04 online-only, lost-response M02 reconcile,
//    M05/M06 real SQLite + disk bundle store, M07/M08/M09/M10)
// ---------------------------------------------------------------------------

test('[MOCK][P0-01] useCrewR4TaskFlow orchestrates M02->M03/M04 online-only, lost-response reconcile, M05/M06 durable bundle store, and M09/M10 completion', async () => {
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

  let acceptCalls = 0;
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
      acceptCalls += 1;
      // Simulate server accepted, then response lost on network!
      taskState = 'ACCEPTED';
      throw new Error('network_timeout_after_accept');
    }
    if (config.method === 'get' && config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/bundle`) {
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
      return ok(config, {
        contentUrl: 'http://storage.local/ref-1.png',
        expiresAt: '2026-12-14T00:00:00Z',
        mediaType: 'image/png',
        checksumSha256: refSha,
      });
    }
    throw new Error(`Unexpected ${config.method} ${config.url}`);
  });

  try {
    const flowMod = h.loadTs('src/hooks/useCrewR4TaskFlow.ts');
    const accountScope = 'http://mock.local/api/v1|' + CREW_A + '|REPAIR_CREW';

    // 1. Offline accept MUST be blocked (never POSTs, never queues)
    await assert.rejects(
      () => flowMod.acceptAndReconcileCrewTaskR4({
        projectId: PROJECT_ID,
        taskId: TASK_ID,
        assignmentId: ASSIGN_A,
        deviceId: DEVICE_ID,
        etag: '"AAAAAAAAAAE="',
        isOnline: false,
      }),
      /crew_r4_accept_online_only/,
    );
    assert.equal(acceptCalls, 0);

    // 2. Online accept with lost response reconciles via M02 matching assignmentId (no blind second POST!)
    const accepted = await flowMod.acceptAndReconcileCrewTaskR4({
      projectId: PROJECT_ID,
      taskId: TASK_ID,
      assignmentId: ASSIGN_A,
      deviceId: DEVICE_ID,
      etag: '"AAAAAAAAAAE="',
      isOnline: true,
    });
    assert.equal(acceptCalls, 1);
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
    completeSurveyZeroFindings: async () => {},
    submitNormalRound: async () => {},
  });

  const makeReadyBundle = (kind) => ({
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
    ['SURVEY', 'Mở chuyến khảo sát', '/(crew)/field-discovery'],
    ['MEASURE', 'Đo tại hiện trường', '/(crew)/field-review'],
    ['FIELD', 'Xác minh điểm', '/(crew)/field-review'],
    ['NORMAL', 'Xem gói sửa chữa', '/(crew)/progress'],
  ];
  for (const [kind, expectedLabel, expectedRoute] of expectedByKind) {
    const resolved = panelMod.resolveCrewR4PrimaryAction(
      { state: 'ACCEPTED', kind, actions: ['WORK'] },
      { offlineReady: true },
    );
    assert.equal(resolved.kind, 'work');
    assert.equal(resolved.label, expectedLabel);
    assert.equal(resolved.route, expectedRoute);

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

  // 5. SUBMITTED -> Xem hàng đợi (navigates to /(crew)/sync)
  h.renderComponent(() => panelMod.CrewR4TaskWorkflowPanel({
    projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet',
    flowOverride: makeFlow({ state: 'SUBMITTED', actions: [] }, makeReadyBundle('NORMAL')),
  }));
  out = assertNoTechLeak('SUBMITTED');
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
          sameQueueIdentity: (a, b) => a?.actor === b?.actor && a?.scope === b?.scope,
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
  const dev1 = await flowA.resolveRegisteredCrewR4Device(PROJECT_ID);
  assert.equal(dev1.deviceId, DEV_ID_A);
  assert.equal(dev1.registrationId, REG_ID_A);
  assert.notEqual(dev1.deviceId, dev1.registrationId, 'deviceId must be distinct from registrationId');

  // Reopen: resolves exact same deviceId
  const dev2 = await flowA.resolveRegisteredCrewR4Device(PROJECT_ID);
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
  const reconciled = await flowA.acceptAndReconcileCrewTaskR4({
    projectId: PROJECT_ID,
    taskId: TASK_ID,
    assignmentId: ASSIGN_A,
    deviceId: dev1.deviceId,
    etag: '"AAAAAAAAAAE="',
    isOnline: true,
  });
  assert.equal(reconciled.reconciledFromM02, true);
  assert.equal(reconciled.task.state, 'ACCEPTED');
  const acceptPosts = hA.httpCalls.filter((c) => c.url.endsWith('/accept'));
  assert.equal(acceptPosts.length, 1, 'Must NOT send a second M03 POST after lost response');
  assert.equal(acceptPosts[0].body.deviceId, DEV_ID_A, 'M03 payload must use registered deviceId');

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
      task: makeR4TaskSummary({ kind: 'MEASURE', state: 'ACCEPTED', version }),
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
    const hCold = createCrewUiHarness(adapter, CREW_A, { sqlitePort: port });
    const panelMod = hCold.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
    hCold.renderComponent(() => panelMod.CrewR4TaskWorkflowPanel({ projectId: PROJECT_ID, taskId: TASK_ID, presentation: 'sheet' }));
    await hCold.flush(6);
    const intactText = hCold.allText();
    const intactBtns = hCold.collectNodes().filter((n) => n.type === 'Button').map((n) => n.props.title).join(' ');
    assert.match(intactText, /Sẵn sàng/, 'Cold-start offline with intact file must restore detail & show Sẵn sàng');
    assert.match(intactBtns, /Đo tại hiện trường/, 'Cold-start offline must restore valid work action');

    // Cold-start offline with SAME-SIZE TAMPERED file ("abd" vs "abc") -> INCOMPLETE, detail still restored, local drafts preserved
    fs.writeFileSync(localPath, Buffer.from('abd'));
    const hTamper = createCrewUiHarness(adapter, CREW_A, { sqlitePort: port });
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
// 8. P0.3 RED/GREEN: End-to-end Crew submission pipeline (offline/sync -> M31 -> M30 -> M07 -> M08 -> M09/M10)
//    No duplicate evidence on mid-flight network drop + retry; Fast Track auto-volume + signed timestamps
// ---------------------------------------------------------------------------

test('[MOCK][P0.3] End-to-end R4 submission: offline/sync -> M31 -> M30 -> M07 -> M08 -> M09/M10 with retry idempotency and Fast Track auto-volume', async () => {
  const m31Calls = [];
  const m30Calls = [];
  const m07Calls = [];
  let failFirstM07 = true;

  const h = createCrewUiHarness(async (config) => {
    if (config.url === `/projects/${PROJECT_ID}/offline/sync`) {
      return ok(config, { batchId: 'sync-1', items: [{ originId: 'orig-1', state: 'ADMITTED', durableAcknowledgment: true }] });
    }
    if (config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/capture-admissions`) {
      const body = JSON.parse(config.data);
      m31Calls.push({ body, key: config.headers['Idempotency-Key'] });
      return ok(config, { admissionId: `adm-${body.captureOriginId}`, captureOriginId: body.captureOriginId, uploadTargetId: `tgt-${body.captureOriginId}` }, 201);
    }
    if (config.url === '/offline/uploads') {
      const body = JSON.parse(config.data);
      m30Calls.push({ body, key: config.headers['Idempotency-Key'] });
      return ok(config, { uploadId: `up-${body.captureOriginId}`, fileId: `file-${body.captureOriginId}`, status: 'VERIFIED' }, 201);
    }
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
    route: { routeId: ROUTE_ID, geometryVersion: 'v1', centerline: [], sections: [{ sectionId: 's1', fromM: 0, toM: 500, widthM: 5 }] },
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

  const sessionCache = new Map();
  const submissionArgs = {
    bundle,
    verifiedDeviceId: DEVICE_ID,
    etag: '"AAAAAAAAAAI="',
    batchId: '70000000-0000-4000-8000-000000000901',
    idempotencyKey: '70000000-0000-4000-8000-000000000902',
    admittedPhotos: sessionCache,
    syncOfflineJournal: async () => {
      await h.apiClient.post(`/projects/${PROJECT_ID}/offline/sync`, { batchId: 'sync-1' });
    },
    entries: [
      {
        clientResultId: '70000000-0000-4000-8000-000000000910',
        kind: 'FAST_TRACK',
        defectId: '70000000-0000-4000-8000-000000000055',
        code: 'POTHOLE',
        measurements: { lengthMm: 300, widthMm: 200, depthMm: 50, checklist: { dry_base: true } },
        before: beforePhotos,
        after: afterPhotos,
      },
    ],
  };

  // Attempt 1: drops network on M07 after M31/M30 completed
  await assert.rejects(() => flowMod.syncAndSubmitCrewTaskR4(submissionArgs), /Network Error/);
  assert.equal(m31Calls.length, 6, '6 photos admitted once via M31');
  assert.equal(m30Calls.length, 6, '6 photos uploaded once via M30');
  assert.equal(m07Calls.length, 1);

  // Attempt 2: retry must NOT duplicate M31/M30 and must reuse exact same M07 batchId + Idempotency-Key
  const done = await flowMod.syncAndSubmitCrewTaskR4(submissionArgs);
  assert.equal(m31Calls.length, 6, 'Retry must NOT duplicate M31 admissions');
  assert.equal(m30Calls.length, 6, 'Retry must NOT duplicate M30 uploads');
  assert.equal(m07Calls.length, 2);
  assert.equal(m07Calls[0].body.batchId, m07Calls[1].body.batchId, 'Retry M07 must keep same batchId');
  assert.equal(m07Calls[0].key, m07Calls[1].key, 'Retry M07 must keep same Idempotency-Key');
  // Auto-computed pothole volumeM3 (300*200*50 / 1e9 = 0.003000000) + signed photo max timestamps
  const sentEntry = m07Calls[1].body.entries[0];
  assert.equal(sentEntry.measurements.volumeM3, '0.003000000');
  assert.equal(sentEntry.performedAt, '2026-12-14T09:03:00Z');
  assert.equal(sentEntry.finishedAt, '2026-12-14T09:23:00Z');
  assert.equal(done.finalized.data.state, 'COMPLETED');

  // Device mismatch after app reopen -> fails closed before any HTTP call
  await assert.rejects(
    () => flowMod.syncAndSubmitCrewTaskR4({ ...submissionArgs, verifiedDeviceId: '70000000-0000-4000-8000-000000009999' }),
    /offline_device_mismatch/,
  );

  // UI-driven submission via CrewR4TaskWorkflowPanel: open workspace -> add 3 before photos -> submit -> calls M31/M30/M07/M08/M09
  const uiCalls = [];
  const hUi = createCrewUiHarness(async (config) => {
    uiCalls.push(config.url);
    if (config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}`) {
      return ok(config, { ...makeR4TaskSummary({ kind: 'FIELD', state: 'ACCEPTED', version: 'AAAAAAAAAAI=' }), defects: [] }, 200, '"AAAAAAAAAAI="');
    }
    if (config.url.endsWith('/capture-admissions')) {
      const body = JSON.parse(config.data);
      return ok(config, { admissionId: `adm-${body.captureOriginId}`, captureOriginId: body.captureOriginId, uploadTargetId: `tgt-${body.captureOriginId}` }, 201);
    }
    if (config.url === '/offline/uploads') {
      const body = JSON.parse(config.data);
      return ok(config, { uploadId: `up-${body.captureOriginId}`, fileId: `file-${body.captureOriginId}`, status: 'VERIFIED' }, 201);
    }
    if (config.url.endsWith('/result-batches')) {
      const body = JSON.parse(config.data);
      return ok(config, {
        batchId: body.batchId,
        receipts: body.entries.map((e) => ({ clientResultId: e.clientResultId, resultId: 'res-field-1', defectId: null, status: 'ACCEPTED', code: null, localDefectId: null, timing: null })),
        normalReviewReady: false, routeReleased: false,
      });
    }
    if (config.url.endsWith('/progress')) {
      return ok(config, {
        taskId: TASK_ID, assignmentId: ASSIGN_A, round: 1,
        receivedIds: ['res-field-1'], pendingDefectIds: [], pendingVerificationTargetIds: [],
        reworkDefectIds: [], requiredResultIds: ['res-field-1'], submitted: false,
        version: 'AAAAAAAAAAN=', nextRound: null, nextEndsAt: null, routeReleased: false,
        roundDueAt: '2026-12-18T00:00:00Z', batches: [], history: [], timing: null,
      }, 200, '"AAAAAAAAAAN="');
    }
    if (config.url.endsWith('/complete')) {
      return ok(config, { taskId: TASK_ID, state: 'COMPLETED', version: 'AAAAAAAAAAO=', routeReleased: true, timing: { dueAt: '2026-12-18T00:00:00Z', finishedAt: '2026-12-14T10:00:00Z', receivedAt: '2026-12-14T10:01:00Z', workLate: false, syncLate: false, lateReason: null } }, 200, '"AAAAAAAAAAO="');
    }
    throw new Error(`Unexpected ${config.url}`);
  });
  const panelUiMod = hUi.loadTs('src/components/crew/CrewR4TaskWorkflowPanel.tsx');
  const flowUiMod = hUi.loadTs('src/hooks/useCrewR4TaskFlow.ts');
  const fieldBundle = {
    ...bundle,
    task: makeR4TaskSummary({ kind: 'FIELD', state: 'ACCEPTED', version: 'AAAAAAAAAAI=' }),
    verificationTargets: [{ pointId: '70000000-0000-4000-8000-000000000088' }],
  };
  let submittedEntries = null;
  hUi.renderComponent(() => panelUiMod.CrewR4TaskWorkflowPanel({
    projectId: PROJECT_ID,
    taskId: TASK_ID,
    presentation: 'sheet',
    flowOverride: {
      detail: { ...fieldBundle.task, defects: [], actions: ['WORK'] },
      etag: '"AAAAAAAAAAI="',
      bundleRecord: { offlineReady: true, readinessStatus: 'OFFLINE_READY', round: 1, bundle: fieldBundle },
      missingFileIds: [],
      progress: null,
      registeredDevice: { deviceId: DEVICE_ID, registrationId: 'reg-1' },
      loading: false,
      busy: false,
      error: null,
      notice: null,
      refresh: async () => {},
      accept: async () => {},
      decline: async () => {},
      downloadBundle: async () => {},
      loadProgress: async () => {},
      completeSurveyZeroFindings: async () => {},
      submitNormalRound: async () => {},
      submitWorkResult: async ({ entries }) => {
        submittedEntries = entries;
        await flowUiMod.syncAndSubmitCrewTaskR4({
          bundle: fieldBundle,
          verifiedDeviceId: DEVICE_ID,
          etag: '"AAAAAAAAAAI="',
          entries,
        });
      },
    },
  }));
  const openBtn = hUi.collectNodes().find((n) => n.type === 'Button' && n.props?.title === 'Xác minh điểm');
  assert.ok(openBtn, 'Must render Xác minh điểm CTA');
  openBtn.props.onPress();
  await hUi.flush();
  for (let i = 0; i < 3; i += 1) {
    const addBtn = hUi.collectNodes().find((n) => n.type === 'Button' && String(n.props?.title).startsWith('Thêm ảnh trước'));
    assert.ok(addBtn);
    addBtn.props.onPress();
    await hUi.flush();
  }
  const submitBtn = hUi.collectNodes().find((n) => n.type === 'Button' && n.props?.title === 'Gửi và chốt hồ sơ');
  assert.ok(submitBtn, 'Must render Gửi và chốt hồ sơ CTA');
  await submitBtn.props.onPress();
  await hUi.flush();
  assert.ok(Array.isArray(submittedEntries) && submittedEntries.length === 1);
  assert.equal(submittedEntries[0].kind, 'VERIFICATION');
  assert.equal(submittedEntries[0].outcome, 'DEFECT_FOUND');
  assert.equal(submittedEntries[0].round, undefined, 'FIELD verification must NEVER send round');
  assert.ok(uiCalls.some((u) => u.endsWith('/capture-admissions')));
  assert.ok(uiCalls.includes('/offline/uploads'));
  assert.ok(uiCalls.some((u) => u.endsWith('/result-batches')));
  assert.ok(uiCalls.some((u) => u.endsWith('/progress')));
  assert.ok(uiCalls.some((u) => u.endsWith('/complete')));
});

// ---------------------------------------------------------------------------
// 9. P1 RED/GREEN: CrewHomeScreen matches RoadGuard-Crew-Preview-390.html
//    Compact header, today progress, week calendar, 2 quick links (Nhận việc, Chụp ảnh),
//    and unified bottom sheet (CrewR4TaskWorkflowPanel presentation="sheet") preserving state on close
// ---------------------------------------------------------------------------

test('[MOCK][P1] CrewHomeScreen renders compact progress, week calendar, 2 quick links, and opens unified detail sheet preserving state', async () => {
  const h = createCrewUiHarness(async (config) => {
    if (config.url === '/me/crew-tasks') {
      return ok(config, {
        items: [
          makeR4TaskSummary({ taskId: TASK_ID, state: 'OFFERED', endsAt: new Date().toISOString() }),
        ],
        nextCursor: null,
      });
    }
    if (config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}`) {
      return ok(config, { ...makeR4TaskSummary({ state: 'OFFERED' }), defects: [] }, 200, '"AAAAAAAAAAE="');
    }
    throw new Error(`Unexpected ${config.url}`);
  });

  const homeMod = h.loadTs('app/(crew)/home.tsx');
  h.renderComponent(homeMod.default);
  await h.flush();

  const text = h.allText();
  const nodes = h.collectNodes();

  // No giant terrain hero ImageBackground pushing list down
  assert.equal(
    nodes.some((n) => n.props?.testID === 'crew-home-terrain-hero'),
    false,
    'CrewHomeScreen must not render tall terrain hero ImageBackground',
  );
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
    h.httpCalls.some((c) => c.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}`),
    'Opening unified sheet from Home must call M02',
  );
});
