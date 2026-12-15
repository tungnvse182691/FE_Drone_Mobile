import React from 'react';
import { ImageBackground, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';
import { radius, reporterTerrain, spacing, warmTypography as typography } from '../design-tokens';

export function TerrainHomeHero({ source, testID, header, name, account, date }: {
  source: ImageSourcePropType;
  testID: string;
  header: React.ReactNode;
  name?: string | null;
  account?: string | null;
  date: string;
}) {
  return <ImageBackground source={source} testID={testID} resizeMode="cover" style={styles.hero}>
    <View style={styles.scrim}>
      {header}
      <View style={styles.content}>
        <Text style={[typography.caption, styles.caption]}>{date}</Text>
        <Text accessibilityRole="header" style={[typography.headlineLg, styles.title]}>
          {name ? `Xin chào, ${name}` : 'Trang chủ'}
        </Text>
        {account ? <Text style={[typography.bodyMd, styles.title]}>{account}</Text> : null}
      </View>
    </View>
  </ImageBackground>;
}

const styles = StyleSheet.create({
  hero: { backgroundColor: reporterTerrain.header, borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg,
    overflow: 'hidden', marginBottom: spacing.md },
  scrim: { backgroundColor: reporterTerrain.headerScrim },
  content: { paddingHorizontal: spacing.screenMargin, paddingBottom: spacing.lg, gap: spacing.xs },
  title: { color: reporterTerrain.onHeader },
  caption: { color: reporterTerrain.onHeaderMuted },
});
