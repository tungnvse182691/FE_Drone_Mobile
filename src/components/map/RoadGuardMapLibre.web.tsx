import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, radius, spacing, typography, warmColors } from '../../design-tokens';
import { mapBridge, mapMarkers } from './mapWebViewSafety';
import { buildRoadGuardMapHtml, type MapAppearance, type MapCircle } from './mapDocumentHtml';
import { MapControlsBelow, type MapLayer } from './MapControlsBelow';
import type { MapMarker, RoadGuardMapProps } from './RoadGuardMapLibre';

export type { MapMarker, MapCircle, MapAppearance, RoadGuardMapProps };

interface MapIframeWindow extends Window {
  setLayerType?: (next: 'streets' | 'satellite') => void;
  setFitPadding?: (top: number, bottom: number, left: number, right: number) => void;
  zoomIn?: () => void;
  zoomOut?: () => void;
  resetNorth?: () => void;
  recenter?: () => void;
}

export function RoadGuardMapLibre({
  center = [106.5722, 10.7411],
  zoom = 15,
  markers = [],
  routeCoordinates = [],
  circles = [],
  edgeLines = [],
  highlightLines = [],
  gapLines = [],
  fitTo = 'all',
  onMarkerPress,
  style,
  interactive = true,
  offlineBannerText = 'Chưa thể mở bản đồ. Hãy thử tải lại.',
  fallbackSummary,
  controlsTopOffset = spacing.sm,
  controlsBottomOffset = 0,
  controlsPlacement = 'overlay',
  fitPadding,
  appearance = 'default',
}: RoadGuardMapProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [layerType, setLayerType] = useState<MapLayer>('streets');
  const [height, setHeight] = useState(0);
  const compact = height > 0 && height - controlsBottomOffset - controlsTopOffset < 315;
  const [loadError, setLoadError] = useState(false);
  const [basemapFailed, setBasemapFailed] = useState(false);
  const [reloadRevision, setReloadRevision] = useState(0);
  const below = controlsPlacement === 'below';

  const validMarkers = useMemo(() => mapMarkers(markers), [markers]);
  const effectivePadding = useMemo(
    () => ({
      top: Math.max(0, Math.round(fitPadding?.top ?? 60)),
      bottom: Math.max(0, Math.round(fitPadding?.bottom ?? 60)),
      left: Math.max(0, Math.round(fitPadding?.left ?? 52)),
      right: Math.max(0, Math.round(fitPadding?.right ?? 60)),
    }),
    [fitPadding?.top, fitPadding?.bottom, fitPadding?.left, fitPadding?.right],
  );
  const initialPaddingRef = useRef(effectivePadding);

  const mapHtml = useMemo(
    () =>
      buildRoadGuardMapHtml({
        center,
        zoom,
        markers: validMarkers,
        routeCoordinates,
        circles,
        edgeLines,
        highlightLines,
        gapLines,
        fitTo,
        interactive,
        hasMarkerPress: typeof onMarkerPress === 'function',
        appearance,
        initialPadding: initialPaddingRef.current,
      }),
    [center, zoom, validMarkers, routeCoordinates, circles, edgeLines, highlightLines, gapLines, interactive, onMarkerPress, fitTo, appearance],
  );

  // MapLibre's worker needs an origin-bearing document. A srcdoc frame can
  // load raster tiles and still leave every GeoJSON layer pending in Chrome.
  useEffect(() => {
    const frame = iframeRef.current;
    if (!frame || loadError) return;
    const url = URL.createObjectURL(new Blob([mapHtml], { type: 'text/html;charset=utf-8' }));
    frame.src = url;
    return () => URL.revokeObjectURL(url);
  }, [mapHtml, reloadRevision, loadError]);

  const runInFrame = (fn: (w: MapIframeWindow) => void) => {
    try {
      const win = iframeRef.current?.contentWindow as MapIframeWindow | null | undefined;
      if (win) fn(win);
    } catch {
      setLoadError(true);
    }
  };
  const changeLayer = (next: MapLayer) => {
    if (next === layerType) return;
    setLayerType(next);
    setBasemapFailed(false);
    runInFrame(w => w.setLayerType?.(next));
  };

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;
      const data = mapBridge(event.data, 'about:blank', validMarkers);
      if (data?.type === 'MARKER_CLICK') onMarkerPress?.(data.id);
      if (data?.type === 'ERROR') setLoadError(true);
      if (data?.type === 'BASEMAP_FAILED') setBasemapFailed(true);
      if (data?.type === 'BASEMAP_RECOVERED') setBasemapFailed(false);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [validMarkers, onMarkerPress]);

  useEffect(() => {
    const p = effectivePadding;
    runInFrame(w => w.setFitPadding?.(p.top, p.bottom, p.left, p.right));
  }, [effectivePadding]);

  const reloadMap = () => {
    setLoadError(false);
    setBasemapFailed(false);
    setReloadRevision(r => r + 1);
  };

  const viewport = (
    <View style={[styles.container, below && styles.inlineViewport, style]} onLayout={e => setHeight(Math.round(e.nativeEvent.layout.height))}>
      {!loadError ? (
        <iframe
          key={reloadRevision}
          ref={iframeRef}
          title="RoadGuard Map"
          sandbox="allow-scripts allow-same-origin"
          style={iframeStyle}
          onLoad={() => {
            if (layerType === 'satellite') {
              runInFrame(w => w.setLayerType?.('satellite'));
            }
          }}
          onError={() => setLoadError(true)}
        />
      ) : (
        <View style={styles.offlineContainer} accessibilityLabel="Bản đồ chưa khả dụng">
          <MaterialIcons name="cloud-off" size={24} color={warmColors.neutral} />
          <Text style={styles.unavailable}>{offlineBannerText}</Text>
          {fallbackSummary ? <Text style={styles.unavailable}>{fallbackSummary}</Text> : null}
          {interactive && (
            <Pressable accessibilityRole="button" accessibilityLabel="Thử tải lại bản đồ"
              onPress={reloadMap} style={({ pressed }) => [styles.retry, pressed && styles.pressed]}>
              <MaterialIcons name="refresh" size={20} color={warmColors.accentText} />
              <Text style={styles.retryLabel}>Thử lại</Text>
            </Pressable>
          )}
        </View>
      )}

      {basemapFailed && !loadError && !below ? (
        <View pointerEvents="none" style={[styles.offlineBanner, { top: controlsTopOffset }]}>
          <MaterialIcons name="cloud-off" size={18} color={colors.primaryDark} accessible={false} />
          <Text accessibilityLiveRegion="polite" style={styles.offlineBannerText}>
            {fallbackSummary || (interactive ? 'Lỗi tải nền bản đồ' : 'Chưa tải được nền bản đồ')}
          </Text>
        </View>
      ) : null}

      {interactive && !loadError && !below && (
        <View style={[styles.controlsStack, compact && styles.compact, { top: controlsTopOffset }]}>
          <View style={styles.controlGroup}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={layerType === 'satellite' ? 'Chuyển sang bản đồ đường phố' : 'Chuyển lớp bản đồ vệ tinh'}
              accessibilityState={{ selected: layerType === 'satellite' }}
              onPress={() => changeLayer(layerType === 'streets' ? 'satellite' : 'streets')}
              style={({ pressed }) => [styles.controlBtn, pressed && styles.pressed]}
            >
              <MaterialIcons
                name={layerType === 'satellite' ? 'map' : 'public'}
                size={18}
                color={layerType === 'satellite' ? warmColors.accentText : warmColors.neutral}
              />
            </Pressable>
            <View style={styles.divider} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Thử tải lại bản đồ"
              onPress={reloadMap}
              style={({ pressed }) => [styles.controlBtn, pressed && styles.pressed]}
            >
              <MaterialIcons name="refresh" size={18} color={loadError || basemapFailed ? warmColors.attention : warmColors.neutral} />
            </Pressable>
          </View>

          <View style={styles.controlGroup}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Định vị tâm lộ trình"
              onPress={() => runInFrame(w => w.recenter?.())}
              style={({ pressed }) => [styles.controlBtn, pressed && styles.pressed]}
            >
              <MaterialIcons name="my-location" size={18} color={warmColors.accentText} />
            </Pressable>
            <View style={styles.divider} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Đặt lại hướng Bắc"
              onPress={() => runInFrame(w => w.resetNorth?.())}
              style={({ pressed }) => [styles.controlBtn, pressed && styles.pressed]}
            >
              <MaterialIcons name="explore" size={18} color={warmColors.neutral} />
            </Pressable>
          </View>

          <View style={styles.controlGroup}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Phóng to"
              onPress={() => runInFrame(w => w.zoomIn?.())}
              style={({ pressed }) => [styles.controlBtn, pressed && styles.pressed]}
            >
              <MaterialIcons name="add" size={20} color={warmColors.neutral} />
            </Pressable>
            <View style={styles.divider} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Thu nhỏ"
              onPress={() => runInFrame(w => w.zoomOut?.())}
              style={({ pressed }) => [styles.controlBtn, pressed && styles.pressed]}
            >
              <MaterialIcons name="remove" size={20} color={warmColors.neutral} />
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
  if (!below) return viewport;
  return (
    <View>
      {viewport}
      {interactive && !loadError ? (
        <MapControlsBelow layer={layerType} onLayerChange={changeLayer}
          onRecenter={() => runInFrame(w => w.recenter?.())}
          onZoomOut={() => runInFrame(w => w.zoomOut?.())}
          onZoomIn={() => runInFrame(w => w.zoomIn?.())}
          basemapError={basemapFailed ? { message: offlineBannerText, onRetry: reloadMap } : undefined}
        />
      ) : null}
    </View>
  );
}

const iframeStyle: React.CSSProperties = {
  width: '100%',
  height: '100%',
  border: 'none',
  display: 'block',
};

const styles = StyleSheet.create({
  container: { flex: 1, position: 'relative', overflow: 'hidden', backgroundColor: warmColors.shell },
  inlineViewport: { flex: 0, borderRadius: radius.lg, borderWidth: 1, borderColor: warmColors.border },
  retry: { minHeight: 48, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 16, backgroundColor: warmColors.surface },
  retryLabel: { ...typography.labelSm, color: warmColors.accentText },
  unavailable: { ...typography.bodyMd, textAlign: 'center', color: warmColors.secondary, flexShrink: 1 },
  offlineContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.xs, padding: spacing.md },
  offlineBanner: {
    position: 'absolute',
    left: spacing.sm,
    right: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: 15,
    backgroundColor: warmColors.surface,
    borderWidth: 1,
    borderColor: warmColors.border,
  },
  offlineBannerText: { ...typography.labelSm, color: warmColors.neutral, flexShrink: 1 },
  controlsStack: { position: 'absolute', right: spacing.sm, gap: spacing.xs, zIndex: 4 },
  compact: { flexDirection: 'row-reverse', alignItems: 'flex-start' },
  controlGroup: {
    backgroundColor: warmColors.surface,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: warmColors.border,
    overflow: 'hidden',
  },
  controlBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.7 },
  divider: { height: 1, backgroundColor: warmColors.border },
});
