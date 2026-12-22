import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import type { FieldTaskViewFact } from '../../api/crewApi';
import { canRecordAssignedPoint, checkFieldPointSession, fieldPointPending, type FieldPointScope } from '../../api/crewFieldRepairPointActions';
import { subscribeOfflineJournal, type OfflineJournalRecord } from '../../api/crewOfflineJournal';
import { listSignedPointBatches, prepareSignedPointBatch, sendSignedPointBatch } from '../../api/crewOfflinePointSync';
import { downloadCrewOfflineTaskDetailed } from '../../api/crewOfflinePreparation';
import { readPointSigningContext } from '../../api/crewPointSigningContext';
import { spacing, warmColors, warmTypography } from '../../design-tokens';
import { sameQueueIdentity, type QueueIdentity } from '../../offline/upload-queue';
import { uuidv4 } from '../../utils/uuid';
import { Button } from '../Button';
import { Card } from '../Card';

type Props = {
  owner: QueueIdentity;
  scope: FieldPointScope;
  task?: FieldTaskViewFact;
  onUpdated: () => Promise<unknown>;
  initiallyOpen?: boolean;
};

export function pointSyncLabel(row: OfflineJournalRecord) {
  if (row.terminalItems?.length) return 'Máy chủ từ chối thao tác. Bản ghi được giữ lại để đối chiếu.';
  if (row.phase === 'RECONCILED') return 'Đã xác nhận từng thao tác với máy chủ.';
  if (row.phase === 'PREPARED') return 'Đã ký trên máy, chưa gửi.';
  if (row.phase === 'RECEIVED') return 'Đang chờ xác nhận thao tác hoặc bằng chứng.';
  return 'Chưa rõ kết quả gửi. Cần kiểm tra lại với máy chủ.';
}

function phaseStatus(row: OfflineJournalRecord) {
  if (row.terminalItems?.length) return { label: 'Cần kiểm tra', success: false };
  if (row.phase === 'RECONCILED') return { label: 'Đã xác nhận', success: true };
  if (row.phase === 'PREPARED') return { label: 'Chưa gửi', success: false };
  return { label: 'Cần kiểm tra', success: false };
}

export function CrewOfflinePointPanel({ owner, scope, task, onUpdated, initiallyOpen = false }: Props) {
  const [open, setOpen] = useState(initiallyOpen);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const lock = useRef(false);
  const mounted = useRef(true);
  const key = [owner.partition, owner.scope, scope.projectId, scope.taskId, scope.assignmentId, scope.flowVersion];
  const readQueue = () => listSignedPointBatches(owner, scope.projectId, scope.taskId, scope.assignmentId);
  const queue = useQuery({
    queryKey: ['point-queue', ...key], queryFn: readQueue, networkMode: 'always', retry: false, gcTime: 0,
  });
  const context = useQuery({
    queryKey: ['point-preparation', ...key, task?.version], enabled: open && !!task,
    queryFn: () => task ? readPointSigningContext(owner, scope, task) : Promise.resolve({ pending: false, expected: undefined, authority: undefined }), networkMode: 'always', retry: false, gcTime: 0,
  });
  const refreshQueue = queue.refetch;
  const refreshContext = context.refetch;
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => subscribeOfflineJournal(owner, row => {
    if (row.projectId !== scope.projectId) return;
    void refreshQueue();
    if (open) void refreshContext();
  }, true), [owner, scope.projectId, open, refreshQueue, refreshContext]);

  const run = async (action: 'download' | 'record' | 'assigned' | OfflineJournalRecord) => {
    if (lock.current || !mounted.current || !sameQueueIdentity(owner)) return;
    lock.current = true;
    setBusy(true);
    setNotice('');
    try {
      let message: string;
      const pending = await readQueue();
      checkFieldPointSession(owner);
      if (typeof action !== 'string') {
        const row = pending.find(r => r.id === action.id);
        if (!row || row.terminalItems?.length || row.phase !== action.phase) return;
        const result = await sendSignedPointBatch(owner, row.id, row.phase === 'IN_FLIGHT');
        checkFieldPointSession(owner);
        message = pointSyncLabel(result);
        if (result.phase === 'RECONCILED') await onUpdated();
      } else {
        if (!task || pending.length || await fieldPointPending(owner, scope, 'record')) throw Error('field_point_pending');
        checkFieldPointSession(owner);
        if (action === 'download') {
          const { snapshot } = await downloadCrewOfflineTaskDetailed(owner, scope.projectId, scope.taskId, true, scope.flowVersion === 3 ? 'policy-points' : 'field-points');
          message = snapshot.taskVersion === task.version && snapshot.assignmentId === scope.assignmentId
            ? 'Đã tải dữ liệu điểm. Có thể ghi nhận khi mất mạng.'
            : 'Phân công đã thay đổi. Hãy mở lại nhiệm vụ.';
        } else {
          const { authority, expected } = await readPointSigningContext(owner, scope, task);
          checkFieldPointSession(owner);
          if (!expected) throw Error('offline_point_source_mismatch');
          const origin = uuidv4();
          if (!authority || (authority.schemaVersion === 4) !== (scope.flowVersion === 3)) throw Error('offline_point_source_mismatch');
          if (action === 'assigned' && (authority.schemaVersion !== 4 || !canRecordAssignedPoint(task.mode, authority.points)))
            throw Error('field_point_parent_locked');
          const subjectKind = 'DISCOVERED_SOURCE';
          const policyFields = authority.schemaVersion === 4
            ? { flowVersion: 3, subjectKind: action === 'assigned' ? 'ASSIGNED_DEFECT' : subjectKind } : {};
          const row = await prepareSignedPointBatch(owner, expected, [{
            action: 'record', pointId: origin, captures: [],
            body: { clientObservationId: origin, assignmentId: scope.assignmentId, ...policyFields },
          }]);
          message = pointSyncLabel(row);
        }
      }
      if (mounted.current && sameQueueIdentity(owner)) setNotice(message);
    } catch (error) {
      if (!mounted.current || !sameQueueIdentity(owner)) return;
      const reason = error instanceof Error ? error.message : '';
      setNotice(reason === 'BLOCKED_NATIVE' ? 'Thiết bị chưa đủ điều kiện ký ngoại tuyến. Hãy thao tác trực tuyến.'
        : reason === 'field_point_pending' ? 'Kiểm tra lần ghi trước khi tiếp tục.'
        : 'Chưa thể hoàn tất. Kiểm tra kết nối, phân công và dữ liệu đã tải rồi thử lại.');
    } finally {
      if (mounted.current && sameQueueIdentity(owner)) {
        void refreshQueue();
        void refreshContext();
        setBusy(false);
      }
      lock.current = false;
    }
  };

  const rows = queue.data ?? [];
  const waitingCount = rows.filter(row => !row.terminalItems?.length && row.phase !== 'RECONCILED').length;
  const reviewCount = rows.filter(row => !!row.terminalItems?.length ||
    ['RECEIVED', 'IN_FLIGHT', 'UNKNOWN_OUTCOME'].includes(row.phase)).length;
  const confirmedCount = rows.filter(row => row.phase === 'RECONCILED').length;
  return <Card style={styles.stack}>
    <Button appearance="warm" variant="secondary" title={`${open ? 'Thu gọn' : 'Điểm ngoại tuyến'}${rows.length ? ` · ${rows.length} chờ xử lý` : ''}`}
      onPress={() => setOpen(!open)} />
    {open && <>
      <View style={styles.heading}>
        <Text style={styles.title}>Đồng bộ hiện trường</Text>
        <Text style={styles.body}>Bản đã ký được giữ nguyên khi gửi lại. Bản chưa rõ kết quả cần kiểm tra trước khi tiếp tục.</Text>
      </View>
      {rows.length > 0 && <View style={styles.stats} accessibilityLabel="Tổng hợp trạng thái đồng bộ">
        <View style={styles.stat}><Text style={styles.statValue}>{waitingCount}</Text><Text style={styles.statLabel}>Chưa gửi</Text></View>
        <View style={styles.stat}><Text style={styles.statValue}>{reviewCount}</Text><Text style={styles.statLabel}>Cần kiểm tra</Text></View>
        <View style={styles.stat}><Text style={styles.statValue}>{confirmedCount}</Text><Text style={styles.statLabel}>Đã xác nhận</Text></View>
      </View>}
      {queue.isError ? <Button appearance="warm" variant="primary" title="Thử đọc lại hàng đợi" onPress={() => void refreshQueue()} /> : null}
      {task && context.isError && <Button appearance="warm" variant="secondary" title="Đọc lại dữ liệu điểm" onPress={() => void refreshContext()} />}
      {task && queue.isSuccess && !rows.length && <>
        <Text style={styles.body}>Tải dữ liệu khi có mạng. Sau khi ký, chọn gửi để máy chủ xác nhận.</Text>
        <Button appearance="warm" variant="secondary" title="Tải dữ liệu điểm" disabled={busy || queue.isFetching} onPress={() => void run('download')} />
        {context.isSuccess && context.data.expected && context.data.authority?.schemaVersion === 4 &&
          canRecordAssignedPoint(task.mode, context.data.authority.points) &&
          <Button appearance="warm" variant="primary" title="Ký đo lỗi được giao" disabled={busy || context.isFetching} onPress={() => void run('assigned')} />}
        {context.isSuccess && context.data.expected && <Button appearance="warm" variant="primary" title="Ký ghi nhận điểm mới"
          disabled={busy || context.isFetching} onPress={() => void run('record')} />}
      </>}
      {rows.map((row, index) => {
        const status = phaseStatus(row);
        return <View key={row.id} style={styles.pointCard}>
        <View style={styles.pointHeader}>
          <View style={styles.pointTitleWrap}>
            <Text style={styles.pointTitle}>Điểm hiện trường {index + 1}</Text>
            <Text style={styles.pointAction}>Ghi nhận hiện trường</Text>
          </View>
          <Text style={[styles.status, status.success ? styles.success : styles.warning]}>{status.label}</Text>
        </View>
        <Text style={styles.body}>{pointSyncLabel(row)}</Text>
        {!row.terminalItems?.length && <Button appearance="warm" variant="primary" disabled={busy || queue.isFetching}
          title={row.phase === 'PREPARED' ? 'Gửi bản đã ký' : 'Kiểm tra và gửi lại'} onPress={() => void run(row)} />}
        {row.terminalItems?.length ? <Text accessibilityRole="alert" style={styles.warningText}>Không tự gửi lại bản ghi bị máy chủ từ chối.</Text> : null}
      </View>;
      })}
      {!!notice && !rows.some(row => pointSyncLabel(row) === notice) && <Text accessibilityLiveRegion="polite" style={styles.body}>{notice}</Text>}
    </>}
  </Card>;
}

const styles = StyleSheet.create({
  stack: { gap: spacing.sm },
  heading: { gap: spacing.xs },
  title: { ...warmTypography.titleLg, color: warmColors.neutral },
  body: { ...warmTypography.bodyMd, color: warmColors.neutral },
  stats: { flexDirection: 'row', gap: spacing.xs },
  stat: { flex: 1, minHeight: 64, padding: spacing.sm, borderWidth: 1, borderColor: warmColors.border,
    borderRadius: 12, backgroundColor: warmColors.surfaceWarm, justifyContent: 'center' },
  statValue: { ...warmTypography.titleLg, color: warmColors.neutral },
  statLabel: { ...warmTypography.caption, color: warmColors.muted },
  pointCard: { gap: spacing.sm, padding: spacing.md, borderWidth: 1, borderColor: warmColors.border,
    borderRadius: 14, backgroundColor: warmColors.surfaceWarm },
  pointHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, justifyContent: 'space-between' },
  pointTitleWrap: { flex: 1, minWidth: 0, gap: 2 },
  pointTitle: { ...warmTypography.titleMd, color: warmColors.neutral },
  pointAction: { ...warmTypography.caption, color: warmColors.muted },
  status: { ...warmTypography.labelSm, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: 999 },
  success: { color: '#216C50', backgroundColor: '#E5F4EB' },
  warning: { color: '#A43E08', backgroundColor: '#FEE9D5' },
  warningText: { ...warmTypography.caption, color: '#A43E08' },
});
