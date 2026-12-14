const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const axios = require('axios');
const ts = require('typescript');
const { deferred, screen } = require('./helpers/roadfe-screen.cjs');
const { loadPreviewModule } = require('./helpers/reporter-preview-files.cjs');

const fixtureIds = {
  before: '00000000-0000-4000-8000-000000000001',
  after: '00000000-0000-4000-8000-000000000002',
};
const origin = '00000000-0000-4000-8000-000000000003';
const context = { actor: 'crew-a', scope: 'session-a', environment: 'qa', projectId: 'project', taskId: 'task' };
const fixtureBytes = {
  [fixtureIds.before]: Uint8Array.of(0xff, 0xd8, 1, 2, 0xff, 0xd9),
  [fixtureIds.after]: Uint8Array.of(0xff, 0xd8, 3, 4, 0xff, 0xd9),
};
const checksum = bytes => createHash('sha256').update(bytes).digest('hex');

function load(file, modules = {}) {
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, {
    module, exports: module.exports, setTimeout, clearTimeout, Uint8Array, AbortController, TextDecoder,
    require(name) {
      assert.ok(Object.hasOwn(modules, name), `Unexpected preview dependency: ${name}`);
      return modules[name];
    },
  }, { filename: file });
  return module.exports;
}

function previewFixture() {
  const files = new Map(), reads = [], loads = [], localReads = [];
  let next = 0;
  const apiClient = axios.create({ baseURL: 'https://preview.invalid', timeout: 50 });
  apiClient.interceptors.request.use(config => {
    config.headers.set('Authorization', 'Bearer synthetic-test-only');
    return config;
  });
  const fixture = {
    active: context,
    metadata: async (_project, _task, id, signal) => {
      reads.push({ id, signal });
      return { fileId: id, state: 'VERIFIED', checksum: checksum(fixtureBytes[id]).toUpperCase(),
        mediaType: 'image/jpeg', sizeBytes: fixtureBytes[id].byteLength };
    },
    respond: async (id) => new Response(fixtureBytes[id], { headers: { 'content-type': 'image/jpeg' } }),
    write: async (uri, bytes) => { files.set(uri, bytes); },
    capture: undefined,
    readLocal: async () => Uint8Array.from(fixtureBytes[fixtureIds.before]),
  };
  const modules = {
    axios,
    'expo-crypto': { randomUUID: () => `test-${++next}` },
    'expo/fetch': { fetch: async (url, options) => {
      const id = url.split('/').at(-2);
      loads.push(id);
      assert.equal(options.method, 'GET');
      assert.equal(options.headers.Authorization, 'Bearer synthetic-test-only');
      assert.equal(options.credentials, 'omit');
      assert.equal(options.redirect, 'error');
      return fixture.respond(id, options.signal);
    } },
    'expo-file-system': { Paths: { cache: 'cache', document: 'private' },
      Directory: class { constructor(dir, name) { this.uri = `${dir}/${name}`; } }, File: class {
      constructor(dir, file) { this.uri = `${dir.uri ?? dir}/${file}`; }
      get exists() { return files.has(this.uri); }
      get size() { return files.get(this.uri)?.byteLength ?? 0; }
      create() { files.set(this.uri, new Uint8Array()); }
      write(bytes) { return fixture.write(this.uri, bytes); }
      async arrayBuffer() { return Uint8Array.from(files.get(this.uri)).buffer; }
      async bytes() { return Uint8Array.from(files.get(this.uri)); }
      delete() { files.delete(this.uri); }
    } },
    './client': { apiClient },
    './crewApi': {
      fieldEvidencePath: (project, task, id) => `/projects/${project}/field-inspection-tasks/${task}/evidence/${id}`,
      getFieldEvidenceReal: (...args) => fixture.metadata(...args),
      isCrewResourceId: id => id === origin || Object.hasOwn(fixtureBytes, id),
    },
    './crewFieldDraft': {
      currentFieldContext: () => fixture.active,
      readFieldPreviewCapture: async (_context, captureOriginId, fileId, _originalActorId, check) => {
        check();
        assert.equal(captureOriginId, origin);
        const capture = fixture.capture;
        return capture?.id === captureOriginId && capture?.upload?.fileId === fileId ? capture : undefined;
      },
    },
    './crewMediaVault': { readCrewPhotoBytes: async (_context, capture, current) => {
      assert.ok(current());
      localReads.push(capture.id);
      return fixture.readLocal();
    } },
    './uploads': { sha256HexOfBytes: async bytes => checksum(bytes) },
    '../store/auth': { useAuthStore: { subscribe() {} } },
  };
  modules['./evidencePreviewFiles'] = loadPreviewModule('evidencePreviewFiles', modules, {
    setTimeout: (callback, delay) => setTimeout(callback, delay).unref(),
  });
  modules['./evidencePreviewTransport'] = loadPreviewModule('evidencePreviewTransport', modules, {
    setTimeout: (callback, delay) => setTimeout(callback, delay === 25_000 || delay === 15_000 ? 50 : delay),
  });
  const preview = load('src/api/crewEvidencePreview.ts', modules);
  const cache = preview.createCrewEvidencePreviewCache();
  const open = (id = fixtureIds.before, signal = new AbortController().signal, evidence = {}) =>
    cache.open(context, { fileId: id, checksumSha256: checksum(fixtureBytes[id]), captureOriginId: origin,
      purpose: 'BEFORE', mediaType: 'image/jpeg', ...evidence }, signal);
  return { fixture, cache, files, loads, reads, localReads, open, message: preview.crewEvidencePreviewMessage };
}

const savedCapture = (overrides = {}) => ({
  id: origin, verified: true, upload: { fileId: fixtureIds.before, status: 'VERIFIED' },
  size: fixtureBytes[fixtureIds.before].length, checksum: checksum(fixtureBytes[fixtureIds.before]),
  mediaType: 'image/jpeg', purpose: 'BEFORE', vault: { assetId: 'fixture-vault' }, ...overrides,
});

test('Crew preview lookup scopes draft reads and refuses reassignment or unbound historical custody', async () => {
  const live = { ...context, scope: JSON.stringify([context.actor, 'sid-current']) };
  const historical = JSON.stringify([context.actor, 'sid-old']);
  const key = `t05b:${JSON.stringify([live.environment, live.actor, live.projectId, live.taskId])}`;
  const oldKey = `${key}:${JSON.stringify(historical)}`;
  const payload = (changes = {}) => JSON.stringify({
    ...live, scope: historical, measurements: [], captures: [savedCapture()], ...changes,
  });
  const queries = [];
  let ended = false;
  let rows = [
    { id: oldKey, payload: payload({ actor: 'crew-b' }) },
    { id: key, payload: payload() },
  ];
  const { readFieldPreviewCapture } = load('src/api/crewFieldDraft.ts', {
    'expo-crypto': {}, 'expo-file-system': {}, '../store/auth': {}, './authApi': {}, './client': {},
    './uploads': {}, './crewApi': {}, '../utils/photoGps': {}, './crewEvidenceCoordinates': {},
    './crewRepairHistory': {}, './crewMediaVault': {}, './uploadPartUrlRenewal': {}, './crewFieldReadback': {},
    '../offline/upload-queue': { currentQueueIdentity: () => ({ ...live, role: 'REPAIR_CREW' }) },
    './crewAssignmentAuthority': { hasCrewAssignmentEnded: async () => ended },
    '../offline/database': { openDatabase: () => ({
      getAllAsync: async (_sql, ...args) => { queries.push(args); return rows; },
    }) },
  });
  const read = (actor, check = () => {}) => readFieldPreviewCapture(live, origin, fixtureIds.before, actor, check);
  assert.equal(await read('crew-b'), undefined);
  assert.equal(queries.length, 0);
  assert.equal(await read(undefined), undefined);
  assert.equal(queries[0][2], `${key}:${JSON.stringify(live.scope)}`);
  assert.equal((await read(live.actor))?.id, origin);
  assert.deepEqual(queries[1], ['T05B_FIELD', key, key, `${key}:`, `${key};`]);
  rows = [{ id: `${oldKey}:another-generation`, payload: payload({ taskId: 'elsewhere' }) }];
  assert.equal(await read(live.actor), undefined);
  ended = true;
  assert.equal(await read(live.actor), undefined);
  assert.equal(queries.length, 3);
});

test('Crew preview reauthorizes vault bytes before caching, then serves the verified cache', async () => {
  const f = previewFixture();
  f.fixture.capture = savedCapture();
  const uri = await f.open();
  assert.deepEqual(f.files.get(uri), fixtureBytes[fixtureIds.before]);
  assert.equal(await f.open(), uri);
  assert.deepEqual(f.localReads, [origin]);
  assert.equal(f.reads.length, 2);
  assert.equal(f.loads.length, 0);
  f.cache.release();
  assert.equal(f.files.size, 0);
});

test('Crew preview may use an exact private staged capture and preserves the original', async () => {
  const f = previewFixture();
  const uri = `private/crew-field/${origin}.jpg`;
  f.files.set(uri, fixtureBytes[fixtureIds.before]);
  f.fixture.capture = savedCapture({ uri, vault: undefined });
  const preview = await f.open();
  assert.notEqual(preview, uri);
  assert.equal(f.loads.length, 0);
  f.cache.release();
  assert.deepEqual([...f.files.keys()], [uri]);
});

for (const [label, overrides] of [
  ['different fileId', { upload: { fileId: fixtureIds.after, status: 'VERIFIED' } }],
  ['different origin', { id: fixtureIds.after }],
  ['different size', { size: 5 }],
  ['different checksum', { checksum: 'a'.repeat(64) }],
  ['different MIME', { mediaType: 'image/png' }],
]) {
  test(`Crew preview ignores local provenance with ${label}`, async () => {
    const f = previewFixture();
    f.fixture.capture = savedCapture(overrides);
    await f.open();
    assert.deepEqual(f.loads, [fixtureIds.before]);
    assert.equal(f.localReads.length, 0);
  });
}

test('Crew preview does not open local bytes for another evidence actor', async () => {
  const f = previewFixture();
  f.fixture.capture = savedCapture();
  await f.open(fixtureIds.before, undefined, { originalActorId: 'crew-b' });
  assert.deepEqual(f.loads, [fixtureIds.before]);
  assert.equal(f.localReads.length, 0);
});

for (const problem of ['lost vault key', 'changed bytes']) {
  test(`Crew preview falls back to authorized content for ${problem}`, async () => {
    const f = previewFixture();
    f.fixture.capture = savedCapture();
    f.fixture.readLocal = async () => {
      if (problem === 'lost vault key') throw Error('media_key_unavailable');
      return new Uint8Array(fixtureBytes[fixtureIds.before].length);
    };
    await f.open();
    assert.deepEqual(f.localReads, [origin]);
    assert.deepEqual(f.loads, [fixtureIds.before]);
  });
}

for (const status of [403, 404, 409]) {
  test(`Crew preview refuses local and network reads on metadata HTTP ${status}`, async () => {
    const f = previewFixture();
    f.fixture.capture = savedCapture();
    const denied = Object.assign(Error('denied'), { response: { status } });
    f.fixture.metadata = async () => { throw denied; };
    await assert.rejects(f.open(), denied);
    assert.equal(f.localReads.length + f.loads.length + f.files.size, 0);
  });
}

for (const interruption of ['session changed', 'abort', 'blur']) {
  test(`Crew preview discards a pending local read on ${interruption}`, async () => {
    const f = previewFixture(), started = deferred(), read = deferred(), controller = new AbortController();
    f.fixture.capture = savedCapture();
    f.fixture.readLocal = () => { started.resolve(); return read.promise; };
    const result = assert.rejects(f.open(fixtureIds.before, controller.signal), /field_session_changed|field_preview_cancelled/);
    await started.promise;
    if (interruption === 'session changed') f.fixture.active = { ...context, scope: 'session-b' };
    if (interruption === 'abort') controller.abort();
    if (interruption === 'blur') f.cache.release();
    read.resolve(Uint8Array.from(fixtureBytes[fixtureIds.before]));
    await result;
    assert.equal(f.loads.length + f.files.size, 0);
  });
}

test('Crew preview reads both verified byte streams and reauthorizes a cache hit', async () => {
  const f = previewFixture();
  const before = await f.open(fixtureIds.before);
  const after = await f.open(fixtureIds.after);
  assert.notEqual(before, after);
  assert.deepEqual(f.files.get(before), fixtureBytes[fixtureIds.before]);
  assert.deepEqual(f.files.get(after), fixtureBytes[fixtureIds.after]);
  assert.equal(await f.open(fixtureIds.before), before);
  assert.equal(f.reads.length, 3);
  assert.deepEqual(f.loads, [fixtureIds.before, fixtureIds.after]);
  f.cache.release();
  assert.equal(f.files.size, 0);
});

for (const status of [401, 403, 404, 409, 503]) {
  test(`Crew preview reports content HTTP ${status} even after VERIFIED metadata`, async () => {
    const f = previewFixture();
    f.fixture.respond = async () => Response.json({ code: 'fixture_problem' }, { status });
    await assert.rejects(f.open(), error => {
      assert.equal(error.response.status, status);
      assert.equal(error.response.data.code, 'fixture_problem');
      assert.notEqual(f.message(error), f.message(null));
      return true;
    });
    assert.equal(f.files.size, 0);
  });
}

for (const [bytes, mime, problem] of [
  [[1, 2, 3], 'image/jpeg', /field_preview_size/],
  [[1, 2, 3, 4, 5, 6, 7], 'image/jpeg', /field_preview_size/],
  [[1, 2, 3, 4, 5, 6], 'image/jpeg', /field_checksum_mismatch/],
  [[1, 2, 3, 4, 5, 6], 'text/html', /field_preview_mime/],
]) {
  test(`Crew preview rejects ${bytes.length} bytes of ${mime} with ${problem}`, async () => {
    const f = previewFixture();
    f.fixture.respond = async () => new Response(Uint8Array.from(bytes), { headers: { 'content-type': mime } });
    await assert.rejects(f.open(), problem);
    assert.equal(f.files.size, 0);
  });
}

test('Crew preview times out and a later retry revalidates metadata', async () => {
  const f = previewFixture();
  const respond = f.fixture.respond;
  f.fixture.respond = (_id, signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(Error('aborted'))));
  await assert.rejects(f.open(), { code: 'ECONNABORTED' });
  f.fixture.respond = respond;
  await f.open();
  assert.equal(f.reads.length, 2);
  assert.equal(f.files.size, 1);
});

test('Crew preview aborts a stalled body after receiving its first byte', async () => {
  const f = previewFixture();
  f.fixture.respond = async (_id, signal) => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(Uint8Array.of(1));
      signal.addEventListener('abort', () => controller.error(Error('aborted')), { once: true });
    },
  }), { headers: { 'content-type': 'image/jpeg' } });
  await assert.rejects(f.open(), { code: 'ECONNABORTED' });
  assert.equal(f.loads.length, 1);
  assert.equal(f.files.size, 0);
});

for (const interruption of ['abort', 'actor change', 'partial write', 'write rejection']) {
  test(`Crew preview cleans up its file on ${interruption}`, async () => {
    const f = previewFixture(), controller = new AbortController(), writing = deferred();
    f.fixture.write = async (uri, bytes) => {
      f.files.set(uri, bytes.subarray(0, 2));
      if (interruption === 'abort') controller.abort();
      if (interruption === 'actor change') f.fixture.active = { ...context, actor: 'crew-b', scope: 'session-b' };
      if (interruption === 'write rejection') throw Error('disk failure');
      await writing.promise;
    };
    const result = assert.rejects(f.open(fixtureIds.before, controller.signal),
      /field_preview_cancelled|field_session_changed|field_preview_write/);
    writing.resolve();
    await result;
    assert.equal(f.files.size, 0);
  });
}

test('Crew preview cache cannot serve bytes after metadata authorization is revoked', async () => {
  const f = previewFixture();
  await f.open();
  f.fixture.metadata = async () => { throw new Error('denied'); };
  await assert.rejects(f.open(), /denied/);
  assert.equal(f.loads.length, 1);
  assert.equal(f.files.size, 0);
  f.cache.release();
});

test('Crew preview deletes tampered retained bytes and reopens from authorized content after blur', async () => {
  const f = previewFixture();
  const uri = await f.open();
  f.cache.release(true);
  assert.equal(await f.open(), uri);
  f.files.set(uri, Uint8Array.from(fixtureBytes[fixtureIds.after]));
  const fresh = await f.open();
  assert.notEqual(fresh, uri);
  assert.equal(f.files.has(uri), false);
  assert.deepEqual(f.files.get(fresh), fixtureBytes[fixtureIds.before]);
  assert.equal(f.loads.length, 2);
  f.cache.release();
});

test('Crew review retries decoder errors and cancels on blur', async () => {
  const started = deferred();
  const rejected = deferred();
  let loads = 0, discards = 0, releases = 0;
  const view = screen('app/(crew)/field-review.tsx', {
    expose: 'SubmittedEvidence', exportName: 'SubmittedEvidence',
    props: { projectId: context.projectId, submission: {
      id: 'receipt', taskId: context.taskId, evidence: [
        { captureOriginId: 'before', fileId: fixtureIds.before, checksumSha256: 'a'.repeat(64), purpose: 'BEFORE' },
      ],
    }, busy: false },
    modules: {
      'expo-crypto': {},
      './tasks': { useCrewIdentity: () => ({ scope: context.scope }) },
      '../../src/components/AppHeader': { AppHeader: 'AppHeader' },
      '../../src/components/Card': { Card: 'Card' },
      '../../src/components/Chip': { Chip: 'Chip' },
      '../../src/components/Toast': { Toast: 'Toast' },
      '../../src/api/crewFieldDraft': { currentFieldContext: () => context },
      '../../src/api/crewEvidencePreview': {
        createCrewEvidencePreviewCache: () => ({
          open: (_context, _evidence, signal) => {
            loads++;
            if (loads === 1) return Promise.resolve('file://preview.jpg');
            started.resolve(signal);
            return rejected.promise;
          },
          discard: () => { discards++; },
          release: () => { releases++; },
        }),
        crewEvidencePreviewMessage: error => error.message,
      },
    },
  });
  view.render();
  view.nodes().find(node => node.props.accessibilityLabel === 'Xem ảnh 1: Hiện trạng').props.onPress();
  await view.flush();
  view.nodes().find(node => node.type === 'Image' && node.props.accessibilityLabel === 'Ảnh 1 · Hiện trạng').props.onError();
  view.render();
  assert.equal(discards, 1);
  view.press('Thử lại');
  const signal = await started.promise;
  view.blur();
  assert.equal(signal.aborted, true);
  assert.equal(releases, 1);
  rejected.reject(Error('cancelled'));
  await view.flush();
  assert.equal(view.nodes().find(node => node.type === 'Modal').props.visible, false);
  assert.equal(discards, 1);
  view.unmount();
});

test('Crew current repair display requires compatible task and submission readbacks', () => {
  const { fieldSubmissionLinked } = load('src/utils/crew-field-presentation.ts');
  const repair = { itemId: 'item', itemVersion: 'v', bindingId: 'binding',
    attempt: { attemptId: 'attempt', effectiveSubmissionId: 'receipt' } };
  const facts = { itemId: 'item', itemVersion: 'v', bindingId: 'binding', attemptId: 'attempt',
    effectiveSubmissionId: 'receipt', isEffectiveSubmission: true };
  assert.equal(fieldSubmissionLinked({ id: 'receipt', currentRepair: facts }, repair), true);
  assert.equal(fieldSubmissionLinked({ id: 'receipt', currentRepair: { ...facts, isEffectiveSubmission: false } }, repair), false);
  assert.equal(fieldSubmissionLinked({ id: 'receipt', currentRepair: { ...facts, bindingId: 'old' } }, repair), false);
  assert.equal(fieldSubmissionLinked({ id: 'receipt', currentRepair: facts }, { ...repair, attempt: null }), false);
});
