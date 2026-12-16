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
import { hasUsableCoordinate } from '../../types/position';

const inlinePadding = { top: 24, bottom: 24, left: 24, right: 24 };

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
  capture?: { hasPrimaryPhoto: boolean; readOnly: boolean };
}

/**
 * Reporter-only map wrapper:
 * Displays the report pin and GPS accuracy without exposing project routes.
 * The capture form opens the map only after the primary photo has a GPS fix.
 */
export function ReporterLocationMap({ coords, height = 180, capture }: ReporterLocationMapProps) {
  const hasCoords = !!coords && hasUsableCoordinate(coords.latitude, coords.longitude);
  const showMap = !capture || (capture.hasPrimaryPhoto && hasCoords);
  const mapProps = useMemo(() => showMap ? buildReporterMapProps(coords) : null, [coords, showMap]);
  const MapComponent = useMemo(() => showMap ? resolveMapComponent() : null, [showMap]);
  const withinLimit = hasCoords && isValidCaptureAccuracy(coords?.accuracyMeters);
  if (capture) {
    const accuracy = coords?.accuracyMeters;
    const hasAccuracy = typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy >= 0;
    const maximum = `Sai số tối đa ${REPORTER_GPS_ACCURACY_MAX_METERS} m.`;
    const retakeHint = capture.readOnly ? '' : ' Xóa ảnh chính rồi chụp lại.';
    const title = !capture.hasPrimaryPhoto ? 'Chưa có tọa độ GPS' : withinLimit ? 'GPS đạt' : 'GPS chưa đạt';
    let detail: string;
    if (!capture.hasPrimaryPhoto) {
      detail = capture.readOnly ? maximum : `Chụp ảnh chính để ghim vị trí.\n${maximum}`;
    } else if (!hasCoords) {
      detail = `Ảnh chính chưa có tọa độ GPS. ${maximum}${retakeHint}`;
    } else if (!hasAccuracy) {
      detail = `Chưa có sai số GPS hợp lệ. ${maximum}${retakeHint}`;
    } else if (withinLimit) {
      detail = `Sai số khoảng ${Math.round(accuracy)} m.`;
    } else {
      detail = `Sai số khoảng ${Math.ceil(accuracy)} m, vượt mức ${REPORTER_GPS_ACCURACY_MAX_METERS} m.${retakeHint}`;
    }
    const accent = !capture.hasPrimaryPhoto ? colors.secondary : withinLimit ? colors.positive : colors.attention;
    const circles = mapProps && hasAccuracy && accuracy > 0
      ? mapProps.circles.map(circle => withinLimit ? circle : { ...circle, color: '#9a4106' })
      : [];
    return React.createElement(
      View,
      { style: styles.captureContent },
      React.createElement(
        View,
        { style: [styles.captureStatus, capture.hasPrimaryPhoto && (withinLimit ? styles.captureOk : styles.captureWarn)] },
        React.createElement(MaterialIcons, {
          name: !capture.hasPrimaryPhoto ? 'location-searching' : withinLimit ? 'check-circle-outline' : 'warning-amber',
          size: 24,
          color: accent,
          accessible: false,
        }),
        React.createElement(
          View,
          { style: styles.captureStatusText, accessibilityLiveRegion: 'polite' },
          React.createElement(Text, { style: [typography.labelLg, { color: accent }], testID: 'reporter-map-accuracy-status' }, title),
          React.createElement(Text, { style: [typography.bodyMd, styles.captureDetail] }, detail),
        ),
      ),
      mapProps ? React.createElement(
        View,
        { testID: 'reporter-location-map' },
        MapComponent ? React.createElement(MapComponent, {
          ...mapProps,
          circles,
          interactive: true,
          controlsPlacement: 'below',
          style: { height },
          fitPadding: inlinePadding,
          fallbackSummary: 'Tọa độ trên ảnh chính vẫn được giữ.',
          offlineBannerText: 'Chưa tải được nền bản đồ.',
        }) : React.createElement(View, { style: styles.mapUnavailable },
          React.createElement(Text, { style: [typography.bodyMd, styles.captureDetail] },
            'Chưa mở được bản đồ. Tọa độ trên ảnh chính vẫn được giữ.'),
        ),
      ) : null,
    );
  }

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
      MapComponent && mapProps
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
  captureContent: { gap: spacing.sm },
  captureStatus: {
    flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.sm,
    borderRadius: radius.lg, backgroundColor: colors.surfaceAlt,
  },
  captureOk: { backgroundColor: 'rgba(34, 197, 94, 0.13)' },
  captureWarn: { backgroundColor: 'rgba(245, 158, 11, 0.13)' },
  captureStatusText: { flex: 1, minWidth: 0, gap: spacing.xs },
  captureDetail: { color: colors.neutral },
  mapUnavailable: { padding: spacing.md, backgroundColor: colors.surfaceAlt, borderRadius: radius.lg },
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
