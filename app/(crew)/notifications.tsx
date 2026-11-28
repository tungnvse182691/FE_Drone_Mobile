import React from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { AppHeader } from '../../src/components/AppHeader';
import { Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { colors, spacing, typography } from '../../src/design-tokens';
import { apiClient } from '../../src/api/client';
import { getFieldInspectionTaskDetailReal, validateCrewTaskDetail } from '../../src/api/crewApi';
import { CREW_ASSIGNMENT_ENDED, isCrewAssignmentEnded } from '../../src/api/crewAssignmentAuthority';
import { markCrewAssignmentNoticeRead } from '../../src/api/crewAssignmentNotice';
import { listNotifications, readNotificationTarget } from '../../src/api/notificationsApi';
import { currentQueueIdentity, sameQueueIdentity } from '../../src/offline/upload-queue';
import { CREW_TASKS, CREW_WO_DETAIL } from '../../src/constants/routes';
import { crewDateTime, useCrewIdentity } from './tasks';

export default function CrewNotifications() {
  const { scope, enabled } = useCrewIdentity();
  const environment = apiClient.defaults.baseURL ?? '';
  return <CrewNotificationsContent key={JSON.stringify([environment, scope])} enabled={enabled} cacheScope={[environment, scope]} />;
}

function CrewNotificationsContent({ enabled, cacheScope }: { enabled: boolean; cacheScope: Array<string | null> }) {
  const router = useRouter();
  const client = useQueryClient();
  const [selected, select] = React.useState<string | null>(null);
  const queryKey = ['crew-notifications', ...cacheScope];
  const feed = useInfiniteQuery({
    queryKey, enabled, retry: false, gcTime: 0, initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => listNotifications(pageParam),
    getNextPageParam: (page, _pages, _last, seen) => page.nextCursor && !seen.includes(page.nextCursor) ? page.nextCursor : undefined,
  });
  const detail = useQuery({
    queryKey: [...queryKey, selected], enabled: enabled && !!selected, retry: false, gcTime: 0,
    queryFn: async () => {
      const owner = currentQueueIdentity();
      if (!owner || owner.role !== 'REPAIR_CREW' || !selected) throw Error('crew_notice_session_invalid');
      const target = await readNotificationTarget(selected);
      if (!sameQueueIdentity(owner)) throw Error('crew_notice_session_changed');
      if (target?.kind !== 'crew-assignment-ended') return { target, ended: false };
      let ended = false;
      try {
        const task = await getFieldInspectionTaskDetailReal(target.projectId, target.taskId);
        validateCrewTaskDetail(task.data, task.etag, target.projectId, target.taskId, owner.actor);
      } catch (error) {
        if (!isCrewAssignmentEnded(error)) throw error;
        ended = true;
      }
      if (!sameQueueIdentity(owner)) throw Error('crew_notice_session_changed');
      if (ended) {
        void client.invalidateQueries({ queryKey: ['crew-inbox', owner.scope] });
        void client.invalidateQueries({ queryKey: ['crew-task', owner.scope, owner.environment, target.projectId, target.taskId] });
      }
      return { target, ended };
    },
  });
  const acknowledgment = useMutation({
    mutationFn: markCrewAssignmentNoticeRead,
    onSuccess: () => { void client.invalidateQueries({ queryKey, exact: true }); },
  });
  const items = enabled && !feed.isError ? feed.data?.pages.flatMap(page => page.items) ?? [] : [];
  const active = items.find(item => item.id === selected);
  const target = detail.isSuccess ? detail.data.target : null;
  return <SafeAreaScreen scroll header={<AppHeader subtitle="Thông báo" showBack fallbackRoute={CREW_TASKS} />}>
    <View style={{ gap: spacing.md }}>
      {feed.isPending || feed.isError || !items.length ? <Card style={{ gap: spacing.sm }}>
        <Text style={typography.bodyMd} accessibilityLiveRegion="polite">
          {!enabled ? 'Vui lòng đăng nhập lại.' : feed.isError ? 'Chưa tải được thông báo.' : feed.isPending ? 'Đang tải thông báo…' : 'Chưa có thông báo.'}
        </Text>
        {feed.isError ? <Button title="Tải lại" variant="secondary" onPress={() => { void feed.refetch(); }} /> : null}
      </Card> : null}
      {items.map(item => <Card key={item.id} style={{ gap: spacing.sm }}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: selected === item.id }}
          android_ripple={{ color: colors.border }} style={{ paddingVertical: spacing.sm, gap: spacing.xs }}
          onPress={() => { acknowledgment.reset(); select(selected === item.id ? null : item.id); }}>
          <Text style={typography.labelLg}>{item.message}</Text>
          <Text style={[typography.caption, { color: colors.secondary }]}>{crewDateTime(item.occurredAt)} · {item.read ? 'Đã đọc' : 'Chưa đọc'}</Text>
        </Pressable>
        {active?.id !== item.id ? null : <>
          {detail.isPending || detail.isError ? <Text style={typography.bodyMd} accessibilityLiveRegion="polite">
            {detail.isPending ? 'Đang đối chiếu thông báo…' : 'Chưa đối chiếu được quyền xem thông báo.'}
          </Text> : null}
          {detail.isError ? <Button title="Thử lại" variant="secondary" onPress={() => { void detail.refetch(); }} /> : null}
          {target?.kind === 'crew-assignment-ended' ? <>
            <Text style={typography.bodyMd} accessibilityLiveRegion="polite">
              {detail.data?.ended ? `${CREW_ASSIGNMENT_ENDED}. Nháp và dữ liệu chưa đồng bộ vẫn được giữ.` : 'Thông báo thuộc lượt giao trước. Bạn hiện có quyền xem nhiệm vụ.'}
            </Text>
            {!item.read && !acknowledgment.isSuccess ? <Button variant="secondary" title="Đánh dấu đã đọc" loading={acknowledgment.isPending}
              onPress={() => acknowledgment.mutate(item.id)} /> : null}
          </> : null}
          {target?.kind === 'crew-task' || target?.kind === 'crew-assignment-ended' && !detail.data?.ended ?
            <Button variant="secondary" title="Xem nhiệm vụ" onPress={() => router.push({ pathname: CREW_WO_DETAIL,
              params: { id: target.taskId, projectId: target.projectId } })} /> : null}
          {acknowledgment.isError ? <Text style={typography.bodyMd} accessibilityLiveRegion="polite">Chưa xác nhận đã đọc. Thử lại để đối soát.</Text> : null}
        </>}
      </Card>)}
      {feed.hasNextPage && !feed.isError ? <Button title="Tải thêm" variant="secondary" loading={feed.isFetchingNextPage}
        onPress={() => { void feed.fetchNextPage(); }} /> : null}
    </View>
  </SafeAreaScreen>;
}
