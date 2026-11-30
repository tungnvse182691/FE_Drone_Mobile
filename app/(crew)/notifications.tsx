import React from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { AppHeader } from '../../src/components/AppHeader';
import { Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { colors, radius, spacing, typography } from '../../src/design-tokens';
import { crewNotificationPresentation, type CrewNoticeAppearance } from '../../src/components/crew/notificationPresentation';
import { apiClient } from '../../src/api/client';
import { getFieldInspectionTaskDetailReal, validateCrewTaskDetail } from '../../src/api/crewApi';
import { CREW_ASSIGNMENT_ENDED, isCrewAssignmentEnded } from '../../src/api/crewAssignmentAuthority';
import { markCrewAssignmentNoticeRead } from '../../src/api/crewAssignmentNotice';
import { listNotifications, readNotificationTarget, type MobileNotificationTarget } from '../../src/api/notificationsApi';
import { currentQueueIdentity, sameQueueIdentity } from '../../src/offline/upload-queue';
import { CREW_TASKS, CREW_WO_DETAIL } from '../../src/constants/routes';
import { crewDateTime, useCrewIdentity } from './tasks';

// Event appearance only. Scope and current authority still come from protected API reads.
const noticeVisuals: Record<CrewNoticeAppearance, { icon: React.ComponentProps<typeof MaterialIcons>['name']; accent: string; ink: string }> = {
  assigned: { icon: 'assignment-ind', accent: colors.primary, ink: colors.brandGold },
  ended: { icon: 'person-off', accent: colors.secondary, ink: colors.secondary },
  review: { icon: 'hourglass-empty', accent: colors.info, ink: colors.secondary },
  revision: { icon: 'edit-note', accent: colors.warning, ink: colors.primaryDark },
  confirmed: { icon: 'verified', accent: colors.success, ink: colors.secondary },
  overdue: { icon: 'alarm', accent: colors.error, ink: colors.error },
  general: { icon: 'notifications-none', accent: colors.secondary, ink: colors.secondary },
};

export default function CrewNotifications() {
  const { scope, enabled } = useCrewIdentity();
  const environment = apiClient.defaults.baseURL ?? '';
  return <CrewNotificationsContent key={JSON.stringify([environment, scope])} enabled={enabled} cacheScope={[environment, scope]} />;
}

function CrewNotificationsContent({ enabled, cacheScope }: { enabled: boolean; cacheScope: Array<string | null> }) {
  const router = useRouter();
  const client = useQueryClient();
  const [selected, select] = React.useState<string | null>(null);
  const selectedNotice = React.useRef<{ id: string } | null>(null);
  React.useEffect(() => () => { selectedNotice.current = null; }, []);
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
  const opening = useMutation({
    mutationFn: async ({ target }: { selection: { id: string }; target: MobileNotificationTarget }) => {
      const owner = currentQueueIdentity();
      if (!owner || owner.role !== 'REPAIR_CREW') throw Error('crew_notice_session_invalid');
      const task = await getFieldInspectionTaskDetailReal(target.projectId, target.taskId);
      if (!sameQueueIdentity(owner)) throw Error('crew_notice_session_changed');
      validateCrewTaskDetail(task.data, task.etag, target.projectId, target.taskId, owner.actor);
      return owner;
    },
    onSuccess: (owner, { selection, target }) => {
      if (selectedNotice.current !== selection || !sameQueueIdentity(owner)) return;
      router.push({ pathname: CREW_WO_DETAIL, params: { id: target.taskId, projectId: target.projectId } });
    },
  });
  const items = enabled && !feed.isError ? feed.data?.pages.flatMap(page => page.items) ?? [] : [];
  const active = items.find(item => item.id === selected);
  const target = detail.isSuccess ? detail.data.target : null;
  const openingDenied = isCrewAssignmentEnded(opening.error);
  const canOpenTask = target && !openingDenied &&
    (target.kind === 'crew-task' || (target.kind === 'crew-assignment-ended' && !detail.data?.ended));
  return <SafeAreaScreen scroll header={<AppHeader subtitle="Thông báo" showBack fallbackRoute={CREW_TASKS} />}>
    <View style={styles.list}>
      {feed.isPending || feed.isError || !items.length ? <Card style={{ gap: spacing.sm }}>
        <Text style={typography.bodyMd} accessibilityLiveRegion="polite">
          {!enabled ? 'Vui lòng đăng nhập lại.' : feed.isError ? 'Chưa tải được thông báo.' : feed.isPending ? 'Đang tải thông báo…' : 'Chưa có thông báo.'}
        </Text>
        {feed.isError ? <Button title="Tải lại" variant="secondary" onPress={() => { void feed.refetch(); }} /> : null}
      </Card> : null}
      {items.map(item => {
        const presentation = crewNotificationPresentation(item.message, item.metadata);
        const taskCode = typeof item.metadata?.taskCode === 'string' ? item.metadata.taskCode.trim() : '';
        const visual = noticeVisuals[presentation.appearance];
        return <Card key={item.id} style={[styles.notification, { borderLeftColor: visual.accent }]}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: selected === item.id }}
          accessibilityHint={selected === item.id ? 'Thu gọn nội dung thông báo' : 'Mở nội dung và kiểm tra quyền xem nhiệm vụ'}
          android_ripple={{ color: colors.border }} style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          onPress={() => {
            acknowledgment.reset();
            opening.reset();
            selectedNotice.current = selected === item.id ? null : { id: item.id };
            select(selectedNotice.current?.id ?? null);
          }}>
          <View style={[styles.eventIcon, { backgroundColor: visual.accent + '14' }]}>
            <MaterialIcons name={visual.icon} size={20} color={visual.ink} accessible={false} />
          </View>
          <View style={styles.rowContent}>
            <Text style={styles.title}>{presentation.title}</Text>
            {taskCode && selected !== item.id ? <Text style={styles.taskCode} numberOfLines={1} ellipsizeMode="middle">{taskCode}</Text> : null}
            <View style={styles.metaRow}>
              <Text style={styles.metadata}>{crewDateTime(item.occurredAt)}</Text>
              <View style={styles.readState}>
                {!item.read ? <View style={styles.unreadDot} /> : null}
                <Text style={[styles.metadata, !item.read && styles.unreadLabel]}>{item.read ? 'Đã đọc' : 'Chưa đọc'}</Text>
              </View>
            </View>
          </View>
          <MaterialIcons name={selected === item.id ? 'expand-less' : 'expand-more'} size={24} color={colors.secondary} accessible={false} />
        </Pressable>
        {active?.id !== item.id ? null : <View style={styles.detail}>
          {taskCode ? <View style={styles.taskReference}>
            <Text style={styles.metadata}>Mã nhiệm vụ</Text>
            <Text selectable style={styles.taskCode}>{taskCode}</Text>
          </View> : null}
          <Text style={styles.body}>{presentation.body}</Text>
          {detail.isPending || detail.isError ? <View style={styles.feedback}>
            {detail.isPending ? <ActivityIndicator size="small" color={colors.brandGold} /> : null}
            <Text style={styles.feedbackText} accessibilityLiveRegion="polite">
            {detail.isPending ? 'Đang đối chiếu thông báo…' : 'Chưa đối chiếu được quyền xem thông báo.'}
            </Text>
          </View> : null}
          {detail.isError ? <Button title="Thử lại" variant="secondary" onPress={() => { void detail.refetch(); }} /> : null}
          {target?.kind === 'crew-assignment-ended' ? <>
            <Text style={styles.body} accessibilityLiveRegion="polite">
              {detail.data?.ended ? `${CREW_ASSIGNMENT_ENDED}. Nháp và dữ liệu chưa đồng bộ vẫn được giữ.` : 'Thông báo thuộc lượt giao trước. Bạn hiện có quyền xem nhiệm vụ.'}
            </Text>
            {!item.read && !acknowledgment.isSuccess ? <Button variant="text" style={styles.readAction}
              icon={<MaterialIcons name="done" size={18} color={colors.secondary} accessible={false} />}
              title="Đánh dấu đã đọc" loading={acknowledgment.isPending}
              onPress={() => acknowledgment.mutate(item.id)} /> : null}
          </> : null}
          {canOpenTask ? <Button variant="primary" style={styles.primaryAction} pressedStyle={styles.primaryPressed}
            title="Xem nhiệm vụ" loading={opening.isPending} onPress={() => {
              const selection = selectedNotice.current;
              if (selection?.id === item.id) opening.mutate({ selection, target });
            }} /> : null}
          {opening.isError ? <Text style={styles.body} accessibilityLiveRegion="polite">
            {openingDenied ? CREW_ASSIGNMENT_ENDED : 'Chưa mở được nhiệm vụ. Vui lòng thử lại.'}
          </Text> : null}
          {acknowledgment.isError ? <Text style={typography.bodyMd} accessibilityLiveRegion="polite">Chưa xác nhận đã đọc. Thử lại để đối soát.</Text> : null}
        </View>}
      </Card>;
      })}
      {feed.hasNextPage && !feed.isError ? <Button title="Tải thêm" variant="secondary" loading={feed.isFetchingNextPage}
        onPress={() => { void feed.fetchNextPage(); }} /> : null}
    </View>
  </SafeAreaScreen>;
}

const styles = StyleSheet.create({
  list: { gap: spacing.sm },
  notification: { padding: 0, overflow: 'hidden', borderLeftWidth: 3 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm + spacing.xs, minHeight: 48 },
  eventIcon: { width: 32, height: 32, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  rowContent: { flex: 1, minWidth: 0, gap: spacing.xs },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm, rowGap: spacing.xs },
  readState: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  unreadDot: { width: 6, height: 6, borderRadius: radius.full, backgroundColor: colors.brandGold },
  unreadLabel: { color: colors.brandGold },
  title: { ...typography.titleMd, color: colors.neutral },
  taskCode: { ...typography.caption, color: colors.secondary, flexShrink: 1 },
  taskReference: { padding: spacing.sm, gap: spacing.xs, backgroundColor: colors.surfaceAlt, borderRadius: radius.md },
  metadata: { ...typography.caption, color: colors.secondary },
  pressed: { backgroundColor: colors.surfaceAlt },
  detail: { marginHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, gap: spacing.sm },
  body: { ...typography.bodyMd, color: colors.secondary },
  feedback: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, backgroundColor: colors.surfaceAlt, borderRadius: radius.md },
  feedbackText: { ...typography.bodyMd, color: colors.secondary, flex: 1 },
  primaryAction: { backgroundColor: colors.brandGold },
  readAction: { alignSelf: 'flex-end' },
  primaryPressed: { backgroundColor: colors.primaryDark },
});
