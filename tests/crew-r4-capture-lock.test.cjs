const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { randomUUID, createHash, generateKeyPairSync, sign, verify } = require('node:crypto');
const ts = require('typescript');

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sha = async (value) => digest(value);
const load = (file, imports) => {
  const code = ts.transpile(readFileSync(file, 'utf8'), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  const output = {};
  new Function('exports', 'require', '__DEV__', code)(output, (name) => {
    assert.ok(name in imports, name);
    return imports[name];
  }, false);
  return output;
};

function setup(t, kind = 'NORMAL', { realTransfers = false } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec('CREATE TABLE local_draft (id TEXT PRIMARY KEY, kind TEXT, payload TEXT, created_at TEXT, updated_at TEXT)');
  const db = {
    runAsync: async (sql, ...args) => {
      if (publishError && sql.startsWith('UPDATE local_draft') && !JSON.parse(args[0]).pendingCapture) {
        throw Error('interrupted_after_signing');
      }
      return sqlite.prepare(sql).run(...args);
    },
    getFirstAsync: async (sql, ...args) => sqlite.prepare(sql).get(...args),
    getAllAsync: async (sql, ...args) => sqlite.prepare(sql).all(...args),
  };
  const photos = new Map();
  const signed = [];
  const sealed = new Map();
  const lockClaims = [];
  const transfers = [];
  const admissions = [];
  const admissionIds = new Map();
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const publicKeySpki = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const encodedClaim = claim => Buffer.from('roadguard.h5.direct-sync.v1\0' + claim);
  const signClaim = claim => sign('sha256', encodedClaim(claim), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64');
  const verifyClaim = (claim, signature) => verify('sha256', encodedClaim(claim),
    { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64'));
  let signError = false;
  let writeError = false;
  let publishError = false;
  let readError;
  let syncAction = () => {};
  let openDraftAction = () => {};
  const identity = { actor: randomUUID(), partition: randomUUID(), environment: 'test-alias', role: 'REPAIR_CREW' };
  const bundle = {
    task: { projectId: randomUUID(), taskId: randomUUID(), assignmentId: randomUUID(), crewId: identity.actor,
      revisionId: randomUUID(), version: 'AAAAAAAAAAE=', kind },
    round: 1, snapshotId: randomUUID(), timeAnchorId: randomUUID(), deviceId: randomUUID(),
    serverTime: '2026-12-01T00:00:00.000Z',
    photoRules: { observationMin: 3, measurementMin: 3, repairBeforeMin: 3, repairAfterMin: 3 },
    defects: [], approvedItems: [], route: { centerline: [[105.999, 10.0002], [106.001, 10.0002]], sections: [] },
  };
  const defectId = randomUUID();
  bundle.defects.push({ defectId, code: 'POTHOLE', point: { latitude: 10, longitude: 106 } });
  bundle.approvedItems.push({ defectId });
  const pointId = randomUUID();
  bundle.verificationTargets = [{ pointId }];
  const rowKey = kind === 'NORMAL' ? 'repair:' + defectId : kind === 'FIELD' ? 'point:' + pointId : 'survey:0';
  const registrationId = randomUUID();
  const protocol = load('src/api/crewOfflineProtocol.ts', {});
  const registeredSource = {
    device: { signingPublicKey: publicKeySpki },
    source: { projectId: bundle.task.projectId, taskId: bundle.task.taskId, assignmentId: bundle.task.assignmentId,
      snapshotId: bundle.snapshotId, taskVersion: bundle.task.version, revisionId: bundle.task.revisionId,
      timeAnchorId: bundle.timeAnchorId, round: bundle.round, state: 'ACCEPTED', acceptedAt: bundle.serverTime,
      deviceId: bundle.deviceId, deviceRegistrationId: registrationId },
  };
  const api = load('src/api/crewTaskR4Api.ts', {
    './client': { apiClient: { post: async (path, request) => {
      assert.equal(path, `/projects/${bundle.task.projectId}/crew-tasks/${bundle.task.taskId}/capture-admissions`);
      admissions.push(request);
      const admissionId = admissionIds.get(request.captureOriginId) ?? randomUUID();
      admissionIds.set(request.captureOriginId, admissionId);
      return { data: { admissionId, captureOriginId: request.captureOriginId, uploadTargetId: bundle.task.taskId } };
    } } }, './problemDetails': {}, '../utils/uuid': { uuidv4: randomUUID },
  });
  const imports = {
    '../utils/base64': load('src/utils/base64.ts', {}),
    'expo-file-system': {
      File: class { constructor(uri) { this.uri = uri; } async arrayBuffer() { return photos.get(this.uri).slice().buffer; } },
    },
    '../offline/checksum': { generateChecksum: sha },
    '../offline/crewCaptureV3Sync': {
      prepareSignedCrewCaptureBatch: async (owner, projectId, registration, operations) => {
        if (signError) throw Error('offline_signature_self_verify_failed');
        const sourceBatchId = randomUUID();
        const descriptors = await Promise.all(operations.map((op) => protocol.describeOfflineOperation(op, sha)));
        const manifest = protocol.canonicalOfflineManifest(projectId, sourceBatchId, registration, descriptors);
        const signature = signClaim(manifest);
        const stored = {
          projectId, identity: owner, body: await protocol.canonicalOfflineAttached(sourceBatchId, registration, operations, signature, sha),
          proof: { kind: 'signed-crew-capture-v3-batch', sourceBatchId, registrationId: registration,
            deviceId: bundle.deviceId, descriptors, manifest },
        };
        signed.push(stored);
        return stored;
      },
      sendSignedCrewCaptureBatch: async (record, _owner, { assertCurrent }) => {
        syncAction();
        assertCurrent();
        return { phase: 'RECONCILED', verifiedItems: record.proof.descriptors };
      },
    },
    '../utils/uuid': { uuidv4: randomUUID },
    './crewOfflineCrypto': load('src/api/crewOfflineCrypto.ts', {}),
    './crewOfflineDevice': {
      inspectOfflineDevice: async () => ({ deviceId: bundle.deviceId, capability: {} }),
      readCrewR4OfflineSource: async () => registeredSource,
      deviceBinding: (_owner, deviceId) => deviceId,
      crewOfflineNative: () => ({
        signManifest: async (deviceId, claim) => {
          assert.equal(deviceId, bundle.deviceId);
          lockClaims.push(claim);
          return signClaim(claim);
        },
        verifyManifest: async (key, manifest, signature) =>
          key === publicKeySpki && verifyClaim(manifest, signature),
      }),
    },
    './crewOfflineJournal': { openOfflineJournal: async () => ({ list: async () => signed }) },
    './crewOfflineProtocol': protocol,
    './crewOfflineWorkflow': { requireOfflineNativeAcceptance: async () => {} },
    './crewMediaVault': {
      sealCrewPhoto: async (owner, photo, _guard, assetId) => {
        if (writeError) throw Error('media_write_failed');
        assert.equal(sealed.has(assetId), false, 'never overwrite a sealed asset');
        sealed.set(assetId, photo.uri);
        return {
          version: 1, actor: owner.actor, environment: owner.environment, role: owner.role, assetId,
          sizeBytes: photo.size, checksumSha256: photo.checksum,
        };
      },
      readCrewPhotoBytes: async (owner, photo) => {
        if (readError) throw readError;
        const bytes = photos.get(sealed.get(photo.vault.assetId));
        if (!bytes) throw Error('Call to function readMediaRange has been rejected\n→ Caused by: media_path_invalid');
        if (digest(bytes) !== photo.checksum) throw Error('media_checksum_changed');
        return bytes.slice();
      },
    },
    './crewSafetyWorkflow': { crewReadGuard: () => {} },
    './crewTaskR4Api': api,
    './crewR4Incidents': load('src/api/crewR4Incidents.ts', { './crewTaskR4Api': api, './crewOfflineProtocol': protocol }),
    './crewR4EvidenceUpload': {
      transferCrewR4Evidence: async ({ bytes, lostBefore, purpose, captureOriginId, assertCurrent }) => {
        assertCurrent();
        const fileId = randomUUID();
        transfers.push({ bytes: bytes?.slice(), lostBefore, purpose, captureOriginId, fileId });
        if (lostBefore?.cancel === false) throw Error('crew_r4_locked_before_unreadable');
        return { fileId, fileVersion: 'upload-ver', lostBefore: lostBefore ? true : undefined };
      },
      runCrewR4Transfers: async (rows, admit, checked) => {
        const tickets = [];
        for (const row of rows) tickets.push(await (await admit(row))());
        return checked(tickets);
      },
      verifyCrewR4Transfers: async (tickets, check) => { check(); return tickets; },
    },
    './crewTaskR4BundleStore': { openDefaultCrewR4SqlitePort: async () => { openDraftAction(); return db; }, sha256BytesStrict: sha },
  };
  const puts = [];
  const metadataReads = [];
  let beforePut = async () => {};
  let restartTransfers = () => {};
  if (realTransfers) {
    const sessions = new Map();
    const fileRows = new Map();
    const loadTransfers = () => load('src/api/crewR4EvidenceUpload.ts', {
      '../utils/uuid': { uuidv4: randomUUID },
      '../offline/upload-queue': { sameQueueIdentity: owner => owner.actor === identity.actor },
      '../offline/database': { openDatabase: () => db, initDatabase: async () => {} },
      './crewTaskR4BundleStore': { sha256BytesStrict: sha },
      './uploadPartUrlRenewal': load('src/api/uploadPartUrlRenewal.ts', {}),
      './client': { apiClient: { post: async (path, { admissionId, captureOriginId, upload }) => {
        assert.equal(path, '/offline/uploads');
        assert.equal(admissionIds.get(captureOriginId), admissionId);
        assert.equal(upload.targetId, bundle.task.taskId);
        const row = { id: randomUUID(), fileId: randomUUID(), partSizeBytes: 3, status: 'PENDING', version: 'upload-v' };
        sessions.set(row.id, { row, captureOriginId, upload, parts: [] });
        fileRows.set(row.fileId, row.id);
        return { data: row };
      } } },
      './crewApi': {
        isCrewResourceId: id => /^[a-f0-9-]{36}$/.test(id),
        getCrewUploadSession: async id => ({ ...sessions.get(id).row }),
        requestCrewUploadPartUrls: async (id, [partNumber]) => ({ parts: [{ partNumber,
          url: `https://storage.invalid/${id}/${partNumber}`, expiresAt: '2099-01-01T00:00:00Z' }] }),
        putCrewUploadPartBytes: async (url, bytes) => {
          const [, id, part] = new URL(url).pathname.split('/');
          const session = sessions.get(id);
          assert.equal(session.parts[Number(part) - 1], undefined, 'A verified or acknowledged part must not be sent again');
          await beforePut(session.captureOriginId, Number(part));
          puts.push([session.captureOriginId, Number(part)]);
          session.parts[Number(part) - 1] = Buffer.from(bytes);
          session.row.status = 'UPLOADING';
          return { etag: `part-${part}` };
        },
        completeCrewUpload: async (id, parts, checksum) => {
          const session = sessions.get(id);
          assert.deepEqual(parts, [1, 2].map(partNumber => ({ partNumber, etag: `part-${partNumber}` })));
          assert.equal(digest(Buffer.concat(session.parts)), checksum);
          session.row.status = 'VERIFIED';
          return { ...session.row };
        },
        getCrewFileMetadata: async fileId => {
          const session = sessions.get(fileRows.get(fileId));
          metadataReads.push(session.captureOriginId);
          return { ...session.upload, id: fileId, status: session.row.status, version: 'file-v' };
        },
      },
    });
    restartTransfers = () => { imports['./crewR4EvidenceUpload'] = loadTransfers(); };
    restartTransfers();
  }
  const reopen = () => load('src/api/crewR4WorkDraft.ts', imports);
  const read = (store = reopen()) => store.readCrewR4WorkDraft(identity, bundle, rowKey);
  const capture = (number, phase = 'before', opts = {}) => {
    const uri = 'photo:' + number;
    photos.set(uri, Uint8Array.from([255, 216, 255, number]));
    return reopen().stageCrewR4WorkPhoto({ identity, bundle, rowKey, registrationId, phase,
      omitGps: opts.omitGps ?? false, photo: { uri },
      metadata: { capturedAt: opts.capturedAt ?? new Date(Date.now() + (phase === 'after' ? 1000 : -3000) + number).toISOString(),
        coordinates: opts.coordinates === null ? null : { latitude: opts.latitude ?? 10.0002,
          longitude: opts.longitude ?? 106, accuracyMeters: opts.accuracyMeters ?? 10 } },
    });
  };
  const confirm = (mode = 'NORMAL') => reopen().confirmCrewR4BeforePhotos(identity, bundle, rowKey, mode);
  const complete = (store = reopen()) => store.completeCrewR4Repair(identity, bundle, rowKey);
  return {
    reopen, bundle, rowKey, identity, photos, signed, read, capture, confirm, complete, api, registrationId,
    lockClaims, verifyClaim, transfers, admissions,
    puts, metadataReads, restartTransfers, beforePut: action => { beforePut = action; },
    failReading: error => { readError = error; },
    beforeSignedDispatch: action => { syncAction = action; },
    beforeDraftOpen: action => { openDraftAction = action; },
    failSigning: () => { signError = true; },
    failSaving: () => { writeError = true; },
    interruptPublish: () => { publishError = true; },
    resume: () => { signError = writeError = publishError = false; },
    recover: () => reopen().recoverCrewR4WorkDraft(identity, bundle, rowKey),
  };
}

for (const kind of ['FIELD', 'SURVEY', 'MEASURE', 'NORMAL']) {
  test(`${kind} uploads only the persisted signed photo without submitting or locking the editor`, async (t) => {
    const ctx = setup(t, kind);
    const { identity, bundle, rowKey } = ctx;
    const draft = await ctx.capture(1);
    const id = draft.captures[0].evidence.captureOriginId;
    const persisted = await ctx.read();
    const work = ctx.reopen();
    const devices = [];
    const options = { assertCurrent: () => {}, assertDevice: async registration => devices.push(registration) };
    const upload = () => work.uploadCrewR4WorkPhoto(identity, bundle, rowKey, id, options);
    await Promise.all([upload(), upload()]);
    assert.deepEqual(devices, [ctx.registrationId]);
    assert.deepEqual(ctx.admissions.map(request => request.captureOriginId), [id]);
    assert.equal(ctx.transfers.length, 1);
    assert.deepEqual(await ctx.read(), persisted);
    const edited = await ctx.capture(2);
    assert.equal(edited.captures.length, 2);
    await work.removeCrewR4WorkPhoto(identity, bundle, rowKey, id);
    await assert.rejects(upload(), /crew_signed_photo_required/);
    await assert.rejects(work.uploadCrewR4WorkPhoto(identity, bundle, `${rowKey}:wrong`, id, options), /crew_signed_photo_required/);
    assert.equal(ctx.admissions.length, 1);
  });
}

for (const preUploaded of [0, 1, 3]) {
  test(`submission reuses M30 and validates M29 for all photos with ${preUploaded} manual uploads`, async (t) => {
    const ctx = setup(t, 'FIELD', { realTransfers: true });
    const { identity, bundle, rowKey } = ctx;
    for (const n of [1, 2, 3]) await ctx.capture(n);
    const draft = await ctx.read();
    const before = draft.captures.map(({ evidence }) => evidence);
    const ids = before.map(photo => photo.captureOriginId);
    const entry = { kind: 'VERIFICATION', clientResultId: draft.clientResultId, before };
    const work = ctx.reopen();
    const options = { assertCurrent: () => {}, assertDevice: async () => {} };
    const blocked = Promise.withResolvers();
    const atPut = Promise.withResolvers();
    if (preUploaded === 1) ctx.beforePut(async (id, part) => {
      assert.equal(id, ids[0], 'Submit waits for the overlapping manual upload before reading its receipt');
      if (part === 1) { atPut.resolve(); await blocked.promise; }
    });
    const manual = Promise.all(ids.slice(0, preUploaded).map(id => work.uploadCrewR4WorkPhoto(identity, bundle, rowKey, id, options)));
    if (preUploaded === 1) await Promise.race([atPut.promise, manual]);
    else await manual;
    const staged = { ...draft, submission: { entries: [entry] } };
    await work.writeCrewR4WorkDraft(identity, bundle, rowKey, staged, draft);
    const submitting = Promise.withResolvers();
    const result = work.verifyAndUploadCrewR4WorkPhotos(identity, bundle, staged, entry,
      () => submitting.resolve(), { rowKey });
    if (preUploaded === 1) {
      await Promise.race([submitting.promise, result]);
      await Promise.resolve();
      assert.deepEqual(ctx.puts, []);
      blocked.resolve();
      await manual;
      ctx.beforePut(async () => {});
    }
    const evidence = await result;
    assert.deepEqual(evidence.map(photo => photo.captureOriginId), ids);
    assert.ok(evidence.every(photo => photo.fileId && photo.fileVersion === 'file-v'));
    assert.equal(new Set(evidence.map(photo => photo.fileId)).size, 3);
    assert.equal(ctx.puts.length, 6);
    for (const id of ids) {
      assert.deepEqual(ctx.puts.filter(([capture]) => capture === id).map(([, part]) => part), [1, 2]);
      assert.equal(ctx.metadataReads.filter(capture => capture === id).length, ids.indexOf(id) < preUploaded ? 2 : 1);
    }
  });
}

test('manual upload resumes its durable ACK across restart and ignores a removed capture', async (t) => {
  const ctx = setup(t, 'FIELD', { realTransfers: true });
  const { identity, bundle, rowKey } = ctx;
  const options = { assertCurrent: () => {}, assertDevice: async () => {} };
  const first = await ctx.capture(1);
  const id = first.captures[0].evidence.captureOriginId;
  ctx.beforePut(async (_id, part) => { if (part === 2) throw Error('network dropped'); });
  await assert.rejects(ctx.reopen().uploadCrewR4WorkPhoto(identity, bundle, rowKey, id, options), /network dropped/);
  assert.deepEqual(ctx.puts, [[id, 1]]);
  ctx.restartTransfers();
  ctx.beforePut(async () => {});
  await ctx.reopen().uploadCrewR4WorkPhoto(identity, bundle, rowKey, id, options);
  assert.deepEqual(ctx.puts, [[id, 1], [id, 2]]);

  const second = await ctx.capture(2);
  const removedId = second.captures[1].evidence.captureOriginId;
  const work = ctx.reopen();
  await assert.rejects(work.uploadCrewR4WorkPhoto(identity, bundle, rowKey, removedId, {
    ...options, assertDevice: async () => { await work.removeCrewR4WorkPhoto(identity, bundle, rowKey, removedId); },
  }), /crew_signed_photo_required/);
  assert.deepEqual(ctx.admissions.map(request => request.captureOriginId), [id, id]);
  await assert.rejects(work.uploadCrewR4WorkPhoto(identity, { ...bundle, round: 2 }, rowKey, id, options), /crew_signed_photo_required/);
});

test('manual upload stops before admission when the session changes during the device read', async (t) => {
  const ctx = setup(t, 'MEASURE');
  const draft = await ctx.capture(1);
  let current = true;
  await assert.rejects(ctx.reopen().uploadCrewR4WorkPhoto(ctx.identity, ctx.bundle, ctx.rowKey,
    draft.captures[0].evidence.captureOriginId, {
      assertDevice: async () => { current = false; },
      assertCurrent: () => { if (!current) throw Error('session changed'); },
    }), /session changed/);
  assert.equal(ctx.admissions.length, 0);
  assert.equal(ctx.transfers.length, 0);
});

test('a failed third signature does not persist a third capture or unlock the confirmation', async (t) => {
  const ctx = setup(t);
  await ctx.capture(1);
  await ctx.capture(2);
  ctx.failSigning();
  await assert.rejects(ctx.capture(3), /offline_signature_self_verify_failed/);
  assert.equal((await ctx.read()).captures.length, 2);
});

test('a failed third file save leaves two signed captures and confirmation locked after restart', async (t) => {
  const ctx = setup(t);
  await ctx.capture(1);
  await ctx.capture(2);
  ctx.failSaving();
  await assert.rejects(ctx.capture(3), /media_write_failed/);
  assert.equal(ctx.signed.length, 2);
  assert.equal((await ctx.read()).captures.length, 2);
  await assert.rejects(ctx.confirm(), /crew_capture_recovery_pending/);
  ctx.resume();
  assert.equal((await ctx.recover()).captures.length, 3);
});

test('recovers the same sealed capture and signed bytes after restart without signing again', async (t) => {
  const ctx = setup(t);
  ctx.interruptPublish();
  await assert.rejects(ctx.capture(1), /interrupted_after_signing/);
  const pending = (await ctx.read()).pendingCapture;
  assert.equal(ctx.signed.length, 1);
  const body = ctx.signed[0].body;
  const otherSnapshot = { ...ctx.bundle, snapshotId: randomUUID(), round: 2 };
  assert.equal(await ctx.reopen().recoverCrewR4WorkDraft(ctx.identity, otherSnapshot, ctx.rowKey), null);
  assert.equal(await ctx.reopen().countCrewR4HistoricalDrafts(ctx.identity, otherSnapshot), 1);
  const otherAccount = { ...ctx.identity, actor: randomUUID(), partition: randomUUID() };
  assert.equal(await ctx.reopen().countCrewR4HistoricalDrafts(otherAccount, otherSnapshot), 0);
  ctx.resume();
  ctx.signed[0].body = body.replace(/"signature":"[^"]+"/, `"signature":"${Buffer.alloc(64).toString('base64')}"`);
  await assert.rejects(ctx.recover(), /crew_signed_photo_required/);
  assert.equal((await ctx.read()).captures.length, 0);
  assert.deepEqual((await ctx.read()).pendingCapture, pending);
  ctx.signed[0].body = body;
  const recovered = await ctx.recover();
  assert.deepEqual(recovered.captures, [pending.capture]);
  assert.equal(recovered.pendingCapture, undefined);
  assert.equal((await ctx.recover()).captures.length, 1);
  assert.equal(ctx.signed.length, 1);
  assert.equal(ctx.signed[0].body, body);
  const store = ctx.reopen();
  const captureId = pending.capture.evidence.captureOriginId;
  const preview = await store.readCrewR4WorkPhotoPreview(ctx.identity, ctx.bundle, ctx.rowKey, captureId);
  assert.equal(preview, `data:image/jpeg;base64,${Buffer.from(ctx.photos.get('photo:1')).toString('base64')}`);
  await assert.rejects(store.readCrewR4WorkPhotoPreview(otherAccount, ctx.bundle, ctx.rowKey, captureId), /crew_signed_photo_required/);
  await assert.rejects(store.readCrewR4WorkPhotoPreview(ctx.identity, otherSnapshot, ctx.rowKey, captureId), /crew_signed_photo_required/);
  assert.deepEqual(await store.listCrewR4SubmittedPhotos(ctx.identity, ctx.bundle.task), []);
  const saved = await ctx.read(store);
  const entry = { clientResultId: saved.clientResultId, before: [saved.captures[0].evidence] };
  await store.writeCrewR4WorkDraft(ctx.identity, ctx.bundle, ctx.rowKey, { ...saved, terminal: true, submission: {
    batchId: randomUUID(), entries: [entry], receipts: [{ clientResultId: entry.clientResultId, status: 'ACCEPTED', resultId: randomUUID() }],
  } }, saved);
  const [submitted] = await store.listCrewR4SubmittedPhotos(ctx.identity, ctx.bundle.task);
  assert.equal(submitted.captureOriginId, captureId);
  assert.equal(await store.readCrewR4SubmittedPhotoPreview(ctx.identity, ctx.bundle.task, submitted.id, captureId), preview);
  await assert.rejects(store.readCrewR4SubmittedPhotoPreview(otherAccount, ctx.bundle.task, submitted.id, captureId), /crew_signed_photo_required/);
  await assert.rejects(store.readCrewR4SubmittedPhotoPreview(ctx.identity, { ...ctx.bundle.task, assignmentId: randomUUID() }, submitted.id, captureId), /crew_signed_photo_required/);
});

test('after photos are unavailable before confirming the before set and marking repair completed', async (t) => {
  const ctx = setup(t);
  await assert.rejects(ctx.capture(10, 'after'), /crew_repair_not_completed/);
  for (const number of [1, 2, 3]) await ctx.capture(number);
  await ctx.confirm();
  await assert.rejects(ctx.capture(10, 'after'), /crew_repair_not_completed/);
  await ctx.complete();
  const draft = await ctx.capture(10, 'after');
  assert.equal(draft.captures.at(-1).phase, 'after');
  assert.ok(draft.captures.at(-1).evidence.capture);
});

test('confirming checks three through five distinct, signed and readable photos at the runtime boundary', async (t) => {
  const ctx = setup(t);
  await assert.rejects(() => ctx.confirm(), /photo_set_incomplete/);
  for (const number of [1, 2]) await ctx.capture(number);
  await assert.rejects(() => ctx.confirm(), /photo_set_incomplete/);
  await ctx.capture(3);
  ctx.photos.delete('photo:3');
  await assert.rejects(() => ctx.confirm(), /crew_before_photo_unavailable/);
  await assert.rejects(ctx.capture(1), /photo_set_incomplete/);
  assert.equal((await ctx.read()).repair, undefined);
});

test('a corrupt stored signature cannot confirm the before set', async (t) => {
  const ctx = setup(t);
  for (const number of [1, 2, 3]) await ctx.capture(number);
  ctx.signed[2].body = ctx.signed[2].body.replace(/"signature":"[^"]+"/, '"signature":"AAAA"');
  await assert.rejects(() => ctx.confirm(), /crew_before_photo_unavailable/);
  assert.equal((await ctx.read()).repair, undefined);
});

test('before order and bytes are immutable through the storage writer after reopening', async (t) => {
  const ctx = setup(t);
  for (const number of [1, 2, 3, 4, 5]) await ctx.capture(number);
  await assert.rejects(ctx.capture(6), /photo_set_incomplete/);
  const confirmed = await ctx.confirm();
  const draft = await ctx.read();
  assert.deepEqual(draft.repair.beforeCaptureIds, confirmed.captures.map((item) => item.evidence.captureOriginId));
  await assert.rejects(ctx.capture(8), /photo_set_locked/);
  const altered = { ...draft, captures: [...draft.captures].reverse() };
  await assert.rejects(() => ctx.reopen().writeCrewR4WorkDraft(ctx.identity, ctx.bundle, ctx.rowKey, altered, draft), /photo_set_locked/);
  const replaced = structuredClone(draft);
  replaced.captures[0].evidence.capture.longitude = 107;
  await assert.rejects(() => ctx.reopen().writeCrewR4WorkDraft(ctx.identity, ctx.bundle, ctx.rowKey, replaced, draft), /photo_set_locked/);
  await assert.rejects(() => ctx.reopen().removeCrewR4WorkPhoto(ctx.identity, ctx.bundle, ctx.rowKey, draft.repair.beforeCaptureIds[0]), /photo_set_locked/);
});

test('legacy M05 photo rules default each cap to five and supplied caps remain per phase', async (t) => {
  const ctx = setup(t);
  const { crewR4WorkPhotoMax } = ctx.reopen();
  assert.equal(crewR4WorkPhotoMax(ctx.bundle, ctx.rowKey, 'before'), 5);
  assert.equal(crewR4WorkPhotoMax(ctx.bundle, ctx.rowKey, 'after'), 5);
  ctx.bundle.photoRules.repairBeforeMax = 3;
  ctx.bundle.photoRules.repairAfterMax = 4;
  for (const number of [1, 2, 3]) await ctx.capture(number);
  await assert.rejects(ctx.capture(4), /photo_set_incomplete/);
  await ctx.confirm();
  await ctx.complete();
  for (const number of [5, 6, 7, 8]) await ctx.capture(number, 'after');
  await assert.rejects(ctx.capture(9, 'after'), /photo_set_incomplete/);
});

test('Fast Track uses checked pinned criteria and stores no after GPS across reload', async (t) => {
  const ctx = setup(t, 'SURVEY');
  const { bundle, identity, rowKey } = ctx;
  const coords = [[105.999, 10.0002], [106.001, 10.0002]];
  bundle.route = { centerline: coords, sections: [{ sectionId: 'section', fromM: 0, toM: 300,
    warrantyEndsAt: '2099-01-01T00:00:00Z' }] };
  bundle.policy = { revisionId: bundle.task.revisionId, effectiveAt: bundle.serverTime,
    rules: [{ code: 'POTHOLE', mode: 'CONDITIONAL', maxLengthMm: 300, maxWidthMm: 200, maxDepthMm: 30,
      maxVolumeM3: '0.001800000', checkIds: ['SAFE'] }] };
  bundle.fastTrackWindows = [{ sectionId: 'section', startBefore: '2099-01-01T00:00:00Z' }];
  const saveFields = (safe, lengthMm) => ctx.reopen().writeCrewR4WorkFields(identity, bundle, rowKey,
    { defectCode: 'POTHOLE', lengthMm, widthMm: '200', depthMm: '30', lengthM: '', maxOpeningMm: '',
      checklist: { SAFE: safe }, fastTrackEnabled: true, showDiscoveryMeasurements: true, note: '', fieldOutcome: null });
  for (const number of [1, 2, 3]) await ctx.capture(number);
  await saveFields(false, '300');
  await assert.rejects(ctx.confirm('FAST_TRACK'), /fast_track_not_eligible/);
  await saveFields(true, '301');
  await assert.rejects(ctx.confirm('FAST_TRACK'), /fast_track_not_eligible/);
  await saveFields(true, '300');
  const locked = await ctx.confirm('FAST_TRACK');
  const { beforeLock } = locked.repair;
  assert.equal(ctx.lockClaims.length, 1);
  assert.ok(ctx.verifyClaim(ctx.lockClaims[0], beforeLock.signature));
  const claim = JSON.parse(ctx.lockClaims[0]);
  assert.equal(claim.scope.projectId, bundle.task.projectId);
  assert.equal(claim.scope.localDefectId, locked.localDefectId);
  assert.equal(claim.scope.deviceRegistrationId, ctx.registrationId);
  assert.equal(claim.scope.clientResultId, locked.clientResultId);
  assert.deepEqual(claim.captures.map(({ signedPayloadSha256 }) => signedPayloadSha256).sort(),
    ctx.signed.map(({ proof }) => proof.descriptors[0].envelopeHash).sort());
  assert.deepEqual((await ctx.confirm('FAST_TRACK')).repair.beforeLock, beforeLock);
  assert.equal(ctx.lockClaims.length, 1);
  assert.equal(await ctx.reopen().observeCrewR4LockedBeforeLoss(identity, bundle, locked), null);
  await ctx.complete();
  await assert.rejects(ctx.capture(4, 'after'), /crew_repair_mode_invalid/);
  const resumed = await ctx.capture(4, 'after', { omitGps: true });
  assert.equal(resumed.repair.mode, 'FAST_TRACK');
  assert.ok(resumed.captures[0].evidence.capture);
  assert.equal(resumed.captures[3].evidence.capture, undefined);
  assert.equal(resumed.captures[3].operation.crewCapture.latitude, null);
  assert.equal(resumed.captures[3].operation.crewCapture.longitude, null);
  assert.equal(resumed.captures[3].operation.crewCapture.accuracyMeters, null);

  const work = ctx.reopen();
  const observe = draft => work.observeCrewR4LockedBeforeLoss(identity, bundle, draft);
  const entry = { kind: 'FAST_TRACK', code: 'POTHOLE', clientResultId: resumed.clientResultId, localDefectId: resumed.localDefectId,
    before: resumed.captures.slice(0, 3).map(capture => capture.evidence), after: [resumed.captures.at(-1).evidence] };
  const submitPhotos = (allowLockedBeforeCancellation, source = entry) =>
    work.verifyAndUploadCrewR4WorkPhotos(identity, bundle, resumed, source, undefined, { allowLockedBeforeCancellation });
  ctx.failReading(Error('MEDIA_KEY_RECOVERY_REQUIRED'));
  await assert.rejects(observe(resumed), /MEDIA_KEY_RECOVERY_REQUIRED/);
  await assert.rejects(submitPhotos(true), /MEDIA_KEY_RECOVERY_REQUIRED/);
  assert.equal(ctx.admissions.length, 0);
  ctx.failReading(undefined);
  ctx.photos.set('photo:1', Uint8Array.from([255, 216, 255, 77]));
  assert.equal(await observe(resumed), 'BEFORE_FILE_CORRUPTED');
  ctx.photos.delete('photo:1');
  assert.equal(await observe(resumed), 'BEFORE_FILE_LOST');
  const historical = structuredClone(resumed);
  delete historical.repair.beforeLock;
  delete historical.repair.beforeLockSubject;
  assert.equal(await observe(historical), 'BEFORE_FILE_LOST');
  await assert.rejects(work.verifyAndUploadCrewR4WorkPhotos(identity, bundle, historical, entry, undefined,
    { allowLockedBeforeCancellation: true }), /media_path_invalid/);
  await assert.rejects(observe({
    ...resumed, repair: { ...resumed.repair, beforeLock: { ...beforeLock, signature: Buffer.alloc(64).toString('base64') } },
  }), /incident_lock_invalid/);
  await assert.rejects(submitPhotos(true, { ...entry, localDefectId: randomUUID() }), /media_path_invalid/);
  assert.equal(ctx.admissions.length, 0);
  await assert.rejects(submitPhotos(false), /crew_r4_locked_before_unreadable/);
  assert.equal(ctx.transfers[0].lostBefore.cancel, false);
  const uploaded = await submitPhotos(true);
  assert.deepEqual(uploaded.map(({ captureOriginId }) => captureOriginId),
    [...entry.before, ...entry.after].map(({ captureOriginId }) => captureOriginId));
  assert.equal(uploaded[0].fileId, ctx.transfers[1].fileId);
  assert.equal(ctx.transfers[1].lostBefore.cancel, true);
  assert.equal(ctx.transfers[1].bytes, undefined);
  assert.deepEqual((await ctx.read()).repair.beforeLock, beforeLock);
  assert.deepEqual((await ctx.read()).captures, resumed.captures);
});

test('PM11 condition evidence restarts by exact incident attempt and verifies only new signed GPS photos', async (t) => {
  const ctx = setup(t, 'FIELD');
  const { identity, bundle, registrationId } = ctx;
  const incident = {
    incidentId: randomUUID(), verificationAttemptId: randomUUID(), state: 'VERIFY_REQUIRED',
    actions: ['SUBMIT_VERIFICATION'], requestedAt: new Date(Date.now() - 30_000).toISOString(),
    point: { latitude: 10, longitude: 106 },
  };
  const stage = (number, { capturedAt, coordinates, assertCurrent } = {}) => {
    const uri = 'condition:' + number;
    ctx.photos.set(uri, Uint8Array.from([255, 216, 255, number]));
    return ctx.reopen().stageCrewR4ConditionPhoto({
      identity, bundle, incident, registrationId, photo: { uri }, assertCurrent,
      metadata: { capturedAt: capturedAt ?? new Date(Date.now() - 1000).toISOString(),
        coordinates: coordinates ?? { latitude: 10.0002, longitude: 106, accuracyMeters: 60 } },
    });
  };
  await ctx.capture(10);
  const original = await ctx.read();
  await assert.rejects(stage(10), /photo_set_incomplete/);
  await assert.rejects(stage(11, { capturedAt: new Date(Date.now() - 31_000).toISOString() }), /crew_capture_time_invalid/);
  await assert.rejects(stage(12, { coordinates: { latitude: 10.001, longitude: 106, accuracyMeters: 1 } }), /gps_invalid/);
  await assert.rejects(stage(13, { coordinates: { latitude: 10, longitude: 106, accuracyMeters: 61 } }), /gps_invalid/);
  await assert.rejects(stage(14, { assertCurrent: () => { throw Error('route_changed'); } }), /route_changed/);
  assert.equal(ctx.signed.length, 1);
  ctx.interruptPublish();
  await assert.rejects(stage(15), /interrupted_after_signing/);
  const previousBytes = ctx.signed[1].body;
  ctx.resume();
  const restarted = ctx.reopen();
  assert.equal(await restarted.recoverCrewR4ConditionDraft(identity, bundle, {
    ...incident, verificationAttemptId: randomUUID(),
  }), null);
  assert.equal(await restarted.recoverCrewR4ConditionDraft(identity, bundle, {
    ...incident, incidentId: randomUUID(),
  }), null);
  let routeOpen = true;
  const guard = () => { if (!routeOpen) throw Error('route_changed'); };
  ctx.beforeDraftOpen(() => { routeOpen = false; });
  await assert.rejects(restarted.recoverCrewR4ConditionDraft(identity, bundle, incident, guard), /route_changed/);
  ctx.beforeDraftOpen(() => {});
  assert.equal((await restarted.readCrewR4ConditionDraft(identity, bundle, incident)).pendingCapture.capture.phase, 'condition');
  const recovered = await restarted.recoverCrewR4ConditionDraft(identity, bundle, incident);
  assert.equal(recovered.captures.length, 1);
  assert.equal(recovered.captures[0].phase, 'condition');
  assert.equal(ctx.signed[1].body, previousBytes);
  assert.equal(ctx.signed.length, 2);
  await assert.rejects(restarted.verifyAndUploadCrewR4ConditionPhotos(identity, bundle, incident, recovered), /photo_set_incomplete/);
  await assert.rejects(stage(15), /photo_set_incomplete/);
  for (const number of [16, 17, 18, 19]) await stage(number);
  await assert.rejects(stage(20), /photo_set_incomplete/);
  const current = await restarted.readCrewR4ConditionDraft(identity, bundle, incident);
  const { captureOriginId } = current.captures.at(-1).evidence;
  routeOpen = true;
  ctx.beforeDraftOpen(() => { routeOpen = false; });
  await assert.rejects(restarted.removeCrewR4ConditionPhoto(identity, bundle, incident, captureOriginId, guard), /route_changed/);
  ctx.beforeDraftOpen(() => {});
  assert.deepEqual(await restarted.readCrewR4ConditionDraft(identity, bundle, incident), current);
  const trimmed = await restarted.removeCrewR4ConditionPhoto(identity, bundle, incident, captureOriginId);
  assert.equal(trimmed.captures.length, 4);
  await assert.rejects(restarted.verifyAndUploadCrewR4ConditionPhotos(identity, bundle, incident, current), /crew_work_draft_changed/);
  routeOpen = true;
  ctx.beforeSignedDispatch(() => { routeOpen = false; });
  await assert.rejects(restarted.verifyAndUploadCrewR4ConditionPhotos(identity, bundle, incident, trimmed, undefined, guard), /route_changed/);
  assert.equal(ctx.admissions.length, 0);
  routeOpen = true;
  ctx.beforeSignedDispatch(() => {});
  const uploaded = await restarted.verifyAndUploadCrewR4ConditionPhotos(identity, bundle, incident, trimmed, undefined, guard);
  assert.deepEqual(uploaded.map(({ fileId }) => fileId), ctx.transfers.map(({ fileId }) => fileId));
  assert.ok(ctx.admissions.every(({ purpose, clientResultId }) =>
    purpose === 'CURRENT_CONDITION' && clientResultId === incident.verificationAttemptId));
  assert.ok(ctx.transfers.every(({ purpose, bytes, lostBefore }) => purpose === 'CURRENT_CONDITION' && bytes.length && !lostBefore));
  assert.deepEqual(await ctx.read(), original);
  assert.equal((await restarted.listCrewR4WorkDrafts(identity, bundle)).length, 1);
});

test('PM12 Fast Track uses the same decimal measurements before locking the signed photo set', async (t) => {
  const ctx = setup(t, 'SURVEY');
  const { bundle, identity, rowKey } = ctx;
  bundle.route.sections = [{ sectionId: 'section', fromM: 0, toM: 300, warrantyEndsAt: '2099-01-01T00:00:00Z' }];
  bundle.policy = { revisionId: bundle.task.revisionId, effectiveAt: bundle.serverTime,
    rules: [{ code: 'LONGITUDINAL_CRACK', mode: 'CONDITIONAL', maxOpeningMmExclusive: '3' }] };
  bundle.fastTrackWindows = [{ sectionId: 'section', startBefore: '2099-01-01T00:00:00Z' }];
  bundle.measurementRules = [{ code: 'LONGITUDINAL_CRACK', ruleVersion: 1, requiredFields: ['lengthM', 'maxOpeningMm'] }];
  const saveFields = (maxOpeningMm) => ctx.reopen().writeCrewR4WorkFields(identity, bundle, rowKey,
    { defectCode: 'LONGITUDINAL_CRACK', lengthMm: '', widthMm: '', depthMm: '', lengthM: '1,25', maxOpeningMm,
      checklist: {}, fastTrackEnabled: true, showDiscoveryMeasurements: false, note: '', fieldOutcome: null });
  for (const number of [1, 2, 3]) await ctx.capture(number);
  await saveFields('');
  await assert.rejects(ctx.confirm('FAST_TRACK'), /fast_track_not_eligible/);
  await saveFields('3,0');
  await assert.rejects(ctx.confirm('FAST_TRACK'), /fast_track_not_eligible/);
  await saveFields('2,5');
  const locked = await ctx.confirm('FAST_TRACK');
  assert.equal(locked.repair.mode, 'FAST_TRACK');
  assert.equal(locked.repair.beforeCaptureIds.length, 3);
});

test('NORMAL may submit a 120 m warning but cannot journal an outside photo even if the screen is bypassed', async (t) => {
  const ctx = setup(t);
  const { bundle, rowKey, api } = ctx;
  const degrees = (distance) => distance * 180 / (Math.PI * 6_371_008.8);
  bundle.defects[0].point.latitude = 0;
  const boundaryOnEarth = api.crewGpsDistanceMeters({ latitude: 10, longitude: 106 },
    { latitude: 10 + degrees(60), longitude: 106 });
  assert.equal(api.classifyNormalPhotoDistance(boundaryOnEarth), 'OK');
  assert.equal(api.classifyNormalPhotoDistance(60), 'OK');
  assert.equal(api.classifyNormalPhotoDistance(120), 'WARNING');
  assert.equal(api.classifyNormalPhotoDistance(120.0001), 'BLOCKED_OUTSIDE');
  for (const number of [1, 2, 3]) await ctx.capture(number);
  await ctx.confirm();
  await ctx.complete();
  for (const [number, distance] of [[4, 60], [5, 100], [6, 119.99999]]) {
    await ctx.capture(number, 'after', { latitude: degrees(distance) });
  }
  const draft = await ctx.read();
  const submit = (saved) => {
    const before = saved.captures.filter((item) => item.phase === 'before').map((item) => item.evidence);
    const after = saved.captures.filter((item) => item.phase === 'after').map((item) => item.evidence);
    return ctx.reopen().assertCrewR4NewWorkSubmission(bundle, rowKey, saved, [{
      clientResultId: saved.clientResultId, kind: 'NORMAL', defectId: bundle.defects[0].defectId,
      before, after, performedAt: before.at(-1).capture.capturedAt, finishedAt: after.at(-1).capture.capturedAt,
    }]);
  };
  assert.doesNotThrow(() => submit(draft));
  await assert.rejects(ctx.capture(7, 'after', { latitude: degrees(120.0001) }), /normal_photo_outside/);
  assert.deepEqual((await ctx.read()).captures, draft.captures);
});

test('new discovery distinguishes accuracy, centerline distance, and the two route ends before signing', async (t) => {
  const ctx = setup(t, 'SURVEY');
  const degrees = meters => meters * 180 / (Math.PI * 6_371_008.8);
  ctx.bundle.route.centerline = [[105.999, 0], [106.001, 0]];
  await assert.rejects(ctx.capture(1, 'before', { coordinates: null }), /gps_invalid/);
  await assert.rejects(ctx.capture(2, 'before', { latitude: 0, accuracyMeters: 60.1 }), /gps_invalid/);
  await assert.rejects(ctx.capture(3, 'before', { latitude: degrees(60.1) }), /crew_gps_outside_route_corridor/);
  for (const longitude of [105.99899, 106.00101]) {
    await assert.rejects(ctx.capture(4, 'before', { latitude: 0, longitude }), /crew_gps_outside_route_ends/);
  }
  assert.equal(ctx.signed.length, 0);
  await ctx.capture(5, 'before', { latitude: degrees(60), accuracyMeters: 60 });
  await ctx.capture(6, 'before', { latitude: degrees(65) });
  const draft = await ctx.capture(7, 'before', { latitude: 0 });
  const before = draft.captures.map(({ evidence }) => evidence);
  const entry = { kind: 'OBSERVATION', localDefectId: draft.localDefectId, clientResultId: draft.clientResultId,
    before, point: before[0].capture };
  assert.doesNotThrow(() => ctx.reopen().assertCrewR4NewWorkSubmission(ctx.bundle, ctx.rowKey, draft, [entry]));
  // Previously signed evidence can be read back even when its anchor would now fail the preflight.
  const invalid = { ...entry, point: before[1].capture };
  await assert.rejects(ctx.reopen().verifyAndUploadCrewR4WorkPhotos(ctx.identity, ctx.bundle, draft, invalid), /crew_gps_outside_route_corridor/);
  assert.deepEqual((await ctx.read()).captures, draft.captures);
});

test('a FIELD draft can verify only the original assigned point and cannot carry a NORMAL round', async (t) => {
  const ctx = setup(t, 'FIELD');
  ctx.bundle.route.centerline = [[105.999, 0], [106.001, 0]];
  for (const number of [1, 2, 3]) await ctx.capture(number);
  const draft = await ctx.read();
  const entry = {
    kind: 'VERIFICATION', clientResultId: draft.clientResultId, verificationTargetId: ctx.bundle.verificationTargets[0].pointId,
    before: draft.captures.map(({ evidence }) => evidence), outcome: 'CONFIRMED',
  };
  const check = (result) => ctx.reopen().assertCrewR4NewWorkSubmission(ctx.bundle, ctx.rowKey, draft, [result]);
  assert.doesNotThrow(() => check(entry));
  assert.throws(() => check({ ...entry, verificationTargetId: randomUUID() }), /crew_work_draft_changed/);
  assert.throws(() => check({ ...entry, round: 1 }), /crew_work_draft_changed/);
});
