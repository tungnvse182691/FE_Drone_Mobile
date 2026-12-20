import { initDatabase, openDatabase } from '../offline/database';
import { operatorReadScope } from '../hooks/useOperatorReadScope';
import { useAuthStore } from '../store/auth';

import type { OperatorSurveyTask } from './droneApi';

const KIND = 'operator_survey_read_v2';
type CachedTask = OperatorSurveyTask & { segmentCount?: number; scope?: { segmentIds: string[] }[]; surveyType?: string | null };
type SnapshotRow = { id: string; data: string; cached_at: string };

function checkedTask(task: CachedTask, actor: string, resource?: string) {
  // Validate the payload independently of the SQLite key before displaying a snapshot.
  const { validateSurveyTask } = require('./droneApi') as typeof import('./droneApi');
  validateSurveyTask(task, actor);
  if (resource && resource !== 'survey-detail:' + task.projectId + ':' + task.id) throw Error('operator_cache_resource');
  if (task.scope != null && (!Array.isArray(task.scope) ||
      task.scope.some(band => !Array.isArray(band?.segmentIds)))) throw Error('operator_cache_scope');
  return {
    id: task.id, projectId: task.projectId, operatorId: task.operatorId, status: task.status,
    projectName: task.projectName, dueAt: task.dueAt,
    surveyType: task.surveyType == null || typeof task.surveyType === 'string' ? task.surveyType : undefined,
    segmentCount: task.scope?.reduce((sum, band) => sum + band.segmentIds.length, 0) ??
      (Number.isSafeInteger(task.segmentCount) && task.segmentCount! >= 0 ? task.segmentCount : 0),
  };
}

export type SavedSurveyWork = {
  projectId: string; taskId: string; segmentCount: number; bands: string[];
  access: [number, number] | null; cachedAt?: string;
};

const keyFor = (scope: string, resource: string) => JSON.stringify([KIND, scope, resource]);
const detailKey = (task: OperatorSurveyTask) => 'survey-detail:' + task.projectId + ':' + task.id;
const prefixFor = (scope: string) => JSON.stringify([KIND, scope]).slice(0, -1) + ',';
type Database = ReturnType<typeof openDatabase>;

async function saveTasks(db: Database, scope: string, actor: string, items: CachedTask[], resource?: string) {
  const rows = new Map<string, string>();
  for (const source of items) {
    const task = checkedTask(source, actor, resource);
    const name = detailKey(task);
    rows.set(keyFor(scope, name), JSON.stringify({ schema: 1, scope, resource: name, value: { data: task } }));
  }
  if (!rows.size) return;
  const now = new Date().toISOString();
  await db.runAsync('INSERT OR REPLACE INTO task_cache (id, kind, data, cached_at) VALUES ' +
    [...rows].map(() => '(?, ?, ?, ?)').join(','),
    ...[...rows].flatMap(([key, data]) => [key, KIND, data, now]));
}

async function localPage(db: Database, scope: string, actor: string, waiting: boolean, check: () => void) {
  const prefix = prefixFor(scope);
  const rows = await db.getAllAsync<SnapshotRow>(
    'SELECT id, data, cached_at FROM task_cache WHERE kind = ? AND substr(id, 1, ?) = ? ORDER BY cached_at DESC',
    KIND, prefix.length, prefix);
  check();
  const items = [];
  let cachedAt: string | null = null;
  for (const row of rows) {
    try {
      const saved = JSON.parse(row.data);
      if (saved.schema !== 1 || saved.scope !== scope || !saved.resource.startsWith('survey-detail:') ||
          keyFor(scope, saved.resource) !== row.id || !Number.isFinite(Date.parse(row.cached_at))) continue;
      const task = checkedTask(saved.value.data, actor, saved.resource);
      if (waiting && !['NEW_ASSIGNED', 'REASSIGNED'].includes(task.status)) continue;
      const { operatorId: _owner, ...display } = task;
      items.push(display);
      cachedAt = row.cached_at;
    } catch { /* Ignore corrupt rows independently. */ }
  }
  if (!cachedAt) throw Error('operator_cache_empty');
  return { items, nextCursor: null, cachedAt, etag: null };
}

function readWorkRow(row: SnapshotRow | null, scope: string, resource: string, actor: string): SavedSurveyWork | null {
  if (!row || !Number.isFinite(Date.parse(row.cached_at))) return null;
  try {
    const saved = JSON.parse(row.data);
    const work = saved.value;
    if (saved.schema !== 1 || saved.scope !== scope || saved.resource !== resource || work.actorId !== actor ||
        resource !== 'survey-work:' + work.projectId + ':' + work.taskId ||
        !Number.isSafeInteger(work.segmentCount) || work.segmentCount < 0 ||
        !Array.isArray(work.bands) || !work.bands.every((b: unknown) => typeof b === 'string' && ['SURFACE', 'LEFT_EDGE', 'RIGHT_EDGE'].includes(b)) ||
        (work.access !== null && (!Array.isArray(work.access) || work.access.length !== 2 ||
          !work.access.every(Number.isFinite) || Math.abs(work.access[0]) > 180 || Math.abs(work.access[1]) > 90))) return null;
    return { taskId: work.taskId, projectId: work.projectId, segmentCount: work.segmentCount,
      bands: work.bands, access: work.access, cachedAt: row.cached_at };
  } catch { return null; }
}

async function revoke(db: Database, scope: string, resource: string) {
  if (resource.startsWith('survey-list:')) {
    const prefix = prefixFor(scope);
    await db.runAsync('UPDATE task_cache SET data = ? WHERE kind = ? AND substr(id, 1, ?) = ?', '{}', KIND, prefix.length, prefix);
    return;
  }
  const detail = resource.replace(/^survey-work:/, 'survey-detail:');
  await db.runAsync('UPDATE task_cache SET data = ? WHERE kind = ? AND id IN (?, ?)', '{}', KIND,
    keyFor(scope, detail), keyFor(scope, detail.replace(/^survey-detail:/, 'survey-work:')));
}

// Work is fetched live for every map or submission. Only the display projection may be persisted.
export async function rememberSurveyWork(actor: string, projectId: string, taskId: string,
  work: SavedSurveyWork | null, current: () => boolean) {
  const scope = operatorReadScope();
  if (!scope || !current() || JSON.parse(JSON.parse(scope)[1])[0] !== actor) return;
  const resource = 'survey-work:' + projectId + ':' + taskId;
  const db = openDatabase();
  await initDatabase(db);
  if (!current() || operatorReadScope() !== scope) return;
  if (!work) return revoke(db, scope, resource);
  const value = { actorId: actor, projectId, taskId, bands: work.bands, access: work.access, segmentCount: work.segmentCount };
  await db.runAsync('INSERT OR REPLACE INTO task_cache (id, kind, data, cached_at) VALUES (?, ?, ?, ?)',
    keyFor(scope, resource), KIND, JSON.stringify({ schema: 1, scope, resource, value }), new Date().toISOString());
}

/** Read snapshots only. Never use these results in command preparation or dispatch. */
export async function readOperatorSnapshot<T extends object>(resource: string, read: () => Promise<T>, isCurrent: () => boolean = () => true): Promise<T & {cachedAt: string | null; work?: SavedSurveyWork | null}> {
  const scope = operatorReadScope();
  if (!scope || !isCurrent()) throw Error('operator_cache_session_invalid');
  const key = JSON.stringify([KIND, scope, resource]);
  const guard = () => { if (!isCurrent() || operatorReadScope() !== scope) throw Error('operator_cache_session_changed'); };
  // Observe account bounce even when the original account is restored during a read.
  let invalid = false;
  const unsubscribe = useAuthStore.subscribe(() => { if (operatorReadScope() !== scope) invalid = true; });
  const check = () => { guard(); if (invalid) throw Error('operator_cache_session_changed'); };
  const database = async () => { const db = openDatabase(); await initDatabase(db); check(); return db; };
  try {
    let result: T;
    try { result = await read(); check(); }
    catch (error) {
      check();
      const e = error as {response?: {status?: number}; request?: unknown; code?: string};
      if (e.response) {
        if ([401,403,404].includes(e.response.status ?? 0)) {
          try {
            const db = await database();
            await revoke(db, scope, resource);
          } catch { /* Never substitute a snapshot for an access denial. */ }
        }
        throw error;
      }
      // Only a transport failure can fall back; programming/validation errors cannot.
      if (resource === 'survey-list:more' || e.code === 'ERR_CANCELED') throw error;
      if (!e.request && !['ERR_NETWORK','ECONNABORTED','ETIMEDOUT'].includes(e.code ?? '')) throw error;
      try {
        const db = await database();
        if (resource.startsWith('survey-list:')) {
          const page = await localPage(db, scope, JSON.parse(JSON.parse(scope)[1])[0], resource === 'survey-list:WAITING', check);
          check();
          return page as unknown as T & { cachedAt: string };
        }
        const row = await db.getFirstAsync<{data: string; cached_at: string}>('SELECT data, cached_at FROM task_cache WHERE id = ? AND kind = ?', key, KIND);
        check();
        if (!row || !Number.isFinite(Date.parse(row.cached_at))) throw error;
        const saved = JSON.parse(row.data);
        if (saved.schema !== 1 || saved.scope !== scope || saved.resource !== resource || !saved.value || typeof saved.value !== 'object') throw error;
        if (resource.startsWith('survey-detail:')) {
          const actor = JSON.parse(JSON.parse(scope)[1])[0];
          const data = checkedTask(saved.value.data, actor, resource);
          const name = resource.replace(/^survey-detail:/, 'survey-work:');
          const workRow = await db.getFirstAsync<SnapshotRow>('SELECT id, data, cached_at FROM task_cache WHERE id = ? AND kind = ?', keyFor(scope, name), KIND);
          check();
          return { data, work: readWorkRow(workRow, scope, name, actor), etag: null, cachedAt: row.cached_at } as unknown as T & { cachedAt: string };
        }
        // Cached ETags cannot authorize a mutation.
        return {...saved.value, etag: null, cachedAt: row.cached_at};
      } catch { check(); throw error; }
    }
    try {
      const db = await database();
      if (resource.startsWith('survey-list:') || resource.startsWith('survey-detail:')) {
        const page = result as { data?: CachedTask; items?: CachedTask[] };
        await saveTasks(db, scope, JSON.parse(JSON.parse(scope)[1])[0],
          page.items ?? [page.data!], resource.startsWith('survey-detail:') ? resource : undefined);
      } else await db.runAsync('INSERT OR REPLACE INTO task_cache (id, kind, data, cached_at) VALUES (?, ?, ?, ?)',
        key, KIND, JSON.stringify({schema:1, scope, resource, value:{...result, etag:null}}, (name, value) =>
          ['version', 'scopeVersion', 'supplementTaskId'].includes(name) ? undefined : value), new Date().toISOString());
    } catch { /* Cache failure must not conceal a successful authorized GET. */ }
    check();
    return {...result, cachedAt: null};
  } finally { unsubscribe(); }
}

export function operatorCachedNotice(cachedAt: string | null): string | null {
  return cachedAt ? `Bản lưu trên máy · Đã tải lúc ${new Date(cachedAt).toLocaleString('vi-VN')}. Kết nối lại để cập nhật phân công.` : null;
}
