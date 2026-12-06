import type { FieldEvidenceReference, FieldSubmissionViewFact, FieldVisitObservation, FieldSubmissionInput } from './crewApi';

export function sameFieldVisitObservation(a: FieldVisitObservation | null | undefined, b: FieldVisitObservation | null | undefined): boolean {
  if(a==null||b==null)return a==null&&b==null;
  const ticks=(v:string)=>(/\.(\d{1,7})(?:Z|[+-]\d{2}:\d{2})$/.exec(v)?.[1]??'').padEnd(7,'0').slice(3);
  return a.outcome===b.outcome&&a.detail===b.detail&&(a.inspectedArea??null)===(b.inspectedArea??null)&&
    Number.isFinite(Date.parse(a.occurredAt))&&Date.parse(a.occurredAt)===Date.parse(b.occurredAt)&&ticks(a.occurredAt)===ticks(b.occurredAt);
}

/** A saved visit is a report of an incomplete visit, never a successful measurement. */
export function validateFieldVisitReadback(read:FieldSubmissionViewFact,body:FieldSubmissionInput):void {
  if(!sameFieldVisitObservation(body.visitObservation,read.visitObservation))throw Error('field_readback_mismatch');
  if(body.visitObservation&&(read.captureType!=='MEASUREMENT'||read.repaired!=null||read.unrepairedReason!=null||
    (read.measurements??[]).length!==0||read.readiness!=='INCOMPLETE'||
    !read.missingReasons?.includes(body.visitObservation.outcome)||
    (read.evidence??[]).length!==(body.evidence??[]).length))throw Error('field_readback_mismatch');
}

/** Keep the saved declaration separate from the server's authorized file link. */
export function fieldEvidenceForReadback(submission: FieldSubmissionViewFact) {
  const references = new Map<string, FieldEvidenceReference | null>();
  for (const reference of submission.evidenceReferences ?? []) {
    const origin = reference.captureOriginId.toLowerCase();
    references.set(origin, references.has(origin) ? null : reference);
  }
  return (submission.evidence ?? []).map(declaration => {
    const candidate = references.get(declaration.captureOriginId.toLowerCase());
    const reference = candidate &&
      candidate.checksumSha256.toLowerCase() === declaration.checksumSha256.toLowerCase() &&
      (declaration.fileId == null || declaration.fileId.toLowerCase() === candidate.fileId?.toLowerCase())
      ? candidate : null;
    const fileId = submission.evidenceReferences == null
      ? declaration.fileId ?? null
      : reference?.fileId ?? null;
    return { declaration, reference, fileId };
  });
}
