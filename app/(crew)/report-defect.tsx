import { crewTaskDisplayCode } from '../../src/utils/display-code';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { Card } from '../../src/components/Card';
import { Button } from '../../src/components/Button';
import { radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { createCrewStyles } from '../../src/components/crew/crewTheme';
import { defectTypeLabel } from '../../src/constants/defect-types';
import { CrewTaskBoundary, type CrewTask } from './tasks';
import { CrewContentTransition } from '../../src/components/crew/CrewMotion';

export default function CrewReportDefectScreen() {
  return <CrewTaskBoundary operational={false}>{task => <CrewReportDefectScreenContent task={task} />}</CrewTaskBoundary>;
}
function CrewReportDefectScreenContent({ task }: { task: CrewTask }) {
  const { colors, styles } = useStyles();
  const router = useRouter();
  const notes = task.detail?.instructions || task.description;
  const showNotes = notes?.trim() !== task.title?.trim();
  return <SafeAreaScreen appearance="crew" scroll header={<AppHeader subtitle="Khuyết tật nhiệm vụ" showBack onBack={()=>router.back()} />}>
    <CrewContentTransition ready>
    <View style={styles.banner}>
      <MaterialIcons name="info-outline" size={20} color={colors.secondary}/>
      <Text style={[typography.caption,styles.bannerText]}>Thông tin giao việc ban đầu. Ảnh và số đo Crew đã gửi được lưu riêng trong hồ sơ hiện trường.</Text>
    </View>
    <View style={styles.fieldGroup}>
      <Card style={[styles.infoCard,styles.taskCard]}>
        <Text style={styles.fieldLabel}>Nhiệm vụ & vị trí</Text>
        <Text style={styles.taskTitle}>{task.title || 'Nhiệm vụ hiện trường'}</Text>
        <DisplayCodeText value={task.wo_code || task.id} style={styles.code} label={crewTaskDisplayCode(task)} />
        <View style={styles.locationGroup}>
          <View style={styles.locationField}><Text style={styles.locationLabel}>Tuyến đường · lý trình</Text><Text style={styles.body}>{[task.route_code,task.section_name,task.chainage].filter(Boolean).join(' • ') || 'Chưa có thông tin tuyến đường'}</Text></View>
          <View style={styles.locationField}><Text style={styles.locationLabel}>Tọa độ nhiệm vụ</Text><Text selectable style={styles.body}>{task.coordinates ? `${task.coordinates.latitude.toFixed(6)}, ${task.coordinates.longitude.toFixed(6)}` : 'Chưa được cung cấp'}</Text></View>
        </View>
        <Text style={styles.hint}>Tọa độ giao việc, không thay thế GPS từng ảnh hoặc vị trí Crew quan sát.</Text>
      </Card>
    </View>
    <View style={styles.fieldGroup}>
      <Card style={styles.infoCard}>
        <Text style={styles.fieldLabel}>Phân loại lỗi</Text>
        <Text style={styles.body}>{task.defect_type_code ? defectTypeLabel(task.defect_type_code) : 'Chưa có phân loại lỗi từ nhiệm vụ'}</Text>
        {showNotes ? <View style={styles.notes}>
          <Text style={styles.fieldLabel}>Ghi chú nhiệm vụ</Text>
          <Text style={styles.body}>{notes || 'Chưa có ghi chú từ nhiệm vụ'}</Text>
        </View> : null}
      </Card>
    </View>
    <View style={styles.fieldGroup}>
      <Card style={[styles.infoCard,styles.evidenceCard]}>
        <View style={styles.sectionHeading}><MaterialIcons name="photo-library" size={22} color={colors.brandGold}/><Text style={styles.fieldLabel}>Hình ảnh hiện trường</Text></View>
        <Text style={styles.body}>{task.detail?.latestSubmissionId ? 'Xem ảnh, số đo và kết quả kiểm tra trong hồ sơ đã được máy chủ tiếp nhận.' : 'Ảnh và số đo được quản lý trong hồ sơ hiện trường của nhiệm vụ.'}</Text>
        {task.detail?.latestSubmissionId || task.detail?.firstStartOriginId ? <Button appearance="warm" style={styles.compactAction} pressedStyle={styles.actionPressed} icon={<MaterialIcons name="folder-open" size={20} color={colors.accentText}/>} variant="secondary" title={task.detail?.latestSubmissionId ? 'Xem hồ sơ đã nộp' : 'Mở hồ sơ hiện trường'} onPress={()=>router.push({pathname:'/(crew)/field-review',params:{id:task.id,projectId:task.projectId}})}/> : null}
      </Card>
    </View>
    </CrewContentTransition>
  </SafeAreaScreen>;
}

const useStyles = createCrewStyles(({ colors, tones }) => {
  const styles = StyleSheet.create({
    infoCard: { padding: spacing.md, gap: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, backgroundColor: colors.surfaceWarm },
    taskCard: { backgroundColor: colors.surface },
    code: { ...typography.caption, color: colors.secondary },
    taskTitle: { ...typography.titleMd, color: colors.neutral },
    body: { ...typography.bodyMd, color: colors.neutral },
    hint: { ...typography.caption, color: colors.secondary },
    locationGroup: { backgroundColor: colors.background, borderRadius: radius.md, padding: spacing.md, gap: spacing.md, marginTop: spacing.xs },
    locationField: { gap: spacing.xs },
    locationLabel: { ...typography.caption, color: colors.secondary },
    notes: { gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md, marginTop: spacing.xs },
    evidenceCard: { borderTopWidth: 3, borderTopColor: colors.primary, backgroundColor: colors.surface },
    sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    compactAction: { alignSelf: 'stretch', marginTop: spacing.sm },
    actionPressed: { backgroundColor: colors.surfaceAlt },
    banner: { marginBottom: spacing.md, padding: spacing.md, flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, borderRadius: radius.lg, backgroundColor: colors.accentSubtle },
    bannerText: { flex: 1, color: colors.secondary },
    fieldGroup: { marginBottom: spacing.md },
    fieldLabel: { ...typography.titleMd, color: colors.neutral, flexShrink: 1 },
  });
  return { colors, styles };
});
