import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaScreen } from '../SafeAreaScreen';
import { AppHeader } from '../AppHeader';
import { fieldMeasurementTitle } from '../../utils/crew-field-presentation';
import { Button } from '../Button';
import { openDatabase } from '../../offline/database';
import { decodeFieldDraft } from '../../api/crewFieldDraft';
import type { CrewLocalDraftSummary } from '../../api/crewLocalDrafts';
import { sameQueueIdentity, type QueueIdentity } from '../../offline/upload-queue';
import { radius, spacing, warmTypography as typography } from '../../design-tokens';
import { createCrewStyles } from './crewTheme';

/** Exact retained row, read-only. Never selects a different generation, restores,
 * reads media bytes or interprets a stored command as its current outcome. */
export async function readCrewDraftPresentation(identity: QueueIdentity, row: CrewLocalDraftSummary) {
  const guard = () => { if (identity.role !== 'REPAIR_CREW' || !sameQueueIdentity(identity)) throw Error('crew_session_changed'); };
  guard();
  const key = `t05b:${JSON.stringify([identity.environment, identity.actor, row.projectId, row.taskId])}`;
  if (row.id !== key && !row.id.startsWith(key + ':')) throw Error('field_draft_invalid');
  const stored = await openDatabase().getFirstAsync<{payload: string}>(
    'SELECT payload FROM local_draft WHERE id = ? AND kind = ?', row.id, 'T05B_FIELD');
  guard();
  if (!stored) throw Error('field_draft_invalid');
  const draft = decodeFieldDraft(stored.payload);
  if (draft.actor !== identity.actor || draft.environment !== identity.environment ||
      draft.projectId !== row.projectId || draft.taskId !== row.taskId || typeof draft.scope !== 'string') throw Error('field_draft_invalid');
  const scoped = key + ':' + JSON.stringify(draft.scope);
  if (row.id !== key && row.id !== scoped && !row.id.startsWith(scoped + ':')) throw Error('field_draft_invalid');
  if (draft.scope !== identity.scope) {
    const claims = JSON.parse(draft.scope);
    if (!Array.isArray(claims) || claims.length !== 2 || claims[0] !== identity.actor || typeof claims[1] !== 'string' || !claims[1]) throw Error('field_draft_invalid');
  }
  return {
    measurements: draft.measurements.map(m => ({ type: m.type, value: m.value, unit: m.unit })),
    photos: draft.captures.map(c => ({ purpose: c.purpose, capturedAt: c.capturedAt, verified: c.verified === true })),
  };
}

export function CrewDraftPreview({ identity, row, onClose }: { identity: QueueIdentity; row: CrewLocalDraftSummary; onClose: () => void }) {
  const { colors, styles } = useStyles();
  const [content, setContent] = useState<Awaited<ReturnType<typeof readCrewDraftPresentation>> | null>(null);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setContent(null); setError(false);
    void readCrewDraftPresentation(identity, row).then(value => {
      if (active && sameQueueIdentity(identity)) setContent(value);
    }).catch(() => { if (active && sameQueueIdentity(identity)) setError(true); });
    return () => { active = false; };
  }, [identity, row, revision]);
  if (!sameQueueIdentity(identity)) return null;

  return <Modal visible animationType="none" onRequestClose={onClose}>
    <StatusBar style="light"/>
    <SafeAreaScreen appearance="crew" scroll header={<AppHeader subtitle="Chi tiết bản lưu" showBack onBack={onClose}/> }>
      <View style={styles.heading}>
        <Text style={styles.title}>{row.taskCode || 'Bản lưu trên thiết bị'}</Text>
        <Text style={styles.caption}>{row.taskKind || 'Chưa có loại nhiệm vụ trong bản lưu'}</Text>
        {!row.taskCode ? <Text style={styles.caption}>Chưa lưu mã nhiệm vụ · Tham chiếu: {row.taskId}</Text> : null}
        <Text style={styles.caption}>Nội dung bản lưu gốc · chỉ xem. Kết quả đồng bộ hiện hành nằm trong Hàng đợi & lịch sử.</Text>
        {row.updatedAt ? <Text style={styles.caption}>Lưu lúc {new Date(row.updatedAt).toLocaleString('vi-VN')}</Text> : null}
      </View>
      {error ? <View style={styles.section}><Text style={styles.caption}>Không đọc được bản lưu này. Dữ liệu vẫn được giữ trên máy.</Text><Button appearance="warm" variant="secondary" title="Đọc lại bản lưu" onPress={() => setRevision(n => n + 1)}/></View> : !content ? <ActivityIndicator color={colors.brandGold} accessibilityLabel="Đang đọc bản lưu"/> : <>
        <View style={styles.section}><Text style={styles.subtitle}>Số đo · {content.measurements.length}</Text>
          {!content.measurements.length ? <Text style={styles.caption}>Chưa có số đo trong bản lưu này.</Text> : null}
          {content.measurements.map((m, i) => <View key={i} style={styles.item}><Text style={styles.label}>{fieldMeasurementTitle(m.type)}</Text><Text style={styles.caption}>{m.value === null ? 'Chưa đo' : `${m.value} ${m.unit}`}</Text></View>)}
        </View>
        <View style={styles.section}><Text style={styles.subtitle}>Ảnh · {content.photos.length}</Text>
          {!content.photos.length ? <Text style={styles.caption}>Chưa có ảnh trong bản lưu này.</Text> : null}
          {content.photos.map((p, i) => <View key={i} style={styles.item}><Text style={styles.label}>Ảnh {i + 1} · {p.purpose === 'BEFORE' ? 'Trước sửa' : p.purpose === 'AFTER' ? 'Sau sửa' : 'Đo kiểm'}</Text><Text style={styles.caption}>{p.verified ? 'Đã xác minh trong bản lưu' : 'Chưa có xác minh trong bản lưu'}</Text>{p.capturedAt ? <Text style={styles.caption}>{new Date(p.capturedAt).toLocaleString('vi-VN')}</Text> : null}</View>)}
        </View>
      </>}
    </SafeAreaScreen>
  </Modal>;
}

const useStyles = createCrewStyles(({ colors, tones }) => {
  const styles = StyleSheet.create({
    heading: { padding: spacing.md, gap: spacing.sm, borderRadius: radius.lg, borderWidth:1,borderColor:colors.accentBorder,backgroundColor: colors.accentSubtle, marginBottom: spacing.md },
    section: { backgroundColor: colors.surfaceWarm, borderWidth:1,borderColor:colors.border,padding: spacing.md, borderRadius: radius.lg, gap: spacing.md, marginBottom: spacing.md },
    title: { ...typography.titleLg, color: colors.neutral },
    subtitle: { ...typography.titleMd, color: colors.neutral },
    label: { ...typography.labelLg, color: colors.neutral },
    caption: { ...typography.bodyMd, color: colors.secondary },
    item: { gap: spacing.xs, paddingTop: spacing.sm, borderTopWidth: 1, borderColor: colors.border },
  });
  return { colors, styles };
});
