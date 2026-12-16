import { Image, StyleSheet, View, type ImageSourcePropType } from 'react-native';

export function OverviewRoadImage({ source, compact = false, fullBleed = false, testID }: {
  source: ImageSourcePropType;
  compact?: boolean;
  fullBleed?: boolean;
  testID?: string;
}) {
  const cropStyle = fullBleed ? styles.fullBleed : [styles.crop, compact && styles.compact];
  return <View testID={testID} pointerEvents="none" importantForAccessibility="no-hide-descendants"
    style={cropStyle}>
    <Image source={source} resizeMode="cover" style={[styles.road, !fullBleed && styles.faded]} accessible={false} />
  </View>;
}

const styles = StyleSheet.create({
  crop: { position: 'absolute', right: 0, top: 0, bottom: 0, width: '48%', overflow: 'hidden' },
  compact: { width: '33%' },
  fullBleed: StyleSheet.absoluteFill,
  road: { width: '100%', height: '100%' },
  faded: { opacity: 0.84 },
});
