import { sameQueueIdentity, type QueueIdentity } from '../offline/upload-queue';
import type { SQLiteDatabase } from 'expo-sqlite';

const KIND = 'CREW_ASSIGNMENT_ENDED_V1';
const revisions = new Map<string, number>();

export const CREW_ASSIGNMENT_ENDED = 'Công việc đã được luân chuyển';

export function isCrewAssignmentEnded(error: unknown): boolean {
  const response = (error as { response?: { status?: number; data?: { code?: unknown } } } | null)?.response;
  return response?.status === 403 && response.data?.code === 'field_assignment_reassigned';
}

function resourceKey(identity: QueueIdentity, projectId: string, taskId: string): string {
  return `crew-assignment-ended:${JSON.stringify([identity.environment, identity.actor, projectId.toLowerCase(), taskId.toLowerCase()])}`;
}

function assertCurrent(identity: QueueIdentity): void {
  if (identity.role !== 'REPAIR_CREW' || !sameQueueIdentity(identity)) throw Error('crew_session_changed');
}

export function crewAssignmentEndRevision(identity: QueueIdentity, projectId: string, taskId: string): number {
  return revisions.get(resourceKey(identity, projectId, taskId)) ?? 0;
}

/** Record the server's explicit denial separately from drafts, snapshots and journals. */
export async function recordCrewAssignmentEnded(identity: QueueIdentity, projectId: string, taskId: string): Promise<void> {
  assertCurrent(identity);
  const key = resourceKey(identity, projectId, taskId);
  revisions.set(key, (revisions.get(key) ?? 0) + 1);
  const { openDatabase, initDatabase } = await import('../offline/database');
  assertCurrent(identity);
  const db = openDatabase();
  await initDatabase(db);
  assertCurrent(identity);
  await db.withExclusiveTransactionAsync(async tx => {
    assertCurrent(identity);
    const now = new Date().toISOString();
    await tx.runAsync('INSERT OR IGNORE INTO local_draft (id,kind,payload,created_at,updated_at) VALUES (?,?,?,?,?)',
      key, KIND, '{}', now, now);
    assertCurrent(identity);
  });
}

export async function hasCrewAssignmentEnded(identity: QueueIdentity, projectId: string, taskId: string, connection?: SQLiteDatabase): Promise<boolean> {
  assertCurrent(identity);
  if (crewAssignmentEndRevision(identity, projectId, taskId)) return true;
  const db = connection ?? await (async () => {
    const { openDatabase, initDatabase } = await import('../offline/database');
    assertCurrent(identity);
    const database = openDatabase();
    await initDatabase(database);
    return database;
  })();
  assertCurrent(identity);
  const row = await db.getFirstAsync<{ id: string }>('SELECT id FROM local_draft WHERE id=? AND kind=?',
    resourceKey(identity, projectId, taskId), KIND);
  assertCurrent(identity);
  return !!row || crewAssignmentEndRevision(identity, projectId, taskId) > 0;
}
