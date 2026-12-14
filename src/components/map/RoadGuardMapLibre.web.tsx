import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, radius, spacing, typography, warmColors } from '../../design-tokens';
import { mapBridge, mapMarkers } from './mapWebViewSafety';
import { buildRoadGuardMapHtml, type MapAppearance, type MapCircle } from './mapDocumentHtml';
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
  fitPadding,
  appearance = 'default',
}: RoadGuardMapProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [layerType, setLayerType] = useState<'streets' | 'satellite'>('streets');
  const [loadError, setLoadError] = useState(false);
  const [basemapFailed, setBasemapFailed] = useState(false);
  const [reloadRevision, setReloadRevision] = useState(0);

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

  const runInFrame = (fn: (w: MapIframeWindow) => void) => {
    try {
      const win = iframeRef.current?.contentWindow as MapIframeWindow | null | undefined;
      if (win) fn(win);
    } catch {
      setLoadError(true);
    }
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

  return (
    <View style={[styles.container, style]}>
      {!loadError ? (
        <iframe
          key={reloadRevision}
          ref={iframeRef}
          title="RoadGuard Map"
          srcDoc={mapHtml}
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
          <MaterialIcons name="cloud-off" size={24} color={colors.neutral} />
          <Text style={typography.labelSm}>{offlineBannerText}</Text>
          {fallbackSummary ? <Text style={typography.labelSm}>{fallbackSummary}</Text> : null}
        </View>
      )}

      {basemapFailed && !loadError ? (
        <View pointerEvents="none" style={[styles.offlineBanner, { top: controlsTopOffset }]}>
          <MaterialIcons name="cloud-off" size={18} color={colors.primaryDark} accessible={false} />
          <Text accessibilityLiveRegion="polite" style={styles.offlineBannerText}>
            {fallbackSummary || (interactive ? 'Lỗi tải nền bản đồ' : 'Chưa tải được nền bản đồ')}
          </Text>
        </View>
      ) : null}

      {interactive && (
        <View style={[styles.controlsStack, { top: controlsTopOffset }]}>
          <View style={styles.controlGroup}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Chuyển lớp bản đồ vệ tinh"
              onPress={() => {
                const next = layerType === 'streets' ? 'satellite' : 'streets';
                setLayerType(next);
                setBasemapFailed(false);
                runInFrame(w => w.setLayerType?.(next));
              }}
              style={({ pressed }) => [styles.controlBtn, pressed && styles.pressed]}
            >
              <MaterialIcons
                name={layerType === 'satellite' ? 'map' : 'public'}
                size={18}
                color={layerType === 'satellite' ? (appearance === 'operator' ? warmColors.primary : colors.primary) : colors.neutral}
              />
            </Pressable>
            <View style={styles.divider} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Thử tải lại bản đồ"
              onPress={reloadMap}
              style={({ pressed }) => [styles.controlBtn, pressed && styles.pressed]}
            >
              <MaterialIcons name="refresh" size={18} color={loadError || basemapFailed ? colors.warning : colors.neutral} />
            </Pressable>
          </View>

          <View style={styles.controlGroup}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Định vị tâm lộ trình"
              onPress={() => runInFrame(w => w.recenter?.())}
              style={({ pressed }) => [styles.controlBtn, pressed && styles.pressed]}
            >
              <MaterialIcons name="my-location" size={18} color={appearance === 'operator' ? warmColors.primary : colors.primary} />
            </Pressable>
            <View style={styles.divider} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Đặt lại hướng Bắc"
              onPress={() => runInFrame(w => w.resetNorth?.())}
              style={({ pressed }) => [styles.controlBtn, pressed && styles.pressed]}
            >
              <MaterialIcons name="explore" size={18} color={colors.neutral} />
            </Pressable>
          </View>

          <View style={styles.controlGroup}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Phóng to"
              onPress={() => runInFrame(w => w.zoomIn?.())}
              style={({ pressed }) => [styles.controlBtn, pressed && styles.pressed]}
            >
              <MaterialIcons name="add" size={20} color={colors.neutral} />
            </Pressable>
            <View style={styles.divider} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Thu nhỏ"
              onPress={() => runInFrame(w => w.zoomOut?.())}
              style={({ pressed }) => [styles.controlBtn, pressed && styles.pressed]}
            >
              <MaterialIcons name="remove" size={20} color={colors.neutral} />
            </Pressable>
          </View>
        </View>
      )}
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
  container: { flex: 1, position: 'relative', overflow: 'hidden', backgroundColor: '#F8F9FA' },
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
    borderRadius: radius.md,
    backgroundColor: 'rgba(255,255,255,0.94)',
    borderWidth: 1,
    borderColor: colors.border,
  },
  offlineBannerText: { ...typography.labelSm, color: colors.onSurface, flexShrink: 1 },
  controlsStack: { position: 'absolute', right: spacing.sm, gap: spacing.xs, zIndex: 4 },
  controlGroup: {
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  controlBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.7 },
  divider: { height: 1, backgroundColor: colors.border },
});
