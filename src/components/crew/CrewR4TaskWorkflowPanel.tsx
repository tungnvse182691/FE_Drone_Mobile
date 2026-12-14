import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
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
import { useCrewR4TaskFlow } from '../../hooks/useCrewR4TaskFlow';
import { uuidv4 } from '../../utils/uuid';

function formatDateTimeVn(value?: string | null): string {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Chưa có thời gian hợp lệ';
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
    return 'Chưa có thời gian hợp lệ';
  }
}

function r4StateLabel(state: string): string {
  const map: Record<string, string> = {
    OFFERED: 'Chờ nhận nhiệm vụ',
    AWAITING_REPLACEMENT: 'Chờ phân công thay thế',
    ACCEPTED: 'Đã nhận nhiệm vụ',
    IN_PROGRESS: 'Đang thực hiện',
    SUBMITTED: 'Đã nộp hồ sơ',
    COMPLETED: 'Hoàn thành nhiệm vụ',
    DECLINED: 'Đã từ chối',
    CANCELLED: 'Đã hủy',
  };
  return map[state.toUpperCase()] ?? state;
}

function r4KindLabel(kind: string): string {
  const map: Record<string, string> = {
    SURVEY: 'Khảo sát tuyến',
    MEASURE: 'Đo kiểm hiện trường',
    FIELD: 'Xác minh hiện trường',
    NORMAL: 'Sửa chữa theo kế hoạch',
  };
  return map[kind.toUpperCase()] ?? kind;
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
  // Digest raw bytes as base64 or hex via expo-crypto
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

export function CrewR4TaskWorkflowPanel({
  projectId,
  taskId,
}: {
  projectId: string;
  taskId: string;
}) {
  const flow = useCrewR4TaskFlow(projectId, taskId);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [deviceId] = useState(() => uuidv4());

  const detail = flow.detail;
  const actions = detail?.actions ?? [];
  const canAccept = actions.includes('ACCEPT');
  const canDecline = actions.includes('DECLINE');
  const canDownload =
    actions.includes('DOWNLOAD') ||
    actions.includes('WORK') ||
    ['ACCEPTED', 'IN_PROGRESS'].includes((detail?.state ?? '').toUpperCase());

  const pendingCount =
    (flow.progress?.pendingDefectIds.length ?? 0) +
    (flow.progress?.pendingVerificationTargetIds.length ?? 0);

  return (
    <SafeAreaScreen
      appearance="crew"
      scroll
      header={<AppHeader subtitle="Chi tiết nhiệm vụ" showBack fallbackRoute="/(crew)/tasks" />}
    >
      {flow.loading && !detail && !flow.bundleRecord ? (
        <Card style={styles.card}>
          <ActivityIndicator color={colors.secondary} />
          <Text style={[typography.bodyMd, styles.muted]}>Đang tải chi tiết nhiệm vụ (M02)…</Text>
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
        <Card style={styles.card}>
          <View style={styles.headerRow}>
            <Text style={[typography.titleMd, styles.title]}>{r4KindLabel(detail.kind)}</Text>
            <CrewTaskStatus status={detail.state} label={r4StateLabel(detail.state)} />
          </View>
          <Text style={[typography.caption, styles.muted]}>Mã nhiệm vụ: {detail.taskId}</Text>
          <Text style={[typography.caption, styles.muted]}>Hạn xử lý: {formatDateTimeVn(detail.endsAt)}</Text>
          <Text style={[typography.caption, styles.muted]}>
            Chính sách ghim: {detail.revisionId} · Số lần chuyển: {detail.transferCount}
          </Text>
          {detail.transferCount > 0 && !canDecline ? (
            <Text style={[typography.bodyMd, styles.muted]}>
              Phân công thay thế chỉ có quyền Nhận nhiệm vụ.
            </Text>
          ) : null}

          <View style={styles.actionsWrap}>
            {canAccept ? (
              <Button
                appearance="warm"
                variant="primary"
                title="Nhận nhiệm vụ"
                loading={flow.busy}
                disabled={flow.busy}
                onPress={() => {
                  void flow.accept(deviceId, true);
                }}
              />
            ) : null}

            {canDecline ? (
              !declineOpen ? (
                <Button
                  appearance="warm"
                  variant="secondary"
                  title="Từ chối nhiệm vụ"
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
            ) : null}
          </View>
        </Card>
      ) : null}

      {canDownload || flow.bundleRecord ? (
        <Card style={styles.card}>
          <Text style={[typography.titleMd, styles.title]}>Gói dữ liệu ngoại tuyến (M05/M06)</Text>
          <Text style={[typography.bodyMd, styles.muted]}>
            Trạng thái:{' '}
            {flow.bundleRecord?.offlineReady
              ? 'Sẵn sàng làm việc ngoại tuyến'
              : 'Chưa đầy đủ dữ liệu ngoại tuyến'}
          </Text>
          {flow.missingFileIds.length > 0 ? (
            <Text style={[typography.caption, styles.errorText]}>
              Thiếu hoặc chưa xác minh {flow.missingFileIds.length} ảnh tham chiếu:{' '}
              {flow.missingFileIds.join(', ')}
            </Text>
          ) : null}
          <Button
            appearance="warm"
            variant="secondary"
            title={flow.bundleRecord ? 'Tải lại gói M05/M06' : 'Tải gói M05 & ảnh tham chiếu M06'}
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
        </Card>
      ) : null}

      {detail && ['ACCEPTED', 'IN_PROGRESS', 'SUBMITTED'].includes(detail.state.toUpperCase()) ? (
        <Card style={styles.card}>
          <Text style={[typography.titleMd, styles.title]}>Tiến độ & Hoàn tất (M08/M09/M10)</Text>
          <Button
            appearance="warm"
            variant="secondary"
            title="Kiểm tra tiến độ máy chủ (M08)"
            loading={flow.busy}
            disabled={flow.busy}
            onPress={() => {
              void flow.loadProgress();
            }}
          />
          {flow.progress ? (
            <View style={styles.progressBox}>
              <Text style={[typography.caption, styles.muted]}>
                Vòng: {flow.progress.round} · Lỗi chờ: {flow.progress.pendingDefectIds.length} · Điểm xác minh chờ:{' '}
                {flow.progress.pendingVerificationTargetIds.length}
              </Text>
              <Text style={[typography.caption, styles.muted]}>
                Kết quả bắt buộc vòng này: {flow.progress.requiredResultIds.length} · Tuyến đã mở:{' '}
                {flow.progress.routeReleased ? 'Có' : 'Chưa (chờ Giám sát W31)'}
              </Text>
            </View>
          ) : null}

          {detail.kind.toUpperCase() === 'SURVEY' ? (
            <Button
              appearance="warm"
              variant="primary"
              title="Hoàn tất khảo sát (0 lỗi)"
              loading={flow.busy}
              disabled={flow.busy}
              onPress={() => {
                void flow.completeSurveyZeroFindings();
              }}
            />
          ) : null}

          {detail.kind.toUpperCase() === 'NORMAL' ? (
            <Button
              appearance="warm"
              variant="primary"
              title="Nộp kết quả sửa chữa (M10)"
              loading={flow.busy}
              disabled={flow.busy || !flow.progress || pendingCount > 0}
              onPress={() => {
                void flow.submitNormalRound();
              }}
            />
          ) : null}
        </Card>
      ) : null}
    </SafeAreaScreen>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm, marginBottom: spacing.md },
  errorCard: { borderLeftWidth: 3, borderLeftColor: colors.error },
  noticeCard: { borderLeftWidth: 3, borderLeftColor: colors.primary },
  headerRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  title: { color: colors.neutral, flexShrink: 1 },
  muted: { color: colors.secondary },
  errorText: { color: colors.error, flex: 1 },
  noticeText: { color: colors.neutral },
  actionsWrap: { gap: spacing.sm, marginTop: spacing.xs },
  declineBox: { gap: spacing.sm, paddingTop: spacing.xs },
  progressBox: { gap: 4, padding: spacing.sm, borderRadius: radius.md, backgroundColor: colors.surfaceAlt },
});
