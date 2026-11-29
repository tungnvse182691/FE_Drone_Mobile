import type { OwnReportDto } from '../api/reporterApi';
import type { ReporterDraft, DraftPhoto } from './reporter';
import { openDatabase, initDatabase, getDraftsByKind } from '../offline/database';
import { reporterContext, assertReporterContext } from './uploads';

export type ReporterEvidence = OwnReportDto['evidence'][number] & { captureRole?: DraftPhoto['captureRole'] };
type Binding = { id: string; file_id: string | null; verified_version: string | null };

/** Presentation only, AFTER an authorized own-report GET. The wire has no role/order.
 * Join the archived command's photo -> ledger item -> exact file/version; never
 * infer a role from GPS, response index, timestamps or upload completion order.
 * No media, pending command or API payload is read back into an editable form. */
export async function resolveReporterEvidence(report: Pick<OwnReportDto, 'id' | 'evidence'>): Promise<ReporterEvidence[]> {
  const context = reporterContext();
  const neutral = () => report.evidence.map(item => ({ ...item }));
  if (!context.ownerId || !context.session) return neutral();
  const roles = new Map<string, Set<NonNullable<DraftPhoto['captureRole']>>>();
  try {
    const db = openDatabase();
    await initDatabase(db);
    assertReporterContext(context);
    const rows = await getDraftsByKind<ReporterDraft>(db, 'reporter_pending_v1');
    assertReporterContext(context);
    const partitions = new Map<string, Binding[]>();
    for (const { id, payload: draft } of rows) {
      if (!draft?.retired || draft.ownerId !== context.ownerId || draft.provenance?.environment !== context.environment ||
          !draft.provenance.session || draft.resultReportId !== report.id || !draft.request?.evidence || !Array.isArray(draft.photos)) continue;
      const partition = `reporter-v2:${JSON.stringify([context.environment, context.ownerId, draft.provenance.session])}`;
      if (id !== `reporter-history-v1:${partition}:${draft.id}`) continue;
      let bindings = partitions.get(partition);
      if (!bindings) {
        bindings = await db.getAllAsync<Binding>(
          'SELECT id, file_id, verified_version FROM upload_ledger WHERE partition_id = ?', partition);
        assertReporterContext(context);
        partitions.set(partition, bindings);
      }
      for (const photo of draft.photos) {
        if (!photo.itemId || (photo.captureRole !== 'PRIMARY' && photo.captureRole !== 'SECONDARY')) continue;
        const matches = bindings.filter(item => item.id === photo.itemId);
        if (matches.length !== 1) continue;
        const binding = matches[0];
        if (!binding.file_id || !binding.verified_version || !draft.request.evidence.some(item =>
          item.fileId === binding.file_id && item.fileVersion === binding.verified_version)) continue;
        for (const item of report.evidence) {
          if (item.fileId !== binding.file_id || item.fileVersion !== binding.verified_version ||
              Boolean(item.supplementId) !== Boolean(draft.targetReportId)) continue;
          const known = roles.get(item.id) ?? new Set();
          known.add(photo.captureRole);
          roles.set(item.id, known);
        }
      }
    }
  } catch {
    // Missing/legacy local records cannot prevent authorized server readback.
    assertReporterContext(context);
    return neutral();
  }
  assertReporterContext(context);
  const evidence: ReporterEvidence[] = report.evidence.map(item => {
    const known = roles.get(item.id);
    return { ...item, ...(known?.size === 1 ? { captureRole: [...known][0] } : {}) };
  });
  // Only reorder a fully identified pair in the same original/supplement batch.
  const groups = new Map<string, number[]>();
  evidence.forEach((item, index) => {
    const group = item.supplementId ?? '';
    groups.set(group, [...(groups.get(group) ?? []), index]);
  });
  for (const indices of groups.values()) {
    if (indices.length !== 2) continue;
    const pair = indices.map(index => evidence[index]);
    if (!pair.some(item => item.captureRole === 'PRIMARY') || !pair.some(item => item.captureRole === 'SECONDARY')) continue;
    pair.sort((a, b) => Number(b.captureRole === 'PRIMARY') - Number(a.captureRole === 'PRIMARY'));
    indices.forEach((index, slot) => { evidence[index] = pair[slot]; });
  }
  return evidence;
}

export function reporterEvidenceLabel(item: ReporterEvidence, index: number): string {
  return item.captureRole === 'PRIMARY' ? 'Ảnh chính' : item.captureRole === 'SECONDARY' ? 'Ảnh phụ' : `Ảnh ${index + 1}`;
}
