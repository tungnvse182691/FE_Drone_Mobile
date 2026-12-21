import { useOperatorReadScope } from '../../src/hooks/useOperatorReadScope';
import { readOperatorSnapshot, operatorCachedNotice } from '../../src/api/operatorOfflineCache';
import { useAuthStore } from '../../src/store/auth';
import React, { useCallback, useRef, useState } from 'react';
import { ImageBackground, ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { Card } from '../../src/components/Card';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { Button } from '../../src/components/Button';
import { EmptyState } from '../../src/components/EmptyState';
import { DRONE_REQUEST_DECLINE, DRONE_WORK_PACKAGE, DRONE_UPLOAD, DRONE_HOME } from '../../src/constants/routes';
import { operatorAppearance } from '../../src/components/drone/appearance';
import { warmColors as colors, radius, spacing, warmTypography as typography, reporterTerrain } from '../../src/design-tokens';
import {
  getOperatorSurveyTaskDetailReal,
  getOperatorWorkPackageReal,
  type SurveyTaskV2ResponseDto,
  type SurveyTaskWorkPackageDto,
} from '../../src/api/droneApi';
import {
  formatOperatorTaskDeadline,
  operatorTaskDisplayCode,
  operatorTaskSegmentCount,
  operatorTaskStatusLabel,
  operatorTaskTargetBand,
  operatorSurveyTypeLabel,
  operatorTaskCanRespond,
} from '../../src/api/operator-task-view';
import { messageFor } from '../../src/api/errorCatalog';
import { parseProblemDetails } from '../../src/api/problemDetails';
import { DroneTaskCommandPanel } from '../../src/components/drone/DroneTaskCommandPanel';
import { OperatorSubmittedVideos } from '../../src/components/drone/OperatorSubmittedVideos';

const ACCESS_POINT_SOURCE_LABEL: Record<string, string> = {
  PLANNED_RENDEZVOUS: 'Theo kế hoạch',
  MANUAL: 'Điểm tiếp cận do quản lý cung cấp',
  SURVEY: 'Theo khảo sát',
  EXIF: 'Theo thông tin ảnh',
  DERIVED: 'Theo dữ liệu tính toán',
};

function formatCoordinates(longitude: number, latitude: number): string {
  return `${Math.abs(latitude).toFixed(6)}°${latitude < 0 ? 'N' : 'B'}, ${Math.abs(longitude).toFixed(6)}°${longitude < 0 ? 'T' : 'Đ'}`;
}

function operatorErrorMessage(error: unknown): string {
  const response = (error as { response?: { status?: number; data?: unknown } }).response;
  const code = parseProblemDetails(response?.data).code;
  if (code) {
    return messageFor(code);
  }
  return 'Không đọc được nhiệm vụ. Vui lòng thử lại.';
}

export default function DroneRequestDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ code?: string; taskId?: string }>();
  const target = params.taskId || params.code || '';
  const scope = useOperatorReadScope(target);
  const [dataScope, setDataScope] = useState<string | null>(null);

  const [task, setTask] = useState<SurveyTaskV2ResponseDto | null>(null);
  const [workPackage, setWorkPackage] = useState<SurveyTaskWorkPackageDto | null>(null);
  const [etag, setEtag] = useState<string | null>(null);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [workCachedAt, setWorkCachedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [workError, setWorkError] = useState<string | null>(null);
  const [workLoading, setWorkLoading] = useState(false);
  const loadSerial = useRef(0);
  const workSerial = useRef(0);
  const loadWorkPackage = useCallback(async () => {
    const isCurrent = scope.capture(), request = ++workSerial.current;
    if (!isCurrent()) return;
    setWorkLoading(true); setWorkError(null); setWorkPackage(null); setWorkCachedAt(null);
    try {
      const work = await readOperatorSnapshot(`work:${target}`, () => getOperatorWorkPackageReal(target));
      if (isCurrent() && request === workSerial.current) { setWorkPackage(work.data); setWorkCachedAt(work.cachedAt); }
    } catch (error) {
      if (!isCurrent() || request !== workSerial.current) return;
      const status = (error as {response?: {status?: number}}).response?.status;
      setWorkError(status === 401 ? 'Phiên hết hạn. Vui lòng đăng nhập lại.' :
        status === 403 ? 'Bạn không có quyền đọc gói công việc này.' :
        status === 404 ? 'Không tìm thấy gói công việc.' : 'Chưa đọc được gói công việc. Kiểm tra kết nối và thử lại.');
    } finally { if (isCurrent() && request === workSerial.current) setWorkLoading(false); }
  }, [target, scope.key, scope.capture]);

  const loadTask = useCallback(async () => {
    const currentScope = scope.capture(), request = ++loadSerial.current;
    const isCurrent = () => currentScope() && request === loadSerial.current;
    if (!isCurrent()) return;
    setDataScope(scope.key);
    setWorkPackage(null);
    setTask(null);
    setEtag(null); setCachedAt(null);
    setLoading(true);
    setLoadError(null);
    try {
      const detail = await readOperatorSnapshot(`task:${target}`, () => getOperatorSurveyTaskDetailReal(target));
      if (!isCurrent()) return;
      setTask(detail.data);
      setEtag(detail.etag);
      setCachedAt(detail.cachedAt);
      await loadWorkPackage();
    } catch (error) {
      if (!isCurrent()) return;
      setLoadError(operatorErrorMessage(error));
      setTask(null);
      setEtag(null);
      setWorkPackage(null);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [target, scope.key, scope.capture, loadWorkPackage]);

  useFocusEffect(useCallback(() => {
    void loadTask();
    return () => { loadSerial.current++; workSerial.current++; };
  }, [loadTask]));

  const displayCode = dataScope === scope.key && scope.key && task ? operatorTaskDisplayCode(task.id, params.code) : 'Nhiệm vụ';
  const canOpenDecline = !!scope.key && dataScope === scope.key && !loading && !!task &&
    task.id === target && task.operatorId === useAuthStore.getState().user?.id &&
    !!task.version && etag === `"${task.version}"` && operatorTaskCanRespond(task.status);
  const point = workPackage?.accessPoint?.point;
  const accessPoint = point && Number.isFinite(point.latitude) && Math.abs(point.latitude) <= 90 && Number.isFinite(point.longitude) && Math.abs(point.longitude) <= 180 ? workPackage!.accessPoint : null;

  const handleOpenGoogleMaps = () => {
    if (!scope.capture()() || !accessPoint) {
      return;
    }
    // US-40, BR-38: Dẫn đường WGS84 tới Điểm tiếp cận cất/hạ cánh (Access Point)
    const url = `https://www.google.com/maps/dir/?api=1&destination=${accessPoint.point.latitude},${accessPoint.point.longitude}`;
    Linking.openURL(url).catch(() => { if (scope.capture()()) setAcceptError('Không mở được ứng dụng bản đồ.'); });
  };

/**
 * Từ chối nhiệm vụ được tách sang màn O-04 (`request-decline`) để gọi đúng contract
 * lệnh từ chối (API-230) với Idempotency-Key + If-Match. Màn này chỉ còn điều hướng.
 */
  const handleOpenDecline = () => {
    if (!scope.capture()() || !canOpenDecline || !task) {
      return;
    }
    router.push(`${DRONE_REQUEST_DECLINE}?taskId=${encodeURIComponent(task.id)}`);
  };

  const handleOpenWorkPackage = () => {
    if (!scope.capture()() || dataScope !== scope.key || !task) {
      return;
    }
    router.push(`${DRONE_WORK_PACKAGE}?taskId=${encodeURIComponent(task.id)}`);
  };

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(drone)/home');
    }
  };

  const [technical, setTechnical] = useState(false);
  const [fullTechnicalId, setFullTechnicalId] = useState(false);
  const [commandsExpanded, setCommandsExpanded] = useState(false);

  const status = task?.status?.replace(/_/g, '').toUpperCase() ?? '';
  const active = ['ACCEPTED', 'INPROGRESS'].includes(status);
  const renderBody = () => {
    if (!scope.key || dataScope !== scope.key || loading) {
      return (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.primary} />
          <Text style={[typography.caption, styles.loadingText]}>Đang đọc nhiệm vụ khảo sát…</Text>
        </View>
      );
    }

    if (loadError || !task) {
      return (
        <EmptyState
          icon="error-outline"
          title="Không đọc được nhiệm vụ"
          message={loadError ?? 'Vui lòng thử lại.'}
          actionLabel="Tải lại"
          onAction={() => void loadTask()}
        />
      );
    }

    const attention = ['NEWASSIGNED', 'REASSIGNED', 'SUPPLEMENTREQUIRED'].includes(status);
    const warning = attention || status === 'POSTPONED';
    const failure = ['REJECTED', 'CANCELLED'].includes(status);
    const positive = active || status === 'COMPLETED' || status === 'SUBMITTED';
    const semantic = warning ? colors.primaryDark : positive ? '#216C50' : failure ? colors.error : colors.secondary;
    const pastel = warning ? colors.accentSubtle : positive ? '#E5F4EB' : failure ? '#FDECEC' : colors.surfaceAlt;
    const segments = operatorTaskSegmentCount(task);
    return (
      <>
        {cachedAt || workCachedAt ? <Card style={styles.scopeCard}><Text style={typography.bodyMd}>{operatorCachedNotice(cachedAt ?? workCachedAt)}</Text></Card> : null}
        <ImageBackground source={require('../../assets/drone/terrain-hero.jpg')} style={styles.heroCard}>
          <View style={styles.scrim} />
          <View style={styles.headerTitleRow}>
            <Text style={styles.codeLabel}>Mã {displayCode}</Text>
            <View style={[styles.statusChip, { backgroundColor: pastel }]}>
              <MaterialIcons name={failure || warning ? 'error-outline' : positive ? 'check-circle' : 'schedule'} size={16} color={semantic} />
              <Text style={[typography.labelSm, { color: semantic, flexShrink: 1 }]}>{operatorTaskStatusLabel(task.status)}</Text>
            </View>
          </View>
          <View>
            <Text style={styles.heroTitle}>{operatorSurveyTypeLabel(task.surveyType)}</Text>
            {task.projectName?.trim() ? <Text style={styles.projectName}>Dự án: {task.projectName}</Text> : null}
          </View>
          <View style={styles.deadlineRow}>
            <MaterialIcons name="schedule" size={16} color={reporterTerrain.onHeader} />
            <Text style={styles.deadline}>Hạn nộp: <Text style={styles.medium}>{formatOperatorTaskDeadline(task.dueAt === undefined ? workPackage?.dueAt : task.dueAt) ?? 'Chưa đặt hạn'}</Text></Text>
          </View>
        </ImageBackground>
        {canOpenDecline && scope.key && target ? <>
            <DroneTaskCommandPanel key={scope.key} taskId={target} presentation="premium" operation="accept"
              onResolved={() => void loadTask()}
              collapsed={!canOpenDecline && !commandsExpanded} onExpand={() => setCommandsExpanded(true)} >
              {canOpenDecline ? <Pressable style={styles.rejectButton} onPress={handleOpenDecline} accessibilityRole="button" accessibilityLabel="Từ chối nhiệm vụ">
                <MaterialIcons name="cancel" size={18} color={colors.secondary} />
                <Text style={[typography.labelLg, styles.rejectButtonText]}>Từ chối nhiệm vụ</Text>
              </Pressable> : null}
            </DroneTaskCommandPanel>
        </> : null}

        {status === 'SUPPLEMENTREQUIRED' && !task.supplementTaskId ? <Card style={styles.scopeCard}>
          <Text style={styles.linkTitle}>Kiểm tra nhiệm vụ bổ sung trong danh sách được giao.</Text>
        </Card> : null}
        <Card style={styles.actionContainer}>
          {workLoading || workError || workPackage?.accessPoint != null ? <View style={styles.accessRow}>
            {workLoading ? <Text style={styles.loadingText}>Đang đọc gói công việc…</Text> : workError ? <View>
              <Text accessibilityRole="alert">{workError}</Text>
              <Button appearance="warm" title="Thử lại gói công việc" variant="secondary" onPress={() => void loadWorkPackage()} />
            </View> : accessPoint ? <AnimatedPressable
                android_ripple={{ color: operatorAppearance.pressed }} style={styles.accessLink}
                onPress={handleOpenGoogleMaps} accessibilityRole="button" accessibilityLabel="Dẫn đường bằng Google Maps đến điểm tiếp cận">
              <View style={styles.locationIcon}><MaterialIcons name="near-me" size={22} color={colors.primaryDark} /></View>
              <View style={styles.grow}>
                <Text style={styles.linkTitle}>Điểm tiếp cận</Text>
                <Text style={styles.linkDescription}>Dẫn đường bằng Google Maps</Text>
              </View>
              <MaterialIcons name="open-in-new" size={20} color={colors.secondary} />
            </AnimatedPressable> : <Text accessibilityRole="alert" style={styles.loadingText}>Tọa độ điểm tiếp cận không hợp lệ. Vui lòng liên hệ quản lý.</Text>}
          </View> : null}
          <Button appearance="warm" variant="text" title="Bản đồ và gói công việc" onPress={handleOpenWorkPackage} style={styles.workPackageButton}>
            <View style={styles.mapIcon}><MaterialIcons name="map" size={22} color="#216C50" /></View>
            <View style={styles.grow}>
              <Text style={styles.linkTitle}>Bản đồ và gói công việc</Text>
              <Text style={styles.linkDescription}>{operatorTaskTargetBand(task)} · {segments} phân đoạn</Text>
            </View>
            <MaterialIcons name="chevron-right" size={22} color={colors.secondary} />
          </Button>
          {!cachedAt ? <OperatorSubmittedVideos taskId={task.id} projectId={task.projectId} compact
            projectName={task.projectName} displayCode={displayCode} onHome={() => router.replace(DRONE_HOME)} /> : null}
        </Card>
        <Card style={styles.technicalCard}>
          <AnimatedPressable android_ripple={{ color: operatorAppearance.pressed }} accessibilityRole="button" accessibilityLabel="Thông tin kỹ thuật" accessibilityState={{ expanded: technical }} onPress={() => setTechnical(value => !value)} style={styles.technicalToggle}>
            <MaterialIcons name="info-outline" size={18} color={colors.secondary} />
            <Text style={styles.disclosureLabel}>Thông tin kỹ thuật</Text>
            <MaterialIcons name={technical ? 'expand-less' : 'expand-more'} size={20} color={colors.secondary} />
          </AnimatedPressable>
          {technical ? <View style={styles.techDetailBox}>
            {accessPoint && !workError && !workLoading ? <View style={{gap:4}}>
              <Text style={styles.linkDescription}>Điểm tiếp cận · WGS84</Text>
              <Text selectable style={styles.linkTitle}>{formatCoordinates(accessPoint.point.longitude, accessPoint.point.latitude)}</Text>
              <Text style={styles.linkDescription}>{ACCESS_POINT_SOURCE_LABEL[accessPoint.source] ?? 'Theo dữ liệu máy chủ'}</Text>
            </View> : null}
            <View style={styles.techRow}>
              <Text style={styles.techLabel}>Mã máy chủ</Text>
              <Text selectable={fullTechnicalId} style={styles.techValue}>{fullTechnicalId || task.id.length <= 20 ? task.id : `${task.id.slice(0, 8)}…${task.id.slice(-8)}`}</Text>
            </View>
            <AnimatedPressable accessibilityRole="button" accessibilityLabel={fullTechnicalId ? 'Thu gọn mã máy chủ' : 'Xem mã máy chủ đầy đủ'}
              accessibilityState={{ expanded: fullTechnicalId }} onPress={() => setFullTechnicalId(value => !value)}
              android_ripple={{ color: operatorAppearance.pressed }} pressedScale={0.995} style={styles.techIdToggle}>
              <Text style={styles.techLink}>{fullTechnicalId ? 'Thu gọn mã' : 'Xem mã đầy đủ'}</Text>
            </AnimatedPressable>
            {fullTechnicalId ? <Text style={styles.techNote}>Nhấn giữ mã đầy đủ để chọn và sao chép.</Text> : null}
            <View style={styles.techVersions}>
              <View style={styles.techRow}>
                <Text style={styles.techLabel}>Phiên bản nhiệm vụ</Text>
                <Text selectable style={styles.techValue}>{task.version}</Text>
              </View>
              <View style={styles.techRow}>
                <Text style={styles.techLabel}>Phiên bản phạm vi</Text>
                <Text selectable style={styles.techValue}>{workPackage?.scopeVersion ?? 'Chưa có dữ liệu'}</Text>
              </View>
            </View>
            <Text style={styles.techNote}>Phạm vi được ghim theo nhiệm vụ; xem các phân đoạn ở Gói công việc.</Text>
          </View> : null}
          {!canOpenDecline ? <View style={styles.divider} /> : null}
          {!canOpenDecline && scope.key && target ? <DroneTaskCommandPanel key={scope.key} taskId={target} presentation="premium" operation="accept"
            onResolved={() => void loadTask()} collapsed={!commandsExpanded} onExpand={() => setCommandsExpanded(true)} /> : null}
            {!canOpenDecline ? <AnimatedPressable android_ripple={{ color: operatorAppearance.pressed }} accessibilityRole="button" accessibilityLabel="Lệnh và đối soát" accessibilityState={{ expanded: commandsExpanded }} onPress={() => setCommandsExpanded(value => !value)} style={styles.technicalToggle}>
              <MaterialIcons name="history" size={20} color={colors.secondary} />
              <Text style={styles.disclosureLabel}>Lệnh và đối soát trên thiết bị</Text>
              <MaterialIcons name={commandsExpanded ? 'expand-less' : 'expand-more'} size={20} color={colors.secondary} />
            </AnimatedPressable> : null}
        </Card>
      </>
    );
  };

  return (
    <SafeAreaScreen appearance="operator"
      contentContainerStyle={styles.screen}
      header={
        <View style={styles.topBar}>
          <Pressable
            style={styles.circleIconButton}
            onPress={handleBack}
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
          >
            <MaterialIcons name="arrow-back" size={20} color={reporterTerrain.onHeader} />
          </Pressable>

          <View style={styles.topBarCenter}>
            <Text style={styles.topBarTitle}>Chi tiết nhiệm vụ</Text>
            <Text style={styles.subtitle}>Phi công hiện trường</Text>
          </View>

          <Pressable style={styles.circleIconButton} accessibilityRole="button" accessibilityLabel="Làm mới chi tiết nhiệm vụ"
            disabled={loading} accessibilityState={{ busy: loading, disabled: loading }} onPress={() => void loadTask()}>
            {loading ? <ActivityIndicator size="small" color={reporterTerrain.onHeader} /> : <MaterialIcons name="refresh" size={22} color={reporterTerrain.onHeader} />}
          </Pressable>
        </View>
      }
    >
      <ScrollView style={styles.grow} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {renderBody()}
        {scope.key && target && (!task || loadError) ? <>
          <DroneTaskCommandPanel key={scope.key} taskId={target} presentation="premium" operation="accept"
            onResolved={() => void loadTask()}
            collapsed={!canOpenDecline && !commandsExpanded} onExpand={() => setCommandsExpanded(true)} >
            {canOpenDecline ? <Pressable style={styles.rejectButton} onPress={handleOpenDecline} accessibilityRole="button" accessibilityLabel="Từ chối nhiệm vụ">
              <MaterialIcons name="cancel" size={18} color={colors.secondary} />
              <Text style={[typography.labelLg, styles.rejectButtonText]}>Từ chối nhiệm vụ</Text>
            </Pressable> : null}
          </DroneTaskCommandPanel>
          {!canOpenDecline ? <Pressable accessibilityRole="button" accessibilityLabel="Lệnh và đối soát" accessibilityState={{ expanded: commandsExpanded }} onPress={() => setCommandsExpanded(value => !value)} style={styles.technicalToggle}>
            <MaterialIcons name="history" size={20} color={colors.secondary} />
            <Text style={styles.disclosureLabel}>Lệnh và đối soát trên thiết bị</Text>
            <MaterialIcons name={commandsExpanded ? 'expand-less' : 'expand-more'} size={20} color={colors.secondary} />
          </Pressable> : null}
        </> : null}
        {acceptError ? <Text accessibilityRole="alert">{acceptError}</Text> : null}
      </ScrollView>
      {scope.key && dataScope === scope.key && !loading && !loadError && task?.supplementTaskId && status === 'SUPPLEMENTREQUIRED' ? <View style={styles.footer}>
        <Button appearance="warm" variant="primary" title="Mở nhiệm vụ bổ sung" style={styles.submit} onPress={() => {
          if (scope.capture()() && task.supplementTaskId) router.push({ pathname: '/(drone)/request-detail', params: { taskId: task.supplementTaskId } });
        }}>
          <Text style={styles.actionButtonText}>Mở nhiệm vụ bổ sung</Text>
          <MaterialIcons name="arrow-forward" size={20} color={colors.onPrimary} />
        </Button>
      </View> : null}
      {scope.key && dataScope === scope.key && !loading && !loadError && task && active ? <View style={styles.footer}>
        <Button appearance="warm" variant="primary" title="Gửi dữ liệu khảo sát" style={styles.submit} onPress={() => {
          if (scope.capture()()) router.push({pathname:DRONE_UPLOAD,params:{taskId:task.id,projectId:task.projectId}});
        }}>
          <MaterialIcons name="cloud-upload" size={22} color={colors.onPrimary} />
          <Text style={styles.actionButtonText}>Gửi dữ liệu khảo sát</Text>
          <MaterialIcons name="arrow-forward" size={20} color={colors.onPrimary} />
        </Button>
      </View> : null}
    </SafeAreaScreen>
  );
}


const styles = StyleSheet.create({
  screen: { flex: 1, padding: 0 },
  grow: { flex: 1, minWidth: 0 },
  content: { padding: spacing.screenMargin },
  deadlineRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  deadline: { ...typography.bodyMd, fontSize: 13, color: reporterTerrain.onHeader, flexShrink: 1 },
  disclosureLabel: { ...typography.bodyMd, color: colors.secondary, flex: 1, lineHeight: 21 },
  loading: { alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.xl, gap: spacing.sm },
  loadingText: { color: colors.secondary },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 9, backgroundColor: reporterTerrain.header },
  circleIconButton: { width: 48, height: 48, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  topBarCenter: { flex: 1, minWidth: 0 },
  topBarTitle: { ...typography.titleLg, fontSize: 19, color: reporterTerrain.onHeader },
  subtitle: { ...typography.caption, color: reporterTerrain.onHeaderMuted },
  heroCard: { borderRadius: 18, overflow: 'hidden', backgroundColor: reporterTerrain.header, marginBottom: 12, padding: 16, minHeight: 145, gap: 10, justifyContent: 'space-between' },
  scrim: { position: 'absolute', inset: 0, backgroundColor: 'rgba(34,19,13,0.50)' },
  headerTitleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  statusChip: { flexDirection: 'row', alignItems: 'center', maxWidth: '100%', gap: 5, borderRadius: radius.full, paddingHorizontal: 10, paddingVertical: 5 },
  projectName: { ...typography.bodyMd, fontSize: 13, color: reporterTerrain.onHeader },
  medium: { fontFamily: 'Roboto-Bold' },
  heroTitle: { ...typography.titleLg, color: reporterTerrain.onHeader },
  codeLabel: { ...typography.labelSm, color: reporterTerrain.onHeader, fontVariant: ['tabular-nums'], backgroundColor: reporterTerrain.header, borderRadius: radius.full, paddingHorizontal: 10, paddingVertical: 5, overflow: 'hidden' },
  scopeCard: { ...operatorAppearance.card, borderRadius: 16, borderColor: colors.border, marginBottom: 12 },
  accessRow: { borderBottomWidth: 1, borderBottomColor: colors.border, paddingHorizontal: 14, paddingVertical: 10 },
  accessLink: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12 },
  locationIcon: { width: 42, height: 42, borderRadius: 13, backgroundColor: colors.accentSubtle, alignItems: 'center', justifyContent: 'center' },
  technicalCard: { ...operatorAppearance.card, borderRadius: 16, borderColor: colors.border, marginBottom: 12, paddingVertical: 4 },
  techDetailBox: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 16, paddingBottom: 16, marginTop: 4, gap: 12 },
  techRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 12, rowGap: 4 },
  techLabel: { ...typography.caption, color: colors.secondary, lineHeight: 20, flexBasis: 124, flexGrow: 1 },
  techValue: { ...typography.bodyMd, color: colors.neutral, lineHeight: 22, flexBasis: 156, flexGrow: 1, flexShrink: 1, fontVariant: ['tabular-nums'] },
  techVersions: { backgroundColor: colors.shell, borderRadius: 10, padding: 12, gap: 12 },
  techIdToggle: { minHeight: 48, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 8, overflow: 'hidden' },
  techLink: { ...typography.bodyMd, fontFamily: 'Roboto-Medium', color: colors.neutral, lineHeight: 22 },
  techNote: { ...typography.caption, color: colors.secondary, lineHeight: 20 },
  divider: { borderTopWidth: 1, borderTopColor: colors.divider },
  technicalToggle: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  actionContainer: { ...operatorAppearance.card, borderRadius: 18, padding: 0, overflow: 'hidden', marginBottom: 12 },
  workPackageButton: { minHeight: 72, flexDirection: 'row', gap: 12, paddingHorizontal: 14 },
  mapIcon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: '#E5F4EB' },
  linkTitle: { ...typography.titleMd, fontSize: 15, color: colors.neutral },
  linkDescription: { ...typography.bodyMd, fontSize: 13, color: colors.secondary },
  footer: { backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border, paddingHorizontal: 16, paddingVertical: 12 },
  submit: { minHeight: 50, flexDirection: 'row', borderRadius: 12, gap: 9 },
  actionButtonText: { ...typography.titleMd, color: colors.onPrimary, flexShrink: 1, textAlign: 'center' },
  rejectButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 8, backgroundColor: colors.surface },
  rejectButtonText: { color: colors.neutral, textAlign: 'center', lineHeight: 21, flexShrink: 1 },
});
