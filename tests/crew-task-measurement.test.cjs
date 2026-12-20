const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');

// Same in-memory FIELD transport as crew-field-send-once. Execute the actual TSX,
// draft journal, upload, submission and readback. Only native capture and IO are fake.
const sandbox = { require: n => n === 'node:test' ? { test() {} } : require(n),
  structuredClone, setTimeout, clearTimeout, Uint8Array, AbortController, URL };
vm.runInNewContext(fs.readFileSync('tests/t05b.test.cjs', 'utf8').split("test('T05B initial submission")[0] +
  ';globalThis.tools={fieldHarness,load,task}', sandbox);
const { fieldHarness, load, task } = sandbox.tools;

function fixture(discovery = false) {
  const h = fieldHarness();
  const detail = { ...task(), mode: 'MEASURE_ONLY', sourceKind: discovery ? 'FIELD_OBSERVATION' : 'REPORTER',
    purpose: discovery ? 'Verification' : 'PostRepair', fieldDiscoveryId: discovery ? randomUUID() : null, latestSubmissionId: null };
  const server = { ...detail };
  const owner = { ...h.ctx, partition: 'account', role: 'REPAIR_CREW' };
  const api = h.runtime.api;
  const posts = [], reads = [], uploads = [], receipts = new Map();
  const submit = api.submitFieldTaskReal, read = api.getFieldSubmissionDetailReal;
  const faults = {};
  api.getFieldInspectionTaskDetailReal = async () => ({ data: { ...server }, etag: '"' + server.version + '"' });
  api.getCrewUploadSession = async id => {
    const upload = h.stored().captures.find(c => c.upload?.id === id).upload;
    return { ...upload, status: uploads.includes(id) ? 'VERIFIED' : 'UPLOADING' };
  };
  api.completeCrewUpload = async id => { if (faults.upload) throw Error('upload'); uploads.push(id); return {}; };
  api.getFieldEvidenceReal = async (_, taskId, fileId) => ({ fileId, state: 'VERIFIED', checksum: 'a'.repeat(64), mediaType: 'image/jpeg', sizeBytes: 3 });
  api.submitFieldTaskReal = async (...args) => {
    posts.push(structuredClone(args));
    const result = await submit(...args);
    if (args[2].parentSubmissionId) result.data.id = randomUUID();
    receipts.set(result.data.id, { ...(await read()).data, id: result.data.id });
    server.status = 'Submitted';
    server.latestSubmissionId = result.data.id;
    if (faults.timeout) throw Error('timeout');
    return result;
  };
  api.getFieldSubmissionDetailReal = async (...args) => {
    reads.push(args[2]);
    const result = { data: structuredClone(receipts.get(args[2])) };
    if (faults.receipt) result.data.contentHash = null;
    return result;
  };
  const deps = {
    './crewApi': api, './crewFieldPointOnline': { checkFieldPointSession() {} },
    './crewInspectionTaskRead': { readAssignedCrewInspectionTask: api.getFieldInspectionTaskDetailReal },
    './crewFieldDraft': { ...h.m, openFieldRuntime: async () => h.runtime },
  };
  deps['./crewFieldPointParent'] = load('src/api/crewFieldPointParent.ts', deps);
  const session = load('src/api/crewTaskMeasurement.ts', deps);
  const slots = [];
  let index, nodes;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState(initial) { const i = index++; if (!(i in slots)) slots[i] = initial; return [slots[i], x => { slots[i] = x; }]; },
    useRef(current) { return slots[index++] ??= { current }; },
    useEffect(fn, keys) { const i = index++; if (slots[i] !== JSON.stringify(keys)) { slots[i] = JSON.stringify(keys); fn(); } },
  };
  const ui = load('src/components/crew/CrewTaskMeasurement.tsx', {
    react, 'react-native': { View: 'View', Text: 'Text', Modal: 'Modal', StyleSheet: { create: x => x } },
    '../Button': { Button: 'Button' }, '../ViewFinder': { ViewFinder: 'Camera' }, '../InputField': { InputField: 'Input' },
    '../Card': { Card: 'Card' }, '../../design-tokens': { spacing: {}, warmColors: {}, warmTypography: {} },
    '../../utils/crew-field-presentation': { fieldMeasurementTitle: () => 'Đo' },
    '../../api/crewTaskMeasurement': session,
    '../../api/crewFieldDraft': { ...deps['./crewFieldDraft'], fieldErrorMessage: e => e.message,
      captureFieldPhoto: async (context, uri, purpose, mediaType, coordinates, camera, after, capturedAt, local, runtime) => {
        assert.equal(local.data.id, detail.id);
        const draft = await h.m.loadFieldDraft(context, runtime);
        draft.captures.push({ id: randomUUID(), uri, purpose, mediaType, coordinates, capturedAt,
          size: 3, checksum: 'a'.repeat(64), createKey: randomUUID(), completeKey: randomUUID(), parts: [] });
        await runtime.write(draft);
      } },
  });
  function render() {
    index = 0;
    const tree = ui.CrewTaskMeasurement({ owner, task: detail, refreshParent: async () => Object.assign(detail, server) });
    const walk = n => n && typeof n === 'object' ? [n, ...n.children.flatMap(walk)] : [];
    nodes = walk(tree);
  }
  async function flush() { await new Promise(resolve => setImmediate(resolve)); render(); }
  const button = label => nodes.find(n => n.props.title?.startsWith(label))?.props;
  const text = () => nodes.filter(n => n.type === 'Text').flatMap(n => n.children).join(' ');
  async function press(label, twice = false) {
    const action = button(label);
    assert.ok(action && !action.disabled, label + ' / ' + text());
    action.onPress(); if (twice) action.onPress();
    await flush();
  }
  async function prepare() {
    render(); await flush();
    nodes.filter(n => n.type === 'Input').forEach((n, i) => n.props.onChangeText(['2,5', 'Thước', 'Đo trực tiếp'][i]));
    render(); await press('Lưu số đo');
    assert.equal(h.stored().measurements[0].value, 2.5);
    for (let i = 0; i < 3; i++) {
      await press('Chụp ảnh');
      nodes.find(n => n.type === 'Camera').props.onCapture({ uri: 'file://' + i }, { capturedAt: new Date().toISOString(), coordinates: null });
      await flush();
    }
    assert.equal(h.stored().captures.length, 3);
  }
  return { h, detail, server, posts, reads, uploads, faults, render, flush, button, text, press, prepare };
}

for (const discovery of [false, true]) test('mounted measurement saves, captures, uploads and verifies once: ' + (discovery ? 'FIELD_OBSERVATION' : 'PostRepair'), async () => {
  const f = fixture(discovery);
  await f.prepare();
  await f.press('Nộp kết quả', true);
  assert.equal(f.posts.length, 1, f.text());
  assert.equal(f.uploads.length, 3);
  assert.equal(f.posts[0][1], f.detail.id);
  assert.equal(f.posts[0][2].captureType, 'MEASUREMENT');
  assert.equal(f.posts[0][2].repaired, null);
  assert.equal(f.posts[0][2].evidence.length, 3);
  assert.equal(f.posts[0][3], '"' + f.detail.version + '"');
  assert.equal(f.reads[0], f.server.latestSubmissionId);
  assert.equal(f.h.stored().command.phase, 'confirmed');
  assert.equal(f.button('Nộp kết quả'), undefined);
});

test('confirmed result becomes an explicit new revision only for the same SupplementRequired parent', async () => {
  const f = fixture();
  await f.prepare(); await f.press('Nộp kết quả');
  const previous = f.h.stored();
  assert.equal(f.button('Bổ sung số đo'), undefined);
  f.detail.status = f.server.status = 'SupplementRequired';
  f.render();
  await f.press('Bổ sung số đo');
  assert.equal(f.h.stored().command, undefined);
  assert.equal(f.h.stored().captures.length, 0);
  assert.equal(previous.command.phase, 'confirmed');
  assert.equal(f.posts.length, 1);
  await f.prepare(); await f.press('Nộp kết quả');
  assert.equal(f.posts.length, 2, f.text());
  assert.equal(f.posts[1][2].parentSubmissionId, previous.command.responseId);
  assert.notEqual(f.posts[1][4], f.posts[0][4]);
  assert.equal(f.h.stored().command.phase, 'confirmed', f.text());
  assert.notEqual(f.h.stored().command.responseId, previous.command.responseId);
});

test('a different supplement parent cannot replace a confirmed receipt', async () => {
  const f = fixture(true);
  await f.prepare(); await f.press('Nộp kết quả');
  const old = f.h.stored();
  f.detail.status = f.server.status = 'SupplementRequired';
  f.server.latestSubmissionId = randomUUID();
  f.render(); await f.press('Bổ sung số đo');
  assert.deepEqual(f.h.stored(), old);
  Object.assign(f.detail, f.server);
  f.render();
  assert.equal(f.button('Bổ sung số đo'), undefined);
  assert.doesNotMatch(f.text(), /Đã đối chiếu kết quả đo/);
});

test('upload interruption keeps the upload session and never submits incomplete evidence', async () => {
  const f = fixture();
  await f.prepare(); f.faults.upload = true;
  await f.press('Nộp kết quả');
  assert.equal(f.posts.length, 0);
  const saved = f.h.stored();
  assert.ok(saved.captures[0].upload.id);
  assert.equal(saved.captures.length, 3);
  assert.equal(saved.command, undefined);
  f.faults.upload = false;
  await f.press('Nộp kết quả');
  assert.equal(f.h.stored().captures[0].upload.id, saved.captures[0].upload.id);
  assert.equal(f.posts.length, 1, f.text());
});

test('assignment change stops upload, old unbound draft stays untouched', async () => {
  const f = fixture(true);
  await f.prepare();
  f.server.assignmentId = randomUUID();
  const saved = f.h.stored();
  await f.press('Nộp kết quả');
  assert.equal(f.posts.length + f.uploads.length, 0);
  assert.deepEqual(f.h.stored(), saved);
  const old = fixture();
  delete saved.measurementBinding;
  await old.h.runtime.write(saved);
  old.render(); await old.flush();
  assert.equal(old.button('Lưu số đo'), undefined);
  assert.deepEqual(old.h.stored(), saved);
});

test('lost response retains exact intent and bad readback never posts again', async () => {
  const f = fixture();
  await f.prepare(); f.faults.timeout = true;
  await f.press('Nộp kết quả');
  assert.equal(f.h.stored().command.phase, 'pending');
  f.faults.timeout = false; f.faults.receipt = true;
  await f.press('Kiểm tra và thử gửi lại');
  assert.deepEqual(f.posts[0], f.posts[1]);
  assert.equal(f.h.stored().command.phase, 'acknowledged');
  f.faults.receipt = false;
  await f.press('Kiểm tra kết quả');
  assert.equal(f.posts.length, 2);
  assert.equal(f.h.stored().command.phase, 'confirmed');
});
