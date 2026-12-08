const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { createPublicKey, verify } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const nativeBase = 'modules/roadguard-offline-crypto/android';

test('OfflineWrappedKeyStore JVM tests + pinned .NET oracle interop for wrapped P-256 keys', () => {
  const jvmOut = '.cache/wrapped-keystore-jvm';
  fs.mkdirSync(jvmOut, { recursive: true });
  const compile = spawnSync(
    'javac',
    [
      '--release', '8',
      '-d', jvmOut,
      `${nativeBase}/src/main/java/roadguard/offline/StrictP256.java`,
      `${nativeBase}/src/main/java/roadguard/offline/HandoverPrimitives.java`,
      `${nativeBase}/src/main/java/roadguard/offline/OfflineWrappedKeyStore.java`,
      `${nativeBase}/src/test/java/roadguard/offline/OfflineWrappedKeyStoreTest.java`,
    ],
    { encoding: 'utf8', timeout: 30_000 }
  );
  assert.equal(compile.status, 0, compile.stderr);

  const manifest = '{"schemaVersion":1,"kind":"FIELD_SUBMISSION","profile":"WRAPPED_SOFTWARE"}';
  const run = spawnSync(
    'java',
    ['-cp', jvmOut, 'roadguard.offline.OfflineWrappedKeyStoreTest', manifest],
    { encoding: 'utf8', timeout: 30_000 }
  );
  assert.equal(run.status, 0, run.stderr);
  const [status, signSpki, agreeSpki, sigB64] = run.stdout.trim().split(/\r?\n/);
  assert.equal(status, 'PASS');
  assert.notEqual(signSpki, agreeSpki);

  // Node OpenSSL P1363 verification with RoadGuard domain separator
  const domain = 'roadguard.h5.direct-sync.v1\0';
  const signKey = createPublicKey({ key: Buffer.from(signSpki, 'base64'), format: 'der', type: 'spki' });
  const agreeKey = createPublicKey({ key: Buffer.from(agreeSpki, 'base64'), format: 'der', type: 'spki' });
  assert.equal(signKey.asymmetricKeyDetails.namedCurve, 'prime256v1');
  assert.equal(agreeKey.asymmetricKeyDetails.namedCurve, 'prime256v1');
  const sigBytes = Buffer.from(sigB64, 'base64');
  assert.equal(sigBytes.length, 64);
  assert.equal(verify('sha256', Buffer.from(domain + manifest), { key: signKey, dsaEncoding: 'ieee-p1363' }, sigBytes), true);
  assert.equal(verify('sha256', Buffer.from(domain + manifest + 'x'), { key: signKey, dsaEncoding: 'ieee-p1363' }, sigBytes), false);
  assert.equal(verify('sha256', Buffer.from(domain + manifest), { key: agreeKey, dsaEncoding: 'ieee-p1363' }, sigBytes), false);

  // Pinned .NET Reference oracle verification
  const dotnetOut = path.resolve('.cache/wrapped-keystore-dotnet/bin');
  const dotnetObj = path.resolve('.cache/wrapped-keystore-dotnet/obj') + '/';
  const build = spawnSync(
    'dotnet',
    ['build', 'tests/c10-reference/Reference.csproj', '--nologo', '-o', dotnetOut, `-p:BaseIntermediateOutputPath=${dotnetObj}`],
    { encoding: 'utf8', timeout: 60_000 }
  );
  assert.equal(build.status, 0, build.stdout + build.stderr);
  const claim = Buffer.from(manifest).toString('base64');
  const oracle = spawnSync(
    'dotnet',
    [path.join(dotnetOut, 'Reference.dll')],
    { input: JSON.stringify({ mode: 'verify', claim, signature: sigB64, publicKey: signSpki }) + '\n', encoding: 'utf8', timeout: 30_000 }
  );
  assert.equal(oracle.status, 0, oracle.stderr);
  assert.equal(JSON.parse(oracle.stdout.trim()).valid, true);

  // Tampered claim rejected by .NET oracle
  const badOracle = spawnSync(
    'dotnet',
    [path.join(dotnetOut, 'Reference.dll')],
    { input: JSON.stringify({ mode: 'verify', claim: Buffer.from(manifest + '!').toString('base64'), signature: sigB64, publicKey: signSpki }) + '\n', encoding: 'utf8', timeout: 30_000 }
  );
  assert.equal(badOracle.status, 0, badOracle.stderr);
  assert.equal(JSON.parse(badOracle.stdout.trim()).valid, false);
});
