import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useAfterCapture } from './useAfterCapture';
import { Modal, Text, View } from 'react-native';
import { Button } from '../Button';
import { Card } from '../Card';
import { InputField } from '../InputField';
import { ViewFinder } from '../ViewFinder';
import { spacing, warmTypography } from '../../design-tokens';
import { CrewFieldPointWorkflow } from './CrewFieldPointWorkflow';
import { CrewRepairFacts } from './CrewRepairFacts';
import { CrewFastTrackEligibility } from './CrewFastTrackEligibility';
import { sameQueueIdentity, type QueueIdentity } from '../../offline/upload-queue';
import { openBoundRepair, repairAnchor } from '../../api/crewBoundRepair';
import { repairExecutionBlock, repairSupplementBlock, type FieldTaskViewFact } from '../../api/crewApi';
import { repairErrorMessage } from '../../api/crewRepairWorkflow';
import { captureFieldPhoto, measurementTemplate, prepareFieldRepairClaim, prepareFieldRepairSupplement,
  submitFieldDraft, uploadAndSubmitFieldDraft, uploadFieldCapture, validateFieldMeasurements, type FieldDraft } from '../../api/crewFieldDraft';
import { fieldMeasurementTitle } from '../../utils/crew-field-presentation';

type Props = { owner: QueueIdentity; task: FieldTaskViewFact; refreshParent: () => Promise<unknown> };
type Session = Awaited<ReturnType<typeof openBoundRepair>>;
export function CrewBoundRepair(props: Props) {
  const { task, owner } = props;
  const binding = repairAnchor(task, owner.actor);
  if (!binding || !task.assignmentId) return task.mode==='CONDITIONAL_FT' ? <Card>
    <Text style={warmTypography.bodyMd}>Sửa nhanh chưa sẵn sàng. Chưa có đủ thông tin phân công. Chỉ thi công khi hệ thống xác nhận đủ điều kiện.</Text>
    <Button appearance="warm" variant="secondary" title="Thi công sửa chữa nhanh" disabled onPress={()=>{}}/>
  </Card> : null;
  const scope = { projectId: task.projectId, taskId: task.id, assignmentId: task.assignmentId };
  return <CrewFieldPointWorkflow {...props} scope={scope} repairBinding={binding}
    key={JSON.stringify([owner.partition, owner.scope, binding])}>
    <Execution {...props} key={JSON.stringify([task.version, task.repairContext?.itemVersion, task.status])} />
  </CrewFieldPointWorkflow>;
}

export function Execution({ owner, task, refreshParent }: Props) {
  const active = useRef(true), lock = useRef(false);
  const current = useCallback(() => active.current && sameQueueIdentity(owner), [owner]);
  const [snapshot, setSnapshot] = useState<{session: Session; draft: FieldDraft}>();
  const [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState(false);
  const confirmation = useAfterCapture(snapshot);
  const closeCamera = () => { confirmation.reset(); setCamera(false); };
  const [value, setValue] = useState(''), [method, setMethod] = useState(''), [instrument, setInstrument] = useState('');
  const [revision, setRevision] = useState(0);
  const ctx = task.repairContext!;
  useEffect(() => {
    active.current = true;
    let live = true;
    setSnapshot(undefined);
    void (async () => {
      const session = await openBoundRepair(owner, task, () => live && current());
      const { draft } = await session.field();
      if (!live || !current()) return;
      setSnapshot({session, draft});
      const sample = draft.measurements[0];
      setValue(String(sample?.value ?? ''));
      setMethod(sample?.method ?? '');
      setInstrument(sample?.instrument ?? '');
    })().catch(e => { if (live && current()) setNotice(repairErrorMessage(e)); });
    return () => { live = false; active.current = false; };
  }, [owner, task, current, revision]);
  const run = async (fn: (s: Session, f: Awaited<ReturnType<Session['field']>>) => Promise<unknown>) => {
    if (lock.current || !snapshot || !current()) return;
    lock.current = true;
    setBusy(true);
    setNotice('');
    try {
      const s = await openBoundRepair(owner, task, current);
      const f = await s.field();
      if (s.last?.key !== snapshot.session.last?.key || s.last?.phase !== snapshot.session.last?.phase ||
          JSON.stringify(f.draft) !== JSON.stringify(snapshot.draft)) throw Error('repair_reconciliation_pending');
      await fn(s, f);
    } catch (e) { if (current()) setNotice(repairErrorMessage(e)); }
    finally {
      try { if (current()) await refreshParent(); }
      finally {
        lock.current = false;
        if (current()) { setBusy(false); setRevision(n => n + 1); }
      }
    }
  };
  const button = (title: string, action: Parameters<typeof run>[0], disabled = false) =>
    <Button appearance="warm" variant="secondary" title={title} disabled={busy || disabled} onPress={() => void run(action)} />;
  const etag = '"' + task.version + '"';
  const content = () => {
    if (!snapshot) return notice ? <Button appearance="warm" variant="secondary" title="Thử lại" onPress={() => setRevision(n => n + 1)} /> : null;
    const {session: {pending, last}, draft} = snapshot;
    if (pending) return pending.phase === 'REJECTED' ? <Text>Máy chủ đã từ chối lệnh sửa chữa.</Text> :
      button('Đối chiếu và thử lại lệnh sửa chữa', s => s.send('recover', pending.key));
    const supplement = !repairSupplementBlock(task, etag, owner.actor);
    if (draft.command && draft.command.phase !== 'confirmed') return draft.command.phase === 'rejected'
      ? <Text>Máy chủ đã từ chối hồ sơ hiện trường.</Text>
      : button('Đối chiếu hồ sơ hiện trường', (_, f) => submitFieldDraft(f.draft, f.runtime, draft.command?.phase === 'pending'));
    if (supplement && draft.command && draft.result?.id === ctx.attempt?.effectiveSubmissionId)
      return button('Bổ sung hồ sơ sửa chữa', (s, f) => prepareFieldRepairSupplement(s.i, f.runtime));
    if (draft.command) {
      if (supplement && draft.supplement) return button('Gửi bổ sung sửa chữa', s => s.send('supplement'));
      if (!repairExecutionBlock(task, etag, owner.actor, 'attempt') && last?.operation === 'finish')
        return button('Nộp kết quả sửa chữa', s => s.send('attempt'));
      return ctx.attempt?.effectiveSubmissionId === draft.result?.id && draft.result?.id ?
        <Text>Đã đối chiếu hồ sơ sửa chữa.</Text> : null;
    }
    const before = !repairExecutionBlock(task, etag, owner.actor, 'assessment');
    if (before && last?.operation === 'assessment') return last.receipt?.data.readiness === 'READY'
      ? button('Bắt đầu thi công', s => s.send('start')) : <Text>Chưa đủ điều kiện thi công.</Text>;
    if (!repairExecutionBlock(task, etag, owner.actor, 'finish') && last?.operation === 'start')
      return button('Kết thúc thi công', s => s.send('finish'));
    if (last?.operation === 'finish' && !draft.repairClaim && task.status === 'InProgress')
      return button('Lập hồ sơ sau sửa chữa', (s, f) => prepareFieldRepairClaim(s.i, f.runtime));
    if (before && task.fieldDiscoveryId && !last) return button('Đánh giá trước sửa', s => s.send('assessment'));
    const after = !!draft.repairClaim && (supplement || (last?.operation === 'finish' && task.status === 'InProgress'));
    if (!(before && !last || after)) return null;
    const template = measurementTemplate(task.requiredMeasurementType, 'required');
    if (!template || draft.measurements.length > 1) return <Text>Cần kiểm tra lại yêu cầu đo của nhiệm vụ.</Text>;
    const purpose = after ? 'AFTER' : 'BEFORE';
    const count = draft.captures.filter(c => c.purpose === purpose).length;
    return <>
      <InputField appearance="warm" label={fieldMeasurementTitle(template.type)} unit={template.unit}
        keyboardType="decimal-pad" value={value} onChangeText={setValue} />
      <InputField appearance="warm" label="Dụng cụ đo" value={instrument} onChangeText={setInstrument} />
      <InputField appearance="warm" label="Phương pháp đo" value={method} onChangeText={setMethod} />
      {button('Lưu số đo', async (_, f) => {
        const raw = value.trim().replace(',', '.');
        if (!/^\d{1,13}(?:\.\d{1,6})?$/.test(raw)) throw Error('field_measurements_required');
        const sample = f.draft.measurements[0] ?? measurementTemplate(task.requiredMeasurementType, f.runtime.uuid())!;
        f.draft.measurements = [{ ...sample, state: 'KNOWN', value: Number(raw), unknownReason: null,
          method: method.trim(), instrument: instrument.trim() }];
        validateFieldMeasurements(f.draft);
        await f.runtime.write(f.draft);
      })}
      {after && <Button appearance="warm" variant="secondary" title={confirmation.ready?'Đã xác nhận ảnh sau sửa':'Tôi xác nhận đang chụp hiện trạng sau sửa'}
        disabled={busy || confirmation.ready} onPress={confirmation.confirm}/>}
      <Button appearance="warm" variant="secondary" title={(after ? 'Chụp ảnh sau sửa' : 'Chụp ảnh trước sửa') + ' (' + count + '/5)'}
        disabled={busy || count >= 5 || (after && !confirmation.ready)} onPress={() => {if(!after || confirmation.ready)setCamera(true);}} />
      {camera && (!after || confirmation.ready) && <Modal onRequestClose={closeCamera}><View style={{flex:1}}>
        <Button appearance="warm" variant="secondary" title="Đóng máy ảnh" onPress={closeCamera} />
        <ViewFinder appearance="crew" taskKey={task.id} defectType={fieldMeasurementTitle(template.type)} freshLocationOnCapture
          onCapture={(photo, metadata) => {
            setCamera(false);
            if (!metadata) { confirmation.reset(); return; }
            const confirmed=after && confirmation.consume(metadata.capturedAt,draft.repairClaim?.finishAt);
            if(after && !confirmed){setNotice('Kiểm tra mốc kết thúc và xác nhận lại ảnh sau sửa.');return;}
            void run(async (s, f) => {
              const detail = await f.runtime.api.getFieldInspectionTaskDetailReal(s.i.projectId, s.i.taskId);
              return captureFieldPhoto(s.i, photo.uri, purpose, 'image/jpeg',
                metadata.coordinates, true, confirmed, metadata.capturedAt, { ...s.i, ...detail }, f.runtime);
            });
          }} />
      </View></Modal>}
      {button(after ? 'Gửi hồ sơ sau sửa' : 'Đánh giá trước sửa', async (s, f) => {
        validateFieldMeasurements(f.draft);
        if (after) return uploadAndSubmitFieldDraft(f.draft, f.runtime);
        let next = f.draft;
        for (let n = 0; n < next.captures.length; n++)
          if (!next.captures[n].verified) next = await uploadFieldCapture(next, n, f.runtime);
        return s.send('assessment');
      }, count < 3 || count > 5 || !draft.measurements.length || String(draft.measurements[0]?.value) !== value ||
          draft.measurements[0]?.method !== method || draft.measurements[0]?.instrument !== instrument)}
    </>;
  };
  return <>
    <CrewRepairFacts projectId={task.projectId} taskId={task.id} authorityCurrent={current} />
    {task.mode === 'CONDITIONAL_FT' && <CrewFastTrackEligibility projectId={task.projectId} taskId={task.id} />}
    <Card style={{gap:spacing.md}}>
      <Text style={warmTypography.bodyMd}>{ctx.repairPlan}</Text>
      {ctx.status==='Confirmed' && ctx.finalDecision?.result==='CONFIRMED'
        ? <Text style={warmTypography.bodyMd}>Đã nghiệm thu.</Text>
        : ctx.attempt?.review?.decision==='ACCEPT'
          ? <Text style={warmTypography.bodyMd}>Quản lý đã chấp nhận hồ sơ. Đang chờ nghiệm thu cuối.</Text>
          : ctx.attempt?.review?.decision==='SUPPLEMENT'
            ? <Text style={warmTypography.bodyMd}>Quản lý yêu cầu bổ sung. {ctx.attempt.review.reason}</Text>
            : ctx.status==='Submitted' && <Text style={warmTypography.bodyMd}>Chưa có hồ sơ sửa chữa cần bổ sung. Chỉ bổ sung khi quản lý có yêu cầu.</Text>}
      {!!notice && <Text accessibilityLiveRegion="polite" style={warmTypography.bodyMd}>{notice}</Text>}
      {content()}
    </Card>
  </>;
}
