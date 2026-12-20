const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const ts = require('typescript');

function loadTs(file, deps) {
  const src = fs.readFileSync(file, 'utf8');
  const code = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  const m = { exports: {} };
  vm.runInNewContext(code, {
    module: m,
    exports: m.exports,
    require: (n) => {
      if (n in deps) return deps[n];
      throw new Error('unmocked module: ' + n);
    },
    Date,
    URL,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    Uint32Array,
    DataView,
  });
  return m.exports;
}

const sha = value => crypto.createHash('sha256').update(value).digest('hex');

function legacyCapture() {
  const id = crypto.randomUUID;
  const identity = { actor: id(), environment: 'http://fixture/api/v1', role: 'REPAIR_CREW' };
  const projectId = id(), packageId = id(), registrationId = id(), deviceId = id(), grantId = id();
  const sourceActorId = id(), sourceDeviceId = id(), sourceDeviceRegistrationId = id(), sourceBatchId = id();
  const taskId = id(), captureOriginId = id();
  const { publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const key = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
  const bytes = Buffer.alloc(300, 42);
  const fileChecksum = sha(bytes);
  const evidence = { captureOriginId, mediaType: 'image/jpeg', purpose: 'BEFORE', checksumSha256: fileChecksum, sizeBytes: bytes.length };
  const payloadHash = sha('synthetic legacy envelope');
  const manifestHash = sha('synthetic legacy source manifest');
  const record = {
    identity, projectId, phase: 'RECEIVED',
    proof: { kind: 'handover-import', packageId, registrationId, grantId, sourceBatchId, sourceActorId, sourceDeviceRegistrationId, manifestHash, payloadHash },
  };
  const grant = {
    id: grantId, projectId, packageId, sourceActorId, sourceDeviceRegistrationId,
    recipientActorId: identity.actor, recipientDeviceRegistrationId: registrationId,
    role: 'RepairCrew', expiresAt: new Date(Date.now() + 3600_000).toISOString(), revokedAt: null, manifestHash,
  };
  const recipients = [{
    actorId: identity.actor, deviceId, recipientKeyFingerprint: sha(Buffer.from(key, 'base64')),
    ephemeralPublicKey: key, nonce: 'AA==', wrappedKey: 'AA==', tag: 'AA==',
  }];
  const parentHeader = {
    version: 1, payloadSchema: 'huy-final.offline.bundle.v1', packageId, projectId,
    originalActorId: sourceActorId, sourceDeviceId, originIds: [id()], payloadSha256: payloadHash,
  };
  const pkg = {
    id: packageId, projectId, sourceBatchId, payloadHash, manifestHash, originalActorId: sourceActorId,
    sourceDeviceRegistrationId, cipherPackageJson: JSON.stringify({ header: parentHeader, senderSigningPublicKey: key, recipients }),
  };
  const digest = sha(JSON.stringify(['roadguard.h5.capture-artifact.id.v1', packageId, captureOriginId, 0]));
  const artifactId = `${digest.slice(0, 8)}-${digest.slice(8, 12)}-8${digest.slice(13, 16)}-${((parseInt(digest[16], 16) & 3) | 8).toString(16)}${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
  const unsigned = {
    header: { ...parentHeader, packageId: artifactId, originIds: [captureOriginId], payloadSha256: fileChecksum },
    payloadNonce: 'AA==', ciphertext: 'AA==', payloadTag: 'AA==', recipients, senderSigningPublicKey: key,
  };
  const envelopeFingerprint = sha(JSON.stringify(unsigned));
  const manifest = {
    version: 1, parentPackageId: packageId, parentManifestHash: manifestHash, projectId, originalActorId: sourceActorId,
    sourceDeviceRegistrationId, captureOriginId, taskId, purpose: evidence.purpose, mediaType: evidence.mediaType,
    fileSize: bytes.length, fileChecksum,
    chunks: [{ artifactId, index: 0, offset: 0, length: bytes.length, plaintextChecksum: fileChecksum, envelopeFingerprint }],
  };
  const artifact = {
    id: artifactId, projectId, parentPackageId: packageId, captureOriginId, taskId, originalActorId: sourceActorId,
    sourceDeviceRegistrationId, chunkIndex: 0, chunkOffset: 0, chunkLength: bytes.length,
    plaintextChecksum: fileChecksum, envelopeFingerprint,
    signedManifestJson: JSON.stringify({ purpose: 'roadguard.h5.capture-manifest.v1', manifest }),
    manifestSignature: Buffer.alloc(64, 1).toString('base64'),
    cipherEnvelopeJson: JSON.stringify(unsigned),
  };
  artifact.manifestHash = sha(artifact.signedManifestJson);
  const reads = [], opened = [];
  const resources = { grants: grant, packages: pkg, artifacts: artifact };
  const keys = { signingPublicKey: key, encryptionPublicKey: key };
  const decoder = loadTs('src/api/crewOfflineHandover.ts', {
    './crewSafetyWorkflow': { crewReadGuard: value => assert.equal(value, identity) },
    './crewOfflineCrypto': loadTs('src/api/crewOfflineCrypto.ts', {}),
    './crewOfflineProtocol': loadTs('src/api/crewOfflineProtocol.ts', {}),
    './crewOfflineJournal': { sameOfflinePartition: (a, b) => a.actor === b.actor && a.environment === b.environment },
    './crewOfflineDevice': {
      crewOfflineNative: () => ({
        publicKeys: async () => keys,
        verifyManifest: async (pub, text, signature) => pub === key && text === artifact.signedManifestJson && signature === artifact.manifestSignature,
        openPackage: async (binding, envelope, pub) => { opened.push([binding, envelope, pub]); return bytes.toString('base64'); },
      }),
      deviceBinding: (_, device) => device,
      inspectOfflineDevice: async () => ({ deviceId, capability: { signingUsable: true, agreementUsable: true } }),
      readLocalOfflineSources: async () => ({ device: keys }),
    },
    './crewOfflineWorkflow': {
      readOfflineResource: async (actor, project, kind, resourceId) => {
        assert.equal(actor, identity);
        assert.equal(project, projectId);
        assert.equal(resourceId, resources[kind].id);
        reads.push(kind);
        return resources[kind];
      },
      validateDevice: (device, actor, registration, hardwareId) => {
        assert.equal(device, keys);
        assert.equal(actor, identity);
        assert.equal(registration, registrationId);
        assert.equal(hardwareId, deviceId);
      },
    },
    '../offline/checksum': { generateChecksum: async text => sha(text), sha256HexBytesSync: sha },
    '../utils/base64': { utf8ToBytes: text => new TextEncoder().encode(text) },
    './uploads': { sha256HexOfBytes: async value => sha(value) },
  });
  return { decoder, record, identity, taskId, evidence, bytes, deviceId, key, grant, artifact, reads, opened };
}

test('legacy decoder only reads capture bytes for an existing received import', async () => {
  const h = legacyCapture();
  assert.deepEqual(Object.keys(h.decoder), ['readHandoverCapture']);
  const result = await h.decoder.readHandoverCapture(h.record, h.identity, h.taskId, h.evidence);
  assert.deepEqual(Buffer.from(result.bytes), h.bytes);
  assert.deepEqual(h.reads, ['grants', 'packages', 'artifacts']);
  assert.deepEqual(h.opened, [[h.deviceId, h.artifact.cipherEnvelopeJson, h.key]]);
});

test('a signed V3 point never becomes a legacy handover, including after receipt or retry', async () => {
  const h = legacyCapture(), pointResourceId = crypto.randomUUID();
  const body = JSON.stringify({
    batchId: h.record.proof.sourceBatchId, sourceDeviceRegistrationId: h.record.proof.registrationId,
    operations: [{ schemaVersion: 3, originalActorId: h.identity.actor, taskId: h.taskId,
      point: { pointId: pointResourceId }, repair: null }],
    signature: 'fixture',
  });
  for (const phase of ['PREPARED', 'UNKNOWN_OUTCOME', 'RECEIVED', 'RECONCILED']) {
    const row = { ...h.record, phase, body, proof: { ...h.record.proof, kind: 'signed-point-v3-batch',
      descriptors: [{ pointResourceId, repairResourceId: null }] } };
    const original = JSON.stringify(row);
    await assert.rejects(h.decoder.readHandoverCapture(row, h.identity, h.taskId, h.evidence), /handover_import_source_required/);
    assert.equal(JSON.stringify(row), original);
  }
  assert.deepEqual(h.reads, []);
  assert.deepEqual(h.opened, []);
});

test('a received legacy package retains its source actor and registration independently of the recipient', async () => {
  for (const mismatch of ['sourceActorId', 'sourceDeviceRegistrationId']) {
    const h = legacyCapture();
    h.grant[mismatch] = mismatch === 'sourceActorId' ? h.identity.actor : h.record.proof.registrationId;
    const original = JSON.stringify(h.record);
    await assert.rejects(h.decoder.readHandoverCapture(h.record, h.identity, h.taskId, h.evidence), /handover_package_mismatch/);
    assert.equal(JSON.stringify(h.record), original);
    assert.deepEqual(h.reads, ['grants', 'packages']);
    assert.deepEqual(h.opened, []);
  }
});

test('legacy decoder rejects uncertain commands, wrong partition, revoked grant and mismatched capture', async () => {
  const h = legacyCapture();
  const read = (record = h.record, identity = h.identity, evidence = h.evidence) =>
    h.decoder.readHandoverCapture(record, identity, h.taskId, evidence);
  await assert.rejects(read({ ...h.record, phase: 'UNKNOWN_OUTCOME' }), /handover_import_source_required/);
  await assert.rejects(read(h.record, { ...h.identity, actor: crypto.randomUUID() }), /handover_import_source_required/);
  assert.deepEqual(h.reads, []);
  h.grant.revokedAt = new Date().toISOString();
  await assert.rejects(read(), /handover_grant_revoked/);
  assert.deepEqual(h.reads, ['grants']);
  h.grant.revokedAt = null;
  await assert.rejects(read(h.record, h.identity, { ...h.evidence, checksumSha256: sha('different') }), /handover_artifact_manifest_invalid/);
  assert.deepEqual(h.opened, []);
});
