import { apiClient } from './client';
import { readForCrew } from './defectGroups';
import { isCrewResourceId } from './crewApi';
import { CREW_WO_DETAIL } from '../constants/routes';
import type { QueueIdentity } from '../offline/upload-queue';

type Member = { itemId:string; packageId:string; crewId:string|null; taskId:string|null; assignmentId:string|null; confirmed:boolean };
type Group = { id:string; projectId:string; name:string; visibility:string; members:Member[] };
type Page = { items:Group[]; nextAfterGroupId:string|null; limit:number };
function valid(condition:unknown): asserts condition {
  if (!condition) throw Error('normal_dispatch_invalid');
}
function sameId(a:string|null|undefined, b:string|null|undefined) {
  return typeof a === 'string' && typeof b === 'string' && !!a && !!b && a.toLowerCase()===b.toLowerCase();
}
function validate(g:Group, owner:QueueIdentity, project:string) {
  valid(sameId(g.projectId, project) && isCrewResourceId(g.id) && typeof g.name==='string' &&
    g.visibility==='ASSIGNED_MEMBERS_ONLY' && Array.isArray(g.members) && g.members.length);
  valid(new Set(g.members.map(m => m.itemId.toLowerCase())).size === g.members.length);
  for (const m of g.members) valid(sameId(m.crewId, owner.actor) && isCrewResourceId(m.itemId) &&
    isCrewResourceId(m.packageId) && typeof m.confirmed==='boolean' &&
    (m.taskId==null || isCrewResourceId(m.taskId)) && (m.assignmentId==null || isCrewResourceId(m.assignmentId)));
}
export async function normalPage(owner:QueueIdentity, project:string, afterGroupId?:string, signal?:AbortSignal) {
  valid(owner.role==='REPAIR_CREW' && isCrewResourceId(project) && (afterGroupId===undefined || isCrewResourceId(afterGroupId)));
  const {data}=await readForCrew(owner,signal,()=>apiClient.get<Page>(`/projects/${project}/normal-dispatch-groups`,
    {signal,params:{limit:20,afterGroupId}}));
  valid(Array.isArray(data.items) && Number.isInteger(data.limit) && data.limit>=1 && data.limit<=50 &&
    data.items.length<=data.limit &&
    (data.nextAfterGroupId==null || (isCrewResourceId(data.nextAfterGroupId) && !sameId(data.nextAfterGroupId, afterGroupId))));
  valid(new Set(data.items.map(g => g.id.toLowerCase())).size === data.items.length);
  data.items.forEach(g=>validate(g,owner,project));
  return data;
}
export async function normalDetail(owner:QueueIdentity, project:string, group:string, signal?:AbortSignal) {
  valid(owner.role==='REPAIR_CREW' && isCrewResourceId(project) && isCrewResourceId(group));
  const {data}=await readForCrew(owner,signal,()=>apiClient.get<Group>(`/projects/${project}/normal-dispatch-groups/${group}`,{signal}));
  validate(data,owner,project);
  valid(sameId(data.id, group));
  return data;
}
export function normalRoute(group:Group,m:Member) {
  if (!m.taskId || !m.assignmentId || !group.members.includes(m)) return null;
  return {pathname:CREW_WO_DETAIL,params:{projectId:group.projectId,id:m.taskId,assignmentId:m.assignmentId,
    normalItemId:m.itemId,normalPackageId:m.packageId}} as const;
}
