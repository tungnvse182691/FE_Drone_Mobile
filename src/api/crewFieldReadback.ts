import type { FieldEvidenceReference, FieldSubmissionViewFact } from './crewApi';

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
