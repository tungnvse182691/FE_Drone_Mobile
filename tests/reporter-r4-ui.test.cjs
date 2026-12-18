const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { screen, harness, capturePhoto, seedLegacyDraft } = require('./helpers/roadfe-screen.cjs');

const textOf = (s) =>
  s
    .nodes()
    .filter((n) => n.type === 'Text')
    .map((n) => (Array.isArray(n.props.children) ? n.props.children.flat(Infinity).join('') : String(n.props.children ?? '')))
    .join(' ');

function makeGpsMock(fix) {
  let sendFix = null;
  const gps = {
    Accuracy: { High: 4, Balanced: 3 },
    getForegroundPermissionsAsync: async () => ({ status: 'granted' }),
    requestForegroundPermissionsAsync: async () => ({ status: 'granted' }),
    watchPositionAsync: async (_, fn) => {
      sendFix = fn;
      if (fix) {
        fn({ timestamp: Date.now(), coords: fix });
      }
      return { remove() {} };
    },
  };
  return {
    gps,
    pushFix: (nextFix) => {
      if (sendFix && nextFix) sendFix({ timestamp: Date.now(), coords: nextFix });
    },
  };
}

// ===========================================================================
// P0-04: Chặn ảnh đầu không hợp lệ trên đúng đường gửi (UI -> Store -> API)
// ===========================================================================

test('P0-04 RED/GREEN: report.tsx blocks submit when primary photo has UNKNOWN GPS (no fix), accuracy 60.0001m, or 150m -> 0 upload, 0 POST, keeps draft', async () => {
  const cases = [
    { name: 'no GPS (UNKNOWN)', fix: null },
    { name: 'accuracy 60.0001m', fix: { latitude: 10.77, longitude: 106.7, accuracy: 60.0001 } },
    { name: 'accuracy 150m', fix: { latitude: 10.77, longitude: 106.7, accuracy: 150 } },
    { name: 'negative accuracy -1m', fix: { latitude: 10.77, longitude: 106.7, accuracy: -1 } },
    { name: 'NaN accuracy', fix: { latitude: 10.77, longitude: 106.7, accuracy: Number.NaN } },
  ];

  for (const tc of cases) {
    let uploadCalls = 0;
    let postCalls = 0;
    const { gps } = makeGpsMock(tc.fix);
    const s = screen('app/(reporter)/report.tsx', { gps });
    s.h.login();
    const origEnqueue = s.uploads.useUploadsStore.getState().enqueuePhoto;
    s.uploads.useUploadsStore.getState().enqueuePhoto = async (...args) => {
      uploadCalls++;
      return origEnqueue(...args);
    };
    s.h.api.submitReportReal = async (...args) => {
      postCalls++;
      throw new Error('POST /api/v1/reports must not be called for invalid primary evidence');
    };

    s.render();
    await s.flush();

    s.input('Mô tả hiện trạng', `Ổ gà nguy hiểm (${tc.name})`);
    await s.tap('add-photo');
    await s.flush();
    await capturePhoto(s, 'file://cache/bad-primary.jpg');
    await s.flush();

    // Must NOT tell user "vẫn có thể gửi"
    assert.doesNotMatch(textOf(s), /vẫn có thể gửi/i, `${tc.name}: must not say still submittable`);

    await s.press('Gửi phản ánh');
    await s.flush();

    assert.equal(uploadCalls, 0, `${tc.name}: expected 0 upload calls`);
    assert.equal(postCalls, 0, `${tc.name}: expected 0 POST /api/v1/reports calls`);
    assert.equal(
      s.h.calls.filter((c) => c[0] === 'create' || c[0] === 'report').length,
      0,
      `${tc.name}: expected 0 create/report wire calls`,
    );

    // Must show error telling user to retake primary photo and preserve draft description
    const photoErr = s.nodes().find((n) => n.props?.testID === 'reporter-photo-error');
    assert.ok(photoErr, `${tc.name}: expected reporter-photo-error node`);
    assert.match(textOf(s), /0.*60|chụp lại|CAPTURE/i, `${tc.name}: expected actionable retake message`);
    const descField = s.nodes().find((n) => n.props?.testID === 'reporter-description');
    assert.equal(descField.props.value, `Ổ gà nguy hiểm (${tc.name})`, `${tc.name}: draft description must be preserved`);

    s.unmount();
  }
});

test('P0-04 RED/GREEN: good second photo does NOT rescue invalid primary photo on report.tsx -> 0 upload, 0 POST', async () => {
  let uploadCalls = 0;
  let postCalls = 0;
  const { gps, pushFix } = makeGpsMock({ latitude: 10.77, longitude: 106.7, accuracy: 150 });
  const s = screen('app/(reporter)/report.tsx', { gps });
  s.h.login();
  s.uploads.useUploadsStore.getState().enqueuePhoto = async () => {
    uploadCalls++;
    throw new Error('Must not enqueue');
  };
  s.h.api.submitReportReal = async () => {
    postCalls++;
    throw new Error('Must not POST');
  };

  s.render();
  await s.flush();
  s.input('Mô tả hiện trạng', 'Nứt tấm bê tông');

  // Photo 1: bad GPS (150m)
  await s.tap('add-photo');
  await s.flush();
  await capturePhoto(s, 'file://cache/p1-bad.jpg');
  await s.flush();

  // Photo 2: good GPS arrives later (10m) — secondary must NOT rescue primary
  pushFix({ latitude: 10.77, longitude: 106.7, accuracy: 10 });
  await s.tap('add-photo');
  await s.flush();
  await capturePhoto(s, 'file://cache/p2-good.jpg');
  await s.flush();

  await s.press('Gửi phản ánh');
  await s.flush();

  assert.equal(uploadCalls, 0, '0 uploads when primary photo is invalid even with 2nd photo');
  assert.equal(postCalls, 0, '0 POST when primary photo is invalid even with 2nd photo');
  s.unmount();
});

test('P0-04 RED/GREEN: reporterValidation.reporterCaptureError enforces shared primary rule (0m and 60m pass; 60.0001m, 150m, negative, NaN, missing, EXIF, UNKNOWN, MANUAL fail)', () => {
  const h = harness();
  const val = h.load('src/api/reporterValidation.ts');

  const valid0 = [{ captureRole: 'PRIMARY', locationSource: 'CAPTURE', photoLocation: { latitude: 10.77, longitude: 106.7, accuracyMeters: 0 } }];
  const valid60 = [{ captureRole: 'PRIMARY', locationSource: 'CAPTURE', photoLocation: { latitude: 10.77, longitude: 106.7, accuracyMeters: 60 } }];
  assert.equal(val.reporterCaptureError(valid0, true), null, '0m CAPTURE passes');
  assert.equal(val.reporterCaptureError(valid60, true), null, '60m CAPTURE passes');

  const invalidCases = [
    { label: '60.0001m', p: { captureRole: 'PRIMARY', locationSource: 'CAPTURE', photoLocation: { latitude: 10.77, longitude: 106.7, accuracyMeters: 60.0001 } } },
    { label: '150m', p: { captureRole: 'PRIMARY', locationSource: 'CAPTURE', photoLocation: { latitude: 10.77, longitude: 106.7, accuracyMeters: 150 } } },
    { label: 'negative', p: { captureRole: 'PRIMARY', locationSource: 'CAPTURE', photoLocation: { latitude: 10.77, longitude: 106.7, accuracyMeters: -0.5 } } },
    { label: 'NaN', p: { captureRole: 'PRIMARY', locationSource: 'CAPTURE', photoLocation: { latitude: 10.77, longitude: 106.7, accuracyMeters: Number.NaN } } },
    { label: 'missing accuracy', p: { captureRole: 'PRIMARY', locationSource: 'CAPTURE', photoLocation: { latitude: 10.77, longitude: 106.7, accuracyMeters: null } } },
    { label: 'Null Island (0,0)', p: { captureRole: 'PRIMARY', locationSource: 'CAPTURE', photoLocation: { latitude: 0, longitude: 0, accuracyMeters: 10 } } },
    { label: 'UNKNOWN', p: { captureRole: 'PRIMARY', locationSource: 'UNKNOWN', photoLocation: null } },
    { label: 'EXIF', p: { captureRole: 'PRIMARY', locationSource: 'EXIF', photoLocation: { latitude: 10.77, longitude: 106.7, accuracyMeters: 10 } } },
    { label: 'MANUAL', p: { captureRole: 'PRIMARY', locationSource: 'MANUAL', photoLocation: { latitude: 10.77, longitude: 106.7, accuracyMeters: 10 } } },
  ];

  for (const tc of invalidCases) {
    const err = val.reporterCaptureError([tc.p], true);
    assert.ok(err, `Expected error for ${tc.label}`);
  }
});

test('P0-04 RED/GREEN: store.submitPendingDraft blocks retry of legacy/restored draft with invalid primary evidence (0 upload, 0 POST)', async () => {
  const h = harness();
  h.login();
  const st = h.load('src/store/reporter.ts').useReporterStore.getState();
  let uploadCalls = 0;
  h.load('src/store/uploads.ts').useUploadsStore.getState().enqueuePhoto = async () => {
    uploadCalls++;
    throw new Error('Must not enqueue');
  };

  // Seed a legacy/restored draft with UNKNOWN / 150m primary photo
  await seedLegacyDraft(h, {
    description: 'Nháp cũ lỗi GPS',
    coords: { latitude: 10.77, longitude: 106.7, accuracyMeters: 150 },
    photos: [
      {
        captureRole: 'PRIMARY',
        uri: 'file://a.jpg',
        fileName: 'a.jpg',
        mediaType: 'image/jpeg',
        capturedAt: '2026-12-14T01:00:00Z',
        photoLocation: { latitude: 10.77, longitude: 106.7, accuracyMeters: 150 },
        locationSource: 'CAPTURE',
      },
    ],
    submitRequested: true,
  });

  await assert.rejects(
    st.submitPendingDraft(),
    (e) => e?.code === 'reporter_capture_invalid' || e?.code === 'validation_error',
  );
  assert.equal(uploadCalls, 0, 'legacy retry must not start uploads');
  assert.equal(h.calls.filter((c) => c[0] === 'report').length, 0, 'legacy retry must not POST /api/v1/reports');
});

test('P0-04 RED/GREEN: reporterApi.submitReportReal rejects invalid evidence[0] right before POST (0 POST calls)', async () => {
  const h = harness();
  h.login();
  let postCalls = 0;
  h.client.post = async () => {
    postCalls++;
    return { data: { id: 'r1', version: 'v1' }, headers: {} };
  };
  const api = h.load('src/api/reporterApi.ts');

  const badRequests = [
    {
      description: 'Test UNKNOWN',
      evidence: [{ fileId: 'f1', fileVersion: 'v1', capturedAt: '2026-12-14T01:00:00Z', locationSource: 'UNKNOWN' }],
    },
    {
      description: 'Test 60.0001m',
      evidence: [{ fileId: 'f1', fileVersion: 'v1', capturedAt: '2026-12-14T01:00:00Z', locationSource: 'CAPTURE', location: { latitude: 10.77, longitude: 106.7, accuracyMeters: 60.0001 } }],
    },
    {
      description: 'Test EXIF',
      evidence: [{ fileId: 'f1', fileVersion: 'v1', capturedAt: '2026-12-14T01:00:00Z', locationSource: 'EXIF', location: { latitude: 10.77, longitude: 106.7, accuracyMeters: 5 } }],
    },
  ];

  for (const req of badRequests) {
    await assert.rejects(api.submitReportReal(req, 'idem-key-1'), (e) => e?.status === 400);
  }
  assert.equal(postCalls, 0, 'submitReportReal must block before hitting apiClient.post');
});

// ===========================================================================
// P1-01: Một yêu cầu W09 chỉ xuất hiện một lần + URL tối thiểu + M13 error guard
// ===========================================================================

test('P1-01 RED/GREEN: report-detail.tsx passes ONLY minimal IDs (reportId, supplementRequestId) without free-text message/reasonCode and no duplicate supplement CTA', async () => {
  const reportId = '89e9b452-1111-4111-8111-123456789abc';
  const reqId = 'w09-req-001';
  const secretFreeText = 'Vui lòng chụp lại rõ ổ gà ở Km02+100 sát mép trái';
  const report = {
    id: reportId,
    description: 'Ổ gà trên tuyến ĐH.05',
    createdAt: '2026-12-14T01:00:00Z',
    version: 'v1',
    routingStatus: 'UNASSIGNED',
    evidence: [{ id: 'e1', fileId: 'f1', fileVersion: 'v1' }],
    supplements: [],
    publicUpdates: [],
  };
  const m13 = {
    reportId,
    supplementRequest: { requestId: reqId, reasonCode: 'OUTSIDE_ROUTE', message: secretFreeText },
    completed: 0,
    total: 0,
    items: [],
    complete: false,
  };

  const s = screen('app/(reporter)/report-detail.tsx', {
    params: { reportId },
    modules: {
      '@tanstack/react-query': {
        useQuery: (cfg) => {
          const isM13 = cfg.queryKey[0] === 'reporter-progress-m13';
          return {
            data: isM13 ? m13 : { report, etag: '"v1"' },
            isPending: false,
            isError: false,
            isFetching: false,
            refetch: async () => {},
          };
        },
      },
      '../../src/components/Card': { Card: 'Card' },
      '../../src/api/authApi': { passwordSessionIdentity: () => 'actor-1:session-1' },
    },
  });
  s.h.login();
  s.render();

  // W09 banner visible immediately even when total === 0 (before W45)
  const banners = s.nodes().filter((n) => n.props?.testID === 'w09-supplement-banner');
  assert.equal(banners.length, 1, 'exactly 1 W09 banner on report-detail');

  // Must NOT render duplicate bottom "Bổ sung thông tin" CTA when W09 CTA is already shown
  const supplementButtons = s.nodes().filter(
    (n) => n.type === 'Button' && /Bổ sung/.test(String(n.props?.title ?? '')),
  );
  assert.equal(supplementButtons.length, 1, 'no duplicate supplement CTA button on report-detail when W09 is active');

  // Press W09 CTA -> inspect route params
  await s.press('Bổ sung theo yêu cầu');
  assert.equal(s.nav.length, 1);
  const navParams = s.nav[0].params;
  assert.equal(navParams.reportId, reportId);
  assert.equal(navParams.supplementRequestId, reqId);
  assert.equal('message' in navParams, false, 'URL params MUST NOT include free-text message');
  assert.equal('reasonCode' in navParams, false, 'URL params MUST NOT include reasonCode');

  s.unmount();
});

test('Đợt 06 detail uses only its own publicStatus and separates W09 and voluntary M14', () => {
  const reportId = '89e9b452-1111-4111-8111-123456789abc';
  const report = {
    id: reportId, description: 'Ảnh hiện trường', createdAt: '2026-12-14T01:00:00Z',
    routingStatus: 'ASSIGNED', evidence: [], supplements: [], publicUpdates: [],
  };
  let progress = {
    reportId, completed: 1, total: 1, complete: true,
    items: [{ publicRef: 'A01', status: 'ACCEPTED' }],
  };
  const s = screen('app/(reporter)/report-detail.tsx', {
    params: { reportId },
    modules: {
      '@tanstack/react-query': {
        useQuery: ({ queryKey }) => ({
          data: queryKey[0] === 'reporter-progress-m13' ? progress : { report, etag: '"v1"' },
          refetch: async () => {},
        }),
      },
      '../../src/components/Card': { Card: 'Card' },
      '../../src/api/authApi': { passwordSessionIdentity: () => 'actor-1:session-1' },
    },
  });
  const hasText = label => s.nodes().some(node => node.type === 'Text' && node.props.children.includes(label));
  const hasButton = title => s.nodes().some(node => node.type === 'Button' && node.props.title === title);
  const afterId = 'a1111111-1111-4111-8111-111111111111';
  const hasAfterPreview = () => s.nodes().some(node => node.props.afterPhoto && node.props.evidenceId === afterId);
  s.h.login();
  s.render();
  assert.ok(hasText('Chưa xác định'));
  assert.ok(!s.nodes().some(node => node.props.testID === 'm13-progress-card'));
  assert.ok(!hasText('Đã sửa xong'));
  assert.ok(!hasButton('Bổ sung thông tin'));
  report.routingStatus = 'UNASSIGNED';
  s.render();
  assert.ok(hasText('Chưa xác định'));
  assert.ok(hasButton('Bổ sung thông tin'));
  report.routingStatus = 'ASSIGNED';
  progress = { ...progress, publicStatus: 'PROCESSING' };
  s.render();
  assert.ok(hasText('Đang xử lý'));
  assert.ok(!hasButton('Bổ sung thông tin'));

  const request = { requestId: 'request-1', reasonCode: 'UNCLEAR_PHOTO', message: 'Cần ảnh rõ hơn' };
  progress = { reportId: 'another-report', publicStatus: 'REPAIRED', afterPhotoIds: [afterId], supplementRequest: request };
  s.render();
  assert.ok(hasText('Chưa xác định'));
  assert.ok(!hasButton('Bổ sung theo yêu cầu'));
  assert.ok(!hasAfterPreview());
  progress = { ...progress, reportId, publicStatus: 'PROCESSING' };
  s.render();
  assert.ok(hasText('Đang xử lý'));
  assert.ok(!hasButton('Bổ sung theo yêu cầu'));
  report.routingStatus = 'UNASSIGNED';
  s.render();
  assert.ok(hasButton('Bổ sung theo yêu cầu'));
  assert.ok(hasAfterPreview());
  s.unmount();
});

test('P1-01 RED/GREEN: report-supplement.tsx renders EXACTLY ONE W09 banner loaded from M13 (reason message appears once)', async () => {
  const reportId = '89e9b452-1111-4111-8111-123456789abc';
  const w09Message = 'Ảnh hiện trường bị mờ, vui lòng chụp lại sát vị trí nứt tấm.';
  const s = screen('app/(reporter)/report-supplement.tsx', {
    params: { reportId, supplementRequestId: 'w09-req-001' },
    api: {
      getOwnReportReal: async () => ({
        report: {
          id: reportId,
          description: 'Nứt tấm bê tông',
          createdAt: '2026-12-14T01:00:00Z',
          version: 'v1',
          routingStatus: 'UNASSIGNED',
          evidence: [{ id: 'e1', fileId: 'f1', fileVersion: 'v1' }],
          supplements: [],
          publicUpdates: [],
        },
        etag: '"v1"',
      }),
      getReporterProgressReal: async () => ({
        reportId,
        supplementRequest: {
          requestId: 'w09-req-001',
          reasonCode: 'UNCLEAR_PHOTO',
          message: w09Message,
        },
        completed: 0,
        total: 0,
        items: [],
        complete: false,
      }),
    },
  });
  s.h.login();
  s.render();
  await s.flush();

  const w09Blocks = s.nodes().filter((n) => n.props?.testID === 'w09-request-context');
  assert.equal(w09Blocks.length, 1, 'w09-request-context MUST appear exactly ONCE');

  const fullText = textOf(s);
  const occurrences = fullText.split(w09Message).length - 1;
  assert.equal(occurrences, 1, 'W09 message MUST appear exactly once on supplement screen');

  s.unmount();
});

test('P1-01 RED/GREEN: report-supplement.tsx on M13 failure shows retry button and NEVER downgrades W09 to voluntary supplement', async () => {
  const reportId = '89e9b452-1111-4111-8111-123456789abc';
  let m13Calls = 0;
  let shouldFailM13 = true;
  let submitCalls = 0;

  const { gps } = makeGpsMock(null); // no GPS
  const s = screen('app/(reporter)/report-supplement.tsx', {
    params: { reportId, supplementRequestId: 'w09-req-001' },
    gps,
    api: {
      getOwnReportReal: async () => ({
        report: {
          id: reportId,
          description: 'Nứt tấm bê tông',
          createdAt: '2026-12-14T01:00:00Z',
          version: 'v1',
          routingStatus: 'UNASSIGNED',
          evidence: [],
          supplements: [],
          publicUpdates: [],
        },
        etag: '"v1"',
      }),
      getReporterProgressReal: async () => {
        m13Calls++;
        if (shouldFailM13) {
          throw { status: 503, code: 'service_unavailable' };
        }
        return {
          reportId,
          supplementRequest: {
            requestId: 'w09-req-001',
            reasonCode: 'MISSING_GPS',
            message: 'Thiếu tọa độ GPS chuẩn',
          },
          completed: 0,
          total: 0,
          items: [],
          complete: false,
        };
      },
    },
  });
  s.h.login();
  s.reporter.useReporterStore.getState().submitPendingDraft = async () => {
    submitCalls++;
    return reportId;
  };

  s.render();
  await s.flush();

  // M13 failed: must show M13 error state and retry button, NOT empty/voluntary
  assert.equal(m13Calls, 1);
  const m13ErrNode = s.nodes().find((n) => n.props?.testID === 'm13-supplement-error');
  assert.ok(m13ErrNode, 'must render m13-supplement-error when M13 fails');
  const retryBtn = s.nodes().find((n) => n.props?.testID === 'retry-m13-supplement');
  assert.ok(retryBtn, 'must render retry button for M13 failure');

  // Attempt to fill and submit while M13 is in error state -> MUST be blocked (never downgrade W09 to voluntary!)
  s.input('Nội dung bổ sung', 'Bổ sung thử khi M13 lỗi');
  await capturePhoto(s, 'file://cache/no-gps.jpg');
  await s.flush();

  const submitBtn = s.nodes().find((n) => n.type === 'Button' && n.props?.title === 'Gửi bổ sung');
  assert.equal(submitBtn.props.disabled, true, 'submit button MUST be disabled while M13 failed');
  await submitBtn.props.onPress();
  await s.flush();
  assert.equal(submitCalls, 0, 'MUST NOT submit voluntary supplement when M13 failed');

  // Now retry M13 -> succeeds and loads W09 banner once
  shouldFailM13 = false;
  await retryBtn.props.onPress();
  await s.flush();

  assert.equal(m13Calls, 2, 'retry button re-fetches M13');
  assert.equal(s.nodes().filter((n) => n.props?.testID === 'w09-request-context').length, 1, 'W09 banner appears once after retry');
  assert.equal(s.nodes().filter((n) => n.props?.testID === 'm13-supplement-error').length, 0, 'M13 error clears after retry');

  s.unmount();
});

test('a closed supplement request never becomes a voluntary supplement when opening its old shortcut', async () => {
  const reportId = '89e9b452-1111-4111-8111-123456789abc';
  const { gps } = makeGpsMock({ latitude: 10.74, longitude: 106.56, accuracy: 15 });
  const s = screen('app/(reporter)/report-supplement.tsx', {
    params: { reportId, supplementRequestId: 'closed-request' },
    gps,
    api: {
      getOwnReportReal: async () => ({
        report: {
          id: reportId,
          description: 'Nứt tấm bê tông',
          createdAt: '2026-12-14T01:00:00Z',
          version: 'v1',
          routingStatus: 'UNASSIGNED',
          evidence: [],
          supplements: [],
          publicUpdates: [],
        },
        etag: '"v1"',
      }),
      getReporterProgressReal: async () => ({
        reportId, supplementRequest: null, completed: 0, total: 0, items: [], complete: false,
      }),
    },
  });
  let submissions = 0;
  s.h.login();
  s.reporter.useReporterStore.getState().submitPendingDraft = async () => { submissions++; return reportId; };
  s.render();
  await s.flush();
  s.input('Nội dung bổ sung', 'Ảnh bổ sung cho yêu cầu ban đầu');
  await capturePhoto(s, 'file://cache/supplement-closed-request.jpg');
  await s.flush();
  const submit = s.nodes().find(n => n.type === 'Button' && n.props?.title === 'Gửi bổ sung');
  assert.equal(submit.props.disabled, true);
  await submit.props.onPress();
  await s.flush();
  assert.equal(submissions, 0);
  assert.match(textOf(s), /Yêu cầu bổ sung đã thay đổi/);
  s.unmount();
});

test('P0-04 GREEN: report.tsx accepts valid CAPTURE 0m and 60m primary photo and submits with exact evidence[0]', async () => {
  for (const accuracy of [0, 60]) {
    let submittedReq = null;
    const { gps } = makeGpsMock({ latitude: 10.7712, longitude: 106.7012, accuracy });
    const s = screen('app/(reporter)/report.tsx', { gps });
    s.h.login();
    s.h.api.submitReportReal = async (req, key) => {
      submittedReq = { req, key };
      return { report: { id: 'rep-ok-1', version: 'v1' }, etag: '"v1"' };
    };
    s.h.api.getOwnReportReal = async (id) => ({
      report: {
        id,
        evidence: submittedReq.req.evidence.map((e, i) => ({ id: `ev-${i}`, fileId: e.fileId, fileVersion: e.fileVersion })),
      },
      etag: '"v1"',
    });

    s.render();
    await s.flush();
    s.input('Mô tả hiện trạng', `Ổ gà chuẩn GPS ${accuracy}m`);
    await s.tap('add-photo');
    await s.flush();
    await capturePhoto(s, `file://cache/valid-${accuracy}.jpg`);
    await s.flush();

    await s.press('Gửi phản ánh');
    await s.flush();

    assert.ok(submittedReq, `accuracy ${accuracy}m must reach POST /api/v1/reports`);
    assert.equal(submittedReq.req.evidence[0].locationSource, 'CAPTURE');
    assert.equal(submittedReq.req.evidence[0].location.accuracyMeters, accuracy);
    s.unmount();
  }
});

test('P1-01 GREEN: report-supplement.tsx distinguishes M13 loading vs no-request voluntary mode and locks cleanly on 409 with single notice', async () => {
  const reportId = '89e9b452-1111-4111-8111-123456789abc';
  let resolveM13;
  const m13Promise = new Promise((r) => { resolveM13 = r; });

  const s = screen('app/(reporter)/report-supplement.tsx', {
    params: { reportId },
    api: {
      getOwnReportReal: async () => ({
        report: {
          id: reportId,
          description: 'Nứt tấm bê tông',
          createdAt: '2026-12-14T01:00:00Z',
          version: 'v1',
          routingStatus: 'UNASSIGNED',
          evidence: [],
          supplements: [],
          publicUpdates: [],
        },
        etag: '"v1"',
      }),
      getReporterProgressReal: async () => m13Promise,
    },
  });
  s.h.login();
  s.render();
  await s.flush();

  // While M13 is pending, screen stays in loading phase (not voluntary)
  assert.equal(s.nodes().filter((n) => n.props?.testID === 'w09-request-context').length, 0);
  assert.equal(s.nodes().filter((n) => n.props?.testID === 'm13-supplement-error').length, 0);

  // Resolve M13 with null supplementRequest -> voluntary mode, 0 W09 banners, 0 M13 errors
  resolveM13({ reportId, supplementRequest: null, completed: 0, total: 0, items: [], complete: false });
  await s.flush();

  assert.equal(s.nodes().filter((n) => n.props?.testID === 'w09-request-context').length, 0);
  assert.equal(s.nodes().filter((n) => n.props?.testID === 'm13-supplement-error').length, 0);

  // Simulate 409 after W08 dispatch -> locks submit and renders EXACTLY ONE supplement-dispatched-notice
  s.input('Nội dung bổ sung', 'Bổ sung sau điều phối');
  await capturePhoto(s, 'file://cache/supp-409.jpg');
  await s.flush();
  s.reporter.useReporterStore.getState().submitPendingDraft = async () => {
    throw { status: 409, code: 'already_dispatched' };
  };
  await s.press('Gửi bổ sung');
  await s.flush();

  const notices = s.nodes().filter((n) => n.props?.testID === 'supplement-dispatched-notice');
  assert.equal(notices.length, 1, 'exactly 1 supplement-dispatched-notice on 409');
  const submitBtn = s.nodes().find((n) => n.type === 'Button' && n.props?.title === 'Gửi bổ sung');
  assert.equal(submitBtn.props.disabled, true, 'submit button locked after 409');

  s.unmount();
});

test('Preview 390 alignment RED/GREEN: report.tsx renders Location+Map -> Evidence -> Description order and hides all API/technical codes', async () => {
  const s = screen('app/(reporter)/report.tsx');
  s.h.login();
  s.render();
  await s.flush();

  const nodes = s.nodes();
  const locIdx = nodes.findIndex((n) => n.props?.testID === 'reporter-location-section');
  const evIdx = nodes.findIndex((n) => n.props?.testID === 'reporter-evidence-section');
  const descIdx = nodes.findIndex((n) => n.props?.testID === 'description-section');

  assert.ok(locIdx >= 0, 'reporter-location-section must exist');
  assert.ok(evIdx >= 0, 'reporter-evidence-section must exist');
  assert.ok(descIdx >= 0, 'description-section must exist');
  assert.ok(locIdx < evIdx, 'Location+Map section MUST render before Evidence section (Preview 1970-2015)');
  assert.ok(evIdx < descIdx, 'Evidence section MUST render before Description section (Preview 1970-2015)');

  const visibleText = textOf(s);
  assert.match(visibleText, /Vị trí ảnh chính/, 'Location heading identifies the primary photo');
  assert.match(visibleText, /Bằng chứng hiện trường/, 'Evidence heading matches Preview 1983');
  assert.doesNotMatch(
    visibleText,
    /\b(M1[1-4]|M2[0-4]|W0[89]|W45|R4|R3|ETag|CAPTURE)\b|evidence\[0\]/,
    'report.tsx must not expose API/technical codes in user-facing text',
  );
  s.unmount();
});

test('Preview 390 alignment RED/GREEN: report-supplement.tsx and report-detail.tsx expose zero API/technical codes or raw UUID in user-facing text', async () => {
  const reportId = '89e9b452-1111-4111-8111-123456789abc';
  const techPattern = /\b(M1[1-4]|M2[0-4]|W0[89]|W45|R4|R3|ETag|CAPTURE)\b|\(409\)|\(412\)/;

  // 1) report-supplement.tsx with M13 failure
  const sErr = screen('app/(reporter)/report-supplement.tsx', {
    params: { reportId, supplementRequestId: 'req-1' },
    api: {
      getOwnReportReal: async () => ({
        report: { id: reportId, description: 'Ổ gà', createdAt: '2026-12-14T01:00:00Z', version: 'v1', routingStatus: 'UNASSIGNED', evidence: [], supplements: [], publicUpdates: [] },
        etag: '"v1"',
      }),
      getReporterProgressReal: async () => { throw { status: 503 }; },
    },
  });
  sErr.h.login();
  sErr.render();
  await sErr.flush();
  const errText = textOf(sErr);
  assert.doesNotMatch(errText, techPattern, 'report-supplement error UI must not leak M13/W09/status codes');
  assert.ok(!errText.includes(reportId), 'report-supplement must not leak raw UUID');
  sErr.unmount();

  // 2) report-detail.tsx with W09 + M13 loaded
  const sDet = screen('app/(reporter)/report-detail.tsx', {
    params: { reportId },
    modules: {
      '@tanstack/react-query': {
        useQuery: (cfg) => ({
          data: cfg.queryKey[0] === 'reporter-progress-m13'
            ? { reportId, supplementRequest: { requestId: 'req-1', reasonCode: 'UNCLEAR_PHOTO', message: 'Ảnh mờ' }, completed: 0, total: 0, items: [], complete: false }
            : { report: { id: reportId, description: 'Ổ gà', createdAt: '2026-12-14T01:00:00Z', version: 'v1', routingStatus: 'UNASSIGNED', evidence: [], supplements: [], publicUpdates: [] }, etag: '"v1"' },
          isPending: false, isError: false, isFetching: false, refetch: async () => {},
        }),
      },
      '../../src/components/Card': { Card: 'Card' },
      '../../src/api/authApi': { passwordSessionIdentity: () => 'actor-1:session-1' },
    },
  });
  sDet.h.login();
  sDet.render();
  const detText = textOf(sDet);
  assert.doesNotMatch(detText, techPattern, 'report-detail UI must not leak M12/M13/W09/W45 codes');
  assert.ok(!detText.includes(reportId), 'report-detail must not leak raw UUID');
  sDet.unmount();
});

// ===========================================================================
// P1 Reporter Home (RoadGuard-Reporter-Preview-390.html)
// ===========================================================================

test('P1 Reporter Home RED/GREEN: renders real progress overview, Supplement shortcut, evidence thumbnails (and honest empty state), per-report progress, and zero technical codes', async () => {
  const repSupp = {
    id: '11111111-1111-4111-8111-111111111111',
    description: 'Ổ gà mép phải đường ĐH.05',
    createdAt: '2026-12-14T08:15:00Z',
    version: 'v1',
    routingStatus: 'UNASSIGNED',
    evidence: [{ id: 'ev-1', fileId: 'f-1', fileVersion: 'fv-1', supplementId: null, capturedAt: '2026-12-14T08:14:00Z', locationSource: 'CAPTURE', location: { latitude: 10.74, longitude: 106.56, accuracyMeters: 15 } }],
    supplements: [],
    publicUpdates: [],
  };
  const repProg = {
    id: '22222222-2222-4222-8222-222222222222',
    description: 'Nứt dọc tấm bê tông gần cầu Bà Lát',
    createdAt: '2026-12-13T09:00:00Z',
    version: 'v2',
    routingStatus: 'ASSIGNED',
    evidence: [{ id: 'ev-2', fileId: 'f-2', fileVersion: 'fv-2', supplementId: null, capturedAt: '2026-12-13T08:59:00Z', locationSource: 'CAPTURE', location: { latitude: 10.741, longitude: 106.561, accuracyMeters: 12 } }],
    supplements: [],
    publicUpdates: [],
  };
  const repDone = {
    id: '33333333-3333-4333-8333-333333333333',
    description: 'Lún mối nối ngang Km03+100',
    createdAt: '2026-12-12T07:30:00Z',
    version: 'v3',
    routingStatus: 'ASSIGNED',
    evidence: [],
    supplements: [],
    publicUpdates: [],
  };

  const progressMap = {
    [repSupp.id]: {
      reportId: repSupp.id,
      publicStatus: 'PROCESSING',
      supplementRequest: { requestId: 'w09-home-1', reasonCode: 'UNCLEAR_PHOTO', message: 'Ảnh gốc bị mờ' },
      completed: 0,
      total: 0,
      items: [],
      complete: false,
    },
    [repProg.id]: {
      reportId: repProg.id,
      publicStatus: 'ACCEPTED',
      supplementRequest: null,
      completed: 1,
      total: 2,
      items: [
        { publicRef: 'Mục #1', status: 'COMPLETED' },
        { publicRef: 'Mục #2', status: 'IN_PROGRESS' },
      ],
      complete: false,
    },
    [repDone.id]: {
      reportId: repDone.id,
      publicStatus: 'REPAIRED',
      supplementRequest: null,
      completed: 2,
      total: 2,
      items: [
        { publicRef: 'Mục #1', status: 'COMPLETED' },
        { publicRef: 'Mục #2', status: 'COMPLETED' },
      ],
      complete: true,
    },
  };

  const query = {
    isPending: false,
    isError: false,
    isFetching: false,
    isFetchingNextPage: false,
    hasNextPage: false,
    refetch: async () => {},
    data: { pages: [{ items: [repSupp, repProg, repDone], nextCursor: null }] },
  };

  const s = screen('app/(reporter)/home.tsx', {
    modules: {
      '@tanstack/react-query': { useInfiniteQuery: () => query },
      '../../src/api/authApi': { passwordSessionIdentity: () => 'actor-1:session-1' },
      '../../src/api/reporterApi': {
        reporterReportsOptions: () => ({}),
        canShowReportPages: () => true,
        reportItemsFromPages: (pages) => (pages ?? []).flatMap((p) => p.items),
        getReporterProgressReal: async (id) => progressMap[id],
      },
      '../../src/components/Card': { Card: 'Card' },
      '../../src/components/SafeAreaScreen': { SafeAreaScreen: 'SafeAreaScreen', ProviderInsetScreens: 'ProviderInsetScreens' },
      '../../src/store/reporterRecovery': {
        listHistoricalReporterCommands: async () => [],
        openHistoricalReporterCommand: async () => ({ kind: 'create', isCurrent: () => true }),
      },
    },
  });
  s.h.login();
  s.render();
  await s.flush();

  // Supplement requests and public status are counted independently.
  const overview = s.nodes().find((n) => n.props?.testID === 'reporter-home-overview');
  assert.ok(overview, 'Home must render reporter-home-overview progress summary');
  assert.ok(s.nodes().some(n => n.props?.testID === 'reporter-home-overview-art'));
  const header = s.nodes().find(n => n.props?.header?.props?.rightAction?.props?.accessibilityLabel === 'Hồ sơ tài khoản');
  assert.ok(header?.props.header.props.subtitle);
  assert.ok(!s.nodes().some(n => n.props?.testID === 'reporter-home-terrain-hero'));
  const fullText = textOf(s);
  assert.match(fullText, /1\/3/, 'Overview must show real completed/total ratio 1/3');
  assert.match(fullText, /Cần bổ sung/, 'Overview must include Cần bổ sung counter');
  assert.match(fullText, /Đang xử lý/, 'Overview must include Đang xử lý counter');
  assert.match(fullText, /Hoàn tất/, 'Overview must include Hoàn tất counter');

  // 2) Lối tắt Bổ sung opens the single needing-supplement report directly with minimal IDs
  const suppShortcut = s.nodes().find((n) => n.props?.testID === 'reporter-action-supplement');
  assert.ok(suppShortcut, 'Home must render reporter-action-supplement shortcut');
  assert.notEqual(suppShortcut.props.disabled, true, 'Supplement shortcut must be enabled when 1 report needs supplement');
  await s.tap('reporter-action-supplement');
  assert.equal(s.nav.length, 1);
  assert.equal(s.nav[0].pathname, '/(reporter)/report-supplement');
  assert.equal(s.nav[0].params.reportId, repSupp.id);
  assert.equal(s.nav[0].params.supplementRequestId, 'w09-home-1');
  assert.equal('message' in s.nav[0].params, false, 'Must not pass free-text message in URL');

  // Each card hands its evidence to the shared thumbnail independently.
  const thumbnails = s.nodes().filter(n => n.type === 'ReporterReportThumbnail');
  assert.deepEqual(thumbnails.map(n => n.props.report.evidence[0]?.id), ['ev-1', 'ev-2', undefined]);
  assert.ok(thumbnails.every(n => n.props.scope === 'actor-1:session-1'));
  const thumb3Empty = s.nodes().find((n) => n.props?.testID === `reporter-home-thumb-empty-${repDone.id}`);
  assert.ok(thumb3Empty, 'Report 3 with no evidence must render honest empty thumbnail placeholder');

  // 4) Tiến độ từng phản ánh ngay trên danh sách ở Trang chủ
  assert.ok(s.nodes().find((n) => n.props?.testID === `reporter-home-progress-${repSupp.id}`), 'Report 1 progress row');
  assert.ok(s.nodes().find((n) => n.props?.testID === `reporter-home-progress-${repProg.id}`), 'Report 2 progress row');
  assert.ok(s.nodes().find((n) => n.props?.testID === `reporter-home-progress-${repDone.id}`), 'Report 3 progress row');
  assert.match(fullText, /Đã tiếp nhận/);
  assert.match(fullText, /Đã sửa xong/);
  assert.doesNotMatch(fullText, /[12]\/2 hoàn tất/);

  // 5) Zero API/technical codes or raw UUIDs in visible text
  const techPattern = /\b(M1[1-4]|M2[0-4]|W0[89]|W45|R4|R3|ETag|CAPTURE)\b/;
  assert.doesNotMatch(fullText, techPattern, 'Home UI must not leak API/technical codes');
  assert.ok(!fullText.includes(repSupp.id), 'Home UI must not leak raw report UUID');
  assert.ok(!fullText.includes(repProg.id), 'Home UI must not leak raw report UUID');

  s.unmount();
});

test('P1 Reporter Home RED/GREEN: Supplement shortcut opens filtered track list when multiple reports need supplement, and stays disabled with honest 0/0 when empty', async () => {
  const makeReport = (id, desc) => ({
    id,
    description: desc,
    createdAt: '2026-12-14T08:00:00Z',
    version: 'v1',
    routingStatus: 'UNASSIGNED',
    evidence: [],
    supplements: [],
    publicUpdates: [],
  });
  const r1 = makeReport('44444444-4444-4444-8444-444444444444', 'Ổ gà 1');
  const r2 = makeReport('55555555-5555-4555-8555-555555555555', 'Ổ gà 2');

  const query = {
    isPending: false,
    isError: false,
    isFetching: false,
    isFetchingNextPage: false,
    hasNextPage: false,
    refetch: async () => {},
    data: { pages: [{ items: [r1, r2], nextCursor: null }] },
  };

  const s = screen('app/(reporter)/home.tsx', {
    modules: {
      '@tanstack/react-query': { useInfiniteQuery: () => query },
      '../../src/api/authApi': { passwordSessionIdentity: () => 'actor-1:session-1' },
      '../../src/api/reporterApi': {
        reporterReportsOptions: () => ({}),
        canShowReportPages: () => true,
        reportItemsFromPages: (pages) => (pages ?? []).flatMap((p) => p.items),
        getReporterProgressReal: async (id) => ({
          reportId: id,
          supplementRequest: { requestId: `req-${id}`, reasonCode: 'MISSING_GPS', message: 'Thiếu GPS' },
          completed: 0,
          total: 0,
          items: [],
          complete: false,
        }),
      },
      '../../src/components/Card': { Card: 'Card' },
      '../../src/components/SafeAreaScreen': { SafeAreaScreen: 'SafeAreaScreen', ProviderInsetScreens: 'ProviderInsetScreens' },
      '../../src/store/reporterRecovery': {
        listHistoricalReporterCommands: async () => [],
        openHistoricalReporterCommand: async () => ({ kind: 'create', isCurrent: () => true }),
      },
    },
  });
  s.h.login();
  s.render();
  await s.flush();

  await s.tap('reporter-action-supplement');
  assert.equal(s.nav.length, 1);
  assert.equal(s.nav[0].pathname, '/(reporter)/track');
  assert.equal(s.nav[0].params.filter, 'supplement');
  s.unmount();

  // Empty reports case -> honest 0/0, supplement shortcut disabled
  const emptyQuery = { ...query, data: { pages: [{ items: [], nextCursor: null }] } };
  const sEmpty = screen('app/(reporter)/home.tsx', {
    modules: {
      '@tanstack/react-query': { useInfiniteQuery: () => emptyQuery },
      '../../src/api/authApi': { passwordSessionIdentity: () => 'actor-1:session-1' },
      '../../src/api/reporterApi': {
        reporterReportsOptions: () => ({}),
        canShowReportPages: () => true,
        reportItemsFromPages: () => [],
        getReporterProgressReal: async () => { throw new Error('must not call M13 when 0 reports'); },
      },
      '../../src/components/Card': { Card: 'Card' },
      '../../src/components/SafeAreaScreen': { SafeAreaScreen: 'SafeAreaScreen', ProviderInsetScreens: 'ProviderInsetScreens' },
      '../../src/store/reporterRecovery': {
        listHistoricalReporterCommands: async () => [],
        openHistoricalReporterCommand: async () => ({ kind: 'create', isCurrent: () => true }),
      },
    },
  });
  sEmpty.h.login();
  sEmpty.render();
  await sEmpty.flush();
  const emptyBtn = sEmpty.nodes().find((n) => n.props?.testID === 'reporter-action-supplement');
  assert.ok(emptyBtn, 'Supplement shortcut still renders when empty');
  assert.equal(emptyBtn.props.disabled, true, 'Supplement shortcut disabled when 0 reports need supplement');
  assert.match(textOf(sEmpty), /0\/0/, 'Honest 0/0 overview when user has 0 reports');
  sEmpty.unmount();
});

// ===========================================================================
// P1 Real SQLite E2E: Create (M11) + Supplement (M14) on the SAME report
// without disabling LOCAL_STORAGE_PROTECTION_UNAVAILABLE fail-closed guard
// ===========================================================================

function reporterProgressListScreen(file, options = {}) {
  const reports = Array.from({ length: options.count ?? 1 }, (_, index) => ({
    id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    description: `Vết nứt mặt đường ${index + 1}`,
    createdAt: '2026-12-14T08:00:00Z',
    version: 'v1',
    routingStatus: 'UNASSIGNED',
    evidence: [],
    supplements: [],
    publicUpdates: [],
  }));
  const emptyProgress = (id) => ({ reportId: id, supplementRequest: null, completed: 0, total: 0, items: [], complete: false });
  const progress = new Map(reports.map(({ id }) => [id, emptyProgress(id)]));
  const requestSupplement = (id) => progress.set(id, {
    ...emptyProgress(id),
    supplementRequest: { requestId: 'request-verified', reasonCode: 'UNCLEAR_PHOTO', message: 'Ảnh đầu bị mờ' },
  });
  const query = {
    isPending: false,
    isError: false,
    isFetching: false,
    isFetchingNextPage: false,
    hasNextPage: options.hasNextPage ?? false,
    refetch: async () => {},
    data: { pages: [{ items: reports.slice(0, 20) }, { items: reports.slice(20) }] },
  };
  const s = screen(`app/(reporter)/${file}.tsx`, {
    params: { filter: options.filter },
    modules: {
      '@tanstack/react-query': { useInfiniteQuery: ({ search }) => search ? {
        ...query,
        hasNextPage: false,
        data: { pages: [{ items: reports.filter(report => report.id === search) }] },
      } : query },
      '../../src/api/authApi': { passwordSessionIdentity: () => 'reporter:session' },
      '../../src/api/reporterApi': {
        reporterReportsOptions: (_scope, search) => ({ search }),
        canShowReportPages: () => true,
        reportItemsFromPages: (pages) => pages.flatMap((page) => page.items),
        getReporterProgressReal: async (id) => {
          if (!progress.has(id)) throw new Error('503');
          return progress.get(id);
        },
      },
      '../../src/components/Card': { Card: 'Card' },
      '../../src/components/EmptyState': { EmptyState: 'EmptyState' },
      '../../src/components/SafeAreaScreen': { SafeAreaScreen: 'SafeAreaScreen', ProviderInsetScreens: 'ProviderInsetScreens' },
      '../../src/store/reporterRecovery': {
        listHistoricalReporterCommands: async () => [],
      },
    },
  });
  s.h.login();
  return { s, reports, progress, requestSupplement };
}

test('Đợt 06 labels on Home and Track keep supplement action separate from public status', async () => {
  for (const file of ['home', 'track']) {
    const { s, reports, requestSupplement } = reporterProgressListScreen(file, { count: 3 });
    reports[0].publicStatus = 'ACCEPTED';
    reports[1].publicStatus = 'REPAIRED';
    reports[2].publicStatus = 'REJECTED';
    requestSupplement(reports[0].id);
    s.render();
    await s.flush();
    assert.match(textOf(s), /Đã tiếp nhận/);
    assert.match(textOf(s), /Đã sửa xong/);
    assert.match(textOf(s), /Bị từ chối/);
    assert.match(textOf(s), /Cần bổ sung/);
    assert.doesNotMatch(textOf(s), /Chưa phân tuyến/);
    s.unmount();
  }
});

test('Reporter Home shows unknown totals when only legacy counts or another report status are available', async () => {
  const { s, reports: [first, second], progress, requestSupplement } = reporterProgressListScreen('home', { count: 2 });
  requestSupplement(first.id);
  progress.set(first.id, { ...progress.get(first.id), completed: 1, total: 1, complete: true });
  progress.set(second.id, { reportId: first.id, publicStatus: 'REPAIRED' });
  s.render();
  await s.flush();
  assert.match(textOf(s), /Chưa tải được tiến độ của một số phản ánh/);
  assert.doesNotMatch(textOf(s), /Đã sửa xong/);

  progress.set(second.id, { reportId: second.id, completed: 0, total: 0, items: [], complete: false });
  await s.nodes().find(n => n.props?.accessibilityLabel === 'Làm mới phản ánh').props.onPress();
  await s.flush();
  assert.match(textOf(s), /Chưa xác định trạng thái của một số phản ánh/);
  assert.doesNotMatch(textOf(s), /\d\/2 đã hoàn tất|Đã sửa xong/);
  assert.equal(s.nodes().find(n => n.props?.testID === 'reporter-stat-completed').props.accessibilityLabel, 'Hoàn tất: chưa xác định');
  assert.equal(s.nodes().find(n => n.props?.testID === 'reporter-stat-supplement').props.accessibilityLabel, 'Cần bổ sung: 1');
  s.unmount();
});

test('Đợt 06 detail offers only the current report after-photo', async () => {
  const reportId = 'a420db51-84d4-402a-ae94-bffced41528b';
  const photoId = 'a1111111-1111-4111-8111-111111111111';
  const stalePhotoId = 'b1111111-1111-4111-8111-111111111111';
  const report = {
    id: reportId, publicStatus: 'REPAIRED', afterPhotoIds: [photoId], createdAt: '2026-12-14T01:00:00Z',
    routingStatus: 'ASSIGNED', evidence: [], supplements: [], publicUpdates: [],
  };
  const s = screen('app/(reporter)/report-detail.tsx', {
    params: { reportId },
    modules: {
      '@tanstack/react-query': { useQuery: ({ queryKey }) => ({
        data: queryKey[0] === 'reporter-progress-m13'
          ? { reportId, items: [], supplementRequest: null, afterPhotoIds: [stalePhotoId] }
          : { report, etag: '"v1"' },
        refetch: async () => {},
      }) },
      '../../src/components/Card': { Card: 'Card' },
      '../../src/api/authApi': { passwordSessionIdentity: () => 'actor-1:session-1' },
    },
  });
  s.h.login();
  s.render();
  await s.flush();
  assert.match(textOf(s), /Đã sửa xong/);
  assert.match(textOf(s), /Ảnh hoàn công \(1\)/);
  assert.doesNotMatch(textOf(s), /Bổ sung thông tin/);
  const previews = s.nodes().filter(node => node.props?.afterPhoto);
  assert.deepEqual(previews.map(({ props }) => [props.reportId, props.evidenceId, props.scope]),
    [[reportId, photoId, 'actor-1:session-1']]);
  s.unmount();
});

test('Home refresh checks for new and resolved supplement requests when report IDs are unchanged', async () => {
  const { s, reports: [report], progress, requestSupplement } = reporterProgressListScreen('home');
  s.render();
  await s.flush();
  assert.equal(s.nodes().find(n => n.props?.testID === 'reporter-action-supplement').props.disabled, true);
  const noRequest = progress.get(report.id);
  const refresh = () => s.nodes().find(n => n.props?.accessibilityLabel === 'Làm mới phản ánh').props.onPress();

  requestSupplement(report.id);
  await refresh();
  await s.flush();
  assert.equal(s.nodes().find(n => n.props?.testID === 'reporter-action-supplement').props.disabled, false);
  await s.tap('reporter-action-supplement');
  assert.equal(s.nav.at(-1).params.reportId, report.id);

  progress.set(report.id, noRequest);
  await refresh();
  await s.flush();
  assert.equal(s.nodes().find(n => n.props?.testID === 'reporter-action-supplement').props.disabled, true);
  s.unmount();
});

test('Track supplement filter shows a request from the second page and opens that report by ID', async () => {
  const { s, reports, requestSupplement } = reporterProgressListScreen('track', { count: 21, filter: 'supplement' });
  requestSupplement(reports[20].id);
  s.render();
  await s.flush();
  assert.match(textOf(s), /Vết nứt mặt đường 21/);
  const rows = s.nodes().filter(n => n.type === 'AnimatedPressable');
  assert.equal(rows.length, 1);
  rows[0].props.onPress();
  assert.equal(s.nav.at(-1).params.reportId, reports[20].id);
  s.unmount();
});

test('Track shows only the committed server search results and restores pagination when cleared', async () => {
  const { s, reports } = reporterProgressListScreen('track', { count: 3, hasNextPage: true });
  s.render();
  await s.flush();
  const search = () => s.nodes().find(n => n.type === 'TextInput' && n.props.accessibilityLabel === 'Nhập đúng mã phản ánh hoặc UUID');
  search().props.onChangeText(reports[1].id);
  s.render();
  assert.match(textOf(s), /Đang tìm phản ánh/);
  assert.doesNotMatch(textOf(s), /Vết nứt mặt đường/);
  assert.ok(!s.nodes().some(n => n.props?.title === 'Tải thêm phản ánh'));
  await new Promise(resolve => setTimeout(resolve, 350));
  s.render();
  assert.match(textOf(s), /Vết nứt mặt đường 2/);
  assert.doesNotMatch(textOf(s), /Vết nứt mặt đường [13]/);
  s.nodes().find(n => n.props?.accessibilityLabel === 'Xóa tìm kiếm').props.onPress();
  s.render();
  assert.equal(search().props.value, '');
  assert.match(textOf(s), /Vết nứt mặt đường 1/);
  assert.ok(s.nodes().some(n => n.props?.title === 'Tải thêm phản ánh'));
  s.unmount();
});

test('Home displays unavailable progress and withholds full-account totals when the list is incomplete', async () => {
  const { s, reports: [report], progress } = reporterProgressListScreen('home', { hasNextPage: true });
  progress.delete(report.id);
  s.render();
  await s.flush();
  assert.match(textOf(s), /Chưa tải được tiến độ/);
  assert.doesNotMatch(textOf(s), /0\/1|Chưa có yêu cầu bổ sung/);
  const shortcut = s.nodes().find(n => n.props?.testID === 'reporter-action-supplement');
  assert.equal(shortcut.props.disabled, false);
  await s.tap('reporter-action-supplement');
  assert.equal(s.nav.at(-1).params.filter, 'supplement');
  s.unmount();
});

test('Home puts the overview before quick actions and provides a visible link from recent reports', async () => {
  const { s } = reporterProgressListScreen('home');
  s.render();
  await s.flush();
  const nodes = s.nodes();
  const overview = nodes.findIndex(n => n.props?.testID === 'reporter-home-overview');
  const create = nodes.findIndex(n => n.props?.testID === 'reporter-action-report');
  assert.ok(overview >= 0 && create > overview);
  const seeAll = nodes.find(n => n.props?.accessibilityLabel === 'Xem tất cả phản ánh');
  assert.ok(seeAll);
  seeAll.props.onPress();
  assert.equal(s.nav.at(-1), '/(reporter)/track');
  s.unmount();
});

function createRealSqliteExpoAdapter(dbFilePath) {
  const native = new DatabaseSync(dbFilePath);
  const adapter = {
    databasePath: dbFilePath,
    execSync: (sql) => native.exec(sql),
    getFirstSync: (sql, ...args) => native.prepare(sql).get(...args) ?? null,
    getAllSync: (sql, ...args) => native.prepare(sql).all(...args),
    closeSync: () => native.close(),
    execAsync: async (sql) => { native.exec(sql); },
    getFirstAsync: async (sql, ...args) => native.prepare(sql).get(...args) ?? null,
    getAllAsync: async (sql, ...args) => native.prepare(sql).all(...args),
    runAsync: async (sql, ...args) => native.prepare(sql).run(...args),
    closeAsync: async () => { native.close(); },
    withExclusiveTransactionAsync: async (task) => {
      native.exec('BEGIN');
      try {
        await task(adapter);
        native.exec('COMMIT');
      } catch (err) {
        native.exec('ROLLBACK');
        throw err;
      }
    },
  };
  return { native, adapter };
}

test('P1 Real SQLite E2E: M11 create + M14 supplement on the SAME report with real node:sqlite while LOCAL_STORAGE_PROTECTION_UNAVAILABLE remains fail-closed', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rg-reporter-sqlite-'));
  const dbPath = path.join(tmpDir, 'roadguard.test.db');
  const probePath = path.join(tmpDir, 'probe.db');
  let nativeDb = null;

  try {
    // 1) Prove data protection is NOT disabled: openProtectedDatabase fails closed when allowPlaintext=false and SQLCipher is absent
    const hGuard = harness();
    const { openProtectedDatabase } = hGuard.load('src/offline/encryptedDatabase.ts');
    assert.throws(
      () => openProtectedDatabase({
        allowPlaintext: false,
        open: () => createRealSqliteExpoAdapter(probePath).adapter,
        exists: () => false,
        read: () => null,
        save: () => {},
        randomHex: () => 'a'.repeat(64),
      }),
      /LOCAL_STORAGE_PROTECTION_UNAVAILABLE/,
      'Unsupported storage without SQLCipher MUST fail closed with LOCAL_STORAGE_PROTECTION_UNAVAILABLE',
    );

    // 2) Run real node:sqlite backed by real src/offline/database.ts DDL & draft helpers
    const { native, adapter } = createRealSqliteExpoAdapter(dbPath);
    nativeDb = native;

    const hDbLoader = harness({
      modules: {
        'expo-sqlite': {
          openDatabaseSync: () => adapter,
          defaultDatabaseDirectory: tmpDir,
        },
        'expo-secure-store': {
          getItem: () => null,
          setItem: () => {},
          WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
        },
        'expo-constants': {
          __esModule: true,
          default: { executionEnvironment: 'storeClient' },
          ExecutionEnvironment: { StoreClient: 'storeClient' },
        },
        'expo-file-system': {
          File: class {
            constructor(...parts) { this.uri = parts.join('/'); }
            get exists() { return fs.existsSync(this.uri.replace(/^file:\/\//, '')); }
          },
        },
      },
    });
    const realDatabaseModule = hDbLoader.load('src/offline/database.ts');

    const reportId = '89e9b452-9999-4999-8999-123456789abc';
    let uploadSeq = 0;
    const serverState = {
      reports: new Map(),
      m11Calls: [],
      m14Calls: [],
    };

    const apiOverrides = {
      submitReportReal: async (req, key) => {
        serverState.m11Calls.push({ req, key });
        const created = {
          id: reportId,
          description: req.description,
          createdAt: '2026-12-14T09:00:00Z',
          version: 'v1',
          routingStatus: 'UNASSIGNED',
          evidence: req.evidence.map((e, idx) => ({
            id: `ev-orig-${idx}`,
            fileId: e.fileId,
            fileVersion: e.fileVersion,
            supplementId: null,
            capturedAt: e.capturedAt,
            locationSource: e.locationSource,
            location: e.location,
          })),
          supplements: [],
          publicUpdates: [],
        };
        serverState.reports.set(reportId, created);
        return { report: { id: reportId, description: created.description, createdAt: created.createdAt, version: 'v1', evidenceIds: created.evidence.map((e) => e.id) }, etag: '"v1"' };
      },
      getOwnReportReal: async (id) => {
        const r = serverState.reports.get(id);
        if (!r) throw { status: 404 };
        return { report: r, etag: `"${r.version}"` };
      },
      submitReportSupplementReal: async (id, req, key, ifMatch) => {
        serverState.m14Calls.push({ id, req, key, ifMatch });
        const existing = serverState.reports.get(id);
        assert.equal(ifMatch, `"${existing.version}"`, 'M14 must send matching strong ETag from M12');
        const suppId = 'supp-1';
        const updated = {
          ...existing,
          version: 'v2',
          evidence: [
            ...existing.evidence,
            ...req.evidence.map((e, idx) => ({
              id: `ev-supp-${idx}`,
              fileId: e.fileId,
              fileVersion: e.fileVersion,
              supplementId: suppId,
              capturedAt: e.capturedAt,
              locationSource: e.locationSource,
              location: e.location,
            })),
          ],
          supplements: [...existing.supplements, { id: suppId, description: req.description, createdAt: '2026-12-14T09:05:00Z' }],
        };
        serverState.reports.set(id, updated);
        return { report: updated, etag: '"v2"' };
      },
      getReporterProgressReal: async (id) => ({
        reportId: id,
        supplementRequest: { requestId: 'w09-e2e-1', reasonCode: 'UNCLEAR_PHOTO', message: 'Chụp lại rõ mốc tuyến' },
        completed: 0,
        total: 0,
        items: [],
        complete: false,
      }),
    };

    const mediaRuntime = require('./helpers/reporter-media.cjs').mediaRuntime({ autoSources: true });
    const localMediaMod = mediaRuntime.load();

    const makeSqliteStoreFactories = () => {
      let scopedHarness = null;
      const getScopedHarness = (react) => {
        if (!scopedHarness) {
          scopedHarness = harness({
            db: adapter,
            modules: {
              react,
              '../offline/database': realDatabaseModule,
              'expo-file-system': {
                File: class {
                  constructor(uri) { this.uri = uri; }
                  async arrayBuffer() { return (mediaRuntime.files.get(this.uri) ?? Uint8Array.from([1, 2, 3])).buffer; }
                },
              },
            },
          });
          const uploadedMetaByFileId = new Map();
          scopedHarness.transport.createSession = async (body) => {
            uploadSeq++;
            const fileId = `file-${uploadSeq}`;
            uploadedMetaByFileId.set(fileId, {
              checksumSha256: body.checksumSha256,
              sizeBytes: body.sizeBytes,
              version: `fv-${uploadSeq}`,
            });
            return { id: `sess-${uploadSeq}`, fileId, status: 'UPLOADING', version: 'v1', partSizeBytes: 1024 * 1024 };
          };
          scopedHarness.transport.getFileMetadata = async (fileId) => {
            const targetId = fileId ?? `file-${uploadSeq}`;
            const meta = uploadedMetaByFileId.get(targetId);
            return {
              id: targetId,
              status: 'VERIFIED',
              version: meta?.version ?? `fv-${uploadSeq}`,
              checksumSha256: meta?.checksumSha256 ?? require('node:crypto').createHash('sha256').update(Buffer.from([1, 2, 3])).digest('hex'),
              sizeBytes: meta?.sizeBytes ?? 3,
            };
          };
          Object.assign(scopedHarness.api, apiOverrides);
          scopedHarness.login();
        }
        return scopedHarness;
      };
      return {
        '../../src/store/reporter': ({ react }) => getScopedHarness(react).load('src/store/reporter.ts'),
        '../../src/store/uploads': ({ react }) => getScopedHarness(react).load('src/store/uploads.ts'),
      };
    };

    // --- STEP 1: Create report (M11) via report.tsx using real SQLite ---
    const { gps: gpsCreate } = makeGpsMock({ latitude: 10.7401, longitude: 106.5675, accuracy: 18 });
    const sCreate = screen('app/(reporter)/report.tsx', {
      gps: gpsCreate,
      api: apiOverrides,
      modules: { '../../src/api/reporterLocalMedia': localMediaMod },
      moduleFactories: makeSqliteStoreFactories(),
    });
    sCreate.h.login();
    sCreate.render();
    await sCreate.flush();
    sCreate.input('Mô tả hiện trạng', 'Ổ gà sâu mặt đường BTXM Km01+850');
    await sCreate.tap('add-photo');
    await sCreate.flush();
    await capturePhoto(sCreate, 'file://cache/e2e-create.jpg');
    await sCreate.flush();
    await sCreate.press('Gửi phản ánh');
    await sCreate.flush();
    sCreate.unmount();

    assert.equal(serverState.m11Calls.length, 1, 'M11 POST /reports called once');
    assert.equal(serverState.m11Calls[0].req.evidence[0].locationSource, 'CAPTURE');
    assert.equal(serverState.m11Calls[0].req.evidence[0].location.accuracyMeters, 18);

    const ledgerAfterCreate = native.prepare('SELECT id, file_id, verified_version FROM upload_ledger').all();
    assert.equal(ledgerAfterCreate.length, 1, 'Real SQLite upload_ledger has 1 row after M11');
    const draftsAfterCreate = native.prepare('SELECT id, kind, payload FROM local_draft WHERE kind = ?').all('reporter_pending_v1');
    assert.ok(
      draftsAfterCreate.some((row) => {
        const p = JSON.parse(row.payload);
        return p.retired === true && p.resultReportId === reportId && !p.targetReportId;
      }),
      'Real SQLite local_draft archived retired M11 create command',
    );

    // --- STEP 2: Supplement SAME report (M14) via report-supplement.tsx using real SQLite ---
    const { gps: gpsSupp } = makeGpsMock({ latitude: 10.7402, longitude: 106.5676, accuracy: 12 });
    const sSupp = screen('app/(reporter)/report-supplement.tsx', {
      gps: gpsSupp,
      api: apiOverrides,
      params: { reportId, supplementRequestId: 'w09-e2e-1' },
      modules: { '../../src/api/reporterLocalMedia': localMediaMod },
      moduleFactories: makeSqliteStoreFactories(),
    });
    sSupp.h.login();
    sSupp.render();
    await sSupp.flush();
    assert.equal(sSupp.nodes().filter((n) => n.props?.testID === 'w09-request-context').length, 1, 'W09 context loaded once');
    sSupp.input('Nội dung bổ sung', 'Ảnh góc rộng rõ mốc Km01+850');
    await sSupp.tap('add-photo');
    await sSupp.flush();
    await capturePhoto(sSupp, 'file://cache/e2e-supplement.jpg');
    await sSupp.flush();
    await sSupp.press('Gửi bổ sung');
    await sSupp.flush();
    sSupp.unmount();

    assert.equal(serverState.m14Calls.length, 1, 'M14 POST /reports/{reportId}/supplements called once');
    assert.equal(serverState.m14Calls[0].id, reportId, 'M14 targets the EXACT SAME reportId');
    assert.equal(serverState.m14Calls[0].ifMatch, '"v1"', 'M14 sends strong If-Match from M12');
    assert.equal(serverState.m14Calls[0].req.evidence[0].locationSource, 'CAPTURE');
    assert.equal(serverState.m14Calls[0].req.evidence[0].location.accuracyMeters, 12);
    assert.notEqual(
      serverState.m14Calls[0].req.evidence[0].fileId,
      serverState.m11Calls[0].req.evidence[0].fileId,
      'M14 uses a fresh uploaded fileId',
    );

    const ledgerAfterSupp = native.prepare('SELECT id, file_id, verified_version FROM upload_ledger').all();
    assert.equal(ledgerAfterSupp.length, 2, 'Real SQLite upload_ledger has 2 distinct rows after M11 + M14');
    const draftsAfterSupp = native.prepare('SELECT id, kind, payload FROM local_draft WHERE kind = ?').all('reporter_pending_v1');
    assert.ok(
      draftsAfterSupp.some((row) => {
        const p = JSON.parse(row.payload);
        return p.retired === true && p.targetReportId === reportId && p.resultReportId === reportId;
      }),
      'Real SQLite local_draft archived retired M14 supplement command for the same reportId',
    );
  } finally {
    try { nativeDb?.close(); } catch { /* ignore */ }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('R4 Reporter never claims the draft was saved when protected storage is unavailable', async () => {
  const s = screen('app/(reporter)/home.tsx', {
    modules: {
      '@tanstack/react-query': { useInfiniteQuery: () => ({ data: { pages: [] }, hasNextPage: false, refetch: async () => {} }) },
      '../../src/api/authApi': { passwordSessionIdentity: () => 'actor-1:session-1' },
      '../../src/api/reporterApi': {
        reporterReportsOptions: () => ({}), canShowReportPages: () => true, reportItemsFromPages: () => [],
      },
      '../../src/components/Card': { Card: 'Card' },
      '../../src/components/SafeAreaScreen': { SafeAreaScreen: 'SafeAreaScreen', ProviderInsetScreens: 'ProviderInsetScreens' },
      '../../src/store/reporterRecovery': {
        listHistoricalReporterCommands: async () => { throw Error('LOCAL_STORAGE_PROTECTION_UNAVAILABLE'); },
      },
    },
  });
  s.h.login();
  s.render();
  await s.flush();
  assert.match(textOf(s), /kho lưu trữ bảo mật/);
  assert.doesNotMatch(textOf(s), /vẫn được giữ|LOCAL_STORAGE/);
  s.unmount();
});

// ===========================================================================
// R07: Reporter Track search-empty vs filter-empty vs account-empty states
// ===========================================================================

test('R07 RED/GREEN: Track distinguishes pending search, PM13 server search-empty, filter-empty, account-empty, loading, error, and unauthenticated states', async () => {
  const sampleReport = {
    id: '90000000-0000-4000-8000-000000000001',
    reportCode: 'PA-2026-0001',
    description: 'Ổ gà sâu trên tuyến ĐH.05',
    createdAt: '2026-12-14T08:00:00Z',
    version: 'v1',
    routingStatus: 'ASSIGNED',
    publicStatus: 'PROCESSING',
    evidence: [],
    supplements: [],
    publicUpdates: [],
  };

  let queryState = {
    isPending: false,
    isError: false,
    isFetching: false,
    isFetchingNextPage: false,
    hasNextPage: false,
    refetch: async () => {},
  };
  let itemsBySearch = new Map([
    ['', [sampleReport]],
    ['khong-ton-tai', []],
  ]);
  const observedSearchArgs = [];

  const s = screen('app/(reporter)/track.tsx', {
    modules: {
      '@tanstack/react-query': {
        useInfiniteQuery: (cfg) => {
          const searchArg = cfg.search ?? '';
          observedSearchArgs.push(searchArg);
          const items = itemsBySearch.get(searchArg) ?? [];
          return {
            ...queryState,
            data: queryState.isPending || queryState.isError ? undefined : { pages: [{ items, nextCursor: null }] },
          };
        },
      },
      '../../src/api/authApi': { passwordSessionIdentity: () => 'reporter:session' },
      '../../src/api/reporterApi': {
        reporterReportsOptions: (_scope, search = '') => ({ queryKey: ['reporter-reports', _scope, search], search }),
        canShowReportPages: (q) => !q.isError,
        reportItemsFromPages: (pages) => (pages ?? []).flatMap((p) => p.items),
        getReporterProgressReal: async (id) => ({
          reportId: id,
          publicStatus: 'PROCESSING',
          supplementRequest: null,
          completed: 0,
          total: 1,
          items: [{ publicRef: 'M1', status: 'IN_PROGRESS' }],
          complete: false,
        }),
      },
      '../../src/components/Card': { Card: 'Card' },
      '../../src/components/EmptyState': { EmptyState: 'EmptyState' },
    },
  });

  const findEmptyStates = () => s.nodes().filter((n) => n.type === 'EmptyState');
  const findSearchInput = () => s.nodes().find((n) => n.type === 'TextInput' && n.props.accessibilityLabel === 'Nhập đúng mã phản ánh hoặc UUID');

  // 1) Initial authenticated state with 1 report
  s.h.login();
  s.render();
  await s.flush();
  assert.equal(findEmptyStates().length, 0);
  assert.match(textOf(s), /Ổ gà sâu trên tuyến ĐH\.05/);

  // 2) The old query is hidden while the new search waits for debounce.
  findSearchInput().props.onChangeText('khong-ton-tai');
  s.render();
  await s.flush();
  let empties = findEmptyStates();
  assert.equal(empties.length, 0);
  assert.match(textOf(s), /Đang tìm phản ánh/);
  assert.doesNotMatch(textOf(s), /Ổ gà sâu trên tuyến/);

  // 3) PM13 server search returns 0 results (after 300ms debounce -> reports.length === 0)
  await new Promise((resolve) => setTimeout(resolve, 350));
  s.render();
  await s.flush();
  assert.ok(observedSearchArgs.includes('khong-ton-tai'), 'debouncedSearch must reach reporterReportsOptions');
  empties = findEmptyStates();
  assert.equal(empties.length, 1, 'server search-empty must render exactly 1 EmptyState');
  assert.notEqual(empties[0].props.title, 'Chưa có phản ánh nào', 'server search-empty must never show account-empty title');
  assert.notEqual(empties[0].props.message, 'Bạn chưa gửi phản ánh nào bằng email này.', 'server search-empty must never show account-empty message');
  assert.equal(empties[0].props.title, 'Không tìm thấy phản ánh phù hợp');
  assert.equal(empties[0].props.actionLabel, 'Xóa tìm kiếm');

  // Clearing search directly via EmptyState CTA resets search & debouncedSearch and restores items
  empties[0].props.onAction();
  s.render();
  await s.flush();
  assert.equal(findSearchInput().props.value, '');
  assert.equal(findEmptyStates().length, 0);
  assert.match(textOf(s), /Ổ gà sâu trên tuyến ĐH\.05/);

  // 4) Switching filter while server search returned 0 results still works cleanly and never shows account-empty
  findSearchInput().props.onChangeText('khong-ton-tai');
  s.render();
  await new Promise((resolve) => setTimeout(resolve, 350));
  s.render();
  await s.flush();
  await s.tap('reporter-track-filter-completed');
  await s.flush();
  empties = findEmptyStates();
  assert.equal(empties.length, 1, 'combined search+filter empty must render 1 EmptyState');
  assert.notEqual(empties[0].props.message, 'Bạn chưa gửi phản ánh nào bằng email này.');
  assert.equal(empties[0].props.title, 'Không tìm thấy phản ánh phù hợp');
  assert.equal(empties[0].props.actionLabel, 'Xem tất cả phản ánh');

  // Clearing via combined empty-state CTA resets both search and filter and restores the report
  empties[0].props.onAction();
  s.render();
  await s.flush();
  assert.equal(findSearchInput().props.value, '');
  assert.equal(findEmptyStates().length, 0);
  assert.match(textOf(s), /Ổ gà sâu trên tuyến ĐH\.05/);

  // 5) Status filter alone returns 0 results (completed filter when only PROCESSING report exists)
  await s.tap('reporter-track-filter-completed');
  await s.flush();
  empties = findEmptyStates();
  assert.equal(empties.length, 1, 'filter-empty must render 1 EmptyState');
  assert.equal(empties[0].props.title, 'Không có phản ánh phù hợp');
  assert.notEqual(empties[0].props.message, 'Bạn chưa gửi phản ánh nào bằng email này.');
  assert.equal(empties[0].props.actionLabel, 'Xem tất cả phản ánh');

  // Resetting filter restores the report
  empties[0].props.onAction();
  s.render();
  await s.flush();
  assert.equal(findEmptyStates().length, 0);
  assert.match(textOf(s), /Ổ gà sâu trên tuyến ĐH\.05/);

  // 6) Account truly has no reports (!hasActiveSearch && !hasActiveFilter && reports.length === 0)
  itemsBySearch = new Map([['', []]]);
  s.render();
  await s.flush();
  empties = findEmptyStates();
  assert.equal(empties.length, 1, 'account-empty must render 1 EmptyState');
  assert.equal(empties[0].props.title, 'Chưa có phản ánh nào');
  assert.equal(empties[0].props.message, 'Bạn chưa gửi phản ánh nào bằng email này.');
  assert.equal(empties[0].props.actionLabel, 'Gửi phản ánh mới');

  // 7) Loading state stays intact (no EmptyState)
  queryState = { ...queryState, isPending: true, isError: false };
  s.render();
  await s.flush();
  assert.equal(findEmptyStates().length, 0);
  assert.match(textOf(s), /Đang tải phản ánh/);

  // 8) Error state stays intact (no EmptyState)
  queryState = { ...queryState, isPending: false, isError: true };
  s.render();
  await s.flush();
  assert.equal(findEmptyStates().length, 0);
  assert.match(textOf(s), /Không tải được danh sách phản ánh/);

  // 9) Unauthenticated state stays intact (no EmptyState)
  queryState = { ...queryState, isPending: false, isError: false };
  s.h.logout();
  s.render();
  await s.flush();
  assert.equal(findEmptyStates().length, 0);
  assert.match(textOf(s), /Vui lòng đăng nhập để xem phản ánh của bạn/);

  s.unmount();
});

// ===========================================================================
// CP02B: Reporter Track session isolation for debounced search
// ===========================================================================

test('CP02B RED/GREEN: Track isolates debounced search across account switch (pending timer & active debouncedSearch) and logout+login, while keeping clear & debounce working', async () => {
  const reportA = {
    id: '91000000-0000-4000-8000-000000000001',
    reportCode: 'PA-A-0001',
    description: 'Phản ánh của tài khoản A',
    createdAt: '2026-12-14T08:00:00Z',
    version: 'v1',
    routingStatus: 'ASSIGNED',
    publicStatus: 'PROCESSING',
    evidence: [],
    supplements: [],
    publicUpdates: [],
  };
  const reportB = {
    id: '92000000-0000-4000-8000-000000000002',
    reportCode: 'PA-B-0002',
    description: 'Phản ánh của tài khoản B',
    createdAt: '2026-12-14T09:00:00Z',
    version: 'v1',
    routingStatus: 'ASSIGNED',
    publicStatus: 'PROCESSING',
    evidence: [],
    supplements: [],
    publicUpdates: [],
  };

  let nextTimerId = 1;
  const activeTimers = new Map();
  const timers = {
    setTimeout: (fn, delay) => {
      const id = nextTimerId++;
      activeTimers.set(id, { fn, delay });
      return id;
    },
    clearTimeout: (id) => {
      activeTimers.delete(id);
    },
  };
  const flushTimers = () => {
    const entries = [...activeTimers.entries()];
    activeTimers.clear();
    for (const [, entry] of entries) {
      entry.fn();
    }
  };

  const queryCalls = [];
  const itemsByScopeAndSearch = (scope, search) => {
    if (scope === 'scope:token-a') {
      return search === '' ? [reportA] : [];
    }
    if (scope === 'scope:token-b') {
      if (search === '') return [reportB];
      if (search === reportB.reportCode) return [reportB];
      return [];
    }
    if (scope === 'scope:token-c') {
      return [];
    }
    return [];
  };

  const s = screen('app/(reporter)/track.tsx', {
    timers,
    modules: {
      '@tanstack/react-query': {
        useInfiniteQuery: (cfg) => {
          if (cfg.enabled) {
            queryCalls.push({ scope: cfg.scope, search: cfg.search });
          }
          const items = cfg.enabled ? itemsByScopeAndSearch(cfg.scope, cfg.search) : [];
          return {
            isPending: false,
            isError: false,
            isFetching: false,
            isFetchingNextPage: false,
            hasNextPage: false,
            refetch: async () => {},
            data: { pages: [{ items, nextCursor: null }] },
          };
        },
      },
      '../../src/api/authApi': {
        passwordSessionIdentity: (tok) => (typeof tok === 'string' && tok ? `scope:${tok}` : null),
      },
      '../../src/api/reporterApi': {
        reporterReportsOptions: (scope, search = '') => ({
          queryKey: ['reporter-reports', scope, search],
          scope,
          search,
        }),
        canShowReportPages: (q) => !q.isError,
        reportItemsFromPages: (pages) => (pages ?? []).flatMap((p) => p.items),
        getReporterProgressReal: async (id) => ({
          reportId: id,
          publicStatus: 'PROCESSING',
          supplementRequest: null,
          completed: 0,
          total: 1,
          items: [],
          complete: false,
        }),
      },
      '../../src/components/Card': { Card: 'Card' },
      '../../src/components/EmptyState': { EmptyState: 'EmptyState' },
    },
  });

  const loginAs = (id, token) => {
    s.h.changeAuth({
      status: 'AUTHENTICATED',
      user: { id, email: `${id}@example.test`, role_code: 'REPORTER', must_change_password: false },
      token,
    });
  };
  const findEmptyStates = () => s.nodes().filter((n) => n.type === 'EmptyState');
  const findSearchInput = () =>
    s.nodes().find((n) => n.type === 'TextInput' && n.props.accessibilityLabel === 'Nhập đúng mã phản ánh hoặc UUID');

  // --- Scenario 1: Account switch while 300ms debounce timer is pending ---
  loginAs('user-a', 'token-a');
  s.render();
  await s.flush();
  assert.match(textOf(s), /Phản ánh của tài khoản A/);

  findSearchInput().props.onChangeText('secret-from-a');
  s.render();
  await s.flush();
  assert.equal(activeTimers.size, 1, 'debounce timer for Session A should be pending');

  // Switch directly to Session B BEFORE timer fires
  queryCalls.length = 0;
  loginAs('user-b', 'token-b');
  s.render();
  await s.flush();

  assert.equal(activeTimers.size, 0, 'Session A pending debounce timer MUST be cancelled on scope change');
  flushTimers();
  s.render();
  await s.flush();

  assert.ok(queryCalls.length > 0, 'Session B must query its own reports');
  assert.ok(
    queryCalls.every((c) => c.scope === 'scope:token-b' && c.search === ''),
    `Session B must NEVER query with Session A keyword, got: ${JSON.stringify(queryCalls)}`,
  );
  assert.equal(findSearchInput().props.value, '');
  assert.equal(findEmptyStates().length, 0);
  assert.match(textOf(s), /Phản ánh của tài khoản B/);

  // --- Scenario 2: Account switch AFTER debouncedSearch is active ---
  loginAs('user-a', 'token-a');
  s.render();
  await s.flush();

  findSearchInput().props.onChangeText('khong-khop-a');
  s.render();
  await s.flush();
  flushTimers(); // 300ms elapsed -> debouncedSearch is now 'khong-khop-a'
  s.render();
  await s.flush();
  assert.equal(findEmptyStates().length, 1);
  assert.equal(findEmptyStates()[0].props.title, 'Không tìm thấy phản ánh phù hợp');

  // Switch directly to Session B (with 1 report) -> B must NOT send 'khong-khop-a' or show search-empty
  queryCalls.length = 0;
  loginAs('user-b', 'token-b');
  s.render();
  await s.flush();

  assert.ok(
    queryCalls.every((c) => c.scope === 'scope:token-b' && c.search === ''),
    `Session B must NEVER inherit active debouncedSearch from Session A, got: ${JSON.stringify(queryCalls)}`,
  );
  assert.equal(findSearchInput().props.value, '');
  assert.equal(findEmptyStates().length, 0, 'Session B must NOT flash Session A search-empty state');
  assert.match(textOf(s), /Phản ánh của tài khoản B/);

  // --- Scenario 3: Logout + Login as Session C (0 reports) after active debouncedSearch ---
  findSearchInput().props.onChangeText('khong-khop-b');
  s.render();
  await s.flush();
  flushTimers();
  s.render();
  await s.flush();
  assert.equal(findEmptyStates()[0].props.title, 'Không tìm thấy phản ánh phù hợp');

  queryCalls.length = 0;
  s.h.logout();
  s.render();
  await s.flush();
  loginAs('user-c', 'token-c');
  s.render();
  await s.flush();

  assert.ok(
    queryCalls.every((c) => c.scope === 'scope:token-c' && c.search === ''),
    `Session C after logout+login must query with empty search, got: ${JSON.stringify(queryCalls)}`,
  );
  const cEmpties = findEmptyStates();
  assert.equal(cEmpties.length, 1);
  assert.equal(cEmpties[0].props.title, 'Chưa có phản ánh nào', 'Session C with 0 reports must show account-empty, NOT stale search-empty');

  // --- Scenario 4: Clear search & debounce still work cleanly ---
  loginAs('user-b', 'token-b');
  s.render();
  await s.flush();
  queryCalls.length = 0;
  findSearchInput().props.onChangeText(` ${reportB.reportCode} `);
  s.render();
  await s.flush();
  assert.equal(activeTimers.size, 1);
  flushTimers();
  s.render();
  await s.flush();
  assert.ok(
    queryCalls.some((c) => c.scope === 'scope:token-b' && c.search === reportB.reportCode),
    'debounce must still send trimmed search term for active session',
  );
  assert.match(textOf(s), /Phản ánh của tài khoản B/);

  // Clear search immediately resets both input and debouncedSearch
  queryCalls.length = 0;
  s.nodes().find((n) => n.props?.accessibilityLabel === 'Xóa tìm kiếm').props.onPress();
  s.render();
  await s.flush();
  assert.equal(findSearchInput().props.value, '');
  assert.ok(
    queryCalls.every((c) => c.scope === 'scope:token-b' && c.search === ''),
    'clearing search must reset debouncedSearch immediately',
  );

  s.unmount();
});
