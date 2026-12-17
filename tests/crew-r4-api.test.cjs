'use strict';
/**
 * Crew R4 API & Domain Contract Tests (MOCK fixtures — isolated from live sandbox)
 * Covers M01–M10, M31, BigInt volumeM3, 3–5 photo rules, FIELD vs NORMAL verification,
 * Fast Track pinned policy evaluation, 503 fail-closed, and all 36 Crew contract IDs:
 * A01 A06 A07 A08 A09 A10 A13 A14 A15 A17 A18 A19 A20 A21 A22 A23 A24 A25 A26 A27
 * A28 A29 A30 A31 A32 A34 A35 A37 A38 A39 A40 A45 A48 H-M01 H-M02 H-M04
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const axios = require('axios');

const PROJECT_ID = '72f84201-c001-4000-8000-000000000002';
const ROUTE_ID = '70000000-0000-4000-8000-000000000002';
const TASK_ID = '70000000-0000-4000-8000-000000000003';
const CREW_A = '70000000-0000-4000-8000-000000000004';
const CREW_B = '70000000-0000-4000-8000-000000000005';
const ASSIGN_A = '70000000-0000-4000-8000-000000000006';
const ASSIGN_B = '70000000-0000-4000-8000-000000000072';
const REV_V1 = '70000000-0000-4000-8000-000000000010';
const DEVICE_ID = '70000000-0000-4000-8000-000000000026';
const SNAPSHOT_1 = '70000000-0000-4000-8000-000000000023';
const ANCHOR_1 = '70000000-0000-4000-8000-000000000073';
const BATCH_1 = '70000000-0000-4000-8000-000000000022';
const DEFECT_1 = '70000000-0000-4000-8000-000000000015';
const DEFECT_2 = '70000000-0000-4000-8000-000000000016';
const TARGET_1 = '70000000-0000-4000-8000-000000000084';

function loadCrewR4Api(adapter) {
  const calls = [];
  const client = axios.create({ baseURL: 'http://mock.local/api/v1' });
  client.defaults.adapter = async (config) => {
    calls.push({
      method: (config.method || 'get').toUpperCase(),
      url: config.url,
      params: config.params ?? null,
      body: config.data ? JSON.parse(config.data) : null,
      ifMatch: config.headers?.get?.('If-Match') ?? config.headers?.['If-Match'] ?? null,
      idempotencyKey: config.headers?.get?.('Idempotency-Key') ?? config.headers?.['Idempotency-Key'] ?? null,
    });
    return adapter(config, calls.length);
  };

  const modules = new Map();
  let uuidSeq = 1;
  function load(rel) {
    if (modules.has(rel)) return modules.get(rel).exports;
    const mod = { exports: {} };
    modules.set(rel, mod);
    const full = path.join(__dirname, '..', rel);
    const js = ts.transpileModule(fs.readFileSync(full, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    vm.runInNewContext(js, {
      module: mod,
      exports: mod.exports,
      BigInt,
      require: (name) => {
        if (name === 'axios') return axios;
        if (name === './client') return { apiClient: client };
        if (name === './problemDetails') return load('src/api/problemDetails.ts');
        if (name === '../utils/uuid') return { uuidv4: () => `00000000-0000-4000-8000-${String(uuidSeq++).padStart(12, '0')}` };
        throw new Error(`Unexpected import: ${name}`);
      },
    }, { filename: rel });
    return mod.exports;
  }

  return { api: load('src/api/crewTaskR4Api.ts'), calls };
}

function ok(config, data, status = 200, etag = null) {
  return { status, statusText: String(status), data, headers: etag ? { etag } : {}, config };
}

function problem(config, status, code, extra = {}) {
  return new axios.AxiosError(
    `HTTP ${status}`,
    'ERR_BAD_RESPONSE',
    config,
    {},
    {
      status,
      statusText: String(status),
      data: { status, code, correlationId: `corr-${code}`, ...extra },
      headers: {},
      config,
    },
  );
}

function makeBeforePhotos(count, baseIdx = 1, withGps = true, baseTs = '2026-12-13T01:00:') {
  return Array.from({ length: count }, (_, i) => ({
    fileId: `70000000-0000-4000-8000-${String(400 + baseIdx * 10 + i).padStart(12, '0')}`,
    captureOriginId: `70000000-0000-4000-8000-${String(1400 + baseIdx * 10 + i).padStart(12, '0')}`,
    ...(withGps
      ? {
          capture: {
            latitude: 10.77,
            longitude: 106.7,
            accuracyMeters: 8,
            capturedAt: `${baseTs}${String(i * 8).padStart(2, '0')}Z`,
          },
        }
      : { capturedAt: `${baseTs}${String(i * 8).padStart(2, '0')}Z` }),
  }));
}

function makePolicyV1() {
  return {
    revisionId: REV_V1,
    revisionNo: 1,
    effectiveAt: '2026-12-12T23:45:00Z',
    rules: [
      { code: 'ALLIGATOR_CRACK', mode: 'NORMAL_ONLY' },
      {
        code: 'LONGITUDINAL_CRACK',
        mode: 'CONDITIONAL',
        maxOpeningMmExclusive: '3.00',
        checkIds: ['SINGLE', 'NO_SPALL', 'NO_STEP', 'STABLE', 'TREATMENT_NEEDED', 'SAFE'],
        methodRef: 'DEMO-CRACK-01',
      },
      { code: 'OBLIQUE_CRACK', mode: 'NORMAL_ONLY' },
      {
        code: 'POTHOLE',
        mode: 'CONDITIONAL',
        maxLengthMm: 500,
        maxWidthMm: 300,
        maxDepthMm: 40,
        maxVolumeM3: '0.006000000',
        checkIds: ['LOCALIZED', 'BASE_SOUND', 'NO_JOINT_DAMAGE', 'SAFE', 'METHOD_READY'],
        methodRef: 'DEMO-PATCH-01',
      },
      { code: 'REPAIR_PATCH', mode: 'OBSERVE' },
      {
        code: 'TRANSVERSE_CRACK',
        mode: 'CONDITIONAL',
        maxOpeningMmExclusive: '3.00',
        checkIds: ['SINGLE', 'NO_SPALL', 'NO_STEP', 'STABLE', 'TREATMENT_NEEDED', 'SAFE'],
        methodRef: 'DEMO-CRACK-01',
      },
    ],
    methods: [
      { ref: 'DEMO-CRACK-01', text: 'Bơm keo khe nứt BTXM' },
      { ref: 'DEMO-PATCH-01', text: 'Vá ổ gà BTXM nhanh' },
    ],
    validUntil: null,
  };
}

// ---------------------------------------------------------------------------
// 1. Pothole BigInt volumeM3 & Photo Set Rules (3–5)
// ---------------------------------------------------------------------------

test('[MOCK] BigInt calculatePotholeVolumeM3 computes exact 9-decimal string without float drift (A09, A13, A26)', () => {
  const { api } = loadCrewR4Api(async () => { throw new Error('no network'); });
  assert.equal(api.calculatePotholeVolumeM3(500, 300, 40), '0.006000000');
  assert.equal(api.calculatePotholeVolumeM3(300, 200, 30), '0.001800000');
  assert.equal(api.calculatePotholeVolumeM3(1, 1, 1), '0.000000001');
  assert.equal(api.calculatePotholeVolumeM3(1000, 1000, 1000), '1.000000000');
  assert.equal(api.calculatePotholeVolumeM3(1234, 567, 89), '0.062271342');
  assert.throws(() => api.calculatePotholeVolumeM3(0, 300, 40), /invalid_pothole_dimensions/);
  assert.throws(() => api.calculatePotholeVolumeM3(-10, 300, 40), /invalid_pothole_dimensions/);
  assert.throws(() => api.calculatePotholeVolumeM3(500.5, 300, 40), /invalid_pothole_dimensions/);
});

test('[MOCK] Photo set enforces 3–5 distinct photos, stop at 5, replace blurry before seal, lock after seal (A22, A23, A30)', () => {
  const { api } = loadCrewR4Api(async () => { throw new Error('no network'); });
  const two = makeBeforePhotos(2, 1, true);
  assert.equal(api.validateCrewPhotoSet(two, { requireGps: true }).ok, false);
  assert.equal(api.validateCrewPhotoSet(two, { requireGps: true }).code, 'photo_set_incomplete');

  const six = makeBeforePhotos(6, 2, true);
  assert.equal(api.validateCrewPhotoSet(six, { requireGps: true }).ok, false);
  assert.equal(api.validateCrewPhotoSet(six, { requireGps: true }).code, 'photo_set_incomplete');

  // Duplicate photo rejected
  const dup = [two[0], two[1], { ...two[0] }];
  assert.equal(api.validateCrewPhotoSet(dup, { requireGps: true }).ok, false);
  assert.equal(api.validateCrewPhotoSet(dup, { requireGps: true }).code, 'photo_set_incomplete');

  // Valid 3 and 5
  const five = makeBeforePhotos(5, 3, true);
  assert.equal(api.validateCrewPhotoSet(five, { requireGps: true }).ok, true);

  // Stop adding at 5
  const extra = makeBeforePhotos(1, 9, true)[0];
  assert.throws(() => api.addPhotoToCrewSet(five, extra, { sealed: false }), /photo_set_max_reached/);

  // Replace blurry before seal allowed
  const replaced = api.replacePhotoInCrewSet(five, 1, extra, { sealed: false });
  assert.equal(replaced.length, 5);
  assert.equal(replaced[1].fileId, extra.fileId);

  // Sealed set is read-only
  assert.throws(() => api.addPhotoToCrewSet(makeBeforePhotos(3, 4, true), extra, { sealed: true }), /photo_set_locked/);
  assert.throws(() => api.replacePhotoInCrewSet(five, 0, extra, { sealed: true }), /photo_set_locked/);

  // Fast Track after photos forbid GPS
  const afterWithGps = makeBeforePhotos(3, 5, true);
  assert.equal(api.validateCrewPhotoSet(afterWithGps, { forbidGps: true }).ok, false);
  const afterNoGps = makeBeforePhotos(3, 5, false);
  assert.equal(api.validateCrewPhotoSet(afterNoGps, { forbidGps: true }).ok, true);
});

// ---------------------------------------------------------------------------
// 2. M01..M06: Inbox 503 fail-closed, Replacement B, Accept Online-Only, Decline A-Only
// ---------------------------------------------------------------------------

test('[MOCK] M01 fails closed on 503 service_unavailable (NEVER empty list or mock fallback)', async () => {
  const { api } = loadCrewR4Api(async (config) => {
    throw problem(config, 503, 'service_unavailable');
  });
  await assert.rejects(
    () => api.listMyCrewTasksR4(),
    (err) => {
      const info = api.classifyCrewR4Error(err);
      assert.equal(info.status, 503);
      assert.equal(info.code, 'service_unavailable');
      assert.match(info.message, /503|không khả dụng/i);
      return true;
    },
  );
});

test('[MOCK] M02/M03/M04/M05: A01, A14, A17, A40, A45 — pinned V1, online-only M03, B accept-only, decline A-only', async () => {
  const { api, calls } = loadCrewR4Api(async (config) => {
    if (config.method === 'get' && config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}`) {
      return ok(config, {
        taskId: TASK_ID, projectId: PROJECT_ID, routeId: ROUTE_ID, kind: 'MEASURE', state: 'OFFERED',
        assignmentId: ASSIGN_B, crewId: CREW_B, revisionId: REV_V1,
        assignedAt: '2026-12-13T00:00:00Z', endsAt: '2026-12-16T00:00:00Z',
        transferCount: 1, version: 'AAAAAAAAAAI=', actions: ['ACCEPT'], defects: [], packageId: null,
      }, 200, '"AAAAAAAAAAI="');
    }
    if (config.method === 'post' && config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/accept`) {
      return ok(config, {
        taskId: TASK_ID, projectId: PROJECT_ID, routeId: ROUTE_ID, kind: 'MEASURE', state: 'ACCEPTED',
        assignmentId: ASSIGN_B, crewId: CREW_B, revisionId: REV_V1,
        assignedAt: '2026-12-13T00:00:00Z', endsAt: '2026-12-16T00:00:00Z',
        transferCount: 1, version: 'AAAAAAAAAAM=', actions: ['DOWNLOAD', 'WORK'],
      }, 200, '"AAAAAAAAAAM="');
    }
    if (config.method === 'post' && config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/decline`) {
      return ok(config, { taskId: TASK_ID, state: 'AWAITING_REPLACEMENT', version: 'AAAAAAAAAAI=' }, 200, '"AAAAAAAAAAI="');
    }
    throw new Error(`Unexpected ${config.method} ${config.url}`);
  });

  // M02 for replacement B
  const detail = await api.getCrewTaskDetailR4(PROJECT_ID, TASK_ID);
  assert.equal(detail.data.revisionId, REV_V1);
  assert.equal(detail.data.transferCount, 1);
  assert.deepEqual(detail.data.actions, ['ACCEPT']);

  // M04 blocked for B (actions does not include DECLINE)
  await assert.rejects(
    () => api.declineCrewTaskR4(PROJECT_ID, TASK_ID, { assignmentId: ASSIGN_B, reason: 'Bận', actions: detail.data.actions }, detail.etag),
    /replacement_accept_only/,
  );

  // M03 blocked offline
  const command = { assignmentId: ASSIGN_B, deviceId: DEVICE_ID, preparationToken: 'server-ticket-fixture', preparedFiles: [] };
  await assert.rejects(
    () => api.acceptCrewTaskR4(PROJECT_ID, TASK_ID, command, detail.etag, undefined, { isOnline: false }),
    /crew_r4_accept_online_only/,
  );

  // M03 online succeeds with If-Match + Idempotency-Key + deviceId
  const accepted = await api.acceptCrewTaskR4(PROJECT_ID, TASK_ID, command, detail.etag, 'idem-m03-b', { isOnline: true });
  assert.equal(accepted.data.state, 'ACCEPTED');
  assert.equal(calls[1].ifMatch, '"AAAAAAAAAAI="');
  assert.equal(calls[1].idempotencyKey, 'idem-m03-b');
  assert.deepEqual(calls[1].body, command);

  // M04 succeeds for A when DECLINE is in actions
  const declined = await api.declineCrewTaskR4(PROJECT_ID, TASK_ID, { assignmentId: ASSIGN_A, reason: 'Không thể nhận ca', actions: ['ACCEPT', 'DECLINE'] }, '"AAAAAAAAAAE="', 'idem-m04-a');
  assert.equal(declined.data.state, 'AWAITING_REPLACEMENT');
});

// ---------------------------------------------------------------------------
// 3. M07 FIELD vs NORMAL Verification Separation, Fast Track, Observation, Mixed Retry
// ---------------------------------------------------------------------------

test('[MOCK] M07 strictly separates FIELD (outcome) vs NORMAL (round + verificationTargetId), NEVER both (A08, A21, A34, A37, H-M01, H-M02)', async () => {
  const { api, calls } = loadCrewR4Api(async (config) => {
    return ok(config, {
      batchId: BATCH_1,
      receipts: [{ clientResultId: '70000000-0000-4000-8000-000000000014', resultId: '70000000-0000-4000-8000-000000000014', defectId: null, status: 'ACCEPTED', code: null, localDefectId: null, timing: null }],
      normalReviewReady: false,
      routeReleased: false,
    });
  });

  const baseReq = {
    assignmentId: ASSIGN_A,
    deviceId: DEVICE_ID,
    snapshotId: SNAPSHOT_1,
    revisionId: REV_V1,
    timeAnchorId: ANCHOR_1,
    batchId: BATCH_1,
  };

  // Mixing round + outcome MUST fail closed before network
  await assert.rejects(
    () => api.submitCrewTaskResultBatchR4(PROJECT_ID, TASK_ID, {
      ...baseReq,
      entries: [{
        clientResultId: '70000000-0000-4000-8000-000000000014',
        kind: 'VERIFICATION',
        verificationTargetId: TARGET_1,
        outcome: 'NO_DEFECT',
        round: 2,
        before: makeBeforePhotos(3, 1, true),
      }],
    }),
    /verification_mode_conflict/,
  );
  assert.equal(calls.length, 0);

  // FIELD verification with outcome only -> OK
  await api.submitCrewTaskResultBatchR4(PROJECT_ID, TASK_ID, {
    ...baseReq,
    entries: [{
      clientResultId: '70000000-0000-4000-8000-000000000014',
      kind: 'VERIFICATION',
      verificationTargetId: TARGET_1,
      outcome: 'NO_DEFECT',
      before: makeBeforePhotos(3, 1, true),
      note: 'Đã kiểm tra đúng vị trí',
    }],
  }, 'idem-field-1');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.entries[0].outcome, 'NO_DEFECT');
  assert.equal(calls[0].body.entries[0].round, undefined);

  // NORMAL verification with round + verificationTargetId only -> OK
  await api.submitCrewTaskResultBatchR4(PROJECT_ID, TASK_ID, {
    ...baseReq,
    entries: [{
      clientResultId: '70000000-0000-4000-8000-000000000014',
      kind: 'VERIFICATION',
      verificationTargetId: TARGET_1,
      round: 2,
      before: makeBeforePhotos(3, 2, true),
    }],
  }, 'idem-normal-ver-1');
  assert.equal(calls.length, 2);
  assert.equal(calls[1].body.entries[0].round, 2);
  assert.equal(calls[1].body.entries[0].outcome, undefined);
});

test('[MOCK] Fast Track policy evaluation: pothole 4 thresholds, crack 2.99 vs 3.00 exclusive, no 24h cap in R4 (A09, A13, A25, A26, A30)', () => {
  const { api } = loadCrewR4Api(async () => { throw new Error('no network'); });
  const policy = makePolicyV1();

  // Pothole within 4 thresholds + all checks
  const potOk = api.evaluateFastTrackEligibilityR4({
    policy,
    code: 'POTHOLE',
    measurements: {
      lengthMm: 500, widthMm: 300, depthMm: 40,
      checklist: { LOCALIZED: true, BASE_SOUND: true, NO_JOINT_DAMAGE: true, SAFE: true, METHOD_READY: true },
    },
    windowStartBefore: '2026-12-16T00:00:00Z',
    performedAt: '2026-12-15T12:00:00Z',
  });
  assert.equal(potOk.eligible, true);
  assert.equal(potOk.volumeM3, '0.006000000');

  // Crack 2.99 < 3.00 -> eligible
  const crackBelow = api.evaluateFastTrackEligibilityR4({
    policy,
    code: 'LONGITUDINAL_CRACK',
    measurements: {
      lengthM: '2.4',
      maxOpeningMm: '2.99',
      checklist: { SINGLE: true, NO_SPALL: true, NO_STEP: true, STABLE: true, TREATMENT_NEEDED: true, SAFE: true },
    },
    windowStartBefore: '2026-12-16T00:00:00Z',
    performedAt: '2026-12-13T01:00:00Z',
  });
  assert.equal(crackBelow.eligible, true);

  // Crack 3.00 == 3.00 -> NOT eligible (exclusive upper bound)
  const crackEqual = api.evaluateFastTrackEligibilityR4({
    policy,
    code: 'LONGITUDINAL_CRACK',
    measurements: {
      lengthM: '2.4',
      maxOpeningMm: '3.00',
      checklist: { SINGLE: true, NO_SPALL: true, NO_STEP: true, STABLE: true, TREATMENT_NEEDED: true, SAFE: true },
    },
    windowStartBefore: '2026-12-16T00:00:00Z',
    performedAt: '2026-12-13T01:00:00Z',
  });
  assert.equal(crackEqual.eligible, false);

  // Expired window blocks new Fast Track
  const expired = api.evaluateFastTrackEligibilityR4({
    policy,
    code: 'POTHOLE',
    measurements: {
      lengthMm: 300, widthMm: 200, depthMm: 30,
      checklist: { LOCALIZED: true, BASE_SOUND: true, NO_JOINT_DAMAGE: true, SAFE: true, METHOD_READY: true },
    },
    windowStartBefore: '2026-12-16T00:00:00Z',
    performedAt: '2026-12-16T00:00:01Z',
  });
  assert.equal(expired.eligible, false);
  assert.equal(expired.reason, 'fast_track_window_expired');
});

// ---------------------------------------------------------------------------
// 4. M08 Progress, M09 Complete (SURVEY/FIELD), M10 Submit-Normal (requiredResultIds)
// ---------------------------------------------------------------------------

test('[MOCK] M08/M10: reads pendingDefectIds & pendingVerificationTargetIds, submits ONLY requiredResultIds (A06, A15, A18, A19, A20, A28, A29, A31, A32, A34, A35, A37, H-M01, H-M04)', async () => {
  const { api, calls } = loadCrewR4Api(async (config) => {
    if (config.method === 'get' && config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/progress`) {
      return ok(config, {
        taskId: TASK_ID,
        assignmentId: ASSIGN_A,
        round: 2,
        receivedIds: ['r-d1-inherited', 'r-d2-r2', 'r-d3-r2', 'r-d4-ft'],
        pendingDefectIds: [],
        pendingVerificationTargetIds: [],
        reworkDefectIds: [DEFECT_2],
        requiredResultIds: ['r-d2-r2', 'r-d3-r2'],
        submitted: false,
        version: 'AAAAAAAAAAM=',
        nextRound: null,
        nextEndsAt: null,
        routeReleased: false,
        roundDueAt: '2026-12-18T00:00:00Z',
        batches: [],
        history: [],
        timing: null,
      }, 200, '"AAAAAAAAAAM="');
    }
    if (config.method === 'post' && config.url === `/projects/${PROJECT_ID}/crew-tasks/${TASK_ID}/submit-normal`) {
      return ok(config, {
        taskId: TASK_ID, state: 'SUBMITTED', normalReviewReady: true,
        version: 'AAAAAAAAAAQ=', routeReleased: false,
        timing: { dueAt: '2026-12-18T00:00:00Z', finishedAt: '2026-12-17T08:00:00Z', receivedAt: '2026-12-17T08:01:00Z', workLate: false, syncLate: false, lateReason: null },
      }, 200, '"AAAAAAAAAAQ="');
    }
    throw new Error(`Unexpected ${config.method} ${config.url}`);
  });

  const progress = await api.getCrewTaskProgressR4(PROJECT_ID, TASK_ID, { assignmentId: ASSIGN_A, round: 2 });
  assert.deepEqual(Array.from(api.extractRequiredNormalResultIds(progress.data)), ['r-d2-r2', 'r-d3-r2']);

  // Attempting to include inherited D1 or extra FT D4 MUST be rejected before POST
  await assert.rejects(
    () => api.submitNormalCrewTaskR4(
      PROJECT_ID,
      TASK_ID,
      { assignmentId: ASSIGN_A, round: 2, resultIds: ['r-d1-inherited', 'r-d2-r2', 'r-d3-r2'], lateReason: null, finishedAt: '2026-12-17T08:00:00Z' },
      progress.etag,
      'idem-m10-bad',
      progress.data,
    ),
    /normal_required_results_mismatch/,
  );

  // Attempting when pendingVerificationTargetIds is non-empty MUST be rejected
  await assert.rejects(
    () => api.submitNormalCrewTaskR4(
      PROJECT_ID,
      TASK_ID,
      { assignmentId: ASSIGN_A, round: 2, resultIds: ['r-d2-r2', 'r-d3-r2'], lateReason: null, finishedAt: '2026-12-17T08:00:00Z' },
      progress.etag,
      'idem-m10-pending',
      { ...progress.data, pendingVerificationTargetIds: [TARGET_1] },
    ),
    /package_incomplete/,
  );

  // Submitting exact requiredResultIds succeeds, routeReleased stays false until Supervisor W31
  const submitted = await api.submitNormalCrewTaskR4(
    PROJECT_ID,
    TASK_ID,
    { assignmentId: ASSIGN_A, round: 2, resultIds: ['r-d2-r2', 'r-d3-r2'], lateReason: null, finishedAt: '2026-12-17T08:00:00Z' },
    progress.etag,
    'idem-m10-ok',
    progress.data,
  );
  assert.equal(submitted.data.normalReviewReady, true);
  assert.equal(submitted.data.routeReleased, false);
  assert.deepEqual(calls[1].body.resultIds, ['r-d2-r2', 'r-d3-r2']);
});

test('[MOCK] M09 SURVEY zero-findings sends [] + zeroFindings=true, and M31 capture-admissions + mixed batch retry (A07, A10, A24, A27, A38, A39, A48)', async () => {
  const { api, calls } = loadCrewR4Api(async (config) => {
    if (config.url.endsWith('/complete')) {
      return ok(config, {
        taskId: TASK_ID, state: 'COMPLETED', version: 'AAAAAAAAAAI=', routeReleased: true,
        timing: { dueAt: '2026-12-16T00:00:00Z', finishedAt: '2026-12-13T02:00:00Z', receivedAt: '2026-12-13T02:05:00Z', workLate: false, syncLate: false, lateReason: null },
      }, 200, '"AAAAAAAAAAI="');
    }
    if (config.url.endsWith('/capture-admissions')) {
      return ok(config, {
        admissionId: '70000000-0000-4000-8000-000000000069',
        captureOriginId: '70000000-0000-4000-8000-000000000070',
        uploadTargetId: TASK_ID,
      }, 201);
    }
    throw new Error(`Unexpected ${config.url}`);
  });

  const done = await api.completeCrewTaskR4(
    PROJECT_ID,
    TASK_ID,
    { assignmentId: ASSIGN_A, resultIds: [], zeroFindings: true, lateReason: null, finishedAt: '2026-12-13T02:00:00Z' },
    '"AAAAAAAAAAE="',
    'idem-m09-empty',
  );
  assert.equal(done.data.state, 'COMPLETED');
  assert.deepEqual(calls[0].body.resultIds, []);
  assert.equal(calls[0].body.zeroFindings, true);

  const adm = await api.createCrewCaptureAdmissionR4(PROJECT_ID, TASK_ID, {
    assignmentId: ASSIGN_A, deviceId: DEVICE_ID, snapshotId: SNAPSHOT_1, revisionId: REV_V1, timeAnchorId: ANCHOR_1,
    originId: '70000000-0000-4000-8000-000000000077', captureOriginId: '70000000-0000-4000-8000-000000000070',
    clientResultId: '70000000-0000-4000-8000-000000000114', purpose: 'BEFORE',
    capturedAt: '2026-12-13T01:00:00Z', checksumSha256: 'a'.repeat(64),
  }, 'idem-m31-1');
  assert.equal(adm.data.uploadTargetId, TASK_ID);

  // Mixed batch retry splits RETRY entries into new batchId while preserving clientResultId
  const retryBatch = api.buildRetryBatchFromReceipts(
    {
      assignmentId: ASSIGN_A, deviceId: DEVICE_ID, snapshotId: SNAPSHOT_1, revisionId: REV_V1, timeAnchorId: ANCHOR_1,
      batchId: BATCH_1,
      entries: [
        { clientResultId: 'cr-1', kind: 'OBSERVATION' },
        { clientResultId: 'cr-2', kind: 'OBSERVATION' },
      ],
    },
    [
      { clientResultId: 'cr-1', resultId: 'srv-1', defectId: DEFECT_1, status: 'ACCEPTED', code: null, localDefectId: null, timing: null },
      { clientResultId: 'cr-2', resultId: null, defectId: null, status: 'RETRY', code: 'file_not_ready', localDefectId: 'loc-2', timing: null },
    ],
    'batch-retry-2',
  );
  assert.equal(retryBatch.batchId, 'batch-retry-2');
  assert.equal(retryBatch.entries.length, 1);
  assert.equal(retryBatch.entries[0].clientResultId, 'cr-2');

  // NORMAL GPS distance classification (60m / 120m)
  assert.equal(api.classifyNormalPhotoDistance(59.9), 'OK');
  assert.equal(api.classifyNormalPhotoDistance(60), 'OK');
  assert.equal(api.classifyNormalPhotoDistance(85), 'WARNING');
  assert.equal(api.classifyNormalPhotoDistance(120), 'WARNING');
  assert.equal(api.classifyNormalPhotoDistance(120.1), 'BLOCKED_OUTSIDE');
});

// ---------------------------------------------------------------------------
// 5. P0-03: Fast Track Time-Boundary, Signed Photo Timestamps & Fail-Closed Suite
//    Matches BE CrewResultRules.cs:118 & CrewSync.cs:179-180:
//    effectiveAt <= performedAt < startBefore && (validUntil == null || performedAt < validUntil)
// ---------------------------------------------------------------------------

test('[MOCK][P0-03] Fast Track enforces exact time boundaries (effectiveAt-1ms, ==effectiveAt, startBefore-1ms, ==startBefore, >startBefore, ==validUntil, null validUntil)', () => {
  const { api } = loadCrewR4Api(async () => { throw new Error('no network'); });
  const basePolicy = makePolicyV1(); // effectiveAt: '2026-12-12T23:45:00Z', validUntil: null
  const pothole300 = {
    lengthMm: 300,
    widthMm: 200,
    depthMm: 30,
    // Even if a caller passes a bogus manual volumeM3, BigInt calculation MUST override it -> "0.001800000"
    volumeM3: '0.000000001',
    checklist: { LOCALIZED: true, BASE_SOUND: true, NO_JOINT_DAMAGE: true, SAFE: true, METHOD_READY: true },
  };
  const windowStartBefore = '2026-12-16T00:00:00.000Z';

  // 1. effectiveAt - 1ms -> BLOCKED (fail closed)
  const beforeEff = api.evaluateFastTrackEligibilityR4({
    policy: basePolicy,
    code: 'POTHOLE',
    measurements: pothole300,
    windowStartBefore,
    performedAt: '2026-12-12T23:44:59.999Z',
  });
  assert.equal(beforeEff.eligible, false);
  assert.equal(beforeEff.reason, 'policy_not_yet_effective');

  // 2. performedAt == effectiveAt -> ELIGIBLE, and 300x200x30 -> "0.001800000"
  const atEff = api.evaluateFastTrackEligibilityR4({
    policy: basePolicy,
    code: 'POTHOLE',
    measurements: pothole300,
    windowStartBefore,
    performedAt: '2026-12-12T23:45:00.000Z',
  });
  assert.equal(atEff.eligible, true);
  assert.equal(atEff.volumeM3, '0.001800000');

  // 3. startBefore - 1ms -> ELIGIBLE
  const beforeStart = api.evaluateFastTrackEligibilityR4({
    policy: basePolicy,
    code: 'POTHOLE',
    measurements: pothole300,
    windowStartBefore,
    performedAt: '2026-12-15T23:59:59.999Z',
  });
  assert.equal(beforeStart.eligible, true);
  assert.equal(beforeStart.volumeM3, '0.001800000');

  // 4. performedAt == startBefore -> BLOCKED (strictly < startBefore)
  const atStart = api.evaluateFastTrackEligibilityR4({
    policy: basePolicy,
    code: 'POTHOLE',
    measurements: pothole300,
    windowStartBefore,
    performedAt: '2026-12-16T00:00:00.000Z',
  });
  assert.equal(atStart.eligible, false);
  assert.equal(atStart.reason, 'fast_track_window_expired');

  // 5. performedAt > startBefore -> BLOCKED
  const afterStart = api.evaluateFastTrackEligibilityR4({
    policy: basePolicy,
    code: 'POTHOLE',
    measurements: pothole300,
    windowStartBefore,
    performedAt: '2026-12-16T00:00:00.001Z',
  });
  assert.equal(afterStart.eligible, false);
  assert.equal(afterStart.reason, 'fast_track_window_expired');

  // 6. policy.validUntil set: performedAt == validUntil -> BLOCKED (strictly < validUntil)
  const expiringPolicy = { ...basePolicy, validUntil: '2026-12-15T12:00:00.000Z' };
  const atValidUntil = api.evaluateFastTrackEligibilityR4({
    policy: expiringPolicy,
    code: 'POTHOLE',
    measurements: pothole300,
    windowStartBefore,
    performedAt: '2026-12-15T12:00:00.000Z',
  });
  assert.equal(atValidUntil.eligible, false);
  assert.equal(atValidUntil.reason, 'policy_expired');

  // 7. policy.validUntil - 1ms -> ELIGIBLE
  const beforeValidUntil = api.evaluateFastTrackEligibilityR4({
    policy: expiringPolicy,
    code: 'POTHOLE',
    measurements: pothole300,
    windowStartBefore,
    performedAt: '2026-12-15T11:59:59.999Z',
  });
  assert.equal(beforeValidUntil.eligible, true);

  // 8. policy.validUntil === null -> ELIGIBLE (optional expiry)
  const nullValidUntil = api.evaluateFastTrackEligibilityR4({
    policy: { ...basePolicy, validUntil: null },
    code: 'POTHOLE',
    measurements: pothole300,
    windowStartBefore,
    performedAt: '2026-12-15T12:00:00.000Z',
  });
  assert.equal(nullValidUntil.eligible, true);
});

test('[MOCK][P0-03] Fast Track fails closed on missing/malformed timestamps, revision mismatch, warranty expiry, out-of-order signed photos, and allows late sync', () => {
  const { api } = loadCrewR4Api(async () => { throw new Error('no network'); });
  const policy = makePolicyV1();
  const validMeasurements = {
    lengthMm: 300,
    widthMm: 200,
    depthMm: 30,
    checklist: { LOCALIZED: true, BASE_SOUND: true, NO_JOINT_DAMAGE: true, SAFE: true, METHOD_READY: true },
  };
  const windowStartBefore = '2026-12-16T00:00:00.000Z';

  // Missing performedAt -> fail closed
  const missingPerformed = api.evaluateFastTrackEligibilityR4({
    policy,
    code: 'POTHOLE',
    measurements: validMeasurements,
    windowStartBefore,
    performedAt: null,
  });
  assert.equal(missingPerformed.eligible, false);
  assert.equal(missingPerformed.reason, 'performed_at_invalid');

  // Malformed performedAt -> fail closed
  const badPerformed = api.evaluateFastTrackEligibilityR4({
    policy,
    code: 'POTHOLE',
    measurements: validMeasurements,
    windowStartBefore,
    performedAt: 'not-a-timestamp',
  });
  assert.equal(badPerformed.eligible, false);
  assert.equal(badPerformed.reason, 'performed_at_invalid');

  // Missing windowStartBefore -> fail closed
  const missingWindow = api.evaluateFastTrackEligibilityR4({
    policy,
    code: 'POTHOLE',
    measurements: validMeasurements,
    windowStartBefore: null,
    performedAt: '2026-12-14T10:00:00.000Z',
  });
  assert.equal(missingWindow.eligible, false);
  assert.equal(missingWindow.reason, 'fast_track_window_invalid');

  // Malformed windowStartBefore -> fail closed
  const badWindow = api.evaluateFastTrackEligibilityR4({
    policy,
    code: 'POTHOLE',
    measurements: validMeasurements,
    windowStartBefore: 'bad-date',
    performedAt: '2026-12-14T10:00:00.000Z',
  });
  assert.equal(badWindow.eligible, false);
  assert.equal(badWindow.reason, 'fast_track_window_invalid');

  // Missing/malformed policy.effectiveAt -> fail closed
  const badEffective = api.evaluateFastTrackEligibilityR4({
    policy: { ...policy, effectiveAt: '' },
    code: 'POTHOLE',
    measurements: validMeasurements,
    windowStartBefore,
    performedAt: '2026-12-14T10:00:00.000Z',
  });
  assert.equal(badEffective.eligible, false);
  assert.equal(badEffective.reason, 'policy_effective_at_invalid');

  // Malformed policy.validUntil -> fail closed
  const badValidUntil = api.evaluateFastTrackEligibilityR4({
    policy: { ...policy, validUntil: 'invalid-iso' },
    code: 'POTHOLE',
    measurements: validMeasurements,
    windowStartBefore,
    performedAt: '2026-12-14T10:00:00.000Z',
  });
  assert.equal(badValidUntil.eligible, false);
  assert.equal(badValidUntil.reason, 'policy_valid_until_invalid');

  // Revision mismatch -> fail closed
  const revMismatch = api.evaluateFastTrackEligibilityR4({
    policy,
    expectedRevisionId: '70000000-0000-4000-8000-000000000099',
    code: 'POTHOLE',
    measurements: validMeasurements,
    windowStartBefore,
    performedAt: '2026-12-14T10:00:00.000Z',
  });
  assert.equal(revMismatch.eligible, false);
  assert.equal(revMismatch.reason, 'policy_mismatch');

  // Warranty expired -> fail closed
  const warrantyExpired = api.evaluateFastTrackEligibilityR4({
    policy,
    code: 'POTHOLE',
    measurements: validMeasurements,
    windowStartBefore,
    warrantyEndsAt: '2026-12-14T10:00:00.000Z',
    performedAt: '2026-12-14T10:00:00.000Z',
  });
  assert.equal(warrantyExpired.eligible, false);
  assert.equal(warrantyExpired.reason, 'warranty_expired');

  // Out-of-order signed BEFORE photos -> performedAt = max(capturedAt), NOT last element or upload time
  const outOfOrderBefore = [
    { ...makeBeforePhotos(1, 1, true)[0], capture: { latitude: 10.77, longitude: 106.7, accuracyMeters: 6, capturedAt: '2026-12-15T23:59:59.999Z' } },
    { ...makeBeforePhotos(1, 2, true)[0], capture: { latitude: 10.77, longitude: 106.7, accuracyMeters: 7, capturedAt: '2026-12-15T10:00:00.000Z' } },
    { ...makeBeforePhotos(1, 3, true)[0], capture: { latitude: 10.77, longitude: 106.7, accuracyMeters: 5, capturedAt: '2026-12-15T12:00:00.000Z' } },
  ];
  assert.equal(api.computeSignedMaxCapturedAt(outOfOrderBefore), '2026-12-15T23:59:59.999Z');

  // Late sync: work performed inside window (max capturedAt = startBefore - 1ms), synced days later -> STILL eligible
  const lateSyncAllowed = api.evaluateFastTrackEligibilityR4({
    policy,
    code: 'POTHOLE',
    measurements: validMeasurements,
    windowStartBefore,
    beforePhotos: outOfOrderBefore,
    // Even if syncedAt is way past startBefore, signed performedAt is authoritative
  });
  assert.equal(lateSyncAllowed.eligible, true);
  assert.equal(lateSyncAllowed.performedAt, '2026-12-15T23:59:59.999Z');
  assert.equal(lateSyncAllowed.volumeM3, '0.001800000');

  // Out-of-order signed BEFORE photos where one photo exceeds startBefore -> BLOCKED
  const outOfOrderExpired = [
    outOfOrderBefore[1],
    { ...makeBeforePhotos(1, 4, true)[0], capture: { latitude: 10.77, longitude: 106.7, accuracyMeters: 6, capturedAt: '2026-12-16T00:00:00.000Z' } },
    outOfOrderBefore[2],
  ];
  const lateBeforeBlocked = api.evaluateFastTrackEligibilityR4({
    policy,
    code: 'POTHOLE',
    measurements: validMeasurements,
    windowStartBefore,
    beforePhotos: outOfOrderExpired,
  });
  assert.equal(lateBeforeBlocked.eligible, false);
  assert.equal(lateBeforeBlocked.reason, 'fast_track_window_expired');

  // Preview mode vs start authorization: preview does NOT grant start permission without valid BEFORE photos
  const preview = api.previewFastTrackEligibilityR4({
    policy,
    code: 'LONGITUDINAL_CRACK',
    measurements: {
      lengthM: '2.4',
      maxOpeningMm: '2.50',
      checklist: { SINGLE: true, NO_SPALL: true, NO_STEP: true, STABLE: true, TREATMENT_NEEDED: true, SAFE: true },
    },
    windowStartBefore,
    previewAt: '2026-12-14T08:00:00.000Z',
  });
  assert.equal(preview.eligible, true);
  assert.equal(preview.canStart, false);
  assert.equal(preview.volumeM3, undefined); // crack does not require m3
  assert.equal(api.previewFastTrackEligibilityR4({
    policy,
    code: 'LONGITUDINAL_CRACK',
    measurements: {
      maxOpeningMm: '2.50',
      checklist: { SINGLE: true, NO_SPALL: true, NO_STEP: true, STABLE: true, TREATMENT_NEEDED: true, SAFE: true },
    },
    windowStartBefore,
    previewAt: '2026-12-14T08:00:00.000Z',
  }).reason, 'crack_length_required');
});

// ---------------------------------------------------------------------------
// 7. CP02 — Crew M03 Error Localization, X-Correlation-ID Fallback & Issues
// ---------------------------------------------------------------------------

test('[MOCK][CP02] M03 classifyCrewR4Error never leaks raw English BE title/detail and preserves status, code, issues, correlationId', () => {
  const { api } = loadCrewR4Api(async () => {
    throw new Error('unused');
  });

  const makeAxiosProblem = (status, data, headers = {}) => {
    const err = new axios.AxiosError('Request failed with status code ' + status, undefined, { headers: {} }, undefined, {
      status,
      statusText: 'Error',
      headers,
      config: { headers: {} },
      data,
    });
    return err;
  };

  // 1) 422 validation_error from CrewTasksController.Error (Title="Crew task request failed", no detail, no issues)
  const err422 = api.classifyCrewR4Error(
    makeAxiosProblem(
      422,
      {
        status: 422,
        title: 'Crew task request failed',
        code: 'validation_error',
        correlationId: '11111111-2222-4333-8444-555555555555',
      },
      { 'x-correlation-id': 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' },
    ),
  );
  assert.equal(err422.status, 422);
  assert.equal(err422.code, 'validation_error');
  assert.equal(err422.correlationId, '11111111-2222-4333-8444-555555555555');
  assert.equal(err422.retryable, false);
  assert.doesNotMatch(err422.message, /Crew task request failed/i);
  assert.doesNotMatch(err422.message, /\(422\)/);
  // Must NOT fabricate/guess a single cause (e.g. claiming only device registration or only deadline)
  assert.doesNotMatch(err422.message, /đăng ký thiết bị|hết hạn bảo hành|quá thời hạn/i);
  assert.match(err422.message, /không hợp lệ|chưa hợp lệ/i);

  // 2) 422 validation_error with exact BE CrewTaskIssue DTO shape ({ section, field, reason, defectId })
  //    & correlationId fallback from X-Correlation-ID header
  const err422Issues = api.classifyCrewR4Error(
    makeAxiosProblem(
      422,
      {
        status: 422,
        title: 'Crew task request failed',
        code: 'validation_error',
        issues: [{ section: 'schedule', field: 'endsAt', reason: 'deadline_elapsed', defectId: null }],
      },
      { 'X-Correlation-ID': 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' },
    ),
  );
  assert.equal(err422Issues.status, 422);
  assert.equal(err422Issues.code, 'validation_error');
  assert.equal(err422Issues.correlationId, 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee');
  assert.equal(err422Issues.issues?.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(err422Issues.issues?.[0])), {
    section: 'schedule',
    field: 'endsAt',
    reason: 'deadline_elapsed',
    defectId: null,
  });
  assert.doesNotMatch(err422Issues.message, /Crew task request failed|\(422\)/i);
  assert.match(err422Issues.message, /quá thời hạn/i);

  // 3) 409 already_accepted
  const errAlready = api.classifyCrewR4Error(
    makeAxiosProblem(
      409,
      { status: 409, title: 'Crew task request failed', code: 'already_accepted' },
      { 'x-correlation-id': 'corr-header-already' },
    ),
  );
  assert.equal(errAlready.status, 409);
  assert.equal(errAlready.code, 'already_accepted');
  assert.equal(errAlready.correlationId, 'corr-header-already');
  assert.equal(errAlready.retryable, false);
  assert.doesNotMatch(errAlready.message, /Crew task request failed/i);

  // 4) 409 idempotency_conflict & generic 409
  const errIdem = api.classifyCrewR4Error(
    makeAxiosProblem(409, { status: 409, title: 'Crew task request failed', code: 'idempotency_conflict' }),
  );
  assert.equal(errIdem.status, 409);
  assert.equal(errIdem.code, 'idempotency_conflict');
  assert.equal(errIdem.retryable, false);
  assert.doesNotMatch(errIdem.message, /Crew task request failed/i);

  const err409Other = api.classifyCrewR4Error(
    makeAxiosProblem(409, { status: 409, title: 'Crew task request failed', code: 'unknown_conflict_code' }),
  );
  assert.equal(err409Other.status, 409);
  assert.equal(err409Other.code, 'unknown_conflict_code');
  assert.doesNotMatch(err409Other.message, /Crew task request failed/i);

  // 5) 412, 428, 503
  const err412 = api.classifyCrewR4Error(
    makeAxiosProblem(412, { status: 412, title: 'Crew task request failed', code: 'concurrency_conflict' }),
  );
  assert.equal(err412.status, 412);
  assert.equal(err412.code, 'concurrency_conflict');
  assert.equal(err412.retryable, true);

  const err428 = api.classifyCrewR4Error(
    makeAxiosProblem(428, { status: 428, title: 'Crew task request failed', code: 'precondition_required' }),
  );
  assert.equal(err428.status, 428);
  assert.equal(err428.code, 'precondition_required');
  assert.equal(err428.retryable, false);

  const err503 = api.classifyCrewR4Error(
    makeAxiosProblem(
      503,
      { status: 503, title: 'Crew task request failed', code: 'service_unavailable' },
      { 'X-Correlation-ID': 'corr-503-hdr' },
    ),
  );
  assert.equal(err503.status, 503);
  assert.equal(err503.code, 'service_unavailable');
  assert.equal(err503.correlationId, 'corr-503-hdr');
  assert.equal(err503.retryable, true);

  // 6) Timeout (Axios ECONNABORTED & HTTP 408)
  const timeoutErr = new axios.AxiosError('timeout of 15000ms exceeded', 'ECONNABORTED', { headers: {} });
  const classifiedTimeout = api.classifyCrewR4Error(timeoutErr);
  assert.equal(classifiedTimeout.status, undefined);
  assert.equal(classifiedTimeout.code, 'request_timeout');
  assert.equal(classifiedTimeout.retryable, true);
  assert.doesNotMatch(classifiedTimeout.message, /timeout of 15000ms exceeded/i);

  const http408 = api.classifyCrewR4Error(
    makeAxiosProblem(408, { status: 408, title: 'Request Timeout' }, { 'x-correlation-id': 'corr-408' }),
  );
  assert.equal(http408.status, 408);
  assert.equal(http408.correlationId, 'corr-408');
  assert.equal(http408.retryable, true);
  assert.doesNotMatch(http408.message, /Request Timeout/i);

  // 7) Network error (no response)
  const netErr = new axios.AxiosError('Network Error', 'ERR_NETWORK', { headers: {} });
  const classifiedNet = api.classifyCrewR4Error(netErr);
  assert.equal(classifiedNet.status, undefined);
  assert.equal(classifiedNet.code, 'network_error');
  assert.equal(classifiedNet.retryable, true);
  assert.doesNotMatch(classifiedNet.message, /Network Error/i);

  // 8) Invalid response & unknown English detail fallback
  const invalidResp = api.classifyCrewR4Error(new Error('crew_r4_response_invalid'));
  assert.equal(invalidResp.code, 'crew_r4_response_invalid');
  assert.equal(invalidResp.retryable, true);
  assert.doesNotMatch(invalidResp.message, /crew_r4_response_invalid/i);

  const rawEnglishDetail = api.classifyCrewR4Error(
    makeAxiosProblem(400, {
      status: 400,
      title: 'One or more validation errors occurred.',
      detail: 'Raw internal English exception detail',
      code: 'unmapped_be_code',
    }),
  );
  assert.equal(rawEnglishDetail.status, 400);
  assert.equal(rawEnglishDetail.code, 'unmapped_be_code');
  assert.doesNotMatch(rawEnglishDetail.message, /Raw internal English|One or more validation/i);
});

test('[MOCK][CP02] CrewTaskIssue ({ section, field, reason, defectId }) maps every known reason to specific Vietnamese and preserves metadata', () => {
  const { api } = loadCrewR4Api(async () => {
    throw new Error('unused');
  });

  const makeProblem = (status, data, headers = {}) =>
    new axios.AxiosError(`HTTP ${status}`, undefined, { headers: {} }, undefined, {
      status,
      statusText: 'Error',
      headers,
      config: { headers: {} },
      data,
    });

  const reasonCases = [
    {
      status: 422,
      code: 'validation_error',
      issue: { section: 'schedule', field: 'endsAt', reason: 'deadline_elapsed', defectId: null },
      pattern: /quá thời hạn/i,
    },
    {
      status: 422,
      code: 'validation_error',
      issue: { section: 'crew', field: 'crewId', reason: 'crew_ineligible', defectId: null },
      pattern: /không đủ điều kiện/i,
    },
    {
      status: 422,
      code: 'validation_error',
      issue: { section: 'route', field: 'routeId', reason: 'warranty_expired', defectId: null },
      pattern: /hết thời hạn bảo hành/i,
    },
    {
      status: 409,
      code: 'geometry_version_mismatch',
      issue: { section: 'route', field: 'geometryVersion', reason: 'geometry_changed', defectId: null },
      pattern: /tuyến đường đã thay đổi/i,
    },
    {
      status: 422,
      code: 'invalid_scope',
      issue: { section: 'route', field: 'routeId', reason: 'route_unavailable', defectId: null },
      pattern: /tuyến đường.*không khả dụng/i,
    },
    {
      status: 409,
      code: 'route_busy',
      issue: { section: 'route', field: 'routeId', reason: 'route_busy', defectId: null },
      pattern: /đang được giữ bởi/i,
    },
    {
      status: 409,
      code: 'policy_incomplete',
      issue: { section: 'policy', field: 'expectedRevisionId', reason: 'policy_incomplete', defectId: null },
      pattern: /chính sách.*chưa đầy đủ/i,
    },
    {
      status: 409,
      code: 'stale_policy',
      issue: { section: 'policy', field: 'expectedRevisionId', reason: 'stale_policy', defectId: null },
      pattern: /chính sách.*đã cũ/i,
    },
    {
      status: 409,
      code: 'task_scope_changed',
      issue: { section: 'task', field: 'taskId', reason: 'snapshot_outdated', defectId: null },
      pattern: /phạm vi nhiệm vụ đã cũ/i,
    },
    {
      status: 422,
      code: 'validation_error',
      issue: { section: 'defects', field: 'defectIds', reason: 'out_of_scope', defectId: DEFECT_1 },
      pattern: /không thuộc tuyến đường/i,
    },
    {
      status: 422,
      code: 'validation_error',
      issue: { section: 'task', field: 'taskId', reason: 'not_draft', defectId: null },
      pattern: /trạng thái nhiệm vụ không còn phù hợp/i,
    },
  ];

  for (const tc of reasonCases) {
    const info = api.classifyCrewR4Error(
      makeProblem(
        tc.status,
        {
          status: tc.status,
          title: 'Crew task request failed',
          code: tc.code,
          issues: [tc.issue],
        },
        { 'X-Correlation-ID': `corr-${tc.issue.reason}` },
      ),
    );
    assert.equal(info.status, tc.status, `status mismatch for ${tc.issue.reason}`);
    assert.equal(info.code, tc.code, `code mismatch for ${tc.issue.reason}`);
    assert.equal(info.correlationId, `corr-${tc.issue.reason}`);
    assert.deepEqual(JSON.parse(JSON.stringify(info.issues)), [tc.issue], `issue DTO not preserved for ${tc.issue.reason}`);
    assert.match(info.message, tc.pattern, `expected specific Vietnamese message for ${tc.issue.reason}, got: ${info.message}`);
    assert.doesNotMatch(info.message, /\(\d{3}\)|Idempotency-Key|If-Match/i);
  }

  // Preserves heldByTaskId, heldByTaskCode, fieldErrors, and defectId on metadata
  const richMeta = api.classifyCrewR4Error(
    makeProblem(
      409,
      {
        status: 409,
        title: 'Crew task request failed',
        code: 'route_busy',
        heldByTaskId: TASK_ID,
        heldByTaskCode: 'TASK-0001',
        errors: { routeId: ['Route is held'] },
        issues: [{ section: 'defects', field: 'defectIds', reason: 'duplicate', defectId: DEFECT_2 }],
      },
      { 'x-correlation-id': 'corr-rich-meta' },
    ),
  );
  assert.equal(richMeta.status, 409);
  assert.equal(richMeta.code, 'route_busy');
  assert.equal(richMeta.correlationId, 'corr-rich-meta');
  assert.equal(richMeta.heldByTaskId, TASK_ID);
  assert.equal(richMeta.heldByTaskCode, 'TASK-0001');
  assert.deepEqual(JSON.parse(JSON.stringify(richMeta.fieldErrors)), { routeId: ['Route is held'] });
  assert.deepEqual(JSON.parse(JSON.stringify(richMeta.issues)), [
    { section: 'defects', field: 'defectIds', reason: 'duplicate', defectId: DEFECT_2 },
  ]);
  assert.match(richMeta.message, /đang được giữ bởi/i);
});

test('[MOCK][CP02] Local validation_error:* never hardcodes 422 or M03 copy, and no user-facing message leaks raw technical strings', () => {
  const { api } = loadCrewR4Api(async () => {
    throw new Error('unused');
  });

  const makeProblem = (status, code, extra = {}) =>
    new axios.AxiosError(`HTTP ${status}`, undefined, { headers: {} }, undefined, {
      status,
      statusText: 'Error',
      headers: {},
      config: { headers: {} },
      data: { status, title: 'Crew task request failed', code, ...extra },
    });

  // Local client validation errors must keep status undefined and avoid "(422)" or M03-specific device/deadline copy
  for (const localCode of [
    'validation_error:assignmentId_and_reason_required',
    'validation_error:entries_required',
    'validation_error:volumeM3_mismatch',
    'validation_error:zero_findings_must_have_empty_resultIds',
  ]) {
    const localErr = api.classifyCrewR4Error(new Error(localCode));
    assert.equal(localErr.status, undefined);
    assert.equal(localErr.code, localCode);
    assert.equal(localErr.retryable, false);
    assert.doesNotMatch(localErr.message, /\(422\)|422|đăng ký thiết bị|If-Match|Idempotency-Key/i);
  }

  // No raw technical strings across HTTP 400/409/422/428/429/503 error messages
  const technicalChecks = [
    api.classifyCrewR4Error(makeProblem(400, 'validation_error')),
    api.classifyCrewR4Error(makeProblem(409, 'idempotency_conflict')),
    api.classifyCrewR4Error(makeProblem(409, 'unknown_conflict')),
    api.classifyCrewR4Error(makeProblem(422, 'validation_error')),
    api.classifyCrewR4Error(makeProblem(422, 'invalid_scope')),
    api.classifyCrewR4Error(makeProblem(428, 'precondition_required')),
    api.classifyCrewR4Error(makeProblem(429, 'rate_limited')),
    api.classifyCrewR4Error(makeProblem(503, 'service_unavailable')),
  ];

  for (const item of technicalChecks) {
    assert.doesNotMatch(
      item.message,
      /Idempotency-Key|If-Match|\(400\)|\(409\)|\(422\)|\(428\)|\(429\)|\(503\)/i,
      `leaked technical string in ${item.code} (${item.status}): ${item.message}`,
    );
  }
});

test('[MOCK][CP02B] classifyCrewR4Error preserves custom BE code on 503/412/428, falls back when absent, and preserves unknown code + correlationId', () => {
  const { api } = loadCrewR4Api(async () => {
    throw new Error('unused');
  });

  const makeProblem = (status, data, headers = {}) =>
    new axios.AxiosError(`HTTP ${status}`, undefined, { headers: {} }, undefined, {
      status,
      statusText: 'Error',
      headers,
      config: { headers: {} },
      data,
    });

  // 1) 503 / 412 / 428 with custom BE `code` MUST preserve original BE `code` verbatim
  const err503Custom = api.classifyCrewR4Error(
    makeProblem(
      503,
      { status: 503, title: 'Service Unavailable', code: 'database_maintenance', correlationId: 'corr-503-body' },
      { 'X-Correlation-ID': 'corr-503-hdr' },
    ),
  );
  assert.equal(err503Custom.status, 503);
  assert.equal(err503Custom.code, 'database_maintenance');
  assert.equal(err503Custom.retryable, true);
  assert.equal(err503Custom.correlationId, 'corr-503-body');
  assert.doesNotMatch(err503Custom.message, /Service Unavailable|database_maintenance/i);

  const err412Custom = api.classifyCrewR4Error(
    makeProblem(
      412,
      { status: 412, title: 'Precondition Failed', code: 'etag_mismatch' },
      { 'X-Correlation-ID': 'corr-412-hdr' },
    ),
  );
  assert.equal(err412Custom.status, 412);
  assert.equal(err412Custom.code, 'etag_mismatch');
  assert.equal(err412Custom.retryable, true);
  assert.equal(err412Custom.correlationId, 'corr-412-hdr');

  const err428Custom = api.classifyCrewR4Error(
    makeProblem(
      428,
      { status: 428, title: 'Precondition Required', code: 'if_match_missing', correlationId: 'corr-428-body' },
    ),
  );
  assert.equal(err428Custom.status, 428);
  assert.equal(err428Custom.code, 'if_match_missing');
  assert.equal(err428Custom.retryable, false);
  assert.equal(err428Custom.correlationId, 'corr-428-body');

  // 2) 503 / 412 / 428 without BE `code` fall back to default codes
  const err503Fallback = api.classifyCrewR4Error(makeProblem(503, { status: 503, title: 'Service Unavailable' }));
  assert.equal(err503Fallback.status, 503);
  assert.equal(err503Fallback.code, 'service_unavailable');
  assert.equal(err503Fallback.retryable, true);

  const err412Fallback = api.classifyCrewR4Error(makeProblem(412, { status: 412, title: 'Precondition Failed' }));
  assert.equal(err412Fallback.status, 412);
  assert.equal(err412Fallback.code, 'concurrency_conflict');
  assert.equal(err412Fallback.retryable, true);

  const err428Fallback = api.classifyCrewR4Error(makeProblem(428, { status: 428, title: 'Precondition Required' }));
  assert.equal(err428Fallback.status, 428);
  assert.equal(err428Fallback.code, 'precondition_required');
  assert.equal(err428Fallback.retryable, false);

  // 3) Unknown BE `code` + `correlationId` (body precedence & X-Correlation-ID header fallback)
  const errUnknownBody = api.classifyCrewR4Error(
    makeProblem(
      400,
      { status: 400, title: 'Bad Request', code: 'custom_domain_violation', correlationId: 'corr-unknown-body' },
      { 'X-Correlation-ID': 'corr-unknown-hdr' },
    ),
  );
  assert.equal(errUnknownBody.status, 400);
  assert.equal(errUnknownBody.code, 'custom_domain_violation');
  assert.equal(errUnknownBody.correlationId, 'corr-unknown-body');
  assert.doesNotMatch(errUnknownBody.message, /Bad Request|custom_domain_violation/i);

  const errUnknownHeader = api.classifyCrewR4Error(
    makeProblem(
      502,
      { status: 502, title: 'Bad Gateway', code: 'upstream_gateway_error' },
      { 'X-Correlation-ID': 'corr-502-hdr' },
    ),
  );
  assert.equal(errUnknownHeader.status, 502);
  assert.equal(errUnknownHeader.code, 'upstream_gateway_error');
  assert.equal(errUnknownHeader.correlationId, 'corr-502-hdr');
  assert.equal(errUnknownHeader.retryable, true);
  assert.doesNotMatch(errUnknownHeader.message, /Bad Gateway|upstream_gateway_error/i);
});
