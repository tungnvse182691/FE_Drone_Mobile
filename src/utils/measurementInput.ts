/**
 * FIELD measurement input rules, aligned with BE GroundTruthMeasurement / FieldInspectionWorkflowRepository.Intake:
 * decimal(19,6): value >= 0, at most 6 decimals, <= 9999999999999.999999; text limits apply after trim.
 * JavaScript numbers cannot hold every decimal(19,6) value, so the raw text is checked before conversion and a
 * value whose JSON number would differ from the typed text is refused (never rounded or truncated).
 */
export const MEASUREMENT_TEXT_LIMITS = { instrument: 150, method: 500, unknownReason: 1000, locationReason: 1000 } as const;
export type MeasurementTextField = keyof typeof MEASUREMENT_TEXT_LIMITS;
const TEXT_LABELS: Record<MeasurementTextField, string> = {
  instrument: 'Dụng cụ đo', method: 'Phương pháp đo', unknownReason: 'Lý do chưa đo', locationReason: 'Lý do chưa có tọa độ',
};
export const MEASUREMENT_MAX_INTEGER_DIGITS = 13;
export const MEASUREMENT_MAX_DECIMALS = 6;
export const MEASUREMENT_BLOCKED_CHAR_MESSAGE = 'Chỉ nhập chữ số và một dấu thập phân (không nhập chữ, số âm hoặc ký tự đặc biệt).';

/** Strict keystroke/paste filter: empty, digits, and at most one decimal separator (. or ,). No letters, minus, or exponent. */
export function isAllowedMeasurementDraft(text: string): boolean {
  return text === '' || /^\d*(?:[.,]\d*)?$/.test(text);
}

/** Signed decimal filter for offset bounds (e.g. -2 to +2 m): optional leading minus, digits, and at most one decimal separator. */
export function isAllowedSignedDecimalDraft(text: string): boolean {
  return text === '' || /^-?\d*(?:[.,]\d*)?$/.test(text);
}

/** Safe display formatter that never renders NaN or Infinity on UI. */
export function formatMeasurementDisplay(value: number | null | undefined, unit: string, emptyLabel = 'Chưa đo'): string {
  if (value == null) return emptyLabel;
  if (!Number.isFinite(value) || value < 0) return 'Chưa hợp lệ';
  return `${value} ${unit}`;
}

export type MeasurementParse = { kind: 'empty' } | { kind: 'ok'; value: number } | { kind: 'error'; message: string };

/** Message for a text field longer than the BE limit after trim; null when acceptable. */
export function measurementTextLimitMessage(field: MeasurementTextField, value: string | null | undefined): string | null {
  const limit = MEASUREMENT_TEXT_LIMITS[field];
  const length = (value ?? '').trim().length;
  return length > limit ? `${TEXT_LABELS[field]} tối đa ${limit} ký tự (đang ${length}).` : null;
}

/** Parse the text exactly as typed (comma or dot decimal separator). */
export function parseMeasurementText(text: string): MeasurementParse {
  const raw = text.trim();
  if (!raw) return { kind: 'empty' };
  if (/^[-−]/.test(raw)) return { kind: 'error', message: 'Nhập một số từ 0 trở lên.' };
  if (!/^(\d+[.,]?\d*|[.,]\d+)$/.test(raw)) return { kind: 'error', message: 'Nhập một số từ 0 trở lên, ví dụ 12,5.' };
  const [intPartRaw, fracRaw = ''] = raw.replace(',', '.').split('.');
  const intPart = intPartRaw.replace(/^0+(?=\d)/, '') || '0';
  const frac = fracRaw.replace(/0+$/, '');
  if (fracRaw.length > MEASUREMENT_MAX_DECIMALS && frac.length > MEASUREMENT_MAX_DECIMALS)
    return { kind: 'error', message: `Tối đa ${MEASUREMENT_MAX_DECIMALS} chữ số thập phân.` };
  if (intPart.replace(/^0+/, '').length > MEASUREMENT_MAX_INTEGER_DIGITS)
    return { kind: 'error', message: 'Giá trị vượt giới hạn 9.999.999.999.999,999999.' };
  const value = Number(frac ? `${intPart}.${frac}` : intPart);
  const canonical = frac ? `${intPart}.${frac}` : intPart;
  if (!Number.isFinite(value) || value < 0) return { kind: 'error', message: 'Nhập một số từ 0 trở lên.' };
  if (String(value) !== canonical)
    return { kind: 'error', message: 'Giá trị có quá nhiều chữ số để gửi chính xác. Giảm số chữ số có nghĩa, ứng dụng không tự làm tròn.' };
  return { kind: 'ok', value };
}

/** Same rules for a value already held as a JS number (e.g. a restored draft). */
export function measurementNumberMessage(value: number): string | null {
  if (!Number.isFinite(value) || value < 0) return 'nhập số thực tế từ 0 trở lên.';
  const parsed = parseMeasurementText(String(value));
  return parsed.kind === 'error' ? parsed.message.charAt(0).toLowerCase() + parsed.message.slice(1) : null;
}
