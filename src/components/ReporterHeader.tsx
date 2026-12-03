import React from 'react';
import { Image, ImageBackground, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { reporterTerrain, spacing, warmTypography as typography } from '../design-tokens';

// Screen-owned actions are optional; the header does not dispatch API calls.
export function ReporterHeader({ title, onBack, rightAction, variant = 'inner' }: { title: string; onBack?: () => void; rightAction?: React.ReactNode; variant?: 'inner' | 'hero' }) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width / Math.max(fontScale, 1) < 360;
  const hero = variant === 'hero';
  return (
    <ImageBackground source={hero ? undefined : require('../../assets/reporter/terrain-header.png')} resizeMode="cover"
      style={[styles.background, hero && styles.transparent]}>
    <View style={[styles.header, compact && styles.compact]}>
      {onBack ? <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" testID="reporter-header-back" onPress={onBack} style={styles.backButton}>
        <MaterialIcons name="arrow-back" size={24} color={reporterTerrain.onHeader} />
      </Pressable> : null}
      <Image source={require('../../assets/logo_hoanghai_icon.png')} style={[styles.logo, compact && styles.smallLogo]}
        resizeMode="contain" accessibilityLabel="Logo Bê tông Hoàng Hải" />
      <View style={styles.textBlock}>
        <Text style={[typography.labelSm, styles.brand]}>BÊ TÔNG HOÀNG HẢI</Text>
        {!hero ? <Text accessibilityRole="header" style={[typography.titleLg, styles.title]}>{title}</Text> : null}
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
  logo: { width: 56, height: 56, flexShrink: 0 },
  smallLogo: { width: 40, height: 40 },
  textBlock: { flex: 1, minWidth: 0, gap: spacing.xs },
  brand: { color: reporterTerrain.onHeaderMuted },
  title: { color: reporterTerrain.onHeader },
});
