import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Image, PanResponder, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { CrewPressable as Pressable } from './CrewMotion';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { CREW_WO_DETAIL } from '../../constants/routes';
import { MaterialIcons } from '@expo/vector-icons';
import { radius, spacing, warmTypography as typography } from '../../design-tokens';
import { createCrewStyles } from './crewTheme';
import { readAssignedFieldFacts, currentQueueIdentity, crewReadGuard } from '../../api/crewSafetyWorkflow';
import { sameQueueIdentity } from '../../offline/upload-queue';
import { crewDefectCoordinates, crewRouteCoordinates } from '../../utils/crew-map-geometry';
import { RoadGuardMapLibre } from '../map/RoadGuardMapLibre';
import { crewTaskLocationMarkers } from '../../utils/crew-task-location';
import { CrewLocationDirections } from './CrewLocationDirections';

/** Read-only assigned task map. Source geometry and current assignment remain server authority. */
export function CrewTaskMap({ projectId, taskId }: { projectId: string; taskId: string }) {
  const { colors, styles, terrain } = useStyles();
  const router = useRouter();
  const { width, fontScale, height } = useWindowDimensions();
  const compactActions = width / fontScale < 360;
  const [identity] = useState(currentQueueIdentity);
  const [facts, setFacts] = useState<Awaited<ReturnType<typeof readAssignedFieldFacts>> | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [selectedSegment, setSelectedSegment] = useState<string | null>(null);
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
    if (!identity) return;
    const n = ++sequence.current;
    setBusy(true); setFacts(null); setError(''); setSelectedSegment(null);
    try {
      const result = await readAssignedFieldFacts(identity, projectId, taskId);
      crewReadGuard(identity);
      if (n === sequence.current) setFacts(result);
    } catch (e) {
      if (n === sequence.current && sameQueueIdentity(identity)) {
        const status = (e as { response?: { status?: number } })?.response?.status;
        const changed = ['crew_task_changed', 'crew_location_references_changed', 'geometry_source_changed'].includes((e as Error)?.message);
        setError(status === 401 ? 'Phiên đã hết hạn.' : status === 403 ? 'Không có quyền đọc nhiệm vụ.' : status === 404 ? 'Nhiệm vụ không còn tồn tại.' : status === 409 || changed ? 'Dữ liệu nhiệm vụ đã thay đổi. Vui lòng tải lại.' : 'Chưa tải được bản đồ. Vui lòng thử lại.');
      }
    } finally { if (n === sequence.current) setBusy(false); }
  };
  useEffect(() => { void read(); return () => { sequence.current++; }; }, []);
  try { if (!identity) return null; crewReadGuard(identity); } catch { return null; }
  const target = crewDefectCoordinates(facts?.defectTarget);
  const source = selectedSegment ? facts?.geometry?.segments.find(s => s.id === selectedSegment) : facts?.geometry?.route;
  const coordinates = source ? crewRouteCoordinates(source) : [];
  const markers = crewTaskLocationMarkers(target, facts?.locationReferences);
  const center = coordinates[0] ?? markers[0]?.coordinate;
  const locationHeading = target ? 'Vị trí hư hỏng'
    : markers.length ? `${markers.length} điểm GPS tham khảo` : 'Chưa có dữ liệu vị trí';
  const showSheet = Boolean(facts);
  const visibleSheetHeight = showSheet
    ? (isCollapsed ? collapsedHeaderHeightRef.current : sheetHeight)
    : 0;
  const SheetContainer = Animated?.View ?? View;

  return <SafeAreaView edges={['top', 'bottom', 'left', 'right']} style={styles.screen}>
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel="Quay lại nhiệm vụ" onPress={() => {
        if (router.canGoBack()) router.back();
        else router.replace({ pathname: CREW_WO_DETAIL, params: { id: taskId, projectId } });
      }} style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}><MaterialIcons name="arrow-back" size={24} color={terrain.onHeader} /></Pressable>
      <View style={styles.logoFrame}><Image accessible={false} source={require('../../../assets/logo_hoanghai_icon.png')} style={styles.logo} resizeMode="contain" /></View>
      <View style={styles.title}><Text style={styles.headerHeading}>Bản đồ nhiệm vụ</Text><Text style={styles.headerHint}>Vị trí và hình học tuyến</Text></View>
      <Pressable accessibilityRole="button" accessibilityLabel="Tải lại bản đồ" accessibilityState={{ disabled: busy, busy }} disabled={busy} onPress={() => void read()} style={({ pressed }) => [styles.refresh, pressed && styles.pressed, busy && styles.disabled]}><MaterialIcons name="refresh" size={22} color={terrain.onHeader} />{!compactActions ? <Text style={styles.headerAction}>Tải lại</Text> : null}</Pressable>
    </View>
    {busy ? <View style={styles.center}><View style={styles.statePanel}><ActivityIndicator color={colors.brandGold} /><View style={styles.stateCopy}><Text style={styles.heading}>Đang tải bản đồ…</Text><Text style={styles.hint}>Đang đọc vị trí và hình học từ hồ sơ nhiệm vụ.</Text></View></View></View> : error ? <View style={styles.center}><View style={styles.statePanel}><MaterialIcons name="error-outline" size={28} color={colors.secondary} /><View style={styles.stateCopy}><Text style={styles.heading}>Chưa thể hiển thị bản đồ</Text><Text accessibilityRole="alert" style={styles.body}>{error}</Text></View></View></View> : <>
      {facts?.geometry ? <View style={styles.selector}><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.choices}>
        {[{ id: null, label: 'Tuyến' }, ...facts.geometry.segments.map(s => ({ id: s.id, label: `Đoạn ${s.sequence}` }))].map(choice => <Pressable key={choice.id ?? 'route'} accessibilityRole="button" accessibilityState={{ selected: selectedSegment === choice.id }} onPress={() => setSelectedSegment(choice.id)} style={[styles.choice, selectedSegment === choice.id && styles.active]}><Text style={[styles.actionLabel, selectedSegment === choice.id && styles.activeLabel]}>{choice.label}</Text></Pressable>)}
      </ScrollView></View> : null}
      <View style={styles.mapStage}>
        <View style={styles.canvas}>
          {center ? (
            <RoadGuardMapLibre
              appearance="crew"
              key={selectedSegment ?? 'route'}
              style={styles.canvas}
              center={center}
              routeCoordinates={coordinates}
              fitTo={markers.some(marker => marker.type === 'survey') ? 'all' : 'route'}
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
                    {!target && markers.length > 0 ? <Text style={styles.hint}>Dùng các điểm này để dẫn đường và đối chiếu vị trí hư hỏng tại hiện trường.</Text> : null}
                    {center && !coordinates.length ? <Text style={styles.hint}>{facts?.geometry ? 'Chưa có đường tuyến cho phần đang chọn.' : 'Tuyến chưa sẵn sàng.'}</Text> : null}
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
                projectId={projectId}
                taskId={taskId}
                assignmentId={facts.assignmentId}
                etag={facts.etag}
                target={target}
                references={facts.locationReferences}
              />
            </ScrollView>
          </SheetContainer>
        ) : null}
      </View>
    </>}
  </SafeAreaView>;
}

const useStyles = createCrewStyles(({ colors, tones, header }) => {
  const terrain = { header: header.background, onHeader: header.text, onHeaderMuted: header.muted, headerPressed: header.pressed };
  const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: terrain.header },
    mapStage: { flex: 1, position: 'relative', overflow: 'hidden', backgroundColor: colors.background },
    bottomSheet: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      right: 0,
      backgroundColor: colors.surface,
      borderTopLeftRadius: radius.lg,
      borderTopRightRadius: radius.lg,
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
      backgroundColor: colors.surfaceWarm,
      borderTopLeftRadius: radius.lg,
      borderTopRightRadius: radius.lg,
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
    header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: terrain.header },
    iconButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
    logoFrame: { width: 32, height: 32, padding: 3, backgroundColor: colors.shell, borderRadius: 8 },
    logo: { width: '100%', height: '100%' },
    title: { flex: 1, minWidth: 0, gap: 4 },
    headerHeading: { ...typography.titleMd, color: terrain.onHeader },
    headerHint: { ...typography.caption, color: terrain.onHeaderMuted },
    headerAction: { ...typography.labelLg, color: terrain.onHeader },
    heading: { ...typography.titleMd, color: colors.neutral },
    body: { ...typography.bodyMd, color: colors.secondary },
    refresh: { minHeight: 48, minWidth: 48, paddingHorizontal: 8, paddingVertical: 10, gap: 6, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: terrain.headerPressed },
    actionLabel: { ...typography.labelLg, color: colors.secondary },
    activeLabel: { color: colors.accentText },
    pressed: { backgroundColor: terrain.headerPressed },
    disabled: { opacity: 0.5 },
    canvas: { flex: 1 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.background },
    statePanel: { width: '100%', maxWidth: 420, padding: 16, gap: 12, backgroundColor: colors.surface, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
    stateCopy: { gap: 8 },
    selector: { borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.surfaceWarm },
    choices: { paddingHorizontal: 16, paddingVertical: 8, gap: 8 },
    choice: { minHeight: 48, minWidth: 48, paddingHorizontal: 16, paddingVertical: 12, justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.surface },
    active: { borderColor: colors.accentBorder, backgroundColor: colors.accentSoft },
    sourceLabel: { ...typography.labelLg, color: colors.neutral },
    hint: { ...typography.caption, color: colors.secondary },
  });
  return { colors, terrain, styles };
});
