const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { AxiosHeaders } = require('axios');

function previewFiles() {
  const files = new Map();
  const Paths = { cache: 'file:///private/cache/' };
  class File {
    constructor(directory, name) {
      assert.equal(directory, Paths.cache);
      this.uri = directory + name;
    }
    get exists() { return files.has(this.uri); }
    get size() { return files.get(this.uri)?.length ?? 0; }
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
  const view = require('./roadfe-screen.cjs').harness();
  const validation = view.load('src/api/reporterValidation.ts');
  const r4 = view.load('src/api/reporterR4Api.ts');
  return { files, modules: { 'expo-file-system': { File, Paths }, 'expo-crypto': { randomUUID }, './reporterValidation': validation, './reporterR4Api': r4 } };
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

module.exports = { previewFiles, previewTransport };
