import React from 'react';
import { StyleSheet, View } from 'react-native';
import { warmColors as colors } from '../../design-tokens';

export function OperatorTaskSkeleton() {
  return <View accessibilityRole="progressbar" accessibilityLabel="Đang tải nhiệm vụ" style={styles.skeletonGroup}>
    {[0, 1].map(key => <View key={key} style={styles.skeletonCard}>
      <View style={styles.skeletonTitle} /><View style={styles.skeletonLine} />
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  skeletonGroup: { gap: 12 },
  skeletonCard: { borderRadius: 12, padding: 16, gap: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  skeletonTitle: { width: '70%', height: 24, borderRadius: 4, backgroundColor: colors.border },
  skeletonLine: { width: '45%', height: 18, borderRadius: 4, backgroundColor: colors.border },
});
