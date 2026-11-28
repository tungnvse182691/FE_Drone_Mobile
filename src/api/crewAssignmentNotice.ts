import { apiClient } from './client';
import { readNotification, readNotificationTarget } from './notificationsApi';
import { currentQueueIdentity, sameQueueIdentity, type QueueIdentity } from '../offline/upload-queue';
import { openDatabase, initDatabase } from '../offline/database';
import { uuidv4 } from '../utils/uuid';

const KIND = 'CREW_ASSIGNMENT_NOTICE_READ_V1';
type ReadIntent = { scope: string; key: string; etag: string };

async function scopedNotice(owner: QueueIdentity, id: string) {
  const target = await readNotificationTarget(id);
  if (!sameQueueIdentity(owner) || target?.kind !== 'crew-assignment-ended') throw Error('crew_notice_scope_changed');
  return target;
}

/** Explicit acknowledgment only. Read-before-send can reconcile a lost reply. */
export async function markCrewAssignmentNoticeRead(id: string): Promise<void> {
  const owner = currentQueueIdentity();
  if (owner?.role !== 'REPAIR_CREW') throw Error('crew_notice_session_invalid');
  const check = () => { if (!sameQueueIdentity(owner)) throw Error('crew_notice_session_changed'); };
  await scopedNotice(owner, id);
  const notice = await readNotification(id);
  check();
  if (notice.data.read) return;

  const db = openDatabase();
  await initDatabase(db);
  check();
  const resource = `crew-notice-read:${JSON.stringify([owner.environment, owner.actor, id])}`;
  let intent: ReadIntent | undefined;
  await db.withExclusiveTransactionAsync(async tx => {
    check();
    const stored = await tx.getFirstAsync<{ payload: string }>('SELECT payload FROM local_draft WHERE id=? AND kind=?', resource, KIND);
    check();
    if (stored) {
      const previous = JSON.parse(stored.payload) as ReadIntent;
      if (previous.scope !== owner.scope || previous.etag !== notice.etag ||
          typeof previous.key !== 'string' || !/^[0-9a-f-]{36}$/i.test(previous.key)) throw Error('crew_notice_read_needs_reconciliation');
      intent = previous;
    } else {
      intent = { scope: owner.scope, key: uuidv4(), etag: notice.etag };
      const now = new Date().toISOString();
      await tx.runAsync('INSERT INTO local_draft (id,kind,payload,created_at,updated_at) VALUES (?,?,?,?,?)',
        resource, KIND, JSON.stringify(intent), now, now);
      check();
    }
  });
  if (!intent) throw Error('crew_notice_read_needs_reconciliation');
  await scopedNotice(owner, id);
  check();
  await apiClient.post(`/notifications/${id}/read`, undefined, {
    headers: { 'Idempotency-Key': intent.key, 'If-Match': intent.etag },
  });
  check();
  if (!(await readNotification(id)).data.read) throw Error('crew_notice_readback_invalid');
  check();
}
