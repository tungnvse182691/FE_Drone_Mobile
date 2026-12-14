const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const axios = require('axios');

function loadProfileApi(adapter, options = {}) {
  const calls = [];
  let currentAuth = options.initialAuth ?? {
    status: 'AUTHENTICATED',
    user: { id: '11111111-1111-4111-8111-111111111111', role_code: 'REPAIR_CREW', must_change_password: false },
    token: 'tok-session-1',
  };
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
        if (name === './authApi') {
          return {
            passwordSessionIdentity: (tok) => (tok ? JSON.stringify([currentAuth.user?.id ?? '', tok]) : null),
          };
        }
        if (name === '../store/auth') {
          return { useAuthStore: { getState: () => currentAuth } };
        }
        if (name === '../utils/uuid') return { uuidv4: () => `key-${calls.length + 1}` };
        throw new Error(`Unexpected import: ${name}`);
      },
    }, { filename: rel });
    return mod.exports;
  }
  return {
    api: load('src/api/profileApi.ts'),
    calls,
    setAuth: (next) => { currentAuth = next; },
  };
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

function makeNetworkError(config, code = 'ECONNABORTED') {
  return new axios.AxiosError('Network timeout / lost response', code, config, {});
}

test('Phase 0.1: saveMyProfileSequential updates displayName, GETs fresh ETag, then updates phoneNumber', async () => {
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
  assert.equal(calls[0].ifMatch, '"v1"');
  assert.equal(calls[1].method, 'GET');
  assert.equal(calls[1].url, '/me/phone-number');
  assert.equal(calls[2].ifMatch, '"v2"');
  assert.equal(calls[2].idempotencyKey, 'idem-phone-1');
});

test('Phase 0.1: partial save when displayName succeeds and phoneNumber hits 412 reports partial=true and latestEtag', async () => {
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

test('Phase 0.1: 428 precondition_required and missing ETag fail closed cleanly', async () => {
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

test('Phase 0.1 RED/GREEN: concurrent overlapping saveMyProfileSequential fails closed with profile_save_in_progress', async () => {
  let releaseFirst;
  const firstPending = new Promise((resolve) => { releaseFirst = resolve; });
  let patchCount = 0;
  const { api, calls } = loadProfileApi(async (config) => {
    if (config.method === 'patch' && config.url === '/me') {
      patchCount += 1;
      if (patchCount === 1) {
        await firstPending;
        return makeResponse(config, 200, { id: 'u1', displayName: 'Ten 1', role: 'CREW', version: 'v2' }, '"v2"');
      }
      return makeResponse(config, 200, { id: 'u1', displayName: 'Ten 2', role: 'CREW', version: 'v3' }, '"v3"');
    }
    throw new Error(`Unexpected ${config.method} ${config.url}`);
  });

  const p1 = api.saveMyProfileSequential({
    initialEtag: '"v1"',
    currentDisplayName: 'Cu',
    nextDisplayName: 'Ten 1',
    currentPhoneNumber: '',
    nextPhoneNumber: '',
  });

  try {
    const p2 = await api.saveMyProfileSequential({
      initialEtag: '"v1"',
      currentDisplayName: 'Cu',
      nextDisplayName: 'Ten 2',
      currentPhoneNumber: '',
      nextPhoneNumber: '',
    });

    assert.equal(p2.ok, false);
    assert.equal(p2.errorCode, 'profile_save_in_progress');
    assert.equal(calls.length, 1, 'second concurrent save must NOT issue HTTP PATCH');
  } finally {
    releaseFirst();
  }

  const r1 = await p1;
  assert.equal(r1.ok, true);
  assert.equal(r1.displayName, 'Ten 1');
});

test('Phase 0.1 RED/GREEN: missing ETag after GET refresh between PATCHes fails closed instead of reusing stale ETag', async () => {
  const { api, calls } = loadProfileApi(async (config) => {
    if (config.method === 'patch' && config.url === '/me') {
      return makeResponse(config, 200, { id: 'u1', displayName: 'Ten Moi', role: 'CREW', version: 'v2' }, '"v2"');
    }
    if (config.method === 'get' && config.url === '/me/phone-number') {
      return makeResponse(config, 200, { phoneNumber: null, phoneNumberConfirmed: false }, null);
    }
    if (config.method === 'get' && config.url === '/me') {
      return makeResponse(config, 200, { id: 'u1', displayName: 'Ten Moi', role: 'CREW' }, null);
    }
    throw new Error(`Unexpected ${config.method} ${config.url}`);
  });

  const res = await api.saveMyProfileSequential({
    initialEtag: '"v1"',
    currentDisplayName: 'Ten Cu',
    nextDisplayName: 'Ten Moi',
    currentPhoneNumber: '',
    nextPhoneNumber: '0912345678',
    displayNameKey: 'k-name',
    phoneNumberKey: 'k-phone',
  });

  assert.equal(res.ok, false);
  assert.equal(res.partial, true);
  assert.equal(res.savedDisplayName, true);
  assert.equal(res.savedPhoneNumber, false);
  assert.equal(res.errorStatus, 428);
  assert.equal(res.errorCode, 'etag_refresh_missing');
  assert.equal(calls.some((c) => c.method === 'PATCH' && c.url === '/me/phone-number'), false);
});

test('Phase 0.1 RED/GREEN: session change between step 1 PATCH and step 2 aborts without sending step 2 PATCH', async () => {
  const { api, calls, setAuth } = loadProfileApi(async (config) => {
    if (config.method === 'patch' && config.url === '/me') {
      // Simulate account switch / logout while step 1 is in flight
      setAuth({
        status: 'AUTHENTICATED',
        user: { id: '22222222-2222-4222-8222-222222222222', role_code: 'REPORTER', must_change_password: false },
        token: 'tok-session-2',
      });
      return makeResponse(config, 200, { id: 'u1', displayName: 'Ten Moi', role: 'CREW', version: 'v2' }, '"v2"');
    }
    throw new Error(`Unexpected ${config.method} ${config.url}`);
  });

  const res = await api.saveMyProfileSequential({
    initialEtag: '"v1"',
    currentDisplayName: 'Ten Cu',
    nextDisplayName: 'Ten Moi',
    currentPhoneNumber: '',
    nextPhoneNumber: '0912345678',
  });

  assert.equal(res.ok, false);
  assert.equal(res.errorCode, 'session_changed');
  assert.equal(calls.length, 1, 'must stop immediately after session changes and never GET or PATCH step 2');
});

test('Phase 0.1 RED/GREEN: lost response on step 1 or step 2 returns uncertainStep and preserves idempotencyKeys without auto-advancing', async () => {
  // Case A: lost response on step 1 -> must NOT fire GET or step 2
  const h1 = loadProfileApi(async (config) => {
    if (config.method === 'patch' && config.url === '/me') {
      throw makeNetworkError(config, 'ECONNABORTED');
    }
    throw new Error(`Unexpected ${config.method} ${config.url}`);
  });
  const r1 = await h1.api.saveMyProfileSequential({
    initialEtag: '"v1"',
    currentDisplayName: 'Ten Cu',
    nextDisplayName: 'Ten Moi',
    currentPhoneNumber: '',
    nextPhoneNumber: '0912345678',
    displayNameKey: 'idem-step1',
    phoneNumberKey: 'idem-step2',
  });
  assert.equal(r1.ok, false);
  assert.equal(r1.partial, false);
  assert.equal(r1.errorCode, 'uncertain_outcome');
  assert.equal(r1.uncertainStep, 'displayName');
  assert.equal(r1.idempotencyKeys.displayNameKey, 'idem-step1');
  assert.equal(r1.idempotencyKeys.phoneNumberKey, 'idem-step2');
  assert.equal(h1.calls.length, 1);

  // Case B: step 1 succeeds, step 2 loses response -> partial=true, uncertainStep='phoneNumber', latestEtag cleared/known
  const h2 = loadProfileApi(async (config) => {
    if (config.method === 'patch' && config.url === '/me') {
      return makeResponse(config, 200, { id: 'u1', displayName: 'Ten Moi', role: 'REPORTER', version: 'v2' }, '"v2"');
    }
    if (config.method === 'get' && config.url === '/me/phone-number') {
      return makeResponse(config, 200, { phoneNumber: null, phoneNumberConfirmed: false, version: 'v2' }, '"v2"');
    }
    if (config.method === 'patch' && config.url === '/me/phone-number') {
      throw makeNetworkError(config, 'ERR_NETWORK');
    }
    throw new Error(`Unexpected ${config.method} ${config.url}`);
  });
  const r2 = await h2.api.saveMyProfileSequential({
    initialEtag: '"v1"',
    currentDisplayName: 'Ten Cu',
    nextDisplayName: 'Ten Moi',
    currentPhoneNumber: '',
    nextPhoneNumber: '0912345678',
    displayNameKey: 'idem-step1-b',
    phoneNumberKey: 'idem-step2-b',
  });
  assert.equal(r2.ok, false);
  assert.equal(r2.partial, true);
  assert.equal(r2.savedDisplayName, true);
  assert.equal(r2.savedPhoneNumber, false);
  assert.equal(r2.errorCode, 'uncertain_outcome');
  assert.equal(r2.uncertainStep, 'phoneNumber');
  assert.equal(r2.idempotencyKeys.displayNameKey, 'idem-step1-b');
  assert.equal(r2.idempotencyKeys.phoneNumberKey, 'idem-step2-b');
});

test('Phase 0.1 RED/GREEN: 204 phoneNumber PATCH with missing ETag and failed post-GET does NOT retain stale ETag', async () => {
  const { api } = loadProfileApi(async (config) => {
    if (config.method === 'patch' && config.url === '/me/phone-number') {
      return makeResponse(config, 204, null, null);
    }
    if (config.method === 'get' && config.url === '/me') {
      throw makeNetworkError(config, 'ERR_NETWORK');
    }
    throw new Error(`Unexpected ${config.method} ${config.url}`);
  });

  const res = await api.saveMyProfileSequential({
    initialEtag: '"v1"',
    currentDisplayName: 'Ten',
    nextDisplayName: 'Ten',
    currentPhoneNumber: '0901112222',
    nextPhoneNumber: '0903334444',
  });

  assert.equal(res.ok, true);
  assert.equal(res.savedPhoneNumber, true);
  assert.equal(res.latestEtag, null, 'must never return stale pre-PATCH ETag when 204 has no ETag and refresh fails');
});

test('Phase 0.2 P0-03 RED/GREEN: cross-device phone change detected after displayName PATCH aborts phone PATCH with partial conflict', async () => {
  const { api, calls } = loadProfileApi(async (config) => {
    if (config.method === 'patch' && config.url === '/me') {
      return makeResponse(config, 200, { id: 'u1', displayName: 'Ten Moi', role: 'CREW', version: 'v2' }, '"v2"');
    }
    if (config.method === 'get' && config.url === '/me/phone-number') {
      // Another device changed phoneNumber from +84901234567 to +84909990000!
      return makeResponse(config, 200, { phoneNumber: '+84909990000', phoneNumberConfirmed: true, version: 'v3' }, '"v3"');
    }
    throw new Error(`Unexpected ${config.method} ${config.url}`);
  });

  const res = await api.saveMyProfileSequential({
    initialEtag: '"v1"',
    currentDisplayName: 'Ten Cu',
    nextDisplayName: 'Ten Moi',
    currentPhoneNumber: '+84901234567',
    nextPhoneNumber: '+84908887777',
    displayNameKey: 'k-name-cross',
    phoneNumberKey: 'k-phone-cross',
  });

  assert.equal(res.ok, false);
  assert.equal(res.partial, true);
  assert.equal(res.savedDisplayName, true);
  assert.equal(res.savedPhoneNumber, false);
  assert.equal(res.errorStatus, 412);
  assert.equal(res.errorCode, 'phone_concurrency_conflict');
  assert.equal(res.phoneNumber, '+84909990000');
  assert.equal(res.latestEtag, '"v3"');
  assert.equal(calls.some((c) => c.method === 'PATCH' && c.url === '/me/phone-number'), false, 'must NOT overwrite other device phone');
});

test('Phase 0.2 P0-03 RED/GREEN: GET /me/phone-number with matching phone and null ETag falls back to GET /me ETag and completes phone PATCH', async () => {
  const { api, calls } = loadProfileApi(async (config) => {
    if (config.method === 'patch' && config.url === '/me') {
      return makeResponse(config, 200, { id: 'u1', displayName: 'Ten Moi', role: 'REPORTER', version: 'v2' }, '"v2"');
    }
    if (config.method === 'get' && config.url === '/me/phone-number') {
      // Matches prevPhone, but omits ETag/version
      return makeResponse(config, 200, { phoneNumber: '+84901234567', phoneNumberConfirmed: false }, null);
    }
    if (config.method === 'get' && config.url === '/me') {
      return makeResponse(config, 200, { id: 'u1', displayName: 'Ten Moi', role: 'REPORTER', version: 'v2' }, '"v2"');
    }
    if (config.method === 'patch' && config.url === '/me/phone-number') {
      return makeResponse(config, 204, null, '"v3"');
    }
    throw new Error(`Unexpected ${config.method} ${config.url}`);
  });

  const res = await api.saveMyProfileSequential({
    initialEtag: '"v1"',
    currentDisplayName: 'Ten Cu',
    nextDisplayName: 'Ten Moi',
    currentPhoneNumber: '+84901234567',
    nextPhoneNumber: '+84908887777',
    displayNameKey: 'k-name-fb',
    phoneNumberKey: 'k-phone-fb',
  });

  assert.equal(res.ok, true);
  assert.equal(res.partial, false);
  assert.equal(res.savedDisplayName, true);
  assert.equal(res.savedPhoneNumber, true);
  assert.equal(res.latestEtag, '"v3"');
  assert.equal(calls[2].method, 'GET');
  assert.equal(calls[2].url, '/me');
  assert.equal(calls[3].method, 'PATCH');
  assert.equal(calls[3].url, '/me/phone-number');
  assert.equal(calls[3].ifMatch, '"v2"');
});
