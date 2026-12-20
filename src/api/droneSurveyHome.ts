import { vietnamDayKey } from '../hooks/useVietnamMidnightRefresh';
import { listOperatorSurveyTasksReal, type OperatorSurveyTask } from './droneApi';
import { readSurveyDatasetPage, type SurveyResource } from './droneSurveyResources';

type Authority = Parameters<typeof listOperatorSurveyTasksReal>[0];
type Submission = 'submitted' | 'pending' | 'unknown';
type Task = OperatorSurveyTask;
const beforeSubmission = new Set(['NEW_ASSIGNED', 'REASSIGNED', 'ACCEPTED', 'IN_PROGRESS']);
const afterSubmission = new Set(['SUBMITTED', 'COMPLETED']);
const inactive = new Set(['REJECTED', 'CANCELLED', 'POSTPONED']);

export const surveyHomeTaskKey = (task: Task) => task.id.toLowerCase();
export const surveyHomeWaiting = (task: Task) => ['NEW_ASSIGNED', 'REASSIGNED'].includes(task.status);
export const surveyHomeEligible = (task: Task) => !inactive.has(task.status);
export const surveyHomeDueTime = (task: Task) => task.dueAt == null ? Infinity : Date.parse(task.dueAt);
export function surveyHomeDueDay(task: Task) {
  const time = surveyHomeDueTime(task);
  return Number.isFinite(time) ? vietnamDayKey(time) : null;
}

export type SurveyHomeSnapshot = {
  tasks: Task[];
  asOf: number;
  submissions: ReadonlyMap<string, Submission>;
};

async function hasSubmittedDataset(scope: SurveyResource, asOf: number) {
  const visited = new Set<string>();
  let cursor: string | null = null;
  do {
    const page = await readSurveyDatasetPage(scope, cursor);
    if (page.nextCursor && visited.has(page.nextCursor)) throw new Error('survey_home_dataset_page_invalid');
    if (page.items.some(item => item.submittedAt !== null && Date.parse(item.submittedAt) <= asOf)) return true;
    cursor = page.nextCursor;
    if (cursor) visited.add(cursor);
  } while (cursor);
  return false;
}

export async function loadSurveyHome(authority: Authority, dayKey: string, signal: AbortSignal): Promise<SurveyHomeSnapshot> {
  const assertCurrent = () => {
    if (signal.aborted || !authority.isCurrent()) throw new Error('survey_home_superseded');
  };
  const tasks = new Map<string, Task>();
  const observedAt = new Map<string, number>();
  const visited = new Set<string>();
  let cursor: string | null = null;
  let asOf = NaN;
  let previousAsOf = -Infinity;
  do {
    assertCurrent();
    const page = await listOperatorSurveyTasksReal(authority, { limit: 100, cursor, signal });
    assertCurrent();
    const timestamp = typeof page.asOf === 'string' ? Date.parse(page.asOf) : NaN;
    if (!Number.isFinite(timestamp) || timestamp < previousAsOf || (page.nextCursor && visited.has(page.nextCursor))) {
      throw new Error('survey_home_task_page_invalid');
    }
    previousAsOf = timestamp;
    if (!Number.isFinite(asOf)) asOf = timestamp;
    for (const task of page.items) {
      const key = surveyHomeTaskKey(task);
      const existing = tasks.get(key);
      if ((task.dueAt != null && !Number.isFinite(surveyHomeDueTime(task))) || (existing &&
          (existing.projectId.toLowerCase() !== task.projectId.toLowerCase() || existing.version !== task.version ||
           existing.status !== task.status || existing.dueAt !== task.dueAt))) {
        throw new Error('survey_home_task_page_invalid');
      }
      if (!existing) {
        tasks.set(key, task);
        observedAt.set(key, timestamp);
      }
    }
    cursor = page.nextCursor;
    if (cursor) visited.add(cursor);
  } while (cursor);

  const submissions = new Map<string, Submission>();
  const unresolved: Task[] = [];
  for (const task of tasks.values()) {
    if (!surveyHomeEligible(task)) continue;
    const key = surveyHomeTaskKey(task);
    if (beforeSubmission.has(task.status)) submissions.set(key, 'pending');
    else if (afterSubmission.has(task.status) && observedAt.get(key) === asOf) submissions.set(key, 'submitted');
    else if (surveyHomeDueTime(task) < asOf || surveyHomeDueDay(task) === dayKey) unresolved.push(task);
  }
  // Only resolve tasks whose submission history affects one of the displayed metrics.
  // Each worker completes its task before starting another paginated dataset read.
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(3, unresolved.length) }, async () => {
    while (next < unresolved.length) {
      assertCurrent();
      const task = unresolved[next++];
      let submission: Submission;
      try {
        submission = await hasSubmittedDataset({ ...authority, projectId: task.projectId, taskId: task.id, signal }, asOf)
          ? 'submitted' : 'pending';
      } catch {
        assertCurrent();
        submission = 'unknown';
      }
      submissions.set(surveyHomeTaskKey(task), submission);
    }
  }));
  assertCurrent();
  return { tasks: [...tasks.values()], asOf, submissions };
}

export function surveyHomeMetrics(snapshot: SurveyHomeSnapshot, todayKey: string) {
  const { tasks, asOf, submissions } = snapshot;
  const today = tasks.filter(task => surveyHomeDueDay(task) === todayKey);
  const dueToday = today.filter(surveyHomeEligible);
  const pastDue = tasks.filter(task => surveyHomeEligible(task) && surveyHomeDueTime(task) < asOf);
  const isKnown = (task: Task) => {
    const submission = submissions.get(surveyHomeTaskKey(task));
    return submission === 'submitted' || submission === 'pending';
  };
  return {
    today,
    waiting: tasks.filter(surveyHomeWaiting),
    noDue: tasks.filter(task => surveyHomeEligible(task) && task.dueAt == null),
    overdue: pastDue.every(isKnown) ? pastDue.filter(task => submissions.get(surveyHomeTaskKey(task)) === 'pending') : null,
    progress: dueToday.every(isKnown) ? {
      total: dueToday.length,
      submitted: dueToday.filter(task => submissions.get(surveyHomeTaskKey(task)) === 'submitted').length,
    } : null,
  };
}
