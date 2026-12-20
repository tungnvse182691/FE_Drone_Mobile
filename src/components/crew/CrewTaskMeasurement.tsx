import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, StyleSheet } from 'react-native';
import { Button } from '../Button';
import { Card } from '../Card';
import { InputField } from '../InputField';
import { ViewFinder } from '../ViewFinder';
import { warmColors, spacing, warmTypography } from '../../design-tokens';
import { fieldMeasurementTitle } from '../../utils/crew-field-presentation';
import { canReviseMeasurement, openTaskMeasurement } from '../../api/crewTaskMeasurement';
import { captureFieldPhoto, fieldErrorMessage, measurementTemplate, submitFieldDraft, uploadAndSubmitFieldDraft,
  validateFieldMeasurements, type FieldDraft } from '../../api/crewFieldDraft';
import type { FieldTaskViewFact } from '../../api/crewApi';
import type { QueueIdentity } from '../../offline/upload-queue';

type Session = Awaited<ReturnType<typeof openTaskMeasurement>>;
export function CrewTaskMeasurement({ owner, task, refreshParent }: {
  owner: QueueIdentity; task: FieldTaskViewFact; refreshParent: () => Promise<unknown>;
}) {
  const [draft, setDraft] = useState<FieldDraft>();
  const [value, setValue] = useState('');
  const [instrument, setInstrument] = useState('');
  const [method, setMethod] = useState('');
  const [camera, setCamera] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const template = measurementTemplate(task.requiredMeasurementType, 'required')!;
  useEffect(() => {
    let active = true;
    void openTaskMeasurement(owner, task).then(({ draft: saved }) => {
      if (!active) return;
      const sample = saved.measurements[0];
      setValue(String(sample?.value ?? ''));
      setInstrument(sample?.instrument ?? '');
      setMethod(sample?.method ?? '');
      setDraft(saved);
    }).catch(error => { if (active) setNotice(fieldErrorMessage(error)); });
    return () => { active = false; };
  }, [owner.partition, owner.scope, task.id, task.assignmentId, task.firstStartOriginId]);

  async function run(action: (session: Session) => Promise<void>) {
    if (locked.current || !draft) return;
    locked.current = true;
    setBusy(true);
    setNotice('');
    try {
      const session = await openTaskMeasurement(owner, task);
      if (session.draft.command?.key !== draft.command?.key || session.draft.command?.phase !== draft.command?.phase ||
          JSON.stringify(session.draft.measurements) !== JSON.stringify(draft.measurements) ||
          JSON.stringify(session.draft.captures.map(c => c.id)) !== JSON.stringify(draft.captures.map(c => c.id)))
        throw Error('field_assignment_changed');
      const current = await session.fresh();
      if (!session.draft.command && (!['InProgress', 'SupplementRequired'].includes(current.data.status ?? '') ||
          current.data.latestSubmissionId !== task.latestSubmissionId)) throw Error('field_assignment_changed');
      await action(session);
    } catch (error) {
      setNotice(fieldErrorMessage(error));
    } finally {
      try { setDraft((await openTaskMeasurement(owner, task)).draft); }
      catch (error) { setDraft(undefined); setNotice(fieldErrorMessage(error)); }
      locked.current = false;
      setBusy(false);
    }
  }
  const save = (submit: boolean) => run(async ({ draft: next, runtime }) => {
    const raw = value.trim().replace(',', '.');
    if (next.command || (submit && (next.captures.length < 3 || next.captures.length > 5))) throw Error('field_command_pending');
    if (!/^\d{1,13}(?:\.\d{1,6})?$/.test(raw)) throw Error('field_measurements_required');
    const sample = next.measurements[0] ?? measurementTemplate(task.requiredMeasurementType, runtime.uuid())!;
    next.measurements = [{ ...sample, state: 'KNOWN', value: Number(raw), unknownReason: null,
      instrument: instrument.trim(), method: method.trim() }];
    validateFieldMeasurements(next);
    await runtime.write(next);
    if (submit) {
      await uploadAndSubmitFieldDraft(next, runtime);
      await refreshParent();
    } else setNotice('Đã lưu số đo trên thiết bị.');
  });
  const button = (title: string, onPress: () => void, disabled = false) =>
    <Button appearance="warm" variant="secondary" title={title} disabled={busy || disabled} onPress={onPress} />;
  const count = draft?.captures.length ?? 0;
  const command = draft?.command;
  if (!notice && !command && !['InProgress', 'SupplementRequired'].includes(task.status ?? '')) return null;
  return <Card style={styles.stack}>
    {!!notice && <Text style={styles.body} accessibilityLiveRegion="polite">{notice}</Text>}
    {command ? <>
      {command.phase === 'confirmed' && task.status === 'SupplementRequired' && draft ?
        (canReviseMeasurement(task, draft) ? button('Bổ sung số đo', () => void run(async session => {
          await session.beginRevision();
          setValue('');
          setInstrument('');
          setMethod('');
        })) : <Text style={styles.body}>Cần đối chiếu lại kết quả được yêu cầu bổ sung.</Text>) :
        command.phase === 'confirmed' ? <Text style={styles.body}>Đã đối chiếu kết quả đo.</Text> :
        command.phase === 'rejected' ? <Text style={styles.body}>Máy chủ đã từ chối kết quả đo.</Text> :
        button(command.phase === 'pending' ? 'Kiểm tra và thử gửi lại' : 'Kiểm tra kết quả', () => void run(async session => {
          await submitFieldDraft(session.draft, session.runtime, command.phase === 'pending');
          await refreshParent();
        }))}
    </> : draft && ['InProgress', 'SupplementRequired'].includes(task.status ?? '') ? <>
      <InputField appearance="warm" label={fieldMeasurementTitle(template.type)} unit={template.unit}
        keyboardType="decimal-pad" value={value} onChangeText={setValue} />
      <InputField appearance="warm" label="Dụng cụ đo" value={instrument} onChangeText={setInstrument} />
      <InputField appearance="warm" label="Phương pháp đo" value={method} onChangeText={setMethod} />
      {button('Lưu số đo', () => void save(false))}
      {button('Chụp ảnh đo đạc (' + count + '/5)', () => setCamera(true), count >= 5)}
      {button('Nộp kết quả đo', () => void save(true), count < 3 || count > 5)}
    </> : null}
    {camera && <Modal onRequestClose={() => setCamera(false)}>
      <View style={styles.camera}>
        {button('Đóng máy ảnh', () => setCamera(false))}
        <ViewFinder appearance="crew" taskKey={task.id} defectType={fieldMeasurementTitle(template.type)}
          freshLocationOnCapture onCapture={(photo, metadata) => {
            setCamera(false);
            if (!metadata) return;
            void run(async ({ context, runtime, fresh }) => {
              const current = await fresh();
              await captureFieldPhoto(context, photo.uri, 'MEASUREMENT', 'image/jpeg', metadata.coordinates,
                true, false, metadata.capturedAt, { ...context, ...current }, runtime);
            });
          }} />
      </View>
    </Modal>}
  </Card>;
}
const styles = StyleSheet.create({
  stack: { gap: spacing.md },
  camera: { flex: 1, paddingTop: spacing.lg, backgroundColor: warmColors.background },
  body: { ...warmTypography.bodyMd, color: warmColors.neutral },
});
