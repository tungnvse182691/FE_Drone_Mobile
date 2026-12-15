import React from 'react';
import { StyleSheet, Text, View, useColorScheme } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, radius, warmColors, warmTypography } from '../design-tokens';

/** Presentation only. Status colors never grant task permissions. */
export function crewTaskStatusStyle(status?: string | null, dark = false) {
  const value = status?.toUpperCase();
  if (value === 'NEWASSIGNED' || value === 'ASSIGNED' || value === 'OFFERED') return { background: dark ? '#4B2C1C' : '#FFF4E5', foreground: dark ? '#FFD0A1' : '#92400E', icon: 'schedule' as const };
  if (value === 'ACCEPTED') return { background: dark ? '#153C3C' : '#E4F4F1', foreground: dark ? '#9CE9D9' : '#116A61', icon: 'check-circle-outline' as const };
  if (value === 'INPROGRESS' || value === 'STARTED' || value === 'IN_PROGRESS') return { background: dark ? '#1B3C3A' : '#E6F6F5', foreground: dark ? '#A5EFE2' : '#0F766E', icon: 'build' as const };
  if (value === 'SUBMITTED') return { background: dark ? '#32353D' : '#DDE3E8', foreground: dark ? '#DFE5EF' : '#344454', icon: 'upload-file' as const };
  if (value === 'COMPLETED') return { background: dark ? '#233925' : '#E8F5E9', foreground: dark ? '#B4EBBA' : '#166534', icon: 'check-circle' as const };
  if (value === 'SUPPLEMENTREQUIRED' || value === 'NEEDS_SUPPLEMENT') return { background: dark ? '#4F291F' : '#FFF0E8', foreground: dark ? '#FEC5AC' : '#9A3412', icon: 'edit-note' as const };
  if (value === 'REJECTED' || value === 'DECLINED') return { background: dark ? '#4A2227' : '#FDECEC', foreground: dark ? '#FFB3BE' : '#B91C1C', icon: 'cancel' as const };
  return { background: dark ? warmColors.surfaceAlt : colors.surfaceAlt, foreground: dark ? warmColors.secondary : colors.secondary, icon: 'info-outline' as const };
}

export function CrewTaskStatus({ status, label }: { status?: string | null; label: string }) {
  const tone = crewTaskStatusStyle(status, useColorScheme?.() === 'dark');
  const received = status?.toUpperCase() === 'ACCEPTED' && label === 'Đã nhận nhiệm vụ';
  return <View accessible accessibilityLabel={label} style={[styles.badge, { backgroundColor: tone.background }]}>
    <MaterialIcons name={tone.icon} color={tone.foreground} size={13}/>
    <Text numberOfLines={received ? 1 : undefined} style={[styles.label, { color: tone.foreground }]}>{received ? 'Đã nhận' : label}</Text>
  </View>;
}

const styles = StyleSheet.create({
  badge: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', maxWidth: '100%', gap: 4, paddingVertical: 3, paddingHorizontal: 8, borderRadius: radius.full },
  label: { ...warmTypography.labelSm, flexShrink: 1 },
});
