import { useOperatorReadScope } from '../../src/hooks/useOperatorReadScope';
import { uuidv4 } from '../../src/utils/uuid';
import { getDroneB6LegUpload, describeDroneB6Clip, normalizeDroneSupplementAction } from '../../src/api/droneB6LegUpload';
import {
  DroneB6JournalError,
  hasNativeDroneB6Journal,
  openDroneB6Journal,
  openDroneB6ResponseJournal,
} from '../../src/api/droneB6Journal';
import { isDroneB6MissionEtag } from '../../src/api/droneB6Etag';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Clipboard, ImageBackground, ActivityIndicator, Linking, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { DroneSheet } from '../../src/components/drone/DroneSheet';
import { DroneB6ClipPreview } from '../../src/components/drone/DroneB6ClipPreview';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';
import { Card } from '../../src/components/Card';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { Button } from '../../src/components/Button';
import { EmptyState } from '../../src/components/EmptyState';
import { RoadGuardMapLibre } from '../../src/components/map/RoadGuardMapLibre';
import { DRONE_REQUESTS, DRONE_UPLOAD, DRONE_SURVEY_MAP } from '../../src/constants/routes';
import {
  classifyDroneB6WriteError,
  getDroneB6ClipCounts,
  getDroneB6LegClip,
  getDroneMissionCoverageM19,
  getDroneMissionDetailM16,
  listEligibleDronesM32,
  nextDroneB6Deadline,
  respondToDroneMissionM17,
  scheduleDroneB6Deadline,
  type DroneMissionCoverageM19,
  type DroneMissionDetailM16,
  type DroneMissionResponseInputM17,
  type EligibleDroneM32,
} from '../../src/api/droneB6Api';
import {
  buildDroneMapFallbackSummary,
  buildDroneTwoEdgeGeometry,
  buildLegNavigationTarget,
  droneB6PositionLabel,
  droneB6StripLabel,
  groupDroneB6Legs,
} from '../../src/api/droneB6Geometry';
import { operatorAppearance } from '../../src/components/drone/appearance';
import { displayCode, readPm13Code } from '../../src/utils/display-code';
import { warmColors as colors, radius, spacing, warmTypography as typography, reporterTerrain } from '../../src/design-tokens';
import { getOperatorSurveyTaskDetailReal, operatorSurveyStatusLabel, type OperatorSurveyTask } from '../../src/api/droneApi';
import {
  readPendingSurveyResponse,
  respondToSurveyTask,
  surveyResponseAvailable,
  surveyResponseHttpStatus,
  surveyTaskCanRespond,
} from '../../src/api/droneSurveyResponse';
import { useAuthStore } from '../../src/store/auth';
import { SurveyDatasetPanel } from '../../src/components/drone/SurveyDatasetPanel';
const B6_OFFERED_STATES = new Set(['OFFERED', 'ASSIGNED', 'REASSIGNED']);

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

function b6SupplementLabel(rawAction: string): string {
  const action = normalizeDroneSupplementAction(rawAction);
  if (action === 'REPLACE_VIDEO') return 'Thay video chặng';
  if (action === 'PARTIAL_REFILM') return 'Quay bổ sung đoạn thiếu';
  return 'Bổ sung dữ liệu';
}

function formatOptionalDateTime(iso: string | null | undefined, emptyText: string): string {
  if (!iso) return emptyText;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return emptyText;
  const timeZone = 'Asia/Ho_Chi_Minh';
  const date = parsed.toLocaleDateString('vi-VN', { timeZone });
  const time = parsed.toLocaleTimeString('vi-VN', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return `${date} ${time}`;
}

export default function DroneRequestDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<SurveyDetailRouteParams>();
  const { projectId, surveyTaskId } = params;
  if (typeof projectId === 'string' && projectId && typeof surveyTaskId === 'string' && surveyTaskId &&
      !['missionId', 'legId', 'recoveryLegId', 'uploadTargetId'].some(key => key in params)) {
    return <SurveyTaskDetail params={{ projectId, surveyTaskId }} />;
  }
  const showList = () => router.replace(DRONE_REQUESTS);
  return (
    <SafeAreaScreen appearance="operator" header={
      <AppHeader title="Chi tiết chuyến bay" subtitle="" variant="operatorCompact" showBack onBack={showList} />
    }>
      <EmptyState icon="flight" title="Liên kết chuyến bay không còn khả dụng"
        message="Mở chuyến bay từ danh sách hiện tại." actionLabel="Mở danh sách" onAction={showList} />
    </SafeAreaScreen>
  );
}

type SurveyDetailRouteParams = { projectId?: string; surveyTaskId?: string; missionId?: string;
  recoveryLegId?: string; legId?: string; uploadTargetId?: string };

// The route passes only Survey identity. Keep the overlapping legacy WIP outside its entrypoint.
function SurveyTaskDetail({ params }: { params: SurveyDetailRouteParams & { projectId: string; surveyTaskId: string } }) {
  const router = useRouter();
  const b6ProjectId = typeof params.projectId === 'string' ? params.projectId : '';
  const b6MissionId = typeof params.missionId === 'string' ? params.missionId : '';
  const recoveryLegId = typeof params.recoveryLegId === 'string' ? params.recoveryLegId : '';
  const isSurveyRoute = params.surveyTaskId != null;
  const surveyTaskId = typeof params.surveyTaskId === 'string' ? params.surveyTaskId : '';
  const hasSurveyTask = Boolean(b6ProjectId && surveyTaskId && params.missionId == null && params.recoveryLegId == null &&
    params.legId == null && params.uploadTargetId == null);
  const hasMission = !isSurveyRoute && Boolean(b6ProjectId && b6MissionId);
  const b6Scope = useOperatorReadScope(hasMission ? `b6:${b6ProjectId}:${b6MissionId}` : '');
  const surveyScope = useOperatorReadScope(hasSurveyTask ? `survey-v2:${b6ProjectId}:${surveyTaskId}` : '');
  const actorId = useAuthStore(state => state.user?.id ?? '');
  const [surveyResult, setSurveyResult] = useState<{
    key: string; data?: OperatorSurveyTask; etag?: string | null; error?: { message: string; canRetry: boolean };
  } | null>(null);
  const [surveyResponse, setSurveyResponse] = useState<{
    key: string; pending?: boolean; replayEtag?: string | null; busy?: boolean; ready?: boolean; message?: string;
  } | null>(null);
  const [surveyDecline, setSurveyDecline] = useState<{ key: string; reason: string } | null>(null);
  const surveyRead = useRef<AbortController | null>(null);
  const surveyFocus = useRef<AbortController | null>(null);
  const surveyAction = useRef<object | null>(null);
  const loadSurveyTask = useCallback(async () => {
    const inScope = surveyScope.capture();
    if (!hasSurveyTask || !surveyScope.key || !inScope()) return;
    const key = surveyScope.key;
    surveyRead.current?.abort();
    const controller = new AbortController();
    surveyRead.current = controller;
    const isCurrent = () => inScope() && !controller.signal.aborted;
    setSurveyResult(null);
    try {
      const { data, etag } = await getOperatorSurveyTaskDetailReal({ actorId, isCurrent }, b6ProjectId, surveyTaskId, controller.signal);
      if (isCurrent()) setSurveyResult({ key, data, etag });
    } catch (error) {
      if (!isCurrent()) return;
      const status = (error as { response?: { status?: number } })?.response?.status;
      const denied = status === 401 || status === 403 || status === 404;
      setSurveyResult({ key, error: {
        message: denied ? 'Nhiệm vụ không còn khả dụng trong phiên này.' : 'Không tải được chi tiết chuyến bay. Vui lòng thử lại.',
        canRetry: !denied,
      } });
    }
  }, [actorId, b6ProjectId, hasSurveyTask, surveyScope.capture, surveyScope.key, surveyTaskId]);
  const surveyAuthority = useCallback(() => {
    const scopeKey = surveyScope.key;
    const focus = surveyFocus.current;
    const inScope = surveyScope.capture();
    if (!hasSurveyTask || !focus || !scopeKey || !inScope()) return null;
    return { actorId, projectId: b6ProjectId, taskId: surveyTaskId, scopeKey,
      signal: focus.signal, isCurrent: () => surveyFocus.current === focus && inScope() };
  }, [actorId, b6ProjectId, hasSurveyTask, surveyScope.capture, surveyScope.key, surveyTaskId]);
  useFocusEffect(useCallback(() => {
    if (!hasSurveyTask) return;
    const focus = new AbortController();
    surveyFocus.current = focus;
    setSurveyResponse(null);
    setSurveyDecline(null);
    void loadSurveyTask();
    const authority = surveyAuthority();
    if (authority && surveyResponseAvailable) {
      const key = authority.scopeKey;
      void readPendingSurveyResponse(authority).then(pending => {
        if (authority.isCurrent()) setSurveyResponse({ key, ready: true, pending: !!pending, replayEtag: pending?.replayEtag });
      }).catch(() => {
        if (authority.isCurrent()) setSurveyResponse({ key, message: 'Không đọc được phản hồi đã lưu trên thiết bị.' });
      });
    }
    return () => {
      focus.abort();
      surveyFocus.current = null;
      surveyRead.current?.abort();
    };
  }, [hasSurveyTask, loadSurveyTask, surveyAuthority]));

  async function handleSurveyResponse(operation?: 'accept' | 'decline') {
    const authority = surveyAuthority();
    if (!authority || surveyAction.current) return;
    const key = authority.scopeKey;
    const current = surveyResult?.key === key ? surveyResult : null;
    const response = surveyResponse?.key === key ? surveyResponse : null;
    if (!response?.ready) return;
    let etag: string | undefined;
    if (operation) {
      if (response.pending || !current?.data || !surveyTaskCanRespond(current.data, current.etag)) return;
      etag = current.etag;
    } else if (!response.pending || !response.replayEtag) {
      return;
    }
    const reason = surveyDecline?.key === key ? surveyDecline.reason.trim() : '';
    if (operation === 'decline' && (!reason || reason.length > 1000)) return;
    const action = {};
    surveyAction.current = action;
    setSurveyResponse({ ...response, busy: true, message: undefined });
    setSurveyDecline(null);
    try {
      const receipt = await respondToSurveyTask(authority, operation && etag
        ? { operation, etag, reason }
        : undefined);
      if (!authority.isCurrent()) return;
      setSurveyResult({ key, ...receipt });
      setSurveyResponse({ key, ready: true });
    } catch (error) {
      if (!authority.isCurrent()) return;
      const status = surveyResponseHttpStatus(error);
      const denied = status === 401 || status === 403 || status === 404;
      if (denied) setSurveyResult({ key, error: { canRetry: false, message: 'Nhiệm vụ không còn khả dụng trong phiên này.' } });
      const checked = await readPendingSurveyResponse(authority).then(pending => ({ pending }), () => null);
      if (!authority.isCurrent()) return;
      const pending = checked?.pending;
      const stale = status === 409 || status === 412 || status === 428 ||
        (error instanceof Error && error.message === 'survey_response_stale');
      const pendingMessage = denied
        ? 'Chưa xác nhận được phản hồi trước đó. Phản hồi vẫn được lưu trên thiết bị.'
        : 'Chưa xác nhận được phản hồi. Hãy kiểm tra trạng thái chuyến bay trước khi thử lại.';
      setSurveyResponse({ key, ready: !!checked, pending: !!pending, replayEtag: pending?.replayEtag, message: !checked
        ? 'Không đọc được phản hồi đã lưu trên thiết bị.'
        : pending ? pendingMessage : denied ? undefined : stale
          ? 'Thông tin chuyến bay đã thay đổi. Vui lòng kiểm tra lại trước khi gửi.'
          : 'Không gửi được phản hồi. Vui lòng thử lại.' });
      if (!denied && (stale || pending)) void loadSurveyTask();
    } finally {
      if (surveyAction.current === action) surveyAction.current = null;
    }
  }
  const [b6DetailScope, setB6DetailScope] = useState<string | null>(null);
  const b6LoadedScope = useRef<string | null>(null);
  const [b6Mission, setB6Mission] = useState<DroneMissionDetailM16 | null>(null);
  const [b6Etag, setB6Etag] = useState<string>('');
  const [b6Coverage, setB6Coverage] = useState<DroneMissionCoverageM19 | null>(null);
  const [b6CoverageReading, setB6CoverageReading] = useState(false);
  const [b6CoverageError, setB6CoverageError] = useState<string | null>(null);
  const [b6CoverageDenied, setB6CoverageDenied] = useState(false);
  const [b6CoverageUpdatedAt, setB6CoverageUpdatedAt] = useState<number | null>(null);
  const b6CoverageRef = useRef<DroneMissionCoverageM19 | null>(null);
  const [b6Drones, setB6Drones] = useState<EligibleDroneM32[]>([]);
  const [b6DroneCursor, setB6DroneCursor] = useState<string | null>(null);
  const [b6DronesLoading, setB6DronesLoading] = useState(false);
  const [b6DronesError, setB6DronesError] = useState(false);
  const b6DronePageInFlight = useRef<number | null>(null);
  const b6SeenDroneCursors = useRef(new Set<string>());
  const b6CoverageRead = useRef(0);
  const [b6SelectedDroneId, setB6SelectedDroneId] = useState<string | null>(null);
  const [b6SelectedLegId, setB6SelectedLegId] = useState<string | null>(null);
  const [b6DeclineReason, setB6DeclineReason] = useState('');
  const [b6ResponseSheet, setB6ResponseSheet] = useState<'equipment' | 'decline' | null>(null);
  const [b6Loading, setB6Loading] = useState(false);
  const [b6Error, setB6Error] = useState<string | null>(null);
  const [b6ActionError, setB6ActionError] = useState<string | null>(null);
  const [b6ActionNotice, setB6ActionNotice] = useState<string | null>(null);
  const [b6Submitting, setB6Submitting] = useState(false);
  const b6SubmittingLock = useRef(false);
  const [b6PendingResponseScope, setB6PendingResponseScope] = useState<string | null>(null);
  const b6Serial = useRef(0);
  const [b6RecoveryLegs, setB6RecoveryLegs] = useState<string[]>([]);
  const [b6Preview, setB6Preview] = useState<{ legId: string; clipId: string; videoFileId: string; legTitle: string } | null>(null);

  const loadB6Drones = useCallback(async (cursor: string | null, missionRequest: number) => {
    const isCurrent = b6Scope.capture();
    if (!isCurrent() || missionRequest !== b6Serial.current || b6DronePageInFlight.current === missionRequest) return;
    b6DronePageInFlight.current = missionRequest;
    setB6DronesLoading(true);
    setB6DronesError(false);
    try {
      const page = await listEligibleDronesM32(b6ProjectId, b6MissionId, cursor);
      if (!isCurrent() || missionRequest !== b6Serial.current) return;
      if (page.nextCursor && (page.nextCursor === cursor || b6SeenDroneCursors.current.has(page.nextCursor))) {
        setB6DroneCursor(null);
        setB6DronesError(true);
        return;
      }
      if (cursor) b6SeenDroneCursors.current.add(cursor);
      setB6Drones(prior => {
        const unique = new Map((cursor ? prior : []).map(drone => [drone.droneId, drone]));
        page.items.forEach(drone => unique.set(drone.droneId, drone));
        return [...unique.values()];
      });
      setB6DroneCursor(page.nextCursor);
    } catch {
      if (isCurrent() && missionRequest === b6Serial.current) setB6DronesError(true);
    } finally {
      if (b6DronePageInFlight.current === missionRequest) b6DronePageInFlight.current = null;
      if (isCurrent() && missionRequest === b6Serial.current) setB6DronesLoading(false);
    }
  }, [b6ProjectId, b6MissionId, b6Scope.capture]);

  const readB6Coverage = useCallback(async (missionRequest?: number, source: 'initial' | 'manual' = 'manual') => {
    if (!hasMission || !b6ProjectId || !b6MissionId) return;
    const isCurrent = b6Scope.capture();
    const coverageRequest = ++b6CoverageRead.current;
    if (source === 'manual') setB6CoverageError(null);
    if (!isCurrent() || (missionRequest !== undefined && missionRequest !== b6Serial.current)) return;
    setB6CoverageReading(true);
    try {
      const coverage = await getDroneMissionCoverageM19(b6ProjectId, b6MissionId);
      if (!isCurrent() || coverageRequest !== b6CoverageRead.current ||
          (missionRequest !== undefined && missionRequest !== b6Serial.current)) return;
      if (coverage.missionId !== b6MissionId) throw new Error('b6_coverage_mission_changed');
      b6CoverageRef.current = coverage;
      setB6Coverage(coverage);
      setB6CoverageDenied(false);
      setB6CoverageError(null);
      setB6CoverageUpdatedAt(Date.now());
      return coverage;
    } catch (error) {
      if (!isCurrent() || coverageRequest !== b6CoverageRead.current ||
          (missionRequest !== undefined && missionRequest !== b6Serial.current)) return;
      const status = (error as { response?: { status?: number } } | null)?.response?.status;
      if (status === 401 || status === 403 || status === 404) {
        b6CoverageRef.current = null;
        setB6Coverage(null);
        setB6CoverageDenied(true);
        setB6CoverageError('Bạn không còn quyền xem độ phủ của chuyến bay này.');
      } else {
        setB6CoverageError(b6CoverageRef.current ? 'Chưa cập nhật được độ phủ. Đang hiển thị kết quả lần trước.' : 'Chưa cập nhật được độ phủ. Vui lòng thử lại.');
      }
    } finally {
      if (isCurrent() && coverageRequest === b6CoverageRead.current &&
          (missionRequest === undefined || missionRequest === b6Serial.current)) {
        setB6CoverageReading(false);
      }
    }
  }, [b6MissionId, b6ProjectId, b6Scope.capture, hasMission]);

  const loadB6Mission = useCallback(async () => {
    if (!hasMission || !b6ProjectId || !b6MissionId) return;
    const isCurrent = b6Scope.capture();
    const request = ++b6Serial.current;
    b6CoverageRead.current++;
    if (!isCurrent()) return;
    setB6Preview(null);
    setB6Loading(true);
    setB6Error(null);
    setB6Etag('');
    setB6Coverage(null);
    b6CoverageRef.current = null;
    setB6CoverageReading(false);
    setB6CoverageError(null);
    setB6CoverageDenied(false);
    setB6CoverageUpdatedAt(null);
    setB6Drones([]);
    setB6DroneCursor(null);
    setB6DronesLoading(false);
    setB6DronesError(false);
    b6SeenDroneCursors.current.clear();
    setB6RecoveryLegs([]);
    if (b6LoadedScope.current !== b6Scope.key) {
      setB6SelectedDroneId(null);
      setB6SelectedLegId(null);
      setB6DeclineReason('');
      setB6ResponseSheet(null);
      setB6ActionError(null);
      setB6ActionNotice(null);
      setB6Submitting(false);
      setB6PendingResponseScope(null);
      b6LoadedScope.current = b6Scope.key;
    }
    setB6DetailScope(b6Scope.key);
    try {
      const detail = await getDroneMissionDetailM16(b6ProjectId, b6MissionId);
      if (!isCurrent() || request !== b6Serial.current) return;
      if (detail.data.missionId !== b6MissionId) throw new Error('b6_mission_mismatch');
      setB6Mission(detail.data);
      setB6Etag(detail.etag);
      setB6SelectedLegId((prev) =>
        prev && detail.data.legs.some((l) => l.legId === prev)
          ? prev
          : detail.data.legs.find(leg => leg.legId === recoveryLegId)?.legId ?? detail.data.legs[0]?.legId ?? null,
      );
      if (hasNativeDroneB6Journal) {
        const recovered = await Promise.all(detail.data.legs.map(async ({ legId }) => {
          const journal = openDroneB6Journal({ projectId: b6ProjectId, missionId: b6MissionId, legId }, () => {
            if (!isCurrent() || request !== b6Serial.current) throw new Error('b6_upload_scope_changed');
          });
          try {
            return (await journal.readAttach())?.state === 'PENDING' ? legId : null;
          } catch {
            return null;
          }
        }));
        if (!isCurrent() || request !== b6Serial.current) return;
        setB6RecoveryLegs(recovered.filter((legId) => legId !== null));
      }
      if (hasNativeDroneB6Journal) {
        const responseJournal = openDroneB6ResponseJournal({ projectId: b6ProjectId, missionId: b6MissionId }, () => {
          if (!isCurrent() || request !== b6Serial.current) throw new Error('b6_response_scope_changed');
        });
        try {
          const saved = await responseJournal.readResponse();
          if (!isCurrent() || request !== b6Serial.current) return;
          const pending = saved?.state === 'PENDING' ? saved.request : null;
          setB6PendingResponseScope(pending ? b6Scope.key : null);
          setB6SelectedDroneId(pending?.droneId ?? null);
          if (pending?.decision === 'DECLINE') {
            setB6DeclineReason(pending.reason ?? '');
          }
        } catch {
          // Mission detail can still be read when local response storage is unavailable.
        }
      }
      if (!isCurrent() || request !== b6Serial.current) return;
      if (B6_OFFERED_STATES.has(detail.data.state?.toUpperCase())) {
        void loadB6Drones(null, request);
      }
      await readB6Coverage(request, 'initial');
    } catch {
      if (!isCurrent() || request !== b6Serial.current) return;
      setB6Mission(null);
      setB6Error('Không tải được chi tiết chuyến bay. Vui lòng thử lại.');
    } finally {
      if (isCurrent() && request === b6Serial.current) setB6Loading(false);
    }
  }, [hasMission, b6ProjectId, b6MissionId, b6Scope.capture, b6Scope.key, loadB6Drones, readB6Coverage, recoveryLegId]);

  useFocusEffect(useCallback(() => {
    if (!hasMission) return;
    void loadB6Mission();
    return () => {
      b6Serial.current++;
      setB6Preview(null);
    };
  }, [hasMission, loadB6Mission]));

  const b6Deadline = b6Mission && b6DetailScope === b6Scope.key ? nextDroneB6Deadline([b6Mission]) : Infinity;
  useFocusEffect(useCallback(() => scheduleDroneB6Deadline(b6Deadline, () => {
    if (!b6SubmittingLock.current) void loadB6Mission();
  }), [b6Deadline, loadB6Mission]));

  const closeClipPreview = useCallback(() => setB6Preview(null), []);
  const closeUnavailableClip = useCallback(() => {
    setB6Preview(null);
    setB6ActionNotice('Bản xem nhanh không còn khả dụng cho clip này.');
    void loadB6Mission();
  }, [loadB6Mission]);
  const recheckPreviewBinding = useCallback(async (signal: AbortSignal) => {
    const isCurrent = b6Scope.capture();
    if (!b6Preview || !isCurrent()) return false;
    const { data } = await getDroneMissionDetailM16(b6ProjectId, b6MissionId, signal);
    if (signal.aborted || !isCurrent() || data.missionId !== b6MissionId) return false;
    const clip = getDroneB6LegClip(data, b6Preview.legId);
    return clip?.clipId === b6Preview.clipId && clip.videoFileId === b6Preview.videoFileId;
  }, [b6Scope.capture, b6Preview, b6ProjectId, b6MissionId]);

  const handleB6Respond = async (decision?: 'ACCEPT' | 'DECLINE') => {
    const isCurrent = b6Scope.capture();
    if (b6SubmittingLock.current || !b6Mission || b6DetailScope !== b6Scope.key || !isCurrent()) return;
    if (decision && b6Mission.state.toUpperCase() !== 'OFFERED') return;
    const droneId = decision === 'ACCEPT' ? b6SelectedDroneId : null;
    const reason = decision === 'DECLINE' ? b6DeclineReason.trim() : null;

    b6SubmittingLock.current = true;
    setB6Submitting(true);
    setB6ActionError(null);
    setB6ActionNotice(null);
    let releaseJournal: (() => void) | null = null;

    try {
      const responseJournal = openDroneB6ResponseJournal({ projectId: b6ProjectId, missionId: b6MissionId }, () => {
        if (!isCurrent()) throw new DroneB6JournalError('b6_journal_scope_changed');
      });
      releaseJournal = responseJournal.acquire();
      const saved = await responseJournal.readResponse();
      if (!isCurrent()) return;
      const previous = saved?.state === 'PENDING' ? saved.request : null;
      setB6PendingResponseScope(previous ? b6Scope.key : null);

      if (previous && decision) {
        setB6ResponseSheet(null);
        setB6ActionError('Vui lòng đối soát phản hồi đã lưu trước khi gửi phản hồi khác.');
        return;
      }

      let request: DroneMissionResponseInputM17;
      if (previous) {
        try {
          const latest = await getDroneMissionDetailM16(b6ProjectId, b6MissionId);
          if (!isCurrent()) return;
          if (latest.data.missionId !== b6MissionId) throw new Error('b6_mission_mismatch');
        } catch {
          if (!isCurrent()) return;
          setB6ActionError('Chưa thể kiểm tra phản hồi đã lưu. Vui lòng tải lại chi tiết chuyến bay.');
          await loadB6Mission();
          return;
        }
        request = previous;
      } else {
        if (!decision) return;
        if (!isDroneB6MissionEtag(b6Etag)) {
          setB6ActionError('Chưa xác nhận được phiên bản chuyến bay. Vui lòng thử lại sau khi tải chi tiết.');
          await loadB6Mission();
          return;
        }
        if (decision === 'ACCEPT' && !b6Drones.some(drone => drone.droneId === droneId)) {
          setB6ActionError('Vui lòng chọn máy bay hợp lệ trước khi nhận chuyến bay.');
          return;
        }
        if (decision === 'DECLINE' && !reason) {
          setB6ActionError('Vui lòng nhập lý do từ chối chuyến bay.');
          return;
        }
        if (reason && reason.length > 1000) {
          setB6ActionError('Lý do từ chối tối đa 1.000 ký tự.');
          return;
        }
        request = { decision, droneId, reason, ifMatch: b6Etag, idempotencyKey: uuidv4() };
        await responseJournal.saveResponse({ state: 'PENDING', request });
        if (!isCurrent()) return;
        setB6PendingResponseScope(b6Scope.key);
        setB6ResponseSheet(null);
      }

      let receipt: Awaited<ReturnType<typeof respondToDroneMissionM17>>;
      try {
        receipt = await respondToDroneMissionM17(b6ProjectId, b6MissionId, request);
      } catch (err) {
        if (!isCurrent()) return;
        const result = classifyDroneB6WriteError(err);
        // The server checks access before looking up the original receipt.
        const operationRejected = result.kind === 'PRECONDITION_FAILED' || result.status === 422 ||
          (result.status === 409 && result.code === 'invalid_state');
        if (operationRejected) {
          await responseJournal.saveResponse({ state: 'REJECTED', request });
          if (!isCurrent()) return;
          setB6PendingResponseScope(null);
        }
        setB6ActionError(result.message);
        await loadB6Mission();
        return;
      }
      if (!isCurrent()) return;
      const expectedState = request.decision === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED';
      if (receipt?.data?.missionId !== b6MissionId || receipt.data.state !== expectedState ||
          (receipt.data.droneId ?? null) !== request.droneId || !isDroneB6MissionEtag(receipt.etag)) {
        setB6ActionError('Chưa xác nhận được phản hồi từ máy chủ. Vui lòng thử đối soát lại.');
        await loadB6Mission();
        return;
      }
      await responseJournal.saveResponse({ state: 'ACCEPTED', request });
      if (!isCurrent()) return;
      setB6PendingResponseScope(null);
      setB6ResponseSheet(null);
      setB6ActionNotice(request.decision === 'ACCEPT' ? 'Đã nhận chuyến bay.' : 'Đã từ chối chuyến bay.');
      await loadB6Mission();
    } catch (err) {
      if (!isCurrent()) return;
      if (err instanceof DroneB6JournalError && err.message === 'b6_journal_busy') return;
      setB6ActionError('Chưa thể lưu phản hồi trên thiết bị. Vui lòng thử lại.');
    } finally {
      releaseJournal?.();
      b6SubmittingLock.current = false;
      if (isCurrent()) setB6Submitting(false);
    }
  };

  const handleBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace(DRONE_REQUESTS);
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
      missingIntervals: b6Coverage ? b6Coverage.missingIntervals : null,
    });
  }, [b6Mission, b6SelectedLeg?.legId, b6Coverage]);
  const b6PrimaryNavTarget = useMemo(() => {
    if (!b6Mission?.route || !b6SelectedLeg) return null;
    return buildLegNavigationTarget(b6Mission.route.centerline, b6SelectedLeg, b6MiniGeometry?.totalLengthM);
  }, [b6Mission, b6SelectedLeg, b6MiniGeometry?.totalLengthM]);

  if (isSurveyRoute) {
    const result = surveyResult?.key === surveyScope.key ? surveyResult : null;
    const response = surveyResponse?.key === surveyScope.key ? surveyResponse : null;
    const decline = surveyDecline?.key === surveyScope.key ? surveyDecline : null;
    const awaitingResponse = Boolean(result?.data && surveyTaskCanRespond(result.data, result.etag));
    const canRespond = Boolean(awaitingResponse &&
      response?.ready && !response.pending);
    return (
      <SafeAreaScreen appearance="operator" scroll header={
        <AppHeader title="Chi tiết chuyến bay" subtitle="" variant="operatorCompact" showBack onBack={handleBack} />
      }>
        {!hasSurveyTask || !surveyScope.key ? (
          <EmptyState icon="error-outline" title="Không đọc được chuyến bay"
            message="Vui lòng quay lại danh sách để chọn chuyến bay trong phiên hiện tại."
            actionLabel="Quay lại danh sách" onAction={handleBack} />
        ) : result?.error ? (
          <EmptyState icon="error-outline" title="Không đọc được chuyến bay" message={result.error.message}
            actionLabel={result.error.canRetry ? 'Thử lại' : 'Quay lại danh sách'}
            onAction={result.error.canRetry ? () => void loadSurveyTask() : handleBack} />
        ) : result?.data ? (
          <>
          <Card style={[styles.heroCard, styles.b6HeroCard]}>
            <View style={styles.b6Overview}>
              <Text style={[typography.caption, styles.codeLabel]}>{operatorSurveyStatusLabel(result.data.status)}</Text>
              <Text accessibilityRole="header" style={styles.b6RouteTitle}>{result.data.projectName?.trim() || 'Chuyến bay khảo sát'}</Text>
              <View style={styles.b6FactsBox}>
                <View style={styles.b6FactRow}>
                  <Text style={styles.techLabel}>Hạn hoàn thành</Text>
                  <Text style={styles.techValue}>{formatOptionalDateTime(result.data.dueAt, 'Chưa có hạn')}</Text>
                </View>
              </View>
            </View>
            {canRespond && (
              <View style={styles.b6ActionGap}>
                <AnimatedPressable testID="survey-accept-task" accessibilityRole="button" disabled={response?.busy}
                  onPress={() => void handleSurveyResponse('accept')} style={styles.b6PrimaryBtn}>
                  <Text style={styles.b6PrimaryBtnText}>{response?.busy ? 'Đang gửi…' : 'Nhận chuyến bay'}</Text>
                </AnimatedPressable>
                <AnimatedPressable testID="survey-open-decline" accessibilityRole="button" disabled={response?.busy}
                  onPress={() => setSurveyDecline({ key: result.key, reason: '' })} style={styles.b6SecondaryBtn}>
                  <Text style={styles.b6SecondaryBtnText}>Từ chối chuyến bay</Text>
                </AnimatedPressable>
              </View>
            )}
            <AnimatedPressable testID="survey-open-map" accessibilityRole="button"
              onPress={() => {
                if (surveyAuthority()?.isCurrent()) router.push({ pathname: DRONE_SURVEY_MAP,
                  params: { projectId: result.data!.projectId, surveyTaskId: result.data!.id } });
              }} style={styles.b6SecondaryBtn}>
              <Text style={styles.b6SecondaryBtnText}>Bản đồ tuyến bay</Text>
            </AnimatedPressable>
          </Card>
          <SurveyDatasetPanel key={result.key} authorize={surveyAuthority} etag={result.etag ?? null}
            writable={result.data.status === 'ACCEPTED' || result.data.status === 'IN_PROGRESS'}
            onSubmitted={() => void loadSurveyTask()} />
          </>
        ) : (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.primary} />
            <Text style={[typography.caption, styles.loadingText]}>Đang đọc chi tiết chuyến bay…</Text>
          </View>
        )}
        {response?.ready && response.pending && response.replayEtag && (
          <AnimatedPressable testID="survey-reconcile-response" accessibilityRole="button" disabled={response.busy}
            onPress={() => void handleSurveyResponse()} style={styles.b6SecondaryBtn}>
            <Text style={styles.b6SecondaryBtnText}>{response.busy ? 'Đang đối soát…' : 'Đối soát phản hồi'}</Text>
          </AnimatedPressable>
        )}
        {(response?.message || response?.pending) && (
          <Text accessibilityRole="alert" style={styles.techNote}>
            {response.message ?? 'Chưa xác nhận được phản hồi trước đó.'}
          </Text>
        )}
        {canRespond && decline && (
          <DroneSheet title="Từ chối chuyến bay" testID="survey-decline-sheet" onClose={() => setSurveyDecline(null)}>
            <Text style={styles.techNote}>Lý do từ chối</Text>
            <TextInput testID="survey-decline-reason" value={decline.reason}
              onChangeText={reason => setSurveyDecline({ key: decline.key, reason })}
              maxLength={1000} accessibilityLabel="Lý do từ chối" placeholder="Nhập lý do từ chối"
              placeholderTextColor={colors.secondary} multiline style={styles.b6Input} />
            <AnimatedPressable testID="survey-decline-task" accessibilityRole="button"
              disabled={response?.busy || !decline.reason.trim()} onPress={() => void handleSurveyResponse('decline')}
              style={styles.b6PrimaryBtn}>
              <Text style={styles.b6PrimaryBtnText}>Xác nhận từ chối</Text>
            </AnimatedPressable>
          </DroneSheet>
        )}
      </SafeAreaScreen>
    );
  }

  if (!hasMission) {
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

  const canRespond = Boolean(
    b6Mission?.state?.toUpperCase() === 'OFFERED',
  );
  const hasPendingResponse = Boolean(b6Scope.key && b6PendingResponseScope === b6Scope.key);
  const canStartResponse = canRespond && !hasPendingResponse;
  const isDeclinedOrCancelled = Boolean(
    b6Mission && ['DECLINED', 'CANCELLED'].includes(b6Mission.state?.toUpperCase()),
  );
  const { submitted, checked } = b6Mission ? getDroneB6ClipCounts(b6Mission, b6Coverage) : { submitted: 0, checked: 0 };
  const totalLegs = b6Mission?.legs.length ?? 0;
  const coveragePending = Boolean(b6Coverage?.legs.some((leg) => ['CHECKING', 'VALIDATING'].includes(leg.state.toUpperCase())));
  const coverageFailure = Boolean(b6Coverage?.legs.some((leg) => ['GPS_GAP', 'SUPPLEMENT_REQUIRED', 'NEEDS_SUPPLEMENT', 'NEEDS_REPLACEMENT', 'FAILED', 'REJECTED'].includes(leg.state.toUpperCase())));
  const coverageNeedsAction = Boolean(
    !coveragePending && b6Coverage && submitted > 0 &&
    (Boolean(b6Mission?.supplements.length) || coverageFailure || (submitted === totalLegs && b6Coverage.missingIntervals.length > 0)),
  );
  const hasPositionPlan = b6Mission?.planMode === 'MISSION_POSITIONS';
  const selectedDroneName = b6Mission?.droneName?.trim()
    || (canRespond && b6Drones.find(drone => drone.droneId === b6SelectedDroneId)?.displayName)
    || (canRespond ? 'Chưa chọn' : 'Chưa có tên thiết bị');
  const ownDetail = b6DetailScope === b6Scope.key && b6Scope.key;
  const currentPreviewClip = b6Preview && b6Mission && ownDetail
    ? getDroneB6LegClip(b6Mission, b6Preview.legId)
    : null;
  const routeTitle = b6Mission?.routeName?.trim() || 'Chi tiết chuyến bay';
  const missionCode = readPm13Code(b6Mission?.missionCode);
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
        totalLegs > 0 && submitted === totalLegs
          ? '2. Đã nộp đủ các chặng'
          : coveragePending
            ? '2. Đang kiểm tra độ phủ'
            : coverageNeedsAction
            ? '2. Nộp bù chặng thiếu độ phủ'
            : '2. Bay & nộp clip từng chặng',
      sub: `${submitted}/${totalLegs} clip đã nộp`,
    },
    {
      title: '3. Xác nhận độ phủ toàn tuyến',
      sub:
        b6Coverage?.complete && b6Coverage.missingIntervals.length === 0
          ? 'Đã xác nhận đủ độ phủ toàn tuyến'
          : 'Chờ đủ độ phủ các chặng trên tuyến',
    },
  ];

  return (
    <SafeAreaScreen
      appearance="operator"
      scroll
      header={<AppHeader title="Chi tiết chuyến bay" subtitle={ownDetail && b6Mission
        ? `${totalLegs} chặng${routeLengthLabel ? ` · ${routeLengthLabel}` : ''}` : ''}
        variant="operatorCompact" showBack onBack={handleBack} />}
    >
      {b6Loading || b6DetailScope !== b6Scope.key || !b6Scope.key ? (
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
          <Card style={[styles.heroCard, styles.b6HeroCard]}>
            <View style={styles.b6MiniMapBox}>
              {b6MiniGeometry?.center ? (
                <RoadGuardMapLibre
                  appearance="operator"
                  key={`${b6Scope.key}:mini:${b6SelectedLeg?.legId ?? 'all'}`}
                  style={styles.b6MiniMapCanvas}
                  interactive={false}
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
              {b6MiniGeometry?.center && <View pointerEvents="none" style={styles.b6MiniMapBar}>
                <MaterialIcons name="place" size={16} color={colors.accentText} />
                <Text style={styles.b6PlaceText}>{`${totalLegs} chặng${routeLengthLabel ? ` · ${routeLengthLabel}` : ''}`}</Text>
              </View>}
              <AnimatedPressable
                  testID="b6-open-survey-map"
                  accessibilityRole="button"
                  accessibilityLabel="Mở rộng bản đồ"
                  onPress={() =>
                    router.push({
                      pathname: DRONE_SURVEY_MAP,
                      params: { projectId: b6ProjectId, missionId: b6MissionId,
                        ...(b6SelectedLeg && b6SelectedLeg.legId !== b6Mission.legs[0]?.legId ? { legId: b6SelectedLeg.legId } : {}) },
                    })
                  }
                  style={[styles.b6ExpandBtn, styles.b6MapButton]}
                >
                  <MaterialIcons name="open-in-full" size={16} color={colors.primaryDark} />
                  <Text style={styles.b6ExpandText}>Bản đồ</Text>
                </AnimatedPressable>
            </View>

            <View style={styles.b6Overview}>
              <Text style={[typography.caption, styles.codeLabel]}>{b6MissionStateLabel(b6Mission.state)}</Text>
              <Text accessibilityRole="header" style={styles.b6RouteTitle}>{routeTitle}</Text>
              {missionCode ? <AnimatedPressable
                testID="b6-copy-mission-code"
                accessibilityRole="button"
                accessibilityLabel="Sao chép mã chuyến bay"
                onPress={() => {
                  if (!b6Scope.capture()()) return;
                  Clipboard.setString(missionCode);
                  AccessibilityInfo.announceForAccessibility('Đã sao chép mã chuyến bay');
                }}
                style={styles.b6CopyCode}
              >
                <Text style={styles.b6Code}>{`Mã chuyến ${missionCode}`}</Text>
                <MaterialIcons name="content-copy" size={16} color={colors.accentText} />
              </AnimatedPressable> : <View style={styles.b6CopyCode}><Text style={styles.b6Code}>Chuyến bay khảo sát</Text></View>}

            {/* Map legend (Preview lines 2376–2380) */}
            <View style={styles.b6LegendRow}>
              <Text style={styles.techNote}><Text style={styles.b6GoodMark}>━</Text> Đạt</Text>
              <Text style={styles.techNote}><Text style={styles.b6WarningMark}>━</Text> Cần xử lý</Text>
              <Text style={styles.techNote}><Text style={styles.b6GapMark}>┄</Text> Thiếu độ phủ</Text>
            </View>

            {/* Coverage / gap banner (Preview lines 2338–2340) */}
            {b6Coverage && b6Coverage.missingIntervals.length > 0 ? (
              <View style={[styles.b6NoticeBox, styles.b6GapBox]}>
                <Text style={[typography.labelLg, styles.b6GapMark]}>Thiếu độ phủ</Text>
                {b6Coverage.missingIntervals.map((gap, idx) => (
                  <Text key={`${gap.stripId}-${gap.fromM}-${gap.toM}-${idx}`} style={[styles.techNote, styles.b6GapMark]}>
                    • {droneB6StripLabel(gap.stripId)}: {gap.fromM}–{gap.toM} m
                  </Text>
                ))}
              </View>
            ) : b6Coverage?.complete ? (
              <View style={styles.b6NoticeBox}>
                <Text style={styles.techNote}>
                  Đã xác nhận đủ độ phủ toàn tuyến.
                </Text>
              </View>
            ) : null}

            {/* Task facts (Preview lines 2383–2388) */}
            <View style={styles.b6FactsBox}>
              <View style={styles.b6FactRow}>
                <Text style={styles.techLabel}>Thiết bị bay</Text>
                <Text style={styles.techValue}>{selectedDroneName}</Text>
              </View>
              {b6Mission.droneId ? (
                <View style={styles.b6FactRow}>
                  <Text style={styles.techLabel}>Mã thiết bị</Text>
                  <DisplayCodeText value={b6Mission.droneId} label={displayCode(b6Mission.droneId)} style={styles.techValue} />
                </View>
              ) : null}
              <View style={styles.b6FactRow}>
                <Text style={styles.techLabel}>Thời gian giao</Text>
                <Text style={styles.techValue}>{formatOptionalDateTime(b6Mission.assignedAt, 'Chưa có thông tin')}</Text>
              </View>
              <View style={styles.b6FactRow}>
                <Text style={styles.techLabel}>Hạn hoàn thành</Text>
                <Text style={styles.techValue}>{formatOptionalDateTime(b6Mission.dueAt, 'Chưa có hạn')}</Text>
              </View>
              <View style={styles.b6FactRow}>
                <Text style={styles.techLabel}>Đã nhận lúc</Text>
                <Text style={styles.techValue}>{formatOptionalDateTime(b6Mission.acceptedAt, 'Chưa có dữ liệu')}</Text>
              </View>
              <View style={styles.b6FactRow}>
                <Text style={styles.techLabel}>Nộp đủ lần đầu</Text>
                <Text style={styles.techValue}>{formatOptionalDateTime(b6Mission.firstSubmittedAt, 'Chưa có dữ liệu')}</Text>
              </View>
              <View style={styles.b6FactRow}>
                <Text style={styles.techLabel}>Tình trạng thời hạn</Text>
                <Text testID="b6-deadline-state" style={[styles.techValue, b6Mission.isLate === true && styles.b6GapMark]}>
                  {b6Mission.isLate === true ? (b6Mission.firstSubmittedAt ? 'Nộp trễ' : 'Quá hạn')
                    : b6Mission.isLate === false ? (b6Mission.firstSubmittedAt ? 'Nộp đúng hạn' : 'Chưa quá hạn')
                    : 'Chưa xác định'}
                </Text>
              </View>
              <View style={styles.b6FactRow}>
                <Text style={styles.techLabel}>Tiến độ chặng</Text>
                <View style={styles.b6ProgressValues}>
                  <Text testID="b6-submitted-progress" style={styles.techValue}>{`${submitted}/${totalLegs} clip đã nộp`}</Text>
                  <Text testID="b6-leg-progress" style={styles.techValue}>{`${checked}/${totalLegs} clip đã qua kiểm tra`}</Text>
                </View>
              </View>
            </View>

            {/* Timeline (Preview line 2389) */}
            <View testID="b6-mission-timeline" style={styles.b6TimelineBox}>
              <Text style={[typography.bodyMd, styles.medium]}>Tiến trình chuyến bay</Text>
              {timelineSteps.map((step, idx) => (
                <View key={step.title} style={styles.b6TimelineItem}>
                  <MaterialIcons name={idx === 0 && !canRespond && !isDeclinedOrCancelled ? 'check-circle-outline' : idx === 0 ? 'schedule' : idx === 1 ? 'description' : 'fact-check'}
                    size={18} color={idx === 0 && !canRespond && !isDeclinedOrCancelled ? colors.positive : colors.accentText} />
                  <View style={styles.b6TimelineCopy}>
                    <Text style={[typography.caption, styles.medium]}>{step.title}</Text>
                    <Text style={styles.techNote}>{step.sub}</Text>
                  </View>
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
                      params: { projectId: b6ProjectId, missionId: b6MissionId,
                        ...(b6SelectedLeg && b6SelectedLeg.legId !== b6Mission.legs[0]?.legId ? { legId: b6SelectedLeg.legId } : {}) },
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
            </View>
          </Card>

          {/* Response card (Preview lines 2316–2335) */}
          {canStartResponse ? (
            <Card style={styles.scopeCard}>
              <Text style={[typography.titleMd, styles.sectionTitle]}>Phản hồi chuyến bay</Text>
              <AnimatedPressable testID="b6-pick-equipment" accessibilityRole="button" disabled={b6Submitting}
                onPress={() => setB6ResponseSheet('equipment')} style={styles.b6ChoiceRow}>
                <MaterialIcons name="flight-takeoff" size={21} color={colors.accentText} />
                <View style={styles.b6TimelineCopy}>
                  <Text style={styles.techNote}>Thiết bị bay</Text>
                  <Text style={[typography.bodyMd, styles.medium]}>{b6SelectedDroneId ? selectedDroneName : 'Chọn thiết bị bay'}</Text>
                </View>
                <MaterialIcons name="expand-more" size={21} color={colors.neutral} />
              </AnimatedPressable>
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
                <AnimatedPressable
                  testID="b6-open-decline"
                  accessibilityRole="button"
                  accessibilityLabel="Từ chối chuyến bay"
                  disabled={b6Submitting}
                  onPress={() => { setB6ActionError(null); setB6ResponseSheet('decline'); }}
                  style={styles.b6SecondaryBtn}
                >
                  <Text style={styles.b6SecondaryBtnText}>Từ chối chuyến bay</Text>
                </AnimatedPressable>
              </View>
            </Card>
          ) : null}

          {hasPendingResponse && (
            <Card style={styles.scopeCard}>
              <AnimatedPressable testID="b6-reconcile-response" accessibilityRole="button"
                disabled={b6Submitting} onPress={() => void handleB6Respond()} style={styles.b6SecondaryBtn}>
                <Text style={styles.b6SecondaryBtnText}>{b6Submitting ? 'Đang đối soát…' : 'Đối soát phản hồi'}</Text>
              </AnimatedPressable>
            </Card>
          )}
          {canStartResponse && b6ResponseSheet === 'equipment' && (
            <DroneSheet title="Chọn thiết bị bay" testID="b6-equipment-sheet" onClose={() => setB6ResponseSheet(null)}>
              {b6Drones.map(droneItem => {
                const selected = b6SelectedDroneId === droneItem.droneId;
                return (
                  <AnimatedPressable key={droneItem.droneId} testID={`b6-drone-${droneItem.droneId}`}
                    accessibilityRole="radio" accessibilityState={{ checked: selected }}
                    onPress={() => { setB6SelectedDroneId(droneItem.droneId); setB6ActionError(null); setB6ResponseSheet(null); }}
                    style={[styles.b6ChoiceRow, selected && styles.b6ChoiceSelected]}>
                    <MaterialIcons name="flight-takeoff" size={22} color={colors.accentText} />
                    <Text style={[typography.bodyMd, styles.medium, styles.b6TimelineCopy]}>{droneItem.displayName}</Text>
                    <MaterialIcons name={selected ? 'radio-button-checked' : 'radio-button-unchecked'} size={20} color={colors.accentText} />
                  </AnimatedPressable>
                );
              })}
              {b6DronesLoading && <ActivityIndicator color={colors.primary} accessibilityLabel="Đang tải thiết bị" />}
              {b6DronesError && <Text accessibilityRole="alert" style={styles.techNote}>Không tải được danh sách thiết bị. Hãy thử lại.</Text>}
              {!b6DronesLoading && !b6DronesError && !b6DroneCursor && b6Drones.length === 0 &&
                <Text style={styles.techNote}>Chưa có thiết bị phù hợp cho chuyến này.</Text>}
              {(b6DroneCursor || b6DronesError) && (
                <AnimatedPressable testID="b6-load-eligible-drones" accessibilityRole="button"
                  disabled={b6DronesLoading}
                  onPress={() => void loadB6Drones(b6DroneCursor, b6Serial.current)}
                  style={styles.b6SecondaryBtn}>
                  <Text style={styles.b6SecondaryBtnText}>{b6DronesError ? 'Tải lại thiết bị' : 'Tải thêm thiết bị'}</Text>
                </AnimatedPressable>
              )}
            </DroneSheet>
          )}
          {canStartResponse && b6ResponseSheet === 'decline' && (
            <DroneSheet title="Từ chối chuyến bay" testID="b6-decline-sheet" onClose={() => { if (!b6Submitting) setB6ResponseSheet(null); }}>
              <Text style={styles.techNote}>Nhập lý do để xác nhận từ chối chuyến bay.</Text>
              <TextInput testID="b6-decline-reason-input" value={b6DeclineReason} onChangeText={setB6DeclineReason}
                maxLength={1000}
                accessibilityLabel="Lý do từ chối" placeholder="Nhập lý do từ chối" placeholderTextColor={colors.secondary}
                editable={!b6Submitting} multiline style={styles.b6Input} />
              {b6ActionError && <Text accessibilityRole="alert" style={[styles.techNote, styles.b6GapMark]}>{b6ActionError}</Text>}
              <AnimatedPressable testID="b6-decline-mission" accessibilityRole="button"
                disabled={b6Submitting} onPress={() => void handleB6Respond('DECLINE')} style={styles.b6PrimaryBtn}>
                <Text style={styles.b6PrimaryBtnText}>{b6Submitting ? 'Đang gửi…' : 'Xác nhận từ chối'}</Text>
              </AnimatedPressable>
            </DroneSheet>
          )}
          {b6ActionError && (!canStartResponse || b6ResponseSheet !== 'decline') ? (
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
                  testID="b6-refresh-coverage-detail"
                  accessibilityRole="button"
                  accessibilityLabel="Cập nhật kết quả độ phủ"
                  disabled={b6CoverageReading}
                  accessibilityState={{ busy: b6CoverageReading, disabled: b6CoverageReading }}
                  onPress={() => void readB6Coverage()}
                  style={styles.b6ExpandBtn}
                >
                  <Text style={styles.b6ExpandText}>{b6CoverageReading ? 'Đang cập nhật…' : 'Cập nhật kết quả độ phủ'}</Text>
                </AnimatedPressable>
              ) : null}
            </View>
            <Text testID="b6-coverage-status" accessibilityLiveRegion="polite" style={styles.techNote}>
              {b6CoverageError
                ?? (b6CoverageUpdatedAt ? `Cập nhật lúc ${formatOptionalDateTime(new Date(b6CoverageUpdatedAt).toISOString(), 'vừa xong')}` : b6CoverageDenied ? 'Không có quyền xem độ phủ.' : 'Chưa có kết quả độ phủ.')}
            </Text>
            {recoveryLegId && !b6Mission.legs.some(leg => leg.legId === recoveryLegId) ? (
              <Text style={styles.techNote}>Chặng đã lưu không còn trong chuyến hiện tại. Tiến trình trên máy vẫn được giữ.</Text>
            ) : null}
            {groupDroneB6Legs(b6Mission.legs, b6Mission.planMode).map(group => {
              const firstLeg = group[0];
              const legRows = group.map(leg => {
                const idx = b6Mission.legs.indexOf(leg);
                const stripLabel = hasPositionPlan ? droneB6PositionLabel(leg.stripId) : droneB6StripLabel(leg.stripId);
                const clip = getDroneB6LegClip(b6Mission, leg.legId);
                const covLeg = b6Coverage?.legs.find(l => l.legId === leg.legId && l.clipId === clip?.clipId);
                const videoFileId = Platform.OS !== 'web' && b6Mission.missionId === b6MissionId ? clip?.videoFileId : null;
                const supplement = b6Mission.supplements.find((sup) => sup.legId === leg.legId);
                const upload = getDroneB6LegUpload(b6Mission, leg.legId, b6Coverage);
                const recoverPendingClip = b6RecoveryLegs.includes(leg.legId);
                const uploadLabel = recoverPendingClip ? 'Kiểm tra lại yêu cầu'
                  : upload?.action === 'REPLACE_VIDEO' ? 'Thay MP4 của chặng' : 'Tải & gắn clip chặng này';
                const clipDescription = describeDroneB6Clip(covLeg ? covLeg.state : clip?.state, covLeg ? covLeg.reason : clip?.reason);
                const nav = buildLegNavigationTarget(b6Mission.route.centerline, leg, b6MiniGeometry?.totalLengthM);
                const isSelected = b6SelectedLeg?.legId === leg.legId;
                return (
                  <View key={leg.legId} style={[
                    styles.b6LegCard,
                    hasPositionPlan && leg.parentLegId && styles.b6PositionChild,
                    isSelected && styles.b6LegSelected,
                  ]}>
                    <AnimatedPressable
                      testID={`b6-select-leg-${leg.legId}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Chọn chặng ${idx + 1} trên bản đồ`}
                      accessibilityState={{ selected: isSelected }}
                      onPress={() => setB6SelectedLegId(leg.legId)}
                      style={styles.b6LegHeader}
                    >
                      <Text style={[typography.bodyMd, styles.medium]}>
                        {`Chặng ${idx + 1} · ${leg.fromM}–${leg.toM} m${leg.parentLegId ? ' (Chặng con bổ sung)' : ''}`}
                      </Text>
                      <Text style={styles.techNote}>
                        {`${stripLabel} · ${clipDescription.label}`}
                      </Text>
                    </AnimatedPressable>
                    {leg.legId === recoveryLegId ? <Text style={styles.techNote}>Chặng mở từ Đồng bộ clip</Text> : null}
                    {clipDescription.message && <Text style={styles.techNote}>{clipDescription.message}</Text>}
                    {supplement ? (
                      <Text style={styles.techNote}>
                        {`Yêu cầu bổ sung (${b6SupplementLabel(supplement.action)}): ${supplement.reason}`}
                      </Text>
                    ) : null}
                    <View style={styles.b6LegActions}>
                      {clip && videoFileId ? (
                        <AnimatedPressable
                          testID={`b6-preview-clip-${leg.legId}`}
                          accessibilityRole="button"
                          accessibilityLabel={`Xem clip chặng ${idx + 1} · ${stripLabel}`}
                          onPress={() => setB6Preview({ legId: leg.legId, clipId: clip.clipId, videoFileId, legTitle: `Chặng ${idx + 1}` })}
                          style={[styles.b6SecondaryBtn, styles.b6PreviewButton]}
                        >
                          <MaterialIcons name="play-circle-outline" size={18} color={colors.accentText} />
                          <Text style={styles.b6SecondaryBtnText}>Xem clip đã nộp</Text>
                        </AnimatedPressable>
                      ) : null}
                      {upload || recoverPendingClip ? (
                        <AnimatedPressable
                          testID={`b6-attach-leg-${leg.legId}`}
                          accessibilityRole="button"
                          accessibilityLabel={uploadLabel}
                          onPress={() =>
                            router.push({
                              pathname: DRONE_UPLOAD,
                              params: {
                                projectId: b6ProjectId,
                                missionId: b6MissionId,
                                legId: leg.legId,
                                legDisplay: `Chặng ${idx + 1} · ${leg.fromM}–${leg.toM} m`,
                                stripDisplay: leg.stripId,
                                parentLegId: leg.parentLegId ?? '',
                                uploadTargetId: b6Mission.uploadTargetId,
                                geometryVersion: b6Mission.route.geometryVersion,
                                etag: b6Etag,
                                supplementAction: upload?.action ?? '',
                                replacesClipId: upload?.replacesClipId ?? '',
                                recoverPendingClip: recoverPendingClip ? 'yes' : undefined,
                              },
                            })
                          }
                          style={styles.b6PrimaryBtn}
                        >
                          <Text style={styles.b6PrimaryBtnText}>
                            {uploadLabel}
                          </Text>
                        </AnimatedPressable>
                      ) : null}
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
              });
              return hasPositionPlan ? (
                <View key={firstLeg.legId} testID="b6-position-group" style={styles.b6PositionGroup}>
                  <Text accessibilityRole="header" style={[typography.labelLg, styles.medium]}>
                    {`Lý trình ${firstLeg.fromM}–${firstLeg.toM} m`}
                  </Text>
                  {legRows}
                </View>
              ) : <React.Fragment key={firstLeg.legId}>{legRows}</React.Fragment>;
            })}
          </Card>
          {b6Preview && currentPreviewClip?.clipId === b6Preview.clipId && currentPreviewClip.videoFileId === b6Preview.videoFileId ? (
            <DroneB6ClipPreview
              key={`${b6Scope.key}:${b6Preview.legId}:${b6Preview.clipId}:${b6Preview.videoFileId}`}
              videoFileId={b6Preview.videoFileId}
              legTitle={b6Preview.legTitle}
              captureScope={b6Scope.capture}
              recheckBinding={recheckPreviewBinding}
              onUnavailable={closeUnavailableClip}
              onClose={closeClipPreview}
            />
          ) : null}
        </>
      )}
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
  b6ChoiceRow: { minHeight: 48, alignItems: 'center', flexDirection: 'row', gap: 10, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  b6ChoiceSelected: { borderColor: colors.primary, backgroundColor: colors.accentSoft },
  b6ActionGap: { gap: 10, marginTop: 8 },
  b6Input: { ...typography.bodyMd, minHeight: 82, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, color: colors.neutral, backgroundColor: colors.shell, textAlignVertical: 'top' },
  b6LegCard: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12, marginTop: 12, gap: 6 },
  b6PositionGroup: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, marginTop: spacing.sm, padding: spacing.sm },
  b6PositionChild: { marginLeft: spacing.sm },
  b6LegActions: { gap: 8, marginTop: 6 },
  b6PrimaryBtn: { minHeight: 48, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  b6PrimaryBtnText: { ...typography.bodyMd, fontFamily: 'Roboto-Medium', color: colors.onPrimary },
  b6SecondaryBtn: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.shell, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  b6SecondaryBtnText: { ...typography.bodyMd, fontFamily: 'Roboto-Medium', color: colors.neutral },
  b6HeroCard: { padding: 0, borderRadius: 22, overflow: 'hidden' },
  b6Overview: { padding: 15, gap: 10 },
  b6CopyCode: { minHeight: 48, flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', gap: 8, paddingHorizontal: 12, backgroundColor: colors.accentSoft, borderRadius: 10 },
  b6Code: { ...typography.caption, color: colors.accentText, fontFamily: 'monospace', flexShrink: 1 },
  b6PreviewButton: { flexDirection: 'row', gap: 8 },
  b6ProgressValues: { flex: 1, minWidth: 0, gap: 4 },
  b6RouteTitle: { ...typography.labelLg, color: colors.neutral },
  b6MiniMapBox: { overflow: 'hidden', backgroundColor: colors.surfaceAlt, position: 'relative' },
  b6MiniMapCanvas: { height: 150, width: '100%' },
  b6MiniMapFallback: { minHeight: 96, padding: 12, justifyContent: 'center' },
  b6MiniMapBar: { position: 'absolute', left: 10, top: 10, maxWidth: '86%', flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 9, paddingVertical: 6, backgroundColor: colors.surface, borderRadius: 12, gap: 4 },
  b6MapButton: { position: 'absolute', bottom: 10, right: 10, backgroundColor: colors.surface },
  b6PlaceText: { ...typography.caption, fontFamily: 'Roboto-Medium', color: colors.neutral },
  b6ExpandBtn: { minHeight: 48, paddingHorizontal: 12, borderRadius: 10, backgroundColor: colors.accentSoft, flexDirection: 'row', alignItems: 'center', gap: 6 },
  b6ExpandText: { ...typography.caption, fontFamily: 'Roboto-Medium', color: colors.primaryDark },
  b6LegendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  b6GoodMark: { color: colors.positive },
  b6WarningMark: { color: colors.accentText },
  b6GapMark: { color: colors.negative },
  b6GapBox: { backgroundColor: colors.shell },
  b6NoticeBox: { backgroundColor: colors.surfaceAlt, borderRadius: 10, padding: 10, gap: 4, marginBottom: 10 },
  b6FactsBox: { gap: 0 },
  b6FactRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', paddingVertical: 9, columnGap: 8, rowGap: 4,
    borderBottomWidth: 1, borderBottomColor: colors.border },
  b6TimelineBox: { padding: 12, gap: 8, backgroundColor: colors.shell, borderRadius: 15 },
  b6TimelineItem: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingVertical: 5 },
  b6TimelineCopy: { flex: 1, minWidth: 0 },
  b6PairRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  b6LegSelected: { backgroundColor: colors.surfaceAlt, borderRadius: 10, padding: 10 },
  b6LegHeader: { minHeight: 48, justifyContent: 'center', gap: 2 },
});
