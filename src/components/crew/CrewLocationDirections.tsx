import React, { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import * as Linking from 'expo-linking';
import { MaterialIcons } from '@expo/vector-icons';
import { Button } from '../Button';
import { CrewPressable } from './CrewMotion';
import { crewReadGuard, currentQueueIdentity } from '../../api/crewSafetyWorkflow';
import { getFieldInspectionTaskDetailReal, validateCrewTaskDetail, type FieldTaskViewFact } from '../../api/crewApi';
import { crewLocationReferences, crewLocationReferenceVersion, crewTaskLocationMarkers } from '../../utils/crew-task-location';
import { radius, spacing, warmTypography as typography } from '../../design-tokens';
import { createCrewStyles } from './crewTheme';

interface Props {
  projectId: string;
  taskId: string;
  assignmentId: string | null | undefined;
  etag: string | undefined;
  target: unknown;
  references: FieldTaskViewFact['locationReferences'];
}

/** Navigation is display-only. Revalidate the exact selected point against current Crew authority. */
export function CrewLocationDirections({ projectId, taskId, assignmentId, etag, target, references }: Props) {
  const { colors, styles } = useStyles();
  const [identity] = useState(currentQueueIdentity);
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

  const { hasMore, notice: sourceNotice, version } = crewLocationReferences(references);
  const markers = crewTaskLocationMarkers(target, references);
  const selected = markers.find(marker => marker.id === selectedId);
  async function confirmDirections() {
    if (!selected || !identity || !assignmentId || !etag || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setNotice('');
    try {
      crewReadGuard(identity);
      const fresh = await getFieldInspectionTaskDetailReal(projectId, taskId, controller.signal);
      if (controller.signal.aborted) return;
      crewReadGuard(identity);
      validateCrewTaskDetail(fresh.data, fresh.etag, projectId, taskId, identity.actor);
      const current = crewTaskLocationMarkers(fresh.data.defectTarget, fresh.data.locationReferences)
        .find(marker => marker.id === selected.id);
      if (fresh.etag !== etag || fresh.data.assignmentId !== assignmentId ||
          crewLocationReferenceVersion(fresh.data.locationReferences) !== version ||
          !current || current.coordinate.some((value, index) => value !== selected.coordinate[index])) {
        setSelectedId(null);
        setNotice('Vị trí hoặc phân công đã thay đổi. Mở lại bản đồ để chọn điểm mới.');
        return;
      }
      const [longitude, latitude] = current.coordinate;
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

  if (!markers.length && !sourceNotice && !hasMore) return null;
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
    {hasMore ? <Text style={styles.hint}>Còn điểm tham khảo khác. Liên hệ quản lý dự án để đối chiếu.</Text> : null}
    {sourceNotice ? <Text style={styles.hint}>{sourceNotice}</Text> : null}
    {markers.length ? <Button appearance="warm" variant="primary" title="Xác nhận mở Google Maps"
      disabled={!selected || !identity || !assignmentId || !etag || busy} loading={busy} onPress={() => void confirmDirections()} /> : null}
    {notice ? <Text accessibilityLiveRegion="polite" style={styles.hint}>{notice}</Text> : null}
  </View>;
}

const useStyles = createCrewStyles(({ colors, tones }) => {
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
  return { colors, styles };
});
