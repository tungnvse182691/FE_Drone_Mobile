import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useOperatorReadScope } from '../../src/hooks/useOperatorReadScope';
import {
  getDroneMissionCoverageM19,
  getDroneMissionDetailM16,
  type DroneMissionCoverageM19,
  type DroneMissionDetailM16,
} from '../../src/api/droneB6Api';
import {
  buildDroneMapFallbackSummary,
  buildDroneTwoEdgeGeometry,
  buildLegNavigationTarget,
  droneB6StripLabel,
} from '../../src/api/droneB6Geometry';
import { RoadGuardMapLibre } from '../../src/components/map/RoadGuardMapLibre';
import { EmptyState } from '../../src/components/EmptyState';
import { warmColors as colors, warmTypography as typography } from '../../src/design-tokens';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';

export default function DroneSurveyMapScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ projectId?: string; missionId?: string; legId?: string }>();
  const hasMission = typeof params.projectId === 'string' && Boolean(params.projectId)
    && typeof params.missionId === 'string' && Boolean(params.missionId);
  const b6Scope = useOperatorReadScope(hasMission ? `${params.projectId}:${params.missionId}` : '');
  const [dataScope, setDataScope] = useState<string | null>(null);
  const [loadedMission, setMission] = useState<DroneMissionDetailM16 | null>(null);
  const [loadedCoverage, setCoverage] = useState<DroneMissionCoverageM19 | null>(null);
  const mission = dataScope && dataScope === b6Scope.key ? loadedMission : null;
  const coverage = dataScope && dataScope === b6Scope.key ? loadedCoverage : null;
  const [b6Loading, setB6Loading] = useState(false);
  const [b6Error, setB6Error] = useState<string | null>(null);
  const [selectedLegId, setSelectedLegId] = useState<string | null>(params.legId ?? null);
  const b6Serial = useRef(0);

  const loadB6Mission = useCallback(async () => {
    if (!hasMission || !params.projectId || !params.missionId) return;
    const isCurrent = b6Scope.capture();
    const request = ++b6Serial.current;
    if (!isCurrent()) return;
    setB6Loading(true);
    setB6Error(null);
    setCoverage(null);
    try {
      const detail = await getDroneMissionDetailM16(params.projectId, params.missionId);
      if (!isCurrent() || request !== b6Serial.current) return;
      setMission(detail.data);
      setDataScope(b6Scope.key);
      setSelectedLegId((prev) =>
        prev && detail.data.legs.some((l) => l.legId === prev)
          ? prev
          : (detail.data.legs[0]?.legId ?? null),
      );
      try {
        const cov = await getDroneMissionCoverageM19(params.projectId, params.missionId);
        if (isCurrent() && request === b6Serial.current) setCoverage(cov);
      } catch {
        if (isCurrent() && request === b6Serial.current) setCoverage(null);
      }
    } catch {
      if (!isCurrent() || request !== b6Serial.current) return;
      setMission(null);
      setCoverage(null);
      setB6Error('Không tải được bản đồ tuyến bay. Vui lòng thử lại.');
    } finally {
      if (isCurrent() && request === b6Serial.current) setB6Loading(false);
    }
  }, [hasMission, params.projectId, params.missionId, b6Scope.key, b6Scope.capture]);

  useEffect(() => {
    if (!hasMission) return;
    void loadB6Mission();
    return () => {
      b6Serial.current++;
    };
  }, [hasMission, loadB6Mission]);

  const [navError, setNavError] = useState<string | null>(null);

  // B6 two-edge open LineString geometry.
  const selectedLeg = useMemo(
    () => mission?.legs.find((l) => l.legId === selectedLegId) ?? mission?.legs[0] ?? null,
    [mission, selectedLegId],
  );
  const b6Geometry = useMemo(() => {
    if (!mission?.route) return null;
    return buildDroneTwoEdgeGeometry(mission.route, {
      selectedLeg,
      missingIntervals: coverage?.missingIntervals ?? [],
    });
  }, [mission, selectedLeg, coverage]);

  const b6NavTarget = useMemo(() => {
    if (!mission?.route || !selectedLeg) return null;
    return buildLegNavigationTarget(mission.route.centerline, selectedLeg, b6Geometry?.totalLengthM);
  }, [mission, selectedLeg, b6Geometry?.totalLengthM]);

  const activeNavUrl = b6NavTarget?.googleMapsUrl ?? null;
  const activeNavLabel = b6NavTarget && selectedLeg
    ? `Dẫn đường tim tuyến (${selectedLeg.fromM} m)`
    : 'Chưa có tọa độ dẫn đường';

  const handleOpenNavigation = () => {
    if (!activeNavUrl) return;
    setNavError(null);
    Linking.openURL(activeNavUrl).catch(() => {
      setNavError('Không mở được ứng dụng Google Maps trên thiết bị.');
    });
  };

  const fallbackSummary = useMemo(() => {
    if (mission) {
      return buildDroneMapFallbackSummary({
        legs: mission.legs,
        selectedLegId: selectedLeg?.legId,
        missingIntervals: coverage ? coverage.missingIntervals : null,
      });
    }
    return 'Chưa có hình học WGS84 cho tuyến bay này.';
  }, [mission, selectedLeg?.legId, coverage]);

  const mapCenter = b6Geometry?.center ?? null;

  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.screen}>
      <View style={styles.header}>
        <AnimatedPressable
          android_ripple={{ color: colors.accentSoft }}
          accessibilityRole="button"
          accessibilityLabel="Quay lại chi tiết chuyến bay"
          onPress={() => router.canGoBack() ? router.back() : router.replace('/(drone)/requests')}
          style={styles.iconButton}
        >
          <MaterialIcons name="arrow-back" size={23} color={colors.neutral} />
        </AnimatedPressable>
        <View style={styles.headerCopy}>
          <Text accessibilityRole="header" style={styles.headerTitle}>Bản đồ tuyến bay</Text>
          {!!mission?.routeName?.trim() && <Text style={styles.notice}>{mission.routeName}</Text>}
        </View>
        <AnimatedPressable
          android_ripple={{ color: colors.accentSoft }}
          accessibilityRole="button"
          accessibilityLabel="Tải lại bản đồ"
          disabled={b6Loading}
          onPress={() => void loadB6Mission()}
          style={styles.iconButton}
        >
          <MaterialIcons name="refresh" size={23} color={colors.neutral} />
        </AnimatedPressable>
      </View>

      {!hasMission ? (
        <View style={styles.center}>
          <EmptyState
            icon="error-outline"
            title="Thiếu thông tin chuyến bay"
            message="Vui lòng quay lại danh sách để chọn đúng chuyến bay cần mở bản đồ."
            actionLabel="Quay lại"
            onAction={() => router.back()}
          />
        </View>
      ) : b6Loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.notice}>Đang đọc bản đồ khảo sát…</Text>
        </View>
      ) : b6Error || !mission ? (
        <View style={styles.center}>
          <EmptyState
            icon="map"
            title="Chưa tải được bản đồ"
            message={b6Error ?? 'Vui lòng thử lại.'}
            actionLabel="Tải lại"
            onAction={() => void loadB6Mission()}
          />
        </View>
      ) : (
        <>
          {mission.legs.length > 0 ? (
            <View style={styles.selector}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.segmentList}>
                {mission.legs.map((leg) => {
                  const active = selectedLeg?.legId === leg.legId;
                  return (
                    <AnimatedPressable
                      key={leg.legId}
                      testID={`map-leg-${leg.legId}`}
                      android_ripple={{ color: colors.accentSoft }}
                      pressedScale={0.98}
                      accessibilityRole="tab"
                      accessibilityLabel={`${droneB6StripLabel(leg.stripId)} từ ${leg.fromM} đến ${leg.toM} mét`}
                      accessibilityState={{ selected: active }}
                      aria-selected={active}
                      onPress={() => setSelectedLegId(leg.legId)}
                      style={[styles.segment, active && styles.activeSegment]}
                    >
                      <Text style={[typography.labelLg, styles.segmentLabel, active && styles.activeLabel]}>
                        {droneB6StripLabel(leg.stripId)} · {leg.fromM}–{leg.toM} m
                      </Text>
                    </AnimatedPressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}

          <View testID="survey-map-canvas" style={styles.mapFrame}>
            {mapCenter ? (
              <RoadGuardMapLibre
                appearance="operator"
                key={`${b6Scope.key}:${selectedLeg?.legId ?? 'all'}`}
                style={styles.canvas}
                center={mapCenter}
                edgeLines={b6Geometry?.edgeLines ?? []}
                highlightLines={b6Geometry?.highlightLines ?? []}
                gapLines={b6Geometry?.gapLines ?? []}
                fitTo="route"
                fallbackSummary={fallbackSummary}
                markers={[]}
              />
            ) : (
              <View style={styles.center}>
                <EmptyState
                  icon="location-off"
                  title="Chưa có vị trí bản đồ"
                  message={fallbackSummary}
                />
              </View>
            )}
          </View>

          <View style={styles.footer}>
            <View style={styles.legendLabels}>
              <Text style={styles.notice}><Text style={styles.goodMark}>━</Text> Chặng đạt</Text>
              <Text style={styles.notice}><Text style={styles.activeMark}>━</Text> Chặng đang xử lý</Text>
              <Text style={styles.notice}><Text style={styles.gapMark}>┄</Text> Khoảng thiếu</Text>
            </View>
            <ScrollView style={styles.mapInfo} contentContainerStyle={styles.mapInfoContent}>
              <Text style={styles.notice}>{fallbackSummary}</Text>
              {navError ? <Text accessibilityRole="alert" style={styles.notice}>{navError}</Text> : null}
            </ScrollView>
            <Pressable
              testID="navigate-leg-centerline"
              accessibilityRole="button"
              accessibilityLabel={activeNavLabel}
              disabled={!activeNavUrl}
              onPress={handleOpenNavigation}
              android_ripple={{ color: colors.accentSoft }}
              style={[styles.legend, !activeNavUrl && styles.unavailableLegend]}
            >
              <MaterialIcons name="near-me" size={22} color={activeNavUrl ? colors.onPrimary : colors.secondary} />
              <Text style={[styles.navigationLabel, !activeNavUrl && styles.navigationUnavailable]}>{activeNavLabel}</Text>
              {activeNavUrl ? <MaterialIcons name="open-in-new" size={18} color={colors.onPrimary} /> : null}
            </Pressable>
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
  legendLabels: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  goodMark: { color: colors.positive },
  activeMark: { color: colors.accentText },
  gapMark: { color: colors.negative },
  mapInfo: { flexGrow: 0, maxHeight: 100, backgroundColor: colors.surface, borderRadius: 14 },
  mapInfoContent: { gap: 4, padding: 10 },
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
