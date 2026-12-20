const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const source = file => fs.readFileSync(require('node:path').join(__dirname, '..', file), 'utf8');
const api = {};
new Function('exports', ts.transpileModule(source('src/api/reporterProgress.ts'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(api);

test('own report screens do not request a separate progress resource', () => {
  for (const screen of ['home', 'track', 'report-detail']) {
    const code = source('app/(reporter)/' + screen + '.tsx');
    assert.doesNotMatch(code, /getReporterProgressReal|reporter-progress-m13|useReporterListProgress/);
    assert.match(code, /deriveHomeReportProgress\(report\)/);
  }
});

test('published repair is independent of public status, W09 and evidence', () => {
  const report = { id: 'a', repairProgress: { status: 'ACCEPTED', publishedAt: '2026-01-01T00:00:00Z' },
    publicUpdates: [{ evidenceIds: ['b'] }], routingStatus: 'ASSIGNED' };
  const row = api.deriveHomeReportProgress(report);
  assert.equal(row.label, 'Chưa xác định');
  assert.equal(api.publishedRepairProgress(report.repairProgress).label, 'Đã nghiệm thu');
  assert.equal(row.needsSupplement, false);
  assert.equal(row.afterPhotoIds, undefined);
  assert.equal(api.summarizeReporterReports([report], {}).completedCount, 0);
  for (const repairProgress of [null, {}, { status: 'ACCEPTED', publishedAt: 'bad' },
    { ...report.repairProgress, status: 'REPAIRED' }])
    assert.equal(api.publishedRepairProgress(repairProgress), null);
  assert.equal(api.deriveHomeReportProgress({ ...report, publicStatus: 'PROCESSING' }).label, 'Đang xử lý');
});
