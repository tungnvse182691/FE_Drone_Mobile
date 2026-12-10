import { offlineNative, type OfflineClockSample } from '../../modules/roadguard-offline-crypto';
import { initDatabase, openDatabase, saveDraft } from '../offline/database';
import type { QueueIdentity } from '../offline/upload-queue';
import { uuidv4 } from '../utils/uuid';
import { apiClient } from './client';
import { isCrewResourceId } from './crewApi';
import { offlineProjectPath, type DeviceRegistration } from './crewOfflineWorkflow';
import { crewReadGuard } from './crewSafetyWorkflow';
import { p1Estimate } from './crewFastTrackP1Contract';

interface AnchorRequest {
  deviceRegistrationId: string;
  requestSentMonotonicMilliseconds: number;
  unit: 'MILLISECONDS';
  continuityKind: OfflineClockSample['continuityKind'];
  continuityValue: string | null;
}

interface AnchorReceipt extends AnchorRequest {
  id: string;
  schemaVersion: 1;
  projectId: string;
  actorId: string;
  deviceId: string;
  deviceRevision: number;
  keyFingerprint: string;
  serverObservedAt: string;
  serverIssuedAt: string;
  version: string;
  validity: 'CURRENT_DEVICE_REGISTRATION';
  expiresAt: null;
}

interface AnchorExchange {
  key: string;
  session: string;
  body: AnchorRequest;
  receipt: AnchorReceipt | null;
  received: OfflineClockSample | null;
}

const kind = 'CREW_TIME_ANCHOR';
const flights = new Map<string, Promise<void>>();

function scopeKey(identity: QueueIdentity, projectId: string, registrationId: string, deviceId: string) {
  return `${kind}:${JSON.stringify([identity.environment, identity.role, identity.actor, identity.partition, projectId, registrationId, deviceId])}:`;
}

async function readExchange(db: ReturnType<typeof openDatabase>, prefix: string) {
  const row = await db.getFirstAsync<{ id: string; payload: string }>(
    'SELECT id, payload FROM local_draft WHERE kind=? AND substr(id, 1, ?)=? ORDER BY rowid DESC LIMIT 1',
    kind, prefix.length, prefix,
  );
  return row ? { ...row, exchange: JSON.parse(row.payload) as AnchorExchange } : null;
}

async function sampleClock(): Promise<OfflineClockSample | null> {
  try {
    const sample = await offlineNative?.monotonicClockSample?.();
    return sample && Number.isSafeInteger(sample.milliseconds) && sample.milliseconds >= 0 &&
      sample.continuityKind === 'ANDROID_BOOT_COUNT' && typeof sample.continuityValue === 'string' &&
      /^(0|[1-9]\d{0,9})$/.test(sample.continuityValue) &&
      Number(sample.continuityValue) <= 2147483647 ? sample : null;
  } catch {
    return null;
  }
}

function usable(exchange: AnchorExchange, sample: OfflineClockSample) {
  const { body, received, receipt } = exchange;
  return Boolean(receipt && received && body.continuityKind === sample.continuityKind &&
    body.continuityValue === sample.continuityValue && received.continuityKind === sample.continuityKind &&
    received.continuityValue === sample.continuityValue &&
    received.milliseconds >= body.requestSentMonotonicMilliseconds && sample.milliseconds >= received.milliseconds);
}

function validateReceipt(receipt: AnchorReceipt, identity: QueueIdentity, projectId: string, device: DeviceRegistration, body: AnchorRequest) {
  if (!receipt || !isCrewResourceId(receipt.id) || receipt.schemaVersion !== 1 || receipt.projectId !== projectId ||
      receipt.actorId !== identity.actor || receipt.deviceId !== device.deviceId || receipt.deviceRevision !== device.revision ||
      receipt.keyFingerprint !== device.keyFingerprint || !/^[a-f0-9]{64}$/.test(receipt.version) ||
      receipt.validity !== 'CURRENT_DEVICE_REGISTRATION' || receipt.expiresAt !== null ||
      !Number.isFinite(Date.parse(receipt.serverObservedAt)) || !Number.isFinite(Date.parse(receipt.serverIssuedAt)) ||
      Object.entries(body).some(([key, value]) => receipt[key as keyof AnchorRequest] !== value)) {
    throw Error('offline_time_anchor_source_invalid');
  }
}

async function exchangeAnchor(identity: QueueIdentity, projectId: string, device: DeviceRegistration, prefix: string) {
  const initial = await sampleClock();
  crewReadGuard(identity);
  if (!initial) return;

  const db = openDatabase();
  await initDatabase(db);
  const previous = await readExchange(db, prefix);
  crewReadGuard(identity);
  if (previous?.exchange.receipt && usable(previous.exchange, initial)) {
    validateReceipt(previous.exchange.receipt, identity, projectId, device, previous.exchange.body);
    return;
  }

  const send = async (exchange: AnchorExchange) => {
    crewReadGuard(identity);
    return apiClient.post<AnchorReceipt>(`${offlineProjectPath(projectId)}/time-anchors`, exchange.body, {
      headers: { 'Idempotency-Key': exchange.key },
      timeout: 6000,
    });
  };
  const complete = async (row: { id: string; payload: string; exchange: AnchorExchange }, receipt: AnchorReceipt,
    received: OfflineClockSample | null) => {
    crewReadGuard(identity);
    validateReceipt(receipt, identity, projectId, device, row.exchange.body);
    const result = await db.runAsync('UPDATE local_draft SET payload=?, updated_at=? WHERE id=? AND kind=? AND payload=?',
      JSON.stringify({ ...row.exchange, receipt, received }), new Date().toISOString(), row.id, kind, row.payload);
    crewReadGuard(identity);
    if (result.changes !== 1) throw Error('offline_time_anchor_exchange_changed');
  };

  if (previous && !previous.exchange.receipt && previous.exchange.session === identity.scope) {
    // Reconciliation after a lost exchange cannot pair the old send sample with a new receive sample.
    const replay = await send(previous.exchange);
    await complete(previous, replay.data, null);
  }

  const sent = await sampleClock();
  crewReadGuard(identity);
  if (!sent) return;
  const exchange: AnchorExchange = {
    key: uuidv4(),
    session: identity.scope,
    body: {
      deviceRegistrationId: device.id,
      requestSentMonotonicMilliseconds: sent.milliseconds,
      unit: 'MILLISECONDS',
      continuityKind: sent.continuityKind,
      continuityValue: sent.continuityValue,
    },
    receipt: null,
    received: null,
  };
  const id = prefix + exchange.key;
  const payload = JSON.stringify(exchange);
  await saveDraft(db, id, kind, { ...exchange });
  const response = await send(exchange);
  const sample = response.status === 201 ? await sampleClock() : null;
  const received = sample && sample.continuityKind === sent.continuityKind && sample.continuityValue === sent.continuityValue &&
    sample.milliseconds >= sent.milliseconds ? sample : null;
  await complete({ id, payload, exchange }, response.data, received);
}

/** Only called after an explicit offline download with a validated, unrevoked registration. */
export async function prepareCrewTimeAnchor(identity: QueueIdentity, projectId: string, device: DeviceRegistration) {
  crewReadGuard(identity);
  const key = scopeKey(identity, projectId, device.id, device.deviceId);
  const previous = flights.get(key);
  if (previous) return previous;
  const flight = exchangeAnchor(identity, projectId, device, key);
  flights.set(key, flight);
  try {
    await flight;
  } finally {
    if (flights.get(key) === flight) flights.delete(key);
  }
}

/** Call for a new event after validating current snapshot and registration authority. */
async function readTimeSource(identity: QueueIdentity, projectId: string, registrationId: string, deviceId: string) {
  const event = await sampleClock();
  crewReadGuard(identity);
  if (!event) return null;
  const db = openDatabase();
  await initDatabase(db);
  const row = await readExchange(db, scopeKey(identity, projectId, registrationId, deviceId));
  crewReadGuard(identity);
  const receipt = row?.exchange.receipt;
  const received = row?.exchange.received;
  if (!row || !receipt || !received || !usable(row.exchange, event) ||
      receipt.projectId !== projectId || receipt.actorId !== identity.actor ||
      receipt.deviceRegistrationId !== registrationId || receipt.deviceId !== deviceId) return null;
  return { receipt, observation: {
    anchorId: receipt.id,
    anchorVersion: receipt.version,
    unit: receipt.unit,
    anchorReceivedMonotonicMilliseconds: received.milliseconds,
    eventMonotonicMilliseconds: event.milliseconds,
    continuityKind: event.continuityKind,
    continuityValue: event.continuityValue,
    originalExchangeObserved: true,
  } };
}

export async function readCrewTimeObservation(identity: QueueIdentity, projectId: string, registrationId: string, deviceId: string) {
  return (await readTimeSource(identity, projectId, registrationId, deviceId))?.observation ?? null;
}

/** The clock projection is a declared time under BE assumptions, never a verified physical time. */
export async function readFastTrackP1Time(identity: QueueIdentity, projectId: string, registrationId: string, deviceId: string) {
  const source = await readTimeSource(identity, projectId, registrationId, deviceId);
  crewReadGuard(identity);
  if (!source) return null;
  const {receipt, observation} = source;
  const ms = p1Estimate(receipt.serverObservedAt, receipt.serverIssuedAt, receipt.requestSentMonotonicMilliseconds,
    observation.anchorReceivedMonotonicMilliseconds, observation.eventMonotonicMilliseconds);
  return ms === null ? null : { observation, ms, claimedAt: new Date(ms).toISOString() };
}
