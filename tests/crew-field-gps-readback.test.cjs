const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, dependencies = {}) {
  const module = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(source, {
    module,
    exports: module.exports,
    require(name) {
      assert.ok(Object.hasOwn(dependencies, name), `Unexpected dependency ${name}`);
      return dependencies[name];
    },
  });
  return module.exports;
}

const plain = (value) => JSON.parse(JSON.stringify(value));
const id = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sha = async (text) => createHash('sha256').update(text).digest('hex');
const acquiredAt = '2026-11-28T01:02:03.120Z';
const captureCoordinates = { longitude: 0, latitude: 0, accuracyMeters: 0, source: 'CAPTURE', acquiredAt };
const importedCoordinates = { longitude: 107.2, latitude: 11.2, accuracyMeters: null, source: 'EXIF', acquiredAt: null };
const canonical = load('src/api/crewOfflineProtocol.ts');

function coordinatesModule() {
  return load('src/api/crewEvidenceCoordinates.ts');
}

test('Each capture maps its own WGS84 coordinates and preserves zero and nullable metadata', () => {
  const { toCrewEvidenceCoordinates, sameCrewEvidenceCoordinates } = coordinatesModule();
  const legacyCoordinates = { longitude: -180, latitude: 90, accuracyMeters: null };
  assert.deepEqual(plain(toCrewEvidenceCoordinates(captureCoordinates)), captureCoordinates);
  assert.deepEqual(plain(toCrewEvidenceCoordinates(importedCoordinates)), importedCoordinates);
  const legacy = toCrewEvidenceCoordinates(legacyCoordinates);
  assert.equal(legacy.longitude, -180);
  assert.equal(legacy.latitude, 90);
  assert.equal(legacy.source ?? null, null);
  assert.equal(legacy.acquiredAt ?? null, null);
  assert.equal(toCrewEvidenceCoordinates(null), undefined);
  assert.equal(toCrewEvidenceCoordinates(undefined), undefined);
  assert.ok(sameCrewEvidenceCoordinates(captureCoordinates, {
    ...captureCoordinates, acquiredAt: '2026-11-28T01:02:03.12+00:00',
  }));
  assert.equal(sameCrewEvidenceCoordinates(captureCoordinates, importedCoordinates), false);
  assert.equal(sameCrewEvidenceCoordinates(captureCoordinates, null), false);
});

test('An incomplete or invalid WGS84 pair cannot produce an evidence declaration', () => {
  const { toCrewEvidenceCoordinates } = coordinatesModule();
  for (const invalid of [
    {}, { longitude: 0 }, { latitude: 0 }, { longitude: '0', latitude: 0 },
    { longitude: Infinity, latitude: 0 }, { longitude: 0, latitude: NaN },
    { longitude: -180.001, latitude: 0 }, { longitude: 0, latitude: 90.001 },
  ]) {
    assert.equal(toCrewEvidenceCoordinates(invalid), undefined, JSON.stringify(invalid));
  }
  for (const accuracyMeters of [-1, NaN, Infinity]) {
    const result = toCrewEvidenceCoordinates({ ...captureCoordinates, accuracyMeters });
    assert.equal(result.accuracyMeters, null);
  }
});

test('An imported photo declaring zero longitude and latitude retains those EXIF coordinates', () => {
  const { photo } = require('./helpers/photo-exif.cjs');
  const { readPhotoGps } = load('src/utils/photoGps.ts');
  const original = photo();
  for (let offset = 92; offset <= 132; offset += 8) original.writeUInt32LE(0, offset);
  const before = Buffer.from(original);
  assert.deepEqual(plain(readPhotoGps(original, true)), { latitude: 0, longitude: 0, accuracyMeters: null });
  assert.equal(readPhotoGps(original), null);
  assert.deepEqual(original, before);
});

function fieldHarness() {
  const testSource = fs.readFileSync('tests/t05b.test.cjs', 'utf8');
  const scope = {
    require: (name) => name === 'node:test' ? { test() {} } : require(name),
    structuredClone, setTimeout, clearTimeout, Uint8Array, URL, AbortController,
  };
  vm.runInNewContext(`${testSource.split("test('T05B initial submission")[0]};
    globalThis.fixture = { fieldHarness, measured };`, scope);
  const h = scope.fixture.fieldHarness();
  const draft = scope.fixture.measured(h);
  draft.locationProof = { kind: 'POSITION_CHECKLIST', observedChainageMeters: 5.25 };
  draft.captures = [captureCoordinates, importedCoordinates, null].map((coordinates, index) => ({
    ...draft.captures[0], id: id(11 + index), purpose: 'MEASUREMENT', coordinates,
    upload: { fileId: id(21 + index) },
  }));
  h.runtime.api.getFieldEvidenceReal = async (_project, _task, fileId) => ({
    fileId, state: 'VERIFIED', checksum: 'a'.repeat(64), mediaType: 'image/jpeg', sizeBytes: 3,
  });
  return { ...h, draft };
}

test('API-095 freezes different GPS per photo and keeps body, origin and headers on exact replay', async () => {
  const h = fieldHarness();
  let request;
  const submit = h.runtime.api.submitFieldTaskReal;
  h.runtime.api.submitFieldTaskReal = async (...args) => {
    request = plain(args);
    await submit(...args);
    throw Error('lost response after commit');
  };
  await assert.rejects(h.m.submitFieldDraft(h.draft, h.runtime), /lost response/);
  const saved = h.stored();
  assert.equal(saved.command.phase, 'pending');
  assert.deepEqual(plain(saved.command.body.evidence[0].coordinates), captureCoordinates);
  assert.deepEqual(plain(saved.command.body.evidence[1].coordinates), importedCoordinates);
  assert.equal(Object.hasOwn(saved.command.body.evidence[2], 'coordinates'), false);
  assert.equal(saved.command.body.locationProof.observedChainageMeters, 5.25);
  saved.captures[0].coordinates = importedCoordinates;
  h.runtime.api.submitFieldTaskReal = async (...args) => {
    assert.deepEqual(plain(args), request);
    return submit(...args);
  };
  const result = await h.m.submitFieldDraft(saved, h.runtime, true);
  assert.equal(result.command.phase, 'confirmed');
});

test('point work pending retains the parent submission for reconciliation', async () => {
  const h = fieldHarness();
  const failure = { response: { status: 409, data: { code: 'field_point_work_pending' } } };
  h.runtime.api.submitFieldTaskReal = async () => { throw failure; };
  await assert.rejects(h.m.submitFieldDraft(h.draft, h.runtime), error => error === failure);
  assert.equal(h.stored().command.phase, 'pending');
  assert.match(h.m.fieldErrorMessage(failure), /điểm hiện trường/);
});

test('API-096 snapshot inconsistency keeps the acknowledged command and never sends another POST', async () => {
  const h = fieldHarness();
  const failure = { response: { status: 409, data: { code: 'field_submission_snapshot_inconsistent' } } };
  h.runtime.api.getFieldSubmissionDetailReal = async () => { throw failure; };
  await assert.rejects(h.m.submitFieldDraft(h.draft, h.runtime), error => error === failure);
  const acknowledged = h.stored();
  assert.equal(acknowledged.command.phase, 'acknowledged');
  await assert.rejects(h.m.submitFieldDraft(acknowledged, h.runtime, true), error => error === failure);
  assert.equal(h.calls.filter(call => call === 'submit').length, 1);
  assert.deepEqual(h.stored().command, acknowledged.command);
  assert.match(h.m.fieldErrorMessage(failure), /đối soát/i);
});

function offlineOperation(kind) {
  const operation = {
    schemaVersion: 1, originId: id(1), effectId: id(1), kind, originalActorId: id(2),
    sourceDeviceId: id(3), snapshotId: id(4), taskId: id(5), assignmentId: id(6),
    taskVersion: 'AAAAAAAAB9E=', dependencies: [],
  };
  if (kind === 'FIELD_START') {
    operation.fieldStart = { originId: operation.originId, claimedAt: acquiredAt, deviceId: operation.sourceDeviceId };
  } else {
    operation.fieldSubmission = {
      originId: operation.originId, startOriginId: id(7), captureType: 'MEASUREMENT', deviceId: operation.sourceDeviceId,
      evidence: [{
        captureOriginId: id(8), fileId: null, purpose: 'BEFORE', checksumSha256: 'a'.repeat(64),
        mediaType: 'image/jpeg', capturedAt: acquiredAt, sizeBytes: 3,
      }],
    };
  }
  return operation;
}

test('Legacy FIELD_START and FIELD_SUBMISSION preserve the established canonical hashes', async () => {
  const expected = {
    FIELD_START: [
      '8d428af422a49af69e90e46833e41f6d1e0b97f2644652cec0a51877018c8ecd',
      'f4bd84477e03bc79a7d4f379d3baf37390ccd65e59c3e0c74beb64a0773c5c5e',
    ],
    FIELD_SUBMISSION: [
      '357b9d1c8a19afe4b3f3c6bc1884784a8b5cb8cbdde2ea84f46ea8e29ef7f5e9',
      '57024b9b8b5c9a6bb0d29025e3b340c8a084422be3302f28968dc3dc42ede2be',
    ],
  };
  for (const [kind, [core, envelope]] of Object.entries(expected)) {
    const operation = offlineOperation(kind);
    operation.corePayloadHash = await canonical.fieldCoreHash(operation, sha);
    const descriptor = await canonical.describeOfflineOperation(operation, sha);
    assert.equal(descriptor.corePayloadHash, core);
    assert.equal(descriptor.envelopeHash, envelope);
    const attached = await canonical.canonicalOfflineAttached(id(9), id(10), [operation], 'fixture', sha);
    assert.ok(!attached.includes('coordinates'));
    const reopened = canonical.parseOfflineAttachedPreservingDecimals(attached);
    assert.equal(await canonical.canonicalOfflineAttached(reopened.batchId, reopened.sourceDeviceRegistrationId,
      reopened.operations, reopened.signature, sha), attached);
  }
});

test('Signed FIELD GPS changes both hashes and cannot be rewritten with an admitted server file ID', async () => {
  const operation = offlineOperation('FIELD_SUBMISSION');
  operation.corePayloadHash = await canonical.fieldCoreHash(operation, sha);
  const legacy = await canonical.describeOfflineOperation(operation, sha);
  operation.fieldSubmission.evidence[0].coordinates = captureCoordinates;
  await assert.rejects(canonical.describeOfflineOperation(operation, sha));
  operation.corePayloadHash = await canonical.fieldCoreHash(operation, sha);
  const descriptor = await canonical.describeOfflineOperation(operation, sha);
  assert.notEqual(descriptor.corePayloadHash, legacy.corePayloadHash);
  assert.notEqual(descriptor.envelopeHash, legacy.envelopeHash);
  const attached = await canonical.canonicalOfflineAttached(id(9), id(10), [operation], 'fixture', sha);
  const wirePhoto = JSON.parse(attached).operations[0].fieldSubmission.evidence[0];
  assert.deepEqual(wirePhoto.coordinates, { ...captureCoordinates, acquiredAt: '2026-11-28T01:02:03.12+00:00' });
  assert.equal(wirePhoto.fileId, null);
  operation.fieldSubmission.evidence[0].fileId = id(21);
  await assert.rejects(canonical.describeOfflineOperation(operation, sha));
});

test('Signed evidence GPS uses .NET Web double spelling at the fixed/scientific boundaries', () => {
  const cases = [
    { longitude: -0, latitude: 0, accuracyMeters: 0, tokens: ['-0', '0', '0'] },
    { longitude: 0.0001, latitude: -0.00001, accuracyMeters: 1e16, tokens: ['0.0001', '-1E-05', '10000000000000000'] },
    { longitude: -1e-7, latitude: Number.MIN_VALUE, accuracyMeters: 1e17, tokens: ['-1E-07', '5E-324', '1E+17'] },
    { longitude: 106.1234, latitude: 21.8, accuracyMeters: Number.MAX_VALUE, tokens: ['106.1234', '21.8', '1.7976931348623157E+308'] },
  ];
  for (const { longitude, latitude, accuracyMeters, tokens } of cases) {
    const operation = offlineOperation('FIELD_SUBMISSION');
    operation.corePayloadHash = 'a'.repeat(64);
    operation.fieldSubmission.evidence[0].coordinates = { longitude, latitude, accuracyMeters, source: null, acquiredAt: null };
    const serialized = canonical.serializeOfflineOperation(operation);
    assert.ok(serialized.includes(`"coordinates":{"longitude":${tokens[0]},"latitude":${tokens[1]},"accuracyMeters":${tokens[2]},"source":null,"acquiredAt":null}`));
  }
});

test('FIELD and REPAIR GPS core and envelope hashes match the pinned .NET reference', async () => {
  // The reference build uses the 628b24d FieldCaptureCoordinates DTO and unchanged Web hashing.
  const oracleVectors = {
    FIELD_SUBMISSION: [
      '614ea0c34cfe83748cfddc96dfd4d844495347522eb6e93870fda30226cffd04',
      '36ea24d5edbbd72e825fb987fe0970cb650f899683809b91c369bed79c734334',
    ],
    REPAIR_ASSESSMENT: [
      '0447042612f57d90954aebcb08700f3b436963fb5ca804f31d2a14c6a0949dd4',
      '661b6c2e26baa30bfa6b57e9b2c7f2f52567764e2ee95abe005f7569d705c304',
    ],
  };
  for (const [kind, [core, envelope]] of Object.entries(oracleVectors)) {
    const operation = offlineOperation('FIELD_SUBMISSION');
    operation.kind = kind;
    const { evidence, originId, deviceId } = operation.fieldSubmission;
    evidence[0].coordinates = captureCoordinates;
    evidence.push({
      captureOriginId: id(12), fileId: null, purpose: 'MEASUREMENT', checksumSha256: 'b'.repeat(64),
      mediaType: 'image/png',
      coordinates: { longitude: -1e-7, latitude: Number.MIN_VALUE, accuracyMeters: 1e17, source: 'EXIF', acquiredAt: null },
    }, {
      captureOriginId: id(13), fileId: null, purpose: 'MEASUREMENT', checksumSha256: 'c'.repeat(64),
      mediaType: 'image/png',
    });
    if (kind === 'REPAIR_ASSESSMENT') {
      delete operation.fieldSubmission;
      operation.repair = {
        resourceId: id(15), action: 'assessment', assessment: { originId, fieldFirstStartId: id(7), deviceId, evidence },
      };
    }
    const hashCore = kind === 'FIELD_SUBMISSION' ? canonical.fieldCoreHash : canonical.repairCoreHash;
    operation.corePayloadHash = await hashCore(operation, sha);
    const descriptor = await canonical.describeOfflineOperation(operation, sha);
    assert.equal(descriptor.corePayloadHash, core);
    assert.equal(descriptor.envelopeHash, envelope);
  }
});

test('API-096 evidence references join shuffled capture IDs and keep missing photos unlinked', () => {
  const { fieldEvidenceForReadback } = load('src/api/crewFieldReadback.ts');
  const evidence = [captureCoordinates, importedCoordinates, null].map((coordinates, index) => ({
    captureOriginId: id(11 + index), fileId: null, purpose: 'MEASUREMENT',
    checksumSha256: 'a'.repeat(64), mediaType: 'image/jpeg', ...(coordinates ? { coordinates } : {}),
  }));
  const reference = (index) => ({
    evidenceLinkId: id(30 + index), captureOriginId: evidence[index].captureOriginId,
    fileId: id(20 + index), fileVersion: 'AAAAAAAAB9E=', checksumSha256: evidence[index].checksumSha256,
  });
  const first = reference(0);
  const second = reference(1);
  const submission = { evidence, evidenceReferences: [second, first] };
  const rows = fieldEvidenceForReadback(submission);
  assert.deepEqual(Array.from(rows, row => row.fileId ?? null), [first.fileId, second.fileId, null]);
  assert.deepEqual(Array.from(rows, row => row.reference?.evidenceLinkId ?? null), [first.evidenceLinkId, second.evidenceLinkId, null]);
  assert.deepEqual(rows[0].declaration.coordinates, captureCoordinates);
  assert.deepEqual(rows[1].declaration.coordinates, importedCoordinates);
  assert.equal(rows[2].declaration.coordinates, undefined);
  assert.ok(submission.evidence.every(photo => photo.fileId === null));
});

test('API-096 ignores ambiguous references and preserves the authorized legacy declaration', () => {
  const { fieldEvidenceForReadback } = load('src/api/crewFieldReadback.ts');
  const photo = { captureOriginId: id(11), fileId: id(21), checksumSha256: 'a'.repeat(64) };
  const link = { captureOriginId: photo.captureOriginId, fileId: photo.fileId, checksumSha256: photo.checksumSha256 };
  assert.equal(fieldEvidenceForReadback({ evidence: [photo] })[0].fileId, photo.fileId);
  for (const evidenceReferences of [
    [], [link, { ...link, fileId: id(22) }], [{ ...link, fileId: id(22) }],
    [{ ...link, checksumSha256: 'b'.repeat(64) }],
  ]) {
    assert.equal(fieldEvidenceForReadback({ evidence: [photo], evidenceReferences })[0].fileId, null);
  }
});

test('API-096 requests the selected revision and preserves its own proof and evidence', async () => {
  const requests = [];
  const projectId = id(1);
  const taskId = id(2);
  const revisions = new Map([
    [id(3), { id: id(3), taskId, revision: 1, locationProof: null, evidence: [{ coordinates: captureCoordinates }] }],
    [id(4), { id: id(4), taskId, revision: 2, locationProof: { kind: 'UNKNOWN' }, evidence: [] }],
    [id(5), { id: id(5), taskId, revision: 3, locationProof: { kind: 'POSITION_CHECKLIST', observedChainageMeters: 5.25 }, evidence: [{ coordinates: importedCoordinates }] }],
    [id(6), { id: id(6), taskId, revision: 4, locationProof: { kind: 'GPS_CAPTURE', longitude: 3, latitude: 1 }, evidence: [] }],
  ]);
  const api = load('src/api/crewApi.ts', {
    axios: require('axios'),
    './client': { apiClient: { get: async path => {
      requests.push(path);
      return { data: structuredClone(revisions.get(path.split('/').at(-1))), headers: {} };
    } } },
    './problemDetails': {},
    '../offline/upload-queue': {},
    './crewAssignmentAuthority': {},
    '../utils/crew-chainage': load('src/utils/crew-chainage.ts'),
  });
  for (const selected of [id(6), id(3), id(5), id(4)]) {
    const result = await api.getFieldSubmissionDetailReal(projectId, taskId, selected);
    assert.deepEqual(result.data, revisions.get(selected));
    assert.equal(requests.at(-1), `/projects/${projectId}/field-inspection-tasks/${taskId}/submissions/${selected}`);
  }
});
