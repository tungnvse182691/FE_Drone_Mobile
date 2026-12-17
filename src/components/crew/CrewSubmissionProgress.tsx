import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { radius, spacing, warmColors as colors, warmTypography as typography } from '../../design-tokens';
import type { CrewR4SubmissionProgress } from '../../hooks/useCrewR4TaskFlow';
import { UploadShimmer } from '../UploadShimmer';

const labels = {
  preparing: 'Đang chuẩn bị hồ sơ…',
  reconciling: 'Đang đồng bộ hồ sơ đã lưu…',
  transferring: 'Đang tải ảnh lên…',
  verifying: 'Đang xác minh ảnh…',
  submitting: 'Đang gửi và đối soát kết quả…',
};

function formatBytes(bytes: number) {
  const amount = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 1 });
  if (bytes >= 1_000_000) return `${amount(bytes / 1_000_000)} MB`;
  if (bytes >= 1000) return `${amount(bytes / 1000)} KB`;
  return `${bytes} B`;
}

export function CrewSubmissionProgress({ progress, running, checkingSaved = false }: {
  progress: CrewR4SubmissionProgress | null;
  running: boolean;
  checkingSaved?: boolean;
}) {
  const [fillWidth, setFillWidth] = useState(0);
  const phase = progress?.phase ?? (checkingSaved ? 'reconciling' : 'preparing');
  const transfer = progress?.phase === 'submitting' ? progress.transfer : progress;
  const percent = transfer?.totalBytes ? Math.floor(transfer.acknowledgedBytes * 100 / transfer.totalBytes) : null;
  return (
    <View style={styles.root}>
      <View style={styles.row} accessibilityLiveRegion="polite">
        {running ? <ActivityIndicator size="small" color={colors.primary} testID="crew-work-spinner" /> : null}
        <Text style={[typography.labelLg, styles.title]}>{running ? labels[phase]
          : phase === 'verifying' ? 'Đang chờ xác minh ảnh' : 'Tiến độ ảnh đã tải'}</Text>
        {percent !== null ? <Text style={[typography.labelLg, styles.amount]}>{percent}%</Text> : null}
      </View>
      {transfer && percent !== null ? <>
        <View accessibilityRole="progressbar" accessibilityLabel="Dung lượng ảnh đã tải"
          accessibilityValue={{ min: 0, max: 100, now: percent }} style={styles.track}>
          <View onLayout={event => setFillWidth(event.nativeEvent.layout.width)}
            style={[styles.fill, { width: `${transfer.acknowledgedBytes * 100 / transfer.totalBytes}%` }]}>
            {running && phase === 'transferring' && fillWidth > 0 ? <UploadShimmer width={fillWidth} /> : null}
          </View>
        </View>
        <View style={styles.row}>
          <Text style={[typography.caption, styles.title]}>{running && transfer.activePhotos.length
            ? `Ảnh ${transfer.activePhotos.join(', ')} / ${transfer.totalPhotos}` : `${transfer.totalPhotos} ảnh`}</Text>
          <Text style={[typography.caption, styles.amount]}>
            {formatBytes(transfer.acknowledgedBytes)} / {formatBytes(transfer.totalBytes)}
          </Text>
        </View>
      </> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  title: { color: colors.neutral, flex: 1 },
  amount: { color: colors.neutral, fontVariant: ['tabular-nums'] },
  track: { height: 8, borderRadius: radius.full, backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radius.full, backgroundColor: colors.primary, overflow: 'hidden' },
});
