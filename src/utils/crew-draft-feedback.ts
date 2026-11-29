import type { FieldMeasurementInput } from '../api/crewApi';
import { measurementDraftIssues, type DraftIssue } from '../api/crewFastTrackFeedback';

export function measurementSubmitFeedback(measurements: readonly FieldMeasurementInput[]): DraftIssue[] {
  const bySample = new Map<string | undefined, string[]>();
  for (const { sampleId, message, invalid } of measurementDraftIssues(measurements)) {
    if (!invalid) continue;
    const messages = bySample.get(sampleId) ?? [];
    messages.push(sampleId ? message.slice(message.indexOf(': ') + 2) : message);
    bySample.set(sampleId, messages);
  }
  return Array.from(bySample, ([sampleId, messages]) => {
    const text = messages.join(' ').replace(
      'nhập dụng cụ đo thực tế. nhập phương pháp đo thực tế.',
      'bổ sung dụng cụ và phương pháp đo.',
    );
    return { section: 'measurements', sampleId, message: text.charAt(0).toUpperCase() + text.slice(1) };
  });
}
