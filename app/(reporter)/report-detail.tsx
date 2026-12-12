import { reporterReportCode } from '../../src/api/report-display-code';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';
import { CrewPhotoInfo } from '../../src/components/crew/CrewPhotoInfo';
import { ReporterHeader } from '../../src/components/ReporterHeader';
import React, { useCallback, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ActivityIndicator, Image, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../../src/components/reporter/Button';
import { Card } from '../../src/components/Card';
import { roadGuardThemes, type RoadGuardTheme, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { useRoadGuardTheme } from '../../src/hooks/useRoadGuardTheme';
import { getOwnReportReal, downloadReportEvidenceReal, downloadPublicationEvidenceReal, type OwnReportDto } from '../../src/api/reporterApi';
import { passwordSessionIdentity } from '../../src/api/authApi';
import { isReporterSession } from '../../src/api/uploads';
import { useAuthStore } from '../../src/store/auth';
import { REPORTER_REPORT_SUPPLEMENT, REPORTER_TRACK } from '../../src/constants/routes';
import { publishedRepairProgress } from '../../src/api/reporterProgress';
import { resolveReporterEvidence, reporterEvidenceLabel, type ReporterEvidence } from '../../src/store/reporterEvidence';

const LOAD_ERROR = 'Không tải được chi tiết phản ánh. Vui lòng thử lại.';

export default function ReporterReportDetailScreen() {
  const theme = useRoadGuardTheme();
  const { colors, header, isDark, tones } = theme;
  const styles = isDark ? darkStyles : lightStyles;
  const router = useRouter();
  const params = useLocalSearchParams<{ reportId?: string }>();
  const reportId = typeof params.reportId === 'string' ? params.reportId : '';

  const user = useAuthStore((state) => state.user);
  const token = useAuthStore(state => state.token);
  const status = useAuthStore(state => state.status);
  const scope = passwordSessionIdentity(token);
  const enabled = isReporterSession({ user, token, status }) && !!scope && !!reportId;
  const query = useQuery({
    queryKey: ['reporter-detail', scope, reportId], enabled, retry: false, gcTime: 0,
    queryFn: async ({ signal }) => {
      const result = await getOwnReportReal(reportId, signal);
      return { ...result, report: { ...result.report, evidence: await resolveReporterEvidence(result.report) } };
    },
  });
  const { refetch } = query;
  useFocusEffect(useCallback(() => { if (enabled) void refetch(); }, [enabled, refetch]));
  // A failed ownership check must hide previously loaded detail and its controls.
  const report = enabled && !query.isError ? query.data?.report : undefined;
  // Keep evidence with a missing supplement record accessible as well.
  const originalEvidence = report?.evidence.filter(item => !item.supplementId || !report.supplements.some(s => s.id === item.supplementId)) ?? [];
  const loading = enabled && query.isFetching;
  const progress = publishedRepairProgress(report?.repairProgress);
  const progressTone = progress ? (progress.tone === 'success' ? tones.success : progress.tone === 'secondary' ? tones.neutral : tones.info) : null;
  const error = !enabled ? 'Vui lòng đăng nhập và chọn phản ánh của bạn.' : query.isError ? LOAD_ERROR : null;
  const load = () => { if (enabled) void query.refetch(); };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ReporterHeader title="Chi tiết phản ánh" onBack={() => router.canGoBack() ? router.back() : router.replace(REPORTER_TRACK)}
        rightAction={
          <Pressable testID="refresh-report" accessibilityRole="button" accessibilityLabel="Làm mới phản ánh"
            accessibilityState={{ disabled: !enabled || loading, busy: loading }} disabled={!enabled || loading}
            onPress={load} style={styles.iconButton}>
            {loading ? <ActivityIndicator color={header.text} /> : <MaterialIcons name="refresh" size={24} color={header.text} />}
          </Pressable>
        }
      />
      <ScrollView
        style={{ backgroundColor: colors.canvas }}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
        showsVerticalScrollIndicator={false}
      >
        {enabled && query.isPending ? <Text style={[typography.bodyMd, styles.metaText]}>Đang tải phản ánh…</Text> : null}
        {error ? (
          <View style={styles.errorRow}>
            <MaterialIcons name="error-outline" size={16} color={colors.error} />
            <Text style={[typography.caption, styles.error]}>{error}</Text>
          </View>
        ) : null}

        {report ? (
          <>
            {progress && progressTone ? <Card style={[styles.card, styles.currentProgress]}>
              <View testID="repair-progress" style={styles.metaRow}>
                <View style={[styles.timelineGlyph, { backgroundColor: progressTone.background }]}>
                  <MaterialIcons name={progress.tone === 'success' ? 'check-circle' : 'construction'} size={19} color={progressTone.foreground} accessible={false} />
                </View>
                <Text accessibilityRole="header" style={[typography.titleMd, { color: progressTone.foreground, flexShrink: 1 }]}>{progress.label}</Text>
              </View>
              <Text style={[typography.caption, styles.metaText]}>Công bố lúc {formatDate(progress.publishedAt)}</Text>
            </Card> : null}
            <Card style={styles.card}>
              <Text accessibilityRole="header" style={[typography.titleMd, styles.sectionTitle]}>Mô tả hiện trạng</Text>
              <DisplayCodeText value={report.id} label={reporterReportCode(report.id)} style={[typography.caption, styles.metaText]} />
              <ExpandableDescription key={`${scope}:${report.id}`} value={report.description} />
              <Text style={[typography.caption, styles.status]}>
                {report.routingStatus === 'UNASSIGNED' ? 'Chưa phân tuyến' : report.routingStatus === 'ASSIGNED' ? 'Đã phân tuyến' : 'Chưa có thông tin phân tuyến'}
              </Text>
              <View style={styles.metaRow}>
                <MaterialIcons name="schedule" size={16} color={colors.secondary} />
                <Text style={[typography.caption, styles.metaText]}>
                  Đã gửi lúc {formatDate(report.createdAt)}
                </Text>
              </View>
            </Card>

            <Card style={styles.card}>
              <Text accessibilityRole="header" style={[typography.titleMd, styles.sectionTitle]}>
                Ảnh hiện trường ({originalEvidence.length})
              </Text>
              {originalEvidence.length === 0 ? (
                <Text style={[typography.caption, styles.metaText]}>Chưa có ảnh đính kèm.</Text>
              ) : (
                <EvidenceGallery scope={scope!} reportId={report.id} items={originalEvidence} />
              )}
            </Card>

            {report.supplements.length > 0 ? (
              <Card style={styles.card}>
                <Text accessibilityRole="header" style={[typography.titleMd, styles.sectionTitle]}>
                  Thông tin bổ sung ({report.supplements.length})
                </Text>
                {report.supplements.map((item) => (
                  <View key={item.id} style={styles.evidenceRow}>
                    <View style={styles.timelineGlyph}><MaterialIcons name="note-add" size={18} color={tones.info.foreground} accessible={false} /></View>
                    <View style={styles.evidenceText}>
                      <ExpandableDescription value={item.description} />
                      <Text style={[typography.caption, styles.metaText]}>
                        {formatDate(item.createdAt)}
                      </Text>
                      <EvidenceGallery scope={scope!} reportId={report.id} items={report.evidence.filter(e => e.supplementId === item.id)} />
                    </View>
                  </View>
                ))}
              </Card>
            ) : null}

            {report.publicUpdates.length > 0 ? (
              <Card style={styles.card}>
                <Text accessibilityRole="header" style={[typography.titleMd, styles.sectionTitle]}>Cập nhật từ Ban quản lý dự án</Text>
                {report.publicUpdates.map((update) => (
                  <View key={update.id} style={styles.evidenceRow}>
                    <View style={styles.timelineGlyph}><MaterialIcons name="campaign" size={18} color={tones.info.foreground} accessible={false} /></View>
                    <View style={styles.evidenceText}>
                      <ExpandableDescription value={update.summary} />
                      <Text style={[typography.caption, styles.metaText]}>
                        Công bố lúc {formatDate(update.publishedAt)}
                      </Text>
                      <View style={styles.evidenceGrid}>{update.evidenceIds.map(evidenceId => (
                        <View key={evidenceId} style={styles.evidenceCell}>
                        <EvidencePreview key={`${scope}:${report.id}:${update.id}:${evidenceId}`}
                          scope={scope!} reportId={report.id} evidenceId={evidenceId}
                          publication={{ id: update.id, report }} />
                        </View>
                      ))}</View>
                    </View>
                  </View>
                ))}
              </Card>
            ) : null}

            <Button
              variant="primary"
              title="Bổ sung thông tin"
              onPress={() =>
                router.push({
                  pathname: REPORTER_REPORT_SUPPLEMENT,
                  params: { reportId: report.id },
                })
              }
            />
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function ExpandableDescription({ value }: { value: string | null | undefined }) {
  const { colors, isDark } = useRoadGuardTheme();
  const styles = isDark ? darkStyles : lightStyles;
  const [expanded, setExpanded] = useState(false);
  const [overflow, setOverflow] = useState(false);
  return <View style={styles.descriptionBlock}>
    <Text testID="report-description" style={[typography.bodyMd, styles.description]} numberOfLines={expanded ? undefined : 3}
      onTextLayout={event => { if (event.nativeEvent.lines.length >= 3) setOverflow(true); }}>
      {value || 'Chưa có mô tả'}
    </Text>
    {overflow ? <Pressable testID="toggle-description" accessibilityRole="button" accessibilityState={{ expanded }}
      accessibilityLabel={expanded ? 'Thu gọn mô tả' : 'Xem thêm mô tả'} onPress={() => setExpanded(v => !v)} style={styles.textButton}>
      <Text style={[typography.caption, styles.link]}>{expanded ? 'Thu gọn' : 'Xem thêm'}</Text>
      <MaterialIcons name={expanded ? 'expand-less' : 'expand-more'} size={20} color={colors.secondary} />
    </Pressable> : null}
  </View>;
}

function EvidenceMetadata({ item, index }: { item: ReporterEvidence; index: number }) {
  const location = item.location;
  const coordinates = typeof location?.latitude === 'number' && typeof location.longitude === 'number'
    ? { latitude: location.latitude, longitude: location.longitude, accuracyMeters: location.accuracyMeters ?? null, source: item.locationSource }
    : null;
  return <CrewPhotoInfo label={reporterEvidenceLabel(item, index)} localMetadata={false} serverMetadata
    coordinates={coordinates}
    capturedAt={item.capturedAt} reporterPhoto={{ captureRole: item.captureRole }} triggerVariant="inline" />;
}

function EvidenceGallery({ items, scope, reportId }: { items: ReporterEvidence[]; scope: string; reportId: string }) {
  const { isDark } = useRoadGuardTheme();
  const styles = isDark ? darkStyles : lightStyles;
  if (!items.length) return null;
  return <View style={styles.evidenceGrid}>{items.map((item, index) => (
    <View key={item.id} testID="evidence-cell" style={styles.evidenceCell}>
      <Text style={[typography.labelLg, styles.photoLabel]}>{reporterEvidenceLabel(item, index)}{item.supplementId ? ' · Bổ sung' : ''}</Text>
      <EvidencePreview key={`${scope}:${reportId}:${item.id}`} scope={scope} reportId={reportId} evidenceId={item.id} />
      <EvidenceMetadata item={item} index={index} />
    </View>
  ))}</View>;
}

function EvidencePreview({ scope, reportId, evidenceId, publication }: {
  scope: string; reportId: string; evidenceId: string;
  publication?: { id: string; report: OwnReportDto };
}) {
  const { colors, header, isDark } = useRoadGuardTheme();
  const styles = isDark ? darkStyles : lightStyles;
  const [requested, setRequested] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const query = useQuery({
    queryKey: publication ? ['reporter-publication-evidence', scope, reportId, publication.id, evidenceId] :
      ['reporter-private-evidence', scope, reportId, evidenceId],
    enabled: requested, retry: false, gcTime: 0,
    queryFn: ({ signal }) => publication
      ? downloadPublicationEvidenceReal(publication.report, publication.id, evidenceId, signal)
      : downloadReportEvidenceReal(reportId, evidenceId, signal),
  });
  // Leave no image visible when returning from navigation. Each
  // new opt-in rechecks the current recipient/source on the server.
  useFocusEffect(useCallback(() => () => { setRequested(false); setImageError(false); setImageLoaded(false); setExpanded(false); }, []));
  const label = publication ? 'ảnh được chia sẻ' : 'ảnh riêng tư';
  const request = () => {
      setImageError(false); setImageLoaded(false);
      if (requested) void query.refetch(); else setRequested(true);
  };
  return <View>
    <Pressable accessibilityRole="button" accessibilityLabel={query.isError || imageError ? 'Thử tải lại ảnh' : imageLoaded ? 'Phóng to ảnh' : publication ? 'Xem ảnh được chia sẻ' : 'Xem ảnh đính kèm'}
      disabled={requested && (query.isFetching || (!imageLoaded && !imageError && !query.isError))}
      onPress={() => imageLoaded && !imageError && !query.isError ? setExpanded(true) : request()} style={styles.previewFrame}>
      {!requested ? <><MaterialIcons name="image" size={28} color={colors.secondary} /><Text style={[typography.caption, styles.link]}>Xem ảnh</Text></> :
      query.isError || imageError ? <><MaterialIcons name="refresh" size={22} color={colors.error} /><Text accessibilityLiveRegion="polite" style={styles.previewError}>Không tải được {label}. Thử lại</Text></> : <>
        {!query.isFetching && query.data ? <Image source={{ uri: query.data }}
          style={styles.previewImage} resizeMode="cover" accessibilityLabel={publication ? 'Ảnh bằng chứng được chia sẻ cho phản ánh này' : 'Ảnh bằng chứng riêng tư'}
          onLoad={() => setImageLoaded(true)} onError={() => setImageError(true)} /> : null}
        {query.isFetching || !imageLoaded ? <View style={styles.previewLoading}><ActivityIndicator color={colors.secondary} /><Text accessibilityLiveRegion="polite" style={typography.caption}>Đang tải ảnh…</Text></View> : null}
      </>}
    </Pressable>
    {requested && expanded && !query.isError && !imageError && query.data ? <Modal visible presentationStyle="fullScreen" onRequestClose={() => setExpanded(false)} animationType="fade">
      <SafeAreaProvider>
        <SafeAreaView style={styles.imageModal} edges={['top', 'bottom', 'left', 'right']}>
          <View testID="evidence-viewer-toolbar" style={styles.viewerToolbar}>
            <Pressable testID="close-evidence-viewer" accessibilityRole="button" accessibilityLabel="Quay lại chi tiết phản ánh"
              onPress={() => setExpanded(false)} style={styles.viewerBack}>
              <MaterialIcons name="arrow-back" size={24} color={header.text} />
              <Text style={[typography.labelLg, styles.viewerBackLabel]}>Quay lại</Text>
            </Pressable>
            <Text style={[typography.bodyMd, styles.viewerTitle]} numberOfLines={1}>Ảnh hiện trường</Text>
          </View>
          <View style={styles.viewerCanvas}>
            <Image testID="evidence-full-image" source={{ uri: query.data }} resizeMode="contain" style={styles.fullImage}
              accessibilityLabel="Ảnh hiện trường đầy đủ" onError={() => { setImageError(true); setExpanded(false); }} />
          </View>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal> : null}
  </View>;
}

function formatDate(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function createStyles(theme: RoadGuardTheme) {
  const { colors, header, tones } = theme;
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: header.background },
    content: { padding: spacing.screenMargin, paddingBottom: spacing.xl, gap: spacing.sm + spacing.xs },
    iconButton: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-end' },
    errorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    error: { color: colors.error, flex: 1 },
    card: { backgroundColor: colors.surfaceWarm, gap: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border },
    currentProgress: { gap: spacing.xs },
    timelineGlyph: { width: 32, height: 32, flexShrink: 0, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: tones.info.background },
    status: { color: colors.accentText, alignSelf: 'flex-start', backgroundColor: colors.accentSubtle, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.full },
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    metaText: { color: colors.secondary, flex: 1 },
    descriptionBlock: { minWidth: 0, flexShrink: 1 },
    description: { color: colors.onSurface, flexShrink: 1 },
    textButton: { minHeight: 48, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    link: { color: colors.secondary },
    evidenceGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: spacing.md },
    evidenceCell: { width: '48%', minWidth: 0, gap: spacing.xs },
    photoLabel: { color: colors.neutral },
    sectionTitle: { ...typography.titleMd, color: colors.onSurface },
    evidenceRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
    evidenceText: { flex: 1, minWidth: 0, gap: spacing.xs, paddingBottom: spacing.sm },
    previewFrame: { minHeight: 120, backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, overflow: 'hidden', justifyContent: 'center', alignItems: 'center', gap: spacing.xs },
    previewImage: { width: '100%', height: 120 },
    previewLoading: { position: 'absolute', alignItems: 'center', gap: spacing.xs, backgroundColor: colors.surfaceAlt, padding: spacing.xs },
    previewError: { color: colors.error, padding: spacing.xs, textAlign: 'center', ...typography.caption },
    imageModal: { flex: 1, backgroundColor: header.background },
    viewerToolbar: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderBottomWidth: 1, borderBottomColor: header.border },
    viewerBack: { minHeight: 48, minWidth: 48, flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, borderRadius: radius.md },
    viewerBackLabel: { color: header.text },
    viewerTitle: { flex: 1, color: header.muted },
    viewerCanvas: { flex: 1, minHeight: 0, backgroundColor: header.background },
    fullImage: { flex: 1, minHeight: 0, width: '100%' },
  });
}

const lightStyles = createStyles(roadGuardThemes.light);
const darkStyles = createStyles(roadGuardThemes.dark);
