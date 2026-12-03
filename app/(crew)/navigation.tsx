import React, { useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { CREW_WO_DETAIL } from '../../src/constants/routes';
import { MaterialIcons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { Button } from '../../src/components/Button';
import { Chip } from '../../src/components/Chip';
import { defectTypeLabel } from '../../src/constants/defect-types';
import { TASK_MODE_CHIP } from './tasks';
import { CrewTaskBoundary } from './tasks';
import type { CrewTask } from '../../src/api/crewApi';
import { warmColors as colors, radius, spacing, warmTypography as typography, reporterTerrain as terrain } from '../../src/design-tokens';
import { RoadGuardMapLibre } from '../../src/components/map/RoadGuardMapLibre';
import { CrewPressable } from '../../src/components/crew/CrewMotion';

export default function CrewNavigationScreen() {
  return <CrewTaskBoundary operational={false}>{task => <CrewNavigationScreenContent task={task} />}</CrewTaskBoundary>;
}
function CrewNavigationScreenContent({ task }: { task: CrewTask }) {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const modeChip = TASK_MODE_CHIP[task.task_mode];
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [headerHeight, setHeaderHeight] = useState(48);

  const targetLng = task.coordinates?.longitude;
  const targetLat = task.coordinates?.latitude;

  const openGoogleMaps = () => {
    if (!task.coordinates) return;
    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${targetLat},${targetLng}`).catch(() => {});
  };

  const [sheetHeight, setSheetHeight] = useState(240);
  const sheetHeightRef = useRef(240);
  const translateY = useRef(new Animated.Value(0)).current;
  const isCollapsedRef = useRef(false);
  const collapsedHeaderHeightRef = useRef(64);
  const [isCollapsed, setIsCollapsed] = useState(false);

  const getCollapsedOffset = () => Math.max(0, sheetHeightRef.current - collapsedHeaderHeightRef.current - Math.max(spacing.md, insets.bottom));

  const collapseSheet = () => {
    isCollapsedRef.current = true;
    setIsCollapsed(true);
    Animated.spring(translateY, {
      toValue: getCollapsedOffset(),
      useNativeDriver: true,
      bounciness: 3,
      speed: 16,
    }).start();
  };

  const expandSheet = () => {
    isCollapsedRef.current = false;
    setIsCollapsed(false);
    Animated.spring(translateY, {
      toValue: 0,
      useNativeDriver: true,
      bounciness: 4,
      speed: 16,
    }).start();
  };

  const toggleSheet = () => {
    if (isCollapsedRef.current) {
      expandSheet();
    } else {
      collapseSheet();
    }
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gestureState) => Math.abs(gestureState.dy) > 5,
      onPanResponderMove: (_, gestureState) => {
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
  ).current;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.map}>
        {task.coordinates ? <RoadGuardMapLibre
          appearance="crew"
          style={StyleSheet.absoluteFill}
          center={[task.coordinates.longitude, task.coordinates.latitude]}
          zoom={16}
          controlsTopOffset={headerHeight + spacing.md}
          markers={[
            {
              id: `defect-${task.id}`,
              title: defectTypeLabel(task.defect_type_code) || 'Vị trí hư hại',
              label: defectTypeLabel(task.defect_type_code) || 'Vị trí hư hại',
              subtitle: [task.chainage,task.route_code,task.section_name].filter(Boolean).join(' • '),
              coordinate: [task.coordinates.longitude, task.coordinates.latitude],
              type: 'defect',
            },
          ]}

        /> : <View style={styles.missingMap}>
          <View style={styles.emptyContent}>
            <View style={styles.emptyIcon}><MaterialIcons name="location-off" size={28} color={colors.secondary} /></View>
            <Text style={styles.emptyTitle}>Chưa có vị trí dẫn đường</Text>
            <Text style={styles.emptyMessage}>Nhiệm vụ chưa có tọa độ hợp lệ. Bạn vẫn có thể xem thông tin và các thao tác được hỗ trợ.</Text>
          </View>
        </View>}

        {/* Top Header Bar */}
        <View style={styles.topHeader} onLayout={event => setHeaderHeight(event.nativeEvent.layout.height)}>
          <CrewPressable onPress={() => {
            if (router.canGoBack()) router.back();
            else router.replace({ pathname: CREW_WO_DETAIL, params: { id: task.id, projectId: task.projectId } });
          }} accessibilityRole="button" accessibilityLabel="Quay lại" style={({ pressed }) => [styles.floatingBack, pressed && styles.pressed]}>
            <MaterialIcons name="arrow-back" size={20} color={terrain.onHeader} />
          </CrewPressable>

          <View style={styles.gpsBadge}>
            <MaterialIcons name="place" size={14} color={colors.secondary} />
            <Text style={[typography.caption, styles.gpsText]}>{task.coordinates ? 'Tọa độ nhiệm vụ từ máy chủ' : 'Chưa có tọa độ'}</Text>
          </View>
        </View>
      </View>

      {/* Interactive Draggable Bottom Sheet (Floating overlay over full-screen map) */}
      <Animated.View
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (h > 120 && Math.abs(h - sheetHeightRef.current) > 2) {
            sheetHeightRef.current = h;
            setSheetHeight(h);
            if (isCollapsedRef.current) {
              translateY.setValue(getCollapsedOffset());
            }
          }
        }}
        style={[
          styles.bottomSheet,
          { paddingBottom: Math.max(spacing.md, insets.bottom) },
          { transform: [{ translateY }] },
        ]}
      >
        {/* Drag Handle & Distance Header */}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: !isCollapsed }}
          accessibilityLabel={isCollapsed ? 'Mở rộng chi tiết lộ trình' : 'Thu gọn chi tiết lộ trình'}
          onPress={toggleSheet}
          style={styles.dragHeader}
          onLayout={event => {
            collapsedHeaderHeightRef.current = event.nativeEvent.layout.height;
            if (isCollapsedRef.current) {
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
                <MaterialIcons name="navigation" size={16} color={colors.brandGold} />
                <Text style={[typography.labelSm, styles.collapsedTitle]}>
                  {[task.route_code, task.chainage].filter(Boolean).join(' • ') || 'Thông tin nhiệm vụ'}
                </Text>
              </View>
              <View style={styles.collapsedRight}>
                <Text style={[typography.caption, styles.collapsedHint]}>Chạm để mở</Text>
                <MaterialIcons name="keyboard-arrow-up" size={16} color={colors.secondary} />
              </View>
            </View>
          ) : (
            <View style={styles.distanceRow}>
              <View style={styles.distanceInfo}>
                <Text style={[typography.titleLg, styles.distanceValue]}>
                  Vị trí hiện trường
                </Text>
                <Text style={[typography.bodyMd, styles.roadTag]}>
                  {[task.chainage, task.route_code, task.locality].filter(Boolean).join(' • ') || 'Chưa có thông tin tuyến đường'}
                </Text>
                <View style={styles.tagRow}>
                  <Chip variant={modeChip.variant} label={modeChip.label} uppercase={false} />

                </View>
              </View>

              <View style={styles.headerRightControls}>
                <View style={styles.togglePill}>
                  <MaterialIcons name="keyboard-arrow-down" size={18} color={colors.neutral} />
                </View>
              </View>
            </View>
          )}
        </Pressable>

        {/* Collapsible Content: Address Bar & Actions */}
        <ScrollView style={{ maxHeight: height * 0.42 }} contentContainerStyle={styles.sheetContent} showsVerticalScrollIndicator keyboardShouldPersistTaps="handled" accessibilityElementsHidden={isCollapsed} importantForAccessibility={isCollapsed ? 'no-hide-descendants' : 'auto'}>
        <View style={styles.addressBar}>
          <View style={styles.addressLeft}>
            <MaterialIcons name="place" size={18} color={colors.secondary} />
            <Text style={[typography.bodyMd, styles.addressText]}>
              {[task.locality, task.defect_location].filter(Boolean).join(' • ') || 'Chưa có địa chỉ hiện trường'}
            </Text>
          </View>
          <View style={styles.coordinateRow}>
            <Text style={styles.coordinateLabel}>Tọa độ nhiệm vụ</Text>
            <Text selectable style={styles.coordText}>
              {task.coordinates ? `${task.coordinates.latitude.toFixed(4)}, ${task.coordinates.longitude.toFixed(4)}` : 'Chưa có tọa độ'}
            </Text>
          </View>
        </View>

        <View style={styles.actionRow}>
          <View style={styles.actionItem}>
            <Button
              appearance="warm"
              variant="secondary"
              title="Mở Google Maps"
              disabled={!task.coordinates}
              icon={<MaterialIcons name="directions" size={18} color={colors.accentText} />}
              onPress={openGoogleMaps}
            />
          </View>
          <View style={styles.actionItem}>
            <Button
              appearance="warm"
              variant="primary"
              title="Xem nhiệm vụ"
              onPress={() => router.push({ pathname: '/(crew)/wo-detail', params: { id: task.id, projectId: task.projectId } })}
            />
          </View>
        </View>
        {task.coordinates ? <Text style={[typography.caption, styles.arrivalHint]}>
          Đây là vị trí nhiệm vụ từ máy chủ, không phải GPS quan sát của thiết bị. Mở nhiệm vụ để xem thao tác được phép.
        </Text> : null}
        </ScrollView>
      </Animated.View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  missingMap: { flex: 1, justifyContent: 'center', padding: spacing.lg, paddingBottom: 300 },
  emptyContent: { padding: spacing.lg, gap: spacing.sm, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg },
  emptyIcon: { width: 48, height: 48, justifyContent: 'center', alignItems: 'center', borderRadius: radius.lg, backgroundColor: colors.accentSubtle, marginBottom: spacing.xs },
  emptyTitle: { ...typography.titleMd, color: colors.neutral },
  emptyMessage: { ...typography.bodyMd, color: colors.secondary },
  container: {
    flex: 1,
    backgroundColor: colors.surfaceAlt,
    position: 'relative',
  },
  map: {
    flex: 1,
  },
  topHeader: {
    position: 'absolute',
    top: spacing.sm,
    left: spacing.md,
    right: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    zIndex: 20,
  },
  floatingBack: {
    width: 48,
    height: 48,
    borderRadius: radius.full,
    backgroundColor: terrain.header,
    borderWidth: 1,
    borderColor: terrain.header,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gpsBadge: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm + 4,
    paddingVertical: 7,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceWarm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  gpsDot: {
    width: 8,
    height: 8,
    borderRadius: radius.full,
    backgroundColor: colors.success,
  },
  gpsText: {
    flexShrink: 1,
    color: colors.neutral,
  },
  pressed: {
    backgroundColor: terrain.headerPressed,
  },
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
    paddingHorizontal: spacing.md,
    paddingTop: 2,
    paddingBottom: spacing.lg,
    gap: spacing.sm,
    zIndex: 30,
  },
  dragHeader: {
    minHeight: 64,
    paddingBottom: 2,
  },
  handleBar: {
    width: '100%',
    alignItems: 'center',
    paddingVertical: 6,
  },
  handle: {
    width: 44,
    height: 5,
    borderRadius: radius.full,
    backgroundColor: colors.border,
  },
  collapsedSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    gap: spacing.sm,
  },
  collapsedLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  collapsedTitle: {
    flexShrink: 1,
    color: colors.neutral,
    fontWeight: '700',
  },
  collapsedRight: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  collapsedHint: {
    color: colors.secondary,
  },
  distanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  distanceInfo: {
    flex: 1,
  },
  distanceValue: {
    ...typography.titleMd,
    color: colors.neutral,
  },
  distanceHint: {
    color: colors.secondary,
  },
  roadTag: {
    color: colors.secondary,
    marginTop: 4,
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: 6,
  },
  headerRightControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  navCircle: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  togglePill: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addressBar: {
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingVertical: spacing.md,
  },
  sheetContent: { gap: spacing.sm, paddingBottom: spacing.xs },
  addressLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 1,
  },
  addressText: {
    color: colors.secondary,
    flexShrink: 1,
  },
  coordText: {
    ...typography.bodyMd,
    color: colors.secondary,
    flexShrink: 1,
  },
  coordinateRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, justifyContent: 'space-between' },
  coordinateLabel: { ...typography.caption, color: colors.secondary },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingTop: spacing.xs,
  },
  actionItem: {
    flex: 1,
    minWidth: 144,
  },
  arrivalHint: {
    color: colors.secondary,
    textAlign: 'center',
    marginTop: 4,
  },
});
