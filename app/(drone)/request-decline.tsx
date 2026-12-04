import { useOperatorReadScope } from '../../src/hooks/useOperatorReadScope';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ImageBackground, ActivityIndicator, Keyboard, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { Card } from '../../src/components/Card';
import { operatorAppearance } from '../../src/components/drone/appearance';
import { Chip } from '../../src/components/Chip';
import { Button } from '../../src/components/Button';
import { EmptyState } from '../../src/components/EmptyState';
import { DRONE_REQUEST_DETAIL, DRONE_REQUESTS } from '../../src/constants/routes';
import { messageFor } from '../../src/api/errorCatalog';
import { parseProblemDetails } from '../../src/api/problemDetails';
import {
  getOperatorSurveyTaskDetailReal,
  getOperatorWorkPackageReal,
  type SurveyTaskV2ResponseDto,
  type SurveyTaskWorkPackageDto,
} from '../../src/api/droneApi';
import {
  operatorTaskDisplayCode,
  operatorSurveyTypeLabel,
  operatorTaskSegmentCount,
  operatorTaskStatusLabel,
  operatorTaskTargetBand,
  operatorTaskCanRespond,
} from '../../src/api/operator-task-view';
import { DroneTaskCommandPanel } from '../../src/components/drone/DroneTaskCommandPanel';
import { warmColors as colors, radius, spacing, warmTypography as typography, reporterTerrain } from '../../src/design-tokens';

/**
 * O-04 — Từ chối nhiệm vụ khảo sát (API-230).
 *
 * Lệnh ghi đi qua journal bất biến và xác nhận gửi riêng.
 * API-226/API-225 vẫn phục vụ đọc nhiệm vụ và gói công việc.
 * Việc điều phối lại/bổ sung thuộc về PM trên Web — Operator không được gọi.
 */

function formatDateTime(iso: string | null): string {
  if (!iso) {
    return 'Chưa đặt hạn';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return 'Chưa đặt hạn';
  }
  return `${date.toLocaleDateString('vi-VN')} ${date.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

function operatorErrorCode(error: unknown): string | null {
  const response = (error as { response?: { data?: unknown } }).response;
  return parseProblemDetails(response?.data).code;
}

function operatorErrorMessage(error: unknown): string {
  const code = operatorErrorCode(error);
  if (code) {
    return messageFor(code);
  }
  const parsed = parseProblemDetails((error as { response?: { data?: unknown } }).response?.data);
  return 'Không đọc được nhiệm vụ. Vui lòng thử lại.';
}

export default function DroneRequestDeclineScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ code?: string; taskId?: string }>();
  const target = params.taskId || params.code || '';
  const scope = useOperatorReadScope(target);
  const [dataScope, setDataScope] = useState<string | null>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const reasonFocused = useRef(false);
  const revealReason = useCallback(() => {
    if (reasonFocused.current) scrollRef.current?.scrollToEnd({ animated: true });
  }, []);
  useEffect(() => {
    const subscription = Keyboard.addListener('keyboardDidShow', revealReason);
    return () => subscription.remove();
  }, [revealReason]);

  const [detail, setDetail] = useState<SurveyTaskV2ResponseDto | null>(null);
  const [workPackage, setWorkPackage] = useState<SurveyTaskWorkPackageDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [resolved, setResolved] = useState<{ scope: string | null; status: string } | null>(null);
  const loadDetail = useCallback(async () => {
    const isCurrent = scope.capture();
    if (!isCurrent()) return;
    setDataScope(scope.key);
    setWorkPackage(null);
    setDetail(null);
    setLoading(true);
    setLoadError(null);
    try {
      const { data } = await getOperatorSurveyTaskDetailReal(target);
      if (!isCurrent()) return;
      setDetail(data);
      try {
        const work = await getOperatorWorkPackageReal(target);
        if (!isCurrent()) return;
        setWorkPackage(work.data);
      } catch {
        if (!isCurrent()) return;
        setWorkPackage(null);
      }
    } catch (error) {
      if (!isCurrent()) return;
      setLoadError(operatorErrorMessage(error));
      setDetail(null);
      setWorkPackage(null);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [target, scope.key, scope.capture]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const point = workPackage?.accessPoint?.point;
  const accessPoint = point && Number.isFinite(point.latitude) && Math.abs(point.latitude)<=90 &&
    Number.isFinite(point.longitude) && Math.abs(point.longitude)<=180 ? point : null;

  const renderBody = () => {
    if (!scope.key || dataScope !== scope.key || loading) {
      return (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.primary} />
          <Text style={[typography.caption, styles.loadingText]}>
            Đang đọc nhiệm vụ khảo sát…
          </Text>
        </View>
      );
    }

    if (loadError || !detail) {
      return (
        <EmptyState
          icon="error-outline"
          title="Không đọc được nhiệm vụ"
          message={loadError ?? 'Vui lòng thử lại.'}
          actionLabel="Tải lại"
          onAction={() => void loadDetail()}
        />
      );
    }
    // A decline receipt remains authoritative when BE revokes assignment GET.
    // Keep this display status separate from the old task/version source.
    const status = resolved?.scope === scope.key ? resolved.status : detail.status;
    return (
      <>
        <View style={styles.notice}>
          <MaterialIcons name="info-outline" size={18} color={colors.brandGold} />
          <Text style={[typography.caption, styles.noticeText]}>
            {operatorTaskCanRespond(status)
              ? 'Lý do từ chối sẽ được gửi tới quản lý.'
              : 'Nhiệm vụ không còn cho phép từ chối mới. Yêu cầu đã lưu vẫn được giữ.'}
          </Text>
        </View>

        <Card style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={[typography.titleMd, styles.cardCode]}>
              {operatorTaskDisplayCode(detail.id)}
            </Text>
            <Chip
              variant={status === 'REJECTED' ? 'rejected' : 'status-pending'}
              label={operatorTaskStatusLabel(status)}
              uppercase={false}
            />
          </View>
          <Text style={[typography.bodyMd, styles.cardTitle]}>{operatorSurveyTypeLabel(detail.surveyType)}</Text>

          <View style={styles.infoRow}>
            <Text style={[typography.caption, styles.infoLabel]}>Dải mục tiêu</Text>
            <Text style={[typography.bodyMd, styles.infoValue]}>
              {operatorTaskTargetBand(detail)}
            </Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={[typography.caption, styles.infoLabel]}>Số phân đoạn</Text>
            <Text style={[typography.bodyMd, styles.infoValue]}>
              {operatorTaskSegmentCount(detail)}
            </Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={[typography.caption, styles.infoLabel]}>Hạn bay</Text>
            <Text style={[typography.bodyMd, styles.infoValue]}>
              {formatDateTime(workPackage?.dueAt ?? null)}
            </Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={[typography.caption, styles.infoLabel]}>Điểm tiếp cận</Text>
            <Text style={[typography.bodyMd, styles.infoValue]}>
              {accessPoint
                ? `${accessPoint.latitude.toFixed(6)}, ${accessPoint.longitude.toFixed(6)}`
                  : 'Máy chủ chưa cung cấp điểm tiếp cận cho nhiệm vụ này.'}
            </Text>
          </View>
        </Card>

        <Button appearance="warm"
          variant="text"
          title="Quay lại chi tiết nhiệm vụ"
          onPress={() =>
            router.replace(
              detail
                ? `${DRONE_REQUEST_DETAIL}?taskId=${encodeURIComponent(detail.id)}`
                : DRONE_REQUESTS,
            )
          }
          style={styles.secondaryButton}
        />
      </>
    );
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <SafeAreaScreen appearance="operator"
        scroll
        scrollRef={scrollRef}
        onScrollLayout={revealReason}
        header={
          <ImageBackground source={require('../../assets/reporter/terrain-header.png')} style={styles.topBar}>
            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="Quay lại"
              hitSlop={8}
              style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
            >
              <MaterialIcons name="arrow-back" size={20} color={reporterTerrain.onHeader} />
            </Pressable>
            <Text style={[typography.titleMd, styles.topBarTitle]}>Từ chối nhiệm vụ</Text>
          </ImageBackground>
        }
      >
        {renderBody()}
        {scope.key && target ? <DroneTaskCommandPanel key={scope.key} taskId={target} presentation="premium" operation="decline" onReasonFocusChange={focused => {
          reasonFocused.current = focused;
          if (focused) revealReason();
        }} onResolved={status => {
          if (scope.capture()()) setResolved({ scope: scope.key, status });
        }} /> : null}
      </SafeAreaScreen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  loading: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xl,
    gap: spacing.sm,
  },
  loadingText: {
    color: colors.secondary,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.shell,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.md,
  },
  noticeText: {
    lineHeight: 20,
    color: colors.neutral,
    flex: 1,
  },
  warnNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: '#FEF3E2',
    marginTop: spacing.sm,
  },
  warnText: {
    color: colors.secondary,
    flex: 1,
  },
  card: {
    ...operatorAppearance.card,
    borderColor: colors.border,
    borderRadius: 16,
    marginBottom: spacing.md,
  },
  cardHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  cardCode: {
    ...typography.bodyMd,
    fontFamily: 'Roboto-Medium',
    flexShrink: 1,
    color: colors.neutral,
    fontVariant: ['tabular-nums'],
    backgroundColor: colors.shell,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    overflow: 'hidden',
  },
  cardTitle: {
    color: colors.neutral,
    fontFamily: 'Roboto-Medium',
    fontSize: 16,
    lineHeight: 24,
    marginTop: 8,
    marginBottom: 12,
  },
  sectionTitle: {
    color: colors.secondary,
    marginBottom: spacing.sm,
  },
  infoRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  infoLabel: {
    color: colors.secondary,
    flexGrow: 1,
    flexBasis: 112,
    fontSize: 13,
    lineHeight: 21,
  },
  infoValue: {
    color: colors.neutral,
    fontFamily: 'Roboto-Medium',
    flexGrow: 1,
    flexBasis: 160,
    flexShrink: 1,
    lineHeight: 21,
    textAlign: 'right',
  },
  input: {
    minHeight: 96,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt,
    padding: spacing.md,
    color: colors.neutral,
    textAlignVertical: 'top',
  },
  helper: {
    color: colors.secondary,
    marginTop: spacing.sm,
  },
  doneHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  doneTitle: {
    color: colors.neutral,
  },
  doneText: {
    color: colors.secondary,
    marginTop: spacing.sm,
  },
  submitButton: {
    marginTop: spacing.sm,
  },
  secondaryButton: {
    marginBottom: 12,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.surface,
    marginTop: spacing.xs,
  },
  topBar: {
    paddingHorizontal: spacing.screenMargin,
    paddingVertical: spacing.sm,
    backgroundColor: reporterTerrain.header,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  topBarTitle: {
    flex: 1, minWidth: 0,
    ...typography.bodyLg,
    fontFamily: 'Roboto-Medium',
    flexShrink: 1,
    color: reporterTerrain.onHeader,
  },
  backButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
    backgroundColor: reporterTerrain.headerPressed,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pressed: {
    opacity: 0.7,
  },
});
