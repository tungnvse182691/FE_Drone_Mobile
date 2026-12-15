import type { OwnReportDto } from '../api/reporterApi';
import { REPORTER_PRIVATE_PLAINTEXT } from '../api/reporterLocalMedia';
import type { ReporterDraft, DraftPhoto } from './reporter';
import { openDatabase, initDatabase, getDraftsByKind } from '../offline/database';
import { reporterContext, assertReporterContext } from './uploads';

export type ReporterLocalPreview = {
  uri: string; fileName: string; mediaType: 'image/jpeg' | 'image/png'; sizeBytes: number; checksumSha256: string;
};
export type ReporterEvidence = OwnReportDto['evidence'][number] & {
  captureRole?: DraftPhoto['captureRole'];
  localPreview?: ReporterLocalPreview;
};
type Binding = {
  id: string; file_id: string | null; verified_version: string | null;
  uri_local: string; file_name: string; media_type: string; size_bytes: number; checksum_sha256: string;
  media_state: string; media_vault: string | null;
};

function localPreviewFor(photo: DraftPhoto, binding: Binding): ReporterLocalPreview | undefined {
  const { uri, fileName, mediaType, sizeBytes, checksumSha256 } = photo;
  if (photo.storagePolicy !== REPORTER_PRIVATE_PLAINTEXT || photo.vault !== undefined ||
      binding.media_vault !== JSON.stringify(REPORTER_PRIVATE_PLAINTEXT) || binding.media_state !== 'VERIFIED' ||
      binding.uri_local !== uri || binding.file_name !== fileName || binding.media_type !== mediaType ||
      sizeBytes === undefined || binding.size_bytes !== sizeBytes || !checksumSha256 ||
      binding.checksum_sha256 !== checksumSha256 || !/^[a-f0-9]{64}$/.test(checksumSha256) ||
      (mediaType !== 'image/jpeg' && mediaType !== 'image/png')) return undefined;
  return { uri, fileName, mediaType, sizeBytes, checksumSha256 };
}

/** Join the archived command's photo to its exact verified file/version after
 * an authorized own-report GET. Local bytes still require live checks at open. */
export async function resolveReporterEvidence(report: Pick<OwnReportDto, 'id' | 'evidence'>): Promise<ReporterEvidence[]> {
  const context = reporterContext();
  const neutral = () => report.evidence.map(item => ({ ...item }));
  if (!context.ownerId || !context.session) return neutral();
  const roles = new Map<string, Set<NonNullable<DraftPhoto['captureRole']>>>();
  const originals = new Map<string, ReporterLocalPreview | null>();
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
          `SELECT id, file_id, verified_version, uri_local, file_name, media_type, size_bytes,
                  checksum_sha256, media_state, media_vault FROM upload_ledger WHERE partition_id = ?`, partition);
        assertReporterContext(context);
        partitions.set(partition, bindings);
      }
      for (const photo of draft.photos) {
        if (!photo.itemId) continue;
        const matches = bindings.filter(item => item.id === photo.itemId);
        if (matches.length !== 1) continue;
        const binding = matches[0];
        if (!binding.file_id || !binding.verified_version || !draft.request.evidence.some(item =>
          item.fileId === binding.file_id && item.fileVersion === binding.verified_version)) continue;
        for (const item of report.evidence) {
          if (item.fileId !== binding.file_id || item.fileVersion !== binding.verified_version ||
              Boolean(item.supplementId) !== Boolean(draft.targetReportId)) continue;
          if (photo.captureRole === 'PRIMARY' || photo.captureRole === 'SECONDARY') {
            const known = roles.get(item.id) ?? new Set();
            known.add(photo.captureRole);
            roles.set(item.id, known);
          }
          const original = localPreviewFor(photo, binding);
          if (original) originals.set(item.id, originals.has(item.id) ? null : original);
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
    const localPreview = originals.get(item.id);
    return { ...item, ...(known?.size === 1 ? { captureRole: [...known][0] } : {}), ...(localPreview ? { localPreview } : {}) };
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
