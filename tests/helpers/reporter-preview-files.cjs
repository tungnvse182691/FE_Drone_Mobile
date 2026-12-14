const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { AxiosHeaders } = require('axios');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function loadPreviewModule(name, modules, timers = {}) {
  const module = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, '../../src/api', `${name}.ts`), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  vm.runInNewContext(js, { module, exports: module.exports, setTimeout, clearTimeout, AbortController,
    TextDecoder, Uint8Array, ...timers, require: name => {
      if (name === 'axios') return require('axios');
      assert.ok(Object.hasOwn(modules, name), `Unexpected preview dependency: ${name}`);
      return modules[name];
    } });
  return module.exports;
}

function previewFiles() {
  const files = new Map();
  const Paths = { cache: 'file:///private/cache/' };
  class File {
    constructor(directory, name) {
      this.uri = name === undefined ? directory : directory + name;
    }
    get exists() { return files.has(this.uri); }
    get size() { return files.get(this.uri)?.length ?? 0; }
    async bytes() { return Uint8Array.from(files.get(this.uri)); }
    create() { assert.ok(!this.exists); files.set(this.uri, Buffer.alloc(0)); }
    async write(bytes) {
      assert.ok(this.exists);
      await Promise.resolve();
      assert.ok(this.exists);
      files.set(this.uri, Buffer.concat([files.get(this.uri), Buffer.from(bytes)]));
    }
    writableStream() {
      return new WritableStream({ write: chunk => this.write(chunk) });
    }
    delete() { assert.ok(files.delete(this.uri)); }
  }
  return { files, modules: { 'expo-file-system': { File, Paths }, 'expo-crypto': { randomUUID } } };
}

function previewTransport(respond, calls) {
  let response;
  const fetchCalls = [];
  const apiClient = {
    getUri: config => 'https://roadguard.example/api/v1' + config.url,
    get: async (...args) => {
      calls.push(args);
      response = await respond(...args);
      const [url, options] = args;
      if (!options?.adapter) return response;
      return options.adapter({
        ...options, url, headers: new AxiosHeaders({ ...options.headers, Authorization: 'Bearer test-token' }),
        validateStatus: status => status >= 200 && status < 300,
      });
    },
  };
  const fetch = async (url, init) => {
    fetchCalls.push({ url, init });
    const { status, data, headers } = response;
    const body = response.body ?? (data instanceof ArrayBuffer ? data : JSON.stringify(data));
    return new Response(body, { status, headers });
  };
  return { apiClient, fetch, fetchCalls };
}

module.exports = { loadPreviewModule, previewFiles, previewTransport };
