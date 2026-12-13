const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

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
      files.set(this.uri, Buffer.from(bytes));
    }
    delete() { assert.ok(files.delete(this.uri)); }
  }
  return { files, modules: { 'expo-file-system': { File, Paths }, 'expo-crypto': { randomUUID } } };
}

module.exports = { previewFiles };
