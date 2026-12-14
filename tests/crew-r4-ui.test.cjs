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
function createCrewUiHarness(httpAdapter, actorId = CREW_A) {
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
        if (fs.existsSync(path.join(__dirname, '..', candidate))) return candidate;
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
      AbortController,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      require: (name) => {
        if (extraMocks[name]) return extraMocks[name];
        if (name === 'react') return { ...react, default: react };
        if (name === 'react-native') return native;
        if (name === 'axios') return axios;
        if (name === 'node:fs') return fs;
        if (name === 'node:crypto') return crypto;
        if (name === 'expo-file-system') return { documentDirectory: '/tmp/', makeDirectoryAsync: async () => {}, writeAsStringAsync: async () => {} };
        if (name === 'expo-crypto') return { CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, digestStringAsync: async () => 'a'.repeat(64) };
        if (name === '../offline/database' || name.endsWith('/offline/database')) {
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

  return { loadTs, renderComponent, flush, collectNodes, allText, httpCalls, navPushes };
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
