import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import { operatorReadScope } from '../hooks/useOperatorReadScope';
import { initDatabase, openDatabase } from '../offline/database';
import type { AttachLegClipInputM18, B6FullUploadInput, B6UploadProgress, DroneMissionResponseInputM17 } from './droneB6Api';
import { isDroneB6MissionEtag } from './droneB6Etag';

const KIND = 'DRONE_B6_UPLOAD_V1';
const RESPONSE_KIND = 'DRONE_B6_RESPONSE_V1';
const busyLegs = new Set<string>();
const busyMissions = new Set<string>();
export const hasNativeDroneB6Journal = Platform.OS === 'android' || Platform.OS === 'ios';
const uuid = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const wireValue = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 256 &&
  !/[\s\u0000-\u001f\\]/.test(value) && !value.includes('://');

type Leg = { projectId: string; missionId: string; legId: string };
type TransferContext = { uploadTargetId: string; geometryVersion: string };
type FileIdentity = Pick<B6FullUploadInput, 'purpose' | 'checksumSha256' | 'mediaType'> & { sizeBytes: number };
export type DroneB6TransferRecord = { fileName: string; idempotencyKey: string; progress: B6UploadProgress };
export type DroneB6AttachRecord = {
  state: 'PENDING' | 'ACCEPTED' | 'ACCEPTED_PENDING_CHECK' | 'REJECTED';
  request: AttachLegClipInputM18;
  staleVersion?: true;
};
export type DroneB6ResponseRecord = {
  state: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  request: DroneMissionResponseInputM17;
};

export class DroneB6JournalError extends Error {}

export type DroneB6RecoveryItem = Leg & ({ state: 'ATTACH_PENDING' } | {
  state: 'TRANSFER_SAVED' | 'COMPLETE_PENDING' | 'TRANSFER_COMPLETE';
  fileName: string;
  parts: number;
});

export function b6UploadFileName(name: string) {
  return name.replace(/[/\\\u0000-\u001f\u007f]/g, '_').slice(-255);
}

function transferRecord(record: DroneB6TransferRecord, file: FileIdentity): DroneB6TransferRecord {
  const { fileName, idempotencyKey, progress } = record;
  const { session, parts, completion, completed } = progress;
  const totalParts = session ? Math.ceil(file.sizeBytes / session.partSizeBytes) : 0;
  if (
    typeof fileName !== 'string' || !fileName.trim() || fileName !== b6UploadFileName(fileName) || !uuid(idempotencyKey) ||
    (session && (
      !uuid(session.id) || !uuid(session.fileId) || !wireValue(session.version) ||
      !Number.isSafeInteger(session.partSizeBytes) || session.partSizeBytes <= 0 ||
      session.partSizeBytes > 64 * 1024 * 1024 || totalParts > 10_000
    )) ||
    !Array.isArray(parts) || parts.length > totalParts ||
    new Set(parts.map(part => part.partNumber)).size !== parts.length ||
    parts.some(part => !Number.isInteger(part.partNumber) || part.partNumber < 1 ||
      part.partNumber > totalParts || !wireValue(part.etag)) ||
    (completed !== undefined && typeof completed !== 'boolean') ||
    (completed && (!completion || completion.rejectedByPrecondition)) ||
    (completion && (!session || totalParts !== parts.length || !uuid(completion.key) || !wireValue(completion.version) ||
      (completion.rejectedByPrecondition !== undefined && completion.rejectedByPrecondition !== true)))
  ) throw new DroneB6JournalError('b6_journal_transfer_invalid');
  return {
    fileName,
    idempotencyKey,
    progress: {
      session: session && { id: session.id, fileId: session.fileId, partSizeBytes: session.partSizeBytes, version: session.version },
      parts: parts.map(({ partNumber, etag }) => ({ partNumber, etag })),
      completion: completion && {
        key: completion.key, version: completion.version,
        ...(completion.rejectedByPrecondition ? { rejectedByPrecondition: true as const } : {}),
      },
      completed,
    },
  };
}

function attachRecord(record: DroneB6AttachRecord): DroneB6AttachRecord {
  const { state, request, staleVersion } = record;
  const { videoFileId, telemetryFileId, replacesClipId, geometryVersion, ifMatch, idempotencyKey } = request;
  if (
    !['PENDING', 'ACCEPTED', 'ACCEPTED_PENDING_CHECK', 'REJECTED'].includes(state) ||
    !uuid(videoFileId) || (telemetryFileId != null && !uuid(telemetryFileId)) ||
    (replacesClipId != null && !uuid(replacesClipId)) || !wireValue(geometryVersion) ||
    !isDroneB6MissionEtag(ifMatch) || !uuid(idempotencyKey) ||
    (staleVersion !== undefined && (staleVersion !== true || state !== 'REJECTED'))
  ) throw new DroneB6JournalError('b6_journal_attach_invalid');
  return {
    state,
    request: { videoFileId, telemetryFileId, replacesClipId, geometryVersion, ifMatch, idempotencyKey },
    ...(staleVersion ? { staleVersion } : {}),
  };
}

/** Index of local checkpoints only. The mission screen reauthorizes the chặng through M16. */
export async function listDroneB6RecoveryItems(db: ReturnType<typeof openDatabase>): Promise<DroneB6RecoveryItem[]> {
  if (!hasNativeDroneB6Journal) return [];
  const scope = operatorReadScope();
  if (!scope) throw new DroneB6JournalError('b6_journal_scope_changed');
  const [environment, identity] = JSON.parse(scope) as [string, string];
  const [actorId] = JSON.parse(identity) as [string, string];
  const rows = await db.getAllAsync<{ id: string; payload: string }>(
    'SELECT id, payload FROM local_draft WHERE kind = ? ORDER BY updated_at DESC, id', KIND,
  );
  if (operatorReadScope() !== scope) throw new DroneB6JournalError('b6_journal_scope_changed');
  const legs = new Map<string, DroneB6RecoveryItem | null>();
  for (const row of rows) {
    try {
      const [kind, savedScope, operation, target, version, purpose, checksum, size, mediaType] = JSON.parse(row.id);
      const [savedEnvironment, savedIdentity, resource] = JSON.parse(savedScope);
      const [savedActor, savedSession] = JSON.parse(savedIdentity);
      if (kind !== KIND || environment !== savedEnvironment || actorId !== savedActor || typeof savedSession !== 'string' || !savedSession) continue;
      const [projectId, missionId, legId] = JSON.parse(resource);
      if (![projectId, missionId, legId].every(uuid) || resource !== JSON.stringify([projectId, missionId, legId])) continue;
      const leg = { projectId, missionId, legId };
      if (operation === 'attach') {
        if (attachRecord(JSON.parse(row.payload)).state === 'PENDING') legs.set(resource, { ...leg, state: 'ATTACH_PENDING' });
        else if (!legs.has(resource)) legs.set(resource, null);
      } else if (operation === 'transfer' && !legs.has(resource)) {
        const sizeBytes = Number(size);
        if (!uuid(target) || !wireValue(version) || purpose !== 'SURVEY_VIDEO' || mediaType !== 'video/mp4' ||
          typeof checksum !== 'string' || !/^[0-9a-f]{64}$/.test(checksum) || !Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) continue;
        const { fileName, progress } = transferRecord(JSON.parse(row.payload), { purpose, mediaType, sizeBytes, checksumSha256: checksum });
        legs.set(resource, { ...leg, fileName, parts: progress.parts.length, state: progress.completed
          ? 'TRANSFER_COMPLETE' : progress.completion ? 'COMPLETE_PENDING' : 'TRANSFER_SAVED' });
      }
    } catch {
      // Another valid leg can still be recovered if this record is unreadable.
    }
  }
  return [...legs.values()].filter((item): item is DroneB6RecoveryItem => item !== null);
}

export function openDroneB6Journal(leg: Leg, assertCurrent: () => void) {
  const resource = JSON.stringify([leg.projectId, leg.missionId, leg.legId]);
  const scope = operatorReadScope(resource);
  const [environment, identity] = scope ? JSON.parse(scope) as [string, string] : ['', ''];
  const actorId = identity ? (JSON.parse(identity) as [string, string])[0] : '';
  const guard = () => {
    if (!scope || operatorReadScope(resource) !== scope) throw new DroneB6JournalError('b6_journal_scope_changed');
    assertCurrent();
  };
  const persistent = hasNativeDroneB6Journal;
  const getDatabase = async () => {
    guard();
    if (
      !Constants || !ExecutionEnvironment || Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
      ![leg.projectId, leg.missionId, leg.legId].every(uuid)
    ) throw new DroneB6JournalError('b6_journal_unavailable');
    try {
      const db = openDatabase();
      await initDatabase(db);
      guard();
      return db;
    } catch {
      throw new DroneB6JournalError('b6_journal_unavailable');
    }
  };
  const rowId = (...key: string[]) => JSON.stringify([KIND, scope, ...key]);
  async function readRows<T>(key: string[], normalize: (payload: T) => T) {
    guard();
    if (!persistent) return [];
    const db = await getDatabase();
    try {
      const suffix = ',' + JSON.stringify(key).slice(1);
      const rows = await db.getAllAsync<{ id: string; payload: string }>(
        'SELECT id, payload FROM local_draft WHERE kind = ? AND substr(id, -length(?)) = ? ORDER BY updated_at DESC, id',
        KIND, suffix, suffix,
      );
      guard();
      return rows.flatMap(row => {
        const [kind, savedScope] = JSON.parse(row.id);
        const [savedEnvironment, savedIdentity, savedResource] = JSON.parse(savedScope);
        if (kind !== KIND || savedEnvironment !== environment || savedResource !== resource) return [];
        const [savedActorId, savedSid] = JSON.parse(savedIdentity);
        if (savedActorId !== actorId || typeof savedSid !== 'string' || !savedSid) return [];
        return [{ ...row, value: normalize(JSON.parse(row.payload)) }];
      });
    } catch (error) {
      if (error instanceof DroneB6JournalError) throw error;
      throw new DroneB6JournalError('b6_journal_read_failed');
    }
  }
  const write = async (id: string, value: unknown, expected?: string | null) => {
    guard();
    if (!persistent) return;
    const db = await getDatabase();
    const now = new Date().toISOString();
    const payload = JSON.stringify(value);
    let result;
    try {
      if (expected === undefined) {
        result = await db.runAsync(
          'INSERT INTO local_draft (id, kind, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at',
          id, KIND, payload, now, now,
        );
      } else if (expected === null) {
        result = await db.runAsync(
          'INSERT INTO local_draft (id, kind, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING',
          id, KIND, payload, now, now,
        );
      } else {
        result = await db.runAsync(
          'UPDATE local_draft SET payload = ?, updated_at = ? WHERE id = ? AND kind = ? AND payload = ?',
          payload, now, id, KIND, expected,
        );
      }
    } catch {
      throw new DroneB6JournalError('b6_journal_write_failed');
    }
    guard();
    if (result.changes !== 1) throw new DroneB6JournalError('b6_journal_write_conflict');
  };
  const transferKey = (context: TransferContext, file: FileIdentity) => {
    if (!uuid(context.uploadTargetId) || !wireValue(context.geometryVersion) ||
        !/^[0-9a-f]{64}$/i.test(file.checksumSha256) || !Number.isSafeInteger(file.sizeBytes) || file.sizeBytes <= 0) {
      throw new DroneB6JournalError('b6_journal_transfer_invalid');
    }
    return ['transfer', context.uploadTargetId, context.geometryVersion, file.purpose,
      file.checksumSha256.toLowerCase(), String(file.sizeBytes), file.mediaType];
  };
  const attachKey = rowId('attach');
  const activeLeg = JSON.stringify([environment, actorId, resource]);
  const transferRows = new Map<string, string>();
  const findTransfer = async (key: string[], file: FileIdentity) => {
    const rows = await readRows(key, (value: DroneB6TransferRecord) => transferRecord(value, file));
    if (rows.length > 1) throw new DroneB6JournalError('b6_journal_transfer_ambiguous');
    return rows[0];
  };
  const findAttach = async () => {
    const rows = await readRows(['attach'], attachRecord);
    const pending = rows.filter(row => row.value.state === 'PENDING');
    if (pending.length > 1) throw new DroneB6JournalError('b6_journal_attach_ambiguous');
    return { pending: pending[0], current: rows.find(row => row.id === attachKey), latest: rows[0] };
  };
  return {
    persistent,
    acquire() {
      guard();
      if (busyLegs.has(activeLeg)) throw new DroneB6JournalError('b6_journal_busy');
      busyLegs.add(activeLeg);
      return () => busyLegs.delete(activeLeg);
    },
    async readTransfer(context: TransferContext, file: FileIdentity) {
      if (!persistent) return null;
      const key = transferKey(context, file);
      const row = await findTransfer(key, file);
      guard();
      const id = rowId(...key);
      transferRows.set(id, row?.id ?? id);
      return row?.value ?? null;
    },
    async saveTransfer(context: TransferContext, file: FileIdentity, record: DroneB6TransferRecord) {
      if (!persistent) return;
      const key = transferKey(context, file);
      const id = rowId(...key);
      const originalId = transferRows.get(id) ?? (await findTransfer(key, file))?.id ?? id;
      await write(originalId, transferRecord(record, file));
      transferRows.set(id, originalId);
    },
    async readAttach() {
      const rows = await findAttach();
      guard();
      return (rows.pending ?? rows.current ?? rows.latest)?.value ?? null;
    },
    async saveAttach(record: DroneB6AttachRecord) {
      if (!persistent) return;
      const next = attachRecord(record);
      const rows = await findAttach();
      const current = rows.pending ?? rows.current;
      const prior = current?.value;
      const sameRequest = prior && JSON.stringify(prior.request) === JSON.stringify(next.request);
      if (
        (prior?.state === 'PENDING' && !sameRequest) ||
        (next.state !== 'PENDING' && (prior?.state !== 'PENDING' || !sameRequest))
      ) throw new DroneB6JournalError('b6_journal_attach_changed');
      await write(current?.id ?? attachKey, next, current?.payload ?? null);
    },
  };
}

function responseRecord(record: DroneB6ResponseRecord): DroneB6ResponseRecord {
  const { state, request } = record;
  const { decision, droneId, reason, ifMatch, idempotencyKey } = request;
  const validDecision = decision === 'ACCEPT' || decision === 'DECLINE';
  const validAccept = decision === 'ACCEPT' && uuid(droneId) && reason === null;
  const validDecline = decision === 'DECLINE' && droneId === null && typeof reason === 'string' && reason.trim().length > 0 && reason.trim().length <= 1000;
  if (
    !['PENDING', 'ACCEPTED', 'REJECTED'].includes(state) ||
    !validDecision || (!validAccept && !validDecline) ||
    !isDroneB6MissionEtag(ifMatch) || !uuid(idempotencyKey)
  ) throw new DroneB6JournalError('b6_journal_response_invalid');
  return {
    state,
    request: {
      decision,
      droneId,
      reason: decision === 'DECLINE' ? reason!.trim() : null,
      ifMatch,
      idempotencyKey,
    },
  };
}

/** Mission-scoped durable M17 response journal (isolated by environment, actor, [projectId, missionId]). */
export function openDroneB6ResponseJournal(mission: { projectId: string; missionId: string }, assertCurrent: () => void) {
  const resource = JSON.stringify([mission.projectId, mission.missionId]);
  const scope = operatorReadScope(resource);
  const [environment, identity] = scope ? JSON.parse(scope) as [string, string] : ['', ''];
  const actorId = identity ? (JSON.parse(identity) as [string, string])[0] : '';
  const guard = () => {
    if (!scope || operatorReadScope(resource) !== scope) throw new DroneB6JournalError('b6_journal_scope_changed');
    assertCurrent();
  };
  const persistent = hasNativeDroneB6Journal;
  const getDatabase = async () => {
    guard();
    if (
      !Constants || !ExecutionEnvironment || Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
      ![mission.projectId, mission.missionId].every(uuid)
    ) throw new DroneB6JournalError('b6_journal_unavailable');
    try {
      const db = openDatabase();
      await initDatabase(db);
      guard();
      return db;
    } catch {
      throw new DroneB6JournalError('b6_journal_unavailable');
    }
  };
  const rowId = JSON.stringify([RESPONSE_KIND, scope, 'respond']);
  const activeMission = JSON.stringify([environment, actorId, resource]);

  const findResponse = async () => {
    guard();
    if (!persistent) return { pending: undefined, current: undefined, latest: undefined };
    const db = await getDatabase();
    try {
      const suffix = ',"respond"]';
      const rows = await db.getAllAsync<{ id: string; payload: string }>(
        'SELECT id, payload FROM local_draft WHERE kind = ? AND substr(id, -length(?)) = ? ORDER BY updated_at DESC, id',
        RESPONSE_KIND, suffix, suffix,
      );
      guard();
      const matched = rows.flatMap(row => {
        const [kind, savedScope] = JSON.parse(row.id);
        const [savedEnvironment, savedIdentity, savedResource] = JSON.parse(savedScope);
        if (kind !== RESPONSE_KIND || savedEnvironment !== environment || savedResource !== resource) return [];
        const [savedActorId, savedSid] = JSON.parse(savedIdentity);
        if (savedActorId !== actorId || typeof savedSid !== 'string' || !savedSid) return [];
        return [{ ...row, value: responseRecord(JSON.parse(row.payload)) }];
      });
      const pending = matched.filter(row => row.value.state === 'PENDING');
      if (pending.length > 1) throw new DroneB6JournalError('b6_journal_response_ambiguous');
      return { pending: pending[0], current: matched.find(row => row.id === rowId), latest: matched[0] };
    } catch (error) {
      if (error instanceof DroneB6JournalError) throw error;
      throw new DroneB6JournalError('b6_journal_read_failed');
    }
  };

  const write = async (id: string, value: unknown, expected?: string | null) => {
    guard();
    if (!persistent) return;
    const db = await getDatabase();
    const now = new Date().toISOString();
    const payload = JSON.stringify(value);
    let result;
    try {
      if (expected === null || expected === undefined) {
        result = await db.runAsync(
          'INSERT INTO local_draft (id, kind, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at',
          id, RESPONSE_KIND, payload, now, now,
        );
      } else {
        result = await db.runAsync(
          'UPDATE local_draft SET payload = ?, updated_at = ? WHERE id = ? AND kind = ? AND payload = ?',
          payload, now, id, RESPONSE_KIND, expected,
        );
      }
    } catch {
      throw new DroneB6JournalError('b6_journal_write_failed');
    }
    guard();
    if (result.changes !== 1) throw new DroneB6JournalError('b6_journal_write_conflict');
  };

  return {
    persistent,
    acquire() {
      guard();
      if (busyMissions.has(activeMission)) throw new DroneB6JournalError('b6_journal_busy');
      busyMissions.add(activeMission);
      return () => busyMissions.delete(activeMission);
    },
    async readResponse(): Promise<DroneB6ResponseRecord | null> {
      const rows = await findResponse();
      guard();
      return (rows.pending ?? rows.current ?? rows.latest)?.value ?? null;
    },
    async saveResponse(record: DroneB6ResponseRecord): Promise<void> {
      if (!persistent) return;
      const next = responseRecord(record);
      const rows = await findResponse();
      const current = rows.pending ?? rows.current;
      const prior = current?.value;
      const sameRequest = prior && JSON.stringify(prior.request) === JSON.stringify(next.request);
      if (
        (prior?.state === 'PENDING' && !sameRequest) ||
        (next.state !== 'PENDING' && (prior?.state !== 'PENDING' || !sameRequest))
      ) throw new DroneB6JournalError('b6_journal_response_changed');
      await write(current?.id ?? rowId, next, current?.payload ?? null);
    },
  };
}
