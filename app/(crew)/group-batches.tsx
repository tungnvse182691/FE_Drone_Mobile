import React, { useCallback, useState } from 'react';
import { ActivityIndicator, BackHandler, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { measurementNote } from '../../src/utils/crew-chainage';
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
      subtitle={batchId ? (repairs ? 'Chi tiết nhóm sửa chữa' : 'Chi tiết lô đo') : project ? project.name : 'Chọn dự án'} />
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

function Heading({ title, detail }: { title: string; detail: string }) {
  return <View style={styles.line}><Text accessibilityRole="header" style={[styles.title,styles.flex]}>{title}</Text><Text style={styles.caption}>{detail}</Text></View>;
}

function Status({ label }: { label: string }) {
  const done = ['Đã nộp','Đã hoàn tất','Đã xác nhận'].includes(label);
  const active = label === 'Đang đo' || label === 'Đã nhận';
  return <Text style={[styles.pill, done && styles.done, active && styles.active]}>{label}</Text>;
}

function batchLabel(batch: CrewBatch) {
  const p = batch.progress;
  if (p.reworkCount) return 'Cần bổ sung';
  if (p.assignedCount && p.cancelledCount === p.assignedCount) return 'Đã hủy';
  const total = p.assignedCount - p.cancelledCount;
  if (total > 0 && p.completedCount === total) return 'Đã hoàn tất';
  if (total > 0 && p.submittedCount === total) return 'Đã nộp';
  return p.submittedCount || batch.items.some(i => i.status === 'InProgress') ? 'Đang đo' : 'Được giao';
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

function Pages<T>({ query, empty, id, row, header, filter }: {
  query: PageQuery<T>; empty: string; id: (item: T) => string; row: (item: T) => React.ReactElement;
  header?: React.ReactElement; filter?: (item:T) => boolean;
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
  return <FlatList keyboardShouldPersistTaps="handled" data={[...rows.values()].filter(item => !filter || filter(item))} keyExtractor={id} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.list}
    onRefresh={refresh} refreshing={false} renderItem={({ item }) => row(item)}
    ListHeaderComponent={header}
    ListEmptyComponent={<Text style={styles.body}>{empty}</Text>}
    ListFooterComponent={query.hasNextPage ? <Button appearance="warm" variant="secondary" title="Xem thêm"
      loading={query.isFetchingNextPage} onPress={() => { void query.fetchNextPage(); }} /> : undefined} />;
}

function Projects({ owner, select }: { owner: QueueIdentity; select: (project: CrewProject) => void }) {
  const query = useBatchProjects(owner);
  const [search, setSearch] = useState('');
  const term = search.trim().toLocaleLowerCase('vi');
  const matches = (project: CrewProject) => `${project.name} ${project.projectCode}`.toLocaleLowerCase('vi').includes(term);
  const count = query.data?.pages.reduce((sum,page) => sum + page.items.filter(matches).length, 0) ?? 0;
  return <Pages query={query} id={project => project.projectId} filter={matches}
    empty={term ? 'Không tìm thấy trong các dự án đã tải.' : 'Chưa có dự án được giao.'}
    header={<View style={styles.searchHeader}>
      <View style={styles.search}><MaterialIcons name="search" size={21} color={colors.secondary}/>
        <TextInput style={[styles.body,styles.flex]} placeholderTextColor={colors.muted} placeholder="Tìm tên hoặc mã dự án" accessibilityLabel="Tìm tên hoặc mã dự án" value={search} onChangeText={setSearch} autoCorrect={false}/>
        {search ? <Pressable accessibilityRole="button" accessibilityLabel="Xóa tìm kiếm" hitSlop={10} onPress={()=>setSearch('')}><MaterialIcons name="close" size={22} color={colors.secondary}/></Pressable> : null}
      </View>
      <Heading title="Dự án được giao" detail={`${count} dự án${query.hasNextPage ? ' đã tải' : ''}`} />
    </View>}
    row={project => <Pressable accessibilityRole="button" accessibilityLabel={'Xem lô đo · ' + project.name} style={({pressed})=>pressed && styles.pressed}
      onPress={() => { if (sameQueueIdentity(owner)) select(project); }}>
      <Card style={styles.row}><View style={styles.introIcon}><MaterialIcons name="folder-open" size={22} color={colors.primaryDark}/></View>
        <View style={styles.copy}><Text style={styles.title}>{project.name}</Text><Text style={styles.caption}>{project.projectCode}</Text></View>
        <MaterialIcons name="chevron-right" size={22} color={colors.primaryDark}/></Card>
    </Pressable>} />;
}

function Summary({ batch }: { batch: CrewBatch }) {
  const { assignedCount, submittedCount, pmConfirmedCount, reworkCount, pmReviewedCount, cancelledCount } = batch.progress;
  return <>
    <View style={styles.line}><Text style={[styles.title,styles.flex]}>Lô đo · {shortId(batch.id)}</Text><Status label={batchLabel(batch)}/></View>
    {batch.parentBatchId ? <Text style={styles.badge}>Lô bổ sung · từ {shortId(batch.parentBatchId)}</Text> : null}
    <Text style={styles.caption}>Nhóm hư hỏng · {shortId(batch.groupId)}</Text>
    <View style={styles.line}><MaterialIcons name="schedule" size={16} color={colors.secondary}/><Text style={[styles.caption,styles.flex]}>Hạn đo · {formatVietnamDateTime(batch.dueAt)}</Text></View>
    <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{min:0,max:assignedCount,now:submittedCount}}><View style={[styles.fillBar,{width:assignedCount ? `${Math.min(100,100*submittedCount/assignedCount)}%` : '0%'}]}/></View>
    <View style={styles.progressRow}>
      <View style={styles.progressStat}>
        <Text style={styles.progressValue}>{submittedCount}/{assignedCount}</Text>
        <Text style={styles.progressLabel}>Đã nộp</Text>
      </View>
      <View style={styles.progressStat}>
        <Text style={styles.progressValue}>{pmConfirmedCount}</Text>
        <Text style={styles.progressLabel}>Đã xác nhận</Text>
      </View>
      <View style={styles.progressStat}>
        <Text style={styles.progressValue}>{pmReviewedCount}</Text>
        <Text style={styles.progressLabel}>Đã xem xét</Text>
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
    header={<Heading title="Lô đo được giao" detail={project.projectCode}/>}
    row={batch => <Pressable accessibilityRole="button" style={({pressed})=>pressed && styles.pressed}
      accessibilityLabel={`Mở lô đo ${shortId(batch.id)}, đã nộp ${batch.progress.submittedCount} trên ${batch.progress.assignedCount}, hạn ${formatVietnamDateTime(batch.dueAt)}`}
      onPress={() => { if (sameQueueIdentity(owner)) select(batch.id); }}>
      <Card style={styles.panel}><Summary batch={batch}/><View style={styles.link}><Text style={[styles.accent,styles.flex]}>Xem {batch.items.length} điểm đo</Text><MaterialIcons name="chevron-right" size={22} color={colors.primaryDark}/></View></Card>
    </Pressable>} />;
}

function Detail({ owner, projectId, batchId }: { owner: QueueIdentity; projectId: string; batchId: string }) {
  const router = useRouter();
  const query = useCrewBatch(owner, projectId, batchId);
  const batch = query.data;
  const refresh = () => { void query.refetch(); };
  if (query.error || query.isFetching || !batch) return <ReadState error={query.error} retry={refresh} />;
  return <FlatList data={batch.items} keyExtractor={item => item.id} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.list}
    onRefresh={refresh} refreshing={false}
    ListHeaderComponent={<View style={styles.searchHeader}><Card style={styles.panel}>
      <Summary batch={batch} />
      {batch.instructions?.trim() ? <Text style={styles.body}>{batch.instructions.trim()}</Text> : null}
    </Card><Heading title="Điểm đo" detail={`${batch.items.length} điểm`}/></View>}
    renderItem={({ item, index }) => {
      const note = measurementNote(item.instructions);
      const extra = (note?.instructions ?? item.instructions)?.trim();
      const scope = formatMeasurementScope(item.measurementScope);
      const status = item.status === 'InProgress' ? 'Đang đo' : item.status === 'NewAssigned' ? 'Mới giao' : fieldTaskStatusLabel(item.status);
      const measure = fieldMeasurementTitle(measurements[item.requiredMeasurementType]);
      return <Pressable accessibilityRole="button" style={({pressed})=>pressed && styles.pressed}
        accessibilityLabel={`Mở nhiệm vụ đo điểm ${index + 1}, ${status}, ${measure}${note ? `, lý trình ${note.station} m` : ''}`}
        onPress={() => { if (sameQueueIdentity(owner)) router.push(fieldRoute(batch, item)); }}>
        <Card style={styles.panel}><View style={styles.line}>
          <View style={styles.number}><Text style={styles.accent}>{String(index+1).padStart(2,'0')}</Text></View>
          <View style={styles.flex}><Text style={styles.title}>Điểm {index+1}</Text><Text style={styles.caption}>{shortId(item.defectId)}</Text></View>
          <Status label={status}/><MaterialIcons name="chevron-right" size={20} color={colors.primaryDark}/>
        </View>
        <View style={styles.line}><Text style={[styles.measure,styles.flex]}>{measure}</Text>{note && <Text style={styles.accent}>Lý trình {note.station} m</Text>}</View>
        <View style={styles.line}><Text style={[styles.caption,styles.flex]}>{note ? `${note.segment ? `Đoạn ${note.segment} · ` : ''}Cách đầu tuyến ${note.offset} m` : 'Nhiệm vụ'}</Text><Text style={styles.caption}>{shortId(item.fieldTaskId)}</Text></View>
        {extra && extra !== batch.instructions?.trim() ? <Text style={styles.body}>{extra}</Text> : null}
        {scope && scope !== extra && scope !== item.instructions ? <Text style={styles.body}>{scope}</Text> : null}
        </Card></Pressable>;
    }} />;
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
  tabs: { flexDirection: 'row', marginVertical: spacing.sm, backgroundColor: colors.divider, borderRadius: 16, padding: spacing.xs },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: 16 },
  activeTab: { backgroundColor: colors.surface },
  fill: { flex: 1, paddingVertical: 0 },
  list: { gap: spacing.sm, paddingVertical: spacing.sm, paddingBottom: spacing.lg },
  row: { borderWidth: 1, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48 },
  copy: { flexShrink: 1, flexGrow: 1, minWidth: 0, gap: spacing.xs },
  flex: {flex:1,minWidth:0},
  panel: {gap:spacing.sm,borderWidth:1,borderColor:colors.border,borderRadius:16},
  line: {flexDirection:'row',alignItems:'center',gap:spacing.sm},
  searchHeader: {gap:spacing.md,marginBottom:spacing.xs},
  search: {flexDirection:'row',alignItems:'center',gap:spacing.sm,paddingHorizontal:spacing.md,minHeight:48,borderWidth:1,borderColor:colors.border,borderRadius:14,backgroundColor:colors.surface},
  number: {width:36,height:36,borderRadius:12,alignItems:'center',justifyContent:'center',backgroundColor:colors.accentSubtle},
  link: {flexDirection:'row',alignItems:'center',paddingTop:spacing.sm,marginTop:spacing.xs,borderTopWidth:1,borderColor:colors.divider},
  pill: {...type.labelSm,paddingHorizontal:spacing.sm,paddingVertical:spacing.xs,borderRadius:20,color:colors.primaryDark,backgroundColor:colors.accentSubtle,maxWidth:'48%'},
  done: {backgroundColor:colors.completedSurface,color:colors.completedText},
  active: {backgroundColor:colors.inProgressSurface,color:colors.inProgressText},
  caption:{...type.caption,color:colors.secondary},measure:{...type.labelLg,color:colors.neutral},
  track:{height:7,borderRadius:4,backgroundColor:colors.divider,overflow:'hidden'},fillBar:{height:7,backgroundColor:colors.primary,borderRadius:4},
  introIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.75 },
  title: { ...type.titleMd, color: colors.neutral },
  body: { ...type.bodyMd, color: colors.secondary },
  accent: { ...type.labelLg, color: colors.accentText },
  badge: { ...type.labelSm, color: colors.accentText },
  progressRow: { flexWrap: 'wrap', flexDirection: 'row', gap: spacing.xs, paddingTop: spacing.xs },
  progressStat: { flex: 1, minWidth: 70, alignItems:'center' },
  progressValue: { ...type.titleMd, color: colors.neutral },
  warningValue: { ...type.titleMd, color: colors.accentText },
  progressLabel: { ...type.labelSm, color: colors.secondary },
});
