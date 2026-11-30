'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const fixtureRoot = path.resolve(__dirname, '../../.cache/test-runs');
const markerName = '.roadguard-test-run.json';

function withTestFixture(suite, run) {
  if (!/^[a-z0-9-]+$/.test(suite)) throw new Error('Invalid test fixture suite');

  return async () => {
    fs.mkdirSync(fixtureRoot, { recursive: true });
    if (path.relative(fixtureRoot, fs.realpathSync(fixtureRoot))) {
      throw new Error('Test fixture root must be inside the repository cache');
    }

    const root = fs.mkdtempSync(path.join(fixtureRoot, `${suite}-`));
    const marker = path.join(root, markerName);
    const owner = JSON.stringify({
      runId: path.basename(root),
      suite,
      pid: process.pid,
      createdAt: new Date().toISOString(),
    });
    const disposers = [];

    try {
      fs.writeFileSync(marker, owner, { flag: 'wx' });
      await run({
        root,
        directory: () => fs.mkdtempSync(path.join(root, 'fixture-')),
        defer: dispose => disposers.push(dispose),
        openDatabase(file) {
          const relative = path.relative(root, path.resolve(file));
          if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
            throw new Error('SQLite fixture must belong to this test run');
          }
          const database = new DatabaseSync(file);
          disposers.push(() => database[Symbol.dispose]());
          return database;
        },
      });
    } finally {
      // A cancellation hook can run while the test body still uses its files.
      // Wait for the body here. An abruptly killed worker leaves its marker for review.
      const errors = [];
      for (const dispose of disposers.reverse()) {
        try {
          await dispose();
        } catch (error) {
          errors.push(error);
        }
      }
      if (errors.length) throw new AggregateError(errors, `Open resources in ${root}`);
      if (path.relative(root, fs.realpathSync(root)) || fs.readFileSync(marker, 'utf8') !== owner) {
        throw new Error(`Test fixture ownership changed: ${root}`);
      }
      fs.rmSync(root, { recursive: true, maxRetries: 3, retryDelay: 50 });
    }
  };
}

module.exports = { withTestFixture };
