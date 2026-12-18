import { reporterContext, assertReporterContext, openReporterRecoveryPartition } from './uploads';
import { fetchMe } from '../api/authApi';
import { getOwnReportReal } from '../api/reporterApi';
import { openDatabase, initDatabase, getDraftsByKind } from '../offline/database';
import { isStartedReporterCommand, type ReporterDraft } from './reporter';
import { REPORTER_CAPTURE_POLICY } from '../api/reporterValidation';

export interface HistoricalReporterCommand {
  id: string;
  kind: 'create' | 'supplement';
  started: boolean;
  updatedAt: string;
}
const partitionFor = (draft: ReporterDraft) =>
  `reporter-v2:${JSON.stringify([draft.provenance.environment, draft.ownerId, draft.provenance.session])}`;
function isActiveSlot(key: string, draft: ReporterDraft) {
  const partition = partitionFor(draft);
  return key === `reporter-pending-v3:${partition}` || key === `reporter-pending-v2:${partition}` ||
    key.startsWith(`reporter-command-v1:${partition}:`);
}
let database: ReturnType<typeof openDatabase> | undefined;
let initialized: Promise<void> | undefined;
async function candidates() {
  const context = reporterContext();
  if (!context.ownerId || !context.session) throw new Error('auth_required');
  const me = await fetchMe();
  assertReporterContext(context);
  if (me.id !== context.ownerId || me.role !== 'REPORTER') throw new Error('access_forbidden');
  const db = database ?? (database = openDatabase());
  await (initialized ?? (initialized = initDatabase(db).catch(error => { initialized = undefined; throw error; })));
  assertReporterContext(context);
  const rows = await getDraftsByKind<ReporterDraft>(db, 'reporter_pending_v1');
  assertReporterContext(context);
  const owned = rows.filter(({ payload: p }) => p && p.ownerId === context.ownerId &&
    p.provenance?.environment === context.environment && p.provenance.session);
  const slots = new Map(owned.map(({ id, payload }) => [id, payload]));
  const retired = new Set(owned.filter(({ payload }) => {
    if (!payload.retired) return false;
    if (!payload.replacementSlot || payload.resultReportId) return true;
    // A crash after archival can leave the old command in the active slot.
    // Keep recovery available until a different draft is saved in that slot.
    const replacement = slots.get(payload.replacementSlot);
    return Boolean(replacement && replacement.id !== payload.id);
  }).map(({ payload }) => payload.id));
  return { context, rows: owned.filter(({ id, payload: p }) => !retired.has(p.id) && isActiveSlot(id, p) &&
    (isStartedReporterCommand(p) || (p.capturePolicy === REPORTER_CAPTURE_POLICY && (p.description.trim() || p.photos.length)))) };
}

/** No payload, media URI, key or signed URL leaves this read-only module. */
export async function listHistoricalReporterCommands(): Promise<HistoricalReporterCommand[]> {
  const { rows } = await candidates();
  const seen = new Set<string>();
  return rows.flatMap(row => {
    const draft = row.payload;
    if (seen.has(draft.id)) return [];
    seen.add(draft.id);
    return [{ id: draft.id, kind: draft.targetReportId ? 'supplement' : 'create',
      started: isStartedReporterCommand(draft), updatedAt: row.updated_at }];
  });
}

/** Explicit user choice; read and authenticate only. Sending requires a second
 * action in the existing form, with the original body, key and upload ledger. */
export async function openHistoricalReporterCommand(id: string, isCurrent: () => boolean = () => true): Promise<{ kind: 'create' | 'supplement'; reportId?: string; isCurrent: () => boolean }> {
  const { context, rows } = await candidates();
  const row = rows.find(row => row.payload.id === id);
  if (!row) throw { code: 'access_forbidden', status: 403 };
  const draft = row.payload;
  if (draft.targetReportId) {
    const found = await getOwnReportReal(draft.targetReportId);
    assertReporterContext(context);
    if (found.report.id !== draft.targetReportId) throw { code: 'access_forbidden', status: 403 };
  }
  assertReporterContext(context);
  if (!isCurrent()) throw { code: 'submission_paused' };
  openReporterRecoveryPartition(context, draft.provenance.session!, row.id);
  const openedContext = reporterContext();
  const stillCurrent = () => { try { assertReporterContext(openedContext); return true; } catch { return false; } };
  return draft.targetReportId ? { kind: 'supplement', reportId: draft.targetReportId, isCurrent: stillCurrent }
    : { kind: 'create', isCurrent: stillCurrent };
}

export async function checkHistoricalReporterCommand(id: string): Promise<{ status: 'BE_RECEIPT_REQUIRED'; resourceReadable: boolean }> {
  const { context, rows } = await candidates();
  const row = rows.find(row => row.payload.id === id);
  if (!row) throw new Error('access_forbidden');
  const reportId = row.payload.resultReportId ?? row.payload.targetReportId;
  let resourceReadable = false;
  if (reportId) {
    const found = await getOwnReportReal(reportId);
    assertReporterContext(context);
    resourceReadable = found.report.id === reportId;
  }
  // Reading the resource does not prove that this particular command committed.
  // Keep UNKNOWN untouched until an authoritative command receipt is available.
  return { status: 'BE_RECEIPT_REQUIRED', resourceReadable };
}
