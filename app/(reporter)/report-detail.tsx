import { reporterReportCode } from '../../src/api/report-display-code';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';
import { CrewPhotoInfo } from '../../src/components/crew/CrewPhotoInfo';
import { ReporterHeader } from '../../src/components/ReporterHeader';
import React, { useCallback, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ActivityIndicator, Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../../src/components/reporter/Button';
import { ReporterLocationMap } from '../../src/components/reporter/ReporterLocationMap';
import { hasUsableCoordinate } from '../../src/types/position';
import { ReporterPhotoViewer } from '../../src/components/reporter/ReporterPhotoViewer';
import { Card } from '../../src/components/Card';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { getOwnReportReal, getReporterProgressReal, downloadReportEvidenceReal, downloadPublicationEvidenceReal, type OwnReportDto, type ReporterEvidencePreview, type ReporterProgressResponseDto } from '../../src/api/reporterApi';
import { deriveReporterProgressView, parseM12RoutingStatus, routingStatusLabel } from '../../src/api/reporterR4Api';
import { passwordSessionIdentity } from '../../src/api/authApi';
import { isReporterSession } from '../../src/api/uploads';
import { useAuthStore } from '../../src/store/auth';
import { REPORTER_REPORT_SUPPLEMENT, REPORTER_TRACK } from '../../src/constants/routes';
import { publishedRepairProgress } from '../../src/api/reporterProgress';
import { resolveReporterEvidence, reporterEvidenceLabel, type ReporterEvidence } from '../../src/store/reporterEvidence';

const progressColors = { warning: colors.attention, success: colors.positive, info: colors.informative, secondary: colors.secondary, neutral: colors.secondary };

const LOAD_ERROR = 'Không tải được chi tiết phản ánh. Vui lòng thử lại.';

export default function ReporterReportDetailScreen() {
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
  const progressQuery = useQuery({
    queryKey: ['reporter-progress-m13', scope, reportId], enabled, retry: false, gcTime: 0,
    queryFn: async ({ signal }) => getReporterProgressReal(reportId, signal),
  });
  const { refetch } = query;
  const { refetch: refetchProgress } = progressQuery;
  useFocusEffect(useCallback(() => {
    if (enabled) {
      void refetch();
      if (refetchProgress && refetchProgress !== refetch) void refetchProgress();
    }
  }, [enabled, refetch, refetchProgress]));
  // A failed ownership check must hide previously loaded detail and its controls.
  const report = enabled && !query.isError ? query.data?.report : undefined;
  const rawProgressData = enabled && !progressQuery.isError ? (progressQuery.data as unknown) : undefined;
  const m13Progress: ReporterProgressResponseDto | null =
    rawProgressData &&
    typeof rawProgressData === 'object' &&
    typeof (rawProgressData as ReporterProgressResponseDto).reportId === 'string' &&
    Array.isArray((rawProgressData as ReporterProgressResponseDto).items)
      ? (rawProgressData as ReporterProgressResponseDto)
      : null;
  const progressView = report ? deriveReporterProgressView(report, m13Progress) : null;
  // Keep evidence with a missing supplement record accessible as well.
  const originalEvidence = report?.evidence.filter(item => !item.supplementId || !report.supplements.some(s => s.id === item.supplementId)) ?? [];
  const location = reportLocation(originalEvidence);
  const loading = enabled && (query.isFetching || Boolean(progressQuery.isFetching));
  const progress = publishedRepairProgress(report?.repairProgress);
  const error = !enabled ? 'Vui lòng đăng nhập và chọn phản ánh của bạn.' : query.isError ? LOAD_ERROR : null;
  const load = () => {
    if (enabled) {
      void query.refetch();
      if (progressQuery.refetch && progressQuery.refetch !== query.refetch) void progressQuery.refetch();
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ReporterHeader title={report ? reporterReportCode(report.id) : "Chi tiết phản ánh"} subtitle={report ? `Gửi lúc ${formatDate(report.createdAt)}` : ""} onBack={() => router.canGoBack() ? router.back() : router.replace(REPORTER_TRACK)}
        rightAction={
          <Pressable testID="refresh-report" accessibilityRole="button" accessibilityLabel="Làm mới phản ánh"
            accessibilityState={{ disabled: !enabled || loading, busy: loading }} disabled={!enabled || loading}
            onPress={load} style={styles.iconButton}>
            {loading ? <ActivityIndicator color={colors.neutral} /> : <MaterialIcons name="refresh" size={24} color={colors.neutral} />}
          </Pressable>
        }
      />
      <ScrollView
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
        showsVerticalScrollIndicator={false}
      >
        {enabled && query.isPending ? <Text>Đang tải phản ánh…</Text> : null}
        {error ? (
          <View style={styles.errorRow}>
            <MaterialIcons name="error-outline" size={16} color={colors.negative} />
            <Text style={[typography.caption, styles.error]}>{error}</Text>
          </View>
        ) : null}

        {report ? (
          <>
            <Card style={styles.card}>
              <View style={styles.metaRow}>
                <MaterialIcons name="location-on" size={20} color={colors.primary} />
                <Text accessibilityRole="header" style={[typography.titleMd, styles.description]}>Vị trí hiện trường</Text>
              </View>
              {location ? <ReporterLocationMap coords={location} height={180} /> : (
                <Text style={[typography.caption, styles.unavailableLocation]}>Chưa có tọa độ từ ảnh hiện trường.</Text>
              )}
            </Card>
            <Card style={styles.card}>
              <Text accessibilityRole="header" style={[typography.titleMd, styles.sectionTitle]}>Mô tả hiện trạng</Text>
              <DisplayCodeText value={report.id} label={reporterReportCode(report.id)} style={[typography.caption, styles.reportCode]} />
              <ExpandableDescription key={`${scope}:${report.id}`} value={report.description} />
              <Text style={[typography.caption, styles.status]}>
                {routingStatusLabel(parseM12RoutingStatus(report.routingStatus))}
              </Text>
              <View style={styles.metaRow}>
                <MaterialIcons name="schedule" size={16} color={colors.secondary} />
                <Text style={[typography.caption, styles.metaText]}>
                  Đã gửi lúc {formatDate(report.createdAt)}
                </Text>
              </View>
            </Card>
            {progressView?.showSupplementBanner && progressView.supplementRequest ? (
              <View testID="w09-supplement-banner">
              <Card style={[styles.card, styles.supplementBanner]}>
                <View style={styles.metaRow}>
                  <MaterialIcons name="warning-amber" size={22} color={colors.attention} />
                  <Text accessibilityRole="header" style={[typography.titleMd, { color: colors.attention, flexShrink: 1 }]}>
                    Yêu cầu bổ sung thông tin
                  </Text>
                </View>
                <Text style={[typography.labelLg, styles.description]}>
                  {progressView.supplementRequest.reasonLabel}
                </Text>
                {progressView.supplementRequest.message ? (
                  <Text testID="w09-supplement-message" style={[typography.bodyMd, styles.description]}>
                    {progressView.supplementRequest.message}
                  </Text>
                ) : null}
                <View testID="w09-supplement-cta">
                <Button
                  variant="primary"
                  title="Bổ sung theo yêu cầu"
                  onPress={() =>
                    router.push({
                      pathname: REPORTER_REPORT_SUPPLEMENT,
                      params: {
                        reportId: report.id,
                        supplementRequestId: progressView.supplementRequest!.requestId,
                      },
                    })
                  }
                />
                </View>
              </Card>
              </View>
            ) : null}
            {enabled && progressQuery.isError ? (
              <View testID="m13-progress-error">
              <Card style={styles.card}>
                <View style={styles.errorRow}>
                  <MaterialIcons name="cloud-off" size={18} color={colors.attention} />
                  <Text style={[typography.caption, styles.metaText]}>
                    Chưa tải được tiến độ xử lý mới nhất. Dữ liệu phản ánh bên dưới vẫn được giữ.
                  </Text>
                </View>
                <View testID="retry-m13-progress">
                <Button
                  variant="secondary"
                  title="Thử tải lại tiến độ"
                  onPress={() => void progressQuery.refetch?.()}
                />
                </View>
              </Card>
              </View>
            ) : null}
            {progressView?.hasPublicRepairProgress ? (
              <View testID="m13-progress-card">
              <Card style={styles.card}>
                <View style={styles.metaRow}>
                  <MaterialIcons
                    name={progressView.complete ? 'check-circle' : 'construction'}
                    size={22}
                    color={progressView.complete ? colors.positive : colors.informative}
                  />
                  <Text
                    accessibilityRole="header"
                    style={[
                      typography.titleMd,
                      { color: progressView.complete ? colors.positive : colors.informative, flexShrink: 1 },
                    ]}
                  >
                    {progressView.complete
                      ? `Đã hoàn thành (${progressView.completed}/${progressView.total})`
                      : `Tiến độ sửa chữa (${progressView.completed}/${progressView.total})`}
                  </Text>
                </View>
                {progressView.items.map((item) => (
                  <View key={item.publicRef} style={styles.progressItemRow}>
                    <Text style={[typography.labelLg, styles.description]}>Hạng mục {item.publicRef}</Text>
                    <Text style={[typography.caption, { color: progressColors[item.tone] }]}>
                      {item.label}
                    </Text>
                  </View>
                ))}
              </Card>
              </View>
            ) : null}
            {progress ? <Card style={styles.card}>
              <View testID="repair-progress" style={styles.metaRow}>
                <MaterialIcons name={progress.tone === 'success' ? 'check-circle' : 'construction'} size={22} color={progressColors[progress.tone]} />
                <Text accessibilityRole="header" style={[typography.titleMd, { color: progressColors[progress.tone], flexShrink: 1 }]}>{progress.label}</Text>
              </View>
              <Text style={[typography.caption, styles.metaText]}>Công bố lúc {formatDate(progress.publishedAt)}</Text>
            </Card> : null}
            {progressView && progressView.timeline.length > 0 ? (
              <View testID="m12-m13-timeline">
              <Card style={styles.card}>
                <Text accessibilityRole="header" style={[typography.titleMd, styles.sectionTitle]}>
                  Tiến trình tiếp nhận
                </Text>
                {progressView.timeline.map((step) => (
                  <View key={step.id} style={styles.timelineRow}>
                    <MaterialIcons
                      name={step.tone === 'success' ? 'check-circle' : step.tone === 'warning' ? 'warning-amber' : 'radio-button-checked'}
                      size={18}
                      color={progressColors[step.tone]}
                    />
                    <View style={styles.evidenceText}>
                      <Text style={[typography.labelLg, styles.description]}>{step.label}</Text>
                      <Text style={[typography.caption, styles.metaText]}>
                        {step.id === 'submitted' ? formatDate(step.detail) : step.detail}
                      </Text>
                    </View>
                  </View>
                ))}
              </Card>
              </View>
            ) : null}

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
                    <MaterialIcons name="note-add" size={16} color={colors.secondary} />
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
                    <MaterialIcons name="campaign" size={16} color={colors.secondary} />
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

            {!progressView?.showSupplementBanner ? (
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
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function reportLocation(evidence: ReporterEvidence[]) {
  const original = evidence.filter(item => !item.supplementId);
  const isLocated = (item: ReporterEvidence) => hasUsableCoordinate(item.location?.latitude, item.location?.longitude);
  const located = original.find(item => item.captureRole === 'PRIMARY' && isLocated(item)) ?? original.find(isLocated);
  const latitude = located?.location?.latitude;
  const longitude = located?.location?.longitude;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
  const accuracy = located?.location?.accuracyMeters;
  return {
    latitude,
    longitude,
    accuracyMeters: typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : null,
  };
}

function ExpandableDescription({ value }: { value: string | null | undefined }) {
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
  if (!items.length) return null;
  return <View style={styles.evidenceGrid}>{items.map((item, index) => (
    <View key={item.id} testID="evidence-cell" style={styles.evidenceCell}>
      <Text style={[typography.labelLg, styles.photoLabel]}>{reporterEvidenceLabel(item, index)}{item.supplementId ? ' · Bổ sung' : ''}</Text>
      <EvidencePreview key={JSON.stringify([scope, reportId, item.id, item.fileVersion])} scope={scope} reportId={reportId} evidenceId={item.id} />
      <EvidenceMetadata item={item} index={index} />
    </View>
  ))}</View>;
}

function EvidencePreview({ scope, reportId, evidenceId, publication }: {
  scope: string; reportId: string; evidenceId: string;
  publication?: { id: string; report: OwnReportDto };
}) {
  const [load, setLoad] = useState<{ identity: string; uri?: string; failed?: boolean; percent?: number } | null>(null);
  const [imageError, setImageError] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const identity = JSON.stringify([scope, reportId, publication?.id ?? null, evidenceId]);
  const focused = useRef<string | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const preview = useRef<ReporterEvidencePreview | null>(null);
  // Leave no image visible when returning from navigation. Each
  // new opt-in rechecks the current recipient/source on the server.
  useFocusEffect(useCallback(() => {
    focused.current = identity;
    return () => {
      focused.current = null;
      requestRef.current?.abort(); requestRef.current = null;
      preview.current?.release(); preview.current = null;
      setLoad(null); setImageError(false); setImageLoaded(false); setExpanded(false);
    };
  }, [identity]));
  const label = publication ? 'ảnh được chia sẻ' : 'ảnh riêng tư';
  const state = load?.identity === identity ? load : null;
  const uri = state?.uri;
  const failed = state?.failed || imageError;
  const request = async () => {
    if (focused.current !== identity || requestRef.current) return;
    preview.current?.release(); preview.current = null;
    const controller = new AbortController();
    requestRef.current = controller;
    const isCurrent = () => focused.current === identity && requestRef.current === controller && !controller.signal.aborted;
    setImageError(false); setImageLoaded(false); setExpanded(false); setLoad({ identity });
    const onProgress = (percent: number) => {
      if (isCurrent()) setLoad({ identity, percent });
    };
    try {
      const result = await (publication
        ? downloadPublicationEvidenceReal(publication.report, publication.id, evidenceId, controller.signal, onProgress)
        : downloadReportEvidenceReal(reportId, evidenceId, controller.signal, onProgress));
      if (!isCurrent()) { result.release(); return; }
      preview.current = result;
      setLoad({ identity, uri: result.uri });
    } catch {
      if (isCurrent()) setLoad({ identity, failed: true });
    } finally {
      if (requestRef.current === controller) requestRef.current = null;
    }
  };
  return <View>
    <Pressable accessibilityRole="button" accessibilityLabel={failed ? 'Thử tải lại ảnh' : uri && imageLoaded ? 'Phóng to ảnh' : publication ? 'Xem ảnh được chia sẻ' : 'Xem ảnh đính kèm'}
      disabled={!!state && !failed && (!uri || !imageLoaded)}
      onPress={() => uri && imageLoaded && !failed ? setExpanded(true) : request()} style={styles.previewFrame}>
      {!state ? <><MaterialIcons name="image" size={28} color={colors.secondary} /><Text style={[typography.caption, styles.link]}>Xem ảnh</Text></> :
      failed ? <><MaterialIcons name="refresh" size={22} color={colors.negative} /><Text accessibilityLiveRegion="polite" style={styles.previewError}>Không tải được {label}. Thử lại</Text></> : <>
        {uri ? <Image source={{ uri }}
          style={styles.previewImage} resizeMode="cover" accessibilityLabel={publication ? 'Ảnh bằng chứng được chia sẻ cho phản ánh này' : 'Ảnh bằng chứng riêng tư'}
          onLoad={() => { if (preview.current?.uri === uri) setImageLoaded(true); }}
          onError={() => { if (preview.current?.uri === uri) setImageError(true); }} /> : null}
        {!imageLoaded ? <View style={styles.previewLoading}><ActivityIndicator color={colors.secondary} /><Text accessibilityLiveRegion="polite" style={typography.caption}>{!uri && state.percent ? `Đang tải ảnh… ${state.percent}%` : 'Đang tải ảnh…'}</Text></View> : null}
      </>}
    </Pressable>
    {expanded && !failed && uri ? <ReporterPhotoViewer uri={uri} onClose={() => setExpanded(false)} onError={() => {
      if (preview.current?.uri === uri) { setImageError(true); setExpanded(false); }
    }} /> : null}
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

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: 16, paddingBottom: 24, gap: 10 },
  iconButton: { minWidth: 48, minHeight: 48, borderRadius: 24, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-end' },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  error: { color: colors.negative, flex: 1 },
  card: { backgroundColor: colors.surfaceWarm, gap: 8, padding: 12, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border },
  unavailableLocation: { color: colors.secondary, backgroundColor: colors.surfaceAlt, borderRadius: radius.lg, padding: 12 },
  status: { color: colors.onSurface, alignSelf: 'flex-start', backgroundColor: colors.accentSubtle, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.full },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  metaText: { color: colors.secondary, flex: 1 },
  reportCode: { color: colors.accentText },
  descriptionBlock: { minWidth: 0, flexShrink: 1 },
  description: { color: colors.onSurface, flexShrink: 1 },
  textButton: { minHeight: 48, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  link: { color: colors.secondary },
  evidenceGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: spacing.md },
  evidenceCell: { width: '48%', minWidth: 0, gap: spacing.xs },
  photoLabel: { color: colors.neutral },
  sectionTitle: { color: colors.onSurface, ...typography.titleLg, paddingBottom: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  evidenceRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  evidenceText: { flex: 1, gap: 2 },
  previewFrame: { minHeight: 120, backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, overflow: 'hidden', justifyContent: 'center', alignItems: 'center', gap: spacing.xs },
  previewImage: { width: '100%', height: 120 },
  previewLoading: { position: 'absolute', alignItems: 'center', gap: spacing.xs, backgroundColor: colors.surfaceAlt, padding: spacing.xs },
  previewError: { color: colors.negative, padding: spacing.xs, textAlign: 'center', ...typography.caption },
  supplementBanner: { borderColor: colors.accentBorder, backgroundColor: colors.accentSubtle },
  progressItemRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingVertical: spacing.xs, borderTopWidth: 1, borderTopColor: colors.border },
  timelineRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
});
