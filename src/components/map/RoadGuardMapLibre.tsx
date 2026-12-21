import { MapControlsBelow, type MapLayer } from './MapControlsBelow';
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { View, StyleSheet, Text, Pressable, StyleProp, ViewStyle } from 'react-native';
import { WebView } from 'react-native-webview';
import { mapMarkers, mapCoordinate, mapScriptJson, mapBridge, mapDocument } from './mapWebViewSafety';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, warmColors, radius, spacing, typography } from '../../design-tokens';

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
  /** Limit camera framing to the selected route; markers remain at their real coordinates. */
  fitTo?: 'all' | 'route';
  onMarkerPress?: (markerId: string) => void;
  style?: StyleProp<ViewStyle>;
  interactive?: boolean;
  offlineBannerText?: string;
  controlsPlacement?: 'overlay' | 'below';
  controlsTopOffset?: number;
  controlsBottomOffset?: number;
  fitPadding?: { top?: number; bottom?: number; left?: number; right?: number };
  appearance?: 'default' | 'crew' | 'operator';
}

export function RoadGuardMapLibre({
  center = [106.5722, 10.7411],
  zoom = 15,
  markers = [],
  routeCoordinates = [],
  fitTo = 'all',
  onMarkerPress,
  style,
  interactive = true,
  offlineBannerText = 'Chưa thể mở bản đồ. Hãy thử tải lại.',
  controlsPlacement = 'overlay',
  controlsTopOffset = spacing.sm,
  controlsBottomOffset = 0,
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
  const below = interactive && controlsPlacement === 'below';
  const changeLayer = (next: MapLayer) => {
    if (next === layerType) return;
    setLayerType(next);
    setBasemapFailed(false);
    webViewRef.current?.injectJavaScript(`window.setLayerType && window.setLayerType('${next}'); true;`);
  };
  const compactToolbar = !below && interactive && controlsBottomOffset > 0 && containerHeight > 0 &&
    (containerHeight - controlsTopOffset - controlsBottomOffset - spacing.sm) < (appearance === 'crew' ? 316 : 256);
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

  const validMarkers=mapMarkers(markers);
  // Generate HTML for MapLibre GL JS (Official WebGL Engine)
  const mapHtml = useMemo(() => {
    const markersJson = mapScriptJson(validMarkers);
    const routeJson = mapScriptJson(Array.isArray(routeCoordinates)?routeCoordinates.filter(mapCoordinate):[]);
    const centerLng = mapCoordinate(center)?center[0]:106.5722;
    const centerLat = mapCoordinate(center)?center[1]:10.7411;

    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https://unpkg.com; style-src 'unsafe-inline' https://unpkg.com; img-src https://mt1.google.com data: blob:; connect-src https://mt1.google.com; worker-src blob:; font-src 'none'; base-uri 'none'; form-action 'none';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css" />
  <script src="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
  <style>
    html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: #F8F9FA; font-family: -apple-system, Roboto, sans-serif; }
    .custom-defect-container {
      cursor: pointer;
      display: flex;
      flex-direction: column;
      align-items: center;
    }
    .custom-defect-pin {
      width: 36px;
      height: 36px;
      background: #E5484D;
      border: 2.5px solid #FFFFFF;
      border-radius: 50% 50% 50% 0;
      transform: rotate(-45deg);
      box-shadow: 0 4px 10px rgba(0,0,0,0.35);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .custom-defect-icon {
      transform: rotate(45deg);
      font-size: 16px;
      line-height: 1;
    }
    .custom-defect-label {
      margin-top: 4px;
      background: rgba(26, 29, 32, 0.9);
      color: #FFFFFF;
      font-size: 10px;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 6px;
      box-shadow: 0 2px 6px rgba(0,0,0,0.25);
      white-space: nowrap;
    }
    .custom-vehicle-container {
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      position: relative;
      width: 40px;
      height: 40px;
    }
    .vehicle-puck {
      width: 22px;
      height: 22px;
      background: #1A73E8;
      border: 3px solid #FFFFFF;
      border-radius: 50%;
      box-shadow: 0 2px 8px rgba(0,0,0,0.4);
      z-index: 2;
    }
    .vehicle-pulse {
      position: absolute;
      width: ${appearance === 'crew' ? 48 : 38}px;
      height: ${appearance === 'crew' ? 48 : 38}px;
      border-radius: 50%;
      background: rgba(26, 115, 232, 0.35);
      animation: pulse 1.8s infinite ease-out;
      z-index: 1;
    }
    @keyframes pulse {
      0% { transform: scale(0.6); opacity: 1; }
      100% { transform: scale(1.4); opacity: 0; }
    }
    .maplibregl-popup-content {
      border-radius: 12px;
      padding: 10px;
      border: 1px solid #E2E5E9;
      box-shadow: 0 4px 12px rgba(0,0,0,0.15);
    }
    .popup-title {
      font-weight: 700;
      color: #1A1D20;
      font-size: 13px;
      margin-bottom: 2px;
    }
    .popup-sub {
      color: #555F71;
      font-size: 11px;
    }
    .popup-btn {
      display: inline-block;
      margin-top: 6px;
      padding: 5px 12px;
      background: #C9A227;
      color: #fff;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    try {
      // Combined raster style so toggling streets/satellite preserves zoom, pan, route and markers.
      var combinedStyle = {
        version: 8,
        sources: {
          'google-streets': {
            type: 'raster',
            tiles: ['https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}'],
            tileSize: 256,
            attribution: '&copy; Google Maps &mdash; Ho&agrave;ng Hải GIS'
          },
          'google-satellite': {
            type: 'raster',
            tiles: ['https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}'],
            tileSize: 256,
            attribution: '&copy; Google Satellite &mdash; Ho&agrave;ng Hải GIS'
          }
        },
        layers: [
          {
            id: 'google-streets-layer',
            type: 'raster',
            source: 'google-streets',
            layout: { visibility: 'visible' },
            minzoom: 0,
            maxzoom: 20
          },
          {
            id: 'google-satellite-layer',
            type: 'raster',
            source: 'google-satellite',
            layout: { visibility: 'none' },
            minzoom: 0,
            maxzoom: 20
          }
        ]
      };

      var map = new maplibregl.Map({
        container: 'map',
        style: combinedStyle,
        center: [${centerLng}, ${centerLat}],
        zoom: ${Number.isFinite(zoom)?Math.max(0,Math.min(22,zoom)):15},
        interactive: ${interactive===true},
        attributionControl: false,
        pitch: 35
      });

      var rasterSource = 'google-streets';
      var rasterFailed = false;
      var rasterLoaded = false;
      var failureReported = false;
      var currentPadding = ${mapScriptJson(initialPaddingRef.current)};

      // Raster loads independently of the task route and markers.
      map.on('movestart', function() {
        rasterFailed = false;
        rasterLoaded = false;
      });
      map.on('error', function(event) {
        if (event.sourceId === rasterSource && event.tile) rasterFailed = true;
      });
      map.on('sourcedata', function(event) {
        if (event.sourceId === rasterSource && event.tile) rasterLoaded = true;
      });
      map.on('idle', function() {
        var failed = rasterFailed && !rasterLoaded;
        if ((!failed && !rasterLoaded) || failed === failureReported) return;
        failureReported = failed;
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: failed ? 'BASEMAP_FAILED' : 'BASEMAP_RECOVERED' }));
        }
      });

      window.setLayerType = function(nextLayer) {
        var isSat = nextLayer === 'satellite';
        rasterSource = isSat ? 'google-satellite' : 'google-streets';
        rasterFailed = false;
        rasterLoaded = false;
        failureReported = false;
        if (window.mapInstance && window.mapInstance.isStyleLoaded && window.mapInstance.isStyleLoaded()) {
          window.mapInstance.setLayoutProperty('google-streets-layer', 'visibility', isSat ? 'none' : 'visible');
          window.mapInstance.setLayoutProperty('google-satellite-layer', 'visibility', isSat ? 'visible' : 'none');
        }
      };

      var markers = ${markersJson};
      var route = ${routeJson};
      var frameMarkers = ${fitTo === 'route'} && route.length > 1 ? [] : markers;

      map.on('load', function() {
        // Draw Navigation Route Line
        if (route && route.length > 1) {
          map.addSource('route-source', {
            type: 'geojson',
            data: {
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'LineString',
                coordinates: route
              }
            }
          });

          // Route casing (dark gold outline)
          map.addLayer({
            id: 'route-casing',
            type: 'line',
            source: 'route-source',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-color': '${appearance === 'operator' ? warmColors.primaryDark : '#8C6D1F'}', 'line-width': 8, 'line-opacity': 0.6 }
          });

          // Route core (vibrant primary gold)
          map.addLayer({
            id: 'route-line',
            type: 'line',
            source: 'route-source',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-color': '${appearance === 'operator' ? warmColors.primary : '#C9A227'}', 'line-width': 5, 'line-opacity': 1.0 }
          });
        }

        // Add Google-style 3D Markers
        markers.forEach(function(m) {
          var container = document.createElement('div');
          
          function node(tag,cls,text) {
            var el=document.createElement(tag);el.className=cls;
            if(text!=null)el.textContent=text;return el;
          }
          if (m.type === 'vehicle') {
            container.className='custom-vehicle-container';
            container.appendChild(node('div','vehicle-pulse'));
            container.appendChild(node('div','vehicle-puck'));
          } else {
            container.className='custom-defect-container';
            var pin=node('div','custom-defect-pin');
            if(m.type==='survey')pin.style.background='${appearance === 'operator' ? warmColors.primary : '#C9A227'}';
            pin.appendChild(node('div','custom-defect-icon',m.type==='survey'?'↗':'!'));
            container.appendChild(pin);
            container.appendChild(node('div','custom-defect-label',m.label||m.title||'Vị trí lỗi'));
          }
          var popupContent=node('div','popup');
          popupContent.appendChild(node('div','popup-title',m.title));
          if(m.subtitle)popupContent.appendChild(node('div','popup-sub',m.subtitle));
          var button=node('button','popup-btn','Xem chi tiết');button.type='button';
          button.addEventListener('click',function(){
            if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(JSON.stringify({type:'MARKER_CLICK',id:m.id}));
          });
          if (${typeof onMarkerPress === 'function'}) popupContent.appendChild(button);
          var popup=new maplibregl.Popup({offset:25,closeButton:false}).setDOMContent(popupContent);

          new maplibregl.Marker({ element: container, anchor: m.type === 'vehicle' ? 'center' : 'bottom' })
            .setLngLat(m.coordinate)
            .setPopup(popup)
            .addTo(map);
        });

        // Frame the selected content without moving any source coordinate.
        if (frameMarkers.length > 0 || route.length > 1) {
          var bounds = new maplibregl.LngLatBounds();
          frameMarkers.forEach(function(m) { bounds.extend(m.coordinate); });
          if (route && route.length > 0) {
            route.forEach(function(c) { bounds.extend(c); });
          }
          map.fitBounds(bounds, {
            padding: currentPadding,
            maxZoom: 16.5,
            duration: 800
          });
        }
      });

      window.mapInstance = map;
      window.setFitPadding = function(top, bottom, left, right) {
        var changed = currentPadding.top !== top || currentPadding.bottom !== bottom || currentPadding.left !== left || currentPadding.right !== right;
        currentPadding = { top: top, bottom: bottom, left: left, right: right };
        if (changed && window.mapInstance && window.mapInstance.isStyleLoaded && window.mapInstance.isStyleLoaded()) {
          window.recenter();
        }
      };
      window.zoomIn = function() {
        if (window.mapInstance) window.mapInstance.zoomIn({ duration: 250 });
      };
      window.zoomOut = function() {
        if (window.mapInstance) window.mapInstance.zoomOut({ duration: 250 });
      };
      window.resetNorth = function() {
        if (window.mapInstance) window.mapInstance.resetNorthPitch({ duration: 350 });
      };
      window.recenter = function() {
        if (!window.mapInstance) return;
        if (frameMarkers.length > 0 || route.length > 1) {
          var bounds = new maplibregl.LngLatBounds();
          frameMarkers.forEach(function(m) { bounds.extend(m.coordinate); });
          if (route && route.length > 0) {
            route.forEach(function(c) { bounds.extend(c); });
          }
          window.mapInstance.fitBounds(bounds, {
            padding: currentPadding,
            maxZoom: 16.5,
            duration: 700
          });
        } else {
          window.mapInstance.flyTo({ center: [${centerLng}, ${centerLat}], zoom: ${Number.isFinite(zoom)?Math.max(0,Math.min(22,zoom)):15}, pitch: 35, duration: 700 });
        }
      };
    } catch (e) {
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'ERROR' }));
      }
    }
  </script>
</body>
</html>
    `;
  }, [center, zoom, markers, routeCoordinates, interactive, onMarkerPress, fitTo, appearance]);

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
      <MaterialIcons name="cloud-off" size={24} color={colors.neutral} />
      <Text style={typography.labelSm}>{offlineBannerText}</Text>
      {below ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Thử tải lại bản đồ" onPress={reloadMap} style={styles.retry}>
          <Text style={typography.labelLg}>Thử lại</Text>
        </Pressable>
      ) : null}
    </View>
  );

  const viewport = (
    <View
      style={[styles.container, style]}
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
      {interactive && !below && (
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
              accessibilityLabel="Chuyển lớp bản đồ vệ tinh"
              onPress={() => changeLayer(layerType === 'streets' ? 'satellite' : 'streets')}
              style={({ pressed }) => [styles.controlBtn, (appearance === 'crew' || appearance === 'operator') && styles.crewControl, pressed && styles.pressed]}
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
              <MaterialIcons name="my-location" size={18} color={appearance === 'operator' ? warmColors.primary : colors.primary} />
            </Pressable>

            <View style={styles.divider} />

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Đặt lại hướng Bắc"
              onPress={() => webViewRef.current?.injectJavaScript('window.resetNorth && window.resetNorth(); true;')}
              style={({ pressed }) => [styles.controlBtn, (appearance === 'crew' || appearance === 'operator') && styles.crewControl, pressed && styles.pressed]}
            >
              <MaterialIcons name="explore" size={18} color={colors.neutral} />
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
              <MaterialIcons name="add" size={20} color={colors.neutral} />
            </Pressable>

            <View style={styles.divider} />

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Thu nhỏ"
              onPress={() => webViewRef.current?.injectJavaScript('window.zoomOut && window.zoomOut(); true;')}
              style={({ pressed }) => [styles.controlBtn, (appearance === 'crew' || appearance === 'operator') && styles.crewControl, pressed && styles.pressed]}
            >
              <MaterialIcons name="remove" size={20} color={colors.neutral} />
            </Pressable>
          </View>
        </View>
      )}

      {/* Brand Badge */}
      <View style={styles.brandBadge}>
        <MaterialIcons name="navigation" size={12} color={appearance === 'operator' ? warmColors.primary : colors.primary} />
        <Text style={[typography.labelSm, styles.brandBadgeText]}>MapLibre &bull; Ho&agrave;ng Hải GIS</Text>
      </View>
    </View>
  );
  if (!below || loadError) return viewport;
  return (
    <View>
      {viewport}
      <MapControlsBelow layer={layerType} onLayerChange={changeLayer}
        onRecenter={() => webViewRef.current?.injectJavaScript('window.recenter && window.recenter(); true;')}
        onZoomOut={() => webViewRef.current?.injectJavaScript('window.zoomOut && window.zoomOut(); true;')}
        onZoomIn={() => webViewRef.current?.injectJavaScript('window.zoomIn && window.zoomIn(); true;')}
        basemapError={basemapFailed ? { message: offlineBannerText, onRetry: reloadMap } : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  retry: { minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.md },
  container: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    position: 'relative',
    minHeight: 220,
  },
  webview: {
    flex: 1,
    backgroundColor: 'transparent',
  },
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
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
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
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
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
    borderColor: colors.border,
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
  offlineContainer: {
    flex: 1,
    backgroundColor: '#EEF2F6',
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
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    zIndex: 5,
  },
  bannerWithControls: { right: 48 + spacing.sm * 2 },
  offlineBannerText: { ...typography.labelSm, color: colors.primaryDark, flexShrink: 1 },
});
