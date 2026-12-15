import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useOperatorWorkPackage } from '../../src/hooks/useOperatorWorkPackage';
import { useOperatorReadScope } from '../../src/hooks/useOperatorReadScope';
import { operatorMapSegments } from '../../src/api/operatorMapGeometry';
import { operatorCachedNotice } from '../../src/api/operatorOfflineCache';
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
  type Wgs84Coord,
} from '../../src/api/droneB6Geometry';
import { RoadGuardMapLibre } from '../../src/components/map/RoadGuardMapLibre';
import { EmptyState } from '../../src/components/EmptyState';
import { warmColors as colors, warmTypography as typography } from '../../src/design-tokens';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';

/**
 * Focused MapLibre view for Drone Operator.
 * - B6 mission mode (`projectId` + `missionId`): renders exactly 2 open edge LineStrings,
 *   selected-leg highlight `[fromM, toM]`, missing-interval `gapLines`, readable `fallbackSummary`,
 *   and UI-only Google Maps navigation to centerline `fromM`.
 * - Legacy pinned work-package mode (`taskId`): renders assigned WGS84 segments with centerline start navigation.
 */
export default function DroneSurveyMapScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    taskId?: string;
    code?: string;
    projectId?: string;
    missionId?: string;
    legId?: string;
    mode?: string;
  }>();
  const isB6Mode = Boolean(params.projectId && params.missionId);
  const missingB6Identity =
    !isB6Mode && (params.mode === 'b6' || Boolean(params.missionId) || (Boolean(params.projectId) && !params.taskId && !params.code));
  const target = params.taskId || params.code || '';

  // Legacy work-package read (skipped when in B6 mission mode or missing B6 identity).
  const legacy = useOperatorWorkPackage(isB6Mode || missingB6Identity ? '' : target);

  // B6 mission read (M16 + M19).
  const b6Scope = useOperatorReadScope(isB6Mode ? `${params.projectId}:${params.missionId}` : '');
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
    if (!isB6Mode || !params.projectId || !params.missionId) return;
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
  }, [isB6Mode, params.projectId, params.missionId, b6Scope.key, b6Scope.capture]);

  useEffect(() => {
    if (!isB6Mode) return;
    void loadB6Mission();
    return () => {
      b6Serial.current++;
    };
  }, [isB6Mode, loadB6Mission]);

  // Legacy segment state.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [navError, setNavError] = useState<string | null>(null);

  const segments =
    !isB6Mode && !legacy.loading && legacy.workPackage
      ? legacy.workPackage.geometryRefs.flatMap((ref) => {
          const source = legacy.geometries.find(
            (g) => g.route.routeVersionId === ref.routeVersionId && g.segmentSet.id === ref.segmentSetId,
          );
          return source ? operatorMapSegments(ref, source) : [];
        })
      : [];
  const selectedSegment = segments.find((s) => s.id === selectedId) ?? segments[0];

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

  const legacyStartCoord: Wgs84Coord | null = selectedSegment?.coordinates?.[0] ?? null;
  const legacyNavUrl = legacyStartCoord
    ? `https://www.google.com/maps/dir/?api=1&destination=${legacyStartCoord[1].toFixed(6)},${legacyStartCoord[0].toFixed(6)}`
    : null;

  const activeNavUrl = isB6Mode ? (b6NavTarget?.googleMapsUrl ?? null) : legacyNavUrl;
  const activeNavLabel = isB6Mode
    ? selectedLeg
      ? `Dẫn đường tim tuyến (${selectedLeg.fromM} m)`
      : 'Chưa có tọa độ dẫn đường'
    : legacyStartCoord
      ? 'Dẫn đường tới điểm đầu đoạn'
      : 'Chưa có tọa độ dẫn đường';

  const handleOpenNavigation = () => {
    if (!activeNavUrl) return;
    setNavError(null);
    Linking.openURL(activeNavUrl).catch(() => {
      setNavError('Không mở được ứng dụng Google Maps trên thiết bị.');
    });
  };

  const loading = isB6Mode ? b6Loading : legacy.loading;
  const error = isB6Mode ? b6Error : legacy.error;
  const reload = isB6Mode ? loadB6Mission : legacy.reload;

  const fallbackSummary = useMemo(() => {
    if (isB6Mode && mission) {
      return buildDroneMapFallbackSummary({
        legs: mission.legs,
        selectedLegId: selectedLeg?.legId,
        missingIntervals: coverage?.missingIntervals ?? [],
      });
    }
    if (segments.length > 0) {
      const activeIdx = segments.findIndex((s) => s.id === selectedSegment?.id);
      return `Đoạn ${selectedSegment?.sequence ?? activeIdx + 1}/${segments.length} phân đoạn khảo sát đã ghim`;
    }
    return 'Chưa có hình học WGS84 cho tuyến bay này.';
  }, [isB6Mode, mission, selectedLeg?.legId, coverage?.missingIntervals, segments, selectedSegment]);

  const mapCenter = isB6Mode ? (b6Geometry?.center ?? null) : legacyStartCoord;
  const legacyCoordinates = !isB6Mode ? (selectedSegment?.coordinates ?? []) : [];

  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.screen}>
      <View style={styles.header}>
        <AnimatedPressable
          android_ripple={{ color: colors.accentSoft }}
          accessibilityRole="button"
          accessibilityLabel={isB6Mode ? "Quay lại chi tiết chuyến bay" : "Quay lại gói công việc"}
          onPress={() => router.back()}
          style={styles.iconButton}
        >
          <MaterialIcons name="arrow-back" size={23} color={colors.neutral} />
        </AnimatedPressable>
        <View style={styles.headerCopy}>
          <Text accessibilityRole="header" style={styles.headerTitle}>{isB6Mode ? 'Bản đồ tuyến bay' : 'Bản đồ khảo sát'}</Text>
          {!!mission?.routeName?.trim() && <Text style={styles.notice}>{mission.routeName}</Text>}
        </View>
        <AnimatedPressable
          android_ripple={{ color: colors.accentSoft }}
          accessibilityRole="button"
          accessibilityLabel="Tải lại bản đồ"
          disabled={loading}
          onPress={() => void reload()}
          style={styles.iconButton}
        >
          <MaterialIcons name="refresh" size={23} color={colors.neutral} />
        </AnimatedPressable>
      </View>

      {missingB6Identity ? (
        <View style={styles.center}>
          <EmptyState
            icon="error-outline"
            title="Thiếu thông tin chuyến bay"
            message="Vui lòng quay lại danh sách để chọn đúng chuyến bay cần mở bản đồ."
            actionLabel="Quay lại"
            onAction={() => router.back()}
          />
        </View>
      ) : loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.notice}>Đang đọc bản đồ khảo sát…</Text>
        </View>
      ) : error || (isB6Mode ? !mission : !legacy.workPackage) ? (
        <View style={styles.center}>
          <EmptyState
            icon="map"
            title="Chưa tải được bản đồ"
            message={error ?? 'Vui lòng thử lại.'}
            actionLabel="Tải lại"
            onAction={() => void reload()}
          />
        </View>
      ) : (
        <>
          {isB6Mode && mission && mission.legs.length > 0 ? (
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
                      accessibilityLabel={`Chặng dải ${leg.stripId} từ ${leg.fromM} đến ${leg.toM} mét`}
                      accessibilityState={{ selected: active }}
                      aria-selected={active}
                      onPress={() => setSelectedLegId(leg.legId)}
                      style={[styles.segment, active && styles.activeSegment]}
                    >
                      <Text style={[typography.labelLg, styles.segmentLabel, active && styles.activeLabel]}>
                        Dải {leg.stripId} · {leg.fromM}–{leg.toM} m
                      </Text>
                    </AnimatedPressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : !isB6Mode && segments.length > 0 ? (
            <View style={styles.selector}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.segmentList}>
                {segments.map((segment, index) => (
                  <AnimatedPressable
                    android_ripple={{ color: colors.accentSoft }}
                    pressedScale={0.98}
                    key={segment.id}
                    testID={`map-segment-${segment.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Đoạn ${segment.sequence ?? index + 1}`}
                    accessibilityState={{ selected: selectedSegment?.id === segment.id }}
                    onPress={() => setSelectedId(segment.id)}
                    style={[styles.segment, selectedSegment?.id === segment.id && styles.activeSegment]}
                  >
                    <Text
                      style={[
                        typography.labelLg,
                        styles.segmentLabel,
                        selectedSegment?.id === segment.id && styles.activeLabel,
                      ]}
                    >
                      Đoạn {segment.sequence ?? index + 1}
                    </Text>
                  </AnimatedPressable>
                ))}
              </ScrollView>
            </View>
          ) : null}

          <View testID="survey-map-canvas" style={styles.mapFrame}>
            {mapCenter ? (
              <RoadGuardMapLibre
                appearance="operator"
                key={isB6Mode ? `${b6Scope.key}:${selectedLeg?.legId ?? 'all'}` : `${legacy.scopeKey}:${selectedSegment?.id ?? 'seg'}`}
                style={styles.canvas}
                center={mapCenter}
                routeCoordinates={legacyCoordinates}
                edgeLines={isB6Mode && b6Geometry ? b6Geometry.edgeLines : []}
                highlightLines={isB6Mode && b6Geometry ? b6Geometry.highlightLines : []}
                gapLines={isB6Mode && b6Geometry ? b6Geometry.gapLines : []}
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
            {isB6Mode && <View style={styles.legendLabels}>
              <Text style={styles.notice}><Text style={styles.goodMark}>━</Text> Chặng đạt</Text>
              <Text style={styles.notice}><Text style={styles.activeMark}>━</Text> Chặng đang xử lý</Text>
              <Text style={styles.notice}><Text style={styles.gapMark}>┄</Text> Khoảng thiếu</Text>
            </View>}
            <ScrollView style={styles.mapInfo} contentContainerStyle={styles.mapInfoContent}>
              <Text style={styles.notice}>{fallbackSummary}</Text>
              {navError ? <Text accessibilityRole="alert" style={styles.notice}>{navError}</Text> : null}
              {!isB6Mode && (legacy.geometryError || legacyCoordinates.length === 0 || legacy.cachedAt) ? (
                <Text accessibilityRole="alert" style={styles.notice}>
                  {legacy.geometryError ??
                    (legacyCoordinates.length === 0
                      ? 'Đoạn này chưa có hình học WGS84.'
                      : operatorCachedNotice(legacy.cachedAt!))}
                </Text>
              ) : null}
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
