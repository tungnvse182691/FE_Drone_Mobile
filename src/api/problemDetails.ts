/**
 * Bóc `application/problem+json` theo hợp đồng 17_10.
 *
 * - Mã lỗi máy đọc được ở KHÓA TOP-LEVEL `code`
 *   (`ProblemDetails.Extensions["code"]` được serialize phẳng ra gốc JSON),
 *   KHÔNG nằm trong `data.extensions.code`.
 * - Mã tương quan của BE là `X-Correlation-ID` / `correlationId` — KHÔNG có `traceId`.
 * - Lỗi theo trường nằm trong `errors: { [field]: string[] }`.
 */
export interface ProblemDetailsIssue {
  scope?: string;
  field?: string;
  code?: string;
  id?: string;
  reason?: string;
  [key: string]: unknown;
}

export interface ParsedProblemDetails {
  code: string | null;
  title: string | null;
  detail: string | null;
  correlationId: string | null;
  fieldErrors?: Record<string, string[]>;
  issues?: ProblemDetailsIssue[];
  heldByTaskId?: string | null;
  heldByTaskCode?: string | null;
  retryAfterSeconds?: number;
}

const EMPTY: ParsedProblemDetails = {
  code: null,
  title: null,
  detail: null,
  correlationId: null,
};

function readString(bag: Record<string, unknown>, key: string): string | null {
  const value = bag[key];
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

export function readResponseHeader(headers: unknown, headerName: string): string | null {
  if (!headers || typeof headers !== 'object') {
    return null;
  }
  const target = headerName.toLowerCase();
  const h = headers as Record<string, unknown> & { get?: (name: string) => unknown };
  if (typeof h.get === 'function') {
    const val = h.get(headerName) ?? h.get(target);
    if (typeof val === 'string' && val.trim() !== '') {
      return val.trim();
    }
  }
  for (const [key, value] of Object.entries(h)) {
    if (key.toLowerCase() !== target) continue;
    if (typeof value === 'string' && value.trim() !== '') {
      return value.trim();
    }
    if (Array.isArray(value)) {
      const first = value.find((item): item is string => typeof item === 'string' && item.trim() !== '');
      if (first) return first.trim();
    }
  }
  return null;
}

function readIssues(bag: Record<string, unknown>): ProblemDetailsIssue[] | undefined {
  const raw = bag.issues;
  if (!Array.isArray(raw) || raw.length === 0) {
    return undefined;
  }
  const items: ProblemDetailsIssue[] = [];
  for (const entry of raw) {
    if (typeof entry === 'object' && entry !== null && !Array.isArray(entry)) {
      items.push({ ...(entry as ProblemDetailsIssue) });
    }
  }
  return items.length > 0 ? items : undefined;
}

function readFieldErrors(bag: Record<string, unknown>): Record<string, string[]> | undefined {
  const raw = bag.errors;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const result: Record<string, string[]> = {};
  for (const [field, value] of Object.entries(raw as Record<string, unknown>)) {
    const messages = Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
      : typeof value === 'string' && value.trim() !== ''
        ? [value]
        : [];
    if (messages.length > 0) {
      result[field] = messages;
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

export function parseProblemDetails(data: unknown, headers?: unknown): ParsedProblemDetails {
  const headerCorrelationId = readResponseHeader(headers, 'X-Correlation-ID');
  if (typeof data !== 'object' || data === null) {
    return { ...EMPTY, correlationId: headerCorrelationId };
  }
  const bag = data as Record<string, unknown>;
  const fieldErrors = readFieldErrors(bag);
  const issues = readIssues(bag);
  const heldByTaskId = readString(bag, 'heldByTaskId');
  const heldByTaskCode = readString(bag, 'heldByTaskCode');
  return {
    code: readString(bag, 'code'),
    title: readString(bag, 'title'),
    detail: readString(bag, 'detail'),
    correlationId: readString(bag, 'correlationId') ?? headerCorrelationId,
    ...(fieldErrors ? { fieldErrors } : {}),
    ...(issues ? { issues } : {}),
    ...(heldByTaskId ? { heldByTaskId } : {}),
    ...(heldByTaskCode ? { heldByTaskCode } : {}),
    ...(typeof bag.retryAfterSeconds === 'number' ? { retryAfterSeconds: bag.retryAfterSeconds } : {}),
  };
}
