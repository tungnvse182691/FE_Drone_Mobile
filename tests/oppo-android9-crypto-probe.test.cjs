const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { createHmac, createPublicKey, diffieHellman, generateKeyPairSync, verify } = require('node:crypto');
const { join } = require('node:path');
const { test } = require('node:test');
const { withTestFixture } = require('./helpers/test-fixture.cjs');

const nativeSources = 'modules/roadguard-offline-crypto/android/src/main/java/roadguard/offline';
const probeSources = 'tests/native-probe/java/roadguard/probe';
const manifest = 'probe RoadGuard Android 9';
const domain = 'roadguard.h5.direct-sync.v1\0';

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', timeout: 30_000 });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function parseSpki(encoded) {
  return createPublicKey({ key: Buffer.from(encoded, 'base64'), format: 'der', type: 'spki' });
}

test('OPPO probe rejects invalid custody state and interops over independent P-256 keys', withTestFixture('oppo-android9-probe', ({ root }) => {
  run('javac', [
    '--release', '8', '-d', root,
    `${nativeSources}/StrictP256.java`,
    `${probeSources}/OppoQaProbeCrypto.java`,
    'tests/native-probe/jvm/OppoQaProbeHost.java',
  ]);
  const peer = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const [signing, agreement, signature, agreementProof] = run('java', [
    '-cp', root, 'roadguard.probe.OppoQaProbeHost',
    peer.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
  ]).split(/\r?\n/);
  assert.notEqual(signing, agreement);
  const signingKey = parseSpki(signing);
  const agreementKey = parseSpki(agreement);
  assert.equal(signingKey.asymmetricKeyDetails.namedCurve, 'prime256v1');
  assert.equal(agreementKey.asymmetricKeyDetails.namedCurve, 'prime256v1');
  const signed = Buffer.from(signature, 'base64');
  assert.equal(signed.length, 64);
  assert.equal(verify('sha256', Buffer.from(domain + manifest), { key: signingKey, dsaEncoding: 'ieee-p1363' }, signed), true);
  assert.equal(verify('sha256', Buffer.from(domain + manifest + '!'), { key: signingKey, dsaEncoding: 'ieee-p1363' }, signed), false);
  assert.equal(verify('sha256', Buffer.from(domain + manifest), { key: agreementKey, dsaEncoding: 'ieee-p1363' }, signed), false);
  const secret = diffieHellman({ privateKey: peer.privateKey, publicKey: agreementKey });
  try {
    assert.equal(createHmac('sha256', secret).update(manifest).digest('base64'), agreementProof);
  } finally {
    secret.fill(0);
  }
}));
