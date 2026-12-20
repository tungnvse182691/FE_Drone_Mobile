import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { SafeAreaScreen } from '../SafeAreaScreen';
import { AppHeader } from '../AppHeader';
import { Card } from '../Card';
import { Button } from '../Button';
import { CrewTaskStatus } from '../CrewTaskStatus';
import { warmColors as colors, spacing, warmTypography as typography } from '../../design-tokens';
import { RoleCode } from '../../types/enums';
import { useAuthStore } from '../../store/auth';
import { currentQueueIdentity, sameQueueIdentity } from '../../offline/upload-queue';
import { detectCrewR4Online } from '../../hooks/useCrewR4TaskFlow';
import {
  getFieldInspectionTaskDetailReal, isCrewResourceId, validateCrewTaskDetail,
} from '../../api/crewApi';
import { isFieldPointParent } from '../../api/crewFieldPointParent';
import { CrewFieldParentRejectionRecovery, CrewFieldPointWorkflow } from './CrewFieldPointWorkflow';
import { crewTaskKindPresentation } from './crewHomeTones';
import { displayCode, readCrewTaskCode } from '../../utils/display-code';

interface CrewInspectionTaskReadPanelProps {
  projectId: string;
  taskId: string;
  assignmentId?: string;
  normalItemId?: string;
  normalPackageId?: string;
}

function formatDateTimeVn(value?: string | null): string {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Chưa có hạn';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(new Date(value));
  } catch {
    return 'Chưa có hạn';
  }
}

function stateLabel(state: string, fallback = 'Đang cập nhật'): string {
  const labels: Record<string, string> = {
    NEWASSIGNED: 'Chờ nhận nhiệm vụ', ACCEPTED: 'Đã nhận nhiệm vụ', INPROGRESS: 'Đang thực hiện',
    IN_PROGRESS: 'Đang thực hiện', SUBMITTED: 'Chờ duyệt kết quả', COMPLETED: 'Hoàn thành nhiệm vụ',
    DECLINED: 'Đã từ chối', REJECTED: 'Đã từ chối', CANCELLED: 'Đã hủy',
  };
  return labels[state.toUpperCase()] ?? fallback;
}

function classifyReadError(error: unknown): { status?: number; message?: string } {
  const response = (error as { response?: { status?: number; data?: { message?: string } } } | null)?.response;
  return { status: response?.status, message: response?.data?.message };
}

export function CrewInspectionTaskReadPanel({ projectId, taskId, assignmentId, normalItemId, normalPackageId }: CrewInspectionTaskReadPanelProps) {
  const auth = useAuthStore(state => state);
  const owner = auth.user?.role_code === RoleCode.REPAIR_CREW ? currentQueueIdentity() : null;
  const enabled = owner?.role === RoleCode.REPAIR_CREW && isCrewResourceId(projectId) && isCrewResourceId(taskId)
    && (assignmentId === undefined || isCrewResourceId(assignmentId));
  const query = useQuery({
    queryKey: ['crew-inspection-task', owner?.scope, owner?.environment, projectId, taskId, assignmentId, normalItemId, normalPackageId],
    enabled, retry: false, gcTime: 0, refetchOnMount: 'always',
    queryFn: async ({ signal }) => {
      if (!enabled || !owner || !sameQueueIdentity(owner)) throw Error('crew_task_read_superseded');
      if (!detectCrewR4Online()) throw Error('crew_inspection_detail_offline');
      signal.throwIfAborted();
      let sessionChanged = false;
      const unsubscribe = useAuthStore.subscribe(() => { if (!sameQueueIdentity(owner)) sessionChanged = true; });
      try {
        const result = await getFieldInspectionTaskDetailReal(projectId, taskId, signal, { trackAssignmentEnd: false });
        signal.throwIfAborted();
        if (sessionChanged || !sameQueueIdentity(owner)) throw Error('crew_task_read_superseded');
        if (!/^"[A-Za-z0-9+/]{11}="$/.test(result.etag)) throw Error('crew_version_or_identity_invalid');
        validateCrewTaskDetail(result.data, result.etag, projectId, taskId, owner.actor);
        if ((normalItemId !== undefined || normalPackageId !== undefined) &&
            (!assignmentId || !isCrewResourceId(normalItemId) || !isCrewResourceId(normalPackageId) ||
             result.data.mode !== 'NORMAL' || result.data.repairContext?.mode !== 'NORMAL' ||
             result.data.repairContext.itemId !== normalItemId || result.data.repairContext.packageId !== normalPackageId))
          throw Error('field_assignment_reassigned');
        if (!isCrewResourceId(result.data.assignmentId) ||
            (assignmentId && result.data.assignmentId.toLowerCase() !== assignmentId.toLowerCase())) {
          throw Error('field_assignment_reassigned');
        }
        return result.data;
      } finally {
        unsubscribe();
      }
    },
  });
  const current = !!owner && sameQueueIdentity(owner);
  const detail = enabled && current && !query.isError ? query.data : undefined;
  const fieldScope = detail && isFieldPointParent(detail) && isCrewResourceId(detail.assignmentId)
    ? { projectId: detail.projectId, taskId: detail.id, assignmentId: detail.assignmentId } : null;
  const kind = crewTaskKindPresentation({ rawMode: detail?.mode ?? '', title: '' });
  const storedTaskCode = readCrewTaskCode(detail?.taskCode);
  const codeLabel = storedTaskCode ? displayCode(storedTaskCode, { prefix: 'FIELD' }) : kind.title;
  const failure = classifyReadError(query.error);
  const readError = !enabled || !current ? owner ? 'Thiếu thông tin để mở nhiệm vụ.' : 'Vui lòng đăng nhập bằng tài khoản đội sửa chữa.'
    : query.error?.message === 'crew_inspection_detail_offline' ? 'Cần kết nối mạng để tải chi tiết nhiệm vụ.'
      : query.error?.message === 'field_assignment_reassigned' ? 'Phân công vừa thay đổi. Quay lại danh sách để tải lại.'
        : failure.status === 401 ? 'Phiên đăng nhập không còn hợp lệ. Vui lòng đăng nhập lại.'
          : failure.status === 403 ? 'Bạn không có quyền hoặc không còn được giao nhiệm vụ này.'
            : failure.status === 404 ? 'Không tìm thấy nhiệm vụ trong phạm vi của bạn.'
              : failure.status === 503 ? failure.message ?? 'Máy chủ tạm thời không khả dụng (503).'
                : 'Không tải được dữ liệu nhiệm vụ. Vui lòng thử lại.';

  return <SafeAreaScreen appearance="crew" scroll keyboardAware keyboardDismissMode="none"
    header={<AppHeader subtitle={codeLabel} showBack fallbackRoute="/(crew)/tasks" />}>
    <View style={styles.bodyWrap}>
      {detail ? <Card style={styles.card}>
        <View style={styles.assignmentHeader}>
          <View style={styles.headerTextCol}>
            {codeLabel !== kind.title ? <Text numberOfLines={1} ellipsizeMode="middle" style={[typography.caption, styles.muted]}>{codeLabel}</Text> : null}
            <Text style={[typography.titleMd, styles.title]}>{kind.title}</Text>
            {!detail.mode ? <Text style={[typography.caption, styles.muted]}>{kind.label}</Text> : null}
          </View>
        </View>
        <View style={styles.factsBox}>
          <View style={styles.factRow}>
            <Text style={[typography.bodyMd, styles.muted]}>Trạng thái</Text>
            <CrewTaskStatus status={detail.status ?? ''} label={stateLabel(detail.status ?? '')} />
          </View>
          <View style={styles.factRow}>
            <Text style={[typography.bodyMd, styles.muted]}>Hạn nộp</Text>
            <Text style={[typography.bodyMd, styles.factValue]}>{formatDateTimeVn(detail.dueAt)}</Text>
          </View>
        </View>
      </Card> : enabled && current && query.isPending ? <Card style={styles.card}>
        <View style={styles.row}>
          <ActivityIndicator color={colors.primary} />
          <Text style={[typography.bodyMd, styles.muted]} accessibilityLiveRegion="polite">Đang tải thông tin nhiệm vụ…</Text>
        </View>
      </Card> : <Card style={[styles.card, styles.errorCard]}>
        <Text style={[typography.bodyMd, styles.errorText]} accessibilityLiveRegion="polite">{readError}</Text>
        {enabled && current && ![401, 403, 404].includes(failure.status ?? 0) &&
          query.error?.message !== 'field_assignment_reassigned' ? <Button appearance="warm" variant="secondary"
            title="Thử lại" loading={query.isFetching} disabled={query.isFetching} onPress={() => {
              if (owner && sameQueueIdentity(owner)) void query.refetch();
            }} /> : null}
      </Card>}
      {owner && detail && !fieldScope && (detail.repairContext || detail.mode==='CONDITIONAL_FT') ? (() => {
        const { CrewBoundRepair } = require('./CrewBoundRepair') as typeof import('./CrewBoundRepair');
        return <CrewBoundRepair owner={owner} task={detail} refreshParent={query.refetch} />;
      })() : null}
      {owner && detail && fieldScope ? <CrewFieldPointWorkflow
        key={JSON.stringify([owner.partition, owner.scope, fieldScope.projectId, fieldScope.taskId, fieldScope.assignmentId])}
        owner={owner} scope={fieldScope} task={detail} refreshParent={query.refetch} /> : null}
      {owner && enabled && current && failure.status === 403 ? <CrewFieldParentRejectionRecovery
        key={JSON.stringify([owner.partition, owner.scope, projectId, taskId])}
        owner={owner} projectId={projectId} taskId={taskId} /> : null}
    </View>
  </SafeAreaScreen>;
}

const styles = StyleSheet.create({
  bodyWrap: { gap: spacing.sm },
  card: { gap: spacing.sm, marginBottom: spacing.md },
  errorCard: { borderLeftWidth: 3, borderLeftColor: colors.error },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  assignmentHeader: { padding: spacing.md, backgroundColor: colors.accentSubtle, borderRadius: 16 },
  headerTextCol: { flex: 1, minWidth: 0, gap: 2 },
  title: { color: colors.neutral, flexShrink: 1 },
  muted: { color: colors.secondary },
  errorText: { color: colors.error, flex: 1 },
  factsBox: { gap: 0, paddingVertical: 1, borderBottomWidth: 1, borderBottomColor: colors.border },
  factRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8,
    paddingVertical: 9, borderTopWidth: 1, borderTopColor: colors.border },
  factValue: { color: colors.neutral, flexShrink: 1, fontFamily: 'Roboto-Medium' },
});
