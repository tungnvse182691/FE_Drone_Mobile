'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { withTestFixture } = require('./helpers/test-fixture.cjs');

test('removes an SQLite fixture and closes handles after a failed assertion', async () => {
  let root, database, fileHandle;
  const run = withTestFixture('fixture-failure', temp => {
    root = temp.root;
    const marker = JSON.parse(fs.readFileSync(path.join(root, '.roadguard-test-run.json'), 'utf8'));
    assert.equal(marker.runId, path.basename(root));
    assert.equal(marker.pid, process.pid);

    const file = path.join(root, 'fixture.db');
    database = temp.openDatabase(file);
    database.exec('PRAGMA journal_mode = WAL; CREATE TABLE fixture (id INTEGER)');
    fileHandle = fs.openSync(file, 'r');
    temp.defer(() => fs.closeSync(fileHandle));
    assert.fail('intentional assertion failure');
  });

  await assert.rejects(run(), { code: 'ERR_ASSERTION', message: 'intentional assertion failure' });
  assert.equal(database.isOpen, false);
  assert.throws(() => fs.fstatSync(fileHandle), { code: 'EBADF' });
  assert.equal(fs.existsSync(root), false);
});

test('parallel runs retain their own files until their bodies settle', async () => {
  let release, announce, firstRoot, secondRoot;
  const active = new Promise(resolve => { announce = resolve; });
  const wait = new Promise(resolve => { release = resolve; });
  const first = withTestFixture('fixture-isolation', async temp => {
    firstRoot = temp.root;
    const file = path.join(temp.directory(), 'owned.txt');
    fs.writeFileSync(file, 'still in use');
    announce();
    await wait;
    assert.equal(fs.readFileSync(file, 'utf8'), 'still in use');
  })();

  try {
    await Promise.race([active, first]);
    await withTestFixture('fixture-isolation', temp => {
      secondRoot = temp.root;
      assert.notEqual(temp.root, firstRoot);
      assert.throws(() => temp.openDatabase(path.join(firstRoot, 'foreign.db')), /belong to this test run/);
    })();
    assert.equal(fs.existsSync(secondRoot), false);
    assert.equal(fs.existsSync(firstRoot), true);
  } finally {
    release();
    await first;
  }
  assert.equal(fs.existsSync(firstRoot), false);
});
