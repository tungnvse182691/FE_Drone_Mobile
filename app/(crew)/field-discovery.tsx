import { useEffect, useRef, useState } from 'react';
import { Image, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { CrewTaskBoundary, type CrewTask } from './tasks';
import { AppHeader } from '../../src/components/AppHeader';
import { Button } from '../../src/components/Button';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { ViewFinder } from '../../src/components/ViewFinder';
import { formatRecordingLocalTime, RecordingDateTimeField } from '../../src/components/drone/RecordingDateTimeField';
import { currentQueueIdentity, sameQueueIdentity } from '../../src/offline/upload-queue';
import { captureFieldPhoto, type FieldCapture } from '../../src/api/crewFieldDraft';
import { isCrewResourceId } from '../../src/api/crewApi';
import {
  activeDiscoveryGrant, discoveryChild, discoveryEditable, discoveryError, discoveryPhotoError, discoveryParentOpen, discoveryReason, discoveryServerFieldErrors,
  discoveryStates, discoveryMeasurementDimension, discoveryMeasurementDimensionLabel, emptyDiscoveryMeasurement, hasDiscoveryFieldErrors, listDiscoveries,
  listDiscoveryGrants, newDiscoveryForm, openDiscovery, readDiscovery, validateDiscoveryForm,
  type Discovery, type DiscoveryFieldErrors, type DiscoveryForm, type DiscoveryGrant, type DiscoveryScope,
} from '../../src/api/crewFieldDiscovery';
import { DEFECT_TYPE_OPTIONS, defectTypeLabel } from '../../src/constants/defect-types';
import { isAllowedMeasurementDraft, isAllowedSignedDecimalDraft, MEASUREMENT_BLOCKED_CHAR_MESSAGE } from '../../src/utils/measurementInput';
import { radius, spacing, warmColors as colors, warmTypography as type } from '../../src/design-tokens';
import { displayCode } from '../../src/utils/display-code';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';

import { CREW_FIELD_DISCOVERY as route } from '../../src/constants/routes';
type Store = Awaited<ReturnType<typeof openDiscovery>>;
type Local = Awaited<ReturnType<Store['load']>>;
type ListPage = Awaited<ReturnType<typeof listDiscoveries>>;

export default function DiscoveryScreen() {
  const { observationId } = useLocalSearchParams<{ observationId?: string }>();
  return <CrewTaskBoundary operational={false} localDraft>{task => <DiscoveryContent
    key={`${task.detail?.assignmentId}:${observationId ?? ''}`} task={task} selection={observationId} />}</CrewTaskBoundary>;
}

function DiscoveryContent({ task, selection }: { task: CrewTask; selection?: string }) {
  const router = useRouter();
  const identity = currentQueueIdentity();
  const taskId = task.id, projectId = task.projectId, assignmentId = task.detail?.assignmentId;
  const [store, setStore] = useState<Store>();
  const [local, setLocal] = useState<Local>();
  const [form, setForm] = useState(newDiscoveryForm);
  const [remote, setRemote] = useState<Discovery>();
  const [grants, setGrants] = useState<DiscoveryGrant[]>([]);
  const [list, setList] = useState<ListPage>({ items: [], nextAfterId: null });
  const [listReady, setListReady] = useState(false);
  const [captures, setCaptures] = useState<FieldCapture[]>([]);
  const [message, setMessage] = useState('');
  const [serverDefectTypeError, setServerDefectTypeError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  const [savingPhoto, setSavingPhoto] = useState<string>();
  const [photoError, setPhotoError] = useState('');
  const [camera, setCamera] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [version, setVersion] = useState(0);
  const lock = useRef(false);
  const edited = useRef(false);
  const scope: DiscoveryScope | undefined = projectId && isCrewResourceId(assignmentId) ? { projectId, taskId, assignmentId } : undefined;
  const enabled = !!identity && !!scope;
  const scopeKey = enabled ? JSON.stringify([identity.partition, identity.scope, projectId, taskId, assignmentId, selection]) : '';
  const scopeRef = useRef(scopeKey);
  scopeRef.current = scopeKey;
  const isCurrent = () => !!identity && sameQueueIdentity(identity, currentQueueIdentity()) && scopeRef.current === scopeKey;

  useEffect(() => {
    if (!identity || !scope) return;
    let mounted = true;
    const current = () => mounted && isCurrent();
    void (async () => {
      try {
        const nextStore = await openDiscovery(identity, scope, selection);
        const draft = await nextStore.load();
        const photos = await (await nextStore.photos(draft)).read();
        const command = await nextStore.pending();
        if (!current()) return;
        setStore(nextStore);
        setLocal(draft);
        setCaptures(photos?.captures ?? []);
        setPending(!!command);
        if (!edited.current) setForm(draft.form);
        const requests = await Promise.allSettled([
          draft.serverId ? readDiscovery(identity, scope, draft.serverId) : Promise.resolve(undefined),
          listDiscoveryGrants(identity, scope), listDiscoveries(identity, scope),
        ] as const);
        if (!current()) return;
        const [detail, permissions, page] = requests;
        if (permissions.status === 'fulfilled') setGrants(permissions.value);
        setListReady(page.status === 'fulfilled');
        if (page.status === 'fulfilled') setList(page.value);
        if (detail.status === 'fulfilled') {
          setRemote(detail.value);
          if (detail.value && !command) {
            const next = await nextStore.refresh(draft, detail.value, permissions.status === 'fulfilled' ? permissions.value : []);
            if (!current()) return;
            setLocal(next);
            if (!edited.current) setForm(next.form);
          }
        }
        if (detail.status === 'rejected' || permissions.status === 'rejected' || page.status === 'rejected') {
          setMessage('Chưa tải được bản ghi trên máy chủ. Bạn có thể tiếp tục lưu nháp trên thiết bị.');
        }
      } catch (error) { if (current()) setMessage(discoveryError(error)); }
    })();
    return () => { mounted = false; };
    // The key pins the authenticated environment and assignment for this screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey, version]);

  const editable = !!store && !!local && !pending && discoveryParentOpen(task.detail?.status) &&
    (!local.serverId || !!remote && discoveryEditable(remote.state) || !!local.revision && !remote);
  const grant = grants.find(item => item.id === form.grantId);
  const rawFieldErrors = validateDiscoveryForm(form, grant);
  const fieldErrors: DiscoveryFieldErrors = submitted ? rawFieldErrors : {
    description: form.description.trim().length > 2000 ? rawFieldErrors.description : undefined,
    defectTypeCode: form.defectTypeCode ? rawFieldErrors.defectTypeCode : undefined,
    observedAt: rawFieldErrors.observedAt,
    scope: {},
    measurements: {},
  };
  fieldErrors.defectTypeCode = serverDefectTypeError ?? fieldErrors.defectTypeCode;
  const patch = (values: Partial<DiscoveryForm>) => {
    edited.current = true;
    if (values.defectTypeCode !== undefined && values.defectTypeCode !== form.defectTypeCode) setServerDefectTypeError(undefined);
    setForm(previous => ({ ...previous, ...values })); setDirty(true); setMessage('');
  };
  const open = (id?: string) => router.push({ pathname: route, params: { id: taskId, projectId, ...(id ? { observationId: id } : {}) } });

  async function run(action: (store: Store, local: Local, scope: DiscoveryScope, owner: NonNullable<typeof identity>) => Promise<void>, source?: 'camera') {
    if (lock.current || !store || !local || !scope || !identity || !isCurrent()) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    setPhotoError('');
    try { await action(store, { ...local, form }, scope, identity); }
    catch (error) {
      if (!isCurrent()) return;
      const serverErrors = discoveryServerFieldErrors(error);
      const evidenceError = discoveryPhotoError(error);
      if (source === 'camera') setPhotoError('Chưa lưu được ảnh. Vui lòng chụp lại.');
      else if (editable && evidenceError) setPhotoError(evidenceError);
      else if (serverErrors.defectTypeCode) { setServerDefectTypeError(serverErrors.defectTypeCode); setMessage(''); }
      else setMessage(discoveryError(error));
      try {
        const saved = await store.load();
        const command = await store.pending();
        const photos = await (await store.photos(saved)).read();
        if (isCurrent()) { setLocal(saved); setPending(!!command); setCaptures(photos?.captures ?? []); }
      } catch { /* Keep the prior screen state if local storage cannot be read. */ }
    } finally { lock.current = false; if (isCurrent()) setBusy(false); }
  }

  const submit = (retry: boolean) => {
    if (!retry) {
      const check = validateDiscoveryForm(form, grant);
      if (hasDiscoveryFieldErrors(check)) { setSubmitted(true); setMessage(''); return; }
    }
    void run(async (runtime, draft) => {
      const result = retry ? await runtime.retry() : await runtime.submit(draft, grant);
      if (!isCurrent()) return;
      setLocal(result.local); setRemote(result.remote); setDirty(false); setSubmitted(false); setPending(false);
      setServerDefectTypeError(undefined);
      const photos = await (await runtime.photos(result.local)).read();
      if (isCurrent()) setCaptures(photos?.captures ?? []);
    });
  };
  const otherRecords = list.items.filter(item => item.id !== remote?.id);
  const header = <AppHeader subtitle="Ghi nhận hư hỏng mới" showBack fallbackRoute="/(crew)/tasks" />;
  return <SafeAreaScreen appearance="crew" scroll keyboardAware header={header} contentContainerStyle={styles.screen}>
    {message ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{message}</Text> : null}
    {remote ? <DiscoveryResultCard remote={remote} busy={busy} onOpenFastTrack={() => void run(async (_store, _local, target, owner) => {
      if (!remote.repair) return;
      const params = await discoveryChild(owner, target, remote.id);
      if (isCurrent()) router.push({ pathname: '/(crew)/wo-detail', params });
    })} /> : null}
    {editable ? <>
      <View style={styles.section}>
        <View style={styles.sectionTitle}>
          <MaterialIcons name="edit-note" size={23} color={colors.primaryDark} />
          <Text accessibilityRole="header" style={[styles.heading, styles.sectionHeading]}>Thông tin quan sát</Text>
        </View>
        <Input label="Mô tả hư hỏng" value={form.description} multiline disabled={busy} error={fieldErrors.description} change={description => patch({ description })} />
        <Choices layout="grid" label="Loại hư hỏng" options={DEFECT_TYPE_OPTIONS.map(item => ({ value: item.code, title: item.label }))} selected={form.defectTypeCode} disabled={busy}
          change={defectTypeCode => patch({ defectTypeCode, grantId: null, grantVersion: null, measurements: {}, stopConditions: {}, segmentConfirmed: false, chainage: '', scope: newDiscoveryForm().scope })} />
        {fieldErrors.defectTypeCode ? <Text accessibilityRole="alert" style={styles.errorText}>{fieldErrors.defectTypeCode}</Text> : null}
        <Choices layout="scale" label="Mức độ nghiêm trọng" options={[1, 2, 3, 4].map(value => ({ value, title: String(value) }))} selected={form.severity} disabled={busy} change={severity => patch({ severity })} />
        {fieldErrors.severity ? <Text accessibilityRole="alert" style={styles.errorText}>{fieldErrors.severity}</Text> : null}
        <Text style={styles.label}>Thời điểm quan sát</Text>
        <RecordingDateTimeField subject="quan sát" value={formatRecordingLocalTime(new Date(form.observedAt))} disabled={busy}
          onChangeText={value => patch({ observedAt: new Date(value.replace(' ', 'T')).toISOString() })} />
        {fieldErrors.observedAt ? <Text accessibilityRole="alert" style={styles.errorText}>{fieldErrors.observedAt}</Text> : null}
      </View>
      <View style={styles.section}>
        <View style={styles.sectionTitle}>
          <MaterialIcons name="photo-camera" size={21} color={colors.primaryDark} />
          <Text accessibilityRole="header" style={[styles.heading, styles.sectionHeading]}>Ảnh hiện trường</Text>
          <Text style={styles.counter}>{captures.length}/20</Text>
        </View>
        <Text style={styles.hint}>Có thể gửi quản lý xem xét khi chưa có ảnh. Máy chủ xác nhận điều kiện sửa nhanh.</Text>
        {(captures.length > 0 || !!savingPhoto) && <View style={styles.choices}>{captures.map((photo, index) => <View key={photo.id} style={styles.photo}>
          <Image accessibilityLabel={`Ảnh hiện trường ${index + 1}`} source={{ uri: photo.uri }} style={styles.thumbnail} />
          <Text style={styles.photoNumber}>{index + 1}</Text>
          <Text style={styles.hint}>{photo.verified ? 'Đã xác minh' : 'Đã lưu trên máy'}{photo.coordinates ? ' · Có GPS' : ''}</Text>
          {photo.upload?.status === 'FAILED' ? <Button appearance="warm" variant="text" title="Bỏ ảnh lỗi" disabled={busy} onPress={() => void run(async (runtime, draft) => {
            const photos = await runtime.photos(draft);
            const saved = await photos.read();
            if (!saved) return;
            const next = { ...saved, captures: saved.captures.filter(item => item.id !== photo.id) };
            await photos.write(next);
            if (isCurrent()) setCaptures(next.captures);
          })} /> : null}
        </View>)}
          {savingPhoto ? <View style={styles.photo}>
            <Image accessibilityLabel="Ảnh đang lưu" source={{ uri: savingPhoto }} style={styles.thumbnail} />
            <Text accessibilityLiveRegion="polite" style={styles.hint}>Đang lưu ảnh…</Text>
          </View> : null}
        </View>}
        {photoError ? <Text accessibilityRole="alert" style={styles.errorText}>{photoError}</Text> : null}
        <Button appearance="warm" variant="secondary" style={styles.capture} title="Chụp ảnh hiện trường" disabled={busy || captures.length >= 20} onPress={() => { setPhotoError(''); setCamera(true); }}
          icon={<MaterialIcons name="photo-camera" size={20} color={colors.accentText} />} />
      </View>
      {(grants.length > 0 || form.grantId) ? <View style={styles.section}>
        <Text accessibilityRole="header" style={styles.heading}>Quyền sửa nhanh</Text>
        <Choices label="Cách xử lý" disabled={busy} selected={form.grantId ?? ''} options={[
          { value: '', title: 'Chuyển quản lý xem xét' },
          ...grants.filter(item => item.defectTypeCode === form.defectTypeCode && !item.scope.slabId && (activeDiscoveryGrant(item) || item.id === form.grantId))
            .map(item => ({ value: item.id, title: `${defectTypeLabel(item.defectTypeCode)} · ${item.scope.fromMeters}–${item.scope.toMeters} m`, disabled: !activeDiscoveryGrant(item) })),
        ]} change={id => {
          const selected = grants.find(item => item.id === id);
          patch({ grantId: selected?.id ?? null, grantVersion: selected?.version ?? null, measurements: {}, stopConditions: {},
            segmentConfirmed: false, chainage: '', scope: newDiscoveryForm().scope });
        }} />
        {form.grantId && (!grant || !activeDiscoveryGrant(grant) || grant.version !== form.grantVersion) ? <Text style={styles.notice}>
          {discoveryReason('field_observation_grant_not_active')}
        </Text> : null}
        {grant ? <GrantFields grant={grant} form={form} errors={fieldErrors} disabled={busy} patch={patch} /> : null}
      </View> : null}
      {fieldErrors.grant ? <Text accessibilityRole="alert" style={styles.errorText}>{fieldErrors.grant}</Text> : null}
      {fieldErrors.measurementList ? <Text accessibilityRole="alert" style={styles.errorText}>{fieldErrors.measurementList}</Text> : null}
      <View style={styles.actions}>
      <Button appearance="warm" variant="primary" icon={<MaterialIcons name="send" size={18} color={colors.onPrimary} />} title={remote?.state === 'SUPPLEMENT_REQUIRED' ? 'Gửi bổ sung' : 'Gửi ghi nhận'} loading={busy && !savingPhoto}
        disabled={busy} onPress={() => submit(false)} />
      <Button appearance="warm" variant="text" icon={<MaterialIcons name="save-alt" size={19} color={colors.primaryDark} />} title="Lưu nháp trên thiết bị" disabled={busy} onPress={() => void run(async (runtime, draft) => {
        await runtime.save(draft);
        if (isCurrent()) { setLocal(draft); setDirty(false); setMessage('Đã lưu nháp trên thiết bị.'); }
      })} />
      </View>
    </> : null}
    {pending ? <Button appearance="warm" variant="primary" title="Kiểm tra lại lần gửi" loading={busy} onPress={() => submit(true)} /> : null}
    <View style={styles.history}>
      <View style={styles.sectionTitle}>
        <Text accessibilityRole="header" style={[styles.heading, styles.sectionHeading]}>Ghi nhận khác{otherRecords.length ? ` · ${otherRecords.length}${list.nextAfterId ? '+' : ''}` : ''}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Tải lại từ máy chủ" disabled={busy || dirty || !enabled}
          onPress={() => setVersion(value => value + 1)} style={[styles.refresh, (busy || dirty || !enabled) && styles.disabled]}>
          <MaterialIcons name="refresh" size={22} color={colors.primaryDark} />
        </Pressable>
      </View>
      {dirty ? <Text style={styles.hint}>Lưu nháp trước khi mở ghi nhận khác hoặc tải lại.</Text> : null}
      {listReady && !otherRecords.length && !list.nextAfterId && <Text style={styles.hint}>Chưa có ghi nhận khác.</Text>}
      {!!otherRecords.length && <View style={styles.records}>
        {otherRecords.map((item, index) => {
          const code = displayCode(item.id, { prefix: 'GN', peers: list.items.map(record => record.id) });
          const draft = item.state === 'DRAFT';
          const waiting = item.state === 'PENDING_PM';
          return <View key={item.id} style={[styles.recordCard, index > 0 && styles.divider]}>
            <View style={styles.recordCode}>
              <DisplayCodeText value={item.id} label={code} style={styles.label} />
              <Text style={styles.date}>{new Date(item.createdAt).toLocaleDateString('vi-VN')}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={`Mở ghi nhận ${code}, ${discoveryStates[item.state]}`}
              disabled={busy || dirty} accessibilityState={{ disabled: busy || dirty }} onPress={() => open(item.id)}
              style={({ pressed }) => [styles.openRecord, (busy || dirty || pressed) && styles.disabled]}>
              <View style={[styles.badge, (waiting || item.state === 'SUPPLEMENT_REQUIRED') && styles.waiting]}>
                <Text style={[styles.badgeText, waiting && { color: colors.primaryDark }]}>{draft ? 'Nháp máy chủ' : waiting ? 'Chờ xem xét' : discoveryStates[item.state]}</Text>
              </View>
              <MaterialIcons name="chevron-right" size={20} color={colors.secondary} />
            </Pressable>
          </View>;
        })}
      </View>}
      {list.nextAfterId ? <Button appearance="warm" variant="text" title="Xem thêm ghi nhận" disabled={busy} onPress={() => void run(async (_runtime, _draft, target, owner) => {
        const page = await listDiscoveries(owner, target, list.nextAfterId!);
        if (isCurrent()) setList({ ...page, items: [...list.items, ...page.items.filter(item => !list.items.some(previous => previous.id === item.id))] });
      })} /> : null}
      {selection ? <Button appearance="warm" variant="text" title="Mở nháp ghi nhận khác" disabled={busy || dirty} onPress={() => open()} /> : null}
      {!selection && remote && !discoveryEditable(remote.state) && discoveryParentOpen(task.detail?.status) ? <Button appearance="warm" variant="primary"
        title="Ghi nhận hư hỏng khác" disabled={busy} onPress={() => void run(async (runtime, draft) => {
          const next = await runtime.startAnother(draft, remote);
          if (isCurrent()) { setLocal(next); setForm(next.form); setCaptures([]); setRemote(undefined); setDirty(false); }
        })} /> : null}
    </View>
    <Modal visible={camera} onRequestClose={() => setCamera(false)}>
      <SafeAreaView style={styles.camera}>
        <Button appearance="warm" variant="secondary" title="Quay lại ghi nhận" onPress={() => setCamera(false)} />
        {camera ? <View style={styles.preview}><ViewFinder appearance="crew" freshLocationOnCapture defectType={defectTypeLabel(form.defectTypeCode)} disabled={busy}
          onCapture={(photo, metadata) => {
            if (lock.current || !isCurrent()) return;
            setCamera(false);
            if (!metadata) { setPhotoError('Không đọc được thời điểm chụp. Vui lòng chụp lại.'); return; }
            setSavingPhoto(photo.uri);
            void run(async (runtime, draft) => {
              await runtime.save(draft);
              const storage = await runtime.photos(draft);
              const context = storage.current();
              if (!context) throw Error('discovery_assignment_changed');
              const saved = await captureFieldPhoto(context, photo.uri, 'BEFORE', '', metadata.coordinates, true, false, metadata.capturedAt, undefined, storage);
              if (isCurrent()) { setCaptures(saved.captures); setLocal(draft); setDirty(false); }
            }, 'camera').finally(() => { if (isCurrent()) setSavingPhoto(undefined); });
          }} /></View> : null}
      </SafeAreaView>
    </Modal>
  </SafeAreaScreen>;
}

function DiscoveryResultCard({ remote, busy, onOpenFastTrack }: { remote: Discovery; busy: boolean; onOpenFastTrack: () => void }) {
  const [reasonsOpen, setReasonsOpen] = useState(false);
  const identity = `${remote.id}:${remote.state}`;
  useEffect(() => { setReasonsOpen(false); }, [identity]);
  const reasons = [...new Set(remote.reasonCodes.map(discoveryReason))];
  const isPending = remote.state === 'PENDING_PM';
  const isDraft = remote.state === 'DRAFT';
  const isFastTrack = remote.state === 'FAST_TRACK_READY';
  const tone = isPending ? { backgroundColor: colors.accentSubtle, borderColor: colors.primary, icon: 'hourglass-empty' as const } :
    isDraft ? { backgroundColor: colors.surfaceAlt, borderColor: colors.border, icon: 'edit-note' as const } :
    isFastTrack ? { backgroundColor: colors.surfaceWarm, borderColor: colors.success, icon: 'verified' as const } :
    { backgroundColor: colors.surfaceAlt, borderColor: colors.border, icon: 'info-outline' as const };
  return <View style={[styles.resultCard, { backgroundColor: tone.backgroundColor, borderColor: tone.borderColor }]}>
    <View style={styles.resultHeader}>
      <View style={[styles.resultIcon, { backgroundColor: tone.borderColor + '20' }]}><MaterialIcons name={tone.icon} size={22} color={tone.borderColor} /></View>
      <View style={{ flex: 1, gap: 2 }}><Text accessibilityRole="header" style={styles.heading}>{discoveryStates[remote.state]}</Text>
        <Text style={styles.hint}>{isPending ? 'Máy chủ đã nhận ghi nhận. Chưa đủ điều kiện sửa nhanh, đang chờ quản lý xem xét.' : isDraft ? 'Nháp trên máy chủ, chưa gửi quản lý xem xét.' : isFastTrack ? 'Ghi nhận đã đủ điều kiện để mở nhiệm vụ sửa nhanh.' : 'Trạng thái ghi nhận theo xác nhận của máy chủ.'}</Text></View>
    </View>
    {remote.defectId ? <DisplayCodeText value={remote.defectId} label={`Mã hư hỏng: ${displayCode(remote.defectId, { prefix: 'DEF' })}`} style={styles.body} /> : null}
    {isFastTrack ? <Text style={styles.hint}>Cần có mạng để nhận nhiệm vụ, đánh giá và bắt đầu thi công.</Text> : null}
    {remote.history.filter(entry => entry.kind === 'DECISION' && typeof entry.payload.reason === 'string').slice(-1).map(entry => <Text key={entry.id} style={styles.body}>{String(entry.payload.reason)}</Text>)}
    {reasons.length ? <View style={styles.reasonDisclosure}>
      <Pressable accessibilityRole="button" accessibilityLabel="Vì sao chưa thể sửa nhanh?" accessibilityState={{ expanded: reasonsOpen }} onPress={() => setReasonsOpen(value => !value)} style={styles.reasonButton}>
        <Text style={styles.body}>Vì sao chưa thể sửa nhanh?</Text><MaterialIcons name={reasonsOpen ? 'expand-less' : 'expand-more'} size={22} color={colors.secondary} />
      </Pressable>
      {reasonsOpen ? <View style={styles.reasonList}>{reasons.map(reason => <Text key={reason} style={styles.hint}>• {reason}</Text>)}</View> : null}
    </View> : null}
    {isFastTrack && remote.repair ? <Button appearance="warm" variant="primary" title="Mở nhiệm vụ sửa nhanh" loading={busy} onPress={onOpenFastTrack} /> : null}
  </View>;
}

const boundLabels = { fromMeters: 'Lý trình đầu (m)', toMeters: 'Lý trình cuối (m)', offsetFromMeters: 'Độ lệch đầu (m)', offsetToMeters: 'Độ lệch cuối (m)' };
const checkOptions = [{ value: true, title: 'Có' }, { value: false, title: 'Không' }, { value: null, title: 'Chưa rõ' }];
function GrantFields({ grant, form, errors, disabled, patch }: { grant: DiscoveryGrant; form: DiscoveryForm; errors: DiscoveryFieldErrors; disabled: boolean; patch: (value: Partial<DiscoveryForm>) => void }) {
  return <>
    <Text style={styles.hint}>Phạm vi được cấp: {grant.scope.fromMeters}–{grant.scope.toMeters} m · Độ lệch {grant.scope.offsetFromMeters}–{grant.scope.offsetToMeters} m</Text>
    {(Object.keys(boundLabels) as (keyof typeof boundLabels)[]).map(key => <Input key={key} label={boundLabels[key]} value={form.scope[key]} error={errors.scope[key]} numeric signedNumeric={key === 'offsetFromMeters' || key === 'offsetToMeters'} disabled={disabled}
      change={value => patch({ scope: { ...form.scope, [key]: value } })} />)}
    <Input label="Lý trình quan sát (m)" value={form.chainage} error={errors.chainage} numeric disabled={disabled} change={chainage => patch({ chainage })} />
    <Choices label="Đã đối chiếu mốc đoạn tuyến tại hiện trường" selected={form.segmentConfirmed} options={checkOptions.slice(0, 2)} disabled={disabled}
      change={segmentConfirmed => patch({ segmentConfirmed: segmentConfirmed === true })} />
    {errors.segmentConfirmed ? <Text accessibilityRole="alert" style={styles.errorText}>{errors.segmentConfirmed}</Text> : null}
    {grant.measurements.map(rule => {
      const item = form.measurements[rule.code];
      const itemErr = errors.measurements[rule.code];
      const change = (values: Partial<typeof emptyDiscoveryMeasurement>) => patch({ measurements: { ...form.measurements,
        [rule.code]: { ...(item ?? emptyDiscoveryMeasurement), ...values } } });
      return <View key={rule.code} style={styles.subsection}>
        <Choices label={`Số đo ${rule.code} (${rule.unit})`} disabled={disabled} selected={item?.state ?? ''} options={[
          { value: '', title: 'Để trống' }, { value: 'KNOWN', title: 'Có số đo' }, { value: 'UNKNOWN', title: 'Chưa đo' },
        ]} change={state => {
          if (state === 'KNOWN' || state === 'UNKNOWN') change({ state, dimension: discoveryMeasurementDimension(rule.code) ?? '',
            ...(state === 'KNOWN' ? { unknownReason: '' } : { value: '' }) });
          else { const rest = { ...form.measurements }; delete rest[rule.code]; patch({ measurements: rest }); }
        }} />
        {item ? <>
          {item.state === 'KNOWN' ? <Input label={`Giá trị (${rule.unit})`} value={item.value} error={itemErr?.value} disabled={disabled} numeric change={value => change({ value })} /> :
            <Input label="Lý do chưa đo" value={item.unknownReason} error={itemErr?.unknownReason} disabled={disabled} maxLength={500} change={unknownReason => change({ unknownReason })} />}
          {item.state === 'KNOWN' && itemErr?.unknownReason ? <Text accessibilityRole="alert" style={styles.errorText}>{itemErr.unknownReason}</Text> : null}
          {item.state !== 'KNOWN' && itemErr?.value ? <Text accessibilityRole="alert" style={styles.errorText}>{itemErr.value}</Text> : null}
          <Text style={styles.hint}>Chiều đo: {discoveryMeasurementDimensionLabel(rule.code)}</Text>
          {itemErr?.dimension ? <Text accessibilityRole="alert" style={styles.errorText}>{itemErr.dimension}</Text> : null}
          <Input label="Dụng cụ" value={item.instrument} error={itemErr?.instrument} disabled={disabled} maxLength={260} change={instrument => change({ instrument })} />
          <Input label="Phương pháp" value={item.method} error={itemErr?.method} disabled={disabled} maxLength={260} change={method => change({ method })} />
        </> : null}
      </View>;
    })}
    {grant.stopConditions.length ? <Text style={styles.label}>Điều kiện dừng thi công</Text> : null}
    {grant.stopConditions.map(code => <Choices key={code} label={code === 'DANGER' ? 'Có nguy hiểm tại hiện trường' : code}
      disabled={disabled} selected={form.stopConditions[code] ?? null} options={checkOptions}
      change={value => patch({ stopConditions: { ...form.stopConditions, [code]: value } })} />)}
  </>;
}

function Input({ label, value, disabled, change, numeric, signedNumeric, multiline, maxLength, error }: {
  label: string; value: string; disabled: boolean; change: (value: string) => void; numeric?: boolean; signedNumeric?: boolean; multiline?: boolean; maxLength?: number; error?: string;
}) {
  const [blockedHint, setBlockedHint] = useState<string>();
  const handleChange = (next: string) => {
    if (numeric) {
      const ok = signedNumeric ? isAllowedSignedDecimalDraft(next) : isAllowedMeasurementDraft(next);
      if (!ok) { setBlockedHint(signedNumeric ? 'Chỉ nhập chữ số, dấu trừ ở đầu và một dấu thập phân.' : MEASUREMENT_BLOCKED_CHAR_MESSAGE); return; }
      if (blockedHint) setBlockedHint(undefined);
    }
    change(next);
  };
  const visibleError = blockedHint ?? error;
  return <View style={styles.control}><Text style={styles.label}>{label}</Text><TextInput value={value} onChangeText={handleChange} maxLength={maxLength}
    accessibilityLabel={label} placeholder={multiline ? 'Mô tả vị trí và dấu hiệu hư hỏng…' : undefined} placeholderTextColor={colors.secondary} editable={!disabled} keyboardType={numeric ? (signedNumeric ? 'numbers-and-punctuation' : 'decimal-pad') : 'default'} multiline={multiline}
    style={[styles.input, multiline && styles.multiline, !!visibleError && styles.inputError]} />
    {visibleError ? <Text accessibilityRole="alert" style={styles.errorText}>{visibleError}</Text> : null}</View>;
}
function Choices<T extends string | number | boolean | null>({ label, options, selected, change, disabled, layout }: {
  layout?: 'grid' | 'scale';
  label: string; options: { value: T; title: string; disabled?: boolean }[]; selected: T; change: (value: T) => void; disabled: boolean;
}) {
  return <View style={styles.control}><Text style={styles.label}>{label}</Text><View style={styles.choices}>
    {options.map(item => <Pressable key={String(item.value)} accessibilityRole="radio" accessibilityState={{ checked: selected === item.value, disabled: disabled || item.disabled }}
      disabled={disabled || item.disabled} onPress={() => { if (item.value !== selected) change(item.value); }}
      style={[styles.choice, layout === 'grid' && styles.gridChoice, layout === 'scale' && styles.scaleChoice, selected === item.value && styles.chosen, item.disabled && styles.disabled]}>
      <Text style={[styles.choiceText, selected === item.value && styles.chosenText]}>{item.title}</Text>
      {selected === item.value && layout !== 'scale' && <MaterialIcons name="check-circle" size={16} color={colors.primaryDark} />}
    </Pressable>)}
  </View></View>;
}

const styles = StyleSheet.create({
  sectionTitle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  actions: { gap: 4 },
  capture: { backgroundColor: colors.accentSubtle, borderColor: colors.accentBorder, borderStyle: 'dashed' },
  counter: { ...type.labelSm, color: colors.primaryDark, backgroundColor: colors.accentSubtle, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14 },
  history: { gap: 6 },
  records: { backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  recordCard: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', paddingLeft: 14, paddingRight: 8, minHeight: 68, paddingVertical: 6, gap: 6 },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  recordCode: { flexGrow: 1, flexShrink: 1, gap: 3 },
  date: { ...type.caption, color: colors.secondary },
  openRecord: { flexDirection: 'row', flexShrink: 1, gap: 6, alignItems: 'center', minHeight: 48, justifyContent: 'flex-end' },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14, flexShrink: 1, backgroundColor: colors.surfaceAlt },
  waiting: { backgroundColor: colors.accentSubtle },
  badgeText: { ...type.labelSm, color: colors.secondary },
  refresh: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.55 },
  screen: { gap: 12 },
  section: { gap: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: 16, padding: 14 },
  resultCard: { gap: spacing.sm, borderWidth: 1, borderRadius: radius.lg, padding: spacing.md }, resultHeader: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' }, resultIcon: { width: 40, height: 40, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' }, reasonDisclosure: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.xs }, reasonButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, reasonList: { gap: spacing.xs, paddingBottom: spacing.xs }, subsection: { gap: spacing.sm, paddingVertical: spacing.xs },
  sectionHeading: { flex: 1 },
  heading: { ...type.titleMd, fontSize: 17, fontFamily: 'Roboto-Bold', color: colors.onSurface }, label: { ...type.labelLg, color: colors.onSurface },
  body: { ...type.bodyMd, color: colors.onSurface }, hint: { ...type.bodyMd, fontSize: 13, lineHeight: 19, color: colors.secondary },
  control: { gap: spacing.xs }, choices: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  input: { ...type.bodyLg, color: colors.onSurface, backgroundColor: colors.surfaceWarm, borderColor: colors.border, borderWidth: 1,
    borderRadius: radius.md, minHeight: 48, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  inputError: { borderColor: colors.error },
  errorText: { ...type.caption, color: colors.error },
  multiline: { minHeight: 80, textAlignVertical: 'top' },
  choice: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 12, flexDirection: 'row', gap: 5,
    paddingHorizontal: 9, paddingVertical: 8, minHeight: 48, justifyContent: 'center', alignItems: 'center', maxWidth: '100%' },
  choiceText: { ...type.bodyMd, color: colors.onSurface, textAlign: 'center', flexShrink: 1 },
  gridChoice: { flexBasis: '46%', flexGrow: 1 },
  scaleChoice: { flex: 1, minWidth: 48 },
  chosen: { backgroundColor: colors.accentSubtle, borderColor: colors.accentText }, chosenText: { ...type.labelLg, color: colors.accentText },
  notice: { ...type.bodyMd, color: colors.accentText, backgroundColor: colors.accentSubtle, borderRadius: radius.md, padding: spacing.md },
  photo: { gap: spacing.xs, width: '48%' },
  photoNumber: { ...type.caption, position: 'absolute', top: 6, left: 6, minWidth: 24, lineHeight: 24, textAlign: 'center', borderRadius: 12, backgroundColor: colors.primaryDark, color: colors.surfaceWarm },
  thumbnail: { width: '100%', aspectRatio: 1.4, borderRadius: radius.md, backgroundColor: colors.surfaceHover },
  camera: { flex: 1, backgroundColor: colors.background }, preview: { flex: 1 },
});
