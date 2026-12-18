const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const prefix = fs.readFileSync(require.resolve('./t01.test.cjs'), 'utf8').split("test('restored user")[0];
const harness = new Function('require', '__dirname', prefix + '\nreturn harness;')(require, __dirname);
async function fixture() {
  const h = harness(); h.login();
  const mod = h.load('src/store/uploads.ts'), q = mod.useUploadsStore;
  await q.getState().hydrate();
  const id = await q.getState().enqueuePhoto({ uriLocal: 'cache://photo.jpg', fileName: 'photo.jpg', mediaType: 'image/jpeg', sizeBytes: 3,
    checksumSha256: require('node:crypto').createHash('sha256').update(Buffer.from([1,2,3])).digest('hex') });
  return { h, mod, q, id };
}
test('upload FAILED recovery reads real metadata, retains identity and never resends a rejected mutation', async () => {
  const { h, mod, q, id } = await fixture();
  q.setState({ items: q.getState().items.map(i => ({ ...i, mediaState: 'FAILED', uploadId: 'session', fileId: 'file', sessionVersion: 'frozen', partETags: { 1: 'original' } })) });
  await q.getState().retryItem(id);
  const item = q.getState().items[0];
  assert.equal(item.mediaState, 'VERIFIED');
  assert.equal(item.sessionVersion, 'frozen'); assert.deepEqual(item.partETags, { 1: 'original' });
  assert.deepEqual(h.calls.map(c => c[0]), ['metadata']);
  assert.equal(h.rows.get(id).verified_version, 'fv');
});
test('FAILED metadata pending or terminal remains blocked without fabricating completion', async () => {
  for (const status of ['PENDING', 'FAILED']) {
    const { h, mod, q, id } = await fixture();
    const original = mod.uploadTransport.getFileMetadata;
    mod.uploadTransport.getFileMetadata = async () => ({ ...await original(), status });
    q.setState({ items: q.getState().items.map(i => ({ ...i, mediaState: 'FAILED', fileId: 'file' })) });
    await q.getState().retryItem(id);
    assert.equal(q.getState().items[0].mediaState, 'FAILED');
    assert.deepEqual(h.calls.map(c => c[0]), ['metadata']);
  }
});
test('foreground observation never replays an uncertain upload completion', async () => {
  const { h, mod, q, id } = await fixture();
  const original = mod.uploadTransport.getFileMetadata;
  mod.uploadTransport.getFileMetadata = async () => ({ ...await original(), status: 'PENDING' });
  q.setState({ items: q.getState().items.map(i => ({ ...i, mediaState: 'COMPLETE_REQUESTED', uploadId: 'session', fileId: 'file', sessionVersion: 'frozen', partETags: { 1: 'a', 2: 'b' } })) });
  await q.getState().advanceAll('observe');
  assert.deepEqual(h.calls.map(c => c[0]), ['metadata']);
  assert.equal(q.getState().items[0].sessionVersion, 'frozen');
  assert.equal(h.rows.get(id).part_etags, '{"1":"a","2":"b"}');
});
test('FAILED reconciliation late response cannot appear in another actor session', async () => {
  const { h, mod, q, id } = await fixture();
  const original = mod.uploadTransport.getFileMetadata;
  mod.uploadTransport.getFileMetadata = async () => { const result = await original(); h.login('REPORTER', 'other'); return result; };
  q.setState({ items: q.getState().items.map(i => ({ ...i, mediaState: 'FAILED', fileId: 'file' })) });
  await q.getState().retryItem(id);
  assert.deepEqual(q.getState().items, []);
  assert.equal(h.rows.get(id).verified_version, null);
});
test('upload progress measures acknowledged bytes including partial last part', async () => {
  const { mod, q } = await fixture();
  assert.equal(mod.uploadedRatio({ ...q.getState().items[0], partSizeBytes: 2, partETags: { 1: 'etag' } }), 2 / 3);
});
const { capturePhoto, screen } = require('./helpers/roadfe-screen.cjs');
test('photo status preserves failed and verified rows when returning to a bounded fresh camera flow', async () => {
  const form = screen('app/(reporter)/report.tsx');
  form.h.login();
  const queue = form.uploads.useUploadsStore.getState();
  const retainedIds = [];
  for (let i = 0; i < 3; i++) {
    const id = await queue.enqueuePhoto({ uriLocal: `old-${i}.jpg`, fileName: 'old.jpg', mediaType: 'image/jpeg', sizeBytes: 3, checksumSha256: 'a'.repeat(64) });
    form.h.rows.get(id).media_state = 'FAILED';
    retainedIds.push(id);
  }
  const verified = await queue.enqueuePhoto({ uriLocal: 'kept-verified.jpg', fileName: 'kept.jpg', mediaType: 'image/jpeg', sizeBytes: 3, checksumSha256: 'b'.repeat(64) });
  Object.assign(form.h.rows.get(verified), { media_state: 'VERIFIED', file_id: 'existing-file', verified_version: '"v1"' });
  retainedIds.push(verified);
  const before = retainedIds.map(id => structuredClone(form.h.rows.get(id)));
  form.render(); await form.flush(); await form.tap('open-photo-status');
  assert.equal(form.nav.at(-1), '/(reporter)/uploads');
  form.unmount();

  const status = screen('app/(reporter)/uploads.tsx', { rows: form.h.rows });
  status.h.login(); status.render(); await status.flush();
  assert.equal(status.uploads.useUploadsStore.getState().items.length, 4);
  const copy = status.nodes().flatMap(node => node.type === 'Text' ? node.props.children.flat(Infinity).join('') : [node.props.title ?? '']);
  assert.ok(copy.includes('1/4 ảnh sẵn sàng'));
  assert.ok(copy.includes('Máy chủ đã xác minh ảnh'));
  assert.ok(!copy.includes('Dùng ảnh để phản ánh') && !copy.includes('Có thể dùng cho phản ánh'));
  const back = status.nodes().find(n => n.props.title === 'Về màn gửi phản ánh');
  assert.ok(back && !back.props.disabled);
  await status.press('Về màn gửi phản ánh');
  assert.equal(status.nav.at(-1), '/(reporter)/report');
  assert.equal(status.h.calls.length, 0);
  status.unmount();

  const reopened = screen('app/(reporter)/report.tsx', { rows: status.h.rows });
  reopened.h.login(); reopened.render(); await reopened.flush();
  assert.equal(reopened.reporter.useReporterStore.getState().pendingDraft, null);
  assert.equal(reopened.nodes().some(n => ['pick-photo', 'toggle-verified-photos'].includes(n.props.testID)), false);
  await capturePhoto(reopened, 'file:///cache/new-a.jpg'); await reopened.flush();
  await capturePhoto(reopened, 'file:///cache/new-b.jpg'); await reopened.flush();
  assert.equal(reopened.reporter.useReporterStore.getState().pendingDraft.photos.length, 2);
  assert.equal(reopened.nodes().some(n => n.props.testID === 'add-photo'), false);
  assert.deepEqual(retainedIds.map(id => reopened.h.rows.get(id)), before);
  assert.equal(reopened.h.calls.length, 0);
  reopened.unmount();
});
