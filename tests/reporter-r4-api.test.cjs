const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function loadTsModule(rel, deps = {}) {
  const fullPath = path.join(__dirname, '..', rel);
  const source = fs.readFileSync(fullPath, 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(
    js,
    {
      module: mod,
      exports: mod.exports,
      require: (name) => {
        if (Object.prototype.hasOwnProperty.call(deps, name)) return deps[name];
        throw new Error(`Unexpected require('${name}') in ${rel}`);
      },
      Date,
      URL,
      Math,
      Number,
      JSON,
      encodeURIComponent,
      setTimeout,
      clearTimeout,
    },
    { filename: rel },
  );
  return mod.exports;
}

function makeMockApiClient(handlers = {}) {
  const calls = [];
  const client = {
    async get(url, config) {
      calls.push({ method: 'GET', url, config });
      if (handlers.get) return handlers.get(url, config);
      throw new Error(`Unhandled GET ${url}`);
    },
    async post(url, body, config) {
      calls.push({ method: 'POST', url, body, config });
      if (handlers.post) return handlers.post(url, body, config);
      throw new Error(`Unhandled POST ${url}`);
    },
  };
  return { client, calls };
}

function loadReporterR4(handlers = {}) {
  const { client, calls } = makeMockApiClient(handlers);
  let seq = 0;
  const validationMod = loadTsModule('src/api/reporterValidation.ts');
  const mod = loadTsModule('src/api/reporterR4Api.ts', {
    './client': { apiClient: client },
    './reporterValidation': validationMod,
    './reporterProgress': loadTsModule('src/api/reporterProgress.ts'),
    '../utils/uuid': { uuidv4: () => `00000000-0000-4000-8000-00000000000${++seq}` },
  });
  return { mod, calls };
}

test('be_get_reports: cursor pagination uses nextCursor without duplicating IDs', async () => {
  const pages = {
    first: {
      items: [{ id: 'r-1', description: 'A', createdAt: '2026-12-14T01:00:00Z', version: 'v1', evidence: [], routingStatus: 'UNASSIGNED', publicUpdates: [], supplements: [] }],
      nextCursor: 'cursor-2',
    },
    'cursor-2': {
      items: [
        { id: 'r-1', description: 'A', createdAt: '2026-12-14T01:00:00Z', version: 'v1', evidence: [], routingStatus: 'UNASSIGNED', publicUpdates: [], supplements: [] },
        { id: 'r-2', description: 'B', createdAt: '2026-12-14T02:00:00Z', version: 'v1', evidence: [], routingStatus: 'ASSIGNED', publicUpdates: [], supplements: [] },
      ],
      nextCursor: null,
    },
  };
  const { mod, calls } = loadReporterR4({
    get: async (url, config) => {
      assert.equal(url, '/reports');
      const cursor = config?.params?.cursor ?? 'first';
      return { status: 200, data: pages[cursor], headers: {} };
    },
  });

  const p1 = await mod.be_get_reports({ pageSize: 10 });
  const p2 = await mod.be_get_reports({ cursor: p1.nextCursor, pageSize: 10 });
  const merged = mod.mergeReportPagesR4([p1, p2]);
  assert.equal(calls.length, 2);
  assert.deepEqual([...merged.map((r) => r.id)], ['r-1', 'r-2']);
});

test('A43 / M11: evidence[0] accepts CAPTURE 0m and 60m (1 or 2 photos, never Crew 3-5 rule) and rejects 60.0001m, negative, missing, EXIF, MANUAL', () => {
  const { mod } = loadReporterR4();
  const baseEv = {
    fileId: '70000000-0000-4000-8000-000000000017',
    fileVersion: 'AAAAAAAAAAI=',
    locationSource: 'CAPTURE',
    capturedAt: '2026-12-14T01:00:00Z',
    location: { latitude: 10.77, longitude: 106.7, accuracyMeters: 0 },
  };

  // Valid boundary: 0m (1 photo — proves Crew 3-5 rule is NOT applied)
  assert.equal(mod.validateM11PrimaryEvidence([baseEv]), null);
  // Valid boundary: 60m (2 photos)
  assert.equal(
    mod.validateM11PrimaryEvidence([
      { ...baseEv, location: { latitude: 10.77, longitude: 106.7, accuracyMeters: 60 } },
      { fileId: '70000000-0000-4000-8000-000000000018', fileVersion: 'v2', locationSource: 'UNKNOWN', capturedAt: '2026-12-14T01:01:00Z' },
    ]),
    null,
  );

  // Invalid cases
  assert.ok(mod.validateM11PrimaryEvidence([]), 'empty evidence rejected');
  assert.ok(mod.validateM11PrimaryEvidence([{ ...baseEv, location: { latitude: 10.77, longitude: 106.7, accuracyMeters: 60.0001 } }]), '60.0001m rejected');
  assert.ok(mod.validateM11PrimaryEvidence([{ ...baseEv, location: { latitude: 10.77, longitude: 106.7, accuracyMeters: -0.1 } }]), 'negative accuracy rejected');
  assert.ok(mod.validateM11PrimaryEvidence([{ ...baseEv, location: { latitude: 10.77, longitude: 106.7, accuracyMeters: null } }]), 'missing accuracy rejected');
  assert.ok(mod.validateM11PrimaryEvidence([{ ...baseEv, location: null }]), 'missing location rejected');
  assert.ok(mod.validateM11PrimaryEvidence([{ ...baseEv, locationSource: 'EXIF' }]), 'EXIF rejected');
  assert.ok(mod.validateM11PrimaryEvidence([{ ...baseEv, locationSource: 'MANUAL' }]), 'MANUAL rejected');
  assert.ok(mod.validateM11PrimaryEvidence([{ ...baseEv, locationSource: 'UNKNOWN' }]), 'UNKNOWN rejected');
});

test('A43 / M11: locks capture order even when photo 2 finishes uploading before photo 1', () => {
  const { mod } = loadReporterR4();
  const capturedPhotos = [
    { localId: 'photo-1', captureIndex: 0, capturedAt: '2026-12-14T01:00:00Z', locationSource: 'CAPTURE', location: { latitude: 10.77, longitude: 106.7, accuracyMeters: 8 } },
    { localId: 'photo-2', captureIndex: 1, capturedAt: '2026-12-14T01:00:10Z', locationSource: 'UNKNOWN', location: null },
  ];
  // Simulate photo-2 finishing upload BEFORE photo-1
  const uploadCompletedEntries = [
    { localId: 'photo-2', fileId: 'file-2', fileVersion: 'v2', completedAtMs: 1000 },
    { localId: 'photo-1', fileId: 'file-1', fileVersion: 'v1', completedAtMs: 2500 },
  ];

  const ordered = mod.orderEvidenceByCaptureOrder(capturedPhotos, uploadCompletedEntries);
  assert.deepEqual([...ordered.map((e) => e.fileId)], ['file-1', 'file-2']);
  assert.equal(ordered[0].locationSource, 'CAPTURE');
  assert.equal(ordered[0].location.accuracyMeters, 8);
});

test('H-M03 / M11: stable Idempotency-Key per draft and "Thêm lỗi phản ánh" creates independent draft + key', () => {
  const { mod } = loadReporterR4();
  const draft1 = mod.createIndependentReporterDraft();
  const draft2 = mod.createIndependentReporterDraft();
  assert.ok(draft1.draftId);
  assert.ok(draft1.idempotencyKey);
  assert.notEqual(draft1.draftId, draft2.draftId);
  assert.notEqual(draft1.idempotencyKey, draft2.idempotencyKey);
});

test('A43 / M12: strictly parses routingStatus (UNASSIGNED | ASSIGNED) and enforces strong ETag', async () => {
  const { mod } = loadReporterR4({
    get: async () => ({
      status: 200,
      headers: { etag: '"AAAAAAAAAAE="' },
      data: {
        id: '70000000-0000-4000-8000-000000000007',
        description: 'Ổ gà',
        createdAt: '2026-12-14T01:03:00Z',
        version: 'AAAAAAAAAAE=',
        evidence: [],
        routingStatus: 'ASSIGNED',
        publicUpdates: [],
        supplements: [],
      },
    }),
  });

  const res = await mod.M12_getReport('70000000-0000-4000-8000-000000000007');
  assert.equal(res.routingStatus, 'ASSIGNED');
  assert.equal(res.etag, '"AAAAAAAAAAE="');
  assert.equal(mod.parseM12RoutingStatus('UNASSIGNED'), 'UNASSIGNED');
  assert.equal(mod.parseM12RoutingStatus('ASSIGNED'), 'ASSIGNED');
  assert.equal(mod.parseM12RoutingStatus('NEEDS_SUPPLEMENT'), null);
  assert.equal(mod.parseM12RoutingStatus('IN_PROGRESS'), null);
  assert.throws(() => mod.formatStrongReportEtag('W/"weak"'));
});

test('A11 / M13: W09 supplementRequest displays IMMEDIATELY via M13 without waiting for W45', async () => {
  const reportId = '70000000-0000-4000-8000-000000000007';
  const { mod } = loadReporterR4({
    get: async (url) => {
      assert.equal(url, `/me/reports/${reportId}/progress`);
      return {
        status: 200,
        headers: {},
        data: {
          reportId,
          supplementRequest: {
            requestId: '70000000-0000-4000-8000-000000000071',
            reasonCode: 'OUTSIDE_ROUTE',
            message: 'Chụp lại đúng vị trí',
          },
          completed: 0,
          total: 0,
          items: [],
          complete: false,
          // Extra internal field that MUST be stripped
          internalSupervisorNote: 'SECRET_INTERNAL',
        },
      };
    },
  });

  const progress = await mod.M13_getReportProgress(reportId);
  assert.equal(progress.reportId, reportId);
  assert.equal(progress.supplementRequest.requestId, '70000000-0000-4000-8000-000000000071');
  assert.equal(progress.supplementRequest.reasonCode, 'OUTSIDE_ROUTE');
  assert.equal('internalSupervisorNote' in progress, false);

  const view = mod.deriveReporterProgressView(
    { id: reportId, routingStatus: 'UNASSIGNED', createdAt: '2026-12-14T01:00:00Z' },
    progress,
  );
  assert.equal(view.showSupplementBanner, true);
  assert.equal(view.hasPublicRepairProgress, false);
  assert.equal(view.supplementRequest.message, 'Chụp lại đúng vị trí');
});

test('M13 keeps Đợt 06 public status and only valid after-photo IDs for the requested report', async () => {
  const reportId = 'r-17';
  const photoId = 'a1111111-1111-4111-8111-111111111111';
  const { mod } = loadReporterR4({ get: async () => ({ data: {
    reportId, publicStatus: 'REPAIRED', afterPhotoIds: [photoId, photoId.toUpperCase(), 'other-report', null],
    complete: false, total: 0, items: [],
  } }) });
  const result = await mod.M13_getReportProgress(reportId);
  assert.equal(result.publicStatus, 'REPAIRED');
  assert.deepEqual(Array.from(result.afterPhotoIds), [photoId]);
  await assert.rejects(mod.M13_getReportProgress('r-18'), /report_id_mismatch/);
});

test('A16 & A33 / M13: distinct defects progress (1/2) and per-report isolation (R17 1/1, R18 0/1, R19 1/1)', async () => {
  const fixtures = {
    'r-a16': { reportId: 'r-a16', supplementRequest: null, completed: 1, total: 2, items: [{ publicRef: 'A', status: 'COMPLETED' }, { publicRef: 'B', status: 'IN_PROGRESS' }], complete: false },
    'r-17': { reportId: 'r-17', supplementRequest: null, completed: 1, total: 1, items: [{ publicRef: 'D1', status: 'COMPLETED' }], complete: true },
    'r-18': { reportId: 'r-18', supplementRequest: null, completed: 0, total: 1, items: [{ publicRef: 'D2', status: 'IN_PROGRESS' }], complete: false },
    'r-19': { reportId: 'r-19', supplementRequest: null, completed: 1, total: 1, items: [{ publicRef: 'D1', status: 'COMPLETED' }], complete: true },
  };
  const { mod } = loadReporterR4({
    get: async (url) => {
      const id = url.split('/')[3];
      return { status: 200, headers: {}, data: fixtures[id] };
    },
  });

  const a16 = await mod.M13_getReportProgress('r-a16');
  assert.equal(`${a16.completed}/${a16.total}`, '1/2');
  assert.equal(a16.complete, false);

  const r17 = await mod.M13_getReportProgress('r-17');
  const r18 = await mod.M13_getReportProgress('r-18');
  const r19 = await mod.M13_getReportProgress('r-19');
  assert.equal(`${r17.completed}/${r17.total}`, '1/1');
  assert.equal(`${r18.completed}/${r18.total}`, '0/1');
  assert.equal(`${r19.completed}/${r19.total}`, '1/1');

  // Fail closed when server returns wrong reportId
  const mismatch = loadReporterR4({
    get: async () => ({ status: 200, headers: {}, data: fixtures['r-18'] }),
  });
  await assert.rejects(() => mismatch.mod.M13_getReportProgress('r-17'), /report_id_mismatch/);
});

test('A11 / M14: requires NEW CAPTURE 0-60m photo, handles 412 with single M12/M13 reload (no infinite loop), and disables on 409 after W08', async () => {
  const reportId = '70000000-0000-4000-8000-000000000007';
  const oldFileId = '70000000-0000-4000-8000-000000000017';
  const newFileId = '70000000-0000-4000-8000-000000000018';

  // Reject reusing old fileId for W09 supplement
  {
    const { mod } = loadReporterR4();
    const err = mod.validateM14SupplementRequest(
      {
        description: 'Bổ sung vị trí',
        evidence: [{ fileId: oldFileId, fileVersion: 'v1', locationSource: 'CAPTURE', capturedAt: '2026-12-14T02:00:00Z', location: { latitude: 10.77, longitude: 106.7, accuracyMeters: 12 } }],
      },
      { requiresFreshCaptureGps: true, existingEvidenceFileIds: [oldFileId] },
    );
    assert.ok(err, 'reusing existing fileId must be rejected');
  }

  // 412 -> reloads M12 + M13 exactly once, does NOT auto-loop POST
  {
    let postCount = 0;
    const { mod, calls } = loadReporterR4({
      post: async () => {
        postCount++;
        const e = new Error('Precondition Failed');
        e.response = { status: 412, data: { code: 'concurrency_conflict' } };
        throw e;
      },
      get: async (url) => {
        if (url === `/reports/${reportId}`) {
          return { status: 200, headers: { etag: '"v2"' }, data: { id: reportId, description: 'A', createdAt: '2026-12-14T01:00:00Z', version: 'v2', evidence: [], routingStatus: 'UNASSIGNED', publicUpdates: [], supplements: [] } };
        }
        return { status: 200, headers: {}, data: { reportId, supplementRequest: { requestId: 'req-1', reasonCode: 'OUTSIDE_ROUTE', message: 'Chụp lại' }, completed: 0, total: 0, items: [], complete: false } };
      },
    });
    const res = await mod.M14_submitSupplementWithGuard({
      reportId,
      ifMatch: '"v1"',
      idempotencyKey: 'idem-1',
      request: {
        description: 'Bổ sung',
        evidence: [{ fileId: newFileId, fileVersion: 'v2', locationSource: 'CAPTURE', capturedAt: '2026-12-14T02:00:00Z', location: { latitude: 10.77, longitude: 106.7, accuracyMeters: 10 } }],
      },
      requiresFreshCaptureGps: true,
      existingEvidenceFileIds: [oldFileId],
    });
    assert.equal(postCount, 1);
    assert.equal(res.outcome, 'PRECONDITION_RELOADED');
    assert.equal(res.etag, '"v2"');
    assert.equal(calls.filter((c) => c.method === 'GET').length, 2);
  }

  // 409 after W08 -> disables supplement submission cleanly
  {
    const { mod } = loadReporterR4({
      post: async () => {
        const e = new Error('Conflict');
        e.response = { status: 409, data: { code: 'report_already_assigned' } };
        throw e;
      },
    });
    const res = await mod.M14_submitSupplementWithGuard({
      reportId,
      ifMatch: '"v2"',
      idempotencyKey: 'idem-2',
      request: {
        description: 'Bổ sung',
        evidence: [{ fileId: newFileId, fileVersion: 'v2', locationSource: 'CAPTURE', capturedAt: '2026-12-14T02:00:00Z', location: { latitude: 10.77, longitude: 106.7, accuracyMeters: 10 } }],
      },
      requiresFreshCaptureGps: true,
      existingEvidenceFileIds: [oldFileId],
    });
    assert.equal(res.outcome, 'DISPATCHED_CONFLICT');
    assert.equal(res.supplementDisabled, true);
  }
});

test('A43 / M20-M24: upload create body omits projectId/purpose/targetId and requires VERIFIED fileId+fileVersion', () => {
  const { mod } = loadReporterR4();
  const body = mod.buildM20CreateUploadBody({
    fileName: 'hien-truong.jpg',
    mediaType: 'image/jpeg',
    sizeBytes: 123456,
    checksumSha256: 'a'.repeat(64),
    // Untrusted extra props must be omitted
    projectId: 'should-not-exist',
    purpose: 'BEFORE',
    targetId: 'should-not-exist',
  });
  assert.deepEqual(Object.keys(body).sort(), ['checksumSha256', 'fileName', 'mediaType', 'sizeBytes']);

  assert.equal(
    mod.verifyM20ToM24EvidenceReady(
      { id: 'upload-1', fileId: 'file-1', status: 'VERIFYING' },
      { id: 'file-1', version: 'v1', status: 'VERIFYING' },
    ).ready,
    false,
  );
  const ready = mod.verifyM20ToM24EvidenceReady(
    { id: 'upload-1', fileId: 'file-1', status: 'VERIFIED' },
    { id: 'file-1', version: 'v1', status: 'VERIFIED' },
  );
  assert.equal(ready.ready, true);
  assert.equal(ready.uploadId, 'upload-1');
  assert.equal(ready.fileId, 'file-1');
  assert.equal(ready.fileVersion, 'v1');
});

test('Reporter map props builder uses appearance="reporter", 60m accuracy circle, and NEVER passes routeCoordinates or edgeLines', () => {
  const { mod } = loadReporterR4();
  const props = mod.buildReporterMapProps(
    { latitude: 10.7712, longitude: 106.6981, accuracyMeters: 18 },
    { routeCoordinates: [[106.6, 10.7], [106.7, 10.8]], edgeLines: [[[106.6, 10.7], [106.7, 10.8]]] },
  );
  assert.equal(props.appearance, 'reporter');
  assert.equal('routeCoordinates' in props, false);
  assert.equal('edgeLines' in props, false);
  assert.equal(props.circles.length, 1);
  assert.equal(props.circles[0].radiusMeters, 18);
  assert.equal(props.markers.length, 1);
});

test('Reporter UI guards: feedback.tsx stays BE_CONTRACT_GAP, profile.tsx uses profileApi & hides UUID, zero hardcode/Ionicons/UD-06', () => {
  const feedbackSrc = fs.readFileSync(path.join(__dirname, '..', 'app/(reporter)/feedback.tsx'), 'utf8');
  assert.match(feedbackSrc, /Đánh giá chưa khả dụng/);
  assert.doesNotMatch(feedbackSrc, /submitFeedback|star-rate|rating/i);

  const profileSrc = fs.readFileSync(path.join(__dirname, '..', 'app/(reporter)/profile.tsx'), 'utf8');
  assert.match(profileSrc, /saveMyProfileSequential/);
  assert.doesNotMatch(profileSrc, /Mã người dùng/);

  const detailSrc = fs.readFileSync(path.join(__dirname, '..', 'app/(reporter)/report-detail.tsx'), 'utf8');
  assert.match(detailSrc, /getReporterProgressReal|M13_getReportProgress/);
  assert.match(detailSrc, /w09-supplement-banner/);

  const reportSrc = fs.readFileSync(path.join(__dirname, '..', 'app/(reporter)/report.tsx'), 'utf8');
  assert.match(reportSrc, /ReporterLocationMap/);
  assert.doesNotMatch(reportSrc, /routeCoordinates|edgeLines/);

  // Hygiene check across modified/owned reporter files
  for (const rel of [
    'app/(reporter)/report.tsx',
    'app/(reporter)/report-detail.tsx',
    'app/(reporter)/report-supplement.tsx',
    'app/(reporter)/profile.tsx',
    'app/(reporter)/feedback.tsx',
    'src/api/reporterR4Api.ts',
    'src/components/reporter/ReporterLocationMap.ts',
  ]) {
    const p = path.join(__dirname, '..', rel);
    if (!fs.existsSync(p)) continue;
    const src = fs.readFileSync(p, 'utf8');
    assert.doesNotMatch(src, /Bản mẫu|Ionicons|dự toán|kinh phí/i, `Forbidden token in ${rel}`);
  }
});
