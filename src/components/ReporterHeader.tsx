import React from 'react';
import { Image, ImageBackground, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { crewCompact, radius, reporterTerrain, spacing, warmColors, warmTypography as typography } from '../design-tokens';
import { crewAdaptiveLayout } from './crew/crewAdaptiveLayout';

// Screen-owned actions are optional; the header does not dispatch API calls.
export function ReporterHeader({ title, subtitle, onBack, rightAction, variant = 'inner' }: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  rightAction?: React.ReactNode;
  variant?: 'inner' | 'hero';
}) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width / Math.max(fontScale, 1) < 360;
  const compactLogo = crewAdaptiveLayout(width, fontScale).compact;
  const hero = variant === 'hero';
  return (
    <ImageBackground source={hero ? undefined : require('../../assets/reporter/terrain-header.png')} resizeMode="cover"
      style={[styles.background, hero && styles.transparent]}>
    <View style={[styles.header, compact && styles.compact]}>
      {onBack ? <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" testID="reporter-header-back" onPress={onBack} style={styles.backButton}>
        <MaterialIcons name="arrow-back" size={24} color={reporterTerrain.onHeader} />
      </Pressable> : null}
      <View testID="reporter-logo-backing" style={[styles.logoBacking, compactLogo && styles.smallLogoBacking]}>
        <Image source={require('../../assets/logo_hoanghai_icon.png')} style={styles.logo}
          resizeMode="contain" accessibilityLabel="Logo Bê tông Hoàng Hải" />
      </View>
      <View style={styles.textBlock}>
        <Text style={[typography.labelSm, styles.brand]}>BÊ TÔNG HOÀNG HẢI</Text>
        {!hero ? <Text accessibilityRole="header" style={[typography.titleLg, styles.title]}>{title}</Text> : null}
        {subtitle ? <Text style={[typography.caption, styles.subtitle]}>{subtitle}</Text> : null}
      </View>
      {rightAction}
    </View>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  background: { backgroundColor: reporterTerrain.header },
  transparent: { backgroundColor: 'transparent' },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm + spacing.xs,
    minHeight: 104,
    paddingHorizontal: spacing.screenMargin, paddingVertical: spacing.md,
  },
  compact: { gap: spacing.sm },
  backButton: { width: 48, minHeight: 48, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  logoBacking: { width: 44, height: 44, padding: 3, borderRadius: radius.lg, backgroundColor: warmColors.shell, flexShrink: 0 },
  smallLogoBacking: { width: crewCompact.logo, height: crewCompact.logo },
  logo: { width: '100%', height: '100%' },
  textBlock: { flex: 1, minWidth: 0, gap: spacing.xs },
  brand: { color: reporterTerrain.onHeaderMuted },
  title: { color: reporterTerrain.onHeader },
  subtitle: { color: reporterTerrain.onHeaderMuted },
});
