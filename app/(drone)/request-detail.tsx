import { useOperatorReadScope } from '../../src/hooks/useOperatorReadScope';
import { readOperatorSnapshot, operatorCachedNotice } from '../../src/api/operatorOfflineCache';
import { useAuthStore } from '../../src/store/auth';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ImageBackground, ActivityIndicator, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { Card } from '../../src/components/Card';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { Button } from '../../src/components/Button';
import { EmptyState } from '../../src/components/EmptyState';
import { RoadGuardMapLibre } from '../../src/components/map/RoadGuardMapLibre';
import { DRONE_REQUEST_DECLINE, DRONE_WORK_PACKAGE, DRONE_UPLOAD, DRONE_SURVEY_MAP } from '../../src/constants/routes';
import {
  classifyDroneB6WriteError,
  getDroneMissionCoverageM19,
  getDroneMissionDetailM16,
  listEligibleDronesM32,
  respondToDroneMissionM17,
  type DroneMissionCoverageM19,
  type DroneMissionDetailM16,
  type EligibleDroneM32,
} from '../../src/api/droneB6Api';
import {
  buildDroneMapFallbackSummary,
  buildDroneTwoEdgeGeometry,
  buildLegNavigationTarget,
} from '../../src/api/droneB6Geometry';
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

function operatorErrorMessage(error: unknown): string {
  const response = (error as { response?: { status?: number; data?: unknown } }).response;
  const code = parseProblemDetails(response?.data).code;
  if (code) {
    return messageFor(code);
  }
  const parsed = parseProblemDetails(response?.data);
  return 'Không đọc được nhiệm vụ. Vui lòng thử lại.';
}

function b6MissionStateLabel(state: string): string {
  const key = state?.toUpperCase();
  if (key === 'OFFERED' || key === 'ASSIGNED' || key === 'REASSIGNED') return 'Chờ tiếp nhận';
  if (key === 'IN_PROGRESS' || key === 'ACCEPTED') return 'Đang thực hiện';
  if (key === 'NEEDS_SUPPLEMENT' || key === 'SUPPLEMENT_REQUIRED') return 'Cần bổ sung';
  if (key === 'COMPLETED') return 'Hoàn tất';
  if (key === 'DECLINED') return 'Đã từ chối';
  if (key === 'CANCELLED') return 'Đã hủy';
  return 'Đang cập nhật';
}

function b6ClipStateLabel(state: string | undefined): string {
  const key = state?.toUpperCase();
  if (key === 'VERIFIED' || key === 'ACCEPTED' || key === 'PASSED') return 'Đạt độ phủ';
  if (key === 'CHECKING' || key === 'PENDING') return 'Đang kiểm tra';
  if (key === 'NEEDS_SUPPLEMENT' || key === 'REJECTED' || key === 'FAILED') return 'Cần bổ sung';
  return 'Chưa có clip';
}

function b6SupplementLabel(action: string): string {
  if (action === 'REPLACE_TELEMETRY') return 'Thay dữ liệu đo bay';
  if (action === 'REPLACE_VIDEO') return 'Thay video chặng';
  if (action === 'PARTIAL_REFILM') return 'Quay bổ sung đoạn thiếu';
  return 'Bổ sung dữ liệu';
}

function formatOptionalDateTime(iso: string | null | undefined, emptyText: string): string {
  if (!iso) return emptyText;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return emptyText;
  return `${parsed.toLocaleDateString('vi-VN')} ${parsed.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`;
}

export default function DroneRequestDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    code?: string;
    taskId?: string;
    projectId?: string;
    missionId?: string;
    mode?: string;
  }>();
  const isB6Mode = Boolean(params.projectId && params.missionId);
  const missingB6Identity =
    !isB6Mode && (params.mode === 'b6' || Boolean(params.missionId) || (Boolean(params.projectId) && !params.taskId && !params.code));
  const b6ProjectId = params.projectId ?? '';
  const b6MissionId = params.missionId ?? '';

  // B6 mission state (only active when isB6Mode is true)
  const b6Scope = useOperatorReadScope(isB6Mode ? `b6:${b6ProjectId}:${b6MissionId}` : '');
  const [b6Mission, setB6Mission] = useState<DroneMissionDetailM16 | null>(null);
  const [b6Etag, setB6Etag] = useState<string>('');
  const [b6Coverage, setB6Coverage] = useState<DroneMissionCoverageM19 | null>(null);
  const [b6Drones, setB6Drones] = useState<EligibleDroneM32[]>([]);
  const [b6SelectedDroneId, setB6SelectedDroneId] = useState<string | null>(null);
  const [b6SelectedLegId, setB6SelectedLegId] = useState<string | null>(null);
  const [b6DeclineReason, setB6DeclineReason] = useState('');
  const [b6Loading, setB6Loading] = useState(false);
  const [b6Error, setB6Error] = useState<string | null>(null);
  const [b6ActionError, setB6ActionError] = useState<string | null>(null);
  const [b6ActionNotice, setB6ActionNotice] = useState<string | null>(null);
  const [b6Submitting, setB6Submitting] = useState(false);
  const b6SubmittingLock = useRef(false);
  const b6AcceptIdemKey = useRef<string | null>(null);
  const b6DeclineIdemKey = useRef<string | null>(null);
  const b6Serial = useRef(0);

  const loadB6Mission = useCallback(async () => {
    if (!isB6Mode || !b6ProjectId || !b6MissionId) return;
    const isCurrent = b6Scope.capture();
    const request = ++b6Serial.current;
    if (!isCurrent()) return;
    setB6Loading(true);
    setB6Error(null);
    try {
      const detail = await getDroneMissionDetailM16(b6ProjectId, b6MissionId);
      if (!isCurrent() || request !== b6Serial.current) return;
      setB6Mission(detail.data);
      setB6Etag(detail.etag);
      setB6SelectedLegId((prev) =>
        prev && detail.data.legs.some((l) => l.legId === prev)
          ? prev
          : (detail.data.legs[0]?.legId ?? null),
      );
      if (['OFFERED', 'ASSIGNED', 'REASSIGNED'].includes(detail.data.state?.toUpperCase())) {
        try {
          const eligible = await listEligibleDronesM32(b6ProjectId, b6MissionId);
          if (isCurrent() && request === b6Serial.current) {
            setB6Drones(eligible.items);
          }
        } catch {
          if (isCurrent() && request === b6Serial.current) setB6Drones([]);
        }
      }
      try {
        const cov = await getDroneMissionCoverageM19(b6ProjectId, b6MissionId);
        if (isCurrent() && request === b6Serial.current) setB6Coverage(cov);
      } catch {
        if (isCurrent() && request === b6Serial.current) setB6Coverage(null);
      }
    } catch {
      if (!isCurrent() || request !== b6Serial.current) return;
      setB6Mission(null);
      setB6Error('Không tải được chi tiết chuyến bay. Vui lòng thử lại.');
    } finally {
      if (isCurrent() && request === b6Serial.current) setB6Loading(false);
    }
  }, [isB6Mode, b6ProjectId, b6MissionId, b6Scope.capture]);

  useEffect(() => {
    if (!isB6Mode) return;
    void loadB6Mission();
    return () => {
      b6Serial.current++;
    };
  }, [isB6Mode, loadB6Mission]);

  const handleB6Respond = async (decision: 'ACCEPT' | 'DECLINE') => {
    if (b6SubmittingLock.current || !b6Mission) return;
    if (decision === 'ACCEPT' && !b6SelectedDroneId) {
      setB6ActionError('Vui lòng chọn máy bay hợp lệ trước khi nhận chuyến bay.');
      return;
    }
    if (decision === 'DECLINE' && !b6DeclineReason.trim()) {
      setB6ActionError('Vui lòng nhập lý do từ chối chuyến bay.');
      return;
    }
    b6SubmittingLock.current = true;
    setB6Submitting(true);
    setB6ActionError(null);
    setB6ActionNotice(null);
    const keyRef = decision === 'ACCEPT' ? b6AcceptIdemKey : b6DeclineIdemKey;
    if (!keyRef.current) {
      keyRef.current = `b6-m17-${decision.toLowerCase()}-${b6MissionId}-${Date.now()}`;
    }
    try {
      const res = await respondToDroneMissionM17(b6ProjectId, b6MissionId, {
        decision,
        droneId: decision === 'ACCEPT' ? b6SelectedDroneId : null,
        reason: decision === 'DECLINE' ? b6DeclineReason.trim() : null,
        ifMatch: b6Etag || `"${b6Mission.version}"`,
        idempotencyKey: keyRef.current,
      });
      keyRef.current = null;
      setB6Etag(res.etag);
      setB6ActionNotice(decision === 'ACCEPT' ? 'Đã nhận chuyến bay.' : 'Đã từ chối chuyến bay.');
      await loadB6Mission();
    } catch (err) {
      const classified = classifyDroneB6WriteError(err);
      setB6ActionError(classified.message);
      if (classified.kind !== 'UNKNOWN_OUTCOME') {
        keyRef.current = null;
      }
    } finally {
      b6SubmittingLock.current = false;
      setB6Submitting(false);
    }
  };

  // Legacy survey-task state (skipped when in B6 mode or missing B6 identity)
  const target = isB6Mode || missingB6Identity ? '' : (params.taskId || params.code || '');
  const scope = useOperatorReadScope(target);
  const [dataScope, setDataScope] = useState<string | null>(null);

  const [task, setTask] = useState<SurveyTaskV2ResponseDto | null>(null);
  const [workPackage, setWorkPackage] = useState<SurveyTaskWorkPackageDto | null>(null);
  const [etag, setEtag] = useState<string | null>(null);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [workCachedAt, setWorkCachedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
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
    if (isB6Mode || missingB6Identity) return () => { loadSerial.current++; workSerial.current++; };
    void loadTask();
    return () => { loadSerial.current++; workSerial.current++; };
  }, [loadTask, isB6Mode, missingB6Identity]));

  const displayCode = dataScope === scope.key && scope.key && task ? operatorTaskDisplayCode(task.id, params.code) : 'Nhiệm vụ';
  const canOpenDecline = !!scope.key && dataScope === scope.key && !loading && !!task &&
    task.id === target && task.operatorId === useAuthStore.getState().user?.id &&
    !!task.version && etag === `"${task.version}"` && operatorTaskCanRespond(task.status);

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

    const status = task.status?.replace(/_/g, '').toUpperCase();
    const attention = ['NEWASSIGNED', 'REASSIGNED', 'SUPPLEMENTREQUIRED'].includes(status);
    const warning = attention || status === 'POSTPONED';
    const active = ['ACCEPTED', 'INPROGRESS'].includes(status);
    const failure = ['REJECTED', 'CANCELLED'].includes(status);
    const semantic = warning ? colors.warning : status === 'COMPLETED' ? colors.success : failure ? colors.error : active ? colors.brandGold : colors.secondary;
    const pastel = warning || active ? '#FEF3E2' : status === 'COMPLETED' ? '#E9F7EC' : failure ? '#FDECEC' : colors.surfaceAlt;
    return (
      <>
        {cachedAt || workCachedAt ? <Card style={styles.scopeCard}><Text style={typography.bodyMd}>{operatorCachedNotice(cachedAt ?? workCachedAt)}</Text></Card> : null}
        <Card style={styles.heroCard}>
          <View style={styles.headerTitleRow}>
            <Text style={[typography.caption, styles.codeLabel]}>Mã {displayCode}</Text>
          <View style={[styles.statusChip, { backgroundColor: pastel }]}>
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: semantic }} />
            <MaterialIcons name={failure || warning ? 'error-outline' : status === 'COMPLETED' ? 'check-circle-outline' : 'schedule'} size={16} color={warning || active ? colors.primaryDark : colors.secondary} />
            <Text style={[typography.caption, { color: warning || active ? colors.primaryDark : colors.secondary }]}>{operatorTaskStatusLabel(task.status)}</Text>
          </View>
          </View>
          <Text style={[typography.titleLg, styles.heroTitle]}>{operatorSurveyTypeLabel(task.surveyType)}</Text>
          {task.projectName?.trim() ? <Text style={styles.infoText}>Dự án: {task.projectName}</Text> : null}
          <View style={styles.overviewScope}>
            <Text style={styles.groupLabel}>Phạm vi khảo sát</Text>
            <View style={styles.scopeGrid}>
              <View style={styles.scopeCell}>
                <Text style={styles.metricLabel}>Dải mục tiêu</Text>
                <Text style={styles.metricValue}>{operatorTaskTargetBand(task)}</Text>
              </View>
              <View style={styles.scopeCell}>
                <Text style={styles.metricLabel}>Số phân đoạn</Text>
                <Text style={styles.metricValue}>{operatorTaskSegmentCount(task)}</Text>
              </View>
            </View>
            <View style={styles.deadlineRow}>
              <Text style={styles.infoText}>Hạn nộp: <Text style={styles.medium}>{formatOperatorTaskDeadline(task.dueAt === undefined ? workPackage?.dueAt : task.dueAt) ?? 'Chưa đặt hạn'}</Text></Text>
            </View>
          </View>
        </Card>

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

        {status === 'SUPPLEMENTREQUIRED' ? <Card style={styles.scopeCard}>
          <Text style={typography.titleMd}>Khảo sát bổ sung</Text>
          <Text style={[typography.bodyMd, styles.supplementText]}>{task.supplementTaskId ? 'Quản lý yêu cầu khảo sát bổ sung. Mở nhiệm vụ được liên kết để xem phân công hiện tại.' : 'Quản lý yêu cầu khảo sát bổ sung. Kiểm tra danh sách nhiệm vụ được giao để xem các lượt anh có quyền truy cập.'}</Text>
          {task.supplementTaskId ? <Button appearance="warm" variant="secondary" title="Mở nhiệm vụ bổ sung"
            onPress={() => {
              if (!scope.capture()()) return;
              if (task.supplementTaskId) router.push({ pathname: '/(drone)/request-detail', params: { taskId: task.supplementTaskId } });
            }} /> : null}
        </Card> : null}

        {workLoading || workError ? <Card style={styles.scopeCard}>
          {workLoading ? <Text style={typography.bodyMd}>Đang đọc gói công việc…</Text> : <View style={{ gap: 8 }}>
            <Text accessibilityRole="alert" style={typography.bodyMd}>{workError}</Text>
            <Button appearance="warm" title="Thử lại gói công việc" variant="secondary" onPress={() => void loadWorkPackage()} />
          </View>}
        </Card> : null}

        <View style={styles.actionContainer}>
          {active ? <Button appearance="warm" variant="primary" title="Gửi dữ liệu khảo sát" textStyle={styles.actionButtonText} onPress={() => router.push({pathname:DRONE_UPLOAD,params:{taskId:task.id,projectId:task.projectId}})} /> : null}
          <Button appearance="warm"
            variant="primary"
            title="Bản đồ và gói công việc"
            textStyle={styles.actionButtonText}
            icon={<MaterialIcons name="folder-open" size={18} color={colors.onPrimary} />}
            onPress={handleOpenWorkPackage}
            style={styles.workPackageButton}
          />
        </View>
        {!cachedAt ? <OperatorSubmittedVideos taskId={task.id} projectId={task.projectId} /> : null}
        <Card style={styles.technicalCard}>
          <AnimatedPressable android_ripple={{ color: operatorAppearance.pressed }} accessibilityRole="button" accessibilityLabel="Thông tin kỹ thuật" accessibilityState={{ expanded: technical }} onPress={() => setTechnical(value => !value)} style={styles.technicalToggle}>
            <MaterialIcons name="info-outline" size={18} color={colors.secondary} />
            <Text style={styles.disclosureLabel}>Thông tin kỹ thuật</Text>
            <MaterialIcons name={technical ? 'expand-less' : 'expand-more'} size={20} color={colors.secondary} />
          </AnimatedPressable>
          {technical ? <View style={styles.techDetailBox}>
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

  const b6SelectedLeg = useMemo(
    () => b6Mission?.legs.find((l) => l.legId === b6SelectedLegId) ?? b6Mission?.legs[0] ?? null,
    [b6Mission, b6SelectedLegId],
  );
  const b6MiniGeometry = useMemo(() => {
    if (!b6Mission?.route) return null;
    return buildDroneTwoEdgeGeometry(b6Mission.route, {
      selectedLeg: b6SelectedLeg,
      missingIntervals: b6Coverage?.missingIntervals ?? [],
    });
  }, [b6Mission, b6SelectedLeg, b6Coverage]);
  const b6MiniFallback = useMemo(() => {
    if (!b6Mission) return '';
    return buildDroneMapFallbackSummary({
      legs: b6Mission.legs,
      selectedLegId: b6SelectedLeg?.legId,
      missingIntervals: b6Coverage?.missingIntervals ?? [],
    });
  }, [b6Mission, b6SelectedLeg?.legId, b6Coverage?.missingIntervals]);
  const b6PrimaryNavTarget = useMemo(() => {
    if (!b6Mission?.route || !b6SelectedLeg) return null;
    return buildLegNavigationTarget(b6Mission.route.centerline, b6SelectedLeg, b6MiniGeometry?.totalLengthM);
  }, [b6Mission, b6SelectedLeg, b6MiniGeometry?.totalLengthM]);

  if (missingB6Identity) {
    return (
      <SafeAreaScreen
        appearance="operator"
        header={
          <ImageBackground source={require('../../assets/reporter/terrain-header.png')} style={styles.topBar}>
            <Pressable style={styles.circleIconButton} onPress={handleBack} accessibilityRole="button" accessibilityLabel="Quay lại">
              <MaterialIcons name="arrow-back" size={20} color={reporterTerrain.onHeader} />
            </Pressable>
            <View style={styles.topBarCenter}>
              <Text style={[typography.titleMd, styles.topBarTitle]}>Chi tiết chuyến bay</Text>
            </View>
          </ImageBackground>
        }
      >
        <EmptyState
          icon="error-outline"
          title="Thiếu thông tin chuyến bay"
          message="Vui lòng quay lại danh sách để chọn đúng chuyến bay cần xem."
          actionLabel="Quay lại danh sách"
          onAction={handleBack}
        />
      </SafeAreaScreen>
    );
  }

  if (isB6Mode) {
    const canRespond = Boolean(
      b6Mission && ['OFFERED', 'ASSIGNED', 'REASSIGNED'].includes(b6Mission.state?.toUpperCase()),
    );
    const isDeclinedOrCancelled = Boolean(
      b6Mission && ['DECLINED', 'CANCELLED'].includes(b6Mission.state?.toUpperCase()),
    );
    const verifiedLegCount = b6Mission
      ? b6Mission.legs.filter((leg) => {
          const covLeg = b6Coverage?.legs.find((l) => l.legId === leg.legId);
          const clip = b6Mission.clips.find((c) => c.legId === leg.legId);
          const st = (covLeg?.state || clip?.state || '').toUpperCase();
          return st === 'VERIFIED' || st === 'ACCEPTED' || st === 'PASSED';
        }).length
      : 0;
    const totalLegs = b6Mission?.legs.length ?? 0;
    const selectedDroneName =
      b6Drones.find((d) => d.droneId === b6SelectedDroneId)?.displayName || b6Mission?.droneName || 'Chưa chọn';
    const routeLengthLabel =
      b6MiniGeometry && b6MiniGeometry.totalLengthM > 0
        ? b6MiniGeometry.totalLengthM >= 1000
          ? `${(b6MiniGeometry.totalLengthM / 1000).toFixed(1)} km`
          : `${Math.round(b6MiniGeometry.totalLengthM)} m`
        : null;
    const timelineSteps = [
      {
        title: isDeclinedOrCancelled
          ? '1. Phản hồi chuyến bay'
          : canRespond
            ? '1. Nhận chuyến & chọn thiết bị'
            : '1. Đã nhận chuyến bay',
        sub: isDeclinedOrCancelled
          ? b6MissionStateLabel(b6Mission?.state ?? '')
          : canRespond
            ? 'Chờ xác nhận nhận chuyến trực tuyến'
            : selectedDroneName,
      },
      {
        title:
          b6Coverage?.complete && b6Coverage.missingIntervals.length === 0
            ? '2. Đã nộp đủ các chặng'
            : (b6Coverage?.missingIntervals.length ?? 0) > 0
              ? '2. Nộp bù chặng thiếu độ phủ'
              : '2. Bay & nộp clip từng chặng',
        sub: `${verifiedLegCount}/${totalLegs} chặng đạt`,
      },
      {
        title: '3. Xác nhận độ phủ toàn tuyến',
        sub:
          b6Coverage?.complete && b6Coverage.missingIntervals.length === 0
            ? 'Đạt độ phủ sơ bộ (chưa phải kết luận duyệt của PM hay AI)'
            : 'Chờ đủ độ phủ các chặng trên tuyến',
      },
    ];

    return (
      <SafeAreaScreen
        appearance="operator"
        scroll
        header={
          <ImageBackground source={require('../../assets/reporter/terrain-header.png')} style={styles.topBar}>
            <Pressable style={styles.circleIconButton} onPress={handleBack} accessibilityRole="button" accessibilityLabel="Quay lại">
              <MaterialIcons name="arrow-back" size={20} color={reporterTerrain.onHeader} />
            </Pressable>
            <View style={styles.topBarCenter}>
              <Text style={[typography.titleMd, styles.topBarTitle]}>Chi tiết chuyến bay</Text>
            </View>
            <Pressable
              style={styles.circleIconButton}
              accessibilityRole="button"
              accessibilityLabel="Làm mới chuyến bay"
              disabled={b6Loading}
              onPress={() => void loadB6Mission()}
            >
              {b6Loading ? <ActivityIndicator size="small" color={reporterTerrain.onHeader} /> : <MaterialIcons name="refresh" size={22} color={reporterTerrain.onHeader} />}
            </Pressable>
          </ImageBackground>
        }
      >
        {b6Loading ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.primary} />
            <Text style={[typography.caption, styles.loadingText]}>Đang đọc chi tiết chuyến bay…</Text>
          </View>
        ) : b6Error || !b6Mission ? (
          <EmptyState
            icon="error-outline"
            title="Không đọc được chuyến bay"
            message={b6Error ?? 'Vui lòng thử lại.'}
            actionLabel="Thử lại"
            onAction={() => void loadB6Mission()}
          />
        ) : (
          <>
            {/* Overview card matching Preview lines 2363–2397 */}
            <Card style={styles.heroCard}>
              {/* Mini map with expand button (Preview lines 2364–2368) */}
              <View style={styles.b6MiniMapBox}>
                {b6MiniGeometry?.center ? (
                  <RoadGuardMapLibre
                    appearance="operator"
                    key={`${b6Scope.key}:mini:${b6SelectedLeg?.legId ?? 'all'}`}
                    style={styles.b6MiniMapCanvas}
                    center={b6MiniGeometry.center}
                    routeCoordinates={[]}
                    edgeLines={b6MiniGeometry.edgeLines}
                    highlightLines={b6MiniGeometry.highlightLines}
                    gapLines={b6MiniGeometry.gapLines}
                    fitTo="route"
                    fallbackSummary={b6MiniFallback}
                    markers={[]}
                  />
                ) : (
                  <View style={styles.b6MiniMapFallback}>
                    <Text style={styles.techNote}>{b6MiniFallback || 'Chưa có hình học tuyến bay.'}</Text>
                  </View>
                )}
                <View style={styles.b6MiniMapBar}>
                  <Text style={styles.b6PlaceText}>
                    {`${totalLegs} chặng${routeLengthLabel ? ` · ${routeLengthLabel}` : ''}`}
                  </Text>
                  <AnimatedPressable
                    testID="b6-open-survey-map"
                    accessibilityRole="button"
                    accessibilityLabel="Mở rộng bản đồ"
                    onPress={() =>
                      router.push({
                        pathname: DRONE_SURVEY_MAP,
                        params: { projectId: b6ProjectId, missionId: b6MissionId },
                      })
                    }
                    style={styles.b6ExpandBtn}
                  >
                    <MaterialIcons name="open-in-full" size={16} color={colors.primaryDark} />
                    <Text style={styles.b6ExpandText}>Mở rộng bản đồ</Text>
                  </AnimatedPressable>
                </View>
              </View>

              <View style={styles.headerTitleRow}>
                <Text style={[typography.titleLg, styles.heroTitle]}>
                  {b6Mission.routeName?.trim() || 'Chuyến bay khảo sát'}
                </Text>
                <Text style={[typography.caption, styles.codeLabel]}>{b6MissionStateLabel(b6Mission.state)}</Text>
              </View>

              {/* Map legend (Preview lines 2376–2380) */}
              <View style={styles.b6LegendRow}>
                <Text style={styles.techNote}>• Đạt</Text>
                <Text style={styles.techNote}>• Cần xử lý</Text>
                <Text style={styles.techNote}>• Thiếu độ phủ</Text>
              </View>

              {/* Coverage / gap banner (Preview lines 2338–2340) */}
              {b6Coverage && b6Coverage.missingIntervals.length > 0 ? (
                <View style={styles.b6NoticeBox}>
                  <Text style={[typography.bodyMd, styles.medium]}>Thiếu độ phủ</Text>
                  {b6Coverage.missingIntervals.map((gap, idx) => (
                    <Text key={`${gap.stripId}-${gap.fromM}-${gap.toM}-${idx}`} style={styles.techNote}>
                      • Dải {gap.stripId}: {gap.fromM}–{gap.toM} m
                    </Text>
                  ))}
                </View>
              ) : b6Coverage?.complete ? (
                <View style={styles.b6NoticeBox}>
                  <Text style={styles.techNote}>
                    Độ phủ toàn tuyến đạt yêu cầu sơ bộ (chưa phải kết luận xác nhận bề rộng của PM hay duyệt AI).
                  </Text>
                </View>
              ) : null}

              {/* Task facts (Preview lines 2383–2388) */}
              <View style={styles.b6FactsBox}>
                <View style={styles.techRow}>
                  <Text style={styles.techLabel}>Thiết bị bay</Text>
                  <Text style={styles.techValue}>{selectedDroneName}</Text>
                </View>
                <View style={styles.techRow}>
                  <Text style={styles.techLabel}>Thời gian giao</Text>
                  <Text style={styles.techValue}>{formatOptionalDateTime(b6Mission.assignedAt, 'Chưa có thông tin')}</Text>
                </View>
                <View style={styles.techRow}>
                  <Text style={styles.techLabel}>Hạn hoàn thành</Text>
                  <Text style={styles.techValue}>{formatOptionalDateTime(b6Mission.dueAt, 'Chưa có hạn')}</Text>
                </View>
                <View style={styles.techRow}>
                  <Text style={styles.techLabel}>Tiến độ chặng</Text>
                  <Text testID="b6-leg-progress" style={styles.techValue}>{`${verifiedLegCount}/${totalLegs} chặng đạt`}</Text>
                </View>
              </View>

              {/* Timeline (Preview line 2389) */}
              <View testID="b6-mission-timeline" style={styles.b6TimelineBox}>
                <Text style={[typography.bodyMd, styles.medium]}>Tiến trình chuyến bay</Text>
                {timelineSteps.map((step) => (
                  <View key={step.title} style={styles.b6TimelineItem}>
                    <Text style={[typography.caption, styles.medium]}>{step.title}</Text>
                    <Text style={styles.techNote}>{step.sub}</Text>
                  </View>
                ))}
              </View>

              {/* Action pair when accepted (Preview lines 2390–2395) */}
              {!canRespond && !isDeclinedOrCancelled ? (
                <View style={styles.b6PairRow}>
                  <AnimatedPressable
                    testID="b6-open-survey-map-secondary"
                    accessibilityRole="button"
                    accessibilityLabel="Bản đồ"
                    onPress={() =>
                      router.push({
                        pathname: DRONE_SURVEY_MAP,
                        params: { projectId: b6ProjectId, missionId: b6MissionId },
                      })
                    }
                    style={[styles.b6SecondaryBtn, { flex: 1 }]}
                  >
                    <Text style={styles.b6SecondaryBtnText}>Bản đồ</Text>
                  </AnimatedPressable>
                  {b6PrimaryNavTarget ? (
                    <AnimatedPressable
                      testID="b6-open-directions"
                      accessibilityRole="button"
                      accessibilityLabel="Chỉ đường"
                      onPress={() => void Linking.openURL(b6PrimaryNavTarget.googleMapsUrl).catch(() => {})}
                      style={[styles.b6PrimaryBtn, { flex: 1 }]}
                    >
                      <Text style={styles.b6PrimaryBtnText}>Chỉ đường</Text>
                    </AnimatedPressable>
                  ) : null}
                </View>
              ) : null}
            </Card>

            {/* Response card (Preview lines 2316–2335) */}
            {canRespond ? (
              <Card style={styles.scopeCard}>
                <Text style={[typography.titleMd, styles.sectionTitle]}>Phản hồi chuyến bay</Text>
                <Text style={styles.techNote}>Thiết bị Drone hợp lệ</Text>
                {b6Drones.map((droneItem) => {
                  const selected = b6SelectedDroneId === droneItem.droneId;
                  return (
                    <AnimatedPressable
                      key={droneItem.droneId}
                      testID={`b6-drone-${droneItem.droneId}`}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      onPress={() => setB6SelectedDroneId(droneItem.droneId)}
                      style={[styles.b6ChoiceRow, selected && styles.b6ChoiceSelected]}
                    >
                      <Text style={typography.bodyMd}>{droneItem.displayName}</Text>
                    </AnimatedPressable>
                  );
                })}
                <View style={styles.b6ActionGap}>
                  <AnimatedPressable
                    testID="b6-accept-mission"
                    accessibilityRole="button"
                    accessibilityLabel="Nhận chuyến bay"
                    disabled={b6Submitting}
                    onPress={() => void handleB6Respond('ACCEPT')}
                    style={styles.b6PrimaryBtn}
                  >
                    <Text style={styles.b6PrimaryBtnText}>Nhận chuyến bay</Text>
                  </AnimatedPressable>
                  <TextInput
                    testID="b6-decline-reason-input"
                    value={b6DeclineReason}
                    onChangeText={setB6DeclineReason}
                    placeholder="Lý do từ chối (bắt buộc nếu từ chối)"
                    placeholderTextColor={colors.secondary}
                    style={styles.b6Input}
                  />
                  <AnimatedPressable
                    testID="b6-decline-mission"
                    accessibilityRole="button"
                    accessibilityLabel="Từ chối chuyến bay"
                    disabled={b6Submitting}
                    onPress={() => void handleB6Respond('DECLINE')}
                    style={styles.b6SecondaryBtn}
                  >
                    <Text style={styles.b6SecondaryBtnText}>Từ chối chuyến bay</Text>
                  </AnimatedPressable>
                </View>
              </Card>
            ) : null}

            {b6ActionError ? (
              <Card style={styles.scopeCard}>
                <Text accessibilityRole="alert" style={styles.infoText}>{b6ActionError}</Text>
              </Card>
            ) : null}
            {b6ActionNotice ? (
              <Card style={styles.scopeCard}>
                <Text style={styles.infoText}>{b6ActionNotice}</Text>
              </Card>
            ) : null}

            {/* Legs list (Preview lines 2401–2406) */}
            <Card style={styles.scopeCard}>
              <View style={styles.headerTitleRow}>
                <Text style={[typography.titleMd, styles.sectionTitle]}>{`Các chặng trên tuyến (${totalLegs})`}</Text>
                {!canRespond && !isDeclinedOrCancelled ? (
                  <AnimatedPressable
                    accessibilityRole="button"
                    accessibilityLabel="Kiểm tra độ phủ"
                    onPress={() => void loadB6Mission()}
                    style={styles.b6ExpandBtn}
                  >
                    <Text style={styles.b6ExpandText}>Kiểm tra độ phủ</Text>
                  </AnimatedPressable>
                ) : null}
              </View>
              {b6Mission.legs.map((leg, idx) => {
                const clip = b6Mission.clips.find((c) => c.legId === leg.legId);
                const covLeg = b6Coverage?.legs.find((l) => l.legId === leg.legId);
                const supplement = b6Mission.supplements.find((sup) => sup.legId === leg.legId);
                const nav = buildLegNavigationTarget(b6Mission.route.centerline, leg, b6MiniGeometry?.totalLengthM);
                const isSelected = b6SelectedLeg?.legId === leg.legId;
                return (
                  <View key={leg.legId} style={[styles.b6LegCard, isSelected && styles.b6LegSelected]}>
                    <AnimatedPressable
                      testID={`b6-select-leg-${leg.legId}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Chọn chặng ${idx + 1} trên bản đồ`}
                      onPress={() => setB6SelectedLegId(leg.legId)}
                      style={styles.b6LegHeader}
                    >
                      <Text style={[typography.bodyMd, styles.medium]}>
                        {`Chặng ${idx + 1} · ${leg.fromM}–${leg.toM} m${leg.parentLegId ? ' (Chặng con bổ sung)' : ''}`}
                      </Text>
                      <Text style={styles.techNote}>
                        {`Dải ${leg.stripId} · ${b6ClipStateLabel(covLeg?.state || clip?.state)}`}
                      </Text>
                    </AnimatedPressable>
                    {supplement ? (
                      <Text style={styles.techNote}>
                        {`Yêu cầu bổ sung (${b6SupplementLabel(supplement.action)}): ${supplement.reason}`}
                      </Text>
                    ) : null}
                    <View style={styles.b6LegActions}>
                      <AnimatedPressable
                        testID={`b6-attach-leg-${leg.legId}`}
                        accessibilityRole="button"
                        accessibilityLabel={supplement?.action === 'REPLACE_TELEMETRY' ? 'Thay dữ liệu đo bay' : 'Tải & gắn clip chặng này'}
                        onPress={() =>
                          router.push({
                            pathname: DRONE_UPLOAD,
                            params: {
                              mode: 'b6',
                              projectId: b6ProjectId,
                              missionId: b6MissionId,
                              legId: leg.legId,
                              parentLegId: leg.parentLegId ?? '',
                              uploadTargetId: b6Mission.uploadTargetId,
                              geometryVersion: b6Mission.route.geometryVersion,
                              etag: b6Etag || `"${b6Mission.version}"`,
                              supplementAction: supplement?.action ?? '',
                              replacesClipId: supplement?.replacesClipId ?? clip?.clipId ?? '',
                              existingVideoFileId: clip?.videoFileId ?? '',
                            },
                          })
                        }
                        style={styles.b6PrimaryBtn}
                      >
                        <Text style={styles.b6PrimaryBtnText}>
                          {supplement?.action === 'REPLACE_TELEMETRY' ? 'Thay dữ liệu đo bay' : 'Tải & gắn clip chặng này'}
                        </Text>
                      </AnimatedPressable>
                      {nav ? (
                        <AnimatedPressable
                          testID={`b6-nav-leg-${leg.legId}`}
                          accessibilityRole="button"
                          accessibilityLabel={`Dẫn đường tim tuyến (${leg.fromM} m)`}
                          onPress={() => void Linking.openURL(nav.googleMapsUrl).catch(() => {})}
                          style={styles.b6SecondaryBtn}
                        >
                          <Text style={styles.b6SecondaryBtnText}>{`Dẫn đường tim tuyến (${leg.fromM} m)`}</Text>
                        </AnimatedPressable>
                      ) : null}
                    </View>
                  </View>
                );
              })}
            </Card>
          </>
        )}
      </SafeAreaScreen>
    );
  }

  return (
    <SafeAreaScreen appearance="operator"
      scroll
      header={
        <ImageBackground source={require('../../assets/reporter/terrain-header.png')} style={styles.topBar}>
          <Pressable
            style={styles.circleIconButton}
            onPress={handleBack}
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
          >
            <MaterialIcons name="arrow-back" size={20} color={reporterTerrain.onHeader} />
          </Pressable>

          <View style={styles.topBarCenter}>
            <Text style={[typography.titleMd, styles.topBarTitle]}>Chi tiết nhiệm vụ</Text>
          </View>

          <Pressable style={styles.circleIconButton} accessibilityRole="button" accessibilityLabel="Làm mới chi tiết nhiệm vụ"
            disabled={loading} accessibilityState={{ busy: loading, disabled: loading }} onPress={() => void loadTask()}>
            {loading ? <ActivityIndicator size="small" color={reporterTerrain.onHeader} /> : <MaterialIcons name="refresh" size={22} color={reporterTerrain.onHeader} />}
          </Pressable>
        </ImageBackground>
      }
    >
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
    </SafeAreaScreen>
  );
}


const styles = StyleSheet.create({
  overviewScope: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12 },
  scopeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  scopeCell: { flexGrow: 1, flexBasis: 120, minWidth: 0, gap: 4 },
  metricLabel: { ...typography.caption, color: colors.secondary, lineHeight: 18 },
  metricValue: { ...typography.bodyMd, fontFamily: 'Roboto-Medium', color: colors.neutral, lineHeight: 22, fontVariant: ['tabular-nums'] },
  deadlineRow: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border },
  disclosureLabel: { ...typography.bodyMd, color: colors.secondary, flex: 1, lineHeight: 21 },
  loading: { alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.xl, gap: spacing.sm },
  loadingText: { color: colors.secondary },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.screenMargin, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: reporterTerrain.header },
  circleIconButton: { width: 48, height: 48, borderRadius: radius.full, backgroundColor: reporterTerrain.headerPressed, borderWidth: 1, borderColor: reporterTerrain.headerPressed, alignItems: 'center', justifyContent: 'center' },
  topBarCenter: { flex: 1, minWidth: 0, alignItems: 'center' },
  topBarTitle: { color: reporterTerrain.onHeader },
  heroCard: { ...operatorAppearance.card, borderRadius: 16, borderColor: colors.border, marginBottom: 12, padding: 16 },
  headerTitleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  overline: { ...typography.labelSm, color: colors.brandGold, flex: 1, lineHeight: 18 },
  statusChip: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, borderRadius: radius.full, paddingHorizontal: 10, paddingVertical: 6 },
  groupLabel: { ...typography.bodyMd, fontFamily: 'Roboto-Medium', color: colors.neutral, lineHeight: 21, marginBottom: 12 },
  infoLine: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  infoText: { ...typography.bodyMd, color: colors.secondary, flex: 1 },
  medium: { fontFamily: 'Roboto-Medium', color: colors.neutral },
  divider: { borderTopWidth: 1, borderTopColor: colors.border, marginTop: 4 },
  heroTitle: { ...typography.titleMd, fontSize: 18, lineHeight: 26, color: colors.neutral, marginTop: 12, marginBottom: 16 },
  codeLabel: { color: colors.neutral, fontFamily: 'Roboto-Medium', fontVariant: ['tabular-nums'], backgroundColor: colors.shell, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 5, overflow: 'hidden', lineHeight: 18 },
  sectionTitle: { color: colors.neutral, marginBottom: spacing.sm },
  supplementText: { color: colors.secondary, marginVertical: spacing.sm },
  scopeCard: { ...operatorAppearance.card, borderRadius: 16, borderColor: colors.border, marginBottom: 12 },
  technicalCard: { ...operatorAppearance.card, borderRadius: 16, borderColor: colors.border, marginBottom: 12, paddingVertical: 4 },
  techDetailBox: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 16, paddingBottom: 16, marginTop: 4, gap: 12 },
  techRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 12, rowGap: 4 },
  techLabel: { ...typography.caption, color: colors.secondary, lineHeight: 20, flexBasis: 124, flexGrow: 1 },
  techValue: { ...typography.bodyMd, color: colors.neutral, lineHeight: 22, flexBasis: 156, flexGrow: 1, flexShrink: 1, fontVariant: ['tabular-nums'] },
  techVersions: { backgroundColor: colors.shell, borderRadius: 10, padding: 12, gap: 12 },
  techIdToggle: { minHeight: 48, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 8, overflow: 'hidden' },
  techLink: { ...typography.bodyMd, fontFamily: 'Roboto-Medium', color: colors.neutral, lineHeight: 22 },
  techNote: { ...typography.caption, color: colors.secondary, lineHeight: 20 },
  technicalToggle: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  actionContainer: { gap: spacing.sm, marginBottom: spacing.md },
  actionButtonText: { ...typography.titleMd, color: colors.onPrimary },
  workPackageButton: { width: '100%', minHeight: 48, borderRadius: 12 },
  rejectButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 8, backgroundColor: colors.surface },
  rejectButtonText: { color: colors.neutral, textAlign: 'center', lineHeight: 21, flexShrink: 1 },
  syncFootnote: { textAlign: 'center', color: colors.secondary, marginTop: spacing.xs },
  b6ChoiceRow: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: colors.border, marginBottom: 8, backgroundColor: colors.surface },
  b6ChoiceSelected: { borderColor: colors.primary, backgroundColor: colors.accentSoft },
  b6ActionGap: { gap: 10, marginTop: 8 },
  b6Input: { minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, color: colors.neutral, backgroundColor: colors.surface },
  b6LegCard: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12, marginTop: 12, gap: 6 },
  b6LegActions: { gap: 8, marginTop: 6 },
  b6PrimaryBtn: { minHeight: 48, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  b6PrimaryBtnText: { ...typography.bodyMd, fontFamily: 'Roboto-Medium', color: colors.onPrimary },
  b6SecondaryBtn: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.shell, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  b6SecondaryBtnText: { ...typography.bodyMd, fontFamily: 'Roboto-Medium', color: colors.neutral },
  b6MiniMapBox: { borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: colors.border, marginBottom: 12, backgroundColor: colors.surfaceAlt },
  b6MiniMapCanvas: { height: 180, width: '100%' },
  b6MiniMapFallback: { minHeight: 96, padding: 12, justifyContent: 'center' },
  b6MiniMapBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.shell, borderTopWidth: 1, borderTopColor: colors.border, gap: 8 },
  b6PlaceText: { ...typography.caption, fontFamily: 'Roboto-Medium', color: colors.neutral },
  b6ExpandBtn: { minHeight: 48, paddingHorizontal: 12, borderRadius: 10, backgroundColor: colors.accentSoft, flexDirection: 'row', alignItems: 'center', gap: 6 },
  b6ExpandText: { ...typography.caption, fontFamily: 'Roboto-Medium', color: colors.primaryDark },
  b6LegendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 10 },
  b6NoticeBox: { backgroundColor: colors.surfaceAlt, borderRadius: 10, padding: 10, gap: 4, marginBottom: 10 },
  b6FactsBox: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10, gap: 8, marginBottom: 10 },
  b6TimelineBox: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10, gap: 8, marginBottom: 10 },
  b6TimelineItem: { paddingLeft: 10, borderLeftWidth: 2, borderLeftColor: colors.primary, gap: 2 },
  b6PairRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  b6LegSelected: { backgroundColor: colors.surfaceAlt, borderRadius: 10, padding: 10 },
  b6LegHeader: { minHeight: 48, justifyContent: 'center', gap: 2 },
});
