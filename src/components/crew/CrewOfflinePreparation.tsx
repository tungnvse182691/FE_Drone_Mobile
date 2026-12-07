import { CrewOfflineNotice } from './CrewOfflineNotice';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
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
      message: 'Cần kiểm tra lại dữ liệu đã lưu trên máy trước khi tiếp tục.',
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
    return { status: 'ERROR', message: 'Nhiệm vụ chưa có dữ liệu tuyến đường để tải offline.' };
  }
  if (msg === 'repair_snapshot_source_unavailable' || apiCode === 'repair_snapshot_source_unavailable' || apiCode === 'repair_adapter_not_ready') {
    return { status: 'ERROR', message: 'Dữ liệu sửa chữa trên máy chủ chưa sẵn sàng.' };
  }
  if (status === 409 || status === 412 || apiCode === 'source_not_ready' || apiCode === 'concurrency_conflict' || apiCode === 'precondition_required') {
    return { status: 'ERROR', message: 'Dữ liệu nhiệm vụ đã thay đổi. Hãy tải lại rồi thử lại.' };
  }
  if (msg === 'offline_assignment_not_active') {
    return { status: 'ERROR', message: 'Trạng thái nhiệm vụ hiện tại không cho phép tải offline.' };
  }
  if (msg === 'BLOCKED_NATIVE' || msg === 'offline_device_key_mismatch') {
    return { status: 'ERROR', message: 'Thiết bị chưa đáp ứng khóa bảo mật offline.' };
  }
  if (!err?.response && (err?.code === 'ERR_NETWORK' || err?.code === 'ECONNABORTED' || /network|timeout/i.test(msg))) {
    return { status: 'ERROR', message: 'Không có kết nối mạng. Kiểm tra mạng rồi thử lại.' };
  }
  return { status: 'ERROR', message: 'Chưa thể tải dữ liệu nhiệm vụ. Dữ liệu đã lưu vẫn được giữ.' };
}

function statusMeta(uiStatus: UiStatus): { label: string; cta: string; icon: keyof typeof MaterialIcons.glyphMap; tone: 'ready' | 'warn' | 'neutral' } {
  switch (uiStatus) {
    case 'READY':
      return { label: 'Sẵn sàng offline', cta: 'Mở nhiệm vụ offline', icon: 'check-circle', tone: 'ready' };
    case 'LOADING':
      return { label: 'Đang chuẩn bị', cta: 'Đang chuẩn bị…', icon: 'sync', tone: 'warn' };
    case 'PARTIAL':
      return { label: 'Đã lưu nhưng chưa đủ dữ liệu', cta: 'Cập nhật dữ liệu', icon: 'info', tone: 'warn' };
    case 'NEEDS_UPDATE':
      return { label: 'Cần cập nhật', cta: 'Cập nhật dữ liệu', icon: 'update', tone: 'warn' };
    case 'NEEDS_CONFIRMATION':
      return { label: 'Cần xác nhận', cta: 'Kiểm tra và tiếp tục', icon: 'verified-user', tone: 'warn' };
    case 'UNAVAILABLE':
      return { label: 'Không thể tải', cta: 'Tải dữ liệu', icon: 'block', tone: 'neutral' };
    case 'ERROR':
      return { label: 'Không thể tải', cta: 'Thử lại', icon: 'error-outline', tone: 'warn' };
    case 'NOT_DOWNLOADED':
    default:
      return { label: 'Chưa tải', cta: 'Tải dữ liệu', icon: 'cloud-download', tone: 'neutral' };
  }
}

/** User initiated, scoped to the assigned task. Reads persisted state on mount without mutation. */
export function CrewOfflinePreparation({ projectId, taskId, serverVersion, onOpenLocalDraft }: { projectId: string; taskId: string; serverVersion?: string; onOpenLocalDraft?: () => void }) {
  const router = useRouter();
  const [identity] = useState(currentQueueIdentity);
  const [persistedStatus, setPersistedStatus] = useState<CrewOfflinePreparationStatus>('NOT_DOWNLOADED');
  const [reason, setReason] = useState<CrewOfflinePreparationState['reason']>();
  const [checking, setChecking] = useState(true);
  const [inspectionFailed, setInspectionFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorState, setErrorState] = useState<{ status: 'ERROR' | 'NEEDS_CONFIRMATION' | 'PARTIAL'; message: string } | null>(null);
  const running = useRef(false);
  const mounted = useRef(true);
  const sequence = useRef(0);

  const readPersistedState = useCallback(async () => {
    if (!identity || !sameQueueIdentity(identity)) return;
    const seq = ++sequence.current;
    setChecking(true);
    try {
      const next = await inspectCrewOfflinePreparationState(identity, projectId, taskId, serverVersion);
      if (mounted.current && seq === sequence.current && sameQueueIdentity(identity)) {
        setPersistedStatus(next.status);
        setReason(next.reason);
        setInspectionFailed(false);
      }
    } catch {
      if (mounted.current && seq === sequence.current && sameQueueIdentity(identity)) {
        setInspectionFailed(true);
      }
    } finally {
      if (mounted.current && seq === sequence.current && sameQueueIdentity(identity)) setChecking(false);
    }
  }, [identity, projectId, taskId, serverVersion]);

  useEffect(() => {
    mounted.current = true;
    void readPersistedState();
    return () => { mounted.current = false; };
  }, [readPersistedState]);

  useFocusEffect(useCallback(() => {
    void readPersistedState();
  }, [readPersistedState]));

  if (!identity || !sameQueueIdentity(identity)) return null;

  const uiStatus: UiStatus = busy || checking ? 'LOADING' : inspectionFailed ? 'ERROR' : errorState ? errorState.status : persistedStatus;
  const meta = statusMeta(uiStatus);
  const disabled = busy || checking || (persistedStatus === 'UNAVAILABLE' && !inspectionFailed);
  const unavailableNote = reason ? {
    ANDROID_UNSUPPORTED:'Android hiện tại chưa hỗ trợ ký offline.',
    MODULE_UNAVAILABLE:'Bản ứng dụng này chưa có tính năng ký offline.',
    NATIVE_ACCEPTANCE_PENDING:'Cần kết nối mạng để gửi hồ sơ.',
    KEY_UNAVAILABLE:'Khóa bảo mật trên thiết bị chưa đáp ứng ký offline.',
    DEVICE_REVOKED:'Đăng ký ký offline của thiết bị đã bị thu hồi.',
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
        if (!result.editorReady || refreshed.status === 'PARTIAL') {
          setErrorState({ status: 'PARTIAL', message: 'Đã lưu dữ liệu ký nhưng chưa đủ biểu mẫu. Hãy cập nhật lại.' });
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

  const badgeStyle = meta.tone === 'ready' ? styles.badgeReady : meta.tone === 'warn' ? styles.badgeWarn : styles.badgeNeutral;
  const badgeTextStyle = meta.tone === 'ready' ? styles.badgeTextReady : meta.tone === 'warn' ? styles.badgeTextWarn : styles.badgeTextNeutral;
  const iconColor = meta.tone === 'ready' ? colors.success : colors.brandGold;

  const signingUnavailable = !inspectionFailed && !errorState && persistedStatus === 'UNAVAILABLE' && !!unavailableNote;
  const localDraftOnly = signingUnavailable && !!onOpenLocalDraft;
  const noticeTitle = inspectionFailed ? 'Chưa kiểm tra được dữ liệu offline'
    : errorState?.status === 'ERROR' ? 'Chưa tải được dữ liệu offline' : meta.label;
  const noticeSummary = inspectionFailed ? 'Thử kiểm tra lại. Bản lưu vẫn được giữ.' : errorState?.message;

  return (
    <Card style={styles.card}>
      <View style={styles.header}>
        <View style={[styles.iconBox, meta.tone === 'warn' && styles.iconBoxWarn]}>
          <MaterialIcons name={localDraftOnly ? 'edit-note' : meta.icon} size={20} color={iconColor} accessible={false} />
        </View>
        <View style={styles.titleWrap}>
          <Text style={styles.title} accessibilityRole="header">
            {localDraftOnly ? 'Lưu nháp trên máy' : 'Dữ liệu offline'}
          </Text>
          {signingUnavailable && !localDraftOnly ? <Text style={styles.description}>{unavailableNote}</Text> : null}
          {!noticeSummary && !signingUnavailable ? <View style={[styles.badge, badgeStyle]}>
            <Text style={[styles.badgeText, badgeTextStyle]}>{meta.label}</Text>
          </View> : null}
        </View>
      </View>
      {localDraftOnly ? (
        <View style={styles.capabilityList}>
          <View style={styles.capabilityRow}>
            <MaterialIcons name="check-circle-outline" size={16} color={colors.success} accessible={false} />
            <Text style={styles.capabilityAvailable}>Lưu nháp số đo và ảnh trên máy.</Text>
          </View>
          <View style={styles.capabilityRow}>
            <MaterialIcons name="cloud-off" size={16} color={colors.secondary} accessible={false} />
            <Text style={styles.capabilityUnavailable}>
              {reason === 'NATIVE_ACCEPTANCE_PENDING'
                ? 'Chưa hỗ trợ ký offline · Cần kết nối mạng để gửi hồ sơ.'
                : `${unavailableNote} Cần kết nối mạng để gửi hồ sơ.`}
            </Text>
          </View>
        </View>
      ) : null}
      {noticeSummary ? <CrewOfflineNotice title={noticeTitle}
        summary={noticeSummary}
        tone={inspectionFailed || errorState?.status === 'ERROR' ? 'error' : 'info'} /> : null}
      <View style={styles.footer}>
        {persistedStatus === 'UNAVAILABLE' && onOpenLocalDraft && !inspectionFailed ?
          <Button appearance="warm" title="Mở hồ sơ để lưu nháp" variant="primary" disabled={busy || checking} onPress={() => {if (!busy && !checking && sameQueueIdentity(identity)) onOpenLocalDraft();}} /> :
          <Button appearance="warm" style={styles.action} pressedStyle={styles.actionPressed} title={meta.cta} variant="secondary" disabled={disabled} loading={busy || checking} onPress={() => void onPressCta()} />}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, gap: spacing.md, marginBottom: spacing.md, padding: spacing.md },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  iconBox: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  iconBoxWarn: { backgroundColor: colors.surfaceWarm },
  titleWrap: { flex: 1, minWidth: 0, gap: spacing.xs },
  title: { ...typography.titleMd, color: colors.secondary },
  description: { ...typography.bodyMd, color: colors.secondary },
  capabilityList: { gap: spacing.xs },
  capabilityRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs },
  capabilityAvailable: { ...typography.bodyMd, color: colors.neutral, flex: 1 },
  capabilityUnavailable: { ...typography.caption, color: colors.secondary, flex: 1 },
  badge: { alignSelf: 'flex-start', paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.full },
  badgeReady: { backgroundColor: '#E8F5E9' },
  badgeWarn: { backgroundColor: colors.surfaceWarm, borderWidth: 1, borderColor: colors.border },
  badgeNeutral: { backgroundColor: colors.background },
  badgeText: { ...typography.labelSm },
  badgeTextReady: { color: colors.success },
  badgeTextWarn: { color: '#8A6D14' },
  badgeTextNeutral: { color: colors.secondary },
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  action: { width: '100%', borderColor: colors.brandGold, backgroundColor: colors.surfaceAlt },
  actionPressed: { backgroundColor: colors.border },
});
