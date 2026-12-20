import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import type { FieldTaskViewFact } from '../../api/crewApi';
import { checkFieldPointSession, fieldPointPending, type FieldPointScope } from '../../api/crewFieldRepairPointActions';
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
};

export function pointSyncLabel(row: OfflineJournalRecord) {
  if (row.terminalItems?.length) return 'Máy chủ từ chối thao tác. Bản ghi được giữ lại để đối chiếu.';
  if (row.phase === 'RECONCILED') return 'Đã xác nhận từng thao tác với máy chủ.';
  if (row.phase === 'PREPARED') return 'Đã ký trên máy, chưa gửi.';
  if (row.phase === 'RECEIVED') return 'Đang chờ xác nhận thao tác hoặc bằng chứng.';
  return 'Chưa rõ kết quả gửi. Cần kiểm tra lại với máy chủ.';
}

export function CrewOfflinePointPanel({ owner, scope, task, onUpdated }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const lock = useRef(false);
  const mounted = useRef(true);
  const key = [owner.partition, owner.scope, scope.projectId, scope.taskId, scope.assignmentId];
  const readQueue = () => listSignedPointBatches(owner, scope.projectId, scope.taskId, scope.assignmentId);
  const queue = useQuery({
    queryKey: ['point-queue', ...key], queryFn: readQueue, networkMode: 'always', retry: false, gcTime: 0,
  });
  const context = useQuery({
    queryKey: ['point-preparation', ...key, task?.version], enabled: open && !!task,
    queryFn: () => task ? readPointSigningContext(owner, scope, task) : Promise.resolve({ pending: false, expected: undefined }), networkMode: 'always', retry: false, gcTime: 0,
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

  const run = async (action: 'download' | 'record' | OfflineJournalRecord) => {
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
          const { snapshot } = await downloadCrewOfflineTaskDetailed(owner, scope.projectId, scope.taskId, true, 'field-points');
          message = snapshot.taskVersion === task.version && snapshot.assignmentId === scope.assignmentId
            ? 'Đã tải dữ liệu điểm. Có thể ghi nhận khi mất mạng.'
            : 'Phân công đã thay đổi. Hãy mở lại nhiệm vụ.';
        } else {
          const { expected } = await readPointSigningContext(owner, scope, task);
          checkFieldPointSession(owner);
          if (!expected) throw Error('offline_point_source_mismatch');
          const origin = uuidv4();
          const row = await prepareSignedPointBatch(owner, expected, [{
            action: 'record', pointId: origin, captures: [],
            body: { clientObservationId: origin, assignmentId: scope.assignmentId },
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
  return <Card style={styles.stack}>
    <Button appearance="warm" variant="secondary" title={`${open ? 'Thu gọn' : 'Điểm ngoại tuyến'}${rows.length ? ` · ${rows.length} chờ xử lý` : ''}`}
      onPress={() => setOpen(!open)} />
    {open && <>
      {queue.isError ? <Button appearance="warm" variant="primary" title="Thử đọc lại hàng đợi" onPress={() => void refreshQueue()} /> : null}
      {task && context.isError && <Button appearance="warm" variant="secondary" title="Đọc lại dữ liệu điểm" onPress={() => void refreshContext()} />}
      {task && queue.isSuccess && !rows.length && <>
        <Text style={styles.body}>Tải dữ liệu khi có mạng. Sau khi ký, chọn gửi để máy chủ xác nhận.</Text>
        <Button appearance="warm" variant="secondary" title="Tải dữ liệu điểm" disabled={busy || queue.isFetching} onPress={() => void run('download')} />
        {context.isSuccess && context.data.expected && <Button appearance="warm" variant="primary" title="Ký ghi nhận điểm mới"
          disabled={busy || context.isFetching} onPress={() => void run('record')} />}
      </>}
      {rows.map((row, index) => <View key={row.id} style={styles.stack}>
        <Text style={styles.body}>Bản ghi {index + 1} · {pointSyncLabel(row)}</Text>
        {!row.terminalItems?.length && <Button appearance="warm" variant="primary" disabled={busy || queue.isFetching}
          title={row.phase === 'PREPARED' ? 'Gửi bản đã ký' : 'Kiểm tra và gửi lại'} onPress={() => void run(row)} />}
      </View>)}
      {!!notice && !rows.some(row => pointSyncLabel(row) === notice) && <Text accessibilityLiveRegion="polite" style={styles.body}>{notice}</Text>}
    </>}
  </Card>;
}

const styles = StyleSheet.create({
  stack: { gap: spacing.sm },
  body: { ...warmTypography.bodyMd, color: warmColors.neutral },
});
