import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Coords } from '../ViewFinder';
import { Button } from '../Button';
import { radius, spacing, typography, warmTypography } from '../../design-tokens';
import { createCrewStyles } from './crewTheme';
import { formatGpsAccuracy } from '../../utils/gpsAccuracy';
import { CrewPressable, useCrewReducedMotion } from './CrewMotion';

interface Props {
  label: string;
  coordinates?: Coords | null;
  capturedAt?: string | null;
  localMetadata: boolean;
  serverMetadata?: boolean;
  triggerVariant?: 'default' | 'inline';
  /** Reporter-only presentation. Historical coordinates always remain visible. */
  reporterPhoto?: { captureRole?: 'PRIMARY' | 'SECONDARY' };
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
  const { baseStyles, colors, crewStyles, warmColors } = useStyles();
  const styles = props.reporterPhoto ? baseStyles : crewStyles;
  const [open, setOpen] = useState(false);
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useCrewReducedMotion();
  const close = () => setOpen(false);
  const stacked = props.reporterPhoto ? width < 350 || fontScale >= 1.4 : width / Math.max(fontScale, 1) < 350;
  const rows = photoInfoRows(props);
  const hasGps = props.coordinates && Number.isFinite(props.coordinates.latitude) && Math.abs(props.coordinates.latitude) <= 90 &&
    Number.isFinite(props.coordinates.longitude) && Math.abs(props.coordinates.longitude) <= 180;
  const compact = !!props.reporterPhoto && !hasGps;
  const missingGps = props.reporterPhoto?.captureRole === 'SECONDARY' ? 'GPS chỉ được ghi nhận ở ảnh chính.'
    : props.reporterPhoto?.captureRole === 'PRIMARY' ? 'Chưa lấy được vị trí lúc chụp ảnh.'
      : 'Ảnh này chưa có thông tin GPS.';
  const coordinateRow = (row: typeof rows[number]) => <View key={row.label} style={[styles.coordinateRow, stacked && styles.stackedRow]}>
    <Text style={[{ color: colors.onSurface }, styles.rowLabel]}>{row.label}</Text>
    <Text selectable style={[{ color: colors.onSurface }, styles.coordinateValue, stacked && styles.stackedValue]}>{row.value}</Text>
  </View>;
  return <>
    <CrewPressable accessibilityRole="button" accessibilityLabel={`Thông tin ảnh: ${props.label}`} onPress={() => setOpen(true)} style={({ pressed }) => [styles.trigger, props.triggerVariant === 'inline' && styles.inlineTrigger, pressed && styles.pressed]}>
      {props.triggerVariant === 'inline' ? <MaterialIcons name="info-outline" size={18} color={props.reporterPhoto ? warmColors.accentText : warmColors.primaryDark} /> : null}
      <Text style={[{ color: colors.onSurface }, styles.triggerText, props.reporterPhoto && styles.reporterTriggerText, props.triggerVariant === 'inline' && styles.inlineText]}>Thông tin ảnh</Text>
    </CrewPressable>
    <Modal visible={open} transparent animationType={reduced ? 'none' : 'fade'} onRequestClose={close}>
      <View style={[styles.backdrop, { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.lg, paddingLeft: insets.left + spacing.md, paddingRight: insets.right + spacing.md }]}>
        <Pressable testID="crew-photo-info-backdrop" accessible={false} importantForAccessibility="no" style={StyleSheet.absoluteFill} onPress={close} />
        <View accessibilityViewIsModal style={[styles.dialog, props.reporterPhoto && styles.reporterDialog, { maxHeight: Math.max(1, height - insets.top - insets.bottom - spacing.lg * 2) }]}>
        <View style={[styles.header, props.reporterPhoto && styles.reporterHeader]}>
          <View style={styles.heading}>
            <Text accessibilityRole="header" style={[{ color: colors.onSurface }, styles.title, props.reporterPhoto && styles.reporterTitle]}>Thông tin ảnh</Text>
            <Text style={[{ color: colors.onSurface }, props.reporterPhoto ? styles.reporterLabel : styles.subtitle]}>{props.label}</Text>
          </View>
          <CrewPressable accessibilityRole="button" accessibilityLabel="Đóng thông tin ảnh" onPress={close} style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
            <MaterialIcons name="close" size={24} color={colors.secondary} />
          </CrewPressable>
        </View>
        <ScrollView style={styles.scroll} contentContainerStyle={[styles.content, props.reporterPhoto && styles.reporterContent]}>
          {props.reporterPhoto ? <>
            {compact ? <View style={styles.reporterLocation}><Text style={[{ color: colors.onSurface }, styles.reporterMessage]}>{missingGps}</Text></View> :
              <View style={styles.reporterLocation}>
                <Text style={[{ color: colors.onSurface }, styles.reporterSection]}>Vị trí lúc chụp</Text>
                <View style={[styles.reporterCoordinates, stacked && styles.stackedRow]}>
                  {rows.slice(0, 2).map(row => <View key={row.label} style={[styles.reporterCoordinate, stacked && styles.reporterCoordinateStacked]}>
                    <Text style={[{ color: colors.onSurface }, styles.reporterCaption]}>{row.label}</Text>
                    <Text selectable style={[{ color: colors.onSurface }, styles.reporterCoordinateValue]}>{row.value}</Text>
                  </View>)}
                </View>
                {typeof props.coordinates?.accuracyMeters === 'number' && Number.isFinite(props.coordinates.accuracyMeters) && props.coordinates.accuracyMeters >= 0 ?
                  <Text style={[{ color: colors.onSurface }, styles.reporterCaption]}>Sai số thiết bị báo · {rows[2].value}</Text> : null}
              </View>}
            <View style={[styles.reporterMetaRow, stacked && styles.stackedRow]}>
              <Text style={[{ color: colors.onSurface }, styles.reporterCaption]}>Thời gian chụp</Text>
              <Text selectable style={[{ color: colors.onSurface }, styles.reporterMetaValue, stacked && styles.stackedValue]}>{rows[3].value}</Text>
            </View>
            {!compact && props.coordinates?.source && props.coordinates.source !== 'UNKNOWN' ?
              <View style={[styles.reporterMetaRow, stacked && styles.stackedRow]}>
                <Text style={[{ color: colors.onSurface }, styles.reporterCaption]}>Nguồn GPS</Text>
                <Text selectable style={[{ color: colors.onSurface }, styles.reporterMetaValue, stacked && styles.stackedValue]}>{rows[4].value}</Text>
              </View> : null}
          </> : <>
          <View style={styles.location}>
            <Text accessibilityRole="header" style={[{ color: colors.onSurface }, styles.sectionTitle]}>Vị trí của ảnh</Text>
            {rows.slice(0, 2).map(coordinateRow)}
            <View style={[styles.accuracyRow, stacked && styles.stackedRow]}>
              <Text style={[{ color: colors.onSurface }, styles.rowLabel]}>Sai số thiết bị báo</Text>
              <Text selectable style={[{ color: colors.onSurface }, styles.accuracyValue]}>{rows[2].value}</Text>
            </View>
          </View>
          <View style={styles.time}>
            <Text style={[{ color: colors.onSurface }, styles.rowLabel]}>{rows[3].label}</Text>
            <Text selectable style={[{ color: colors.onSurface }, styles.value]}>{rows[3].value}</Text>
          </View>
          <View style={styles.source}>
            <Text style={[{ color: colors.onSurface }, styles.sourceTitle]}>{rows[4].label}</Text>
            <Text selectable style={[{ color: colors.onSurface }, styles.note]}>{rows[4].value}</Text>
            <Text style={[{ color: colors.onSurface }, styles.note]}>GPS có thể có sai số. Thông tin không được in lên ảnh gốc.</Text>
          </View>
          </>}
        </ScrollView>
        {!props.reporterPhoto ? <View style={styles.footer}>
          <Button appearance="warm" variant="primary" title="Đóng" onPress={close} />
        </View> : null}
        </View>
      </View>
    </Modal>
  </>;
}


// The Reporter branch retains its own approved appearance.

const useStyles = createCrewStyles(({ colors, tones }) => {
  const warmColors = colors;
  const baseStyles = StyleSheet.create({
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
    reporterDialog: { borderRadius: radius.lg },
    reporterTitle: { ...warmTypography.titleLg, color: warmColors.neutral },
    reporterTriggerText: { ...warmTypography.bodyMd, color: warmColors.accentText },
    reporterHeader: { borderBottomWidth: 0, padding: spacing.md },
    reporterLabel: { ...warmTypography.labelLg, color: warmColors.primaryDark, paddingTop: spacing.xs },
    reporterContent: { padding: spacing.md, paddingTop: 0, gap: spacing.md },
    reporterLocation: { backgroundColor: warmColors.surfaceAlt, borderRadius: radius.lg, padding: spacing.md, gap: spacing.md },
    reporterSection: { ...warmTypography.labelLg, color: warmColors.secondary },
    reporterCoordinates: { flexDirection: 'row', gap: spacing.md },
    reporterCoordinate: { flex: 1, gap: spacing.xs },
    reporterCoordinateStacked: { flex: 0, width: '100%' },
    reporterCoordinateValue: { ...warmTypography.titleMd, color: warmColors.neutral, fontVariant: ['tabular-nums'] },
    reporterMessage: { ...warmTypography.bodyMd, color: warmColors.secondary },
    reporterCaption: { ...warmTypography.caption, color: warmColors.secondary },
    reporterMetaRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.md },
    reporterMetaValue: { ...warmTypography.bodyMd, color: warmColors.neutral, flexShrink: 1, textAlign: 'right' },
  });

  const crewStyles = StyleSheet.create({
    ...baseStyles,
    trigger: { ...baseStyles.trigger, backgroundColor: warmColors.surfaceWarm, borderColor: warmColors.border },
    triggerText: { ...warmTypography.bodyMd, color: warmColors.primaryDark, textAlign: 'center' },
    pressed: { backgroundColor: warmColors.accentSoft },
    backdrop: { ...baseStyles.backdrop, backgroundColor: warmColors.overlay },
    dialog: { ...baseStyles.dialog, borderRadius: radius.lg, backgroundColor: warmColors.surfaceWarm },
    header: { ...baseStyles.header, borderColor: warmColors.border },
    close: { ...baseStyles.close, backgroundColor: warmColors.accentSoft },
    title: { ...warmTypography.titleLg, color: warmColors.neutral },
    subtitle: { ...warmTypography.bodyMd, color: warmColors.secondary },
    location: { ...baseStyles.location, backgroundColor: warmColors.background },
    sectionTitle: { ...warmTypography.titleMd, color: warmColors.neutral },
    coordinateValue: { ...baseStyles.coordinateValue, ...warmTypography.titleMd, color: warmColors.neutral },
    accuracyRow: { ...baseStyles.accuracyRow, borderColor: warmColors.border },
    accuracyValue: { ...baseStyles.accuracyValue, color: warmColors.neutral },
    source: { ...baseStyles.source, borderColor: warmColors.border },
    sourceTitle: { ...warmTypography.labelLg, color: warmColors.secondary },
    note: { ...warmTypography.caption, color: warmColors.secondary },
    footer: { ...baseStyles.footer, borderColor: warmColors.border },
    rowLabel: { ...warmTypography.bodyMd, color: warmColors.secondary },
    value: { ...warmTypography.bodyLg, color: warmColors.neutral },
  });
  return { colors, warmColors, baseStyles, crewStyles };
});
