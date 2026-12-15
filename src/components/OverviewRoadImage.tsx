import { Image, StyleSheet, View, type ImageSourcePropType } from 'react-native';

export function OverviewRoadImage({ source, compact = false, testID }: {
  source: ImageSourcePropType;
  compact?: boolean;
  testID?: string;
}) {
  return <View testID={testID} pointerEvents="none" importantForAccessibility="no-hide-descendants"
    style={[styles.crop, compact && styles.compact]}>
    <Image source={source} resizeMode="cover" style={styles.road} accessible={false} />
  </View>;
}

const styles = StyleSheet.create({
  crop: { position: 'absolute', right: 0, top: 0, bottom: 0, width: '48%', overflow: 'hidden' },
  compact: { width: '33%' },
  road: { width: '100%', height: '100%', opacity: 0.84 },
});
