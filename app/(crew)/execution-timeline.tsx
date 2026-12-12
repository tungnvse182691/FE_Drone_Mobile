import { crewTaskDisplayCode } from '../../src/utils/display-code';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { Card } from '../../src/components/Card';
import { CrewPressable } from '../../src/components/crew/CrewMotion';
import { CrewRepairExecutionReadback } from '../../src/components/crew/CrewRepairExecutionReadback';
import { CrewTaskBoundary } from './tasks';
import { useRepairBootstrap } from '../../src/hooks/useRepairBootstrap';
import type { CrewTask } from '../../src/api/crewApi';
import { CREW_WO_DETAIL } from '../../src/constants/routes';
import { radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { createCrewStyles } from '../../src/components/crew/crewTheme';

export default function CrewExecutionTimelineScreen() {
  return (
    <CrewTaskBoundary operational={false}>
      {task => <CrewExecutionTimelineContent task={task} />}
    </CrewTaskBoundary>
  );
}

function CrewExecutionTimelineContent({ task }: { task: CrewTask }) {
  const { colors, styles } = useStyles();
  const router = useRouter();
  const result = useRepairBootstrap(task.id, { projectId: task.projectId });
  const loading = result.status === 'loading';
  const currentContext = result.status === 'ready' ? result.repairContext : null;

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: CREW_WO_DETAIL, params: { id: task.id, projectId: task.projectId } });
  };

  return (
    <SafeAreaScreen
      appearance="crew"
      scroll
      header={<AppHeader subtitle="Thời gian và kết quả duyệt" showBack onBack={goBack} />}
    >
      <View style={styles.content}>
        <Card style={styles.summaryCard}>
          <View style={styles.headerRow}>
            <View style={styles.flex}>
              {task.wo_code ? <DisplayCodeText value={task.wo_code || task.id} style={styles.taskCode} label={crewTaskDisplayCode(task)} /> : null}
              <Text style={styles.taskTitle}>{task.title || 'Nhiệm vụ hiện trường'}</Text>
            </View>
            <CrewPressable
              accessibilityRole="button"
              accessibilityLabel="Tải lại thời gian và kết quả duyệt"
              accessibilityState={{ disabled: loading, busy: loading }}
              disabled={loading}
              style={({ pressed }) => [styles.refreshButton, pressed && styles.refreshPressed, loading && styles.disabled]}
              onPress={() => void result.reload()}
            >
              {loading ? (
                <ActivityIndicator size="small" color={colors.primaryDark} />
              ) : (
                <MaterialIcons name="refresh" size={22} color={colors.primaryDark} />
              )}
            </CrewPressable>
          </View>
        </Card>

        {loading ? (
          <Card style={styles.stateCard}>
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={colors.primaryDark} />
              <Text style={styles.muted}>Đang đọc dữ liệu thời gian từ máy chủ…</Text>
            </View>
          </Card>
        ) : result.status === 'error' ? (
          <Card style={styles.stateCard}>
            <Text style={styles.sectionTitle}>Chưa tải được dữ liệu đối chiếu</Text>
            <Text style={styles.muted}>Không xác nhận được ngữ cảnh sửa chữa từ máy chủ. Vui lòng tải lại.</Text>
          </Card>
        ) : currentContext?.executionTime ? (
          <CrewRepairExecutionReadback
            variant="detail"
            showTechnicalDetails={false}
            context={currentContext}
            taskId={task.id}
            assignmentId={task.detail?.assignmentId}
          />
        ) : (
          <Card style={styles.stateCard}>
            <Text style={styles.sectionTitle}>Chưa có mốc thi công</Text>
            <Text style={styles.muted}>Chưa có dữ liệu thời gian và kết quả duyệt cho nhiệm vụ này.</Text>
          </Card>
        )}
      </View>
    </SafeAreaScreen>
  );
}

const useStyles = createCrewStyles(({ colors, tones }) => {
  const styles = StyleSheet.create({
    content: { gap: spacing.md, paddingBottom: spacing.xl },
    summaryCard: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.lg,
      backgroundColor: colors.surfaceWarm,
      padding: spacing.md,
    },
    headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    flex: { flex: 1, minWidth: 0, gap: spacing.xs },
    taskCode: { ...typography.labelSm, color: colors.secondary },
    taskTitle: { ...typography.titleMd, color: colors.neutral },
    refreshButton: {
      minWidth: 48,
      minHeight: 48,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.md,
      backgroundColor: colors.accentSoft,
      borderWidth: 1,
      borderColor: colors.border,
    },
    refreshPressed: { backgroundColor: colors.border },
    disabled: { opacity: 0.5 },
    stateCard: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      padding: spacing.md,
      gap: spacing.xs,
    },
    loadingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    sectionTitle: { ...typography.titleMd, color: colors.neutral },
    muted: { ...typography.bodyMd, color: colors.secondary },
  });
  return { colors, styles };
});
