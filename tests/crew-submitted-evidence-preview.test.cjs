const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const axios = require('axios');
const ts = require('typescript');
const { deferred, screen } = require('./helpers/roadfe-screen.cjs');

const fixtureIds = {
  before: '00000000-0000-4000-8000-000000000001',
  after: '00000000-0000-4000-8000-000000000002',
};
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
  const files = new Map(), reads = [], loads = [];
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
  };
  const preview = load('src/api/crewEvidencePreview.ts', {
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
    'expo-file-system': { Paths: { cache: 'cache' }, File: class {
      constructor(dir, file) { this.uri = `${dir}/${file}`; }
      get exists() { return files.has(this.uri); }
      get size() { return files.get(this.uri)?.byteLength ?? 0; }
      create() { files.set(this.uri, new Uint8Array()); }
      write(bytes) { return fixture.write(this.uri, bytes); }
      delete() { files.delete(this.uri); }
    } },
    './client': { apiClient },
    './crewApi': {
      fieldEvidencePath: (project, task, id) => `/projects/${project}/field-inspection-tasks/${task}/evidence/${id}`,
      getFieldEvidenceReal: (...args) => fixture.metadata(...args),
      isCrewResourceId: id => Object.hasOwn(fixtureBytes, id),
    },
    './crewFieldDraft': { currentFieldContext: () => fixture.active },
    './uploads': { sha256HexOfBytes: async bytes => checksum(bytes) },
  });
  const cache = preview.createCrewEvidencePreviewCache();
  const open = (id = fixtureIds.before, signal = new AbortController().signal) =>
    cache.open(context, id, checksum(fixtureBytes[id]), signal);
  return { fixture, cache, files, loads, reads, open, message: preview.crewEvidencePreviewMessage };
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
          open: (_context, _id, _hash, signal) => {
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
