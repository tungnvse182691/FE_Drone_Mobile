import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { subscribeOfflineJournal } from '../../api/crewOfflineJournal';
import { MaterialIcons } from '@expo/vector-icons';
import { Card } from '../Card';
import { Button } from '../Button';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../design-tokens';
import { currentQueueIdentity, sameQueueIdentity } from '../../offline/upload-queue';
import {
  inspectCrewOfflinePreparationState,
  recoverAndDownloadCrewOfflineTask,
  type CrewOfflinePreparationStatus,
  type CrewOfflinePreparationState,
} from '../../api/crewOfflinePreparation';

type UiStatus = CrewOfflinePreparationStatus | 'LOADING' | 'ERROR';

function offlinePreparationError(error: unknown): { status: 'ERROR' | 'NEEDS_CONFIRMATION' | 'PARTIAL'; message: string } {
  const err = error as { message?: string; code?: string; response?: { status?: number; data?: { code?: string } } } | undefined;
  const msg = err?.message ?? '';
  const status = err?.response?.status;
  const apiCode = err?.response?.data?.code ?? '';

  if (
    msg === 'offline_session_recovery_required' ||
    msg === 'offline_registration_reconciliation_required' ||
    msg === 'offline_snapshot_reconciliation_required' ||
    msg === 'offline_uncertain_command_requires_reconciliation' ||
    msg === 'offline_existing_intent_reconciliation_required' ||
    msg === 'offline_device_revocation_requires_online_check'
  ) {
    return {
      status: 'NEEDS_CONFIRMATION',
      message: 'Cần có mạng để xác nhận lại bản lưu trước khi tiếp tục.',
    };
  }
  if (status === 401 || msg === 'offline_session_changed' || msg === 'crew_session_invalid') {
    return { status: 'ERROR', message: 'Phiên đăng nhập đã hết hạn. Đăng nhập lại rồi thử lại.' };
  }
  if (status === 403 || apiCode === 'access_forbidden' || msg === 'offline_assignment_required') {
    return { status: 'ERROR', message: 'Bạn chưa được phân công nhiệm vụ này.' };
  }
  if (status === 404 || apiCode === 'not_found') {
    return { status: 'ERROR', message: 'Không tìm thấy dữ liệu nhiệm vụ trên máy chủ.' };
  }
  if (msg === 'offline_location_source_unavailable' || apiCode === 'offline_location_source_unavailable') {
    return { status: 'ERROR', message: 'Nhiệm vụ chưa có dữ liệu tuyến đường để tải về máy.' };
  }
  if (msg === 'repair_snapshot_source_unavailable' || apiCode === 'repair_snapshot_source_unavailable' || apiCode === 'repair_adapter_not_ready') {
    return { status: 'ERROR', message: 'Dữ liệu sửa chữa trên máy chủ chưa sẵn sàng.' };
  }
  if (status === 409 || status === 412 || apiCode === 'source_not_ready' || apiCode === 'concurrency_conflict' || apiCode === 'precondition_required') {
    return { status: 'ERROR', message: 'Dữ liệu nhiệm vụ đã thay đổi. Hãy tải lại rồi thử lại.' };
  }
  if (msg === 'offline_assignment_not_active') {
    return { status: 'ERROR', message: 'Trạng thái nhiệm vụ hiện tại không cho phép tải về máy.' };
  }
  if (msg === 'KEY_LOSS_RECOVERY_REQUIRED' || msg === 'offline_device_key_mismatch') {
    return { status: 'ERROR', message: 'Không tìm thấy khóa ngoại tuyến đã dùng cho nhiệm vụ. Bản lưu và hồ sơ chờ gửi vẫn được giữ.' };
  }
  if (msg === 'BLOCKED_NATIVE' || msg === 'offline_signature_self_verify_failed') {
    return { status: 'ERROR', message: 'Thiết bị chưa đủ điều kiện làm việc ngoại tuyến. Bản lưu vẫn được giữ.' };
  }
  if (!err?.response && (err?.code === 'ERR_NETWORK' || err?.code === 'ECONNABORTED' || /network|timeout/i.test(msg))) {
    return { status: 'ERROR', message: 'Không có kết nối mạng. Kiểm tra mạng rồi thử lại.' };
  }
  return { status: 'ERROR', message: 'Chưa thể tải dữ liệu nhiệm vụ. Dữ liệu đã lưu vẫn được giữ.' };
}

function statusMeta(uiStatus: UiStatus): { label: string; summary: string; cta: string; icon: keyof typeof MaterialIcons.glyphMap } {
  switch (uiStatus) {
    case 'READY':
      // READY confirms the retained forms, not permission to start or finish repair.
      return { label: 'Đã có bản lưu', summary: 'Mở bản lưu để tiếp tục khi không có mạng.', cta: 'Mở nhiệm vụ', icon: 'download-done' };
    case 'LOADING':
      return { label: 'Đang tải nhiệm vụ', summary: 'Đang chuẩn bị dữ liệu trên thiết bị. Vui lòng chờ.', cta: 'Đang tải…', icon: 'sync' };
    case 'PARTIAL':
      return { label: 'Chưa đủ dữ liệu ngoại tuyến', summary: 'Cập nhật để bổ sung biểu mẫu còn thiếu.', cta: 'Cập nhật nhiệm vụ', icon: 'info-outline' };
    case 'NEEDS_UPDATE':
      return { label: 'Cần cập nhật', summary: 'Kết nối mạng để cập nhật bản lưu trước khi tác nghiệp.', cta: 'Cập nhật nhiệm vụ', icon: 'update' };
    case 'NEEDS_CONFIRMATION':
      return { label: 'Cần xác nhận lại', summary: 'Kết nối mạng để kiểm tra quyền sử dụng bản lưu.', cta: 'Xác nhận lại', icon: 'verified-user' };
    case 'UNAVAILABLE':
      return { label: 'Chưa đủ điều kiện ngoại tuyến', summary: 'Thiết bị hiện chưa thể chuẩn bị nhiệm vụ để làm việc ngoại tuyến.', cta: 'Tải nhiệm vụ', icon: 'cloud-off' };
    case 'ERROR':
      return { label: 'Chưa tải được nhiệm vụ', summary: 'Bản lưu hiện có vẫn được giữ. Vui lòng thử lại.', cta: 'Thử lại', icon: 'error-outline' };
    case 'NOT_DOWNLOADED':
    default:
      return { label: 'Chưa tải nhiệm vụ', summary: 'Cần có mạng để tải nhiệm vụ trước khi đến hiện trường.', cta: 'Tải nhiệm vụ', icon: 'cloud-download' };
  }
}

/** User initiated, scoped to the assigned task. Reads persisted state on mount without mutation. */
export function CrewOfflinePreparation({ projectId, taskId, serverVersion, assignmentId, editorRevision, onOpenLocalDraft, deemphasized = false, trace }: {
  projectId: string; taskId: string; serverVersion?: string; assignmentId?: string | null; editorRevision?: number;
  onOpenLocalDraft?: () => void; deemphasized?: boolean;
  trace?: import('../../utils/crewTaskOpenTrace').CrewTaskOpenTrace;
}) {
  const router = useRouter();
  const [identity] = useState(currentQueueIdentity);
  const [persistedStatus, setPersistedStatus] = useState<CrewOfflinePreparationStatus>('NOT_DOWNLOADED');
  const [reason, setReason] = useState<CrewOfflinePreparationState['reason']>();
  const [checking, setChecking] = useState(true);
  const [inspectionFailed, setInspectionFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorState, setErrorState] = useState<{ status: 'ERROR' | 'NEEDS_CONFIRMATION' | 'PARTIAL'; message: string } | null>(null);
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [preparationExpanded, setPreparationExpanded] = useState(!deemphasized);
  const [savedInfo, setSavedInfo] = useState<{ downloadedAt: string; taskVersion: string } | null>(null);
  const running = useRef(false);
  const mounted = useRef(true);
  const sequence = useRef(0);
  const inspection = useRef<Promise<void> | null>(null);
  useEffect(() => { if (deemphasized) setPreparationExpanded(false); }, [deemphasized]);

  const readPersistedState = useCallback(async () => {
    if (!identity || !sameQueueIdentity(identity)) return;
    const seq = ++sequence.current;
    setChecking(true);
    const previous = inspection.current;
    if (previous) await previous;
    if (!mounted.current || seq !== sequence.current || !sameQueueIdentity(identity)) return;
    const read = async () => { try {
      const endPreparation = trace?.begin('offline-preparation');
      const next = await inspectCrewOfflinePreparationState(identity, projectId, taskId, serverVersion, trace).finally(() => endPreparation?.());
      if (mounted.current && seq === sequence.current && sameQueueIdentity(identity)) {
        setPersistedStatus(next.status);
        setReason(next.reason);
        setSavedInfo(next.snapshot ? { downloadedAt: next.snapshot.downloadedAt, taskVersion: next.snapshot.taskVersion } : null);
        setInspectionFailed(false);
        trace?.ready('offline-preparation');
      }
    } catch {
      if (mounted.current && seq === sequence.current && sameQueueIdentity(identity)) {
        setInspectionFailed(true);
      }
    } finally {
      if (mounted.current && seq === sequence.current && sameQueueIdentity(identity)) setChecking(false);
    } };
    const operation = read();
    inspection.current = operation;
    await operation;
    if (inspection.current === operation) inspection.current = null;
  }, [identity, projectId, taskId, serverVersion, trace]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useFocusEffect(useCallback(() => {
    if (!identity || !sameQueueIdentity(identity)) return;
    void readPersistedState();
    const unsubscribe = subscribeOfflineJournal(identity, record => {
      if (running.current || record.projectId !== projectId) return;
      if (record.proof.kind === 'snapshot' && JSON.parse(record.body).taskId !== taskId) return;
      void readPersistedState();
    }, true);
    return () => { ++sequence.current; unsubscribe(); };
  }, [identity, projectId, taskId, assignmentId, editorRevision, readPersistedState]));

  if (!identity || !sameQueueIdentity(identity)) return null;

  const uiStatus: UiStatus = busy || checking ? 'LOADING' : inspectionFailed ? 'ERROR' : errorState ? errorState.status : persistedStatus;
  const meta = checking && !busy
    ? { label: 'Đang kiểm tra bản lưu', summary: 'Đang đọc dữ liệu đã lưu trên thiết bị.', cta: 'Đang kiểm tra…', icon: 'sync' as const }
    : busy && persistedStatus === 'NEEDS_CONFIRMATION'
      ? { label: 'Đang xác nhận lại', summary: 'Đang kiểm tra bản lưu với máy chủ. Vui lòng chờ.', cta: 'Đang xác nhận…', icon: 'sync' as const }
      : statusMeta(uiStatus);
  const disabled = busy || checking || (persistedStatus === 'UNAVAILABLE' && !inspectionFailed);
  const unavailableNote = reason ? {
    ANDROID_UNSUPPORTED:'Android hiện tại chưa hỗ trợ làm việc ngoại tuyến có xác thực.',
    MODULE_UNAVAILABLE:'Bản ứng dụng này chưa hỗ trợ làm việc ngoại tuyến có xác thực.',
    NATIVE_ACCEPTANCE_PENDING:'Ứng dụng chưa xác nhận được khả năng ký ngoại tuyến của thiết bị.',
    KEY_UNAVAILABLE:'Thiết bị chưa đủ điều kiện bảo mật để làm việc ngoại tuyến.',
    KEY_LOST:'Không tìm thấy khóa ngoại tuyến đã dùng trước đây. Hồ sơ trên máy vẫn được giữ.',
    DEVICE_REVOKED:'Quyền làm việc ngoại tuyến của thiết bị đã bị thu hồi.',
    P1_TIME_ANCHOR:'Cần kết nối để xác nhận lại thời gian làm việc của thiết bị.',
    P1_EXECUTION_EXPIRED:'Đã hết hạn thi công. Hồ sơ đã lưu vẫn được giữ để đồng bộ hoặc đối soát.',
    P1_AUTHORITY_INVALID:'Chưa xác minh được quyền sửa nhanh ngoại tuyến của nhiệm vụ này.',
  }[reason] : '';

  const onPressCta = async () => {
    if (disabled || running.current || !sameQueueIdentity(identity)) return;
    if (inspectionFailed) {await readPersistedState(); return;}
    if (uiStatus === 'READY') {
      router.push({ pathname: '/(crew)/wo-detail', params: { id: taskId, projectId, offline: '1' } });
      return;
    }
    running.current = true;
    setBusy(true);
    setErrorState(null);
    const seq = ++sequence.current;
    try {
      const result = await recoverAndDownloadCrewOfflineTask(identity, projectId, taskId, serverVersion);
      const refreshed = await inspectCrewOfflinePreparationState(identity, projectId, taskId, serverVersion);
      if (mounted.current && seq === sequence.current && sameQueueIdentity(identity)) {
        setPersistedStatus(refreshed.status);
        setReason(refreshed.reason);
        setSavedInfo(refreshed.snapshot ? { downloadedAt: refreshed.snapshot.downloadedAt, taskVersion: refreshed.snapshot.taskVersion } : null);
        if (!result.editorReady || refreshed.status === 'PARTIAL') {
          setErrorState({ status: 'PARTIAL', message: 'Đã lưu một phần nhiệm vụ nhưng chưa đủ biểu mẫu. Hãy cập nhật lại.' });
        }
      }
    } catch (error) {
      await readPersistedState();
      if (mounted.current && sameQueueIdentity(identity)) {
        setErrorState(offlinePreparationError(error));
      }
    } finally {
      running.current = false;
      if (mounted.current && sameQueueIdentity(identity)) {
        setBusy(false);
      }
    }
  };

  const signingUnavailable = !inspectionFailed && !errorState && persistedStatus === 'UNAVAILABLE' && !!unavailableNote;
  const localDraftOnly = signingUnavailable && !!onOpenLocalDraft;
  const heading = inspectionFailed ? 'Chưa kiểm tra được bản lưu' : meta.label;
  const summary = inspectionFailed ? 'Thử kiểm tra lại. Bản lưu vẫn được giữ.' : errorState?.message ?? (signingUnavailable ? unavailableNote : meta.summary);
  const networkNote = uiStatus === 'READY' ? 'Cần có mạng để đồng bộ hồ sơ.'
    : uiStatus === 'UNAVAILABLE' ? 'Cần kết nối mạng để gửi hồ sơ.'
      : inspectionFailed || checking && !busy ? 'Kiểm tra bản lưu trên thiết bị không cần tải lại nhiệm vụ.'
        : 'Cần có mạng để tải, cập nhật hoặc xác nhận lại nhiệm vụ.';
  const downloadedAt = savedInfo && Number.isFinite(Date.parse(savedInfo.downloadedAt))
    ? new Date(savedInfo.downloadedAt).toLocaleString('vi-VN') : null;

  return (
    <Card style={styles.card}>
      <View style={styles.header}>
        <View style={styles.iconBox}>
          {busy || checking ? <ActivityIndicator size="small" color={colors.brandGold}/> : <MaterialIcons name={localDraftOnly ? 'edit-note' : meta.icon} size={24} color={colors.brandGold} accessible={false} />}
        </View>
        <View style={styles.titleWrap}>
          <Text style={styles.eyebrow}>Làm việc ngoại tuyến</Text>
          <Text style={styles.title} accessibilityRole="header" accessibilityLiveRegion="polite">{heading}</Text>
        </View>
        {deemphasized ? <Pressable accessibilityRole="button" accessibilityLabel={preparationExpanded ? 'Thu gọn tùy chọn ngoại tuyến' : 'Mở tùy chọn ngoại tuyến và khôi phục'} accessibilityState={{expanded: preparationExpanded}}
          style={styles.expandToggle} onPress={() => setPreparationExpanded(value => !value)}>
          <MaterialIcons name={preparationExpanded ? 'expand-less' : 'expand-more'} size={24} color={colors.secondary} accessible={false}/>
        </Pressable> : null}
      </View>
      {!deemphasized || preparationExpanded ? <>
      {localDraftOnly ? (
        <View style={styles.capabilityList}>
          <Text style={styles.description}>Lưu nháp trên máy</Text>
          <View style={styles.capabilityRow}>
            <MaterialIcons name="check-circle-outline" size={16} color={colors.success} accessible={false} />
            <Text style={styles.capabilityAvailable}>Lưu nháp số đo và ảnh trên máy.</Text>
          </View>
          <View style={styles.capabilityRow}>
            <MaterialIcons name="cloud-off" size={16} color={colors.secondary} accessible={false} />
            <Text style={styles.capabilityUnavailable}>
              {unavailableNote || 'Thiết bị chưa thể ký hồ sơ ngoại tuyến.'}
            </Text>
          </View>
        </View>
      ) : <Text style={styles.description}>{summary}</Text>}
      <View style={styles.footer}>
        {persistedStatus === 'UNAVAILABLE' && onOpenLocalDraft && !inspectionFailed ?
          <Button appearance="warm" title="Mở hồ sơ để lưu nháp" variant="secondary" disabled={busy || checking} onPress={() => {if (!busy && !checking && sameQueueIdentity(identity)) onOpenLocalDraft();}} /> :
          <Button appearance="warm" style={styles.action} pressedStyle={styles.actionPressed} title={meta.cta} variant="secondary" disabled={disabled} loading={busy || checking} onPress={() => void onPressCta()} />}
      </View>
      <View style={styles.details}>
        <Pressable accessibilityRole="button" accessibilityLabel="Chi tiết chuẩn bị ngoại tuyến" accessibilityState={{ expanded: detailsExpanded }}
          onPress={() => setDetailsExpanded(value => !value)} style={styles.detailsToggle}>
          <Text style={styles.detailsLabel}>Chi tiết</Text>
          <MaterialIcons name={detailsExpanded ? 'expand-less' : 'expand-more'} size={22} color={colors.secondary} accessible={false} />
        </Pressable>
        {detailsExpanded ? <View style={styles.detailsBody}>
          <Text style={styles.networkNote}>{networkNote}</Text>
          {downloadedAt ? <Text style={styles.networkNote}>Đã tải: {downloadedAt}</Text> : null}
          {savedInfo?.taskVersion ? <Text selectable style={styles.networkNote}>Phiên bản: {savedInfo.taskVersion}</Text> : null}
          <Text style={styles.networkNote}>Bản tải về và quyền thực hiện là hai điều kiện riêng. Mỗi thao tác vẫn phải đáp ứng phân công, trạng thái và thời hạn được cấp.</Text>
          <Text style={styles.networkNote}>Nếu quyền hết hiệu lực, cần có mạng để kiểm tra lại. Việc tải nhiệm vụ không gia hạn quyền.</Text>
          <Text style={styles.networkNote}>Nháp và hồ sơ chờ đồng bộ vẫn được giữ khi tải lại hoặc kiểm tra bản lưu.</Text>
        </View> : null}
      </View>
      </> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, gap: spacing.md, marginBottom: spacing.md, padding: spacing.md },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  iconBox: { width: 40, height: 40, borderRadius: radius.lg, backgroundColor: colors.accentSubtle, alignItems: 'center', justifyContent: 'center' },
  expandToggle: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  titleWrap: { flex: 1, minWidth: 0, gap: spacing.xs },
  eyebrow: { ...typography.caption, color: colors.secondary },
  title: { ...typography.titleMd, color: colors.neutral },
  description: { ...typography.bodyMd, color: colors.secondary },
  capabilityList: { gap: spacing.xs },
  capabilityRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs },
  capabilityAvailable: { ...typography.bodyMd, color: colors.neutral, flex: 1 },
  capabilityUnavailable: { ...typography.caption, color: colors.secondary, flex: 1 },
  networkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  networkNote: { ...typography.caption, color: colors.secondary, flexShrink: 1 },
  details: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  detailsToggle: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  detailsLabel: { ...typography.labelLg, color: colors.secondary },
  detailsBody: { gap: spacing.sm, paddingBottom: spacing.sm },
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  action: { width: '100%', borderColor: colors.brandGold, backgroundColor: colors.surfaceAlt },
  actionPressed: { backgroundColor: colors.border },
});
