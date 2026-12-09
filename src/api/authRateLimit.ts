import { parseProblemDetails } from './problemDetails';

export const AUTH_ENDPOINTS = {
  login: '/auth/android/login', register: '/auth/reporter-registrations',
  resend: '/auth/reporter-registrations/resend', verify: '/auth/reporter-registrations/verify',
  resetRequest: '/auth/reporter/password-reset/request', resetConfirm: '/auth/reporter/password-reset/confirm',
  recovery: '/auth/password-recovery-requests',
} as const;
export type AuthAction = keyof typeof AUTH_ENDPOINTS;
type ResponseError = { response?: { status?: number; data?: unknown; headers?: unknown } };

function header(headers: unknown, name: string): unknown {
  if (!headers || typeof headers !== 'object') return;
  const bag = headers as Record<string, unknown> & { get?: (name: string) => unknown };
  if (typeof bag.get === 'function') {
    const value = bag.get(name);
    if (value !== undefined && value !== null) return value;
  }
  return Object.entries(bag).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1];
}
const validSeconds = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
function deadline(now: number, milliseconds: number): number | null {
  const value = now + milliseconds;
  return Number.isSafeInteger(value) && value <= 8.64e15 && value >= now ? value : null;
}
function httpDate(value: unknown) {
  return typeof value === 'string' && /^[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value)
    ? Date.parse(value) : NaN;
}
/** BE ProblemDetails extensions are serialized at the root, not under extensions. */
export function authRateLimit(error: unknown, now = Date.now(), legacyOtp = false) {
  const response = (error as ResponseError)?.response;
  const problem = parseProblemDetails(response?.data);
  if (response?.status !== 429 || !(problem.code === 'rate_limited' || legacyOtp && problem.code === 'validation_error')) return null;
  let retryAt = validSeconds(problem.retryAfterSeconds) ? deadline(now, problem.retryAfterSeconds * 1000) : null;
  if (retryAt === null) {
    const raw = header(response.headers, 'Retry-After');
    const seconds = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw) : NaN;
    if (validSeconds(seconds)) retryAt = deadline(now, seconds * 1000);
    else {
      const date = httpDate(raw), serverDate = httpDate(header(response.headers, 'Date'));
      if (Number.isFinite(date)) retryAt = deadline(now, Math.max(0, date - (Number.isFinite(serverDate) ? serverDate : now)));
    }
  }
  return { retryAt };
}

// Process memory only: no credentials, email, OTP or persisted lockout. BE is the final authority.
const cooldowns = new Map<string, number>();
const seen = new WeakMap<object, Set<string>>();
const listeners = new Set<() => void>();
let revision = 0;
const key = (action: AuthAction, environment: string | undefined) => JSON.stringify([environment ?? '', action]);
export const authCooldownUntil = (action: AuthAction, environment: string | undefined) => cooldowns.get(key(action, environment)) ?? 0;
export const authCooldownRevision = () => revision;
export function subscribeAuthCooldown(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }

type AuthDiagnostic = { endpoint: string; occurredAt: string; status: number | null; code: string | null; correlationId: string | null };
const diagnostics: AuthDiagnostic[] = [];
export const authDiagnostics = () => diagnostics.map(row => ({ ...row }));
/** Safe allowlist only. Never retain an Axios object/config/body in diagnostics. */
export function captureAuthFailure(action: AuthAction, environment: string | undefined, error: unknown, now = Date.now()) {
  const identity = key(action, environment);
  if (error && typeof error === 'object') {
    const captures = seen.get(error) ?? new Set<string>();
    if (captures.has(identity)) return;
    captures.add(identity); seen.set(error, captures);
  }
  const response = (error as ResponseError)?.response, problem = parseProblemDetails(response?.data);
  const ref = problem.correlationId ?? header(response?.headers, 'X-Correlation-ID');
  diagnostics.push({ endpoint: AUTH_ENDPOINTS[action], occurredAt: new Date(now).toISOString(),
    status: typeof response?.status === 'number' ? response.status : null,
    code: problem.code && /^[A-Za-z0-9_.:-]{1,80}$/.test(problem.code) ? problem.code : null,
    correlationId: typeof ref === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(ref) ? ref : null });
  if (diagnostics.length > 30) diagnostics.shift();
  const rate = authRateLimit(error, now, ['register','resend','verify'].includes(action));
  if (rate?.retryAt !== null && rate?.retryAt !== undefined) {
    cooldowns.set(identity, rate.retryAt);
    revision++; listeners.forEach(listener => listener());
  }
}
/** Capture late failures even after a screen has been dismissed; preserve the original error. */
export async function authRequest<T>(action: AuthAction, environment: string | undefined, send: () => Promise<T>): Promise<T> {
  try { return await send(); } catch (error) { captureAuthFailure(action, environment, error); throw error; }
}
export function authRateMessage(action: AuthAction) {
  return action === 'login' ? 'Bạn đã thử đăng nhập quá nhiều lần. Vui lòng chờ rồi thử lại.'
    : 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng chờ rồi thử lại. Dữ liệu đã nhập được giữ nguyên.';
}
