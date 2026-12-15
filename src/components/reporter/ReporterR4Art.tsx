import React from 'react';
import { Image, StyleSheet, useColorScheme, useWindowDimensions } from 'react-native';

const images = {
  overview: {
    light: require('../../../assets/reporter/r4-overview-light.png'),
    dark: require('../../../assets/reporter/r4-overview-dark.png'),
  },
  profile: {
    light: require('../../../assets/reporter/r4-profile-light.png'),
    dark: require('../../../assets/reporter/r4-profile-dark.png'),
  },
};

export function ReporterOverviewArt() {
  const theme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const { width, fontScale } = useWindowDimensions();
  if (width / fontScale < 330) return null;
  return <Image accessible={false} pointerEvents="none" source={images.overview[theme]} style={styles.overview} resizeMode="contain" />;
}

export function ReporterProfileArt() {
  const theme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return <Image accessible={false} pointerEvents="none" source={images.profile[theme]} style={styles.profile} resizeMode="cover" />;
}

const styles = StyleSheet.create({
  overview: { position: 'absolute', bottom: 0, right: 0, width: '51%', height: 98 },
  profile: { width: '100%', height: 106 },
});
