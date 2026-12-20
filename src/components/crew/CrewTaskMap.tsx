import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, PanResponder, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { CrewPressable as Pressable } from './CrewMotion';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { CREW_WO_DETAIL } from '../../constants/routes';
import { MaterialIcons } from '@expo/vector-icons';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../design-tokens';
import { classifyCrewR4Error, getCrewTaskBundleR4, type CrewR4TaskSummary, type M05CrewTaskBundleResponse } from '../../api/crewTaskR4Api';
import { readCrewR4TaskAuthority } from '../../api/crewTaskR4AuthorityRead';
import { getFieldTaskGeometryReal, isCrewResourceId } from '../../api/crewApi';
import { readAssignedCrewInspectionTask } from '../../api/crewInspectionTaskRead';
import { buildCrewR4AccountScope, openDefaultCrewR4SqlitePort, readCrewR4OfflineBundle } from '../../api/crewTaskR4BundleStore';
import { currentQueueIdentity, sameQueueIdentity, type QueueIdentity } from '../../offline/upload-queue';
import { useAuthStore } from '../../store/auth';
import { crewDefectCoordinates, crewRouteCoordinates } from '../../utils/crew-map-geometry';
import { RoadGuardMapLibre, type MapMarker } from '../map/RoadGuardMapLibre';
import { CrewLocationDirections } from './CrewLocationDirections';

function canReadSavedGeometry(error: unknown) {
  const failure = classifyCrewR4Error(error);
  const raw = (error as { code?: string } | null)?.code;
  if (raw === 'ERR_CANCELED' || raw === 'auth_session_changed' || failure.code === 'assignment_revoked') return false;
  return failure.status == null
    ? failure.code === 'network_error' || failure.code === 'request_timeout'
    : failure.status === 408 || failure.status >= 500;
}

function mapFacts(task: CrewR4TaskSummary, defects: M05CrewTaskBundleResponse['defects'], bundle?: M05CrewTaskBundleResponse) {
  const markers: MapMarker[] = [];
  const seen = new Set<string>();
  for (const defect of defects ?? []) {
    const point = crewDefectCoordinates(defect.point);
    if (!point || seen.has(defect.defectId)) continue;
    seen.add(defect.defectId);
    markers.push({ id: `defect:${defect.defectId}`, title: 'Vị trí hư hỏng', coordinate: [point.longitude, point.latitude], type: 'defect' });
  }
  for (const target of bundle?.verificationTargets ?? []) {
    const point = crewDefectCoordinates(target);
    if (!point || seen.has(target.defectId ?? '')) continue;
    markers.push({ id: `target:${target.pointId}`, title: 'Điểm xác minh', coordinate: [point.longitude, point.latitude], type: 'survey' });
  }
  const coordinates = bundle ? crewRouteCoordinates({ wgs84Geometry: { type: 'LineString', coordinates: bundle.route?.centerline } }) : [];
  return { task, markers, coordinates };
}

async function readMapFacts(owner: QueueIdentity, projectId: string, taskId: string, allowSaved: boolean) {
  const assertCurrent = () => {
    if (!sameQueueIdentity(owner)) throw Error('crew_session_changed');
  };
  const owned = (task?: CrewR4TaskSummary) => task?.crewId === owner.actor && task.projectId === projectId && task.taskId === taskId;
  const readSaved = async () => {
    const port = await openDefaultCrewR4SqlitePort();
    assertCurrent();
    const scope = buildCrewR4AccountScope({ actorId: owner.actor, environment: owner.environment, role: owner.role });
    const record = await readCrewR4OfflineBundle(port, scope, projectId, taskId);
    assertCurrent();
    return owned(record?.bundle.task) ? record?.bundle : undefined;
  };
  assertCurrent();
  const detail = await readCrewR4TaskAuthority(owner, projectId, taskId).catch(async error => {
    assertCurrent();
    if (!allowSaved || !canReadSavedGeometry(error)) throw error;
    const saved = await readSaved();
    if (!saved) throw error;
    return { data: { ...saved.task, round: saved.task.round ?? saved.round, defects: saved.defects, packageId: saved.task.packageId ?? null }, saved };
  });
  assertCurrent();
  const task = detail.data;
  if ('saved' in detail) return mapFacts(task, task.defects, detail.saved);
  // An OFFERED M05 is a preparation request. The map only reads M02 in this state.
  if (!['ACCEPTED', 'IN_PROGRESS', 'INPROGRESS', 'SUBMITTED', 'COMPLETED'].includes(task.state)) return mapFacts(task, task.defects);
  const matches = (bundle: M05CrewTaskBundleResponse) => owned(bundle.task) &&
    bundle.task.assignmentId === task.assignmentId && bundle.task.version === task.version &&
    (task.round == null || bundle.round === task.round) &&
    bundle.route?.routeId === task.routeId;
  const bundle = await getCrewTaskBundleR4(projectId, taskId, task.assignmentId).then(result => result.data).catch(async error => {
    assertCurrent();
    if (!allowSaved || !canReadSavedGeometry(error)) {
      if (!allowSaved || classifyCrewR4Error(error).code === 'assignment_revoked') throw error;
      return undefined;
    }
    return readSaved();
  });
  assertCurrent();
  return mapFacts(task, task.defects, bundle && matches(bundle) ? bundle : undefined);
}

async function readInspectionMapFacts(owner: QueueIdentity, projectId: string, taskId: string) {
  let sessionChanged = false;
  const check = () => {
    if (sessionChanged || !sameQueueIdentity(owner)) throw Error('crew_session_changed');
  };
  check();
  const unsubscribe = useAuthStore.subscribe(() => { if (!sameQueueIdentity(owner)) sessionChanged = true; });
  try {
    const { data: detail, etag, assignmentId } = await readAssignedCrewInspectionTask(owner, projectId, taskId);
    check();
    const geometry = await getFieldTaskGeometryReal(projectId, taskId);
    check();
    if (geometry.etag !== etag ||
        !isCrewResourceId(detail.routeVersionId) || !isCrewResourceId(detail.segmentSetId) ||
        geometry.data.routeVersionId !== detail.routeVersionId || geometry.data.segmentSetId !== detail.segmentSetId) {
      throw Error('crew_geometry_scope_changed');
    }
    const point = crewDefectCoordinates(detail.defectTarget);
    const markers: MapMarker[] = point ? [{
      id: `task:${taskId}`, title: 'Vị trí hư hỏng', coordinate: [point.longitude, point.latitude], type: 'defect',
    }] : [];
    return {
      task: { crewId: owner.actor, projectId, taskId, assignmentId, version: detail.version, round: undefined },
      markers,
      coordinates: crewRouteCoordinates(geometry.data.route),
    };
  } catch (error) {
    check();
    throw error;
  } finally {
    unsubscribe();
  }
}

function mapReadError(error: unknown) {
  const { status, code } = classifyCrewR4Error(error);
  if (status === 401) return 'Phiên đã hết hạn.';
  if (status === 403) return 'Không có quyền đọc nhiệm vụ.';
  if (status === 404) return 'Nhiệm vụ không còn tồn tại.';
  if (status === 409 && code === 'source_not_ready') return 'Dữ liệu tuyến chưa sẵn sàng. Vui lòng tải lại sau.';
  if (status === 409 || code === 'assignment_revoked' || (error as Error | null)?.message === 'crew_geometry_scope_changed') {
    return 'Dữ liệu nhiệm vụ đã thay đổi. Vui lòng tải lại.';
  }
  return 'Chưa tải được bản đồ. Vui lòng thử lại.';
}

/** Read-only assigned task map. Source geometry and current assignment remain server authority. */
export function CrewTaskMap({ projectId, taskId, onBack, inspectionRead = false }: {
  projectId: string; taskId: string; onBack?: () => void; inspectionRead?: boolean;
}) {
  const router = useRouter();
  const { width, fontScale, height } = useWindowDimensions();
  const compactActions = width / fontScale < 360;
  useAuthStore(state => state.token);
  useAuthStore(state => state.user);
  useAuthStore(state => state.status);
  const [identity] = useState(currentQueueIdentity);
  const [facts, setFacts] = useState<Awaited<ReturnType<typeof readMapFacts | typeof readInspectionMapFacts>> | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const sequence = useRef(0);

  const [sheetHeight, setSheetHeight] = useState(240);
  const sheetHeightRef = useRef(240);
  const translateY = useRef(Animated?.Value ? new Animated.Value(0) : null).current;
  const isCollapsedRef = useRef(false);
  const collapsedHeaderHeightRef = useRef(64);
  const [isCollapsed, setIsCollapsed] = useState(false);

  const getCollapsedOffset = () => Math.max(0, sheetHeightRef.current - collapsedHeaderHeightRef.current);

  const collapseSheet = () => {
    isCollapsedRef.current = true;
    setIsCollapsed(true);
    if (translateY && Animated?.spring) {
      Animated.spring(translateY, {
        toValue: getCollapsedOffset(),
        useNativeDriver: true,
        bounciness: 3,
        speed: 16,
      }).start();
    }
  };

  const expandSheet = () => {
    isCollapsedRef.current = false;
    setIsCollapsed(false);
    if (translateY && Animated?.spring) {
      Animated.spring(translateY, {
        toValue: 0,
        useNativeDriver: true,
        bounciness: 4,
        speed: 16,
      }).start();
    }
  };

  const toggleSheet = () => {
    if (isCollapsedRef.current) {
      expandSheet();
    } else {
      collapseSheet();
    }
  };

  const panResponder = useRef(
    PanResponder?.create
      ? PanResponder.create({
          onStartShouldSetPanResponder: () => false,
          onMoveShouldSetPanResponder: (_, gestureState) => Math.abs(gestureState.dy) > 5,
          onPanResponderMove: (_, gestureState) => {
            if (!translateY) return;
            const offset = getCollapsedOffset();
            const base = isCollapsedRef.current ? offset : 0;
            let nextVal = base + gestureState.dy;
            if (nextVal < -15) nextVal = -15;
            if (nextVal > offset + 15) nextVal = offset + 15;
            translateY.setValue(nextVal);
          },
          onPanResponderRelease: (_, gestureState) => {
            if (!isCollapsedRef.current) {
              if (gestureState.dy > 30 || gestureState.vy > 0.3) {
                collapseSheet();
              } else {
                expandSheet();
              }
            } else {
              if (gestureState.dy < -30 || gestureState.vy < -0.3) {
                expandSheet();
              } else {
                collapseSheet();
              }
            }
          },
        })
      : { panHandlers: {} }
  ).current;

  const read = async () => {
    if (!identity || identity.role !== 'REPAIR_CREW') return;
    if (!isCrewResourceId(projectId) || !isCrewResourceId(taskId)) {
      setError('Thiếu mã nhiệm vụ hoặc dự án hợp lệ.');
      setBusy(false);
      return;
    }
    const n = ++sequence.current;
    setBusy(true); setFacts(null); setError('');
    try {
      const result = inspectionRead ? await readInspectionMapFacts(identity, projectId, taskId)
        : await readMapFacts(identity, projectId, taskId, true);
      if (n === sequence.current && sameQueueIdentity(identity)) setFacts(result);
    } catch (e) {
      if (n === sequence.current && sameQueueIdentity(identity)) {
        setError(mapReadError(e));
      }
    } finally { if (n === sequence.current) setBusy(false); }
  };
  useEffect(() => { void read(); return () => { sequence.current++; }; }, []);
  if (!identity || identity.role !== 'REPAIR_CREW' || !sameQueueIdentity(identity)) return null;
  const coordinates = facts?.coordinates ?? [];
  const markers = facts?.markers ?? [];
  const center = coordinates[0] ?? markers[0]?.coordinate;
  const locationHeading = markers.length ? `${markers.length} điểm GPS nhiệm vụ` : 'Chưa có dữ liệu vị trí';
  const showSheet = Boolean(facts);
  const visibleSheetHeight = showSheet
    ? (isCollapsed ? collapsedHeaderHeightRef.current : sheetHeight)
    : 0;
  const SheetContainer = Animated?.View ?? View;

  return <SafeAreaView edges={['top', 'bottom', 'left', 'right']} style={styles.screen}>
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel="Quay lại nhiệm vụ" onPress={() => {
        if (onBack) onBack();
        else if (router.canGoBack()) router.back();
        else router.replace({ pathname: CREW_WO_DETAIL, params: { id: taskId, projectId } });
      }} style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}><MaterialIcons name="arrow-back" size={24} color={colors.neutral} /></Pressable>
      <View style={styles.title}><Text accessibilityRole="header" style={styles.headerHeading}>Bản đồ nhiệm vụ</Text><Text style={styles.headerHint}>Vị trí và hình học tuyến</Text></View>
      <Pressable accessibilityRole="button" accessibilityLabel="Tải lại bản đồ" accessibilityState={{ disabled: busy, busy }} disabled={busy} onPress={() => void read()} style={({ pressed }) => [styles.refresh, pressed && styles.pressed, busy && styles.disabled]}><MaterialIcons name="refresh" size={22} color={colors.neutral} />{!compactActions ? <Text style={styles.headerAction}>Tải lại</Text> : null}</Pressable>
    </View>
    {busy ? <View style={styles.center}><View style={styles.statePanel}><ActivityIndicator color={colors.brandGold} /><View style={styles.stateCopy}><Text style={styles.heading}>Đang tải bản đồ…</Text><Text style={styles.hint}>Đang đọc vị trí và hình học từ hồ sơ nhiệm vụ.</Text></View></View></View> : error ? <View style={styles.center}><View style={styles.statePanel}><MaterialIcons name="error-outline" size={28} color={colors.secondary} /><View style={styles.stateCopy}><Text style={styles.heading}>Chưa thể hiển thị bản đồ</Text><Text accessibilityRole="alert" style={styles.body}>{error}</Text></View></View></View> : <>
      <View style={styles.mapStage}>
        <View style={styles.canvas}>
          {center ? (
            <RoadGuardMapLibre
              appearance="crew"
              style={styles.canvas}
              center={center}
              routeCoordinates={coordinates}
              fitTo={markers.length ? 'all' : 'route'}
              controlsBottomOffset={visibleSheetHeight}
              fitPadding={{ top: 24, bottom: visibleSheetHeight + 24, left: 48 }}
              markers={markers}
            />
          ) : (
            <View style={[styles.center, showSheet && { paddingBottom: visibleSheetHeight + spacing.md }]}>
              <View style={styles.statePanel}>
                <MaterialIcons name="location-off" size={28} color={colors.brandGold} />
                <View style={styles.stateCopy}>
                  <Text style={styles.heading}>{locationHeading}</Text>
                  <Text style={styles.hint}>Có thể tải lại để kiểm tra dữ liệu mới hoặc quay lại nhiệm vụ.</Text>
                </View>
              </View>
            </View>
          )}
        </View>
        {showSheet && facts ? (
          <SheetContainer
            testID="crew-task-map-sheet"
            onLayout={(e: { nativeEvent: { layout: { height: number } } }) => {
              const h = e.nativeEvent.layout.height;
              if (h > 80 && Math.abs(h - sheetHeightRef.current) > 2) {
                sheetHeightRef.current = h;
                setSheetHeight(h);
                if (isCollapsedRef.current && translateY) {
                  translateY.setValue(getCollapsedOffset());
                }
              }
            }}
            style={[
              styles.bottomSheet,
              translateY ? { transform: [{ translateY }] } : undefined,
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: !isCollapsed }}
              accessibilityLabel={isCollapsed ? 'Mở rộng bảng thông tin GPS' : 'Thu gọn bảng thông tin GPS'}
              onPress={toggleSheet}
              style={styles.dragHeader}
              onLayout={(e: { nativeEvent: { layout: { height: number } } }) => {
                collapsedHeaderHeightRef.current = e.nativeEvent.layout.height;
                if (isCollapsedRef.current && translateY) {
                  translateY.stopAnimation?.();
                  translateY.setValue(getCollapsedOffset());
                }
              }}
              {...panResponder.panHandlers}
            >
              <View style={styles.handleBar}>
                <View style={styles.handle} />
              </View>
              {isCollapsed ? (
                <View style={styles.collapsedSummaryRow}>
                  <View style={styles.collapsedLeft}>
                    <MaterialIcons name="place" size={18} color={colors.secondary} accessible={false} />
                    <Text style={styles.sourceLabel} numberOfLines={1}>{locationHeading}</Text>
                  </View>
                  <View style={styles.collapsedRight}>
                    <Text style={styles.collapsedHint}>Mở rộng</Text>
                    <MaterialIcons name="keyboard-arrow-up" size={20} color={colors.secondary} />
                  </View>
                </View>
              ) : (
                <View style={styles.expandedHeaderRow}>
                  <MaterialIcons name="place" size={22} color={colors.secondary} accessible={false} />
                  <View style={styles.title}>
                    <Text style={styles.sourceLabel}>{locationHeading}</Text>
                    {center && !coordinates.length ? <Text style={styles.hint}>Chưa có đường tuyến cho nhiệm vụ này.</Text> : null}
                  </View>
                  <View style={styles.togglePill}>
                    <MaterialIcons name="keyboard-arrow-down" size={20} color={colors.neutral} />
                  </View>
                </View>
              )}
            </Pressable>
            <ScrollView
              style={[styles.directions, { maxHeight: Math.min(height * 0.36, 320) }]}
              contentContainerStyle={styles.directionsContent}
              showsVerticalScrollIndicator
              keyboardShouldPersistTaps="handled"
              accessibilityElementsHidden={isCollapsed}
              importantForAccessibility={isCollapsed ? 'no-hide-descendants' : 'auto'}
            >
              <CrewLocationDirections
                markers={markers}
                revalidate={async marker => {
                  const n = sequence.current;
                  if (inspectionRead) {
                    try {
                      const fresh = await readInspectionMapFacts(identity, projectId, taskId);
                      if (n !== sequence.current || !sameQueueIdentity(identity)) return false;
                      if (fresh.task.assignmentId === facts.task.assignmentId && fresh.task.version === facts.task.version &&
                          fresh.markers.some(point => point.id === marker.id &&
                            point.coordinate.every((value, index) => value === marker.coordinate[index]))) return true;
                      throw Error('crew_geometry_scope_changed');
                    } catch (error) {
                      if (n === sequence.current && sameQueueIdentity(identity)) {
                        setFacts(null);
                        setError(mapReadError(error));
                      }
                      return false;
                    }
                  }
                  const fresh = marker.type === 'defect'
                    ? await readCrewR4TaskAuthority(identity, projectId, taskId).then(({ data }) => mapFacts(data, data.defects))
                    : await readMapFacts(identity, projectId, taskId, false);
                  return sameQueueIdentity(identity) && fresh.task.crewId === identity.actor &&
                    fresh.task.projectId === projectId && fresh.task.taskId === taskId &&
                    fresh.task.assignmentId === facts.task.assignmentId && fresh.task.version === facts.task.version &&
                    fresh.task.round === facts.task.round &&
                    fresh.markers.some(point => point.id === marker.id &&
                      point.coordinate.every((value, index) => value === marker.coordinate[index]));
                }}
              />
            </ScrollView>
          </SheetContainer>
        ) : null}
      </View>
    </>}
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  mapStage: { flex: 1, position: 'relative', overflow: 'hidden', backgroundColor: colors.background },
  bottomSheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: 1,
    borderColor: colors.border,
    zIndex: 30,
  },
  dragHeader: {
    minHeight: 60,
    paddingHorizontal: spacing.md,
    paddingTop: 2,
    paddingBottom: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
  },
  handleBar: { width: '100%', alignItems: 'center', paddingVertical: 6 },
  handle: { width: 44, height: 5, borderRadius: radius.full, backgroundColor: colors.border },
  collapsedSummaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4, gap: spacing.sm },
  collapsedLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minWidth: 0 },
  collapsedRight: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 4 },
  collapsedHint: { ...typography.caption, color: colors.secondary },
  expandedHeaderRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingVertical: 4 },
  togglePill: { width: 32, height: 32, borderRadius: radius.full, backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  directions: { flexGrow: 0, backgroundColor: colors.surface },
  directionsContent: { paddingHorizontal: 12, paddingVertical: 10 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.background },
  iconButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  title: { flex: 1, minWidth: 0, gap: 4 },
  headerHeading: { ...typography.titleLg, color: colors.neutral },
  headerHint: { ...typography.caption, color: colors.secondary },
  headerAction: { ...typography.labelLg, color: colors.neutral },
  heading: { ...typography.titleMd, color: colors.neutral },
  body: { ...typography.bodyMd, color: colors.secondary },
  refresh: { minHeight: 48, minWidth: 48, paddingHorizontal: 8, paddingVertical: 10, gap: 6, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  pressed: { backgroundColor: colors.accentSoft },
  disabled: { opacity: 0.5 },
  canvas: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.background },
  statePanel: { width: '100%', maxWidth: 420, padding: 16, gap: 12, backgroundColor: colors.surface, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  stateCopy: { gap: 8 },
  sourceLabel: { ...typography.labelLg, color: colors.neutral },
  hint: { ...typography.caption, color: colors.secondary },
});
