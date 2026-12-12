import { useOperatorReadScope } from '../../src/hooks/useOperatorReadScope';
import { readOperatorSnapshot, operatorCachedNotice } from '../../src/api/operatorOfflineCache';
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { OperatorTaskRow, OperatorTaskSkeleton } from '../../src/components/drone/OperatorTaskRow';
import { EmptyState } from '../../src/components/EmptyState';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';

import { GroupedObjectList } from '../../src/components/ObjectRow';
import { radius, spacing } from '../../src/design-tokens';
import { listOperatorSurveyTasksReal, type SurveyTaskV2ResponseDto } from '../../src/api/droneApi';
import { operatorTaskDisplayCode } from '../../src/api/operator-task-view';
import { useOperatorStyles, type OperatorPalette } from '../../src/components/drone/appearance';

export default function DroneHomeScreen() {
  const { colors, typography, styles } = useOperatorStyles(createStyles);
  const router = useRouter();
  const scope = useOperatorReadScope();
  const loadedScope = useRef<string | null>(null);
  const [dataScope, setDataScope] = useState<string | null>(null);
  const [tasks, setTasks] = useState<SurveyTaskV2ResponseDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const requestSerial = useRef(0);

  const fetchTasks = useCallback(async () => {
    const inScope = scope.capture(), request = ++requestSerial.current;
    const isCurrent = () => inScope() && request === requestSerial.current;
    if (!isCurrent()) return;
    if (loadedScope.current !== scope.key) setTasks([]);
    loadedScope.current = scope.key;
    setDataScope(scope.key);
    setLoading(true);
    setLoadError(null);
    try {
      const page = await readOperatorSnapshot('tasks:', () => listOperatorSurveyTasksReal(null, 50));
      if (!isCurrent()) return;
      setTasks([...new Map((page.items || []).map(item => [item.id.toLowerCase(), item])).values()]);
      setHasMore(!!page.nextCursor);
      setLoadError(operatorCachedNotice(page.cachedAt));
    } catch {
      if (!isCurrent()) return;
      setLoadError('Không thể tải danh sách nhiệm vụ. Vui lòng kiểm tra kết nối.');

    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [scope.key, scope.capture]);

  useFocusEffect(
    useCallback(() => {
      void fetchTasks();
      return () => { requestSerial.current++; };
    }, [fetchTasks]),
  );

  if (!scope.key || dataScope !== scope.key) return (
    <SafeAreaScreen appearance="operator" header={<AppHeader subtitle="Khảo sát" variant="operatorCompact" />}>
      <Text style={typography.bodyMd}>Đang tải dữ liệu của phiên hiện tại…</Text>
    </SafeAreaScreen>
  );

  const ongoingCount = tasks.filter(t => ['ACCEPTED', 'IN_PROGRESS', 'INPROGRESS'].includes(t.status?.toUpperCase())).length;
  const peerIds = tasks.map(task => task.id);
  const submittedCount = tasks.filter(t => t.status?.toUpperCase() === 'SUBMITTED').length;

  return (
    <SafeAreaScreen appearance="operator" scroll contentContainerStyle={styles.screenContent} header={<AppHeader subtitle="Khảo sát" variant="operatorCompact" />}>
      {/* Section Tasks */}
      <View style={styles.sectionHeader}>
        <View style={styles.sectionHeading}>
          <Text style={[typography.titleMd, styles.sectionTitle]}>Nhiệm vụ</Text>
          {loading && tasks.length > 0 ? <ActivityIndicator size="small" color={colors.brandGold} accessibilityLabel="Đang cập nhật nhiệm vụ" /> : null}
        </View>
        <AnimatedPressable
          onPress={() => router.push('/(drone)/requests')}
          accessibilityRole="button"
          accessibilityLabel="Xem tất cả nhiệm vụ khảo sát"
          android_ripple={{ color: colors.accentSoft }}
          pressedScale={0.98}
          style={styles.seeAllPress}
        >
          <Text style={[typography.caption, styles.seeAll]}>Xem tất cả</Text>
          <MaterialIcons name="chevron-right" size={16} color={colors.primaryDark} />
        </AnimatedPressable>
      </View>

      {/* Tasks List */}
      {loadError && tasks.length > 0 ? <View style={styles.errorCard}><Text accessibilityRole="alert" style={styles.errorText}>{loadError}</Text></View> : null}
      {loading && tasks.length === 0 ? (
        <OperatorTaskSkeleton />
      ) : loadError && tasks.length === 0 ? (
        <EmptyState
          icon="error-outline"
          title="Không tải được dữ liệu"
          message={loadError}
          actionLabel="Thử lại"
          onAction={() => void fetchTasks()}
        />
      ) : tasks.length === 0 ? (
        <EmptyState
          icon="flight-takeoff"
          title="Chưa có nhiệm vụ"
          message="Bạn chưa có nhiệm vụ khảo sát nào được giao trên hệ thống."
          actionLabel="Tải lại"
          onAction={() => void fetchTasks()}
        />
      ) : (
        <GroupedObjectList>
          {tasks.slice(0, 5).map((task, index) => <OperatorTaskRow key={task.id} task={task} peerIds={peerIds} divider={index > 0}
            onPress={() => router.push({ pathname: '/(drone)/request-detail', params: { taskId: task.id, code: operatorTaskDisplayCode(task.id) } })} />)}
        </GroupedObjectList>
      )}
      {tasks.length ? <View style={styles.overview}>
        <Text style={styles.overviewTitle}>Tổng quan nhiệm vụ</Text>
        <View style={styles.metrics}>
          {[
            { key: 'loaded', count: tasks.length, label: 'Đã tải' },
            { key: 'ongoing', count: ongoingCount, label: 'Đang thực hiện' },
            { key: 'submitted', count: submittedCount, label: 'Đã nộp' },
          ].map(metric => <View key={metric.key} style={styles.metricColumn}>
            <Text testID={"operator-kpi-" + metric.key} style={styles.metricNumber}>{metric.count}</Text>
            <Text style={styles.metricLabel}>{metric.label}</Text>
          </View>)}
        </View>
        {hasMore ? <Text style={styles.pageNote}>Số liệu của trang đầu đã tải.</Text> : null}
      </View> : null}
    </SafeAreaScreen>
  );
}

export { OperatorTaskRow };

const createStyles = ({ colors, typography }: OperatorPalette) => StyleSheet.create({
  screenContent: { gap: spacing.sm },
  sectionHeader: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  sectionTitle: { color: colors.neutral },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
  errorCard: { borderColor: colors.border, borderWidth: 1, backgroundColor: colors.surface, borderRadius: radius.lg, padding: 12, marginBottom: spacing.sm },
  errorText: { ...typography.bodyMd, color: colors.secondary },
  seeAllPress: { minHeight: 48, minWidth: 48, paddingHorizontal: spacing.sm, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  seeAll: { color: colors.accentText },
  overview: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, backgroundColor: colors.surface, marginTop: spacing.md, padding: 12, gap: spacing.sm },
  overviewTitle: { ...typography.labelLg, color: colors.neutral },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  metricColumn: { flex: 1, minWidth: 72, gap: 2 },
  metricNumber: { ...typography.titleMd, color: colors.accentText, fontVariant: ['tabular-nums'] },
  metricLabel: { ...typography.caption, color: colors.secondary },
  pageNote: { ...typography.caption, color: colors.secondary },
});
