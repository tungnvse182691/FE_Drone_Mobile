import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { radius, typography, type RoadGuardTone } from '../design-tokens';
import { useRoadGuardTheme } from '../hooks/useRoadGuardTheme';

export type ChipVariant =
  | 'severity-high'
  | 'severity-medium'
  | 'severity-low'
  | 'status-pending'
  | 'approved'
  | 'rejected'
  | 'fast-track'
  | 'measure-only'
  | 'policy-pass'
  | 'policy-fail';

interface ChipProps {
  variant: ChipVariant;
  label: string;
  uppercase?: boolean;
}

const statusTone: Record<ChipVariant, RoadGuardTone> = {
  'severity-high': 'danger',
  'severity-medium': 'warning',
  'severity-low': 'success',
  'status-pending': 'neutral',
  approved: 'success',
  rejected: 'danger',
  'fast-track': 'accent',
  'measure-only': 'info',
  'policy-pass': 'success',
  'policy-fail': 'warning',
};

export function Chip({ variant, label, uppercase = true }: ChipProps) {
  const { tones } = useRoadGuardTheme();
  const tone = tones[statusTone[variant]];

  return (
    <View style={[styles.chip, { backgroundColor: tone.background }]}>
      <Text style={[typography.labelSm, { color: tone.foreground }]}>
        {uppercase ? label.toUpperCase() : label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { borderRadius: radius.sm, paddingVertical: 4, paddingHorizontal: 9, alignSelf: 'flex-start', maxWidth: '100%' },
});
