const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const axios = require('axios');

function loadProfileApi(adapter) {
  const calls = [];
  const client = axios.create({ baseURL: 'http://fixture.local/api/v1' });
  client.defaults.adapter = async (config) => {
    calls.push({
      method: (config.method || 'get').toUpperCase(),
      url: config.url,
      body: config.data ? JSON.parse(config.data) : null,
      ifMatch: config.headers?.get?.('If-Match') ?? config.headers?.['If-Match'] ?? null,
      idempotencyKey: config.headers?.get?.('Idempotency-Key') ?? config.headers?.['Idempotency-Key'] ?? null,
    });
    return adapter(config, calls.length);
  };

  const modules = new Map();
  function load(rel) {
    if (modules.has(rel)) return modules.get(rel).exports;
    const mod = { exports: {} };
    modules.set(rel, mod);
    const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', rel), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    vm.runInNewContext(js, {
      module: mod,
      exports: mod.exports,
      require: (name) => {
        if (name === 'axios') return axios;
        if (name === './client') return { apiClient: client };
        if (name === './problemDetails') return load('src/api/problemDetails.ts');
        if (name === '../utils/uuid') return { uuidv4: () => `key-${calls.length + 1}` };
        throw new Error(`Unexpected import: ${name}`);
      },
    }, { filename: rel });
    return mod.exports;
  }
  return { api: load('src/api/profileApi.ts'), calls };
}

function makeResponse(config, status, data, etag = null) {
  return {
    status,
    statusText: String(status),
    data,
    headers: etag ? { etag } : {},
    config,
  };
}

function makeError(config, status, code) {
  return new axios.AxiosError(
    `HTTP ${status}`,
    'ERR_BAD_RESPONSE',
    config,
    {},
    { status, statusText: String(status), data: { code, title: code }, headers: {}, config },
  );
}

test('Phase 0 RED/GREEN: saveMyProfileSequential updates displayName, GETs fresh ETag, then updates phoneNumber', async () => {
  const { api, calls } = loadProfileApi(async (config) => {
    if (config.method === 'patch' && config.url === '/me') {
      return makeResponse(config, 200, { id: 'u1', displayName: 'Nguyen Van Moi', role: 'CREW', version: 'v2' }, '"v2"');
    }
    if (config.method === 'get' && config.url === '/me/phone-number') {
      return makeResponse(config, 200, { phoneNumber: '+84901234567', phoneNumberConfirmed: false, version: 'v2' }, '"v2"');
    }
    if (config.method === 'patch' && config.url === '/me/phone-number') {
      return makeResponse(config, 204, null, '"v3"');
    }
    if (config.method === 'get' && config.url === '/me') {
      return makeResponse(config, 200, { id: 'u1', displayName: 'Nguyen Van Moi', role: 'CREW', version: 'v3' }, '"v3"');
    }
    throw new Error(`Unexpected ${config.method} ${config.url}`);
  });

  const res = await api.saveMyProfileSequential({
    initialEtag: '"v1"',
    currentDisplayName: 'Nguyen Van Cu',
    nextDisplayName: 'Nguyen Van Moi',
    currentPhoneNumber: '+84901234567',
    nextPhoneNumber: '+84909998888',
    displayNameKey: 'idem-name-1',
    phoneNumberKey: 'idem-phone-1',
  });

  assert.equal(res.ok, true);
  assert.equal(res.partial, false);
  assert.equal(res.savedDisplayName, true);
  assert.equal(res.savedPhoneNumber, true);
  assert.equal(res.latestEtag, '"v3"');

  // Verify exact order: PATCH /me ("v1") -> GET /me/phone-number -> PATCH /me/phone-number ("v2")
  assert.equal(calls[0].method, 'PATCH');
  assert.equal(calls[0].url, '/me');
  assert.equal(calls[0].ifMatch, '"v1"');
  assert.equal(calls[0].idempotencyKey, 'idem-name-1');

  assert.equal(calls[1].method, 'GET');
  assert.equal(calls[1].url, '/me/phone-number');

  assert.equal(calls[2].method, 'PATCH');
  assert.equal(calls[2].url, '/me/phone-number');
  assert.equal(calls[2].ifMatch, '"v2"');
  assert.equal(calls[2].idempotencyKey, 'idem-phone-1');
});

test('Phase 0 RED/GREEN: partial save when displayName succeeds and phoneNumber hits 412 reports partial=true and latestEtag', async () => {
  const { api } = loadProfileApi(async (config) => {
    if (config.method === 'patch' && config.url === '/me') {
      return makeResponse(config, 200, { id: 'u1', displayName: 'Ten Moi', role: 'REPORTER', version: 'v2' }, '"v2"');
    }
    if (config.method === 'get' && config.url === '/me/phone-number') {
      return makeResponse(config, 200, { phoneNumber: null, phoneNumberConfirmed: false, version: 'v2' }, '"v2"');
    }
    if (config.method === 'patch' && config.url === '/me/phone-number') {
      throw makeError(config, 412, 'concurrency_conflict');
    }
    throw new Error(`Unexpected ${config.method} ${config.url}`);
  });

  const res = await api.saveMyProfileSequential({
    initialEtag: '"v1"',
    currentDisplayName: 'Ten Cu',
    nextDisplayName: 'Ten Moi',
    currentPhoneNumber: '',
    nextPhoneNumber: '0912345678',
    displayNameKey: 'idem-name-2',
    phoneNumberKey: 'idem-phone-2',
  });

  assert.equal(res.ok, false);
  assert.equal(res.partial, true);
  assert.equal(res.savedDisplayName, true);
  assert.equal(res.savedPhoneNumber, false);
  assert.equal(res.latestEtag, '"v2"');
  assert.equal(res.errorStatus, 412);
  assert.equal(res.errorCode, 'concurrency_conflict');
});

test('Phase 0 RED/GREEN: 428 precondition_required and missing ETag fail closed cleanly', async () => {
  const { api } = loadProfileApi(async (config) => {
    throw makeError(config, 428, 'precondition_required');
  });

  const missingEtag = await api.saveMyProfileSequential({
    initialEtag: '',
    currentDisplayName: 'A',
    nextDisplayName: 'B',
    currentPhoneNumber: '',
    nextPhoneNumber: '',
  });
  assert.equal(missingEtag.ok, false);
  assert.equal(missingEtag.errorStatus, 428);

  const server428 = await api.saveMyProfileSequential({
    initialEtag: '"v1"',
    currentDisplayName: 'A',
    nextDisplayName: 'B',
    currentPhoneNumber: '',
    nextPhoneNumber: '',
  });
  assert.equal(server428.ok, false);
  assert.equal(server428.partial, false);
  assert.equal(server428.errorStatus, 428);
  assert.equal(server428.errorCode, 'precondition_required');
});
