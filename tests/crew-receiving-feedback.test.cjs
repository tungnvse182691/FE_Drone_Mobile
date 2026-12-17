const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { randomUUID } = require('node:crypto');
const { screen, deferred } = require('./helpers/roadfe-screen.cjs');

function load(file, modules = {}) {
  const module = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  vm.runInNewContext(source, { module, exports: module.exports, require: name => modules[name] ?? {} });
  return module.exports;
}
const crewApi = load('src/api/crewApi.ts', { axios: require('axios') });
const draft = load('src/api/crewReceivingDraft.ts', { './crewApi': crewApi });
const { assessReceivingAck, receivingSourceChanged } = load('src/api/crewReceivingWorkflow.ts', {
  './crewApi': crewApi, './crewReceivingDraft': draft,
});
const identity = { projectId: randomUUID(), actor: randomUUID() };
const sourceId = randomUUID();
const request = {
  id: randomUUID(), projectId: identity.projectId, responsibleActorId: identity.actor, responsibleRole: 'RepairCrew',
  kind: 'CrewSupplement', sourceKind: 'RepairReview', sourceId, sourceVersion: sourceId.replaceAll('-', ''), scopeId: randomUUID(),
  requestedAt: '2026-11-23T10:00:00Z', waitingSeconds: 60, completedAt: null, version: 'AAAAAAAAB9E=',
  receivingState: 'Chưa xác nhận nhận', acknowledgmentId: null, acknowledgedBy: null, acknowledgedAt: null,
};
const receipt = {
  ...request, acknowledgmentId: randomUUID(), acknowledgedBy: identity.actor, acknowledgedAt: '2026-11-23T10:01:00Z',
  receivingState: 'Đã nhận yêu cầu',
};
const detail = (view = request, action = assessReceivingAck(view, identity) === 'PENDING' ? 'acknowledge' : null) =>
  ({ view, action, blocked: null, sourceChanged: false });

function mount(component, overrides = {}) {
  const calls = { projects: 0, list: 0, ack: 0 };
  const modules = {
    '../../src/components/AppHeader': { AppHeader: 'AppHeader' },
    '../../src/components/Card': { Card: 'Card' },
    '../../src/components/Chip': { Chip: 'Chip' },
    '../../src/components/EmptyState': { EmptyState: 'EmptyState' },
    '../../src/components/Toast': { Toast: 'Toast' },
    '../../src/api/crewReceivingDraft': {
      currentReceivingIdentity: () => identity,
      sameReceivingIdentity: () => true,
    },
    '../../src/api/crewReceivingWorkflow': {
      assessReceivingAck,
      receivingSourceChanged,
      discoverReceivingProjects: async () => { calls.projects++; return { items: [{ projectId: identity.projectId, projectCode: 'TEST', name: 'Test project' }], nextCursor: null }; },
      listReceiving: async () => { calls.list++; return { items: [request], continuation: 'next-page', needsReviewIds: [] }; },
      readReceivingForAck: async () => detail(),
      receivingErrorMessage: e => e.message,
      acknowledgeReceiving: async () => { calls.ack++; return receipt; },
      ...overrides,
    },
  };
  const ui = screen('app/(crew)/receiving.tsx', { expose: component, exportName: component, props: { identity }, modules });
  ui.render();
  return { ui, calls };
}
const text = ui => JSON.stringify(ui.nodes().filter(n => n.type === 'Text').map(n => n.props.children));

test('Project refresh is secondary and remains available in help and error recovery', async () => {
  const { ui, calls } = mount('ReceivingProjects');
  await ui.flush();
  assert.equal(ui.nodes().some(n => n.props?.title === 'Cập nhật dự án'), false);
  ui.nodes().find(n => n.type === 'Pressable' && n.props.accessibilityState?.expanded === false).props.onPress();
  await ui.flush();
  await ui.press('Cập nhật dự án'); await ui.flush();
  assert.equal(calls.projects, 2);
  const failed = mount('ReceivingProjects', { discoverReceivingProjects: async () => { throw Error('Network unavailable'); } }).ui;
  await failed.flush();
  assert.ok(failed.nodes().some(n => n.props?.title === 'Cập nhật dự án'));
});

test('Request refresh and pagination keep separate actions; ACK feedback stays inline and clears on Back', async () => {
  const { ui, calls } = mount('ReceivingRequests');
  await ui.flush();
  await ui.press('Làm mới yêu cầu'); await ui.flush();
  await ui.press('Tải thêm yêu cầu'); await ui.flush();
  assert.equal(calls.list, 3);
  ui.nodes().find(n => n.type === 'Pressable' && n.props.accessibilityLabel?.includes('Chưa xác nhận')).props.onPress();
  await ui.flush();
  await ui.press('Xác nhận đã tiếp nhận yêu cầu'); await ui.flush();
  assert.equal(calls.ack, 1);
  assert.match(text(ui), /Máy chủ đã xác nhận/);
  assert.ok(ui.nodes().some(n => n.type === 'View' && n.props.accessibilityLiveRegion === 'polite'));
  assert.equal(ui.nodes().some(n => n.type === 'Toast'), false);
  assert.equal(ui.nodes().find(n => n.props?.title === 'Đã xác nhận').props.disabled, true);
  ui.nodes().find(n => n.props?.accessibilityLabel === 'Quay lại danh sách').props.onPress();
  await ui.flush();
  assert.doesNotMatch(text(ui), /Máy chủ đã xác nhận/);
});

test('Detail read failure is an inline alert and retry reads the same request', async () => {
  let reads = 0;
  const { ui, calls } = mount('ReceivingRequests', { readReceivingForAck: async (_identity, id) => {
    assert.equal(id, request.id);
    if (reads++ === 0) throw Error('Không đọc được yêu cầu');
    return detail();
  } });
  await ui.flush();
  ui.nodes().find(n => n.type === 'Pressable').props.onPress(); await ui.flush();
  assert.ok(ui.nodes().some(n => n.props?.accessibilityRole === 'alert'));
  assert.match(text(ui), /Không đọc được yêu cầu/);
  await ui.press('Tải lại chi tiết yêu cầu'); await ui.flush();
  assert.equal(reads, 2);
  assert.doesNotMatch(text(ui), /Không đọc được yêu cầu/);
  assert.equal(calls.ack, 0);
});
test('Receiving shows the H01 deadline and business source without exposing UUIDs', async () => {
  const real = { ...request, currentDueAt: '2026-12-06T10:00:00Z' };
  const {ui,calls}=mount('ReceivingRequests',{listReceiving:async()=>({items:[real],continuation:null,needsReviewIds:[]}),readReceivingForAck:async()=>detail(real)});
  await ui.flush();
  assert.equal(text(ui).includes(real.id), false);
  assert.match(text(ui), /Hạn xử lý/);
  ui.nodes().find(n=>n.type==='Pressable').props.onPress();await ui.flush();
  assert.match(text(ui), /Hạn xử lý/);
  assert.match(text(ui), /Lượt sửa đã nộp/);
  for (const id of [real.id, real.sourceId, real.scopeId]) assert.equal(text(ui).includes(id), false);
  assert.equal(ui.nodes().some(n => n.props.title === 'Chi tiết kỹ thuật'), false);
  assert.equal(calls.ack, 0);
});
test('Unknown ACK outcome stays inline and a read-only retry never posts', async () => {
  const pending = deferred();
  let writes = 0;
  const {ui}=mount('ReceivingRequests',{
    acknowledgeReceiving: async () => { writes++; return pending.promise; },
    readReceivingForAck: async () => detail(request, writes ? 'retry' : 'acknowledge'),
  });
  await ui.flush();ui.nodes().find(n=>n.type==='Pressable').props.onPress();await ui.flush();
  await ui.press('Xác nhận đã tiếp nhận yêu cầu'); await ui.flush();
  pending.reject(Error('Chưa xác nhận được kết quả'));
  await ui.flush();
  assert.match(text(ui), /Chưa xác nhận được kết quả/);
  assert.doesNotMatch(text(ui), /Máy chủ đã xác nhận/);
  assert.equal(ui.nodes().find(n => n.props.title === 'Đang đối soát').props.disabled, true);
  await ui.press('Tải lại chi tiết yêu cầu'); await ui.flush();
  assert.equal(writes, 1);
  assert.equal(ui.nodes().find(n => n.props.title === 'Thử lại xác nhận').props.disabled, false);
});

test('Partial, foreign, malformed and contradictory ACKs agree across list, timing and detail', async () => {
  for (const malformed of [
    { ...request, acknowledgedAt: receipt.acknowledgedAt },
    { ...receipt, acknowledgedBy: randomUUID() },
    { ...receipt, acknowledgmentId: 'not-a-guid' },
    { ...receipt, acknowledgedAt: '2026-11-23' },
    { ...receipt, sourceVersion: 'wrong-source' },
    { ...receipt, receivingState: request.receivingState },
  ]) {
    const { ui, calls } = mount('ReceivingRequests', {
      listReceiving: async () => ({ items: [malformed], continuation: null, needsReviewIds: [] }),
      readReceivingForAck: async () => detail(malformed),
    });
    await ui.flush();
    const card = ui.nodes().find(n => n.props.accessibilityLabel?.includes('Đang đối soát'));
    assert.ok(card);
    assert.match(text(ui), /Cần kiểm tra lại thời điểm xác nhận/);
    assert.doesNotMatch(text(ui), /Đã xác nhận/);
    card.props.onPress();
    await ui.flush();
    assert.doesNotMatch(text(ui), /Đã xác nhận/);
    assert.equal(ui.nodes().find(n => n.props.title === 'Đang đối soát').props.disabled, true);
    assert.equal(calls.ack, 0);
    ui.unmount();
  }
});

test('Readback that still blocks replay leaves confirmation disabled after refresh', async () => {
  let writes = 0;
  const { ui } = mount('ReceivingRequests', {
    acknowledgeReceiving: async () => { writes++; throw Error('Chưa xác nhận được kết quả'); },
    readReceivingForAck: async () => writes
      ? { view: request, action: null, blocked: Error('Yêu cầu đã thay đổi') }
      : detail(),
  });
  await ui.flush();
  ui.nodes().find(n => n.type === 'Pressable').props.onPress();
  await ui.flush();
  await ui.press('Xác nhận đã tiếp nhận yêu cầu');
  await ui.flush();
  await ui.press('Tải lại chi tiết yêu cầu');
  await ui.flush();
  assert.equal(writes, 1);
  assert.match(text(ui), /Yêu cầu đã thay đổi/);
  assert.equal(ui.nodes().find(n => n.props.title === 'Đang đối soát').props.disabled, true);
});

test('A source conflict detected in detail also suppresses a valid-looking list ACK without another read', async () => {
  let reads = 0;
  const { ui, calls } = mount('ReceivingRequests', {
    listReceiving: async () => ({ items: [receipt], continuation: null, needsReviewIds: [] }),
    readReceivingForAck: async () => {
      reads++;
      return { view: receipt, action: null, blocked: Error('Nguồn yêu cầu hiện tại khác với lần xác nhận đã lưu'), sourceChanged: true };
    },
  });
  await ui.flush();
  const card = ui.nodes().find(n => n.props.accessibilityLabel?.includes('Đã xác nhận'));
  assert.ok(card);
  card.props.onPress();
  await ui.flush();
  assert.doesNotMatch(text(ui), /Đã xác nhận/);
  ui.nodes().find(n => n.props.accessibilityLabel === 'Quay lại danh sách').props.onPress();
  await ui.flush();
  assert.ok(ui.nodes().some(n => n.props.accessibilityLabel?.includes('Đang đối soát')));
  assert.doesNotMatch(text(ui), /Đã xác nhận/);
  assert.equal(reads, 1);
  assert.equal(calls.ack, 0);
});

test('A persisted source conflict suppresses the list ACK on first load', async () => {
  const { ui, calls } = mount('ReceivingRequests', {
    listReceiving: async () => ({ items: [receipt], continuation: null, needsReviewIds: [receipt.id] }),
  });
  await ui.flush();
  assert.ok(ui.nodes().some(node => node.props.accessibilityLabel?.includes('Đang đối soát')));
  assert.doesNotMatch(text(ui), /Đã xác nhận/);
  assert.equal(calls.ack, 0);
});
