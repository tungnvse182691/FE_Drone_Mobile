import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system';
import * as Crypto from 'expo-crypto';
import { SafeAreaScreen } from '../SafeAreaScreen';
import { AppHeader } from '../AppHeader';
import { Card } from '../Card';
import { Button } from '../Button';
import { InputField } from '../InputField';
import { CrewTaskStatus } from '../CrewTaskStatus';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../design-tokens';
import { useCrewR4TaskFlow, type UseCrewR4TaskFlowState } from '../../hooks/useCrewR4TaskFlow';
import type { CrewR4TaskDetail, M08ProgressResponse } from '../../api/crewTaskR4Api';
import type { CrewR4StoredBundleRecord } from '../../api/crewTaskR4BundleStore';
import { displayCode } from '../../utils/display-code';
import { uuidv4 } from '../../utils/uuid';
import { CREW_FIELD_REVIEW, CREW_SYNC } from '../../constants/routes';

function formatDateTimeVn(value?: string | null): string {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Chưa có hạn';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(value));
  } catch {
    return 'Chưa có hạn';
  }
}

function r4StateLabel(state: string): string {
  const map: Record<string, string> = {
    OFFERED: 'Chờ nhận nhiệm vụ',
    AWAITING_REPLACEMENT: 'Chờ phân công thay thế',
    ACCEPTED: 'Đã nhận nhiệm vụ',
    IN_PROGRESS: 'Đang thực hiện',
    SUPPLEMENTREQUIRED: 'Cần sửa lại',
    SUBMITTED: 'Chờ gửi / Đã nộp',
    COMPLETED: 'Hoàn thành nhiệm vụ',
    DECLINED: 'Đã từ chối',
    REJECTED: 'Đã từ chối',
    CANCELLED: 'Đã hủy',
  };
  return map[state.toUpperCase()] ?? 'Đang cập nhật';
}

function r4KindLabel(kind: string): string {
  const map: Record<string, string> = {
    SURVEY: 'Khảo sát tuyến',
    MEASURE: 'Đo kiểm hiện trường',
    FIELD: 'Xác minh hiện trường',
    NORMAL: 'Sửa chữa theo kế hoạch',
  };
  return map[kind.toUpperCase()] ?? 'Nhiệm vụ hiện trường';
}

function r4KindIcon(kind: string): keyof typeof MaterialIcons.glyphMap {
  switch (kind.toUpperCase()) {
    case 'SURVEY':
      return 'explore';
    case 'MEASURE':
      return 'straighten';
    case 'FIELD':
      return 'fact-check';
    case 'NORMAL':
      return 'construction';
    default:
      return 'assignment';
  }
}

export type CrewR4ActionDescriptor =
  | { kind: 'accept'; label: 'Nhận nhiệm vụ'; allowDecline: boolean }
  | { kind: 'prepare_offline'; label: 'Chuẩn bị ngoại tuyến' }
  | {
      kind: 'work';
      label:
        | 'Xem yêu cầu sửa lại'
        | 'Mở chuyến khảo sát'
        | 'Xem gói sửa chữa'
        | 'Xác minh điểm'
        | 'Đo tại hiện trường';
      route: string;
    }
  | { kind: 'sync_queue'; label: 'Xem hàng đợi'; route: string }
  | { kind: 'timeline'; label: 'Xem nhật ký' }
  | { kind: 'none'; label: null };

/**
 * Pure state-to-CTA resolver matching RoadGuard-Crew-Preview-390.html lines 2913–2924.
 * Exactly ONE primary action per task state.
 */
export function resolveCrewR4PrimaryAction(
  detail: Pick<CrewR4TaskDetail, 'state' | 'kind' | 'actions'>,
  bundleRecord: Pick<CrewR4StoredBundleRecord, 'offlineReady'> | null,
  progress: Pick<M08ProgressResponse, 'reworkDefectIds'> | null = null,
): CrewR4ActionDescriptor {
  const upperState = detail.state.toUpperCase();
  const upperKind = detail.kind.toUpperCase();
  const actions = detail.actions ?? [];

  if (upperState === 'OFFERED' || actions.includes('ACCEPT')) {
    return {
      kind: 'accept',
      label: 'Nhận nhiệm vụ',
      allowDecline: actions.includes('DECLINE'),
    };
  }

  const editable = ['ACCEPTED', 'IN_PROGRESS', 'INPROGRESS', 'SUPPLEMENTREQUIRED'].includes(upperState);
  if (editable) {
    if (!bundleRecord?.offlineReady) {
      return { kind: 'prepare_offline', label: 'Chuẩn bị ngoại tuyến' };
    }
    if (upperState === 'SUPPLEMENTREQUIRED' || (progress?.reworkDefectIds?.length ?? 0) > 0) {
      return { kind: 'work', label: 'Xem yêu cầu sửa lại', route: '/(crew)/repair-correction' };
    }
    if (upperKind === 'SURVEY') {
      return { kind: 'work', label: 'Mở chuyến khảo sát', route: '/(crew)/field-discovery' };
    }
    if (upperKind === 'NORMAL') {
      return { kind: 'work', label: 'Xem gói sửa chữa', route: '/(crew)/progress' };
    }
    if (upperKind === 'FIELD') {
      return { kind: 'work', label: 'Xác minh điểm', route: CREW_FIELD_REVIEW };
    }
    return { kind: 'work', label: 'Đo tại hiện trường', route: CREW_FIELD_REVIEW };
  }

  if (upperState === 'SUBMITTED' || upperState === 'QUEUED') {
    return { kind: 'sync_queue', label: 'Xem hàng đợi', route: CREW_SYNC };
  }

  if (upperState === 'DECLINED' || upperState === 'REJECTED') {
    return { kind: 'none', label: null };
  }

  return { kind: 'timeline', label: 'Xem nhật ký' };
}

function buildTimelineSteps(
  detail: CrewR4TaskDetail,
  bundleRecord: CrewR4StoredBundleRecord | null,
): string[] {
  const steps = ['PM giao nhiệm vụ'];
  const upper = detail.state.toUpperCase();
  if (!['OFFERED', 'DECLINED', 'REJECTED', 'CANCELLED'].includes(upper)) {
    steps.push(
      bundleRecord?.offlineReady
        ? 'Crew nhận việc và đã tải đủ dữ liệu ngoại tuyến'
        : 'Crew đã nhận việc',
    );
  }
  if (upper === 'SUPPLEMENTREQUIRED') {
    steps.push('PM yêu cầu sửa lại');
  }
  if (['DECLINED', 'REJECTED', 'CANCELLED', 'SUBMITTED', 'COMPLETED'].includes(upper)) {
    steps.push(r4StateLabel(detail.state));
  }
  return steps;
}

async function defaultDownloadEvidenceBytes(contentUrl: string): Promise<Uint8Array> {
  const resp = await fetch(contentUrl);
  if (!resp.ok) {
    throw new Error(`evidence_download_failed:${resp.status}`);
  }
  const buf = await resp.arrayBuffer();
  return new Uint8Array(buf);
}

async function defaultSha256Bytes(bytes: Uint8Array): Promise<string> {
  const hexInput = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, hexInput);
}

async function defaultWriteEvidenceFile(
  fileId: string,
  bytes: Uint8Array,
  mediaType: string,
): Promise<string> {
  const ext = mediaType.includes('png') ? 'png' : 'jpg';
  const dir = `${(FileSystem as { documentDirectory?: string }).documentDirectory ?? ''}crew-r4-evidence/`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
  const dest = `${dir}${fileId}.${ext}`;
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 = typeof btoa === 'function' ? btoa(binary) : '';
  await FileSystem.writeAsStringAsync(dest, base64, { encoding: 'base64' as never });
  return dest;
}

export interface CrewR4TaskWorkflowPanelProps {
  projectId: string;
  taskId: string;
  presentation?: 'screen' | 'sheet';
  onClose?: () => void;
  flowOverride?: UseCrewR4TaskFlowState;
}

export function CrewR4TaskWorkflowPanel({
  projectId,
  taskId,
  presentation = 'screen',
  onClose,
  flowOverride,
}: CrewR4TaskWorkflowPanelProps) {
  const router = useRouter();
  const hookFlow = useCrewR4TaskFlow(flowOverride ? '' : projectId, flowOverride ? '' : taskId);
  const flow = flowOverride ?? hookFlow;
  const [declineOpen, setDeclineOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [referenceOpen, setReferenceOpen] = useState(false);
  const [deviceId] = useState(() => uuidv4());

  const detail = flow.detail;
  const codeLabel = detail ? displayCode(detail.taskId, { prefix: 'FIELD' }) : 'Chi tiết nhiệm vụ';
  const primaryAction = detail
    ? resolveCrewR4PrimaryAction(detail, flow.bundleRecord, flow.progress)
    : null;
  const upperState = (detail?.state ?? '').toUpperCase();
  const upperKind = (detail?.kind ?? '').toUpperCase();
  const editable = ['ACCEPTED', 'IN_PROGRESS', 'INPROGRESS', 'SUPPLEMENTREQUIRED'].includes(upperState);
  const dueMs = detail?.endsAt ? Date.parse(detail.endsAt) : NaN;
  const isOverdue = Number.isFinite(dueMs) && dueMs < Date.now() && !['COMPLETED', 'DECLINED', 'REJECTED', 'CANCELLED'].includes(upperState);
  const refCount = flow.bundleRecord?.bundle.evidenceRefs.length ?? 0;
  const showReferenceButton =
    editable &&
    Boolean(flow.bundleRecord?.offlineReady) &&
    ['MEASURE', 'FIELD'].includes(upperKind) &&
    refCount > 0;
  const sectionCount = flow.bundleRecord?.bundle.route.sections.length ?? 0;

  const navigateWithTask = (pathname: string) => {
    onClose?.();
    router.push({ pathname: pathname as never, params: { id: taskId, projectId } });
  };

  const body = (
    <View style={styles.bodyWrap}>
      {flow.loading && !detail && !flow.bundleRecord ? (
        <Card style={styles.card}>
          <ActivityIndicator color={colors.secondary} />
          <Text style={[typography.bodyMd, styles.muted]}>Đang tải thông tin nhiệm vụ…</Text>
        </Card>
      ) : null}

      {flow.error ? (
        <Card style={[styles.card, styles.errorCard]}>
          <View style={styles.row}>
            <MaterialIcons name="error-outline" size={22} color={colors.error} />
            <Text style={[typography.bodyMd, styles.errorText]} accessibilityRole="alert">
              {flow.error.message}
            </Text>
          </View>
          <Button
            appearance="warm"
            variant="primary"
            title="Thử lại"
            loading={flow.loading}
            disabled={flow.loading || flow.busy}
            onPress={() => {
              void flow.refresh();
            }}
          />
        </Card>
      ) : null}

      {flow.notice ? (
        <Card style={[styles.card, styles.noticeCard]}>
          <Text style={[typography.bodyMd, styles.noticeText]} accessibilityLiveRegion="polite">
            {flow.notice}
          </Text>
        </Card>
      ) : null}

      {detail ? (
        <>
          {/* Header: icon + mode + title (matching RoadGuard-Crew-Preview-390.html line 2550) */}
          <Card style={styles.card}>
            <View style={styles.assignmentHeader}>
              <View style={styles.glyphBox}>
                <MaterialIcons name={r4KindIcon(detail.kind)} size={22} color={colors.primaryDark} />
              </View>
              <View style={styles.headerTextCol}>
                <Text style={[typography.caption, styles.muted]}>{r4KindLabel(detail.kind)}</Text>
                <Text style={[typography.titleMd, styles.title]}>{codeLabel}</Text>
                {sectionCount > 0 ? (
                  <Text style={[typography.caption, styles.muted]}>
                    Tuyến được giao · {sectionCount} đoạn tuyến
                  </Text>
                ) : null}
              </View>
            </View>

            {/* Task facts (matching RoadGuard-Crew-Preview-390.html line 2555) */}
            <View style={styles.factsBox}>
              <View style={styles.factRow}>
                <Text style={[typography.bodyMd, styles.muted]}>Trạng thái</Text>
                <CrewTaskStatus status={detail.state} label={r4StateLabel(detail.state)} />
              </View>
              {detail.assignedAt ? (
                <View style={styles.factRow}>
                  <Text style={[typography.bodyMd, styles.muted]}>Giao lúc</Text>
                  <Text style={[typography.bodyMd, styles.factValue]}>
                    {formatDateTimeVn(detail.assignedAt)}
                  </Text>
                </View>
              ) : null}
              <View style={styles.factRow}>
                <Text style={[typography.bodyMd, styles.muted]}>
                  {isOverdue ? 'Quá hạn' : 'Hạn nộp'}
                </Text>
                <Text style={[typography.bodyMd, isOverdue ? styles.lateValue : styles.factValue]}>
                  {formatDateTimeVn(detail.endsAt)}
                </Text>
              </View>
              {editable ? (
                <View style={styles.factRow}>
                  <Text style={[typography.bodyMd, styles.muted]}>Ngoại tuyến</Text>
                  <Text
                    style={[
                      typography.labelSm,
                      flow.bundleRecord?.offlineReady ? styles.readyValue : styles.pendingValue,
                    ]}
                  >
                    {flow.bundleRecord?.offlineReady ? 'Sẵn sàng' : 'Chưa tải đủ'}
                  </Text>
                </View>
              ) : null}
            </View>

            {isOverdue ? (
              <Text style={[typography.caption, styles.muted]}>
                Vẫn có thể nộp kết quả. Thời gian trễ sẽ được ghi nhận.
              </Text>
            ) : null}

            {/* Reference photo button (matching line 2564) */}
            {showReferenceButton ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Xem ảnh đối chiếu của quản lý"
                style={({ pressed }) => [styles.referenceLink, pressed && styles.pressed]}
                onPress={() => setReferenceOpen((v) => !v)}
              >
                <MaterialIcons name="photo-library" size={22} color={colors.primaryDark} />
                <View style={styles.headerTextCol}>
                  <Text style={[typography.labelLg, styles.title]}>Ảnh đối chiếu</Text>
                  <Text style={[typography.caption, styles.muted]}>
                    PM gửi ({refCount} ảnh) · Không tính vào bộ ảnh
                  </Text>
                </View>
                <MaterialIcons name={referenceOpen ? 'expand-less' : 'open-in-full'} size={18} color={colors.secondary} />
              </Pressable>
            ) : null}

            {referenceOpen && showReferenceButton ? (
              <View style={styles.subPanel}>
                <Text style={[typography.bodyMd, styles.muted]}>
                  Đã xác minh đủ {refCount} ảnh đối chiếu ngoại tuyến trên thiết bị cho nhiệm vụ này.
                </Text>
              </View>
            ) : null}

            {/* Offline prep checklist when awaiting bundle (matching line 2572) */}
            {primaryAction?.kind === 'prepare_offline' ? (
              <View style={styles.prepList}>
                <View style={styles.prepRow}>
                  <MaterialIcons name="check-circle" size={18} color={colors.success} />
                  <Text style={[typography.bodyMd, styles.factValue]}>Đã nhận nhiệm vụ</Text>
                </View>
                <View style={styles.prepRow}>
                  <MaterialIcons name="map" size={18} color={colors.secondary} />
                  <Text style={[typography.bodyMd, styles.factValue]}>Tuyến và điểm được giao</Text>
                </View>
                <View style={styles.prepRow}>
                  <MaterialIcons name="menu-book" size={18} color={colors.secondary} />
                  <Text style={[typography.bodyMd, styles.factValue]}>Chính sách lúc giao</Text>
                </View>
                {upperKind !== 'SURVEY' ? (
                  <View style={styles.prepRow}>
                    <MaterialIcons name="photo-camera" size={18} color={colors.secondary} />
                    <Text style={[typography.bodyMd, styles.factValue]}>
                      {flow.missingFileIds.length > 0
                        ? `Ảnh đối chiếu của PM (còn thiếu ${flow.missingFileIds.length} ảnh)`
                        : 'Ảnh đối chiếu của PM'}
                    </Text>
                  </View>
                ) : null}
                <Text style={[typography.caption, styles.muted]}>
                  Tải đủ dữ liệu trước khi ra hiện trường.
                </Text>
              </View>
            ) : null}

            {/* Primary CTA strictly matching RoadGuard-Crew-Preview-390.html lines 2913-2924 */}
            <View style={styles.actionsWrap}>
              {primaryAction?.kind === 'accept' ? (
                <>
                  <Text style={[typography.caption, styles.muted]}>
                    Nhận khi có mạng. Tải đủ dữ liệu để làm ngoại tuyến.
                  </Text>
                  <Button
                    appearance="warm"
                    variant="primary"
                    title={primaryAction.label}
                    loading={flow.busy}
                    disabled={flow.busy}
                    onPress={() => {
                      void flow.accept(deviceId, true);
                    }}
                  />
                  {primaryAction.allowDecline ? (
                    !declineOpen ? (
                      <Button
                        appearance="warm"
                        variant="text"
                        title="Từ chối"
                        disabled={flow.busy}
                        onPress={() => setDeclineOpen(true)}
                      />
                    ) : (
                      <View style={styles.declineBox}>
                        <InputField
                          label="Lý do từ chối"
                          value={declineReason}
                          onChangeText={setDeclineReason}
                          placeholder="Nhập lý do không thể nhận nhiệm vụ"
                        />
                        <Button
                          appearance="warm"
                          variant="primary"
                          title="Xác nhận từ chối"
                          loading={flow.busy}
                          disabled={flow.busy || !declineReason.trim()}
                          onPress={() => {
                            void flow.decline(declineReason.trim()).then(() => {
                              setDeclineOpen(false);
                              setDeclineReason('');
                            });
                          }}
                        />
                      </View>
                    )
                  ) : (
                    <Text style={[typography.caption, styles.muted]}>
                      Phân công thay thế · Chỉ nhận việc.
                    </Text>
                  )}
                </>
              ) : null}

              {primaryAction?.kind === 'prepare_offline' ? (
                <Button
                  appearance="warm"
                  variant="primary"
                  title={primaryAction.label}
                  loading={flow.busy}
                  disabled={flow.busy}
                  onPress={() => {
                    void flow.downloadBundle({
                      downloadBytes: defaultDownloadEvidenceBytes,
                      writeLocalFile: defaultWriteEvidenceFile,
                      sha256Bytes: defaultSha256Bytes,
                    });
                  }}
                />
              ) : null}

              {primaryAction?.kind === 'work' ? (
                <>
                  <Button
                    appearance="warm"
                    variant="primary"
                    title={primaryAction.label}
                    disabled={flow.busy}
                    onPress={() => navigateWithTask(primaryAction.route)}
                  />
                  <View style={styles.pairRow}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Bản đồ"
                      style={({ pressed }) => [styles.pairBtn, pressed && styles.pressed]}
                      onPress={() => navigateWithTask('/(crew)/task-map')}
                    >
                      <MaterialIcons name="map" size={18} color={colors.neutral} />
                      <Text style={[typography.labelLg, styles.pairBtnText]}>Bản đồ</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Nhật ký"
                      style={({ pressed }) => [styles.pairBtn, pressed && styles.pressed]}
                      onPress={() => setTimelineOpen((v) => !v)}
                    >
                      <MaterialIcons name="schedule" size={18} color={colors.neutral} />
                      <Text style={[typography.labelLg, styles.pairBtnText]}>Nhật ký</Text>
                    </Pressable>
                  </View>
                  {upperKind === 'SURVEY' ? (
                    <Button
                      appearance="warm"
                      variant="text"
                      title="Kết thúc chuyến không phát hiện lỗi"
                      loading={flow.busy}
                      disabled={flow.busy}
                      onPress={() => {
                        void flow.completeSurveyZeroFindings();
                      }}
                    />
                  ) : null}
                </>
              ) : null}

              {primaryAction?.kind === 'sync_queue' ? (
                <>
                  <Button
                    appearance="warm"
                    variant="primary"
                    title={primaryAction.label}
                    onPress={() => {
                      onClose?.();
                      router.push(CREW_SYNC);
                    }}
                  />
                  <Button
                    appearance="warm"
                    variant="secondary"
                    title="Xem nhật ký"
                    onPress={() => setTimelineOpen((v) => !v)}
                  />
                </>
              ) : null}

              {primaryAction?.kind === 'timeline' ? (
                <Button
                  appearance="warm"
                  variant="secondary"
                  title={primaryAction.label}
                  onPress={() => setTimelineOpen((v) => !v)}
                />
              ) : null}
            </View>

            {/* Inline timeline matching RoadGuard-Crew-Preview-390.html line 2930 */}
            {timelineOpen ? (
              <View style={styles.subPanel}>
                <Text style={[typography.labelLg, styles.title]}>Nhật ký thực hiện</Text>
                {buildTimelineSteps(detail, flow.bundleRecord).map((step, idx) => (
                  <View key={`${idx}-${step}`} style={styles.timelineRow}>
                    <View style={styles.timelineDot} />
                    <Text style={[typography.bodyMd, styles.factValue]}>{step}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </Card>
        </>
      ) : null}
    </View>
  );

  if (presentation === 'sheet') {
    return (
      <View style={styles.sheetContainer}>
        <View style={styles.sheetHandle} />
        <View style={styles.sheetTopBar}>
          <Text style={[typography.titleLg, styles.title]}>{codeLabel}</Text>
          {onClose ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Đóng chi tiết nhiệm vụ"
              style={styles.sheetCloseBtn}
              onPress={onClose}
            >
              <MaterialIcons name="close" size={22} color={colors.neutral} />
            </Pressable>
          ) : null}
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetScroll}>
          {body}
        </ScrollView>
      </View>
    );
  }

  return (
    <SafeAreaScreen
      appearance="crew"
      scroll
      header={<AppHeader subtitle={codeLabel} showBack fallbackRoute="/(crew)/tasks" />}
    >
      {body}
    </SafeAreaScreen>
  );
}

const styles = StyleSheet.create({
  bodyWrap: { gap: spacing.sm },
  card: { gap: spacing.sm, marginBottom: spacing.md },
  errorCard: { borderLeftWidth: 3, borderLeftColor: colors.error },
  noticeCard: { borderLeftWidth: 3, borderLeftColor: colors.primary },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  assignmentHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  glyphBox: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextCol: { flex: 1, minWidth: 0, gap: 2 },
  title: { color: colors.neutral, flexShrink: 1 },
  muted: { color: colors.secondary },
  errorText: { color: colors.error, flex: 1 },
  noticeText: { color: colors.neutral },
  factsBox: {
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  factRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  factValue: { color: colors.neutral, flexShrink: 1 },
  lateValue: { color: colors.error, fontFamily: 'Roboto-Medium' },
  readyValue: { color: colors.success },
  pendingValue: { color: colors.primaryDark },
  referenceLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 56,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt,
  },
  prepList: {
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
  },
  prepRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  actionsWrap: { gap: spacing.sm, marginTop: spacing.xs },
  pairRow: { flexDirection: 'row', gap: spacing.sm },
  pairBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
  },
  pairBtnText: { color: colors.neutral },
  declineBox: { gap: spacing.sm, paddingTop: spacing.xs },
  subPanel: {
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
  },
  timelineRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  timelineDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  pressed: { opacity: 0.85 },
  sheetContainer: {
    maxHeight: '88%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 12,
  },
  sheetHandle: {
    width: 42,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.border,
    alignSelf: 'center',
    marginBottom: 8,
  },
  sheetTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  sheetCloseBtn: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetScroll: { paddingHorizontal: 16, paddingBottom: 24 },
});
