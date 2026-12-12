const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
function loadTs(relPath, mocks = {}) {
  const full = path.join(ROOT, relPath);
  const src = fs.readFileSync(full, 'utf8');
  const code = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  const req = (spec) => {
    if (Object.prototype.hasOwnProperty.call(mocks, spec)) return mocks[spec];
    if (spec === 'react-native') return { Platform: { OS: 'android', select: (o) => o.android ?? o.default } };
    if (spec === 'expo-crypto') return { randomUUID: () => '99999999-9999-4999-8999-999999999999' };
    if (spec === 'expo-file-system') return { Directory: class {}, File: class {}, Paths: { document: 'file:///doc' } };
    if (spec === 'expo-secure-store') return {};
    if (spec === 'expo-sqlite') return {};
    if (spec.startsWith('.')) {
      const base = path.resolve(path.dirname(full), spec);
      for (const ext of ['.ts', '.tsx', '.js', '.cjs']) {
        if (fs.existsSync(base + ext)) return loadTs(path.relative(ROOT, base + ext), mocks);
      }
    }
    return require(spec);
  };
  vm.runInNewContext(code, { exports: mod.exports, module: mod, require: req, console, Buffer, URL, Date, Math, Number, String, Array, Object, Set, Map, RegExp, Error, Promise, setTimeout, clearTimeout, process: { env: {} } });
  return mod.exports;
}

const measurementInput = loadTs('src/utils/measurementInput.ts');
test('G01 upload rejection messages distinguish role and invalid file, including create stage',()=>{
 const {uploadFailureMessage}=loadTs('src/api/uploads.ts',{'./client':{apiClient:{}}});
 assert.match(uploadFailureMessage('access_forbidden',403,'upload_create'),/không có quyền/);
 for(const stage of ['upload_create','upload_verify'])assert.match(uploadFailureMessage('upload_validation_failed',422,stage),/Tệp ảnh chưa hợp lệ.*ảnh và nháp vẫn được giữ/);
});
const droneValidation = loadTs('src/utils/droneValidation.ts');
test('Operator authority GET revalidates the task and requires the actual ETag header', async () => {
  const taskId = '22222222-2222-4222-8222-222222222222';
  const version = 'AAAAAAAAAAE=';
  const requests = [];
  let headers = {};
  const api = loadTs('src/api/droneApi.ts', {
    './client': { apiClient: { get: async (path, config) => {
      requests.push({ path, config });
      return { headers, data: { version } };
    } } },
  });
  assert.equal((await api.getOperatorSurveyTaskDetailReal(taskId)).etag, `"${version}"`);
  const readForWrite = () => api.getOperatorSurveyTaskDetailReal(taskId, undefined, { requireFreshEtag: true });
  assert.equal((await readForWrite()).etag, '""');
  assert.equal(requests[1].path, `/survey-tasks/${taskId}`);
  assert.equal(requests[1].config.headers['Cache-Control'], 'no-cache, no-store');
  headers = { etag: `W/"${version}"` };
  assert.equal((await readForWrite()).etag, `W/"${version}"`);
  headers = { etag: `"${version}"` };
  assert.equal((await readForWrite()).etag, `"${version}"`);
});
const crewApi = loadTs('src/api/crewApi.ts', {
  'expo-crypto': { randomUUID: () => '99999999-9999-4999-8999-999999999999' },
  './client': { apiClient: { defaults: { baseURL: 'https://qa.example.test/api/v1' } }, getAccessToken: () => 'tok' },
  './uploads': { uploadFile: async () => { throw new Error('unexpected_upload'); } },
  '../store/auth': { useAuthStore: { getState: () => ({ user: { id: '11111111-1111-4111-8111-111111111111', role_code: 'REPAIR_CREW' } }) } },
});
const fastTrackFeedback = loadTs('src/api/crewFastTrackFeedback.ts', {
  './crewApi': crewApi,
});
const discovery = loadTs('src/api/crewFieldDiscovery.ts', {
  'expo-crypto': { randomUUID: () => '99999999-9999-4999-8999-999999999999' },
  'expo-file-system': { Directory: class {}, File: class {}, Paths: { document: 'file:///doc' } },
  './client': { apiClient: { defaults: { baseURL: 'https://qa.example.test/api/v1' } } },
  './crewApi': crewApi,
  './crewFieldDraft': { captureFieldPhoto: async () => {}, uploadFieldCapture: async () => {} },
  '../offline/database': { openDatabase: () => ({}), initDatabase: async () => {} },
  '../offline/upload-queue': { currentQueueIdentity: () => null, sameQueueIdentity: () => true },
});
test('G01 new discovery uses the verified BE catalog and preserves legacy drafts without mapping', () => {
  const catalog = loadTs('src/constants/defect-types.ts');
  const codes = ['ALLIGATOR_CRACK', 'LONGITUDINAL_CRACK', 'OBLIQUE_CRACK', 'POTHOLE', 'REPAIR_PATCH', 'TRANSVERSE_CRACK'];
  assert.deepEqual(Array.from(catalog.DEFECT_TYPE_OPTIONS, item => item.code).sort(), codes);
  const base = { ...discovery.newDiscoveryForm(), description: 'Hư hỏng quan sát tại hiện trường', severity: 2,
    observedAt: '2026-01-01T00:00:00Z' };
  for (const defectTypeCode of codes) {
    const form = { ...base, defectTypeCode };
    assert.equal(discovery.hasDiscoveryFieldErrors(discovery.validateDiscoveryForm(form)), false);
    assert.equal(discovery.buildDiscoveryBody(form).defectTypeCode, defectTypeCode);
    assert.notEqual(catalog.defectTypeLabel(defectTypeCode), defectTypeCode);
  }
  for (const defectTypeCode of ['POTH_DEEP', 'DEPR_POND', 'EDGE_BRK', 'SLAB_CRK', 'SHLD_EROS']) {
    const form = { ...base, defectTypeCode }, before = JSON.stringify(form);
    assert.match(discovery.validateDiscoveryForm(form).defectTypeCode, /không còn khả dụng.*chọn lại/);
    assert.throws(() => discovery.buildDiscoveryBody(form), /discovery_form_invalid/);
    assert.equal(JSON.stringify(form), before);
    assert.notEqual(catalog.defectTypeLabel(defectTypeCode), defectTypeCode);
  }
});
const droneDatasetWorkflow = loadTs('src/api/droneDatasetWorkflow.ts', {
  'expo-crypto': { randomUUID: () => '99999999-9999-4999-8999-999999999999' },
  '../store/auth': { useAuthStore: { getState: () => ({ user: { id: '11111111-1111-4111-8111-111111111111', role_code: 'DRONE_OPERATOR' } }), subscribe: () => () => {} } },
  './client': { apiClient: { defaults: { baseURL: 'https://qa.example.test/api/v1' } } },
  './droneApi': { isDroneResourceId: (v) => typeof v === 'string' && v.length === 36 },
  './droneTaskJournal': { openDroneUploadJournal: async () => { throw new Error('should_not_open_journal'); } },
  './droneStorageTransfer': { putUploadPartBytesDirect: async () => { throw new Error('should_not_upload'); } },
  './uploadPartUrlRenewal': { expiredPartUrlReceipt: () => null, sameUploadPartNumbers: () => true },
});

const validTask = {
  id: '22222222-2222-4222-8222-222222222222',
  projectId: '33333333-3333-4333-8333-333333333333',
  assignmentId: '44444444-4444-4444-8444-444444444444',
  assignedToUserId: '11111111-1111-4111-8111-111111111111',
  status: 'NewAssigned',
  version: 'AAAAAAAAAQA=',
  mode: 'MEASURE_ONLY',
  purpose: 'PreMeasurement',
  requiredMeasurementType: 1,
};

test('Group A: measurement numeric parsing enforces >=0, <=6 decimals, comma support, upper bound, and no JS precision loss', () => {
  assert.equal(measurementInput.parseMeasurementText('').kind, 'empty');
  assert.equal(measurementInput.parseMeasurementText('   ').kind, 'empty');
  assert.equal(measurementInput.parseMeasurementText('0').value, 0);
  assert.equal(measurementInput.parseMeasurementText('12,5').value, 12.5);
  assert.equal(measurementInput.parseMeasurementText('1.123456').value, 1.123456);
  assert.equal(measurementInput.parseMeasurementText('1,123456').value, 1.123456);
  assert.equal(measurementInput.parseMeasurementText('9999999999999').value, 9999999999999);

  for (const bad of ['-1', '-0.1', 'abc', '12.3.4', 'NaN', 'Infinity', '.', ',']) {
    assert.equal(measurementInput.parseMeasurementText(bad).kind, 'error', `should reject ${bad}`);
  }
  const sevenDec = measurementInput.parseMeasurementText('1.1234567');
  assert.equal(sevenDec.kind, 'error');
  assert.match(sevenDec.message, /6 chữ số thập phân/);
  const sevenDecComma = measurementInput.parseMeasurementText('1,1234567');
  assert.equal(sevenDecComma.kind, 'error');

  const overflow = measurementInput.parseMeasurementText('10000000000000');
  assert.equal(overflow.kind, 'error');
  assert.match(overflow.message, /giới hạn/);

  // Precision loss: JS Number cannot represent 9999999999999.999999 or 1234567890123.123456 without rounding
  const precisionLoss = measurementInput.parseMeasurementText('9999999999999.999999');
  assert.equal(precisionLoss.kind, 'error');
  assert.match(precisionLoss.message, /không tự làm tròn/);
  const precisionLoss2 = measurementInput.parseMeasurementText('1234567890123.123456');
  assert.equal(precisionLoss2.kind, 'error');

  assert.equal(measurementInput.measurementNumberMessage(NaN) !== null, true);
  assert.equal(measurementInput.measurementNumberMessage(Infinity) !== null, true);
  assert.equal(measurementInput.measurementNumberMessage(-0.5) !== null, true);
  assert.equal(measurementInput.measurementNumberMessage(1.1234567) !== null, true);
  assert.equal(measurementInput.measurementNumberMessage(1.123456), null);

  // Keystroke/paste filter + NaN/Infinity-safe display
  for (const ok of ['', '0', '12', '12.', '12,', '12.5', '12,567890', '.5', ',5']) {
    assert.equal(measurementInput.isAllowedMeasurementDraft(ok), true, `should allow draft ${ok}`);
  }
  for (const blocked of ['a', '12a', 'abc', '-1', '-0.5', '1e5', '1E-3', '1.2.3', '1,2,3', '1.2,3', '12 3', '+5']) {
    assert.equal(measurementInput.isAllowedMeasurementDraft(blocked), false, `should block draft ${blocked}`);
  }
  assert.equal(measurementInput.formatMeasurementDisplay(null, 'cm'), 'Chưa đo');
  assert.equal(measurementInput.formatMeasurementDisplay(NaN, 'cm'), 'Chưa hợp lệ');
  assert.equal(measurementInput.formatMeasurementDisplay(Infinity, 'cm'), 'Chưa hợp lệ');
  assert.equal(measurementInput.formatMeasurementDisplay(-1, 'cm'), 'Chưa hợp lệ');
  assert.equal(measurementInput.formatMeasurementDisplay(12.5, 'cm'), '12.5 cm');
});

test('Group A: measurement text limits enforce 150/500/1000 after trim without truncation', () => {
  const cases = [
    ['instrument', 150],
    ['method', 500],
    ['unknownReason', 1000],
    ['locationReason', 1000],
  ];
  for (const [field, limit] of cases) {
    assert.equal(measurementInput.measurementTextLimitMessage(field, 'a'.repeat(limit - 1)), null);
    assert.equal(measurementInput.measurementTextLimitMessage(field, 'a'.repeat(limit)), null);
    assert.equal(measurementInput.measurementTextLimitMessage(field, '  ' + 'a'.repeat(limit) + '  '), null);
    const over = measurementInput.measurementTextLimitMessage(field, 'a'.repeat(limit + 1));
    assert.ok(over, `${field} should reject ${limit + 1}`);
    assert.match(over, new RegExp(`tối đa ${limit}`));
  }

  const base = {
    sampleId: 's1', type: 'DepressionDepth', value: 12.5, state: 'KNOWN', dimension: 'LENGTH', unit: 'cm',
    instrument: 'Thước thép', method: 'Đo trực tiếp', locationReason: 'Mất GPS', unknownReason: null,
  };
  assert.equal(fastTrackFeedback.measurementDraftIssues([base]).filter(i => i.invalid).length, 0);
  assert.ok(fastTrackFeedback.measurementDraftIssues([{ ...base, instrument: 'a'.repeat(151) }]).some(i => i.invalid && /150/.test(i.message)));
  assert.ok(fastTrackFeedback.measurementDraftIssues([{ ...base, method: 'm'.repeat(501) }]).some(i => i.invalid && /500/.test(i.message)));
  assert.ok(fastTrackFeedback.measurementDraftIssues([{ ...base, locationReason: 'l'.repeat(1001) }]).some(i => i.invalid && /1000/.test(i.message)));
  assert.ok(fastTrackFeedback.measurementDraftIssues([{ ...base, value: null, state: 'UNKNOWN', unknownReason: 'u'.repeat(1001) }]).some(i => i.invalid && /1000/.test(i.message)));
});

test('Group B: Crew reject command enforces 1..1000 chars after trim and blocks 1001', () => {
  const make = (reason) => crewApi.createFieldCommand({
    task: validTask, etag: '"AAAAAAAAAQA="', actorId: validTask.assignedToUserId,
    scope: 'scope-1', action: 'reject', reason, key: 'key-reject-1',
  });
  assert.throws(() => make(''), /1 đến 1000/);
  assert.throws(() => make('   '), /1 đến 1000/);
  assert.equal(make('a'.repeat(999)).body.reason.length, 999);
  assert.equal(make('  ' + 'a'.repeat(1000) + '  ').body.reason.length, 1000);
  assert.throws(() => make('a'.repeat(1001)), /1 đến 1000/);
});

test('Group C: Operator decline reason enforces 1..1000 chars after trim', () => {
  assert.ok(droneValidation.droneDeclineReasonMessage(''));
  assert.ok(droneValidation.droneDeclineReasonMessage('   '));
  assert.equal(droneValidation.droneDeclineReasonMessage('a'.repeat(999)), null);
  assert.equal(droneValidation.droneDeclineReasonMessage('  ' + 'a'.repeat(1000) + '  '), null);
  const over = droneValidation.droneDeclineReasonMessage('a'.repeat(1001));
  assert.ok(over);
  assert.match(over, /1000/);
});

test('Group D: Operator upload fileName enforces 1..255 chars and rejects path traversal / invalid chars (separate from URI)', async () => {
  assert.ok(droneValidation.droneUploadFileNameError(''));
  assert.ok(droneValidation.droneUploadFileNameError('   '));
  assert.equal(droneValidation.droneUploadFileNameError('a'.repeat(250) + '.mp4'), null); // 254
  assert.equal(droneValidation.droneUploadFileNameError('a'.repeat(251) + '.mp4'), null); // 255
  assert.ok(droneValidation.droneUploadFileNameError('a'.repeat(252) + '.mp4'));          // 256
  for (const bad of ['../evil.mp4', 'dir/file.mp4', 'dir\\file.mp4', '.', '..', 'bad:name.mp4', 'bad*name.mp4', 'bad\x00.mp4']) {
    assert.ok(droneValidation.droneUploadFileNameError(bad), `should reject ${bad}`);
  }
  // orchestrateDroneUpload blocks bad fileName BEFORE opening journal or hitting API, while accepting content:// URI
  const basePlan = {
    taskId: '22222222-2222-4222-8222-222222222222',
    projectId: '33333333-3333-4333-8333-333333333333',
    targetId: '22222222-2222-4222-8222-222222222222',
    file: {
      id: '44444444-4444-4444-8444-444444444444',
      uri: 'content://com.android.providers.downloads/document/raw%3A%2Fstorage%2Femulated%2F0%2FDJI_0162.MP4',
      name: '../evil.mp4',
      sizeBytes: 1024,
      checksumSha256: 'a'.repeat(64),
      purpose: 'SURVEY_VIDEO',
      mediaType: 'video/mp4',
    },
    openReader: async () => async () => new Uint8Array(1),
  };
  await assert.rejects(() => droneDatasetWorkflow.orchestrateDroneUpload(basePlan), /drone_file_name_invalid/);
  await assert.rejects(() => droneDatasetWorkflow.orchestrateDroneUpload({ ...basePlan, file: { ...basePlan.file, name: 'a'.repeat(252) + '.mp4' } }), /drone_file_name_invalid/);
});

test('Group E: Field Discovery validateDiscoveryForm reports exact per-field errors without loosening buildDiscoveryBody', () => {
  const grant = {
    id: '55555555-5555-4555-8555-555555555555',
    version: 'v1',
    defectTypeCode: 'POTHOLE',
    segmentId: '66666666-6666-4666-8666-666666666666',
    checklistVersion: 'chk-1',
    startsAt: '2026-01-01T00:00:00Z',
    endsAt: '2027-01-01T00:00:00Z',
    revokedAt: null,
    scope: { routeVersionId: '77777777-7777-4777-8777-777777777777', fromMeters: 100, toMeters: 200, offsetFromMeters: -2, offsetToMeters: 2, slabId: null },
    measurements: [{ code: 'DepressionDepth', unit: 'cm', minimum: 1, maximum: 50 }],
    stopConditions: [],
  };
  const now = Date.parse('2026-12-08T12:00:00Z');
  const form = {
    description: '',
    defectTypeCode: 'POTHOLE',
    severity: 2,
    observedAt: '2026-12-08T13:00:00Z', // future
    grantId: grant.id,
    grantVersion: 'v1',
    scope: { fromMeters: '180', toMeters: '150', offsetFromMeters: '3', offsetToMeters: '1' },
    chainage: '250',
    segmentConfirmed: false,
    measurements: { DepressionDepth: { state: 'KNOWN', value: '-5', dimension: '', instrument: '', method: '', unknownReason: '' } },
    stopConditions: {},
  };
  const errs = discovery.validateDiscoveryForm(form, grant, now);
  assert.equal(discovery.hasDiscoveryFieldErrors(errs), true);
  assert.ok(errs.description);
  assert.ok(errs.observedAt);
  assert.ok(errs.scope.fromMeters);
  assert.ok(errs.scope.toMeters);
  assert.ok(errs.scope.offsetFromMeters);
  assert.ok(errs.chainage);
  assert.ok(errs.segmentConfirmed);
  assert.ok(errs.measurements.DepressionDepth.value);
  assert.ok(errs.measurements.DepressionDepth.dimension);
  assert.ok(errs.measurements.DepressionDepth.instrument);
  assert.ok(errs.measurements.DepressionDepth.method);

  // Valid form produces zero errors
  const okForm = {
    ...form,
    description: 'Ổ gà sâu 4cm tại làn phải',
    observedAt: '2026-12-08T11:30:00Z',
    scope: { fromMeters: '110', toMeters: '140', offsetFromMeters: '-1', offsetToMeters: '1' },
    chainage: '125,5',
    segmentConfirmed: true,
    measurements: { DepressionDepth: { state: 'KNOWN', value: '4,5', dimension: 'LENGTH', instrument: 'Thước thép', method: 'Đo trực tiếp', unknownReason: '' } },
  };
  const okErrs = discovery.validateDiscoveryForm(okForm, grant, now);
  assert.equal(discovery.hasDiscoveryFieldErrors(okErrs), false);
});

function discoveryFixture() {
  const grant = { id: '55555555-5555-4555-8555-555555555555', version: 'v1', defectTypeCode: 'POTHOLE',
    segmentId: '66666666-6666-4666-8666-666666666666', checklistVersion: 'chk-1',
    startsAt: '2020-01-01T00:00:00Z', endsAt: '2099-01-01T00:00:00Z', revokedAt: null,
    scope: { routeVersionId: '77777777-7777-4777-8777-777777777777', fromMeters: 0, toMeters: 100, offsetFromMeters: -2, offsetToMeters: 2, slabId: null },
    measurements: [{ code: 'DepressionDepth', unit: 'cm' }], stopConditions: [] };
  const measurement = { state: 'KNOWN', value: '0', unknownReason: '', dimension: 'LENGTH', instrument: 'Thước', method: 'Đo trực tiếp' };
  const form = { ...discovery.newDiscoveryForm(), description: 'Hư hỏng mặt đường', defectTypeCode: 'POTHOLE', severity: 2,
    observedAt: '2026-01-01T00:00:00Z', grantId: grant.id, grantVersion: grant.version,
    scope: { fromMeters: '1', toMeters: '10', offsetFromMeters: '-1', offsetToMeters: '1' }, chainage: '5', segmentConfirmed: true,
    measurements: { DepressionDepth: measurement } };
  return { grant, form, measurement };
}

test('G01 shared discovery validator rejects invalid type/dimension/unit and malformed restored measurements', () => {
  for (const [code, unit, dimension] of [['Unknown','cm','LENGTH'], ['1','cm','LENGTH'], ['Depth','cm','LENGTH'],
    ['Area','mm','AREA'], ['Area','m2','AREA'], ['DepressionDepth','cm','AREA'], ['DepressionDepth','m²','LENGTH']]) {
    const { grant, form, measurement } = discoveryFixture();
    grant.measurements = [{ code, unit }]; form.measurements = { [code]: { ...measurement, dimension } };
    assert.equal(discovery.hasDiscoveryFieldErrors(discovery.validateDiscoveryForm(form, grant)), true, `${code}/${unit}/${dimension}`);
    assert.throws(() => discovery.buildDiscoveryBody(form, grant), /discovery_measurement_invalid/);
  }
  for (const code of ['DepressionDepth','SlabFaultingHeight','ShoulderErosionExtent','Area','DepressionLength','DepressionWidth']) {
    const { grant, form, measurement } = discoveryFixture();
    grant.measurements = [{ code, unit: code === 'Area' ? 'm²' : 'mm' }];
    form.measurements = { [code]: { ...measurement, dimension: code === 'Area' ? 'AREA' : 'LENGTH', value: '12,5' } };
    assert.equal(discovery.hasDiscoveryFieldErrors(discovery.validateDiscoveryForm(form, grant)), false);
    const sent = discovery.buildDiscoveryBody(form, grant).measurements[0];
    assert.equal(sent.type, code); assert.equal(sent.value, 12.5); assert.equal(sent.unit, grant.measurements[0].unit);
  }
  const { grant, form } = discoveryFixture();
  grant.measurements[0].unit = 'm2'; form.measurements = {};
  assert.throws(() => discovery.buildDiscoveryBody(form, grant), /discovery_measurement_invalid/, 'invalid grant must not be repaired or silently skipped');
});

test('G01 discovery raw numeric precision, state and dedicated text boundaries apply to both UI and builder', () => {
  const reject = patch => {
    const { form, grant, measurement } = discoveryFixture(); form.measurements.DepressionDepth = { ...measurement, ...patch };
    assert.equal(discovery.hasDiscoveryFieldErrors(discovery.validateDiscoveryForm(form, grant)), true, JSON.stringify(patch));
    assert.throws(() => discovery.buildDiscoveryBody(form, grant), /discovery_measurement_invalid/);
  };
  for (const value of ['', '-1', '1.1234567', '1e2', 'NaN', 'Infinity', '9999999999999.999999', '10000000000000', '1234567890123.123456']) reject({ value });
  reject({ state: 'INVALID' }); reject({ unknownReason: 'Không được kèm số KNOWN' });
  reject({ state: 'UNKNOWN', value: '', unknownReason: '' });
  reject({ state: 'UNKNOWN', value: '0', unknownReason: 'Không đo' });
  for (const [field, limit] of [['instrument',260], ['method',260], ['unknownReason',500]]) {
    reject({ [field]: 'x'.repeat(limit + 1), ...(field === 'unknownReason' ? { state: 'UNKNOWN', value: '' } : {}) });
    const { form, grant, measurement } = discoveryFixture();
    form.measurements.DepressionDepth = { ...measurement, [field]: '  ' + 'x'.repeat(limit) + '  ', ...(field === 'unknownReason' ? { state: 'UNKNOWN', value: '' } : {}) };
    assert.equal(discovery.hasDiscoveryFieldErrors(discovery.validateDiscoveryForm(form, grant)), false);
    assert.equal(discovery.buildDiscoveryBody(form, grant).measurements[0][field].length, limit);
  }
  for (const value of ['0','1.123456','1,123456','9999999999999','1.1234560']) {
    const { form, grant } = discoveryFixture(); form.measurements.DepressionDepth.value = value;
    assert.equal(discovery.hasDiscoveryFieldErrors(discovery.validateDiscoveryForm(form, grant)), false);
    assert.equal(discovery.buildDiscoveryBody(form, grant).measurements[0].value, Number(value.replace(',', '.')));
  }
});

test('G01 discovery preflight enforces measurement count and common form fields', () => {
  const { form, grant, measurement } = discoveryFixture();
  grant.measurements = Array.from({ length: 101 }, () => ({ code: 'DepressionDepth', unit: 'cm' }));
  assert.throws(() => discovery.buildDiscoveryBody(form, grant), /discovery_measurement_invalid/);
  grant.measurements = [{ code: 'DepressionDepth', unit: 'cm' }];
  for (const patch of [{ severity: 0 }, { defectTypeCode: 'Unknown' }, { description: 'x'.repeat(2001) },
    { observedAt: '2099-01-01T00:00:00Z' }, { observedAt: '2026-02-30T00:00:00Z' }]) {
    const bad = { ...form, ...patch, grantId: null, measurements: {} };
    assert.equal(discovery.hasDiscoveryFieldErrors(discovery.validateDiscoveryForm(bad)), true);
    assert.throws(() => discovery.buildDiscoveryBody(bad), /discovery_form_invalid/);
  }
  form.measurements.extra = measurement;
  assert.throws(() => discovery.buildDiscoveryBody(form, grant), /discovery_measurement_invalid/);
});

test('G01 evidence preflight accepts null time/GPS and rejects future time, duplicates, checksum and coordinates', () => {
  const photo = { fileId: '66666666-6666-4666-8666-666666666666', checksumSha256: 'a'.repeat(64), capturedAt: null, longitude: null, latitude: null };
  assert.equal(discovery.discoveryEvidenceMessage([]), null);
  assert.equal(discovery.discoveryEvidenceMessage([photo]), null);
  assert.equal(discovery.discoveryEvidenceMessage([{ ...photo, capturedAt: '2026-01-01T00:00:00Z' }]), null);
  for (const patch of [{ capturedAt: '2099-01-01T00:00:00Z' }, { capturedAt: 'bad' }, { capturedAt: '2026-02-30T00:00:00Z' },
    { longitude: 181, latitude: 10 }, { longitude: 106, latitude: null }, { longitude: NaN, latitude: 10 },
    { fileId: 'fake' }, { checksumSha256: 'A'.repeat(64) }]) assert.ok(discovery.discoveryEvidenceMessage([{ ...photo, ...patch }]));
  assert.ok(discovery.discoveryEvidenceMessage([photo, photo]));
  assert.ok(discovery.discoveryEvidenceMessage(Array.from({ length: 21 }, () => photo)));
  assert.equal(discovery.discoverySubmissionPhotos({ state: 'PENDING_PM', history: [{ kind: 'SUBMISSION', payload: { evidence: [] } }] }).length, 0);
});
