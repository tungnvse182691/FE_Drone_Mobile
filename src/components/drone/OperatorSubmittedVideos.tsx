import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, AppState, ImageBackground, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { MaterialIcons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { formatVideoDuration, VideoPreview, type VideoPreviewMetadata } from './VideoPreview';
import { requestVideoOrientation } from './videoOrientation';
import { useAuthStore } from '../../store/auth';
import { operatorDatasetScope } from '../../api/droneDatasetWorkflow';
import { listOperatorVideos, operatorVideoError, readOperatorVideos, readOperatorAssessment, operatorProcessingText, type OperatorDatasetPage, type OperatorVideoSource } from '../../api/operatorVideoReadback';
import type { SurveyAssessmentView } from '../../api/droneApi';
import { openOperatorVideo, type OperatorVideoLease } from '../../api/operatorVideoCache';
import { Button } from '../Button';
import { Card } from '../Card';
import { warmColors as colors, radius, spacing, warmTypography as typography, reporterTerrain } from '../../design-tokens';
import { operatorAppearance } from './appearance';
import { formatVideoBytes } from './fileDisplay';

type LibraryProps = {
  compact?: boolean;
  taskId: string;
  projectId: string;
  projectName?: string | null;
  displayCode: string;
  onHome: () => void;
};

// Only explicitly transient failures can keep a previously authorized page on screen.
function transientPageError(error: unknown) {
  const e = error as { code?: string; response?: { status?: number } } | null;
  if (e?.response) return [408, 502, 503, 504].includes(e.response.status ?? 0);
  return ['ERR_NETWORK', 'ETIMEDOUT', 'ECONNABORTED'].includes(e?.code ?? '');
}

export function OperatorSubmittedVideos(props: LibraryProps) {
  const { taskId, projectId } = props;
  useAuthStore(s => s.token); useAuthStore(s => s.user); useAuthStore(s => s.status);
  const scope = operatorDatasetScope();
  return scope ? <SubmittedVideos key={JSON.stringify([scope, taskId, projectId])} scope={scope} {...props} /> : null;
}

function VideoLoadingRow({ percent, onCancel }: { percent: number | null; onCancel: () => void }) {
  const fill = useRef<Animated.Value | null>(null);
  if (fill.current === null) fill.current = new Animated.Value(0);
  const progress = fill.current;
  useEffect(() => {
    if (percent === null) { progress.setValue(0); return; }
    const animation = Animated.timing(progress, { toValue: percent / 100, duration: 160, useNativeDriver: true, isInteraction: false });
    animation.start();
    return () => animation.stop();
  }, [percent, progress]);
  return <View style={styles.previewLoadingRow}>
    <View accessibilityRole="progressbar" accessibilityLabel={percent === null ? 'Đang mở video' : 'Đang tải video'}
      accessibilityValue={percent === null ? { text: 'Đang tải' } : { min: 0, max: 100, now: percent }}
      style={styles.previewLoadingContent}>
      <View style={styles.previewLoadingLabel}>
        {percent === null ? <ActivityIndicator size="small" color={colors.accentText} /> : null}
        <Text style={[typography.caption, styles.previewLoadingText]}>{percent === null ? 'Đang mở video…' : `Đang tải · ${percent}%`}</Text>
      </View>
      <View style={styles.previewTrack}>
        {percent !== null ? <Animated.View style={[styles.previewFill, { transform: [{ scaleX: progress }] }]} /> : null}
      </View>
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel="Hủy mở video" onPress={onCancel} style={styles.previewCancel}>
      <MaterialIcons name="close" size={20} color={colors.accentText} />
    </Pressable>
  </View>;
}

export function SubmittedVideos({ scope, compact, taskId, projectId, projectName, displayCode = '', onHome = () => undefined }: LibraryProps & { scope: string }) {
  const [library, setLibrary] = useState(false);
  const [choosing, setChoosing] = useState(true);
  const [moreFailed, setMoreFailed] = useState(false);
  const [page, setPage] = useState<OperatorDatasetPage | null>(null), [error, setError] = useState('');
  const [selected, setSelected] = useState<{ id: string; videos: OperatorVideoSource[]; telemetryStatus: string } | null>(null);
  const [assessment, setAssessment] = useState<SurveyAssessmentView | null>(null);
  const [preview, setPreview] = useState<OperatorVideoLease | null>(null), [progress, setProgress] = useState<number | null>(null), [busy, setBusy] = useState(false);
  const [previewInfo, setPreviewInfo] = useState<{ fileId: string; title: string; sizeText: string; original: boolean } | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [previewMeta, setPreviewMeta] = useState<VideoPreviewMetadata | null>(null);
  const [immersive, setImmersive] = useState(false);
  const [orientationError, setOrientationError] = useState('');
  useEffect(() => {
    if (!preview) return;
    let current = true;
    void requestVideoOrientation(immersive).catch(() => {
      if (current) {
        setOrientationError('Thiết bị chưa chuyển được hướng màn hình. Bạn vẫn có thể xem video và thử phóng to lại.');
        setImmersive(false);
      }
    });
    return () => {
      current = false;
      void requestVideoOrientation(false).catch(() => undefined);
    };
  }, [preview, immersive]);
  const alive = useRef(false), serial = useRef(0), lock = useRef(false), lease = useRef<OperatorVideoLease | null>(null);
  const abort = useRef<AbortController | null>(null);
  const cleanup = useRef<Promise<void>>(Promise.resolve());
  const sessionInvalid = useRef(false);
  const active = () => alive.current && operatorDatasetScope() === scope;
  const stopPreview = () => {
    abort.current?.abort(); abort.current = null;
    const prior = lease.current; lease.current = null;
    setPreview(null);
    setPreviewInfo(null);
    setPreviewError('');
    setPreviewMeta(null);
    setImmersive(false);
    cleanup.current = cleanup.current.then(() => prior?.dispose()).then(() => undefined).catch(() => undefined);
    return cleanup.current;
  };
  const invalidate = () => {
    serial.current++; lock.current = false;
    void stopPreview(); setPage(null); setSelected(null); setAssessment(null); setBusy(false);
    setError(''); setMoreFailed(false); setLibrary(false); setChoosing(true);
  };
  useFocusEffect(useCallback(() => {
    alive.current = !sessionInvalid.current;
    const unsubscribe = useAuthStore.subscribe(() => { if (operatorDatasetScope() !== scope) { sessionInvalid.current = true; alive.current = false; invalidate(); } });
    const app = AppState.addEventListener('change', state => { if (state !== 'active') { alive.current = false; invalidate(); } else { alive.current = !sessionInvalid.current; } });
    return () => { alive.current = false; invalidate(); unsubscribe(); app.remove(); };
  }, [scope, taskId, projectId]));
  const run = async (operation: (isCurrent: () => boolean) => Promise<void>, more = false) => {
    if (lock.current || !active()) return;
    lock.current = true; setBusy(true); setError('');
    const generation = ++serial.current;
    const current = () => active() && serial.current === generation;
    try { await operation(current); }
    catch (e) {
      if (!current()) return;
      if (more && page?.nextCursor && transientPageError(e)) {
        setMoreFailed(true);
        return;
      }
      stopPreview(); setPage(null); setSelected(null); setAssessment(null); setMoreFailed(false);
      setChoosing(true); setError(operatorVideoError(e));
    } finally {
      if (current()) { lock.current = false; setBusy(false); }
    }
  };
  const load = (more = false) => run(async current => {
    if (!more) {
      stopPreview(); setSelected(null); setAssessment(null); setChoosing(true); setMoreFailed(false);
    }
    const controller = new AbortController(); abort.current = controller;
    try {
      const next = await listOperatorVideos(scope, taskId, projectId, more ? page?.nextCursor : undefined, controller.signal);
      if (!current()) return;
      setMoreFailed(false); setChoosing(true);
      setPage(old => ({ items: more && old ? [...old.items, ...next.items.filter(row => !old.items.some(prior => prior.id === row.id))] : next.items, nextCursor: next.nextCursor }));
    } finally { if (abort.current === controller) abort.current = null; }
  }, more);
  const select = (id: string) => run(async current => {
    stopPreview(); setSelected(null); setAssessment(null);
    const controller = new AbortController(); abort.current = controller;
    try {
      const detail = await readOperatorVideos(scope, taskId, projectId, id, controller.signal);
      if (current()) {
        setSelected({ id, videos: detail.videos, telemetryStatus: detail.dataset.telemetryStatus });
        setChoosing(false);
      }
    } finally { if (abort.current === controller) abort.current = null; }
  });
  const inspectAssessment = (datasetId: string, assessmentId: string) => run(async current => {
    setAssessment(null);
    const result = await readOperatorAssessment(scope, taskId, projectId, datasetId, assessmentId);
    if (current()) setAssessment(result);
  });
  const play = (fileId: string, original = false, skipLocal = false) => run(async current => {
    if (!selected || Platform.OS === 'web') { setError('Chức năng phát video hiện dành cho ứng dụng Android/iPhone.'); return; }
    const index = selected.videos.findIndex(file => file.fileId === fileId);
    const file = selected.videos[index];
    if (!file) return;
    const cleanupPreview = stopPreview();
    const controller = new AbortController(); abort.current = controller;
    setProgress(null);
    setOrientationError('');
    setPreviewInfo({ fileId, title: `Video ${index + 1}`, sizeText: formatVideoBytes(file.sizeBytes), original });
    try {
      await cleanupPreview;
      if (!current() || controller.signal.aborted) return;
      const next = await openOperatorVideo(scope, taskId, projectId, selected.id, fileId, controller.signal, percent => {
        if (current() && !controller.signal.aborted) setProgress(percent);
      }, original, skipLocal);
      if (!current() || controller.signal.aborted) { await next.dispose(); return; }
      lease.current = next; setPreview(next);
    } catch (e) {
      if (!current() || controller.signal.aborted) return;
      const status = (e as { response?: { status?: number } })?.response?.status;
      if ([401, 403, 404].includes(status ?? 0) || /^operator_video_(assignment|session|source)_/.test((e as Error)?.message)) throw e;
      setPreviewError(operatorVideoError(e));
    } finally {
      if (abort.current === controller) abort.current = null;
    }
  });
  // Recheck authority for buffered playback as well as the temporary-file fallback.
  useFocusEffect(useCallback(() => {
    if (!preview || !selected) return;
    let stopped = false, reading = false;
    const controller = new AbortController();
    const timer = setInterval(() => {
      if (reading) return; reading = true;
      void readOperatorVideos(scope, taskId, projectId, selected.id, controller.signal).then(({ videos }) => {
        const file = videos.find(candidate => candidate.fileId === preview.file.fileId);
        if (!file || file.sizeBytes !== preview.file.sizeBytes || file.checksumSha256 !== preview.file.checksumSha256) {
          throw Error('operator_video_source_changed');
        }
      }).catch(e => {
        if (!stopped && active()) { stopPreview(); setSelected(null); setPage(null); setAssessment(null); setMoreFailed(false); setChoosing(true); setError(operatorVideoError(e)); }
      }).finally(() => { reading = false; });
    }, 30000);
    return () => { stopped = true; clearInterval(timer); controller.abort(); };
  }, [scope, taskId, projectId, preview, selected]));
  const row = page?.items.find(item => item.id === selected?.id);
  const showFiles = selected && !choosing;
  const count = showFiles ? `${selected.videos.length} video đã tải` : `${page?.items.length ?? 0} lần nộp đã tải`;
  // Keep a recovery action available as soon as the library opens.
  const title = moreFailed ? 'Thử tải thêm' : page?.nextCursor ? 'Xem thêm lần nộp' : page || library ? 'Làm mới video đã gửi' : 'Thử lại';
  const close = () => {
    if (immersive) setImmersive(false);
    else if (previewInfo) {
      void stopPreview();
      setLibrary(false);
    }
    else if (showFiles) setChoosing(true);
    else invalidate();
  };
  const openLibrary = () => { setLibrary(true); void load(); };
  return <Card style={compact ? styles.compactSection : styles.section}>
    {compact ? <Button appearance="warm" variant="text" title="Xem video đã gửi" onPress={openLibrary} disabled={busy} style={styles.compactAction}>
      <ImageBackground source={require('../../../assets/drone/terrain-hero.jpg')} style={styles.thumbnail}>
        <View style={styles.scrim} />
        <MaterialIcons name="play-circle-filled" color={colors.onPrimary} size={23} />
      </ImageBackground>
      <View style={styles.viewerHeading}>
        <Text style={styles.compactTitle}>Video đã gửi</Text>
        <Text style={styles.compactDescription}>Xem các lần nộp trước</Text>
      </View>
      <MaterialIcons name="chevron-right" size={22} color={colors.secondary} />
    </Button> : <View style={styles.sectionHeading}>
      <MaterialIcons name="video-library" size={22} color={colors.secondary}/>
      <Text style={[typography.titleMd, styles.sectionTitle]}>Video đã gửi</Text>
      <Button appearance="warm" style={styles.readAction} icon={<MaterialIcons name="play-circle-outline" size={20} color={colors.onPrimary}/>}
        variant="primary" title="Xem video đã gửi" onPress={openLibrary} disabled={busy} />
    </View>}
    {!library && selected ? <View style={styles.fileList}>
      {selected.videos.map((file, index) => <Button key={file.fileId} appearance="warm" variant="secondary"
        title={`Mở video ${index + 1} · ${formatVideoBytes(file.sizeBytes)}`}
        icon={<MaterialIcons name="play-circle-outline" size={24} color={colors.accentText}/>}
        disabled={busy} onPress={() => { setLibrary(true); void play(file.fileId); }} />)}
    </View> : null}
    {library ? <Modal visible presentationStyle="fullScreen" supportedOrientations={['portrait', 'landscape-left', 'landscape-right']} animationType="none" onRequestClose={close}>
      <StatusBar style="light" />
      <SafeAreaProvider>
      <SafeAreaView style={[styles.viewer, immersive && { backgroundColor: '#000000' }]}>
      <View style={[styles.library, previewInfo && styles.hidden]}>
        <View style={styles.toolbar}>
          <Pressable accessibilityRole="button" accessibilityLabel={showFiles ? 'Quay lại các lần nộp' : 'Quay lại nhiệm vụ'} style={styles.navButton} onPress={close}>
            <MaterialIcons name="arrow-back" color={reporterTerrain.onHeader} size={24}/>
          </Pressable>
          <View style={styles.viewerHeading}>
            <Text accessibilityRole="header" style={[typography.titleLg, styles.viewerTitle]}>Video đã gửi</Text>
            <Text style={[typography.caption, styles.viewerTitle]}>Operator · Khảo sát</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Trang chủ Operator" style={styles.navButton} onPress={() => { invalidate(); onHome(); }}>
            <MaterialIcons name="home" color={reporterTerrain.onHeader} size={22}/>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.content}>
          <ImageBackground source={require('../../../assets/reporter/terrain-road.png')} style={styles.hero}>
            <View style={styles.scrim}/>
            <View style={styles.place}>
              <MaterialIcons name="place" size={16} color="#FFDFB2"/>
              <Text style={[typography.labelSm, styles.placeText]}>Operator</Text>
            </View>
            <Text style={[typography.titleLg, styles.viewerTitle]}>{projectName?.trim() || 'Khảo sát hiện trường'}</Text>
            <Text style={[typography.caption, styles.viewerTitle]}>{showFiles && row ? `Lần nộp ${row.versionNo}` : displayCode}{page ? ` · ${count}` : ''}</Text>
          </ImageBackground>
          {showFiles ? <View style={styles.videoList}>
            {selected.videos.length === 0 ? <Text>Chưa có tệp video trong bộ dữ liệu.</Text> : selected.videos.map((file, index) => {
              const passed = file.gpsLabel === 'GPS đạt yêu cầu';
              const gps = file.gpsLabel ?? 'Chưa có kết quả GPS';
              const size = formatVideoBytes(file.sizeBytes);
              return <Button key={file.fileId} appearance="warm" variant="secondary"
                title={`Mở video ${index + 1} · ${size}`} disabled={busy}
                onPress={() => void play(file.fileId)}
                icon={<MaterialIcons name="play-circle-outline" size={24} color={colors.accentText}/>}
                style={[styles.videoAction, index > 0 && styles.divider]}>
                <ImageBackground accessible={false} source={require('../../../assets/drone/terrain-hero.jpg')} style={styles.poster}>
                  <MaterialIcons name="play-circle-outline" size={34} color={colors.surface}/>
                </ImageBackground>
                <View style={styles.viewerHeading}>
                  <Text style={[typography.titleMd, styles.title]}>Đoạn khảo sát {String(index + 1).padStart(2, '0')}</Text>
                  <Text style={[typography.caption, styles.previewLoadingText]}>MP4 · {size}</Text>
                  <View style={[styles.badge, passed && styles.good]}>
                    <MaterialIcons name="place" size={16} color={passed ? styles.passed.color : colors.accentText}/>
                    <Text style={[typography.labelSm, styles.badgeText, passed && styles.passed]}>{gps}</Text>
                  </View>
                </View>
              </Button>;
            })}
          </View> : <>
            {page?.items.length === 0 ? <Text style={typography.bodyMd}>Nhiệm vụ chưa có bộ dữ liệu đã nộp.</Text> : null}
            {page?.items.map((row, index) => <View key={row.id} style={styles.dataset}>
              <Button appearance="warm" style={[styles.submission, selected?.id === row.id && styles.selectedSubmission]} icon={<MaterialIcons name={selected?.id === row.id ? "check-circle-outline" : "chevron-right"} size={22} color={colors.accentText}/>} variant="secondary" title={`Lần nộp ${row.versionNo ?? index + 1}${row.submittedAt ? ` · ${new Date(row.submittedAt).toLocaleDateString('vi-VN')}` : ''}`} onPress={() => void select(row.id)} disabled={busy} />
              <Text style={typography.bodyMd}>Xử lý: {row.processingCounts === undefined ? 'Chưa được cung cấp trạng thái xử lý.' : operatorProcessingText(row.processingCounts)}</Text>
              {row.assessmentId ? <Button appearance="warm" variant="secondary" title={`Xem đánh giá lần nộp ${row.versionNo ?? index + 1}`} disabled={busy} onPress={() => void inspectAssessment(row.id, row.assessmentId!)} /> : null}
            </View>)}
            {assessment ? <View style={styles.fileList}>
              <Text style={typography.labelLg}>Đánh giá bộ dữ liệu · {assessment.methodVersion}</Text>
              <Text selectable style={typography.caption}>{assessment.id}</Text>
              {assessment.items.length === 0 ? <Text>Chưa có hạng mục đánh giá.</Text> : assessment.items.map((item, index) => <View key={index} style={styles.fileList}>
                <Text selectable style={typography.bodyMd}>Phân đoạn: {item.segmentId} · {item.targetBand}</Text>
                <Text style={typography.bodyMd}>Vị trí: {item.positionStatus} · Chất lượng: {item.qualityStatus} · Phủ: {item.coverageStatus}</Text>
                <Text style={typography.bodyMd}>{item.reason}</Text>
              </View>)}
            </View> : null}
          </>}
        </ScrollView>
        <View style={styles.footer}>
          {error || moreFailed ? <View style={styles.notice}>
            <MaterialIcons name="info-outline" size={20} color={colors.accentText}/>
            <Text accessibilityRole="alert" style={[typography.bodyMd, styles.badgeText]}>{moreFailed
              ? `Kết nối bị gián đoạn khi tải thêm. Vẫn giữ ${count}.` : error}</Text>
          </View> : null}
          <Button appearance="warm" variant="primary" title={title} disabled={busy} loading={busy}
            icon={<MaterialIcons name="refresh" size={20} color={colors.onPrimary}/>} style={styles.footerButton}
            onPress={() => void load(!!page?.nextCursor)} />
        </View>
      </View>
      {previewInfo ? <>
        <ImageBackground source={require('../../../assets/reporter/terrain-header.png')} style={[styles.viewerHeader, immersive && styles.viewerDarkHeader]} imageStyle={{ opacity: immersive ? 0 : 0.32 }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Đóng video, quay lại chi tiết nhiệm vụ"
            onPress={close} android_ripple={{ color: operatorAppearance.border }}
            style={({ pressed }) => [styles.viewerBack, immersive && styles.viewerDarkButton, pressed && { opacity: 0.7 }]}>
            <MaterialIcons name="arrow-back" size={24} color={reporterTerrain.onHeader} />
          </Pressable>
          <View style={styles.viewerHeading}>
            {!immersive ? <>
            <Text accessibilityRole="header" style={[typography.titleMd, styles.viewerTitle]}>Xem video</Text>
            </> : null}
          </View>
        </ImageBackground>
        <View style={[styles.viewerBody, immersive && { backgroundColor: '#000000' }]} >
        {orientationError ? <Text accessibilityRole="alert" style={[typography.bodyMd, { padding: spacing.md, color: reporterTerrain.onHeader, backgroundColor: '#1E1612' }]}>{orientationError}</Text> : null}
        {preview ? <View testID="operator-video-frame" style={styles.videoFrame}>
          <VideoPreview
            key={preview.videoUri}
            lease={preview}
            expanded
            immersive={immersive}
            onMetadata={setPreviewMeta}
            onRetry={() => void play(previewInfo.fileId, previewInfo.original, preview.isLocal)}
          />
          <Pressable accessibilityRole="button" accessibilityLabel={immersive ? 'Thoát toàn màn hình' : 'Xem toàn màn hình'}
            onPress={() => { setOrientationError(''); setImmersive(value => !value); }} android_ripple={{ color: operatorAppearance.border }}
            style={({ pressed }) => [styles.viewerExpand, pressed && { opacity: 0.7 }]}>
            <View pointerEvents="none" style={styles.viewerExpandSurface}>
              <MaterialIcons name={immersive ? 'fullscreen-exit' : 'fullscreen'} size={24} color="#FFFFFF" />
            </View>
          </Pressable>
        </View> : <View style={styles.viewerPending}>
          {previewError ? <View style={styles.viewerError}>
            <Text accessibilityRole="alert" style={typography.bodyMd}>{previewError}</Text>
            <Button appearance="warm" variant="secondary" title="Thử lại" disabled={busy} onPress={() => void play(previewInfo.fileId, previewInfo.original)} />
          </View> : <VideoLoadingRow percent={progress} onCancel={() => { void stopPreview(); setLibrary(false); }} />}
        </View>}
        {!immersive ? (
          <View style={styles.viewerMetaBar}>
            <Text style={[typography.titleMd, styles.viewerMetaTitle]} numberOfLines={1}>
              {previewInfo.sizeText ? `${previewInfo.title} · ${previewInfo.sizeText}` : previewInfo.title}
            </Text>
            <View style={styles.viewerMetaRow}>
              <View style={styles.viewerMetaChip}>
                <MaterialIcons name="sd-storage" size={16} color={colors.secondary} />
                <Text style={[typography.caption, styles.viewerMetaChipText]}>
                  {preview?.isPreview ? 'Dung lượng gốc' : 'Dung lượng'}: {previewInfo.sizeText || 'Chưa rõ'}
                </Text>
              </View>
              <View style={styles.viewerMetaChip}>
                <MaterialIcons name="schedule" size={16} color={colors.secondary} />
                <Text style={[typography.caption, styles.viewerMetaChipText]}>
                  Thời lượng: {previewMeta && previewMeta.durationSeconds > 0 ? formatVideoDuration(previewMeta.durationSeconds) : 'Đang đọc…'}
                </Text>
              </View>
            </View>
            {preview?.isPreview ? <>
              <Text style={typography.caption}>Bản xem nhanh không có âm thanh.</Text>
              <Button appearance="warm" variant="secondary" title="Xem video gốc" disabled={busy} onPress={() => void play(previewInfo.fileId, true)} />
            </> : null}
          </View>
        ) : null}
        </View>
      </> : null}
      </SafeAreaView>
      </SafeAreaProvider>
    </Modal> : null}
  </Card>;
}

const styles = StyleSheet.create({
  viewer: { flex: 1, backgroundColor: reporterTerrain.header },
  viewerHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: reporterTerrain.header, borderBottomWidth: 1, borderBottomColor: reporterTerrain.headerPressed },
  viewerDarkHeader: { backgroundColor: '#000000', borderBottomWidth: 0, paddingVertical: spacing.xs },
  viewerDarkButton: { backgroundColor: 'transparent', borderWidth: 0 },
  viewerBack: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, backgroundColor: reporterTerrain.headerPressed, overflow: 'hidden' },
  viewerHeading: { flex: 1, minWidth: 0, gap: spacing.xs },
  viewerTitle: { color: reporterTerrain.onHeader, lineHeight: 24 },
  viewerBody: { flex: 1, backgroundColor: reporterTerrain.header },
  viewerPending: { flex: 1, justifyContent: 'center', padding: spacing.md },
  viewerError: { padding: spacing.md, gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radius.lg },
  viewerMetaBar: { backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: spacing.xs },
  viewerMetaTitle: { color: colors.neutral, fontVariant: ['tabular-nums'] },
  viewerMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  viewerMetaChip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, paddingVertical: 4, borderRadius: radius.md, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border },
  viewerMetaChipText: { color: colors.secondary, fontVariant: ['tabular-nums'] },
  videoFrame: { flex: 1, position: 'relative', minHeight: 0 },
  viewerExpand: { position: 'absolute', top: 4, right: 4, width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, overflow: 'hidden' },
  viewerExpandSurface: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.48)' },
  compactSection: { padding: 0, borderTopWidth: 1, borderTopColor: colors.divider, borderRadius: 0 },
  compactAction: { flexDirection: 'row', minHeight: 72, gap: 12, paddingHorizontal: 14 },
  thumbnail: { width: 54, height: 42, borderRadius: 10, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: reporterTerrain.header },
  compactTitle: { ...typography.titleMd, fontSize: 15, color: colors.neutral },
  compactDescription: { ...typography.bodyMd, fontSize: 13, color: colors.secondary },
  sectionHeading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  sectionTitle: { color: colors.neutral, flexGrow: 1, lineHeight: 24 },
  submission: { alignItems: 'flex-start', borderRadius: radius.lg },
  selectedSubmission: { borderColor: colors.accentText },
  fileList: { gap: spacing.sm, paddingHorizontal: spacing.sm, paddingBottom: spacing.sm },
  library: { flex: 1, backgroundColor: colors.background },
  hidden: { display: 'none' },
  toolbar: { backgroundColor: reporterTerrain.header, flexDirection: 'row', alignItems: 'center', padding: spacing.sm, gap: spacing.sm },
  navButton: { width: 48, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  content: { padding: spacing.md, gap: spacing.md },
  hero: { backgroundColor: reporterTerrain.header, overflow: 'hidden', borderRadius: 18, padding: 18, gap: spacing.xs, minHeight: 122, justifyContent: 'center' },
  scrim: { position: 'absolute', inset: 0, backgroundColor: 'rgba(38,22,14,0.4)' },
  place: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderRadius: radius.full, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: reporterTerrain.header },
  placeText: { color: '#FFDFB2' },
  dataset: { ...operatorAppearance.card, padding: spacing.md, gap: spacing.sm },
  videoList: { ...operatorAppearance.card, borderRadius: 17, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  videoAction: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, minHeight: 94 },
  divider: { borderTopColor: colors.divider, borderTopWidth: 1 },
  poster: { width: '31%', maxWidth: 98, height: 70, borderRadius: 10, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: reporterTerrain.header },
  badge: { flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', gap: spacing.xs, paddingVertical: 5, paddingHorizontal: 10, backgroundColor: colors.accentSubtle, borderRadius: radius.full, maxWidth: '100%' },
  badgeText: { color: colors.accentText, flexShrink: 1 },
  good: { backgroundColor: '#E5F4EB' },
  passed: { color: '#216C50' },
  footer: { paddingHorizontal: spacing.md, paddingTop: 12, paddingBottom: spacing.md, gap: 12, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  footerButton: { minHeight: 52 },
  notice: { backgroundColor: colors.accentSubtle, padding: 12, gap: 9, flexDirection: 'row', alignItems: 'center', borderRadius: radius.lg },
  previewLoadingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 50, paddingLeft: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
  previewLoadingContent: { flex: 1, gap: spacing.xs, paddingVertical: spacing.xs },
  previewLoadingLabel: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  previewLoadingText: { color: colors.secondary, flexShrink: 1, fontVariant: ['tabular-nums'] },
  previewTrack: { height: 4, backgroundColor: colors.border, borderRadius: radius.full, overflow: 'hidden' },
  previewFill: { width: '100%', height: '100%', backgroundColor: colors.accentText, transformOrigin: 'left center' },
  previewCancel: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  section: { gap: 12, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 16 },
  title: { color: colors.neutral },
  readAction: { alignSelf: 'flex-start', minHeight: 48, maxWidth: '100%', borderRadius: 12 },
});
