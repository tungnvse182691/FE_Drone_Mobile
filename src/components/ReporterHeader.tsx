import React from 'react';
import { Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { crewCompact, radius, reporterTerrain, spacing, warmColors, warmTypography as typography } from '../design-tokens';
import { crewAdaptiveLayout } from './crew/crewAdaptiveLayout';

// Screen-owned actions are optional; the header does not dispatch API calls.
export function ReporterHeader({ title, subtitle, onBack, rightAction, variant = 'inner' }: { title: string; subtitle?: string; onBack?: () => void; rightAction?: React.ReactNode; variant?: 'inner' | 'hero' }) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width / Math.max(fontScale, 1) < 360;
  const compactLogo = crewAdaptiveLayout(width, fontScale).compact;
  const hero = variant === 'hero' && subtitle === undefined;
  return (
    <View style={[styles.header, compact && styles.compact, hero && styles.terrain]}>
      {onBack ? <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" testID="reporter-header-back" onPress={onBack} style={styles.backButton}>
        <MaterialIcons name="arrow-back" size={24} color={warmColors.neutral} />
      </Pressable> : null}
      {subtitle === undefined && <View testID="reporter-logo-backing" style={[styles.logoBacking, compactLogo && styles.smallLogoBacking]}>
        <Image source={require('../../assets/logo_hoanghai_icon.png')} style={styles.logo}
          resizeMode="contain" accessibilityLabel="Logo Bê tông Hoàng Hải" />
      </View>}
      <View style={styles.textBlock}>
        {subtitle === undefined && <Text style={[typography.labelSm, styles.brand, hero && styles.terrainText]}>BÊ TÔNG HOÀNG HẢI</Text>}
        {!hero ? <Text accessibilityRole="header" style={[subtitle === undefined ? typography.titleLg : typography.headlineLg, styles.title]}>{title}</Text> : null}
        {!!subtitle && <Text style={[typography.subtitle, styles.brand]}>{subtitle}</Text>}
      </View>
      {rightAction}
    </View>

  );
}

const styles = StyleSheet.create({

  header: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm + spacing.xs,
    minHeight: 78, backgroundColor: warmColors.background,
    paddingHorizontal: spacing.screenMargin, paddingTop: 16, paddingBottom: 14,
  },
  compact: { gap: spacing.sm },
  terrain: { backgroundColor: 'transparent' },
  terrainText: { color: reporterTerrain.onHeader },
  backButton: { width: 48, borderRadius: 24, backgroundColor: warmColors.surface, minHeight: 48, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  logoBacking: { width: 44, height: 44, padding: 3, borderRadius: radius.lg, backgroundColor: warmColors.shell, flexShrink: 0 },
  smallLogoBacking: { width: crewCompact.logo, height: crewCompact.logo },
  logo: { width: '100%', height: '100%' },
  textBlock: { flex: 1, minWidth: 0, gap: spacing.xs },
  brand: { color: warmColors.muted },
  title: { color: warmColors.neutral },
});
