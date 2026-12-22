import { offlineGuid, offlineWebDate, offlineWebString, type OfflineRecord, type Sha256 } from './crewOfflineProtocol';
import { readOfflineResource, validateBatch, validatePointSnapshot, validatePolicyPointSnapshot, type OfflineBatchReceipt, type OfflineItemReceipt, type SourceSnapshot } from './crewOfflineWorkflow';
import { isCrewResourceId, isRepairItemVersion } from './crewApi';
import { crewReadGuard } from './crewSafetyWorkflow';
import type { QueueIdentity } from '../offline/upload-queue';

// OfflineFieldPointProtocol V3 and OfflineFieldPolicyPointProtocol V4 at d29b4370. Transport bytes only. No execution, signing or queue transition here.
const kinds = {
  record: 'POINT_RECORD', source: 'POINT_SOURCE', assess: 'POINT_ASSESSMENT', start: 'POINT_START',
  finish: 'POINT_FINISH', submit: 'POINT_SUBMISSION', incident: 'POINT_INCIDENT', 'normal-referral': 'POINT_NORMAL_REFERRAL',
} as const;
export interface PointCapture {
  captureOriginId: string; purpose: 'BEFORE' | 'MEASUREMENT' | 'AFTER'; checksumSha256: string;
  mediaType: 'image/jpeg' | 'image/png'; sizeBytes: number; capturedAt: string | null; facts?: OfflineRecord;
}
export interface PointIntent {
  pointId: string; action: keyof typeof kinds; body: OfflineRecord; captures: PointCapture[]; occurredAt?: string;
}
export interface PointBatchSource {
  identity: QueueIdentity; projectId: string; snapshot: SourceSnapshot; registrationId: string;
  deviceId: string; sourceBatchId: string;
}
function requirePoint(valid: unknown): asserts valid {
  if (!valid) throw Error('offline_point_protocol_invalid');
}
function guid(id: unknown) {
  const normalized = offlineGuid(id);
  requirePoint(id === normalized);
  return normalized;
}
function object(value: unknown): OfflineRecord {
  requirePoint(value && typeof value === 'object' && !Array.isArray(value));
  return value as OfflineRecord;
}
// JsonElement retains member order and number tokens. Only emit lossless finite JS values.
function json(value: unknown, depth = 0): string {
  requirePoint(depth < 48);
  if (value === null || typeof value === 'boolean') return String(value);
  if (typeof value === 'string') return offlineWebString(value);
  if (typeof value === 'number') {
    requirePoint(Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value)));
    return String(value);
  }
  if (Array.isArray(value)) return '[' + Array.from(value, v => json(v, depth + 1)).join(',') + ']';
  const data = object(value), keys = Object.keys(data);
  requirePoint(!keys.includes('__proto__') && new Set(keys.map(k => k.toUpperCase())).size === keys.length);
  return '{' + keys.map(k => offlineWebString(k) + ':' + json(data[k], depth + 1)).join(',') + '}';
}
const empty = (v: unknown) => Array.isArray(v) && !v.length;
const digest = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
function encodePoint(intent: PointIntent) {
  const { action, body, captures, occurredAt } = intent;
  requirePoint(Object.prototype.hasOwnProperty.call(kinds, action) && Array.isArray(captures));
  const fields = {
    record: 'clientObservationId assignmentId flowVersion subjectKind',
    source: 'originId grantId description defectTypeCode severity observedAt locationProof scope measurements stopConditions evidence checklistVersion',
    assess: 'originId source policyFacts photos', start: 'originId dependencyId', finish: 'originId dependencyId',
    submit: 'originId assessmentId startOriginId finishOriginId photos', incident: 'originId startOriginId reason photos',
    'normal-referral': 'originId assessmentId subjectVersion',
  };
  const allowed = fields[action].split(' ');
  requirePoint(Object.keys(object(body)).every(key => allowed.includes(key)));
  const pointId = guid(intent.pointId), kind = kinds[action];
  const origin = action === 'record' ? guid(body.clientObservationId) : guid(body.originId);
  const timed = action === 'start' || action === 'finish';
  if (timed) {
    guid(body.dependencyId);
    requirePoint(typeof occurredAt === 'string' && /(?:Z|\+00:00)$/.test(occurredAt) && Date.parse(occurredAt) > Date.parse('0001-01-01T00:00:00Z'));
  } else requirePoint(occurredAt == null);
  if (action === 'record') {
    requirePoint(pointId === origin);
    if (body.flowVersion != null) requirePoint(body.flowVersion === 3 && ['ASSIGNED_DEFECT', 'DISCOVERED_SOURCE'].includes(String(body.subjectKind)));
  }
  if (action === 'source' || action === 'assess') {
    if (action === 'assess' && body.policyFacts != null) {
      requirePoint(body.originId === origin && empty(body.photos) && object(body.policyFacts));
    } else {
    const source = action === 'source' ? body : object(body.source);
    requirePoint(source.originId === origin && empty(source.evidence) && (action === 'source' || empty(body.photos)) &&
      Object.keys(source).every(key => fields.source.split(' ').includes(key)));
    }
  }
  if (action === 'submit' || action === 'incident' || action === 'normal-referral') {
    if (action === 'normal-referral') { guid(body.assessmentId); const subject = object(body.subjectVersion); guid(subject.id); requirePoint(typeof subject.kind === 'string' && typeof subject.version === 'string' && !!subject.version); }
    else {
    guid(body.startOriginId); requirePoint(empty(body.photos));
    if (action === 'submit') { guid(body.finishOriginId); guid(body.assessmentId); }
    else requirePoint(typeof body.reason === 'string' && body.reason.trim().length > 0);
    }
  }
  requirePoint(captures.length <= (timed || action === 'record' ? 0 : action === 'assess' ? 10 : 5));
  const ids = new Set<string>(), hashes = new Set<string>();
  const bytes = Array.from(captures, c => {
    requirePoint(c);
    const id = guid(c.captureOriginId);
    requirePoint(!ids.has(id) && digest(c.checksumSha256) && !hashes.has(c.checksumSha256) &&
      ['image/jpeg', 'image/png'].includes(c.mediaType) && Number.isSafeInteger(c.sizeBytes) && c.sizeBytes > 0 &&
      (action === 'source' ? c.purpose === 'BEFORE' : action === 'assess' ? ['BEFORE', 'MEASUREMENT'].includes(c.purpose) : c.purpose === 'AFTER'));
    ids.add(id); hashes.add(c.checksumSha256);
    const facts = c.facts == null ? '' : json(object(c.facts));
    requirePoint(facts.length <= 8192);
    const fields = json({ captureOriginId: id, purpose: c.purpose, checksumSha256: c.checksumSha256, mediaType: c.mediaType, sizeBytes: c.sizeBytes });
    return fields.slice(0, -1) + ',"capturedAt":' + (c.capturedAt === null ? 'null' : offlineWebDate(c.capturedAt)) +
      (facts ? ',"facts":' + facts : '') + '}';
  });
  const bodyBytes = json(object(body));
  requirePoint(bodyBytes.length <= 131072);
  const point = `{"pointId":"${pointId}","action":"${action}","body":${bodyBytes},"captures":[${bytes.join(',')}]` +
    (timed ? ',"occurredAt":' + offlineWebDate(occurredAt) : '') + '}';
  return { kind, origin, point, pointId, captures: bytes };
}

/** One ordered chain for one point. New points start with RECORD. Existing points need a snapshot pin.
 * START is limited to a same-chain assessment so an unrelated grant cannot authorize work. */
export async function buildPointManifest(source: PointBatchSource, intents: PointIntent[], sha: Sha256) {
  const { snapshot } = source, identity = { ...source.identity };
  const projectId = guid(source.projectId), sourceBatchId = guid(source.sourceBatchId);
  const sourceDeviceRegistrationId = guid(source.registrationId), sourceDeviceId = guid(source.deviceId);
  const snapshotBody = snapshot.snapshot as Record<string, unknown>;
  const policy = snapshotBody?.fieldPolicyPointAuthority != null;
  const authority = policy ? validatePolicyPointSnapshot(snapshot, identity, projectId) : validatePointSnapshot(snapshot, identity, projectId);
  const snapshotId = guid(snapshot.id), taskId = guid(snapshot.taskId), assignmentId = guid(snapshot.assignmentId);
  const originalActorId = guid(identity.actor), taskVersion = snapshot.taskVersion;
  requirePoint(authority.deviceRegistrationId === sourceDeviceRegistrationId && intents.length > 0 && intents.length <= 1000);
  const target = guid(intents[0].pointId);
  const pin = authority.points.find(p => p.id === target);
  requirePoint(!!pin === (intents[0].action !== 'record'));
  const origins = new Set<string>(), declarations = new Map<string, string>();
  let previous: string | undefined, assessment: string | undefined, start: string | undefined, finish: string | undefined;
  let earliest = NaN, latest = NaN, startedAt = NaN;
  const chain = Array.from(intents, (intent, i) => {
    requirePoint(intent);
    const { pointId, point, origin, kind, captures } = encodePoint(intent);
    const { body, action } = intent;
    requirePoint(pointId === target && !origins.has(origin));
    origins.add(origin);
    if (action === 'record') {
      requirePoint(!i && body.assignmentId === assignmentId);
      requirePoint(policy ? body.flowVersion === 3 : body.flowVersion == null && body.subjectKind == null);
      if (authority.schemaVersion === 4 && body.subjectKind === 'ASSIGNED_DEFECT')
        requirePoint(!authority.points.some(p => p.subjectVersion.kind === 'ASSIGNED_DEFECT'));
    }
    if (action === 'assess') requirePoint(policy ? body.policyFacts != null && body.source == null : body.policyFacts == null);
    if (action === 'normal-referral') requirePoint(policy);
    if (authority.schemaVersion === 4 && authority.assignmentMode === 'MEASURE_ONLY')
      requirePoint(['record', 'source', 'assess', 'normal-referral'].includes(action));
    if (action === 'assess' || action === 'source') {
      const facts = action === 'source' ? body : body.policyFacts != null ? object(body.policyFacts) : object(body.source);
      const grantId = facts.grantId;
      const grant = authority.schemaVersion === 4 ? undefined : authority.grants.find(p => p.grant.id === grantId);
      requirePoint(policy ? grantId == null : grantId == null || !!grant);
      if (action === 'assess') {
        assessment = origin;
        earliest = latest = NaN;
        if (policy) {
          earliest = Date.parse(authority.issuedAt);
          latest = policy ? (authority as import('./crewOfflineWorkflow').OfflinePolicyPointAuthority).windowExpiresAt
            ? Date.parse((authority as import('./crewOfflineWorkflow').OfflinePolicyPointAuthority).windowExpiresAt!) : NaN
            : (pin as { originalWindowExpiresAt?: string | null } | undefined)?.originalWindowExpiresAt ?
              Date.parse((pin as { originalWindowExpiresAt: string }).originalWindowExpiresAt) : NaN;
        } else if (grant?.windowExpiresAt && grant.originalWindowStartedAt && grant.parentStartOriginId && !grant.reasonCode &&
            facts.checklistVersion === grant.grant.checklistVersion && facts.defectTypeCode === grant.grant.defectTypeCode) {
          earliest = Math.max(Date.parse(grant.originalWindowStartedAt), Date.parse(grant.grant.startsAt), Date.parse(authority.issuedAt));
          latest = Math.min(Date.parse(grant.windowExpiresAt), Date.parse(grant.grant.endsAt));
        }
      }
    }
    if (action === 'start') {
      startedAt = Date.parse(intent.occurredAt!);
      requirePoint(startedAt >= earliest && startedAt < latest && assessment && body.dependencyId === assessment && previous === assessment);
      start = origin;
    }
    if (action === 'finish' || action === 'incident') {
      if (i) requirePoint(start && previous === start && (action === 'finish' ? body.dependencyId : body.startOriginId) === start);
      if (action === 'finish') {
        if (i) requirePoint(Date.parse(intent.occurredAt!) >= startedAt);
        finish = origin;
      }
    }
    if (action === 'submit' && i) requirePoint(finish && previous === finish && body.finishOriginId === finish &&
      (!start || body.startOriginId === start) && (!assessment || body.assessmentId === assessment));
    captures.forEach((bytes, index) => {
      const id = intent.captures[index].captureOriginId;
      requirePoint(!declarations.has(id) || declarations.get(id) === bytes);
      declarations.set(id, bytes);
    });
    const dependencies = previous ? [previous] : [];
    previous = origin;
    return { point, origin, kind, dependencies };
  });
  const descriptors = [], operations: string[] = [];
  for (const { point, origin: originId, kind, dependencies } of chain) {
    const corePayloadHash = await sha(json({ ...(policy ? { schemaVersion: 4 } : {}), taskId, assignmentId, originalActorId }).slice(0, -1) + ',"point":' + point + '}');
    requirePoint(digest(corePayloadHash));
    const envelope = json({ schemaVersion: policy ? 4 : 3, originId, effectId: originId, kind, originalActorId, sourceDeviceId, snapshotId,
      taskId, assignmentId, taskVersion, corePayloadHash, dependencies, claimedFinishedAt: null, fieldStart: null,
      fieldSubmission: null, repair: null, fieldAction: null }).slice(0, -1) + ',"point":' + point + '}';
    const envelopeHash = await sha(envelope);
    requirePoint(digest(envelopeHash));
    descriptors.push({ originId, effectId: originId, kind, envelopeHash, corePayloadHash, taskId, assignmentId,
      snapshotId, repairResourceId: null, pointResourceId: target });
    operations.push(envelope);
  }
  const items = [...descriptors].sort((a, b) => a.originId < b.originId ? -1 : 1);
  const manifest = json({ schemaVersion: 1, projectId, sourceBatchId, sourceDeviceRegistrationId, items });
  descriptors.forEach(d => Object.freeze(d));
  Object.freeze(descriptors);
  Object.freeze(operations);
  return { manifest, descriptors, operations, attach(signature: string) {
    requirePoint(typeof signature === 'string' && signature.trim());
    return `{"batchId":"${sourceBatchId}","sourceDeviceRegistrationId":"${sourceDeviceRegistrationId}","operations":[${operations.join(',')}],"signature":${offlineWebString(signature)}}`;
  },
  /** Direct sync only. GET may lack a canonical ID for POINT. Preserve the real POST proof. */
  async readback(receipt: OfflineBatchReceipt, signal?: AbortSignal, durableOnly = false) {
    crewReadGuard(identity);
    const post: OfflineBatchReceipt = JSON.parse(JSON.stringify(receipt));
    validateBatch(post);
    requirePoint(!post.fastTrackOfflineIntake && post.items.length === chain.length);
    const serverBatchId = guid(post.batchId);
    const batch = await readOfflineResource<OfflineBatchReceipt>(identity, projectId, 'batches', serverBatchId, signal);
    crewReadGuard(identity);
    validateBatch(batch);
    requirePoint(!batch.fastTrackOfflineIntake && batch.batchId === serverBatchId && batch.items.length === chain.length);
    const verified = [];
    for (const { point, origin: originId, kind } of chain) {
      const expected: PointCapture[] = JSON.parse(point).captures;
      const posted = post.items.find(x => x.originId === originId);
      if (durableOnly && posted?.durableAcknowledgment === false) continue;
      requirePoint(posted && posted.canonicalOriginId === originId);
      function proof(item?: OfflineItemReceipt) {
        const a = item?.admission;
        requirePoint(item && item.originId === originId && item.kind === kind && item.effectId === originId &&
          (item.canonicalOriginId === null || item.canonicalOriginId === originId) && item.durableAcknowledgment === true &&
          ['COMMITTED', 'REPLAYED'].includes(item.state) && item.code === null && a && a.status === 'COMMITTED' &&
          a.projectId === projectId && a.batchId === serverBatchId && a.sourceBatchId === sourceBatchId &&
          a.sourceDeviceRegistrationId === sourceDeviceRegistrationId && a.originId === originId && a.taskId === taskId &&
          a.assignmentId === assignmentId && a.snapshotId === snapshotId && a.originalActorId === originalActorId &&
          a.currentImporterId === originalActorId && a.grantId === null && Array.isArray(a.captures) && a.captures.length === expected.length);
        // The policy repository deliberately returns two different readback
        // shapes. RECORD is a point view, SOURCE is a discovery view, while
        // the remaining point commands wrap the point in { entryId, point,
        // reasonCodes }. Keep these branches strict so a receipt for a
        // different resource cannot satisfy the proof by shape coincidence.
        const outcome = object(item.outcome);
        // POINT_SOURCE is the one policy action whose outcome is a direct
        // FieldDiscoveryView. Do not dereference `.point` before selecting
        // that branch.
        const pointResult = policy && kind === kinds.source
          ? undefined
          : policy && kind === kinds.record ? outcome : object(outcome.point);
        const validatePointResult = (result: OfflineRecord) => {
          requirePoint(result.id === target && result.flowVersion === (policy ? 3 : 2) && result.parentTaskId === taskId &&
            result.projectId === projectId && result.assignmentId === assignmentId && result.crewId === originalActorId &&
            isRepairItemVersion(result.version) && (policy
              ? (result.subjectKind === 'ASSIGNED_DEFECT' ? result.sourceVersion === null :
                result.subjectKind === 'DISCOVERED_SOURCE' && isRepairItemVersion(result.sourceVersion))
              : isRepairItemVersion(result.sourceVersion)));
        };
        let proofVersion: unknown;
        let proofSourceVersion: unknown;
        if (policy && kind === kinds.source) {
          // SubmitPolicyPointSourceCoreAsync persists the FieldDiscovery and
          // SaveOutcomeAsync returns its view directly. It has no `point`
          // member and its id is the discovered source resource id.
          requirePoint(isCrewResourceId(String(outcome.id)) && outcome.id === target &&
            outcome.projectId === projectId && outcome.parentTaskId === taskId &&
            outcome.parentAssignmentId === assignmentId && outcome.crewId === originalActorId &&
            typeof outcome.state === 'string' && outcome.state.trim() &&
            isRepairItemVersion(outcome.version));
          proofVersion = outcome.version;
          proofSourceVersion = null;
        } else {
          requirePoint(pointResult);
          validatePointResult(pointResult);
          if (policy && kind !== kinds.record) {
            requirePoint(outcome.entryId === originId && Array.isArray(outcome.reasonCodes) &&
              outcome.reasonCodes.every(reason => typeof reason === 'string'));
          }
          proofVersion = pointResult.version;
          proofSourceVersion = pointResult.sourceVersion;
        }
        const captures = expected.map(declared => {
          const c = a.captures.find(x => x.captureOriginId === declared.captureOriginId);
          requirePoint(c && c.uploadStatus === 'VERIFIED' && c.uploadFailureCode == null && c.purpose === declared.purpose &&
            c.mediaType === declared.mediaType && c.checksumSha256 === declared.checksumSha256 &&
            c.declaredSizeBytes === declared.sizeBytes && c.sizeBytes === declared.sizeBytes);
          return [guid(c.fileId), guid(c.uploadId)];
        });
        return JSON.stringify([guid(a.id), item.state, item.serverReceivedAt, proofVersion, proofSourceVersion, captures]);
      }
      const expectedProof = proof(posted);
      requirePoint(proof(batch.items.find(x => x.originId === originId)) === expectedProof);
      const origin = await readOfflineResource<OfflineItemReceipt>(identity, projectId, 'origins', originId, signal);
      crewReadGuard(identity);
      requirePoint(proof(origin) === expectedProof);
      verified.push({ originId, effectId: posted.effectId!, kind, canonicalOriginId: posted.canonicalOriginId,
        serverBatchId, state: posted.state, serverReceivedAt: posted.serverReceivedAt });
    }
    return verified;
  } };
}
