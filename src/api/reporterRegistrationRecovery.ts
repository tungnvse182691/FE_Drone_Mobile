import { useAuthStore } from '../store/auth';
import { uuidv4 } from '../utils/uuid';
import { bareClient } from './client';
import type { registerReporterReal } from './reporterApi';
import { parseOtpExpiry, reporterOtpProblem } from './reporterOtp';
import { authCooldownUntil, captureAuthFailure } from './authRateLimit';

type Register = typeof registerReporterReal;
export type RegistrationInput = Parameters<Register>[0];
type Intent = Awaited<ReturnType<Register>>;
export type RegistrationEnd = 'expired' | 'consumed' | 'missing';

export type ConfirmedRegistration = {
  kind: 'confirmed';
  id: number;
  email: string;
  intent: Intent;
  now: () => number;
  end?: RegistrationEnd;
  notice?: string;
  rateLimited?: boolean;
};

type Recovery = ConfirmedRegistration | { kind: 'idle'; notice?: string; rateLimited?: boolean } |
  { kind: 'registering' } | { kind: 'unknown'; notice: string; retryAt: number | null };

const idle = { kind: 'idle' } as const;
let recovery: Recovery = idle;
let environment = bareClient.defaults.baseURL;
let nextId = 0;
// Credentials are held only while an API-010 command may need exact replay.
let pending: { input: Readonly<RegistrationInput>; key: string } | null = null;
const listeners = new Set<() => void>();

function publish(next: Recovery) {
  recovery = next;
  listeners.forEach(listener => listener());
}

function canRegister() {
  const { token, status } = useAuthStore.getState();
  return !token && (status === 'SIGNED_OUT' || status === 'OTP_PENDING' || status === 'VERIFIED_NEEDS_LOGIN');
}

useAuthStore.subscribe((next, previous) => {
  const sameActor = next.token === previous.token && next.user?.id === previous.user?.id &&
    next.forcedChangeUsername === previous.forcedChangeUsername;
  if (sameActor && (next.status === previous.status || (next.status === 'OTP_PENDING' && canRegister()))) return;
  pending = null;
  publish(idle);
});

export function getRegistrationRecovery(): Recovery {
  if (environment !== bareClient.defaults.baseURL) {
    environment = bareClient.defaults.baseURL;
    pending = null;
    recovery = idle;
  }
  return canRegister() ? recovery : idle;
}

export function subscribeRegistrationRecovery(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function confirmed(intent: Intent, email: string): ConfirmedRegistration {
  const wall = Date.now();
  const start = globalThis.performance?.now() ?? 0;
  let latest = wall;
  return {
    kind: 'confirmed', id: ++nextId, email, intent,
    now: () => {
      latest = Math.max(latest, Date.now(), wall + (globalThis.performance?.now() ?? 0) - start);
      return latest;
    },
  };
}

export function registrationIsLive(session: ConfirmedRegistration) {
  return !session.end && session.now() < session.intent.expiresAtMs;
}

export async function submitRegistration(register: Register, input?: RegistrationInput) {
  const current = getRegistrationRecovery();
  if (!canRegister() || current.kind === 'registering' || authCooldownUntil('register', bareClient.defaults.baseURL) > Date.now()) return;
  if (input) {
    if (pending || (current.kind === 'confirmed' &&
        (current.end === 'consumed' || registrationIsLive(current) || input.email !== current.email))) return;
  } else if (current.kind !== 'unknown' || (current.retryAt !== null && Date.now() < current.retryAt)) return;

  const firstDispatch = pending === null;
  const command = pending ?? (input && { input: Object.freeze({ ...input }), key: uuidv4() });
  if (!command) return;
  pending = command;
  const capturedEnvironment = bareClient.defaults.baseURL;
  publish({ kind: 'registering' });
  const isCurrent = () => getRegistrationRecovery().kind === 'registering' && pending === command;
  try {
    const intent = await register(command.input, command.key);
    if (!isCurrent()) return;
    const session = confirmed(intent, command.input.email);
    pending = null;
    publish(session);
    return session;
  } catch (error) {
    captureAuthFailure('register', capturedEnvironment, error);
    if (!isCurrent()) return;
    const problem = reporterOtpProblem(error);
    if (firstDispatch && (problem.kind === 'validation' || problem.kind === 'identity' || problem.kind === 'rate')) {
      pending = null;
      const rateLimited = problem.kind === 'rate';
      publish(current.kind === 'confirmed' ? { ...current, notice: problem.message, rateLimited } : { kind: 'idle', notice: problem.message, rateLimited });
    } else {
      publish({ kind: 'unknown', notice: problem.message, retryAt: problem.kind === 'rate' ? authCooldownUntil('register', capturedEnvironment) : problem.retryAt });
    }
  }
}

export function replaceRegistrationOtp(session: ConfirmedRegistration, intent: Intent) {
  if (getRegistrationRecovery() !== session || session.end || intent.intentId !== session.intent.intentId ||
      (parseOtpExpiry(intent.expiresAt) ?? -Infinity) <= (parseOtpExpiry(session.intent.expiresAt) ?? Infinity)) return false;
  publish(confirmed(intent, session.email));
  return true;
}

export function endRegistrationOtp(session: ConfirmedRegistration, end?: RegistrationEnd, notice?: string) {
  if (getRegistrationRecovery() !== session) return;
  publish(end ? { ...session, end, notice } : idle);
}
