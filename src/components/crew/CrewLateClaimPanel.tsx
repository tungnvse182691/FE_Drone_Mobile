import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { Button } from '../Button';
import { Card } from '../Card';
import { ViewFinder } from '../ViewFinder';
import { radius, spacing, warmColors as colors, warmTypography as typography } from '../../design-tokens';
import { currentQueueIdentity, sameQueueIdentity } from '../../offline/upload-queue';
import { captureFieldPhoto, uploadFieldCapture, type FieldCapture } from '../../api/crewFieldDraft';
import {
  confirmLateClaimSources, createLateClaim, lateClaimEditable, lateClaimFailure, lateClaimLabels, lateClaimPhotoRuntime, listLateClaims,
  pendingLateClaimCommand, readLateClaim, readLateClaimP1After, readLateClaimSources, replayLateClaim, reuseLateClaimAfter, submitLateClaim,
  type LateClaim, type LateClaimEvidence, type LateClaimScope, type LateClaimSummary, type RetainedLateClaimSource,
} from '../../api/crewLateClaim';

const entryLabels: Record<string, string> = {
  CREATED: 'Crew tạo hồ sơ', SUBMITTED: 'Crew gửi hồ sơ', REQUEST_SUPPLEMENT: 'Quản lý yêu cầu bổ sung',
  REJECT: 'Quản lý từ chối', ACCEPT_RESULT: 'Quản lý ghi nhận ngoại lệ',
};
const missingLabels: Record<string, string> = {
  COMPLETION_DECLARATION_REQUIRED: 'Chưa khai đã sửa xong', SIGNED_FINISH_REQUIRED: 'Thiếu bản ký kết thúc',
  VERIFIED_AFTER_REQUIRED: 'Thiếu ảnh sau sửa đã xác minh', CLAIMED_TIME_WINDOW_CONFLICT: 'Thời gian khai báo ngoài cửa sổ cho phép',
  SOURCE_DEVICE_REVOKED: 'Thiết bị ký đã bị thu hồi', SIGNED_TIME_METADATA_CONFLICT: 'Dữ liệu thời gian trên bản ký có mâu thuẫn',
  CURRENT_REPAIR_SOURCE_CONFLICT: 'Dữ liệu sửa chữa hiện tại đã thay đổi', ORIGINAL_COVERAGE_UNAVAILABLE: 'Chưa xác nhận được phạm vi phụ trách gốc',
};
function noticeFor(error: unknown) {
  const { code, status } = lateClaimFailure(error);
  let message: string;
  switch (code) {
    case 'concurrency_conflict':
    case 'invalid_state_transition': message = 'Hồ sơ đã thay đổi. Tải lại chi tiết và đối chiếu trước khi gửi.'; break;
    case 'late_claim_source_invalid': message = 'Máy chủ chưa xác nhận được bản ký đã lưu cho hồ sơ này.'; break;
    case 'late_claim_original_after_unavailable': message = 'Chưa tìm được ảnh gốc phù hợp trong hồ sơ đã lưu.'; break;
    case 'evidence_pending':
    case 'evidence_version_mismatch':
    case 'late_claim_evidence_invalid': message = 'Kiểm tra lại ảnh sau sửa và chờ máy chủ xác minh trước khi gửi.'; break;
    case 'late_claim_evidence_time_conflict': message = 'Thời gian chụp ảnh không khớp với thời gian đã khai báo.'; break;
    case 'late_claim_after_not_allowed': message = 'Nhiệm vụ này chưa đủ điều kiện tải ảnh sau sửa.'; break;
    case 'late_claim_assignment_changed':
    case 'late_claim_binding_not_current': message = 'Phân công hoặc trạng thái thi công đã thay đổi. Hãy tải lại nhiệm vụ.'; break;
    case 'field_observation_online_start_required': message = 'Nhiệm vụ phát hiện hiện trường yêu cầu bắt đầu khi có mạng.'; break;
    default: message = status === 403 ? 'Phiên hiện tại không có quyền truy cập hoặc gửi hồ sơ này.' :
      status === 404 ? 'Máy chủ chưa cung cấp hồ sơ khai báo muộn cho nhiệm vụ này.' :
      'Chưa hoàn tất thao tác khai báo muộn. Kiểm tra kết nối và thử lại.';
  }
  return message;
}

export function CrewLateClaimPanel({ scope, offlineEntry = false, openOnEntry = false, sourceRevision = 0, trace }: {
  scope: LateClaimScope; offlineEntry?: boolean; openOnEntry?: boolean; sourceRevision?: number;
  trace?: import('../../utils/crewTaskOpenTrace').CrewTaskOpenTrace;
}) {
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [sources, setSources] = useState<RetainedLateClaimSource[]>([]);
  const [hasLocalSource, setHasLocalSource] = useState(false);
  const [tryNewPhoto, setTryNewPhoto] = useState(false);
  const [rows, setRows] = useState<LateClaimSummary[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [claim, setClaim] = useState<LateClaim | null>(null);
  const [start, setStart] = useState<string | null>(null);
  const [explanation, setExplanation] = useState('');
  const [completed, setCompleted] = useState(false);
  const [pending, setPending] = useState(false);
  const [storageUnavailable, setStorageUnavailable] = useState(true);
  const [draftUnavailable, setDraftUnavailable] = useState(false);
  const [stale, setStale] = useState(false);
  const [captures, setCaptures] = useState<FieldCapture[]>([]);
  const [signedAfter, setSignedAfter] = useState<{ claimId: string; evidence: LateClaimEvidence[] } | null>(null);
  const [camera, setCamera] = useState(false);
  const [history, setHistory] = useState(false);
  const active = useRef(false);
  const running = useRef(false);
  const openedOnEntry = useRef(false);

  useFocusEffect(useCallback(() => {
    active.current = true;
    const identity = currentQueueIdentity();
    let focused = true;
    setStorageUnavailable(true);
    setHasLocalSource(false);
    if (identity?.role === 'REPAIR_CREW') {
      const pendingRead=pendingLateClaimCommand(identity, scope).then(command => {
        if (focused && sameQueueIdentity(identity)) {
          setPending(!!command);
          setStorageUnavailable(false);
          return true;
        }
      }).catch(() => {
        if (focused && sameQueueIdentity(identity)) setMessage('Chưa đọc được lệnh đã lưu trên thiết bị.');
      });
      const sourceRead=readLateClaimSources(identity, scope, trace).then(result => {
        if (focused && sameQueueIdentity(identity)) { setHasLocalSource(result.length > 0); return true; }
      }).catch(() => {
        if (focused && sameQueueIdentity(identity)) setMessage('Chưa đọc được bản ký đã lưu trên thiết bị.');
      });
      if (trace && !openOnEntry) void Promise.all([pendingRead, sourceRead]).then(results => {
        if (focused && sameQueueIdentity(identity) && results.every(Boolean)) trace.ready('late-claim');
      });
    }
    return () => { focused = false; active.current = false; setCamera(false); setBusy(false); };
  }, [scope, sourceRevision, trace, openOnEntry]));

  async function run(action: (identity: NonNullable<ReturnType<typeof currentQueueIdentity>>, current: () => boolean) => Promise<void>) {
    const identity = currentQueueIdentity();
    if (running.current || identity?.role !== 'REPAIR_CREW') return;
    const current = () => active.current && sameQueueIdentity(identity);
    running.current = true;
    setBusy(true);
    setMessage('');
    try {
      await action(identity, current);
    } catch (error) {
      if (current()) {
        setMessage(noticeFor(error));
        const { code } = lateClaimFailure(error);
        if (code === 'concurrency_conflict' || code === 'invalid_state_transition') setStale(true);
      }
    } finally {
      if (current()) {
        try {
          const stored = await pendingLateClaimCommand(identity, scope);
          if (current()) {
            setPending(!!stored);
            setStorageUnavailable(false);
          }
        } catch {
          if (current()) {
            setStorageUnavailable(true);
            setMessage('Chưa đọc được lệnh đã lưu. Tải lại hồ sơ trước khi gửi.');
          }
        }
      }
      if (active.current) setBusy(false);
      running.current = false;
    }
  }

  function load(more = false, automatic = false) {
    if (running.current) return;
    setOpened(true);
    if (!more) setSources([]);
    void run(async (identity, current) => {
      const endList=automatic ? trace?.begin('late-claim-list') : undefined;
      const page = await listLateClaims(identity, scope, more ? cursor : null).finally(() => endList?.());
      if (!current()) return;
      setRows(previous => more ? [...(previous ?? []), ...page.items.filter(item => !previous?.some(row => row.id === item.id))] : page.items);
      setCursor(page.nextAfterId);
      if (more) return;
      try {
        const retained = await confirmLateClaimSources(identity, scope, automatic ? trace : undefined);
        if (current()) {
          setSources(retained);
          if (!retained.length && hasLocalSource) setMessage('Máy chủ chưa xác nhận được bản ký đã lưu cho hồ sơ này.');
          if (automatic) trace?.ready('late-claim');
        }
      } catch {
        if (current()) {
          setMessage('Chưa đối chiếu được bản ký đã lưu. Kiểm tra kết nối và thử lại.');
        }
      }
    });
  }

  useEffect(() => {
    if (openOnEntry && !openedOnEntry.current && active.current && !running.current) {
      openedOnEntry.current = true;
      load(false, true);
    }
  });

  async function show(next: LateClaim, identity: NonNullable<ReturnType<typeof currentQueueIdentity>>, current: () => boolean) {
    if (!current()) return;
    setDraftUnavailable(lateClaimEditable(next.state));
    setClaim(next);
    setRows(previous => previous ? [next, ...previous.filter(row => row.id !== next.id)] : [next]);
    setCaptures([]);
    setTryNewPhoto(false);
    setStart(null);
    setStale(false);
    setCompleted(!![...next.history].reverse().find(entry=>entry.kind==='SUBMITTED')?.source.finishOriginId);
    setExplanation(next.state==='DRAFT'?next.history[0]?.reason??'':'');
    setHistory(false);
    if (lateClaimEditable(next.state)) {
      const runtime = await lateClaimPhotoRuntime(identity, scope, next);
      const draft = await runtime.read();
      if (current()) {
        setCaptures(draft?.captures ?? []);
        setDraftUnavailable(false);
      }
    }
  }

  if (offlineEntry && !opened && !hasLocalSource && !message && !pending) return null;
  const source = sources.find(item => item.startOriginId === claim?.startOriginId);
  const p1 = source?.fastTrackP1 === true;
  const missingFinish = completed && !source?.finishOriginId;
  const writable = !pending && !storageUnavailable;
  const editable = !!claim && lateClaimEditable(claim.state) && !stale && !draftUnavailable && writable;
  const creating = !claim && !!start && sources.some(item => item.startOriginId === start) && writable;
  const latest = claim?.history.at(-1);
  const waitingPhotos = captures.some(photo => !photo.verified);
  const evidence = p1 ? (signedAfter?.claimId === claim?.id ? signedAfter?.evidence ?? [] : []) :
    captures.flatMap(photo => photo.verified && photo.upload?.status === 'VERIFIED' && photo.capturedAt ?
    [{ fileId: photo.upload.fileId, checksumSha256: photo.checksum, capturedAt: photo.capturedAt }] : []);
  const context = (identity: NonNullable<ReturnType<typeof currentQueueIdentity>>) => ({ actor: identity.actor,
    scope: identity.scope, environment: identity.environment, projectId: scope.projectId, taskId: scope.taskId });

  return <Card style={styles.card}>
    <View style={styles.heading}>
      <MaterialIcons name="history" color={colors.brandGold} size={22} accessible={false} />
      <Text accessibilityRole="header" style={styles.title}>Khai báo muộn</Text>
    </View>
    {!opened ? <>
      {message ? <Text style={styles.notice}>{message}</Text> : null}
      {hasLocalSource ? <Text style={styles.body}>Máy chủ chưa xác nhận mốc bắt đầu trong thời hạn. Kết nối mạng để kiểm tra hồ sơ đã lưu.</Text> : null}
      <Button appearance="warm" variant="secondary" title="Mở hồ sơ khai báo muộn" onPress={() => load()} />
    </> : <>
      {message ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{message}</Text> : null}
      {pending ? <>
        <Text style={styles.body}>Chưa xác nhận được kết quả gửi. Có thể gửi lại đúng nội dung đã lưu để đối soát.</Text>
        <Button appearance="warm" variant="secondary" title="Đối soát lệnh đã lưu" disabled={busy}
          onPress={() => void run(async (identity, current) => show(await replayLateClaim(identity, scope), identity, current))} />
      </> : null}
      {!claim ? <>
        {rows === null || message ? <Button appearance="warm" variant="secondary" title="Tải danh sách hồ sơ" disabled={busy} loading={busy} onPress={() => load()} /> : null}
        {rows?.length === 0 ? <Text style={styles.body}>Chưa có hồ sơ khai báo muộn cho nhiệm vụ này.</Text> : null}
        {rows?.map(row => <Button key={row.id} appearance="warm" variant="secondary" title={`${lateClaimLabels[row.state]} · bản ${row.revision}`} disabled={busy}
          onPress={() => void run(async (identity, current) => show(await readLateClaim(identity, scope, row.id), identity, current))} />)}
        {cursor ? <Button appearance="warm" variant="text" title="Tải thêm hồ sơ" disabled={busy} onPress={() => load(true)} /> : null}
        {rows && writable && sources.length > 0 ? <View style={styles.section}>
          <Text style={styles.label}>Mốc bắt đầu chưa được xác nhận trong thời hạn</Text>
          {sources.map((item, index) => <Button key={item.startOriginId} appearance="warm" variant={start === item.startOriginId ? 'primary' : 'secondary'}
            title={sources.length === 1 ? 'Dùng bản ký đã lưu' : `Dùng bản ký đã lưu ${index + 1}`} disabled={busy}
            onPress={() => { setStart(item.startOriginId); setExplanation(''); }} />)}
        </View> : null}
      </> : <>
        <Text style={styles.status}>{lateClaimLabels[claim.state]}</Text>
        {claim.state === 'ACCEPTED_RESULT_ONLY' ? <Text style={styles.notice}>Thời gian gốc chưa được xác minh. Hồ sơ này không cấp quyền thi công hồi tố và không đóng hạng mục sửa chữa.</Text> : null}
        {latest ? <View style={styles.section}>
          <Text style={styles.label}>{entryLabels[latest.kind] ?? 'Cập nhật hồ sơ'}</Text>
          <Text style={styles.body}>{latest.reason}</Text>
          {latest.missingReasons.map(reason => <Text key={reason} style={styles.body}>• {missingLabels[reason] ?? 'Điều kiện máy chủ chưa đạt'}</Text>)}
        </View> : null}
        <Button appearance="warm" variant="text" title={history ? 'Thu gọn lịch sử' : 'Xem lịch sử hồ sơ'} onPress={() => setHistory(v => !v)} />
        {history ? claim.history.map(entry => <View key={entry.id} style={styles.section}>
          <Text style={styles.label}>{entryLabels[entry.kind] ?? 'Cập nhật hồ sơ'}</Text>
          <Text style={styles.body}>{new Date(entry.recordedAt).toLocaleString('vi-VN')} · {entry.reason}</Text>
          {entry.evidence.length ? <Text style={styles.body}>{entry.evidence.length} ảnh sau sửa</Text> : null}
        </View>) : null}
        <Button appearance="warm" variant="secondary" title={stale ? 'Tải lại để đối chiếu' : 'Tải lại hồ sơ'} disabled={busy}
          onPress={() => void run(async (identity, current) => show(await readLateClaim(identity, scope, claim.id), identity, current))} />
        <Button appearance="warm" variant="text" title="Về danh sách hồ sơ" disabled={busy} onPress={() => { setClaim(null); setExplanation(''); load(); }} />
      </>}
      {editable && claim ? <View style={styles.section}>
        <Text style={styles.label}>Kết quả khai báo</Text>
        <Text style={styles.body}>{source?.finishOriginId ? 'Có bản ký kết thúc đã lưu.' : 'Chưa có bản ký kết thúc đủ nguồn. Có thể gửi hồ sơ còn thiếu để quản lý xem xét.'}</Text>
        {source?.finishOriginId || completed ? <Button appearance="warm" variant={completed ? 'primary' : 'secondary'}
          title={completed ? 'Đã chọn: đã sửa xong' : 'Khai đã sửa xong'} disabled={busy} onPress={() => setCompleted(value => !value)} /> : null}
        {p1 ? <>
          {evidence.length ? <Text style={styles.body}>{evidence.length} ảnh sau sửa gốc đã xác minh.</Text> : null}
          <Button appearance="warm" variant="secondary" title="Kiểm tra ảnh sau sửa từ hồ sơ gốc" disabled={busy}
            onPress={() => void run(async (identity, current) => {
              const verified = await readLateClaimP1After(identity, scope, claim.startOriginId);
              if (current()) setSignedAfter({claimId:claim.id,evidence:verified});
            })}/>
        </> : <>
        {captures.length ? <Text style={styles.body}>{evidence.length}/{captures.length} ảnh sau sửa đã xác minh</Text> : null}
        {source?.finishOriginId && !captures.length && !tryNewPhoto ? <Button appearance="warm" variant="secondary" title="Dùng ảnh sau sửa đã lưu" disabled={busy}
          onPress={() => void run(async (identity, current) => {
            try {
              const saved = await reuseLateClaimAfter(identity, scope, claim);
              if (current()) setCaptures(saved.captures);
            } catch (error) {
              if (current() && lateClaimFailure(error).code==='late_claim_original_after_unavailable') setTryNewPhoto(true);
              throw error;
            }
          })} /> : null}
        {captures.length < 30 && (!source?.finishOriginId || tryNewPhoto || captures.length>0) ? <Button appearance="warm" variant="secondary" title="Chụp ảnh sau sửa" disabled={busy}
          onPress={() => void run(async (identity, current) => {
            const runtime = await lateClaimPhotoRuntime(identity, scope, claim);
            await runtime.lateClaimAfter?.();
            if (current()) setCamera(true);
          })} /> : null}
        {waitingPhotos ? <Button appearance="warm" variant="secondary" title="Tải và xác minh ảnh sau sửa" disabled={busy}
          onPress={() => void run(async (identity, current) => {
            const runtime = await lateClaimPhotoRuntime(identity, scope, claim);
            let draft = await runtime.read();
            if (!draft) return;
            for (let index = 0; index < draft.captures.length; index++) {
              if (!draft.captures[index].verified) draft = await uploadFieldCapture(draft, index, runtime);
              if (current()) setCaptures([...draft.captures]);
            }
          })} /> : null}
        <Modal visible={camera} onRequestClose={() => setCamera(false)}>
          <SafeAreaView style={styles.camera}>
            <Button appearance="warm" variant="secondary" title="Quay lại khai báo muộn" disabled={busy} onPress={() => setCamera(false)} />
            {camera ? <View style={styles.preview}><ViewFinder appearance="crew" defectType="" disabled={busy} onCapture={(photo, metadata) => {
              setCamera(false);
              void run(async (identity, current) => {
                if (!metadata) throw Error('late_claim_evidence_invalid');
                const runtime = await lateClaimPhotoRuntime(identity, scope, claim);
                const draft = await captureFieldPhoto(context(identity), photo.uri, 'AFTER', '', metadata.coordinates,
                  true, true, metadata.capturedAt, undefined, runtime);
                if (current()) setCaptures(draft.captures);
              });
            }} /></View> : null}
          </SafeAreaView>
        </Modal>
        </>}
      </View> : null}
      {creating || editable ? <View style={styles.section}>
        <Text style={styles.label}>Nội dung giải trình</Text>
        <TextInput style={styles.input} accessibilityLabel="Nội dung giải trình" placeholder="Ghi lý do và tình trạng thực tế" placeholderTextColor={colors.secondary}
          value={explanation} onChangeText={setExplanation} maxLength={2000} multiline editable={!busy} />
        <Button appearance="warm" variant="primary" disabled={busy || !explanation.trim() ||
          !!claim && (!source || missingFinish || (p1 ? !evidence.length : waitingPhotos))} loading={busy}
          title={creating ? 'Tạo nháp khai báo muộn' : claim?.state === 'SUPPLEMENT_REQUIRED' ? 'Gửi bổ sung' : 'Gửi quản lý đánh giá'}
          onPress={() => void run(async (identity, current) => {
            const next = claim ? await submitLateClaim(identity, scope, claim, { explanation, evidence,
              finishOriginId: source?.finishOriginId ?? null, claimedCompleted: completed }) :
              await createLateClaim(identity, scope, start!, explanation);
            await show(next, identity, current);
          })} />
      </View> : null}
    </>}
  </Card>;
}

const styles = StyleSheet.create({
  card: { gap: spacing.md, backgroundColor: colors.surface },
  heading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { ...typography.titleMd, color: colors.neutral, flex: 1 },
  status: { ...typography.titleMd, color: colors.neutral },
  label: { ...typography.labelLg, color: colors.neutral },
  body: { ...typography.bodyMd, color: colors.secondary },
  notice: { ...typography.bodyMd, color: colors.neutral },
  section: { gap: spacing.sm, paddingTop: spacing.sm },
  input: { ...typography.bodyMd, color: colors.neutral, borderColor: colors.border, borderWidth: 1,
    borderRadius: radius.md, minHeight: 88, padding: spacing.sm, textAlignVertical: 'top' },
  camera: { flex: 1, gap: spacing.sm, backgroundColor: colors.surface, padding: spacing.sm },
  preview: { flex: 1 },
});
