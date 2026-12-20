const assert = require('node:assert/strict');
const { test } = require('node:test');
const { capturePhoto, deferred, harness, screen } = require('./helpers/roadfe-screen.cjs');
const { cameraDraftFixture, validCaptureGpsMock } = require('./helpers/reporter-capture-fixture.cjs');

const reportId = '89e9b452-1111-4111-8111-123456789abc';
const request = { requestId: 'w09-current', reasonCode: 'UNCLEAR_PHOTO', message: 'Chụp gần vị trí nứt.' };
const editTitle = 'Nội dung bổ sung';
const sendTitle = 'Gửi bổ sung';
const replayTitle = 'Đối soát lần gửi bổ sung';
const readbackTitle = 'Đối soát hồ sơ đã gửi';
const startRequestTitle = 'Tạo nháp theo yêu cầu';
const renewTitle = 'Tạo bản bổ sung mới để xem lại';

function fixture({ rows, intent, activeRequest = request, routingStatus = 'UNASSIGNED', routeRequestId, etag = '"v1"', evidence = [] } = {}) {
  const server = { activeRequest, routingStatus, etag, evidence, progressReportId: reportId, resourceId: reportId };
  const reads = [];
  const readReport = async id => {
    reads.push(['M12', id]);
    return { report: { id: server.resourceId, evidence: server.evidence,
      ...(server.routingStatus === undefined ? {} : { routingStatus: server.routingStatus }),
      createdAt: '2026-12-14T01:00:00Z' }, etag: server.etag };
  };
  const readProgress = async id => {
    reads.push(['M13', id]);
    if (server.progressError) throw server.progressError;
    return { reportId: server.progressReportId, supplementRequest: server.activeRequest, items: [], completed: 0, total: 0, complete: false };
  };
  const api = { getOwnReportReal: readReport, getReporterProgressReal: readProgress };
  const s = screen('app/(reporter)/report-supplement.tsx', { rows, api, gps: validCaptureGpsMock(),
    params: { reportId, intent, supplementRequestId: routeRequestId } });
  Object.assign(s.h.api, api);
  s.h.login();
  const store = () => s.reporter.useReporterStore.getState();
  const load = async () => { s.render(); await s.flush(); };
  const button = title => s.nodes().find(node => node.type === 'Button' && node.props.title === title);
  const archived = id => [...s.h.rows.entries()].filter(([key]) => key.startsWith('reporter-history-v1:'))
    .map(([, row]) => {
      const { replacementSlot, ...draft } = JSON.parse(row.payload);
      return draft;
    }).find(draft => draft.id === id);
  const seed = async ({ requested = true, submitRequested = false } = {}) => store().savePendingDraft(cameraDraftFixture({
    targetReportId: reportId, supplementRequestId: requested ? request.requestId : undefined, ifMatch: '"v1"',
    description: 'Cần đối chiếu vết nứt tấm bê tông', photos: [{ uri: 'old-a.jpg', fileName: 'old-a.jpg',
      mediaType: 'image/jpeg', capturedAt: '2026-12-14T02:00:00Z' }], submitRequested,
  }));
  return { s, store, server, reads, load, button, archived, seed };
}

test('voluntary supplement survives lost response and replays the original version after routing changes', async () => {
  const first = fixture({ intent: 'voluntary', activeRequest: null });
  await first.seed({ requested: false, submitRequested: true });
  const posts = [];
  first.s.h.api.submitReportSupplementReal = async (...args) => {
    posts.push(structuredClone(args));
    throw { code: 'ERR_NETWORK' };
  };
  await first.load();
  await first.s.press(sendTitle);
  await first.s.flush();
  const old = structuredClone(first.store().pendingDraft);
  assert.equal(old.commandOutcome, 'UNKNOWN_OUTCOME');
  assert.deepEqual(first.reads, [['M12', reportId]]);
  first.s.unmount();

  const resumed = fixture({ rows: first.s.h.rows, intent: 'voluntary', routingStatus: 'ASSIGNED',
    etag: '"v2"', evidence: old.request.evidence });
  resumed.s.h.api.submitReportSupplementReal = async (...args) => {
    posts.push(structuredClone(args));
    return { report: { id: reportId } };
  };
  await resumed.load();
  assert.equal(posts.length, 1);
  await resumed.s.press(replayTitle);
  await resumed.s.flush();
  assert.equal(posts.length, 2);
  assert.deepEqual(posts[0], [reportId, old.request, old.commandKey, '"v1"']);
  assert.deepEqual(posts[1], posts[0]);
  assert.equal(resumed.store().pendingDraft, null);
  assert.ok(resumed.reads.every(([api]) => api === 'M12'));
  resumed.s.unmount();
});

test('voluntary renewal after 412 verifies the current report version without an M13 call', async () => {
  const f = fixture({ intent: 'voluntary', routingStatus: 'ASSIGNED' });
  await f.seed({ requested: false, submitRequested: true });
  f.s.h.api.submitReportSupplementReal = async () => {
    f.server.etag = '"v2"';
    throw { status: 412, code: 'concurrency_conflict' };
  };
  await f.load();
  await f.s.press(sendTitle);
  await f.s.flush();
  const old = structuredClone(f.store().pendingDraft);
  assert.equal(old.commandOutcome, 'REJECTED');
  await f.s.press(renewTitle);
  await f.s.flush();
  const next = f.store().pendingDraft;
  assert.equal(next.ifMatch, '"v2"');
  assert.notEqual(next.commandKey, old.commandKey);
  assert.equal(f.archived(old.id).commandKey, old.commandKey);
  assert.ok(f.reads.every(([api]) => api === 'M12'));
  f.s.unmount();
});

test('voluntary entry never converts a stored W09 command when progress is unavailable', async () => {
  const f = fixture({ intent: 'voluntary' });
  const draft = await f.seed({ requested: true, submitRequested: true });
  f.server.progressError = { status: 404 };
  await f.load();
  assert.deepEqual(f.reads, [['M12', reportId], ['M13', reportId]]);
  assert.equal(f.store().pendingDraft.commandKey, draft.commandKey);
  assert.equal(f.store().pendingDraft.supplementRequestId, request.requestId);
  assert.ok(f.s.nodes().some(n => n.props.testID === 'm13-supplement-error'));
  assert.notEqual(f.button(sendTitle)?.props.disabled, false);
  f.s.unmount();
});

test('M14 lost W09 reply replays the original command after restart and same-Report M12/M13', async () => {
  const first = fixture({ routeRequestId: request.requestId });
  await first.seed({ submitRequested: true });
  const commands = [];
  first.s.h.api.submitReportSupplementReal = async (...args) => {
    commands.push(structuredClone(args));
    throw { code: 'ERR_NETWORK' };
  };
  await assert.rejects(first.store().submitPendingDraft());
  const old = structuredClone(first.store().pendingDraft);
  assert.equal(old.commandOutcome, 'UNKNOWN_OUTCOME');
  first.s.unmount();

  const resumed = fixture({ rows: first.s.h.rows, routeRequestId: request.requestId, activeRequest: null,
    routingStatus: 'ASSIGNED', etag: '"v2"', evidence: old.request.evidence });
  resumed.s.h.api.submitReportSupplementReal = async (...args) => {
    commands.push(structuredClone(args));
    return { report: { id: reportId } };
  };
  await resumed.load();
  assert.equal(commands.length, 1, 'opening the draft only reads current scope');
  assert.equal(resumed.button(replayTitle)?.props.disabled, false);
  assert.equal(resumed.s.nodes().some(node => node.props.testID === 'add-photo'), false);
  await resumed.s.press(replayTitle);
  await resumed.s.flush();
  assert.equal(commands.length, 2);
  assert.deepEqual(commands[0], commands[1]);
  assert.deepEqual(commands[1], [reportId, old.request, old.commandKey, '"v1"']);
  assert.equal(resumed.store().pendingDraft, null);
  assert.equal(resumed.archived(old.id).resultReportId, reportId);
  assert.equal(resumed.s.nav.at(-1).params.reportId, reportId);
  resumed.s.unmount();
});

test('M14 unknown W09 outcome retains its original command when M13 belongs to a different Report', async () => {
  const f = fixture({ routeRequestId: request.requestId });
  await f.seed({ submitRequested: true });
  const commands = [];
  f.s.h.api.submitReportSupplementReal = async (...args) => {
    commands.push(structuredClone(args));
    throw { code: 'ERR_NETWORK' };
  };
  await assert.rejects(f.store().submitPendingDraft());
  const original = structuredClone(f.store().pendingDraft);
  Object.assign(f.server, { activeRequest: null, etag: '"v2"', progressReportId: 'different-report' });
  await f.load();
  assert.equal(f.button(replayTitle), undefined);
  assert.equal(f.button(sendTitle)?.props.disabled, true);
  await assert.rejects(f.store().submitPendingDraft(), { code: 'draft_locked' });
  assert.deepEqual(commands, [[reportId, original.request, original.commandKey, '"v1"']]);
  assert.deepEqual(structuredClone(f.store().pendingDraft), original);
  f.s.unmount();
});

test('a received M14 receipt requires same-Report evidence readback without another POST or M13 write authority', async () => {
  const f = fixture({ routeRequestId: request.requestId });
  await f.seed({ submitRequested: true });
  let posts = 0;
  f.s.h.api.submitReportSupplementReal = async () => { posts++; return { report: { id: reportId } }; };
  await assert.rejects(f.store().submitPendingDraft(), { code: 'source_not_ready', stage: 'readback' });
  const pending = structuredClone(f.store().pendingDraft);
  assert.equal(pending.resultReportId, reportId);
  f.s.unmount();

  const resumed = fixture({ rows: f.s.h.rows, routeRequestId: request.requestId,
    activeRequest: null, routingStatus: 'ASSIGNED', evidence: pending.request.evidence });
  resumed.server.progressError = { status: 503 };
  resumed.s.h.api.submitReportSupplementReal = async () => { posts++; throw Error('unexpected POST'); };
  await resumed.load();
  assert.equal(resumed.button(readbackTitle)?.props.disabled, false);
  resumed.server.resourceId = 'different-report';
  await assert.rejects(resumed.store().submitPendingDraft(), { code: 'source_not_ready', stage: 'readback' });
  assert.deepEqual(structuredClone(resumed.store().pendingDraft), pending);
  assert.equal(resumed.archived(pending.id), undefined);
  resumed.server.resourceId = reportId;
  await resumed.s.press(readbackTitle);
  await resumed.s.flush();
  assert.equal(posts, 1);
  assert.equal(resumed.store().pendingDraft, null);
  assert.equal(resumed.archived(pending.id).resultReportId, reportId);
  assert.equal(resumed.s.nav.at(-1).params.reportId, reportId);
  resumed.s.unmount();
});

test('a voluntary draft stays separate until the Reporter starts a fresh W09 draft explicitly', async () => {
  const f = fixture({ routeRequestId: request.requestId, etag: '"v2"' });
  const old = JSON.parse(JSON.stringify(await f.seed({ requested: false })));
  await f.load();
  assert.equal(f.button(sendTitle)?.props.disabled, true);
  assert.equal(f.s.nodes().some(node => node.props.testID === 'add-photo'), false);
  assert.deepEqual(structuredClone(f.store().pendingDraft), old);
  await assert.rejects(f.store().savePendingDraft({ descriptionOnly: 'Wrong lineage', targetReportId: reportId,
    supplementRequestId: request.requestId, ifMatch: '"v2"' }), { code: 'draft_locked' });
  await f.s.press(startRequestTitle);
  await f.s.flush();
  const next = f.store().pendingDraft;
  assert.equal(next.supplementRequestId, request.requestId);
  assert.equal(next.ifMatch, '"v2"');
  assert.notEqual(next.commandKey, old.commandKey);
  assert.equal(next.description, '');
  assert.equal(next.photos.length, 0);
  assert.equal(next.submitRequested, false);
  assert.deepEqual(f.archived(old.id), { ...old, retired: true });
  assert.equal(f.button(sendTitle)?.props.disabled, true);
  f.s.unmount();
});

test('first 412 with the same W09 can be renewed explicitly after readback with fresh capture and key', async () => {
  const f = fixture({ routeRequestId: request.requestId });
  await f.seed({ submitRequested: true });
  let posts = 0;
  f.s.h.api.submitReportSupplementReal = async () => {
    posts++;
    f.server.etag = '"v2"';
    throw { status: 412, code: 'concurrency_conflict' };
  };
  await f.load();
  await f.s.press(sendTitle);
  await f.s.flush();
  const old = structuredClone(f.store().pendingDraft);
  assert.equal(old.commandOutcome, 'REJECTED');
  await f.s.press(renewTitle);
  await f.s.flush();
  const next = f.store().pendingDraft;
  assert.equal(posts, 1);
  assert.equal(next.supplementRequestId, request.requestId);
  assert.equal(next.ifMatch, '"v2"');
  assert.notEqual(next.commandKey, old.commandKey);
  assert.equal(next.description, old.description);
  assert.equal(next.photos.length, 0);
  assert.equal(next.coords, null);
  assert.equal(next.submitRequested, false);
  assert.deepEqual(f.archived(old.id), { ...old, retired: true });
  assert.equal(f.button(sendTitle)?.props.disabled, true);
  await f.s.tap('add-photo');
  await f.s.flush();
  await capturePhoto(f.s, 'file://cache/new-a.jpg');
  await f.s.flush();
  assert.equal(f.store().pendingDraft.photos[0].locationSource, 'CAPTURE');
  assert.notEqual(f.store().pendingDraft.photos[0].uri, old.photos[0].uri);
  assert.equal(f.button(sendTitle)?.props.disabled, false);
  f.s.unmount();
});

test('a rejected voluntary M14 can be set aside when a W09 now requires fresh evidence', async () => {
  const f = fixture({ activeRequest: null });
  await f.seed({ requested: false, submitRequested: true });
  f.s.h.api.submitReportSupplementReal = async () => {
    Object.assign(f.server, { activeRequest: request, etag: '"v2"' });
    throw { status: 412, code: 'concurrency_conflict' };
  };
  await f.load();
  await f.s.press(sendTitle);
  await f.s.flush();
  const old = structuredClone(f.store().pendingDraft);
  assert.equal(old.commandOutcome, 'REJECTED');
  assert.equal(old.supplementRequestId, undefined);
  await f.s.press(startRequestTitle);
  await f.s.flush();
  const next = f.store().pendingDraft;
  assert.equal(next.supplementRequestId, request.requestId);
  assert.equal(next.ifMatch, '"v2"');
  assert.equal(next.photos.length, 0);
  assert.notEqual(next.commandKey, old.commandKey);
  assert.deepEqual(f.archived(old.id), { ...old, retired: true });
  f.s.unmount();
});

test('a W09 issued while renewing a rejected voluntary M14 prevents voluntary rotation', async () => {
  const f = fixture({ activeRequest: null });
  await f.seed({ requested: false, submitRequested: true });
  f.s.h.api.submitReportSupplementReal = async () => { throw { status: 412, code: 'concurrency_conflict' }; };
  await assert.rejects(f.store().submitPendingDraft());
  const old = structuredClone(f.store().pendingDraft);
  const read = f.s.h.api.getOwnReportReal;
  f.server.etag = '"v2"';
  f.s.h.api.getOwnReportReal = async id => {
    const found = await read(id);
    f.server.activeRequest = request;
    return found;
  };
  await assert.rejects(f.store().renewSupplementDraft(), { code: 'draft_locked' });
  assert.deepEqual(structuredClone(f.store().pendingDraft), old);
  assert.equal(f.archived(old.id), undefined);
  assert.deepEqual(f.reads.slice(-2), [['M12', reportId], ['M13', reportId]]);
  f.s.unmount();
});

test('an interrupted replacement keeps the old W09 command recoverable after a new login', async () => {
  const rows = new Map();
  let refuseReplacement = false;
  const database = {
    openDatabase: () => ({}), initDatabase: async () => {},
    saveDraft: async (_, id, kind, payload) => {
      if (refuseReplacement && id.startsWith('reporter-pending-v3:')) throw Error('fixture interrupted pointer write');
      rows.set(id, { payload: JSON.stringify(payload), kind });
    },
    getDraft: async (_, id) => rows.has(id) ? JSON.parse(rows.get(id).payload) : null,
    getDraftsByKind: async (_, kind) => [...rows].filter(([, row]) => row.kind === kind)
      .map(([id, row]) => ({ id, payload: JSON.parse(row.payload), updated_at: '2026-12-14T00:00:00Z' })),
  };
  const h = harness({ rows, modules: { '../offline/database': database } });
  h.login();
  const store = h.load('src/store/reporter.ts').useReporterStore.getState;
  const uploads = h.load('src/store/uploads.ts');
  h.load('src/api/authApi.ts').fetchMe = async () => ({ id: 'actor', role: 'REPORTER' });
  const draft = await store().savePendingDraft(cameraDraftFixture({ targetReportId: reportId, supplementRequestId: request.requestId, ifMatch: '"v1"',
    description: 'Giữ lệnh cũ', photos: [{ uri: 'old-a.jpg', fileName: 'old-a.jpg', mediaType: 'image/jpeg',
      capturedAt: '2026-12-14T02:00:00Z' }], submitRequested: true }));
  const old = JSON.parse(JSON.stringify({ ...draft, commandOutcome: 'REJECTED',
    rejection: { status: 412, code: 'concurrency_conflict' },
    request: { description: draft.description, evidence: [{ fileId: 'old-file', fileVersion: 'v1' }] } }));
  await database.saveDraft({}, `reporter-pending-v3:${uploads.reporterContext().partition}`, 'reporter_pending_v1', old);
  h.api.getOwnReportReal = async id => ({ report: { id, evidence: [], routingStatus: 'UNASSIGNED' }, etag: '"v2"' });
  h.api.getReporterProgressReal = async id => ({ reportId: id, supplementRequest: request });
  refuseReplacement = true;
  const review = { draftId: old.id, reportId, requestId: request.requestId, isCurrent: () => true };
  await assert.rejects(store().renewSupplementDraft(review), /interrupted pointer write/);
  h.logout();
  h.changeAuth({ status: 'AUTHENTICATED', token: h.jwt('actor', 'new-session'), user: { id: 'actor', role_code: 'REPORTER' } });
  const recovery = h.load('src/store/reporterRecovery.ts');
  assert.deepEqual((await recovery.listHistoricalReporterCommands()).map(command => command.id), [old.id]);
  await recovery.openHistoricalReporterCommand(old.id);
  assert.deepEqual(structuredClone(await store().restoreStartedCommand()), old);
  assert.notEqual(uploads.reporterContext().storageSession, uploads.reporterContext().session);
  refuseReplacement = false;
  const replacement = await store().renewSupplementDraft(review);
  assert.deepEqual((await recovery.listHistoricalReporterCommands()).map(command => command.id), [replacement.id]);
});

for (const [label, activeRequest, response] of [
  ['M12 missing routing', null, { routingStatus: undefined }],
  ['M12 invalid routing', request, { routingStatus: 'NEEDS_SUPPLEMENT' }],
  ['M12 assigned routing', request, { routingStatus: 'ASSIGNED' }],
  ['M13 failed', null, { progressError: { status: 503 } }],
  ['M13 wrong Report', null, { progressReportId: 'different-report' }],
]) test(`M14 deep link cannot start a new mutation with ${label}`, async () => {
  const f = fixture({ activeRequest, routeRequestId: activeRequest?.requestId });
  await f.seed({ requested: Boolean(activeRequest), submitRequested: true });
  Object.assign(f.server, response);
  const original = JSON.parse(JSON.stringify(f.store().pendingDraft));
  const persisted = [...f.s.h.rows];
  let posts = 0;
  f.s.h.api.submitReportSupplementReal = async () => { posts++; throw Error('unexpected POST'); };
  await f.load();
  assert.equal(f.button(sendTitle)?.props.disabled, true);
  await f.s.press(sendTitle);
  await f.s.flush();
  assert.equal(posts, 0);
  assert.deepEqual(structuredClone(f.store().pendingDraft), original);
  assert.deepEqual([...f.s.h.rows], persisted);
  assert.deepEqual(f.reads, [['M12', reportId], ['M13', reportId]]);
  f.s.unmount();
});

for (const [label, routingStatus, activeRequest] of [
  ['confirms W08 routing', 'ASSIGNED', null],
  ['retains ambiguity when a W09 is active', 'UNASSIGNED', request],
]) test(`M14 scope conflict reads M12 and M13 before resolving the UI and ${label}`, async () => {
  const f = fixture({ activeRequest: null });
  await f.seed({ requested: false, submitRequested: true });
  let posts = 0;
  f.s.h.api.submitReportSupplementReal = async () => {
    posts++;
    Object.assign(f.server, { routingStatus, activeRequest });
    throw { response: { status: 409, data: { code: 'reference_scope_conflict' } } };
  };
  await f.load();
  await f.s.press(sendTitle);
  await f.s.flush();
  assert.equal(posts, 1);
  assert.deepEqual(f.reads.slice(-2), [['M12', reportId], ['M13', reportId]]);
  assert.equal(f.s.nodes().some(node => node.props.testID === 'supplement-dispatched-notice'), routingStatus === 'ASSIGNED');
  assert.equal(f.s.nodes().some(node => node.props.testID === 'supplement-scope-conflict'), routingStatus !== 'ASSIGNED');
  assert.ok(f.button(sendTitle)?.props.disabled ?? f.button(replayTitle)?.props.disabled);
  assert.equal(f.store().pendingDraft.rejection?.code, 'reference_scope_conflict');
  assert.equal(f.store().pendingDraft.commandOutcome, 'REJECTED');
  assert.equal(f.button(renewTitle), undefined);
  f.s.unmount();

  const reopened = fixture({ rows: f.s.h.rows, activeRequest, routingStatus });
  await reopened.load();
  assert.ok(reopened.button(sendTitle)?.props.disabled ?? reopened.button(replayTitle)?.props.disabled);
  reopened.s.unmount();
});

test('M14 recovery fails closed on a wrong Report or crossed session during M12 revalidation', async () => {
  const f = fixture();
  await f.seed({ submitRequested: true });
  f.s.h.api.submitReportSupplementReal = async () => { throw { code: 'ERR_NETWORK' }; };
  await assert.rejects(f.store().submitPendingDraft());
  let posts = 0;
  f.s.h.api.submitReportSupplementReal = async () => { posts++; return { report: { id: reportId } }; };
  f.s.h.api.getOwnReportReal = async () => ({ report: { id: 'different-report', evidence: [] }, etag: '"v2"' });
  await assert.rejects(f.store().submitPendingDraft());
  assert.equal(posts, 0);

  const pendingRead = deferred();
  f.s.h.api.getOwnReportReal = () => pendingRead.promise;
  const attempt = f.store().submitPendingDraft();
  await new Promise(resolve => setImmediate(resolve));
  f.s.h.login('REPORTER', 'different-actor');
  pendingRead.resolve({ report: { id: reportId, evidence: [] }, etag: '"v2"' });
  await assert.rejects(attempt);
  assert.equal(posts, 0);
  f.s.unmount();
});
