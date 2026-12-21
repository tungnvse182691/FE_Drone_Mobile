import React from 'react';
import { Image, StyleSheet, View, useColorScheme, type ImageSourcePropType } from 'react-native';
import { radius, reporterTerrain, spacing, warmTypography } from '../design-tokens';

export function OverviewRoadImage({ source, showDrone = false, testID }: {
  source: ImageSourcePropType;
  showDrone?: boolean;
  testID?: string;
}) {
  const dark = useColorScheme?.() === 'dark';
  const art = <Image source={source} resizeMode="cover" style={styles.road} accessible={false} />;
  return <View testID={testID} pointerEvents="none" importantForAccessibility="no-hide-descendants"
    style={StyleSheet.absoluteFill}>
    {showDrone ? <View style={styles.droneFrame}>{art}</View> : art}
    <View style={[styles.scrim, dark && styles.darkScrim]} />
  </View>;
}

const styles = StyleSheet.create({
  road: { width: '100%', height: '100%' },
  // Enlarge from the lower right so the aircraft sits above the inset panel.
  droneFrame: { position: 'absolute', right: 0, bottom: 0, width: '128%', minHeight: '100%', aspectRatio: 1024 / 683 },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(28,20,14,0.25)' },
  darkScrim: { backgroundColor: 'rgba(28,20,14,0.36)' },
});

export const homeOverviewStyles = StyleSheet.create({
  card: { padding: 0, borderBottomLeftRadius: 22, borderBottomRightRadius: 22, overflow: 'hidden' },
  body: { backgroundColor: reporterTerrain.header, padding: spacing.sm },
  heading: { paddingTop: spacing.sm, paddingHorizontal: spacing.sm, paddingBottom: 24, gap: spacing.xs },
  title: { ...warmTypography.headlineLg, color: reporterTerrain.onHeader },
  description: { ...warmTypography.bodyLg, color: reporterTerrain.onHeader },
  metric: { color: '#FFDFB2', fontFamily: 'Roboto-Bold', fontSize: 32, lineHeight: 38, fontVariant: ['tabular-nums'] },
  progressTrack: { height: 9, width: '55%', marginTop: spacing.xs, borderRadius: radius.full, borderWidth: 1,
    borderColor: 'rgba(255,240,221,0.42)', backgroundColor: 'rgba(255,240,221,0.24)', overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: radius.full, backgroundColor: '#FFDFB2' },
  panel: { padding: spacing.xs, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,249,240,0.48)',
    backgroundColor: 'rgba(255,240,221,0.88)', overflow: 'hidden' },
  darkPanel: { backgroundColor: 'rgba(244,222,192,0.88)' },
  stats: { flexDirection: 'row' },
  statCell: { flex: 1, minWidth: 0, minHeight: 48, alignItems: 'center', justifyContent: 'center', padding: spacing.xs },
  statDivider: { borderLeftWidth: 1, borderLeftColor: 'rgba(91,58,35,0.20)' },
  statSelected: { backgroundColor: 'rgba(184,60,8,0.09)' },
  statMetric: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: spacing.xs },
  statCount: { ...warmTypography.titleMd, color: '#21160F', fontVariant: ['tabular-nums'] },
  statLabel: { ...warmTypography.caption, color: '#4D453E', textAlign: 'center' },
});
