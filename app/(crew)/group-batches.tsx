import React, { useCallback, useState } from 'react';
import { ActivityIndicator, BackHandler, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { normalRoute } from '../../src/api/crewNormalDispatch';
import type { CrewProject } from '../../src/api/crewApi';
import { batchReadError, fieldRoute, type CrewBatch } from '../../src/api/defectGroups';
import { AppHeader } from '../../src/components/AppHeader';
import { Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { CREW_TASKS } from '../../src/constants/routes';
import { spacing, warmColors as colors, warmTypography as type } from '../../src/design-tokens';
import { useBatchProjects, useCrewBatch, useCrewBatches, useNormalGroups, useNormalGroup } from '../../src/hooks/useCrewGroupBatch';
import { currentQueueIdentity, sameQueueIdentity, type QueueIdentity } from '../../src/offline/upload-queue';
import { useAuthStore } from '../../src/store/auth';
import { RoleCode } from '../../src/types/enums';
import { fieldMeasurementTitle, fieldTaskStatusLabel, formatVietnamDateTime } from '../../src/utils/crew-field-presentation';

const measurements = ['', 'DepressionDepth', 'SlabFaultingHeight', 'ShoulderErosionExtent', 'Area', 'DepressionLength', 'DepressionWidth'];
const shortId = (id: string) => id.slice(0, 8).toUpperCase();

export function formatMeasurementScope(raw: unknown): string | null {
  if (raw == null) return null;
  let value: unknown = raw;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return trimmed;
    try {
      value = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const scope = value as Record<string, unknown>;
    const parts = [scope.description, scope.instructions]
      .filter((text): text is string => typeof text === 'string' && !!text.trim())
      .map(text => text.trim());
    return parts.length > 0 ? parts.join(' · ') : null;
  }
  return null;
}

export default function GroupBatchesScreen() {
  const auth = useAuthStore(state => state);
  const owner = auth.user?.role_code === RoleCode.REPAIR_CREW ? currentQueueIdentity() : null;
  if (owner?.role !== RoleCode.REPAIR_CREW) {
    return <SafeAreaScreen appearance="crew" header={<AppHeader showBack subtitle="Lô đo" fallbackRoute={CREW_TASKS} />}>
      <Text style={styles.body}>Vui lòng đăng nhập bằng tài khoản đội sửa chữa.</Text>
    </SafeAreaScreen>;
  }
  return <BatchBrowser key={JSON.stringify([owner.partition, owner.scope])} owner={owner} />;
}

function BatchBrowser({ owner }: { owner: QueueIdentity }) {
  const [project, setProject] = useState<CrewProject>();
  const [batchId, setBatchId] = useState<string>();
  const [repairs, setRepairs] = useState(false);
  const [focused, setFocused] = useState(false);
  const back = useCallback(() => {
    if (batchId) setBatchId(undefined);
    else if (project) setProject(undefined);
    else return false;
    return true;
  }, [batchId, project]);

  useFocusEffect(useCallback(() => {
    setFocused(true);
    const listener = BackHandler.addEventListener('hardwareBackPress', back);
    return () => { listener.remove(); setFocused(false); };
  }, [back]));

  return <SafeAreaScreen appearance="crew" contentContainerStyle={styles.fill} header={
    <AppHeader showBack fallbackRoute={CREW_TASKS} onBack={project ? back : undefined}
      subtitle={batchId ? (repairs ? 'Chi tiết nhóm sửa chữa' : 'Chi tiết lô đo') : project ? project.name : 'Phân công · Chọn dự án'} />
  }>
    {project && !batchId ? <View style={styles.tabs} accessibilityRole="tablist">
      {['Lô đo', 'Nhóm sửa chữa'].map((text, i) => <Pressable key={text} accessibilityRole="tab"
        accessibilityState={{ selected: repairs === !!i }} onPress={() => setRepairs(!!i)}
        style={[styles.tab, repairs === !!i && styles.activeTab]}>
        <Text style={repairs === !!i ? styles.accent : styles.body}>{text}</Text>
      </Pressable>)}
    </View> : null}
    {focused && sameQueueIdentity(owner) ? !project
      ? <Projects owner={owner} select={setProject} />
      : repairs ? batchId
        ? <RepairGroup owner={owner} project={project.projectId} id={batchId} />
        : <RepairGroups owner={owner} project={project.projectId} select={setBatchId} />
      : batchId
        ? <Detail owner={owner} projectId={project.projectId} batchId={batchId} />
        : <Batches owner={owner} project={project} select={setBatchId} />
      : null}
  </SafeAreaScreen>;
}

function Row({ title, label, onPress, children }: {
  title: string; label: string; onPress: () => void; children?: React.ReactNode;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={({ pressed }) => pressed && styles.pressed}>
    <Card style={styles.row}>
      <View style={styles.copy}>
        <Text style={styles.title}>{title}</Text>
        {children}
      </View>
      <MaterialIcons name="chevron-right" size={22} color={colors.accentText} />
    </Card>
  </Pressable>;
}

function SectionIntro({ title, description }: { title: string; description: string }) {
  return <Card style={styles.intro}>
    <View style={styles.introIcon}>
      <MaterialIcons name="format-list-bulleted" size={20} color={colors.accentText} />
    </View>
    <View style={styles.copy}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.body}>{description}</Text>
    </View>
  </Card>;
}

function ReadState({ error, retry }: { error?: unknown; retry: () => void }) {
  return error ? <Card style={styles.copy}>
    <Text accessibilityLiveRegion="polite" style={styles.body}>{batchReadError(error)}</Text>
    <Button appearance="warm" variant="secondary" title="Tải lại" onPress={retry} />
  </Card> : <ActivityIndicator accessibilityLabel="Đang tải" color={colors.primary} />;
}

type PageQuery<T> = {
  data?: { pages: { items: T[]; nextCursor: string | null }[] };
  error: unknown; isFetching: boolean; isFetchingNextPage: boolean; hasNextPage: boolean;
  refetch: () => unknown; fetchNextPage: () => unknown;
};

function Pages<T>({ query, empty, id, row, header }: {
  query: PageQuery<T>; empty: string; id: (item: T) => string; row: (item: T) => React.ReactElement;
  header?: React.ReactElement;
}) {
  const refresh = () => { void query.refetch(); };
  if (query.error || !query.data || (query.isFetching && !query.isFetchingNextPage)) {
    return <ReadState error={query.error} retry={refresh} />;
  }
  const cursors = new Set<string>();
  const rows = new Map<string, T>();
  for (const page of query.data.pages) {
    if (page.nextCursor !== null) {
      if (!page.nextCursor || cursors.has(page.nextCursor)) {
        return <ReadState error={Error('crew_batch_invalid')} retry={refresh} />;
      }
      cursors.add(page.nextCursor);
    }
    for (const item of page.items) {
      if (rows.has(id(item))) return <ReadState error={Error('crew_batch_invalid')} retry={refresh} />;
      rows.set(id(item), item);
    }
  }
  return <FlatList data={[...rows.values()]} keyExtractor={id} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.list}
    onRefresh={refresh} refreshing={false} renderItem={({ item }) => row(item)}
    ListHeaderComponent={header}
    ListEmptyComponent={<Text style={styles.body}>{empty}</Text>}
    ListFooterComponent={query.hasNextPage ? <Button appearance="warm" variant="secondary" title="Xem thêm"
      loading={query.isFetchingNextPage} onPress={() => { void query.fetchNextPage(); }} /> : undefined} />;
}

function Projects({ owner, select }: { owner: QueueIdentity; select: (project: CrewProject) => void }) {
  const query = useBatchProjects(owner);
  return <Pages query={query} id={project => project.projectId} empty="Chưa có dự án được giao."
    header={<SectionIntro title="Phân công của bạn" description="Chọn dự án để xem lô đo và nhóm sửa chữa được giao." />}
    row={project => <Row title={project.name} label={'Xem lô đo · ' + project.name}
      onPress={() => { if (sameQueueIdentity(owner)) select(project); }}>
      <Text style={styles.code}>{project.projectCode}</Text>
      <Text style={styles.body}>Xem lô đo và nhóm sửa chữa</Text>
    </Row>} />;
}

function Summary({ batch }: { batch: CrewBatch }) {
  const { assignedCount, submittedCount, pmConfirmedCount, reworkCount, pmReviewedCount, cancelledCount } = batch.progress;
  return <>
    {batch.parentBatchId ? <Text style={styles.badge}>Lô bổ sung · từ {shortId(batch.parentBatchId)}</Text> : null}
    <Text style={styles.code}>Nhóm hư hỏng · {shortId(batch.groupId)}</Text>
    <Text style={styles.body}>Hạn đo · {formatVietnamDateTime(batch.dueAt)}</Text>
    <View style={styles.progressRow}>
      <View style={styles.progressStat}>
        <Text style={styles.progressValue}>{submittedCount}/{assignedCount}</Text>
        <Text style={styles.progressLabel}>đã nộp</Text>
      </View>
      <View style={styles.progressStat}>
        <Text style={styles.progressValue}>{pmConfirmedCount}</Text>
        <Text style={styles.progressLabel}>đã xác nhận</Text>
      </View>
      <View style={styles.progressStat}>
        <Text style={styles.progressValue}>{pmReviewedCount}</Text>
        <Text style={styles.progressLabel}>đã xem xét</Text>
      </View>
      {cancelledCount > 0 ? <View style={styles.progressStat}>
        <Text style={styles.progressValue}>{cancelledCount}</Text>
        <Text style={styles.progressLabel}>đã hủy</Text>
      </View> : null}
      {reworkCount > 0 ? <View style={styles.progressStat}>
        <Text style={styles.warningValue}>{reworkCount}</Text>
        <Text style={styles.progressLabel}>cần bổ sung</Text>
      </View> : null}
    </View>
  </>;
}

function Batches({ owner, project, select }: {
  owner: QueueIdentity; project: CrewProject; select: (id: string) => void;
}) {
  const query = useCrewBatches(owner, { projectId: project.projectId });
  return <Pages query={query} id={batch => batch.id} empty="Bạn chưa được giao lô đo nào trong dự án này."
    header={<SectionIntro title="Các lô trong dự án" description={`${project.name} · ${project.projectCode}. Mở một lô để xem tiến độ và đi vào từng điểm đo.`} />}
    row={batch => <Row title={'Lô đo · ' + shortId(batch.id)}
      label={`Mở lô đo ${shortId(batch.id)}, đã nộp ${batch.progress.submittedCount} trên ${batch.progress.assignedCount}, hạn ${formatVietnamDateTime(batch.dueAt)}`}
      onPress={() => { if (sameQueueIdentity(owner)) select(batch.id); }}>
      <Summary batch={batch} />
    </Row>} />;
}

function Detail({ owner, projectId, batchId }: { owner: QueueIdentity; projectId: string; batchId: string }) {
  const router = useRouter();
  const query = useCrewBatch(owner, projectId, batchId);
  const batch = query.data;
  const refresh = () => { void query.refetch(); };
  if (query.error || query.isFetching || !batch) return <ReadState error={query.error} retry={refresh} />;
  return <FlatList data={batch.items} keyExtractor={item => item.id} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.list}
    onRefresh={refresh} refreshing={false}
    ListHeaderComponent={<Card style={styles.copy}>
      <Text style={styles.eyebrow}>LÔ ĐO {shortId(batch.id)}</Text>
      <Text style={styles.title}>Các điểm đang được giao cho bạn</Text>
      <Summary batch={batch} />
      {batch.instructions ? <Text style={styles.body}>{batch.instructions}</Text> : null}
    </Card>}
    renderItem={({ item, index }) => <Row title={`Điểm ${index + 1} · ${shortId(item.defectId)}`}
      label={`Mở nhiệm vụ đo điểm ${index + 1}, ${fieldTaskStatusLabel(item.status)}, ${fieldMeasurementTitle(measurements[item.requiredMeasurementType])}`}
      onPress={() => { if (sameQueueIdentity(owner)) router.push(fieldRoute(batch, item)); }}>
      <Text style={styles.accent}>{fieldTaskStatusLabel(item.status)}</Text>
      <Text style={styles.body}>{fieldMeasurementTitle(measurements[item.requiredMeasurementType])}</Text>
      {item.instructions && item.instructions !== batch.instructions ? <Text style={styles.body}>{item.instructions}</Text> : null}
      <Text style={styles.code}>Nhiệm vụ · {shortId(item.fieldTaskId)}</Text>
      {formatMeasurementScope(item.measurementScope) ? (
        <Text style={styles.body}>{formatMeasurementScope(item.measurementScope)}</Text>
      ) : null}
    </Row>} />;
}

function RepairGroups({ owner, project, select }: { owner: QueueIdentity; project: string; select: (id: string) => void }) {
  const query = useNormalGroups(owner, project);
  return <Pages query={query} id={group => group.id} empty="Chưa có nhóm sửa chữa được giao."
    row={group => <Row title={group.name} label={`Mở nhóm ${group.name}`}
      onPress={() => { if (sameQueueIdentity(owner)) select(group.id); }}>
      <Text style={styles.body}>{group.members.filter(m => m.confirmed).length}/{group.members.length} điểm đã xác nhận</Text>
    </Row>} />;
}

function RepairGroup({ owner, project, id }: { owner: QueueIdentity; project: string; id: string }) {
  const router = useRouter();
  const query = useNormalGroup(owner, project, id);
  const group = query.data;
  const refresh = () => { void query.refetch(); };
  if (query.error || query.isFetching || !group) return <ReadState error={query.error} retry={refresh} />;
  return <FlatList data={group.members} keyExtractor={item => item.itemId} contentContainerStyle={styles.list}
    onRefresh={refresh} refreshing={false} ListHeaderComponent={<Text style={styles.title}>{group.name}</Text>}
    renderItem={({ item, index }) => {
      const route = normalRoute(group, item);
      const title = `Điểm ${index + 1} · ${shortId(item.itemId)}`;
      const status = <Text style={styles.body}>{item.confirmed ? 'Đã xác nhận' : 'Chưa xác nhận'}</Text>;
      return route ? <Row title={title} label={`Mở nhiệm vụ ${title}`}
        onPress={() => { if (sameQueueIdentity(owner)) router.push(route); }}>{status}</Row>
        : <Card><Text style={styles.title}>{title}</Text>{status}<Text style={styles.body}>Chưa có nhiệm vụ khả dụng.</Text></Card>;
    }} />;
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', gap: spacing.xs, paddingVertical: spacing.xs },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: 16 },
  activeTab: { backgroundColor: colors.accentSoft },
  fill: { flex: 1, paddingVertical: 0 },
  list: { gap: spacing.sm, paddingVertical: spacing.sm, paddingBottom: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48 },
  copy: { flexShrink: 1, flexGrow: 1, minWidth: 0, gap: spacing.xs },
  intro: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, marginBottom: spacing.xs },
  introIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.75 },
  title: { ...type.titleMd, color: colors.neutral },
  eyebrow: { ...type.labelSm, color: colors.secondary, letterSpacing: 0.6 },
  body: { ...type.bodyMd, color: colors.secondary },
  code: { ...type.labelSm, color: colors.accentText },
  accent: { ...type.labelLg, color: colors.accentText },
  badge: { ...type.labelSm, color: colors.accentText },
  progressRow: { flexWrap: 'wrap', flexDirection: 'row', gap: spacing.md, paddingTop: spacing.xs },
  progressStat: { minWidth: 72 },
  progressValue: { ...type.titleMd, color: colors.neutral },
  warningValue: { ...type.titleMd, color: colors.accentText },
  progressLabel: { ...type.labelSm, color: colors.secondary },
});
