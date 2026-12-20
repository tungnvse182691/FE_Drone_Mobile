import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useOperatorReadScope } from '../../src/hooks/useOperatorReadScope';
import { readSurveyMap } from '../../src/api/droneSurveyResources';
import { useAuthStore } from '../../src/store/auth';
import { RoadGuardMapLibre } from '../../src/components/map/RoadGuardMapLibre';
import { EmptyState } from '../../src/components/EmptyState';
import { warmColors as colors, warmTypography as typography } from '../../src/design-tokens';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';

type MapData = Awaited<ReturnType<typeof readSurveyMap>>;

export default function DroneSurveyMapScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ projectId?: string; surveyTaskId?: string }>();
  const projectId = typeof params.projectId === 'string' ? params.projectId : '';
  const taskId = typeof params.surveyTaskId === 'string' ? params.surveyTaskId : '';
  const hasTask = Boolean(projectId && taskId &&
    !['missionId', 'legId', 'recoveryLegId', 'uploadTargetId'].some(key => key in params));
  const scope = useOperatorReadScope(hasTask ? `survey-map:${projectId}:${taskId}` : '');
  const actorId = useAuthStore(state => state.user?.id ?? '');
  const request = useRef<AbortController | null>(null);
  const [result, setResult] = useState<{ key: string; data?: MapData; error?: boolean } | null>(null);
  const [selection, setSelection] = useState<{ scope: string; segment: string } | null>(null);
  const [navigationError, setNavigationError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const inScope = scope.capture();
    if (!hasTask || !scope.key || !inScope()) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const isCurrent = () => !controller.signal.aborted && inScope();
    const key = scope.key;
    setResult(null);
    setNavigationError(null);
    try {
      const data = await readSurveyMap({ actorId, projectId, taskId, isCurrent, signal: controller.signal });
      if (isCurrent()) setResult({ key, data });
    } catch {
      if (isCurrent()) setResult({ key, error: true });
    }
  }, [actorId, hasTask, projectId, scope.capture, scope.key, taskId]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => request.current?.abort();
  }, [load]));

  const current = result?.key === scope.key ? result : null;
  const data = current?.data;
  const selected = data?.segments.find(segment => selection?.scope === scope.key && segment.key === selection.segment);
  const center = selected?.coordinates[0] ?? data?.segments[0]?.coordinates[0] ?? data?.accessPoint;
  const goBack = () => router.canGoBack() ? router.back() : router.replace('/(drone)/requests');

  async function navigate() {
    const inScope = scope.capture();
    if (!data?.accessPoint || !inScope()) return;
    const [longitude, latitude] = data.accessPoint;
    try {
      await Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`);
    } catch {
      if (inScope()) setNavigationError('Không mở được ứng dụng chỉ đường.');
    }
  }

  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.screen}>
      <View style={styles.header}>
        <AnimatedPressable android_ripple={{ color: colors.accentSoft }} accessibilityRole="button"
          accessibilityLabel="Quay lại chi tiết chuyến bay" onPress={goBack} style={styles.iconButton}>
          <MaterialIcons name="arrow-back" size={23} color={colors.neutral} />
        </AnimatedPressable>
        <View style={styles.headerCopy}>
          <Text accessibilityRole="header" style={styles.headerTitle}>Bản đồ tuyến bay</Text>
        </View>
        <AnimatedPressable android_ripple={{ color: colors.accentSoft }} accessibilityRole="button"
          accessibilityLabel="Tải lại bản đồ" disabled={!scope.key || !current}
          onPress={() => void load()} style={styles.iconButton}>
          <MaterialIcons name="refresh" size={23} color={colors.neutral} />
        </AnimatedPressable>
      </View>
      {!hasTask || !scope.key ? (
        <View style={styles.center}>
          <EmptyState icon="error-outline" title="Thiếu thông tin chuyến bay"
            message="Vui lòng chọn chuyến bay từ danh sách hiện tại."
            actionLabel="Quay lại" onAction={goBack} />
        </View>
      ) : !current ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.notice}>Đang đọc bản đồ khảo sát…</Text>
        </View>
      ) : current.error || !data ? (
        <View style={styles.center}>
          <EmptyState icon="map" title="Chưa tải được bản đồ" message="Vui lòng thử lại."
            actionLabel="Tải lại" onAction={() => void load()} />
        </View>
      ) : (
        <>
          {data.segments.length > 0 && (
            <View style={styles.selector}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.segmentList}>
                {data.segments.map(segment => (
                  <AnimatedPressable key={segment.key} style={[styles.segment, selected === segment && styles.activeSegment]}
                    accessibilityRole="tab" accessibilityState={{ selected: selected === segment }}
                    onPress={() => setSelection(selected === segment ? null : { scope: current.key, segment: segment.key })}>
                    <Text style={[typography.labelLg, styles.segmentLabel, selected === segment && styles.activeLabel]}>
                      Đoạn {segment.sequence}
                    </Text>
                  </AnimatedPressable>
                ))}
              </ScrollView>
            </View>
          )}
          <View testID="survey-map-canvas" style={styles.mapFrame}>
            {center ? (
              <RoadGuardMapLibre appearance="operator" key={`${current.key}:${selected?.key ?? ''}`}
                style={styles.canvas} center={center} fitTo={selected ? 'route' : 'all'}
                highlightLines={selected ? [selected.coordinates] : data.segments.map(segment => segment.coordinates)}
                markers={data.accessPoint ? [{ id: 'access-point', title: 'Điểm tiếp cận', coordinate: data.accessPoint, type: 'survey' }] : []}
                fallbackSummary={data.missingGeometry ? 'Một số đoạn chưa có hình học WGS84.' : 'Phạm vi khảo sát được giao.'} />
            ) : (
              <View style={styles.center}>
                <EmptyState icon="location-off" title="Chưa có vị trí bản đồ"
                  message="Máy chủ chưa cung cấp hình học WGS84 cho phạm vi này." />
              </View>
            )}
          </View>
          <View style={styles.footer}>
            {data.missingGeometry && !!center && <Text style={styles.notice}>Một số đoạn chưa có hình học WGS84.</Text>}
            {navigationError && <Text accessibilityRole="alert" style={styles.notice}>{navigationError}</Text>}
            <AnimatedPressable accessibilityRole="button" disabled={!data.accessPoint}
              onPress={() => void navigate()} style={[styles.legend, !data.accessPoint && styles.unavailableLegend]}>
              <MaterialIcons name="near-me" size={22} color={data.accessPoint ? colors.onPrimary : colors.secondary} />
              <Text style={[styles.navigationLabel, !data.accessPoint && styles.navigationUnavailable]}>
                {data.accessPoint ? 'Chỉ đường tới điểm tiếp cận' : 'Chưa có điểm tiếp cận'}
              </Text>
            </AnimatedPressable>
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 14,
    gap: 8,
    backgroundColor: colors.background,
  },
  iconButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  headerCopy: { flex: 1, minWidth: 0, gap: 2 },
  headerTitle: { ...typography.headlineLg, color: colors.neutral },
  center: { backgroundColor: colors.background, flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, gap: 12 },
  canvas: { flex: 1 },
  mapFrame: { flex: 1, marginHorizontal: 16, borderWidth: 1, borderColor: colors.border, borderRadius: 22, overflow: 'hidden' },
  selector: { backgroundColor: colors.background },
  segmentList: { paddingHorizontal: 16, paddingBottom: 8, gap: 8 },
  segment: {
    minHeight: 48,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  segmentLabel: { color: colors.neutral, paddingVertical: 10, fontVariant: ['tabular-nums'] },
  activeLabel: { color: colors.onPrimary },
  activeSegment: { backgroundColor: colors.primary, borderColor: colors.primary },
  footer: { backgroundColor: colors.background, padding: 16, gap: 8 },
  legend: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    padding: 12,
    borderRadius: 16,
    backgroundColor: colors.primary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  unavailableLegend: { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
  navigationLabel: { ...typography.labelLg, flex: 1, color: colors.onPrimary },
  navigationUnavailable: { color: colors.secondary },
  notice: { ...typography.caption, color: colors.secondary, lineHeight: 19 },
});
