import { useOperatorWorkPackage } from '../../src/hooks/useOperatorWorkPackage';
import { DRONE_SURVEY_MAP } from '../../src/constants/routes';
import { operatorCachedNotice } from '../../src/api/operatorOfflineCache';
import { operatorSurveyTypeLabel, operatorTaskDisplayCode, operatorTaskTargetBand } from '../../src/api/operator-task-view';
import React, { useState } from 'react';
import { ImageBackground, ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { Card } from '../../src/components/Card';
import { Chip } from '../../src/components/Chip';
import { EmptyState } from '../../src/components/EmptyState';
import { warmColors as colors, radius, spacing, warmTypography as typography, reporterTerrain } from '../../src/design-tokens';
import { operatorAppearance } from '../../src/components/drone/appearance';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';

/**
 * O-05 — Gói công việc (CHỈ ĐỌC).
 *
 * Đọc API-225 (gói công việc đã ghim) + API-104 (gói hình học tuyến) để hiển thị
 * phạm vi hình học/phân đoạn đã ghim và mục đích tải lên. KHÔNG có hành động ghi,
 * KHÔNG cấp quyền xem bản đồ toàn dự án — chỉ phạm vi được ghim.
 */

function formatDateTime(iso: string | null): string {
  if (!iso) {
    return '—';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  return `${date.toLocaleDateString('vi-VN')} ${date.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

function formatCoord(longitude: number, latitude: number): string {
  return `${Math.abs(latitude).toFixed(6)}°${latitude < 0 ? 'N' : 'B'}, ${Math.abs(longitude).toFixed(6)}°${longitude < 0 ? 'T' : 'Đ'}`;
}

const ACCESS_POINT_SOURCE_LABEL: Record<string, string> = {
  PLANNED_RENDEZVOUS: 'Theo kế hoạch',
  MANUAL: 'Do quản lý cung cấp',
  SURVEY: 'Theo khảo sát',
  EXIF: 'Theo thông tin ảnh',
  DERIVED: 'Theo dữ liệu tính toán',
};

const METADATA_STATUS_LABEL: Record<string, string> = {
  Approved: 'Đã duyệt',
  Pending: 'Chờ duyệt',
  COMPLETE: 'Đầy đủ',
  PARTIAL: 'Còn thiếu thông tin',
};

function metadataStatusLabel(status: string | null): string {
  if (!status) {
    return 'Đang cập nhật';
  }
  return METADATA_STATUS_LABEL[status] ?? 'Đang cập nhật';
}

const meters = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });

function optionalMeters(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Chưa có dữ liệu';
  if (value > 0 && value < 0.01) return '< 0,01 m';
  return `${meters.format(value)} m`;
}

function compactTechnicalId(value: string): string {
  return value.length > 20 ? `${value.slice(0, 8)}…${value.slice(-8)}` : value;
}

export default function DroneWorkPackageScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ code?: string; taskId?: string }>();
  const target = params.taskId || params.code || '';
  const { workPackage, geometries, loading, geometryError, error, cachedAt, reload: load } = useOperatorWorkPackage(target);
  const [technicalExpanded, setTechnicalExpanded] = useState(false);
  const [fullTechnicalIds, setFullTechnicalIds] = useState(false);
  const [expandedSegments,setExpandedSegments] = useState<string[]>([]);

  const renderBody = () => {
    if (loading) {
      return (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.primary} />
          <Text style={[typography.caption, styles.loadingText]}>Đang đọc gói công việc…</Text>
        </View>
      );
    }

    if (error || !workPackage) {
      return (
        <EmptyState
          icon="error-outline"
          title="Không đọc được gói công việc"
          message={error ?? 'Vui lòng thử lại.'}
          actionLabel="Tải lại"
          onAction={() => void load()}
        />
      );
    }

    const point = workPackage.accessPoint?.point;
    const accessPoint = point && Number.isFinite(point.latitude) && Math.abs(point.latitude) <= 90 && Number.isFinite(point.longitude) && Math.abs(point.longitude) <= 180 ? workPackage.accessPoint : null;
    const accessSourceLabel = accessPoint
      ? ACCESS_POINT_SOURCE_LABEL[accessPoint.source]
      : undefined;
    const geometryGroups = workPackage.geometryRefs.map(ref => {
      const geometry = geometries.find(entry => entry.route.routeVersionId === ref.routeVersionId && entry.segmentSet.id === ref.segmentSetId);
      const pinnedIds = new Set(ref.segmentIds);
      const segments = geometry?.segmentSet.segments.filter(segment => pinnedIds.has(segment.id)) ?? [];
      return { ref, geometry, segments };
    });
    const loadedSegmentCount = geometryGroups.reduce((count, group) => count + group.segments.length, 0);

    return (
      <>
        {cachedAt ? <Card style={styles.card}><Text style={typography.bodyMd}>{operatorCachedNotice(cachedAt)}</Text></Card> : null}
        {geometryError ? <Card style={styles.card}><Text style={styles.mapNoticeText} accessibilityRole="alert">{geometryError}</Text></Card> : null}

        <ImageBackground source={require('../../assets/drone/terrain-hero.jpg')} style={styles.hero} accessibilityLabel="Nhiệm vụ khảo sát">
          <View style={styles.scrim} />
          <View style={styles.row}>
            <Text style={styles.code}>Mã {operatorTaskDisplayCode(workPackage.task.id)}</Text>
            <Text style={styles.band}>{operatorTaskTargetBand(workPackage.task)}</Text>
          </View>
          <View>
            <Text style={styles.heroTitle}>{operatorSurveyTypeLabel(workPackage.task.surveyType)}</Text>
            {workPackage.task.projectName?.trim() ? <Text style={styles.light}>{workPackage.task.projectName}</Text> : null}
          </View>
          <View style={styles.inline}>
            <MaterialIcons name="schedule" size={16} color={reporterTerrain.onHeader} />
            <Text style={styles.light}>Hạn bay: <Text style={styles.strong}>{formatDateTime(workPackage.dueAt ?? null)}</Text></Text>
          </View>
        </ImageBackground>

        <Card style={styles.card}>
          <AnimatedPressable testID="open-survey-map" accessibilityRole="button" accessibilityLabel="Mở bản đồ khảo sát"
            android_ripple={{ color: colors.accentSoft }} pressedScale={0.99}
            onPress={() => router.push({ pathname: DRONE_SURVEY_MAP, params: { taskId: target } })}
            style={styles.action}>
            <View style={styles.mapIcon}><MaterialIcons name="map" size={22} color="#216C50" /></View>
            <View style={styles.copy}>
              <Text style={styles.title}>Mở bản đồ khảo sát</Text>
              <Text style={styles.note}><Text testID="displayed-segment-count">{`${loadedSegmentCount}`}</Text> phân đoạn đã tải</Text>
            </View>
            <MaterialIcons name="chevron-right" size={23} color={colors.secondary} />
          </AnimatedPressable>
          <View style={[styles.action, styles.rule]}>
            <View style={styles.icon}><MaterialIcons name="place" size={22} color={colors.primary} /></View>
            <View style={styles.copy}>
              <Text style={styles.title}>Điểm tiếp cận</Text>
              {accessPoint ? <Text selectable style={styles.note}>{formatCoord(accessPoint.point.longitude, accessPoint.point.latitude)}</Text>
                : <Text style={styles.note}>Máy chủ chưa cung cấp điểm tiếp cận cho nhiệm vụ này.</Text>}
            </View>
          </View>
        </Card>

        {geometryGroups.map(({ ref, geometry, segments }, index) => geometry ? (
          <Card key={`${ref.routeVersionId}:${ref.segmentSetId}`} style={styles.card}>
            <View style={styles.row}>
              <View style={styles.copy}>
                <Text style={styles.title} accessibilityRole="header">{geometryGroups.length > 1 ? `Bộ phân đoạn ${index + 1}` : 'Phân đoạn đã ghim'}</Text>
                <Text style={styles.note}>Phiên bản tuyến: {geometry.route.versionNo}</Text>
              </View>
              <Chip variant="status-pending" label={cachedAt ? 'Phiên bản đã lưu' : geometry.route.isCurrent ? 'Bản hiện hành' : 'Phiên bản đã ghim'} uppercase={false} />
            </View>
            <View style={styles.metrics}>
              <View style={styles.metric}><Text style={styles.note}>Dài tuyến</Text><Text style={styles.value}>{optionalMeters(geometry.route.lengthMeters)}</Text></View>
              <View style={styles.metric}><Text style={styles.note}>Rộng khảo sát</Text><Text style={styles.value}>{optionalMeters(geometry.route.surveyWidthMeters)}</Text></View>
            </View>
            {segments.map(segment => {
              const key = `${ref.routeVersionId}:${ref.segmentSetId}:${segment.id}`;
              const expanded = expandedSegments.includes(key);
              return (
                <View key={key} style={styles.rule}>
                  <AnimatedPressable android_ripple={{ color: colors.accentSoft }} pressedScale={0.99} accessibilityRole="button"
                    accessibilityLabel={`Chi tiết phân đoạn ${segment.sequence ?? ''}`} accessibilityState={{ expanded }}
                    onPress={() => setExpandedSegments(ids => ids.includes(key) ? ids.filter(id => id !== key) : [...ids, key])} style={styles.action}>
                    <View style={styles.icon}><MaterialIcons name="timeline" size={22} color={colors.primary} /></View>
                    <View style={styles.copy}>
                      <Text style={styles.title}>{segment.sequence == null ? 'Phân đoạn chưa có mã' : `Phân đoạn ${segment.sequence}`}</Text>
                      <Text style={styles.note}>{optionalMeters(segment.fromOffsetMeters)} → {optionalMeters(segment.toOffsetMeters)}</Text>
                    </View>
                    <MaterialIcons name={expanded ? 'expand-less' : 'expand-more'} size={22} color={colors.secondary} />
                  </AnimatedPressable>
                  {expanded ? <View style={styles.details}>
                    <Text style={styles.detail}>Trạm đầu: {optionalMeters(segment.startStationMeters)}</Text>
                    <Text style={styles.detail}>Trạm cuối: {optionalMeters(segment.endStationMeters)}</Text>
                    <Text style={styles.detail}>Chiều dài: {optionalMeters(segment.lengthMeters)}</Text>
                  </View> : null}
                </View>
              );
            })}
          </Card>
        ) : null)}

        <Card style={styles.card}>
          <View style={styles.action}>
            <MaterialIcons name="videocam" size={22} color={colors.secondary} />
            <Text style={[styles.title, styles.fill]}>Video 4K RGB</Text><Text style={styles.note}>Bắt buộc</Text>
          </View>
          <AnimatedPressable android_ripple={{color:colors.accentSoft}} pressedScale={0.995} accessibilityRole="button" accessibilityLabel="Thông tin kỹ thuật"
            accessibilityState={{ expanded: technicalExpanded }} onPress={() => setTechnicalExpanded(value => !value)} style={[styles.action, styles.rule]}>
            <MaterialIcons name="info-outline" size={21} color={colors.secondary} />
            <Text style={[styles.detail, styles.fill]}>Thông tin kỹ thuật</Text>
            <MaterialIcons name={technicalExpanded ? 'expand-less' : 'expand-more'} size={22} color={colors.secondary} />
          </AnimatedPressable>
          {technicalExpanded ? <View style={styles.technicalDetails}>
            {accessPoint ? <View style={styles.details}>
              <Text style={styles.detail}>Toạ độ WGS84{accessSourceLabel ? ` · ${accessSourceLabel}` : ''}</Text>
              <Text style={styles.note}>Độ chính xác vị trí: {typeof accessPoint.accuracyMeters === 'number' && Number.isFinite(accessPoint.accuracyMeters) && accessPoint.accuracyMeters >= 0
                ? `${accessPoint.accuracyMeters} m` : 'Chưa có dữ liệu độ chính xác'}</Text>
            </View> : null}
            <View style={styles.technicalVersions}>
              <View style={styles.technicalRow}>
                <Text style={styles.technicalLabel}>Phiên bản phạm vi</Text>
                <Text selectable style={styles.technicalValue}>{workPackage.scopeVersion ?? '—'}</Text>
              </View>
            </View>
            <AnimatedPressable accessibilityRole="button" accessibilityLabel="Xem mã đầy đủ"
              accessibilityState={{ expanded: fullTechnicalIds }}
              onPress={() => setFullTechnicalIds(value => !value)}
              android_ripple={{ color: colors.accentSoft }} pressedScale={0.995} style={styles.technicalIdToggle}>
              <Text style={styles.technicalLink}>{fullTechnicalIds ? 'Thu gọn mã' : 'Xem mã đầy đủ'}</Text>
            </AnimatedPressable>
            {fullTechnicalIds ? <Text style={styles.technicalHint}>Nhấn giữ mã đầy đủ để chọn và sao chép.</Text> : null}
            {geometryGroups.map(({ ref: entry, geometry }) => <View key={`${entry.routeVersionId}:${entry.segmentSetId}`} style={styles.technicalGroup}>
              <Text style={styles.technicalGroupTitle}>{geometry ? 'Bộ hình học đang xem' : 'Bộ hình học đã ghim'}</Text>
              {geometry ? <>
                <Text style={styles.note}>Hiệu lực từ: {formatDateTime(geometry.route.effectiveFrom)}</Text>
                <Text style={styles.note}>Thông tin tuyến: {metadataStatusLabel(geometry.route.metadataStatus)}</Text>
              </> : null}
              {geometry ? <View style={styles.technicalRow}>
                <Text style={styles.technicalLabel}>Phiên bản hình học</Text>
                <Text selectable style={styles.technicalValue}>{geometry.route.versionNo}</Text>
              </View> : null}
              <View style={styles.technicalRow}>
                <Text style={styles.technicalLabel}>Tuyến</Text>
                <Text selectable={fullTechnicalIds} style={styles.technicalValue}>{fullTechnicalIds ? entry.routeVersionId : compactTechnicalId(entry.routeVersionId)}</Text>
              </View>
              <View style={styles.technicalRow}>
                <Text style={styles.technicalLabel}>Bộ phân đoạn</Text>
                <Text selectable={fullTechnicalIds} style={styles.technicalValue}>{fullTechnicalIds ? entry.segmentSetId : compactTechnicalId(entry.segmentSetId)}</Text>
              </View>
              {entry.segmentIds.map((segmentId, index) => <View key={`${segmentId}:${index}`} style={styles.technicalRow}>
                <Text style={styles.technicalLabel}>{`Phân đoạn ${index + 1}`}</Text>
                <Text selectable={fullTechnicalIds} style={styles.technicalValue}>{fullTechnicalIds ? segmentId : compactTechnicalId(segmentId)}</Text>
              </View>)}
            </View>)}
          </View> : null}
        </Card>

      </>
    );
  };

  return (
    <View style={styles.screen}>
      <SafeAreaScreen appearance="operator"
        scroll
        header={
          <View style={styles.topBar}>
            <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Quay lại"
              style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}>
              <MaterialIcons name="arrow-back" size={20} color={reporterTerrain.onHeader} />
            </Pressable>
            <View style={styles.fill}>
              <Text style={styles.topBarTitle}>Gói công việc</Text>
              <Text style={styles.subtitle}>Phi công hiện trường</Text>
            </View>
            <Pressable style={styles.backButton} accessibilityRole="button" accessibilityLabel="Làm mới gói công việc"
              disabled={loading} accessibilityState={{ busy: loading, disabled: loading }} onPress={() => void load()}>
              <MaterialIcons name="refresh" size={22} color={reporterTerrain.onHeader} />
            </Pressable>
          </View>
        }
      >
        {renderBody()}
      </SafeAreaScreen>
    </View>
  );
}

const styles = StyleSheet.create({
  technicalDetails: { borderTopWidth: 1, borderTopColor: colors.border, marginTop: 8, paddingTop: 16 },
  technicalVersions: { backgroundColor: colors.shell, borderRadius: 10, padding: 12, gap: 12 },
  technicalRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 12, rowGap: 4 },
  technicalLabel: { ...typography.caption, color: colors.secondary, lineHeight: 20, flexBasis: 124, flexGrow: 1 },
  technicalValue: { ...typography.bodyMd, color: colors.neutral, lineHeight: 22, flexBasis: 156, flexGrow: 1, flexShrink: 1, fontVariant: ['tabular-nums'] },
  technicalGroup: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 16, marginTop: 12, gap: 12 },
  technicalGroupTitle: { ...typography.bodyMd, fontFamily: 'Roboto-Medium', color: colors.neutral, lineHeight: 22, marginBottom: 4 },
  technicalIdToggle: { minHeight: 48, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 12, marginTop: 8, borderRadius: 8, overflow: 'hidden' },
  technicalLink: { ...typography.bodyMd, fontFamily: 'Roboto-Medium', color: colors.neutral, lineHeight: 22 },
  technicalHint: { ...typography.caption, color: colors.secondary, lineHeight: 20 },
  screen: { flex: 1 },
  fill: { flex: 1, minWidth: 0 },
  loading: { alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.xl, gap: spacing.sm },
  loadingText: { color: colors.secondary },
  mapNoticeText: { ...typography.bodyMd, color: colors.secondary },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 9, backgroundColor: reporterTerrain.header },
  backButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full },
  pressed: { opacity: 0.7 },
  topBarTitle: { ...typography.titleLg, fontSize: 19, color: reporterTerrain.onHeader },
  subtitle: { ...typography.caption, color: reporterTerrain.onHeaderMuted },
  hero: { borderRadius: 18, overflow: 'hidden', backgroundColor: reporterTerrain.header, marginBottom: 12, padding: 16, minHeight: 145, gap: 10, justifyContent: 'space-between' },
  scrim: { position: 'absolute', inset: 0, backgroundColor: 'rgba(34,19,13,0.54)' },
  heroTitle: { ...typography.titleLg, color: reporterTerrain.onHeader },
  code: { ...typography.labelSm, color: reporterTerrain.onHeader, backgroundColor: reporterTerrain.header, borderRadius: radius.full, paddingHorizontal: 10, paddingVertical: 5, overflow: 'hidden' },
  band: { ...typography.bodyMd, fontFamily: 'Roboto-Medium', color: reporterTerrain.onHeader, flexShrink: 1 },
  light: { ...typography.bodyMd, fontSize: 13, color: reporterTerrain.onHeader, flexShrink: 1 },
  strong: { fontFamily: 'Roboto-Medium' },
  inline: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  card: { ...operatorAppearance.card, borderRadius: 18, marginBottom: 12, paddingHorizontal: 16, paddingVertical: 10 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 9 },
  mapIcon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: '#E5F4EB' },
  icon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: colors.accentSoft },
  copy: { flexGrow: 1, flexShrink: 1, flexBasis: 140, gap: 2 },
  title: { ...typography.bodyMd, fontFamily: 'Roboto-Medium', fontSize: 15, color: colors.neutral },
  note: { ...typography.caption, fontSize: 13, lineHeight: 19, color: colors.secondary },
  rule: { borderTopWidth: 1, borderTopColor: colors.border },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 12 },
  metric: { flexGrow: 1, flexBasis: 126, gap: 2, padding: 10, borderRadius: 12, backgroundColor: colors.shell },
  value: { ...typography.titleMd, fontSize: 17, color: colors.neutral, fontVariant: ['tabular-nums'] },
  details: { gap: 5, padding: 12, marginBottom: 8, backgroundColor: colors.shell, borderRadius: 12 },
  detail: { ...typography.bodyMd, color: colors.neutral, fontVariant: ['tabular-nums'] },
});
