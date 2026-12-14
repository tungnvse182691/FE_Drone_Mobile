const { test } = require('node:test');
const assert = require('node:assert/strict');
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
  assert.match(visibleText, /Vị trí hiện tại/, 'Location heading matches Preview 1970');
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
