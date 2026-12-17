const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { randomUUID, createHash } = require('node:crypto');
const ts = require('typescript');

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sha = async (value) => digest(value);
const load = (file, imports) => {
  const code = ts.transpile(readFileSync(file, 'utf8'), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  const output = {};
  new Function('exports', 'require', code)(output, (name) => {
    assert.ok(name in imports, name);
    return imports[name];
  });
  return output;
};

function setup(t, kind = 'NORMAL') {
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
  let signError = false;
  let writeError = false;
  let publishError = false;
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
    device: { signingPublicKey: 'local-test-key' },
    source: { projectId: bundle.task.projectId, taskId: bundle.task.taskId, assignmentId: bundle.task.assignmentId,
      snapshotId: bundle.snapshotId, taskVersion: bundle.task.version, revisionId: bundle.task.revisionId,
      timeAnchorId: bundle.timeAnchorId, round: bundle.round, state: 'ACCEPTED', acceptedAt: bundle.serverTime,
      deviceId: bundle.deviceId, deviceRegistrationId: registrationId },
  };
  const api = load('src/api/crewTaskR4Api.ts', {
    './client': {}, './problemDetails': {}, '../utils/uuid': { uuidv4: randomUUID },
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
        const signature = Buffer.from(digest(manifest).repeat(2), 'hex').toString('base64');
        const stored = {
          projectId, identity: owner, body: await protocol.canonicalOfflineAttached(sourceBatchId, registration, operations, signature, sha),
          proof: { kind: 'signed-crew-capture-v3-batch', sourceBatchId, registrationId: registration,
            deviceId: bundle.deviceId, descriptors, manifest },
        };
        signed.push(stored);
        return stored;
      },
    },
    '../utils/uuid': { uuidv4: randomUUID },
    './crewOfflineCrypto': load('src/api/crewOfflineCrypto.ts', {}),
    './crewOfflineDevice': {
      inspectOfflineDevice: async () => ({ deviceId: bundle.deviceId, capability: {} }),
      readCrewR4OfflineSource: async () => registeredSource,
      crewOfflineNative: () => ({
        verifyManifest: async (key, manifest, signature) =>
          key === 'local-test-key' && signature === Buffer.from(digest(manifest).repeat(2), 'hex').toString('base64'),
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
        const bytes = photos.get(sealed.get(photo.vault.assetId));
        if (!bytes) throw Error('media_file_missing');
        return bytes.slice();
      },
    },
    './crewSafetyWorkflow': { crewReadGuard: () => {} },
    './crewTaskR4Api': api,
    './crewTaskR4BundleStore': { openDefaultCrewR4SqlitePort: async () => db, sha256BytesStrict: sha },
  };
  const reopen = () => load('src/api/crewR4WorkDraft.ts', imports);
  const read = (store = reopen()) => store.readCrewR4WorkDraft(identity, bundle, rowKey);
  const capture = (number, phase = 'before', opts = {}) => {
    const uri = 'photo:' + number;
    photos.set(uri, Uint8Array.from([255, 216, 255, number]));
    return reopen().stageCrewR4WorkPhoto({ identity, bundle, rowKey, registrationId, phase,
      omitGps: opts.omitGps ?? false, photo: { uri },
      metadata: { capturedAt: opts.capturedAt ?? new Date(Date.now() + 1000 + number).toISOString(),
        coordinates: opts.coordinates === null ? null : { latitude: opts.latitude ?? 10.0002,
          longitude: opts.longitude ?? 106, accuracyMeters: opts.accuracyMeters ?? 10 } },
    });
  };
  const confirm = (mode = 'NORMAL') => reopen().confirmCrewR4BeforePhotos(identity, bundle, rowKey, mode);
  const complete = (store = reopen()) => store.completeCrewR4Repair(identity, bundle, rowKey);
  return {
    reopen, bundle, rowKey, identity, photos, signed, read, capture, confirm, complete, api,
    failSigning: () => { signError = true; },
    failSaving: () => { writeError = true; },
    interruptPublish: () => { publishError = true; },
    resume: () => { signError = writeError = publishError = false; },
    recover: () => reopen().recoverCrewR4WorkDraft(identity, bundle, rowKey),
  };
}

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
  await ctx.confirm('FAST_TRACK');
  await ctx.complete();
  await assert.rejects(ctx.capture(4, 'after'), /crew_repair_mode_invalid/);
  const resumed = await ctx.capture(4, 'after', { omitGps: true });
  assert.equal(resumed.repair.mode, 'FAST_TRACK');
  assert.ok(resumed.captures[0].evidence.capture);
  assert.equal(resumed.captures[3].evidence.capture, undefined);
  assert.equal(resumed.captures[3].operation.crewCapture.latitude, null);
  assert.equal(resumed.captures[3].operation.crewCapture.longitude, null);
  assert.equal(resumed.captures[3].operation.crewCapture.accuracyMeters, null);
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
