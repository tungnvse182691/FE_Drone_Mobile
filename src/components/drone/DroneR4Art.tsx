import React from 'react';
import { Image, StyleSheet, View, useColorScheme } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { warmColors as colors } from '../../design-tokens';

export function DroneOverviewArt() {
  const dark = useColorScheme() === 'dark';
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.overview}>
      <Image
        source={dark ? require('../../../assets/drone/r4-overview-dark.png') : require('../../../assets/drone/r4-overview-light.png')}
        resizeMode="contain"
        style={styles.image}
      />
    </View>
  );
}

export function DroneProfileCover() {
  const dark = useColorScheme() === 'dark';
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.cover}>
      <Image
        source={dark ? require('../../../assets/drone/r4-profile-dark.png') : require('../../../assets/drone/r4-profile-light.png')}
        resizeMode="cover"
        style={styles.image}
      />
    </View>
  );
}

export function DroneMissionArt({ needsCoverage }: { needsCoverage: boolean }) {
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.thumbnail}>
      <View style={styles.drone}>
        <View style={styles.motor} />
        <View style={[styles.motor, styles.right]} />
        <View style={styles.droneBar} />
        <View style={styles.droneBody} />
        <View style={[styles.skid, styles.leftSkid]} />
        <View style={[styles.skid, styles.rightSkid]} />
      </View>
      <View style={styles.thumbnailBadge}>
        <MaterialIcons name={needsCoverage ? 'warning-amber' : 'map'} size={15} color={colors.accentText} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overview: { position: 'absolute', right: 0, bottom: 0, width: '51%', aspectRatio: 210 / 116 },
  cover: { height: 106, overflow: 'hidden', backgroundColor: colors.hero },
  image: { height: '100%', width: '100%' },
  thumbnail: { width: 72, height: 78, borderRadius: 15, backgroundColor: colors.shell, alignItems: 'center', justifyContent: 'center' },
  thumbnailBadge: { position: 'absolute', right: -1, bottom: -1, width: 27, height: 27, borderRadius: 10,
    borderWidth: 3, borderColor: colors.surface, backgroundColor: colors.shell, alignItems: 'center', justifyContent: 'center' },
  drone: { width: 22, height: 20 },
  motor: { position: 'absolute', top: 3, left: 1, width: 7, height: 2, borderRadius: 1, backgroundColor: colors.accentText },
  right: { left: undefined, right: 1 },
  droneBar: { position: 'absolute', top: 6, left: 3, right: 3, height: 2, borderRadius: 1, backgroundColor: colors.accentText },
  droneBody: { position: 'absolute', top: 7, left: 7, right: 7, height: 5, borderRadius: 3, backgroundColor: colors.accentText },
  skid: { position: 'absolute', top: 11, height: 5, width: 2, borderRadius: 1, backgroundColor: colors.accentText },
  leftSkid: { left: 6, transform: [{ rotate: '35deg' }] },
  rightSkid: { right: 6, transform: [{ rotate: '-35deg' }] },
});
