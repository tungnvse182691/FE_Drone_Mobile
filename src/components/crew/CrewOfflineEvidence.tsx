import React, { useEffect, useRef, useState } from 'react';
import { useAfterCapture } from './useAfterCapture';
import { Modal, Text, View } from 'react-native';
import { AppHeader } from '../AppHeader';
import { SafeAreaScreen } from '../SafeAreaScreen';
import { Button } from '../Button';
import { Card } from '../Card';
import { InputField } from '../InputField';
import { ViewFinder } from '../ViewFinder';
import { spacing, warmTypography } from '../../design-tokens';
import { sameQueueIdentity, type QueueIdentity } from '../../offline/upload-queue';
import { readOfflineCrewTask, validateLocalStart } from '../../api/crewOfflineField';
import { readValidatedCrewEditorTask } from '../../api/crewOfflineEditorStorage';
import { captureFieldPhoto, loadFieldDraft, measurementTemplate, openFieldRuntime,
  validateFieldMeasurements, type FieldDraft } from '../../api/crewFieldDraft';
import { fieldMeasurementTitle } from '../../utils/crew-field-presentation';

type Props = { identity: QueueIdentity; projectId: string; taskId: string; snapshotId: string; close: (draft?: FieldDraft) => void };
async function readEditor({ identity, projectId, taskId, snapshotId }: Props) {
  const source = await readOfflineCrewTask(identity, projectId, taskId);
  if (source.snapshot.id !== snapshotId) throw Error('crew_editor_snapshot_changed');
  const task = await readValidatedCrewEditorTask(identity, projectId, taskId, source.snapshot);
  const context = { actor:identity.actor, environment:identity.environment, scope:identity.scope, projectId, taskId };
  const runtime = await openFieldRuntime(context);
  const draft = await loadFieldDraft(context, runtime);
  source.assertCurrent();
  const detail = task.detail;
  if (!sameQueueIdentity(identity) || !detail || !task.etag || draft.command || draft.result || draft.supplement ||
      draft.visitObservation || draft.measurements.length > 1 || (draft.offlineRepair && draft.offlineRepair.snapshotId !== snapshotId) ||
      (draft.repairClaim && draft.repairClaim.assignmentId !== detail.assignmentId) ||
      ('repairAnchor' in draft || 'measurementBinding' in draft)) throw Error('field_assignment_changed');
  if (draft.offlineStart) validateLocalStart(draft, source, identity);
  else if (detail.status !== 'InProgress') throw Error('field_first_start_required');
  const progress = draft.offlineRepair;
  const after = progress?.operations.at(-1)?.kind === 'REPAIR_EXECUTION_FINISH';
  if (progress && !after) throw Error('field_command_pending');
  const purpose = after ? 'AFTER' : source.facts.repair ? 'BEFORE' : 'MEASUREMENT';
  const template = measurementTemplate(detail.requiredMeasurementType, 'required');
  if (!template || (draft.measurements.length && draft.measurements[0].type !== template.type))
    throw Error('field_measurements_required');
  return {context,runtime,draft,source,detail,etag:task.etag,purpose,template} as const;
}
export function CrewOfflineEvidence(props: Props) {
  const [state,setState] = useState<Awaited<ReturnType<typeof readEditor>>>();
  const [value,setValue] = useState(''), [method,setMethod] = useState(''), [instrument,setInstrument] = useState('');
  const [notice,setNotice] = useState(''), [camera,setCamera] = useState(false), [busy,setBusy] = useState(false);
  const lock = useRef(false), live = useRef(true);
  const confirmation = useAfterCapture(state);
  const after = state?.purpose === 'AFTER';
  const closeCamera = () => { confirmation.reset(); setCamera(false); };
  useEffect(() => {
    live.current = true;
    let active = true;
    void readEditor(props).then(s => {
      if (!active || !sameQueueIdentity(props.identity)) return;
      const sample = s.draft.measurements[0];
      setValue(String(sample?.value ?? '')); setMethod(sample?.method ?? ''); setInstrument(sample?.instrument ?? '');
      setState(s);
    }).catch(() => { if(active) setNotice('Chưa xác minh được bản lưu và phân công. Nháp cũ được giữ nguyên.'); });
    return () => { active = false; live.current = false; };
  }, [props.identity, props.projectId, props.taskId, props.snapshotId]);
  const save = async (photo?: {uri:string; capturedAt:string; coordinates:Parameters<typeof captureFieldPhoto>[4]; confirmed:boolean}) => {
    if (!state || lock.current || !live.current) return;
    lock.current = true; setBusy(true);
    try {
      const s = await readEditor(props);
      if (!live.current || s.purpose !== state.purpose || s.detail.assignmentId !== state.detail.assignmentId ||
          s.etag !== state.etag || JSON.stringify(s.draft) !== JSON.stringify(state.draft))
        throw Error('field_assignment_changed');
      const {draft,runtime,context,detail,etag,source,purpose} = s;
      const original = JSON.stringify(draft);
      const write: typeof runtime.write = async (next, guard) => {
        const latest = await readEditor(props);
        source.assertCurrent();
        if (!live.current || latest.detail.assignmentId !== detail.assignmentId || latest.etag !== etag ||
            latest.purpose !== purpose || JSON.stringify(latest.draft) !== original)
          throw Error('field_assignment_changed');
        await runtime.write(next, guard);
      };
      if (photo) {
        if (purpose === 'AFTER' && !photo.confirmed) throw Error('repair_after_camera_required');
        if (draft.captures.filter(c => c.purpose === purpose).length >= 5) throw Error('field_capture_limit');
        const next = await captureFieldPhoto(context, photo.uri, purpose, 'image/jpeg', photo.coordinates, true,
          photo.confirmed, photo.capturedAt, {...context,data:detail,etag}, {...runtime,write});
        source.assertCurrent();
        if (live.current) setState({...s,draft:next});
      } else {
        if (!draft.offlineRepair) {
          const raw = value.trim().replace(',', '.');
          if (!/^\d{1,13}(?:\.\d{1,6})?$/.test(raw)) throw Error('field_measurements_required');
          const sample = draft.measurements[0] ?? measurementTemplate(detail.requiredMeasurementType, runtime.uuid())!;
          draft.measurements = [{...sample,state:'KNOWN',unknownReason:null,value:Number(raw),instrument:instrument.trim(),method:method.trim()}];
          validateFieldMeasurements(draft);
          await write(draft);
        }
        source.assertCurrent();
        if (live.current && sameQueueIdentity(props.identity)) props.close(draft);
      }
    } catch { if (live.current) setNotice('Chưa lưu được. Kiểm tra số đo, ảnh và phiên bản nhiệm vụ.'); }
    finally { lock.current = false; if (live.current) setBusy(false); }
  };
  const count = state?.draft.captures.filter(c=>c.purpose===state.purpose).length ?? 0;
  return <SafeAreaScreen appearance="crew" scroll keyboardAware header={<AppHeader subtitle="Hồ sơ hiện trường" />}>
    <Card style={{gap:spacing.md}}>
      {!!notice && <Text style={warmTypography.bodyMd} accessibilityLiveRegion="polite">{notice}</Text>}
      {state && <>
        {!state.draft.offlineRepair && <>
          <InputField appearance="warm" label={fieldMeasurementTitle(state.template.type)} unit={state.template.unit}
            keyboardType="decimal-pad" value={value} onChangeText={setValue}/>
          <InputField appearance="warm" label="Dụng cụ đo" value={instrument} onChangeText={setInstrument}/>
          <InputField appearance="warm" label="Phương pháp đo" value={method} onChangeText={setMethod}/>
        </>}
        {after && <Button appearance="warm" variant="secondary" title={confirmation.ready?'Đã xác nhận ảnh sau sửa':'Tôi xác nhận đang chụp hiện trạng sau sửa'}
          disabled={busy || confirmation.ready || !state.draft.repairClaim} onPress={confirmation.confirm}/>}
        <Button appearance="warm" variant="secondary" title={'Chụp ảnh ('+count+'/5)'} disabled={busy || count>=5 || (after && !confirmation.ready)}
          onPress={()=>{if(!after || confirmation.ready)setCamera(true);}}/>
        <Button appearance="warm" variant="primary" title="Lưu trên thiết bị" disabled={busy} onPress={()=>void save()}/>
        {camera && (!after || confirmation.ready) && <Modal onRequestClose={closeCamera}><View style={{flex:1}}>
          <Button appearance="warm" variant="secondary" title="Đóng máy ảnh" onPress={closeCamera}/>
          <ViewFinder appearance="crew" taskKey={props.taskId} defectType={fieldMeasurementTitle(state.template.type)}
            freshLocationOnCapture onCapture={(photo,metadata)=>{
              setCamera(false);
              if(!metadata){confirmation.reset();return;}
              const confirmed=after && confirmation.consume(metadata.capturedAt,state.draft.repairClaim?.finishAt);
              if(after && !confirmed){setNotice('Kiểm tra mốc kết thúc và xác nhận lại ảnh sau sửa.');return;}
              void save({...metadata,uri:photo.uri,confirmed});
            }}/>
        </View></Modal>}
      </>}
      <Button appearance="warm" variant="secondary" title="Quay lại nhiệm vụ" disabled={busy} onPress={()=>props.close(state?.draft)}/>
    </Card>
  </SafeAreaScreen>;
}
