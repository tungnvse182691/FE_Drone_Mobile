import React, { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import * as Linking from 'expo-linking';
import { MaterialIcons } from '@expo/vector-icons';
import { Button } from '../Button';
import { CrewPressable } from './CrewMotion';
import type { MapMarker } from '../map/RoadGuardMapLibre';
import { radius, spacing, warmColors as colors, warmTypography as typography } from '../../design-tokens';

interface Props {
  markers: MapMarker[];
  revalidate: (point: MapMarker) => Promise<boolean>;
}

/** Navigation is display-only. Revalidate the exact selected point against current Crew authority. */
export function CrewLocationDirections({ markers, revalidate }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const pending = useRef<AbortController | null>(null);
  useFocusEffect(useCallback(() => () => {
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
    setSelectedId(null);
  }, []));

  const selected = markers.find(marker => marker.id === selectedId);
  async function confirmDirections() {
    if (!selected || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setNotice('');
    try {
      const current = await revalidate(selected);
      if (controller.signal.aborted) return;
      if (!current) {
        setSelectedId(null);
        setNotice('Vị trí hoặc phân công đã thay đổi. Mở lại bản đồ để chọn điểm mới.');
        return;
      }
      const [longitude, latitude] = selected.coordinate;
      await Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`)
        .catch(() => { if (!controller.signal.aborted) setNotice('Chưa mở được Google Maps. Vui lòng thử lại.'); });
    } catch (error) {
      if (controller.signal.aborted) return;
      setSelectedId(null);
      const status = (error as { response?: { status?: number } })?.response?.status;
      setNotice(status === 409 ? 'Vị trí đã thay đổi. Mở lại bản đồ để chọn điểm mới.'
        : 'Chưa xác nhận được vị trí với máy chủ. Vui lòng tải lại bản đồ.');
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  if (!markers.length) return null;
  return <View style={styles.section}>
    {markers.length ? <Text accessibilityRole="header" style={styles.heading}>Chọn điểm dẫn đường</Text> : null}
    {markers.map(marker => {
      const active = marker.id === selectedId;
      const [longitude, latitude] = marker.coordinate;
      return <CrewPressable key={marker.id} accessibilityRole="radio" accessibilityState={{ checked: active, disabled: busy }}
        disabled={busy} style={[styles.option, active && styles.selected]} onPress={() => { setSelectedId(marker.id); setNotice(''); }}>
        <MaterialIcons name={active ? 'radio-button-checked' : 'radio-button-unchecked'} size={22} color={active ? colors.accentText : colors.secondary} />
        <View style={styles.copy}>
          <Text style={styles.label}>{marker.title}</Text>
          {marker.subtitle ? <Text style={styles.hint}>{marker.subtitle}</Text> : null}
          <Text style={styles.hint}>{latitude.toFixed(6)}, {longitude.toFixed(6)}</Text>
        </View>
      </CrewPressable>;
    })}
    {markers.length ? <Button appearance="warm" variant="primary" title="Xác nhận mở Google Maps"
      disabled={!selected || busy} loading={busy} onPress={() => void confirmDirections()} /> : null}
    {notice ? <Text accessibilityLiveRegion="polite" style={styles.hint}>{notice}</Text> : null}
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  heading: { ...typography.titleMd, color: colors.neutral },
  option: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.sm },
  selected: { backgroundColor: colors.accentSubtle, borderColor: colors.accentBorder },
  copy: { flex: 1, gap: spacing.xs },
  label: { ...typography.labelLg, color: colors.neutral },
  hint: { ...typography.bodyMd, color: colors.secondary },
});
