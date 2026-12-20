import { readPm13Code } from '../../src/utils/display-code';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';
import React from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { AppHeader } from '../../src/components/AppHeader';
import { Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { colors as semanticColors, warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { crewNotificationPresentation, type CrewNoticeAppearance } from '../../src/components/crew/notificationPresentation';
import { apiClient } from '../../src/api/client';
import { isCrewResourceId } from '../../src/api/crewApi';
import { readAssignedCrewInspectionTask } from '../../src/api/crewInspectionTaskRead';
import { CREW_ASSIGNMENT_ENDED, isCrewAssignmentEnded } from '../../src/api/crewAssignmentAuthority';
import { markCrewAssignmentNoticeRead } from '../../src/api/crewAssignmentNotice';
import { listNotifications, readNotificationTarget, type MobileNotificationTarget } from '../../src/api/notificationsApi';
import { currentQueueIdentity, sameQueueIdentity, type QueueIdentity } from '../../src/offline/upload-queue';
import { CREW_RECEIVING, CREW_TASKS, CREW_WO_DETAIL } from '../../src/constants/routes';
import { crewTaskOpenParam } from '../../src/utils/crewTaskOpenTrace';
import { crewDateTime, useCrewIdentity } from './tasks';

// Event appearance only. Scope and current authority still come from protected API reads.
const noticeVisuals: Record<CrewNoticeAppearance, { icon: React.ComponentProps<typeof MaterialIcons>['name']; accent: string; ink: string }> = {
  assigned: { icon: 'assignment-ind', accent: semanticColors.primary, ink: semanticColors.brandGold },
  ended: { icon: 'person-off', accent: semanticColors.secondary, ink: semanticColors.secondary },
  review: { icon: 'hourglass-empty', accent: semanticColors.info, ink: semanticColors.secondary },
  revision: { icon: 'edit-note', accent: semanticColors.warning, ink: semanticColors.primaryDark },
  confirmed: { icon: 'verified', accent: semanticColors.success, ink: semanticColors.secondary },
  overdue: { icon: 'alarm', accent: semanticColors.error, ink: semanticColors.error },
  general: { icon: 'notifications-none', accent: semanticColors.secondary, ink: semanticColors.secondary },
};

async function verifyNoticeTask(owner: QueueIdentity, target: MobileNotificationTarget) {
  if (target.kind !== 'crew-task' && target.kind !== 'crew-assignment-ended') throw Error('crew_notice_target_invalid');
  await readAssignedCrewInspectionTask(owner, target.projectId, target.taskId);
}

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
  const invalidateAssignmentList = (owner: QueueIdentity) => {
    void client.invalidateQueries({ queryKey: ['crew-inbox', JSON.stringify([owner.scope, owner.environment])] });
  };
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
        await verifyNoticeTask(owner, target);
      } catch (error) {
        if (!isCrewAssignmentEnded(error)) throw error;
        ended = true;
      }
      if (!sameQueueIdentity(owner)) throw Error('crew_notice_session_changed');
      if (ended) invalidateAssignmentList(owner);
      return { target, ended };
    },
  });
  const acknowledgment = useMutation({
    mutationFn: markCrewAssignmentNoticeRead,
    onSuccess: () => { void client.invalidateQueries({ queryKey, exact: true }); },
  });
  const opening = useMutation({
    mutationFn: async ({ selection, target }: { selection: { id: string }; target: MobileNotificationTarget; openTrace?: string }) => {
      const owner = currentQueueIdentity();
      if (!owner || owner.role !== 'REPAIR_CREW') throw Error('crew_notice_session_invalid');
      const fresh = await readNotificationTarget(selection.id);
      if (selectedNotice.current !== selection || !sameQueueIdentity(owner) || !fresh ||
          fresh.kind !== target.kind || fresh.projectId !== target.projectId || fresh.taskId !== target.taskId) {
        throw Error('crew_notice_target_changed');
      }
      try {
        await verifyNoticeTask(owner, fresh);
      } catch (error) {
        if (isCrewAssignmentEnded(error) && sameQueueIdentity(owner)) invalidateAssignmentList(owner);
        throw error;
      }
      return owner;
    },
    onSuccess: (owner, { selection, target, openTrace }) => {
      if (selectedNotice.current !== selection || !sameQueueIdentity(owner)) return;
      router.push({ pathname: CREW_WO_DETAIL, params: { id: target.taskId, projectId: target.projectId, ...(openTrace ? { openTrace } : {}) } });
    },
  });
  const items = enabled && !feed.isError ? feed.data?.pages.flatMap(page => page.items) ?? [] : [];
  const active = items.find(item => item.id === selected);
  const target = detail.isSuccess ? detail.data.target : null;
  const isEndedNotice = target?.kind === 'crew-assignment-ended';
  const openingDenied = isCrewAssignmentEnded(opening.error);
  const assignmentEnded = detail.data?.ended === true || openingDenied;
  const canOpenTask = target && !assignmentEnded && (target.kind === 'crew-task' || isEndedNotice);
  return <SafeAreaScreen appearance="crew" scroll header={<AppHeader title="Thông báo" subtitle="" showBack fallbackRoute={CREW_TASKS} />}>
    <View style={styles.list}>
      {enabled ? <Button appearance="warm" title="Yêu cầu cần tiếp nhận" variant="secondary"
        onPress={() => router.push(CREW_RECEIVING)} /> : null}
      {feed.isPending || feed.isError || !items.length ? <Card style={styles.emptyCard}>
        <View style={styles.emptyIcon}><MaterialIcons name={feed.isError ? 'cloud-off' : 'notifications-none'} size={28} color={colors.accentText} accessible={false}/></View>
        <Text style={styles.body} accessibilityLiveRegion="polite">
          {!enabled ? 'Vui lòng đăng nhập lại.' : feed.isError ? 'Chưa tải được thông báo.' : feed.isPending ? 'Đang tải thông báo…' : 'Chưa có thông báo.'}
        </Text>
        {feed.isError ? <Button appearance="warm" title="Tải lại" variant="secondary" onPress={() => { void feed.refetch(); }} /> : null}
      </Card> : null}
      {items.map(item => {
        const presentation = crewNotificationPresentation(item.message, item.metadata);
        const taskCode = readPm13Code(item.metadata?.taskCode);
        const taskLabel = taskCode ?? (isCrewResourceId(item.metadata?.taskId) ? 'Nhiệm vụ hiện trường' : undefined);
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
            {taskLabel && selected !== item.id ? <Text style={styles.taskCode}>{taskLabel}</Text> : null}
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
            <DisplayCodeText value={taskCode} label={taskCode} style={styles.taskCode} />
          </View> : taskLabel ? <Text style={styles.taskCode}>{taskLabel}</Text> : null}
          <Text style={styles.body}>{presentation.body}</Text>
          {detail.isPending || detail.isError ? <View style={styles.feedback}>
            {detail.isPending ? <ActivityIndicator size="small" color={colors.brandGold} /> : null}
            <Text style={styles.feedbackText} accessibilityLiveRegion="polite">
            {detail.isPending ? 'Đang đối chiếu thông báo…' : 'Chưa đối chiếu được quyền xem thông báo.'}
            </Text>
          </View> : null}
          {detail.isError ? <Button appearance="warm" title="Thử lại" variant="secondary" onPress={() => { void detail.refetch(); }} /> : null}
          {isEndedNotice ? <>
            {assignmentEnded || !opening.isError ? <Text style={styles.body} accessibilityLiveRegion="polite">
              {assignmentEnded ? `${CREW_ASSIGNMENT_ENDED}. Nháp và dữ liệu chưa đồng bộ vẫn được giữ.` : 'Thông báo thuộc lượt giao trước. Bạn hiện có quyền xem nhiệm vụ.'}
            </Text> : null}
            {!item.read && !acknowledgment.isSuccess ? <Button appearance="warm" variant="text" style={styles.readAction}
              icon={<MaterialIcons name="done" size={18} color={colors.secondary} accessible={false} />}
              title="Đánh dấu đã đọc" loading={acknowledgment.isPending}
              onPress={() => acknowledgment.mutate(item.id)} /> : null}
          </> : null}
          {canOpenTask ? <Button appearance="warm" variant="primary"
            title="Xem nhiệm vụ" loading={opening.isPending} onPress={() => {
              const selection = selectedNotice.current;
              if (selection?.id === item.id) opening.mutate({ selection, target, ...crewTaskOpenParam('notification') });
            }} /> : null}
          {opening.isError && !(isEndedNotice && assignmentEnded) ? <Text style={styles.error} accessibilityLiveRegion="polite">
            {openingDenied ? CREW_ASSIGNMENT_ENDED : 'Chưa mở được nhiệm vụ. Vui lòng thử lại.'}
          </Text> : null}
          {acknowledgment.isError ? <Text style={styles.error} accessibilityLiveRegion="polite">Chưa xác nhận đã đọc. Thử lại để đối soát.</Text> : null}
        </View>}
      </Card>;
      })}
      {feed.hasNextPage && !feed.isError ? <Button appearance="warm" title="Tải thêm" variant="secondary" loading={feed.isFetchingNextPage}
        onPress={() => { void feed.fetchNextPage(); }} /> : null}
    </View>
  </SafeAreaScreen>;
}

const styles = StyleSheet.create({
  list: { gap: spacing.md },
  emptyCard: { gap: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  emptyIcon: { width: 48, height: 48, backgroundColor: colors.accentSubtle, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
  notification: { padding: 0, overflow: 'hidden', borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderLeftWidth: 3 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.md, minHeight: 80 },
  eventIcon: { width: 36, height: 36, flexShrink: 0, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
  rowContent: { flex: 1, minWidth: 0, gap: spacing.xs },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm, rowGap: spacing.xs },
  readState: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  unreadDot: { width: 6, height: 6, borderRadius: radius.full, backgroundColor: semanticColors.brandGold },
  unreadLabel: { color: semanticColors.brandGold },
  title: { ...typography.titleMd, color: colors.neutral },
  taskCode: { ...typography.caption, color: colors.secondary, flexShrink: 1 },
  taskReference: { padding: spacing.sm, gap: spacing.xs, backgroundColor: colors.surfaceAlt, borderRadius: radius.md },
  metadata: { ...typography.caption, color: colors.secondary },
  pressed: { backgroundColor: colors.surfaceAlt },
  detail: { marginHorizontal: spacing.md, paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider, gap: spacing.md },
  body: { ...typography.bodyMd, color: colors.secondary },
  feedback: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, backgroundColor: colors.surfaceAlt, borderRadius: radius.md },
  feedbackText: { ...typography.bodyMd, color: colors.secondary, flex: 1 },
  error: { ...typography.bodyMd, color: colors.neutral, borderLeftWidth: 3, borderLeftColor: colors.error, backgroundColor: `${colors.error}0D`, padding: spacing.md, borderRadius: radius.md },
  readAction: { alignSelf: 'flex-end' },
});
