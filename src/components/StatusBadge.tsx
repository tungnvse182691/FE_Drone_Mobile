import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { radius, spacing, typography, type RoadGuardTone } from '../design-tokens';
import { useRoadGuardTheme } from '../hooks/useRoadGuardTheme';
import { SyncStatus } from '../types/enums';

interface StatusBadgeProps {
  status: SyncStatus;
}

const statusTone: Record<SyncStatus, RoadGuardTone> = {
  [SyncStatus.LOCAL]: 'neutral',
  [SyncStatus.QUEUED]: 'info',
  [SyncStatus.UPLOADING]: 'info',
  [SyncStatus.SERVER_CONFIRMED]: 'success',
  [SyncStatus.INVALID]: 'danger',
};

const statusLabel: Record<SyncStatus, string> = {
  [SyncStatus.LOCAL]: 'Trên thiết bị',
  [SyncStatus.QUEUED]: 'Trong hàng đợi',
  [SyncStatus.UPLOADING]: 'Đang tải lên',
  [SyncStatus.SERVER_CONFIRMED]: 'Máy chủ đã xác nhận',
  [SyncStatus.INVALID]: 'Không hợp lệ',
};

export function StatusBadge({ status }: StatusBadgeProps) {
  const { tones } = useRoadGuardTheme();
  const { foreground, background } = tones[statusTone[status]];

  return (
    <View style={[styles.badge, { backgroundColor: background }]}>
      <View style={[styles.dot, { backgroundColor: foreground }]} />
      <Text style={[typography.labelSm, { color: foreground }]}>{statusLabel[status]}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: spacing.xs, borderRadius: radius.sm, paddingVertical: 4, paddingHorizontal: 9 },
  dot: { width: 6, height: 6, borderRadius: radius.full },
});
