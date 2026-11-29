import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Coords } from '../ViewFinder';
import { Button } from '../Button';
import { colors, radius, spacing, typography } from '../../design-tokens';
import { formatGpsAccuracy } from '../../utils/gpsAccuracy';
import { CrewPressable, useCrewReducedMotion } from './CrewMotion';

interface Props {
  label: string;
  coordinates?: Coords | null;
  capturedAt?: string | null;
  localMetadata: boolean;
  serverMetadata?: boolean;
  triggerVariant?: 'default' | 'inline';
}

/** Only the metadata belonging to this photo. Never substitute task/device coordinates. */
export function photoInfoRows({ coordinates, capturedAt, localMetadata, serverMetadata }: Omit<Props, 'label'>) {
  const valid = coordinates && Number.isFinite(coordinates.latitude) && Math.abs(coordinates.latitude) <= 90 &&
    Number.isFinite(coordinates.longitude) && Math.abs(coordinates.longitude) <= 180;
  const accuracy = coordinates?.accuracyMeters;
  const gpsSource = coordinates?.source === 'CAPTURE' ? 'Thiết bị ghi khi chụp'
    : coordinates?.source === 'EXIF' ? 'Thông tin trong ảnh gốc'
      : coordinates?.source || 'Chưa xác định nguồn GPS';
  const source = valid ? gpsSource : localMetadata ? 'Ảnh lưu trên thiết bị chưa có GPS.'
    : serverMetadata ? 'Hồ sơ đã gửi không có GPS cho ảnh này.'
      : 'Máy chủ chưa trả tọa độ riêng của ảnh.';
  return [
    { label: 'Vĩ độ', value: valid ? coordinates.latitude.toFixed(6) : 'Chưa có GPS của ảnh' },
    { label: 'Kinh độ', value: valid ? coordinates.longitude.toFixed(6) : 'Chưa có GPS của ảnh' },
    { label: 'Độ chính xác thiết bị báo', value: formatGpsAccuracy(valid ? accuracy : null) },
    { label: 'Thời gian chụp', value: capturedAt && Number.isFinite(Date.parse(capturedAt)) ? new Date(capturedAt).toLocaleString('vi-VN') : 'Chưa có thông tin' },
    { label: 'Nguồn GPS', value: source },
  ];
}

export function CrewPhotoInfo(props: Props) {
  const [open, setOpen] = useState(false);
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useCrewReducedMotion();
  const close = () => setOpen(false);
  const stacked = width < 350 || fontScale >= 1.4;
  const rows = photoInfoRows(props);
  const coordinateRow = (row: typeof rows[number]) => <View key={row.label} style={[styles.coordinateRow, stacked && styles.stackedRow]}>
    <Text style={styles.rowLabel}>{row.label}</Text>
    <Text selectable style={[styles.coordinateValue, stacked && styles.stackedValue]}>{row.value}</Text>
  </View>;
  return <>
    <CrewPressable accessibilityRole="button" accessibilityLabel={`Thông tin ảnh: ${props.label}`} onPress={() => setOpen(true)} style={({ pressed }) => [styles.trigger, props.triggerVariant === 'inline' && styles.inlineTrigger, pressed && styles.pressed]}>
      {props.triggerVariant === 'inline' ? <MaterialIcons name="info-outline" size={18} color={colors.primaryDark} /> : null}
      <Text style={[styles.triggerText, props.triggerVariant === 'inline' && styles.inlineText]}>Thông tin ảnh</Text>
    </CrewPressable>
    <Modal visible={open} transparent animationType={reduced ? 'none' : 'fade'} onRequestClose={close}>
      <View style={[styles.backdrop, { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.lg, paddingLeft: insets.left + spacing.md, paddingRight: insets.right + spacing.md }]}>
        <Pressable testID="crew-photo-info-backdrop" accessible={false} importantForAccessibility="no" style={StyleSheet.absoluteFill} onPress={close} />
        <View accessibilityViewIsModal style={[styles.dialog, { maxHeight: Math.max(1, height - insets.top - insets.bottom - spacing.lg * 2) }]}>
        <View style={styles.header}>
          <View style={styles.heading}>
            <Text accessibilityRole="header" style={styles.title}>Thông tin ảnh</Text>
            <Text style={styles.subtitle}>{props.label}</Text>
          </View>
          <CrewPressable accessibilityRole="button" accessibilityLabel="Đóng thông tin ảnh" onPress={close} style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
            <MaterialIcons name="close" size={24} color={colors.secondary} />
          </CrewPressable>
        </View>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          <View style={styles.location}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>Vị trí của ảnh</Text>
            {rows.slice(0, 2).map(coordinateRow)}
            <View style={[styles.accuracyRow, stacked && styles.stackedRow]}>
              <Text style={styles.rowLabel}>Sai số thiết bị báo</Text>
              <Text selectable style={styles.accuracyValue}>{rows[2].value}</Text>
            </View>
          </View>
          <View style={styles.time}>
            <Text style={styles.rowLabel}>{rows[3].label}</Text>
            <Text selectable style={styles.value}>{rows[3].value}</Text>
          </View>
          <View style={styles.source}>
            <Text style={styles.sourceTitle}>{rows[4].label}</Text>
            <Text selectable style={styles.note}>{rows[4].value}</Text>
            <Text style={styles.note}>GPS có thể có sai số. Thông tin không được in lên ảnh gốc.</Text>
          </View>
        </ScrollView>
        <View style={styles.footer}>
          <Button variant="secondary" title="Đóng" onPress={close} />
        </View>
        </View>
      </View>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  trigger: { minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.sm, borderRadius: radius.md, backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  triggerText: { ...typography.bodyMd, color: colors.primaryDark, textAlign: 'center' },
  inlineTrigger: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: spacing.xs, borderWidth: 0, backgroundColor: 'transparent' },
  inlineText: { flexShrink: 1, textAlign: 'left' },
  pressed: { backgroundColor: colors.border },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.42)', justifyContent: 'center', alignItems: 'center' },
  dialog: { width: '100%', maxWidth: 440, flexShrink: 1, backgroundColor: colors.surface, borderRadius: radius.xl, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.md, borderBottomWidth: 1, borderColor: colors.border },
  heading: { flex: 1, gap: spacing.xs },
  close: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, backgroundColor: colors.surfaceAlt, overflow: 'hidden' },
  content: { padding: spacing.md, gap: spacing.md },
  scroll: { flexGrow: 0, flexShrink: 1 },
  title: { ...typography.titleLg, color: colors.neutral },
  subtitle: { ...typography.bodyMd, color: colors.secondary },
  location: { backgroundColor: colors.surfaceAlt, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  sectionTitle: { ...typography.titleMd, color: colors.secondary },
  coordinateRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm },
  coordinateValue: { ...typography.titleMd, color: colors.neutral, flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
  stackedRow: { flexDirection: 'column', alignItems: 'flex-start', gap: spacing.xs },
  stackedValue: { textAlign: 'left' },
  accuracyRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing.sm, paddingTop: spacing.md, borderTopWidth: 1, borderColor: colors.border },
  accuracyValue: { ...typography.bodyMd, color: colors.neutral, flexShrink: 1 },
  time: { gap: spacing.xs },
  source: { borderTopWidth: 1, borderColor: colors.border, paddingTop: spacing.md, gap: spacing.sm },
  sourceTitle: { ...typography.labelLg, color: colors.secondary },
  note: { ...typography.caption, color: colors.secondary },
  footer: { padding: spacing.md, borderTopWidth: 1, borderColor: colors.border },
  rowLabel: { ...typography.bodyMd, color: colors.secondary },
  value: { ...typography.bodyLg, color: colors.neutral },
});
