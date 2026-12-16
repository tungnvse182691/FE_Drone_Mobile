import React, { useState, useMemo, useRef, useEffect } from 'react';
import { View, StyleSheet, Text, Pressable, StyleProp, ViewStyle } from 'react-native';
import { WebView } from 'react-native-webview';
import { mapMarkers, mapBridge, mapDocument } from './mapWebViewSafety';
import { buildRoadGuardMapHtml, type MapAppearance, type MapCircle } from './mapDocumentHtml';
import { MapControlsBelow, type MapLayer } from './MapControlsBelow';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, warmColors, radius, spacing, typography } from '../../design-tokens';

export type { MapCircle, MapAppearance };

export interface MapMarker {
  id: string;
  title: string;
  subtitle?: string;
  label?: string;
  coordinate: [number, number]; // [lng, lat]
  type?: 'defect' | 'vehicle' | 'survey';
  severity?: 'high' | 'medium' | 'low';
  active?: boolean;
}

export interface RoadGuardMapProps {
  center?: [number, number]; // [lng, lat]
  zoom?: number;
  markers?: MapMarker[];
  routeCoordinates?: [number, number][]; // [lng, lat][]
  circles?: MapCircle[];
  edgeLines?: [number, number][][];
  highlightLines?: [number, number][][];
  gapLines?: [number, number][][];
  /** Limit camera framing to the selected route; markers remain at their real coordinates. */
  fitTo?: 'all' | 'route';
  onMarkerPress?: (markerId: string) => void;
  style?: StyleProp<ViewStyle>;
  interactive?: boolean;
  offlineBannerText?: string;
  fallbackSummary?: string;
  controlsTopOffset?: number;
  controlsBottomOffset?: number;
  controlsPlacement?: 'overlay' | 'below';
  fitPadding?: { top?: number; bottom?: number; left?: number; right?: number };
  appearance?: MapAppearance;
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
  const webViewRef = useRef<WebView>(null);
  const [layerType, setLayerType] = useState<MapLayer>('streets');
  const [loadError, setLoadError] = useState(false);
  const [basemapFailed, setBasemapFailed] = useState(false);
  const [reloadRevision, setReloadRevision] = useState(0);
  const [containerHeight, setContainerHeight] = useState(0);
  const [toolbarSize, setToolbarSize] = useState({ width: 0, height: 0 });
  const reloadMap = () => {
    setLoadError(false);
    setBasemapFailed(false);
    setReloadRevision(revision => revision + 1);
  };
  const below = controlsPlacement === 'below';
  const changeLayer = (next: MapLayer) => {
    if (next === layerType) return;
    setLayerType(next);
    setBasemapFailed(false);
    webViewRef.current?.injectJavaScript(`window.setLayerType && window.setLayerType('${next}'); true;`);
  };
  const compactToolbar = interactive && !below && containerHeight > 0 &&
    (containerHeight - controlsTopOffset - controlsBottomOffset - spacing.sm) < 316;
  const effectivePadding = useMemo(() => {
    const defaultRight = below ? spacing.md : interactive && appearance === 'crew'
      ? Math.max(60, (toolbarSize.width || (compactToolbar ? 108 : 56)) + 36)
      : 60;
    return {
      top: Math.max(0, Math.round(fitPadding?.top ?? 70)),
      bottom: Math.max(0, Math.round(fitPadding?.bottom ?? 70)),
      left: Math.max(0, Math.round(fitPadding?.left ?? 60)),
      right: Math.max(0, Math.round(fitPadding?.right != null ? Math.max(fitPadding.right, defaultRight) : defaultRight)),
    };
  }, [fitPadding?.top, fitPadding?.bottom, fitPadding?.left, fitPadding?.right, interactive, appearance, toolbarSize.width, compactToolbar, below]);
  const initialPaddingRef = useRef(effectivePadding);
  useEffect(() => {
    const p = effectivePadding;
    webViewRef.current?.injectJavaScript(`window.setFitPadding && window.setFitPadding(${p.top}, ${p.bottom}, ${p.left}, ${p.right}); true;`);
  }, [effectivePadding]);

  const validMarkers = mapMarkers(markers);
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

  // Handle message from WebView (e.g. marker click)
  const handleMessage = (event: {nativeEvent:{data:string;url:string}}) => {
    const data=mapBridge(event.nativeEvent.data,event.nativeEvent.url,validMarkers);
    if(data?.type==='MARKER_CLICK')onMarkerPress?.(data.id);
    if(data?.type==='ERROR')setLoadError(true);
    if(data?.type==='BASEMAP_FAILED')setBasemapFailed(true);
    if(data?.type==='BASEMAP_RECOVERED')setBasemapFailed(false);
  };
  const renderOfflineFallback = () => (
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
  );

  const viewport = (
    <View
      style={[styles.container, below && styles.inlineViewport, style]}
      onLayout={event => {
        const h = Math.round(event.nativeEvent.layout.height);
        if (h > 0 && h !== containerHeight) setContainerHeight(h);
      }}
    >
      {!loadError ? (
        <WebView<{}>
          key={reloadRevision}
          ref={webViewRef}
          // Intercept ALL URLs: WebView otherwise opens non-whitelisted schemes via Linking.
          originWhitelist={['*']}
          onOpenWindow={() => { /* Popups never open an external browser. */ }}
          onShouldStartLoadWithRequest={request => mapDocument(request.url)}
          javaScriptCanOpenWindowsAutomatically={false}
          allowFileAccess={false}
          mixedContentMode="never"
          source={{ html: mapHtml, baseUrl: 'about:blank' }}
          style={styles.webview}
          onMessage={handleMessage}
          onLoadEnd={() => {
            if (layerType === 'satellite') {
              webViewRef.current?.injectJavaScript("window.setLayerType && window.setLayerType('satellite'); true;");
            }
          }}
          onError={() => setLoadError(true)}
          renderError={() => renderOfflineFallback()}
          scrollEnabled={false}
        />
      ) : (
        renderOfflineFallback()
      )}

      {basemapFailed && !loadError && !below ? (
        <View pointerEvents="none" style={[styles.offlineBanner, interactive && styles.bannerWithControls, { top: controlsTopOffset }]}>
          <MaterialIcons name="cloud-off" size={18} color={colors.primaryDark} accessible={false} />
          <Text accessibilityLiveRegion="polite" style={styles.offlineBannerText}>
            {interactive ? 'Lỗi tải nền bản đồ' : 'Chưa tải được nền bản đồ'}
          </Text>
        </View>
      ) : null}

      {/* Overlay Map Controls Toolbar */}
      {interactive && !loadError && !below && (
        <View
          onLayout={event => {
            const w = Math.round(event.nativeEvent.layout.width);
            const h = Math.round(event.nativeEvent.layout.height);
            if (w !== toolbarSize.width || h !== toolbarSize.height) setToolbarSize({ width: w, height: h });
          }}
          style={[styles.controlsStack, compactToolbar && styles.controlsCompact, { top: controlsTopOffset }]}
        >
          {/* Group 1: Map Layers & Offline Mode */}
          <View style={styles.controlGroup}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={layerType === 'satellite' ? 'Chuyển sang bản đồ đường phố' : 'Chuyển lớp bản đồ vệ tinh'}
              accessibilityState={{ selected: layerType === 'satellite' }}
              onPress={() => changeLayer(layerType === 'streets' ? 'satellite' : 'streets')}
              style={({ pressed }) => [styles.controlBtn, (appearance === 'crew' || appearance === 'operator') && styles.crewControl, pressed && styles.pressed]}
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
              style={({ pressed }) => [styles.controlBtn, (appearance === 'crew' || appearance === 'operator') && styles.crewControl, pressed && styles.pressed]}
            >
              <MaterialIcons
                name="refresh"
                size={18}
                color={loadError || basemapFailed ? colors.warning : colors.neutral}
              />
            </Pressable>
          </View>

          {/* Group 2: Navigation & Orientation */}
          <View style={styles.controlGroup}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Định vị tâm lộ trình"
              onPress={() => webViewRef.current?.injectJavaScript('window.recenter && window.recenter(); true;')}
              style={({ pressed }) => [styles.controlBtn, (appearance === 'crew' || appearance === 'operator') && styles.crewControl, pressed && styles.pressed]}
            >
              <MaterialIcons name="my-location" size={18} color={warmColors.accentText} />
            </Pressable>

            <View style={styles.divider} />

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Đặt lại hướng Bắc"
              onPress={() => webViewRef.current?.injectJavaScript('window.resetNorth && window.resetNorth(); true;')}
              style={({ pressed }) => [styles.controlBtn, (appearance === 'crew' || appearance === 'operator') && styles.crewControl, pressed && styles.pressed]}
            >
              <MaterialIcons name="explore" size={18} color={warmColors.neutral} />
            </Pressable>
          </View>

          {/* Group 3: Zoom In & Zoom Out */}
          <View style={styles.controlGroup}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Phóng to"
              onPress={() => webViewRef.current?.injectJavaScript('window.zoomIn && window.zoomIn(); true;')}
              style={({ pressed }) => [styles.controlBtn, (appearance === 'crew' || appearance === 'operator') && styles.crewControl, pressed && styles.pressed]}
            >
              <MaterialIcons name="add" size={20} color={warmColors.neutral} />
            </Pressable>

            <View style={styles.divider} />

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Thu nhỏ"
              onPress={() => webViewRef.current?.injectJavaScript('window.zoomOut && window.zoomOut(); true;')}
              style={({ pressed }) => [styles.controlBtn, (appearance === 'crew' || appearance === 'operator') && styles.crewControl, pressed && styles.pressed]}
            >
              <MaterialIcons name="remove" size={20} color={warmColors.neutral} />
            </Pressable>
          </View>
        </View>
      )}

      {/* Brand Badge */}
      <View style={styles.brandBadge}>
        <MaterialIcons name="navigation" size={12} color={warmColors.accentText} />
        <Text style={[typography.labelSm, styles.brandBadgeText]}>MapLibre &bull; Ho&agrave;ng Hải GIS</Text>
      </View>
    </View>
  );
  if (!below) return viewport;
  return (
    <View>
      {viewport}
      {interactive && !loadError ? (
        <MapControlsBelow layer={layerType} onLayerChange={changeLayer}
          onRecenter={() => webViewRef.current?.injectJavaScript('window.recenter && window.recenter(); true;')}
          onZoomOut={() => webViewRef.current?.injectJavaScript('window.zoomOut && window.zoomOut(); true;')}
          onZoomIn={() => webViewRef.current?.injectJavaScript('window.zoomIn && window.zoomIn(); true;')}
          basemapError={basemapFailed ? { message: offlineBannerText, onRetry: reloadMap } : undefined}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: warmColors.border,
    position: 'relative',
    minHeight: 220,
  },
  webview: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  inlineViewport: { minHeight: 0 },
  controlsStack: {
    position: 'absolute',
    right: spacing.sm,
    flexDirection: 'column',
    gap: spacing.xs,
    zIndex: 15,
  },
  controlsCompact: {
    flexDirection: 'row-reverse',
    alignItems: 'flex-start',
  },
  controlGroup: {
    backgroundColor: colors.surface,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: warmColors.border,
    flexDirection: 'column',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 4,
  },
  crewControl: { width: 48, height: 48 },
  controlBtn: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  divider: {
    height: 1,
    backgroundColor: warmColors.border,
  },
  pressed: {
    backgroundColor: colors.surfaceAlt,
  },
  brandBadge: {
    position: 'absolute',
    bottom: spacing.xs,
    left: spacing.xs,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: warmColors.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    zIndex: 10,
  },
  brandBadgeText: {
    color: colors.neutral,
    fontSize: 10,
    fontWeight: '600',
  },
  // Offline Schematic Fallback Styles
  retry: { minHeight: 48, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 16, backgroundColor: warmColors.surface },
  retryLabel: { ...typography.labelSm, color: warmColors.accentText },
  unavailable: { ...typography.bodyMd, textAlign: 'center', color: warmColors.secondary, flexShrink: 1 },
  offlineContainer: {
    flex: 1,
    backgroundColor: warmColors.shell,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.md,
  },
  offlineBanner: {
    position: 'absolute',
    left: spacing.sm,
    right: spacing.sm,
    backgroundColor: warmColors.surfaceWarm,
    borderWidth: 1,
    borderColor: colors.warning,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    zIndex: 5,
  },
  bannerWithControls: { right: 48 + spacing.sm * 2 },
  offlineBannerText: { ...typography.labelSm, color: warmColors.attention, flexShrink: 1 },
});
