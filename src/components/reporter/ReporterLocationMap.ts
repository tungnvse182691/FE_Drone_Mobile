import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { RoadGuardMapProps } from '../map/RoadGuardMapLibre';
import {
  buildReporterMapProps,
  isValidCaptureAccuracy,
  REPORTER_GPS_ACCURACY_MAX_METERS,
} from '../../api/reporterR4Api';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../design-tokens';

function resolveMapComponent(): React.ComponentType<RoadGuardMapProps> | null {
  try {
    // Static require string so Metro bundles RoadGuardMapLibre (.tsx / .web.tsx) cleanly,
    // while Node screen-test harnesses without .tsx stubs degrade gracefully.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('../map/RoadGuardMapLibre') as { RoadGuardMapLibre?: React.ComponentType<RoadGuardMapProps> };
    return mod?.RoadGuardMapLibre ?? null;
  } catch {
    return null;
  }
}

export interface ReporterLocationMapProps {
  coords: {
    latitude: number;
    longitude: number;
    accuracyMeters: number | null;
  } | null;
  height?: number;
}

/**
 * Reporter-only map wrapper:
 * - Always renders RoadGuardMapLibre with appearance="reporter"
 * - Shows ONLY user/primary-photo pin and accuracy circle (0–60 m)
 * - NEVER accepts or passes routeCoordinates or edgeLines (project routes forbidden for Reporter)
 */
export function ReporterLocationMap({ coords, height = 180 }: ReporterLocationMapProps) {
  const mapProps = useMemo(() => buildReporterMapProps(coords), [coords]);
  const MapComponent = useMemo(() => resolveMapComponent(), []);
  const hasCoords = Boolean(coords && Number.isFinite(coords.latitude) && Number.isFinite(coords.longitude));
  const withinLimit = hasCoords && isValidCaptureAccuracy(coords?.accuracyMeters);
  const accuracyText = !hasCoords
    ? 'Chưa có tọa độ GPS — chụp ảnh chính để ghim vị trí hiện trường.'
    : coords?.accuracyMeters === null
      ? 'Chưa có bán kính sai số GPS.'
      : withinLimit
        ? `Sai số ±${Math.round(coords!.accuracyMeters!)} m (đạt chuẩn ≤ ${REPORTER_GPS_ACCURACY_MAX_METERS} m)`
        : `Sai số ±${Math.round(coords!.accuracyMeters!)} m (vượt ngưỡng ${REPORTER_GPS_ACCURACY_MAX_METERS} m — nên chụp lại nơi thoáng)`;

  const fallbackSummary = hasCoords
    ? `Tọa độ: ${coords!.latitude.toFixed(6)}, ${coords!.longitude.toFixed(6)} · ${accuracyText}`
    : accuracyText;

  return React.createElement(
    View,
    { style: styles.wrapper, testID: 'reporter-location-map' },
    React.createElement(
      View,
      { style: [styles.mapBox, { height }] },
      MapComponent
        ? React.createElement(MapComponent, {
            appearance: mapProps.appearance,
            center: mapProps.center,
            zoom: mapProps.zoom,
            markers: mapProps.markers,
            circles: mapProps.circles,
            interactive: true,
            // Leave the full pin and its label to the left of the three pairs of controls.
            fitPadding: height < 335 ? { top: 68, bottom: 24, left: 16, right: 176 } : undefined,
            fallbackSummary,
            offlineBannerText: 'Chưa tải được nền bản đồ. Tọa độ vẫn được giữ.',
          })
        : React.createElement(
            View,
            { style: styles.fallbackBox },
            React.createElement(Text, { style: [typography.caption, styles.legendText] }, fallbackSummary),
          ),
    ),
    React.createElement(
      View,
      { style: styles.legendRow },
      React.createElement(MaterialIcons, {
        name: !hasCoords ? 'location-searching' : withinLimit ? 'gps-fixed' : 'gps-not-fixed',
        size: 16,
        color: !hasCoords ? colors.secondary : withinLimit ? colors.success : colors.error,
      }),
      React.createElement(
        Text,
        {
          testID: 'reporter-map-accuracy-status',
          style: [
            typography.caption,
            styles.legendText,
            hasCoords && !withinLimit ? styles.legendError : null,
          ],
        },
        accuracyText,
      ),
    ),
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  mapBox: {
    width: '100%',
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt,
  },
  fallbackBox: {
    flex: 1,
    padding: spacing.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  legendText: {
    color: colors.secondary,
    flex: 1,
  },
  legendError: {
    color: colors.error,
  },
});
