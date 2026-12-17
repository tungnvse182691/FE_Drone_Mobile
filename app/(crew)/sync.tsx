import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { CrewContentTransition, CrewPressable as Pressable } from '../../src/components/crew/CrewMotion';
import { MaterialIcons } from '@expo/vector-icons';
import * as SQLite from 'expo-sqlite';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { Card } from '../../src/components/Card';
import { initDatabase, openDatabase } from '../../src/offline/database';
import { decodeOutboxPayload, currentQueueIdentity, sameQueueIdentity, createQueueReader, type QueueIdentity, type OutboxItem } from '../../src/offline/upload-queue';
import { isCrewResourceId, isLegacyRepairQueueEntry } from '../../src/api/crewApi';
import { useAuthStore } from '../../src/store/auth';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { listStoredCrewR4TaskBundles, type CrewR4SqlitePort } from '../../src/api/crewTaskR4BundleStore';
import { listCrewR4WorkDraftRows } from '../../src/api/crewR4WorkDraft';
import { openOfflineJournal, type OfflineJournalRecord } from '../../src/api/crewOfflineJournal';
import { crewTaskFromR4Summary } from '../../src/hooks/useCrewR4TaskFlow';
import { crewTaskDisplayCode } from '../../src/utils/display-code';
import { CrewLocalDraftPanel } from '../../src/components/crew/CrewLocalDraftPanel';
import { CREW_SYNC, CREW_SYNC_DETAILS, CREW_WO_DETAIL } from '../../src/constants/routes';

const OUTBOX_KIND_LABELS: Record<string, string> = {
  // Canonical — Phần 5.3 (bộ 6 OfflineOperationKind)
  FIELD_ACCEPT: 'Tiếp nhận nhiệm vụ hiện trường',
  FIELD_START: 'Bắt đầu đo kiểm hiện trường',
  FIELD_SUBMISSION: 'Nộp kết quả đo / báo lỗi phát sinh',
  REPAIR_ASSESSMENT: 'Đánh giá hạng mục sửa chữa',
  REPAIR_EXECUTION_START: 'Bắt đầu sửa chữa',
  REPAIR_EXECUTION_FINISH: 'Nộp kết quả sửa chữa',
  // Legacy — row cũ ghi trước Phần 5.3 (vẫn hiển thị đúng nhãn)
  DEFECT_REPORT: 'Báo lỗi phát sinh',
  INSPECTION_SUBMIT: 'Nộp kết quả đo',
  REPAIR_START: 'Bắt đầu sửa chữa',
  REPAIR_SUBMIT: 'Nộp kết quả sửa chữa',
};

export function crewQueueStateLabel(state: string): string {
  const labels: Record<string,string> = { DRAFT:'Bản nháp',WAITING_DEPENDENCIES:'Chờ dữ liệu liên quan',READY:'Chờ xử lý',IN_FLIGHT:'Đang xử lý, chưa xác nhận',PAUSED_RETRY:'Đang tạm dừng',UNKNOWN_OUTCOME:'Chưa rõ kết quả',AUTH_REQUIRED:'Cần xác thực lại',BLOCKED_CONTRACT:'Chưa hỗ trợ gửi',CONFLICT:'Cần đối soát dữ liệu',REJECTED:'Máy chủ từ chối',ACKED:'Phản hồi cũ chưa được đối soát' };
  return labels[state] ?? 'Chưa xác nhận kết quả';
}

/** Compatibility guard: classification never mutates durable history. No dispatch capability. */
export async function quarantineLegacyRepairQueue(_db: SQLite.SQLiteDatabase, identity = currentQueueIdentity()): Promise<void> {
  if(!identity || !sameQueueIdentity(identity))throw Error('queue_session_required');
}

/** Legacy classification helper only; it grants no dispatch capability. */
export function crewSyncPayload(item: OutboxItem): Record<string, unknown> {
  const payload: unknown = JSON.parse(decodeOutboxPayload(item));
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || isLegacyRepairQueueEntry(item.kind, payload)) {
    throw new Error('Lệnh sửa chữa cũ đang bị khóa; dữ liệu được giữ để đối soát.');
  }
  return payload as Record<string, unknown>;
}

export type CrewSyncSection = 'overview' | 'queue' | 'downloads' | 'drafts' | 'device' | 'legacy';
type CrewSyncTask = {
  bundle: Awaited<ReturnType<typeof listStoredCrewR4TaskBundles>>[number];
  rows: Awaited<ReturnType<typeof listCrewR4WorkDraftRows>> | null;
};

function draftRowLabel(key: string, index: number) {
  if (key.startsWith('repair:')) return `Hạng mục sửa chữa ${index + 1}`;
  if (key.startsWith('point:')) return `Điểm xác minh ${index + 1}`;
  if (key.startsWith('defect:')) return `Hồ sơ đo kiểm ${index + 1}`;
  const number = Number(key.split(':')[1]);
  return `Ghi nhận ${Number.isSafeInteger(number) && number >= 0 ? number + 1 : index + 1}`;
}
const SECTION_TITLES: Record<CrewSyncSection, string> = { overview: 'Đồng bộ dữ liệu', queue: 'Hàng đợi & lịch sử', downloads: 'Bản tải & khôi phục', drafts: 'Hồ sơ trên thiết bị', device: 'Thiết bị & nhật ký', legacy: 'Hồ sơ cũ cần đối soát' };
export default function CrewSyncScreen({ section = 'overview' }: { section?: CrewSyncSection }) {
  useAuthStore(s=>s.token);useAuthStore(s=>s.user);useAuthStore(s=>s.status);
  const identity=currentQueueIdentity();
  if(!identity||identity.role!=='REPAIR_CREW')return <SafeAreaScreen appearance="crew" header={<AppHeader title="Đồng bộ" subtitle="" />}><View style={styles.sessionNotice}><MaterialIcons name="lock-outline" size={24} color={colors.secondary}/><Text style={styles.sessionText}>Cần phiên đội sửa chữa hợp lệ.</Text></View></SafeAreaScreen>;
  return <CrewSyncContent key={JSON.stringify(identity)} identity={identity} section={section} />;
}
function CrewSyncContent({ identity, section = 'overview' }: { identity: QueueIdentity; section?: CrewSyncSection }) {
  const router = useRouter();
  const dark = useColorScheme?.() === 'dark';
  const [legacyError, setLegacyError] = useState<string | null>(null);
  const [db, setDb] = useState<SQLite.SQLiteDatabase | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [outboxRows, setOutboxRows] = useState<OutboxItem[]>([]);
  const [signedRows, setSignedRows] = useState<OfflineJournalRecord[]>([]);
  const [storedTasks, setStoredTasks] = useState<CrewSyncTask[]>([]);
  const [panelRefreshSignal, setPanelRefreshSignal] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const refreshInFlight = useRef(false);
  const reader = useMemo(() => createQueueReader(identity), [identity]);
  const mounted = useRef(true);
  const active = useCallback(() => mounted.current && sameQueueIdentity(identity), [identity]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; reader.cancel(); };
  }, [reader]);

  useEffect(() => {
    let cancelled = false;
    const open = async () => {
      try {
        const database = openDatabase();
        await initDatabase(database);
        if (!cancelled && active()) setDb(database);
      } catch {
        if (!cancelled && active()) {
          setLegacyError('Không đọc được hồ sơ cũ trên thiết bị.');
          setLoaded(true);
        }
      }
    };
    void open();
    return () => { cancelled = true; };
  }, [active]);

  const reload = useCallback(async () => {
    if (!db || !active()) return;
    const [outbox, signed, stored] = await Promise.allSettled([
      reader.read(db),
      openOfflineJournal(identity, db).then(journal => journal.list()),
      listStoredCrewR4TaskBundles(db as unknown as CrewR4SqlitePort, {
        actorId: identity.actor, environment: identity.environment, role: identity.role,
      }).then(async bundles => {
        if (!active()) return [];
        return Promise.all(bundles.map(async bundle => ({
          bundle, rows: await listCrewR4WorkDraftRows(identity, bundle).catch(() => null),
        })));
      }),
    ]);
    if (active()) {
      if (outbox.status === 'fulfilled' && outbox.value) setOutboxRows(outbox.value);
      if (signed.status === 'fulfilled') setSignedRows(signed.value);
      if (stored.status === 'fulfilled') setStoredTasks(stored.value);
      setLegacyError([outbox, signed, stored].some(result => result.status === 'rejected')
        ? 'Chưa đọc được toàn bộ hồ sơ. Dữ liệu vẫn được giữ trên máy.' : null);
      setLoaded(true);
    }
  }, [db, reader, active, identity]);

  useFocusEffect(useCallback(() => { void reload(); }, [reload]));

  const refresh = async () => {
    if (refreshInFlight.current || !active()) return;
    refreshInFlight.current = true;
    setRefreshing(true);
    setPanelRefreshSignal(value => value + 1);
    try { await reload(); }
    finally {
      refreshInFlight.current = false;
      if (active()) setRefreshing(false);
    }
  };

  const validTasks = useMemo(
    () => storedTasks.filter(({ bundle: { task } }) => isCrewResourceId(task.projectId) && isCrewResourceId(task.taskId)),
    [storedTasks],
  );
  const { pendingCount, rejectedCount, acceptedCount } = useMemo(() => {
    let pending = 0;
    let rejected = 0;
    let accepted = 0;
    for (const { rows } of validTasks) {
      if (!rows) continue;
      for (const { draft } of rows) {
        const receipts = draft.submission?.receipts ?? [];
        const hasRejected = receipts.some(receipt => receipt.status === 'REJECTED');
        const allAccepted = receipts.length > 0 && receipts.every(receipt => receipt.status === 'ACCEPTED');
        if (hasRejected) rejected += 1;
        else if (draft.terminal && allAccepted) accepted += 1;
        else pending += 1;
      }
    }
    return { pendingCount: pending, rejectedCount: rejected, acceptedCount: accepted };
  }, [validTasks]);

  const overviewTone = legacyError || rejectedCount > 0 ? 'danger' : !loaded || pendingCount > 0 ? 'pending' : 'success';
  const emblemBg = overviewTone === 'danger'
    ? (dark ? '#3d1c22' : '#fdecef')
    : overviewTone === 'success'
      ? (dark ? '#173322' : '#eaf7ee')
      : colors.accentSubtle;
  const emblemColor = overviewTone === 'danger'
    ? colors.negative
    : overviewTone === 'success'
      ? colors.positive
      : colors.accentText;
  const emblemIcon: React.ComponentProps<typeof MaterialIcons>['name'] =
    overviewTone === 'danger' ? 'error-outline' : pendingCount > 0 ? 'cloud-upload' : 'cloud-done';
  const overviewHeading = !loaded && !legacyError
    ? 'Đang đọc hàng đợi…'
    : legacyError
      ? 'Chưa đọc đủ dữ liệu'
      : rejectedCount > 0
        ? 'Có hồ sơ cần kiểm tra'
        : pendingCount > 0
          ? 'Có hồ sơ chờ xử lý'
          : 'Hàng đợi trống';
  const overviewNote = !loaded && !legacyError
    ? 'Đang đọc gói nhiệm vụ và hồ sơ đã lưu trên thiết bị.'
    : legacyError
      ? 'Dữ liệu trên thiết bị vẫn được giữ nguyên. Bấm Tải lại để đọc lại.'
      : rejectedCount > 0
        ? 'Có kết quả bị máy chủ từ chối. Mở nhiệm vụ bên dưới để xem lý do và xử lý.'
        : pendingCount > 0
          ? 'Hồ sơ được lưu trên thiết bị. Mở nhiệm vụ bên dưới để gửi hoặc đối soát biên nhận.'
          : 'Chưa có hồ sơ R4 đang chờ gửi. Mở Công việc để nhận và xử lý nhiệm vụ.';

  return (
    <SafeAreaScreen appearance="crew" scroll header={<AppHeader title={SECTION_TITLES[section]} subtitle={section === 'overview' ? 'Hàng đợi trên thiết bị' : ''} showBack={section !== 'overview'} fallbackRoute={CREW_SYNC} />}>
      <CrewContentTransition ready>
        {section === 'overview' ? (
          <Card style={styles.overviewCard}>
            <View style={styles.overviewTop}>
              <View style={[styles.syncEmblem, { backgroundColor: emblemBg }]}>
                {!loaded && !legacyError ? (
                  <ActivityIndicator color={colors.accentText} />
                ) : (
                  <MaterialIcons name={emblemIcon} size={32} color={emblemColor} />
                )}
              </View>
              <View style={styles.overviewBody}>
                <Text accessibilityLiveRegion="polite" accessibilityRole="header" style={styles.overviewTitle}>
                  {overviewHeading}
                </Text>
                <Text style={styles.caption}>{overviewNote}</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Tải lại trạng thái đồng bộ"
                accessibilityState={{ busy: refreshing, disabled: refreshing }} disabled={refreshing} style={styles.refresh} onPress={refresh}>
                {refreshing ? <ActivityIndicator size="small" color={colors.brandGold} /> : <MaterialIcons name="refresh" size={20} color={colors.brandGold} />}
                <Text style={styles.label}>{refreshing ? 'Đang đọc…' : 'Tải lại'}</Text>
              </Pressable>
            </View>
            <View style={styles.metricRow}>
              <View style={styles.metricCell}>
                <Text style={styles.metricValue}>{loaded ? pendingCount : '—'}</Text>
                <Text style={styles.caption}>Đang chờ</Text>
              </View>
              <View style={styles.metricCell}>
                <Text style={[styles.metricValue, rejectedCount > 0 && styles.metricError]}>{loaded ? rejectedCount : '—'}</Text>
                <Text style={styles.caption}>Cần xử lý</Text>
              </View>
              <View style={styles.metricCell}>
                <Text style={styles.metricValue}>{loaded ? acceptedCount : '—'}</Text>
                <Text style={styles.caption}>Đã nhận</Text>
              </View>
            </View>
          </Card>
        ) : (
          <View style={styles.titleRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="Tải lại trạng thái đồng bộ"
              accessibilityState={{ busy: refreshing, disabled: refreshing }} disabled={refreshing} style={styles.refresh} onPress={refresh}>
              {refreshing ? <ActivityIndicator size="small" color={colors.brandGold} /> : <MaterialIcons name="refresh" size={20} color={colors.brandGold} />}
              <Text style={styles.label}>{refreshing ? 'Đang đọc…' : 'Tải lại'}</Text>
            </Pressable>
          </View>
        )}

        {['overview', 'queue', 'downloads'].includes(section) ? <Card style={styles.support}>
          <Text style={styles.sectionTitle}>Nhiệm vụ R4 đã lưu</Text>
          <Text style={styles.caption}>Mở nhiệm vụ để kiểm tra tệp và đối soát tiến độ đồng bộ.</Text>
          {!loaded && !legacyError ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={colors.brandGold} />
              <Text style={styles.caption}>Đang đọc gói nhiệm vụ trên thiết bị…</Text>
            </View>
          ) : null}
          {validTasks.map(({ bundle, rows }) => {
            const task = crewTaskFromR4Summary(bundle.task);
            return <View key={JSON.stringify([task.projectId, task.id])}>
            <Pressable accessibilityRole="button"
              style={styles.supportRow} onPress={() => {
                if (active()) router.push({ pathname: CREW_WO_DETAIL, params: { projectId: task.projectId, id: task.id } });
              }}>
              <View style={styles.supportIcon}><MaterialIcons name="folder-open" size={22} color={colors.accentText} /></View>
              <View style={styles.rowBody}>
                <Text style={styles.label}>{task.title}</Text>
                <Text style={styles.caption}>{crewTaskDisplayCode(task)}</Text>
              </View>
              <MaterialIcons name="chevron-right" size={22} color={colors.secondary} />
            </Pressable>
            {section !== 'downloads' && rows === null ? <Text style={styles.caption}>Chưa đọc được hồ sơ của nhiệm vụ này.</Text> : null}
            {section !== 'downloads' && rows?.map(({ rowKey, draft }, index) => {
              const receipts = draft.submission?.receipts ?? [];
              const rejected = receipts.some(receipt => receipt.status === 'REJECTED');
              const accepted = receipts.length > 0 && receipts.every(receipt => receipt.status === 'ACCEPTED');
              const status = rejected ? 'Có kết quả bị từ chối' : draft.terminal && accepted ? 'Máy chủ đã nhận kết quả'
                : draft.terminal ? 'Xem biên nhận' : draft.submission ? 'Chờ gửi hoặc đối soát' : 'Bản nháp';
              return <Pressable key={rowKey} accessibilityRole="button" style={styles.supportRow} onPress={() => {
                if (!active()) return;
                const recoveryScope = JSON.stringify([bundle.task.assignmentId, bundle.snapshotId, bundle.round, rowKey]);
                router.push({ pathname: CREW_WO_DETAIL, params: { projectId: task.projectId, id: task.id, recoveryScope } });
              }}>
                <MaterialIcons name="description" size={20} color={colors.secondary} />
                <View style={styles.rowBody}>
                  <Text style={styles.label}>{draftRowLabel(rowKey, index)}</Text>
                  <Text style={styles.caption}>{status} · Vòng {bundle.round}</Text>
                </View>
                <MaterialIcons name="chevron-right" size={22} color={colors.secondary} />
              </Pressable>;
            })}
            </View>;
          })}
          {loaded && !validTasks.length ? <Text style={styles.caption}>Chưa có gói nhiệm vụ R4 trên thiết bị.</Text> : null}
        </Card> : null}
        {section === 'overview' || section === 'drafts' ? <CrewLocalDraftPanel identity={identity} refreshSignal={panelRefreshSignal} overview={section === 'overview'} /> : null}
        {section === 'device' ? <Card style={styles.support}>
          <Text style={styles.sectionTitle}>Nhật ký đã lưu</Text>
          <Text style={styles.caption}>Đăng ký thiết bị và ký hồ sơ trong chi tiết nhiệm vụ R4.</Text>
          <Text style={styles.caption}>{signedRows.length} mục nhật ký trên thiết bị</Text>
        </Card> : null}
        {section === 'legacy' || (section === 'overview' && (outboxRows.length > 0 || signedRows.length > 0)) ? <Card style={styles.support}>
          <Text style={styles.sectionTitle}>Hỗ trợ và khôi phục</Text>
          {outboxRows.length > 0 || signedRows.length > 0 ? <>
            {section === 'overview' ? <Pressable accessibilityRole="button" accessibilityLabel="Hồ sơ cũ cần đối soát"
              style={styles.supportRow} onPress={() => { if (active()) router.push({pathname: CREW_SYNC_DETAILS, params: {section: 'legacy'}}); }}>
              <View style={styles.supportIcon}><MaterialIcons name="history" size={22} color={colors.accentText} /></View>
              <Text style={[styles.label, styles.rowBody]}>Lịch sử trên thiết bị ({outboxRows.length + signedRows.length})</Text>
              <MaterialIcons name="chevron-right" size={22} color={colors.secondary} />
            </Pressable> : null}
            {section === 'legacy' ? <View style={styles.legacyList}>
              <Text style={styles.caption}>Các mục này được giữ trên máy để kiểm tra với người phụ trách.</Text>
              {outboxRows.map(row => <View key={row.id} style={styles.legacyItem}>
                <Text style={styles.label}>{OUTBOX_KIND_LABELS[row.kind] ?? 'Thao tác đã lưu'}</Text>
                <Text style={styles.caption}>{crewQueueStateLabel(row.stored_status ?? row.status)}</Text>
                {row.last_error ? <Text style={styles.caption}>Lần xử lý trước chưa hoàn tất.</Text> : null}
                {!/^[a-f0-9]{64}$/i.test(row.checksum_sha256 ?? '') ? <Text style={styles.caption}>Cần kiểm tra tính toàn vẹn của hồ sơ.</Text> : null}
              </View>)}
              {signedRows.map(row => <View key={`signed:${row.id}`} style={styles.legacyItem}>
                <Text style={styles.label}>Nhật ký đã lưu</Text>
                <Text style={styles.caption}>{row.phase === 'RECONCILED' ? 'Đã đối soát' :
                  row.phase === 'RECEIVED' ? 'Có phản hồi, chờ đối soát' :
                  row.phase === 'PREPARED' ? 'Đã chuẩn bị trên máy' : crewQueueStateLabel(row.phase)}</Text>
              </View>)}
            </View> : null}
          </> : section === 'legacy' && !legacyError ? <Text style={styles.caption}>Chưa có hồ sơ cũ cần đối soát.</Text> : null}
        </Card> : null}
        {legacyError ? <View style={styles.sessionNotice}>
          <MaterialIcons name="error-outline" size={20} color={colors.negative} />
          <Text accessibilityLiveRegion="polite" style={styles.sessionText}>{legacyError}</Text>
        </View> : null}
      </CrewContentTransition>
    </SafeAreaScreen>
  );
}

const styles = StyleSheet.create({
  sessionNotice: { padding: spacing.md, flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg },
  sessionText: { ...typography.bodyMd, color: colors.secondary, flex: 1 },
  overviewCard: { gap: spacing.md, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, marginBottom: spacing.md },
  overviewTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  syncEmblem: { width: 64, height: 64, borderRadius: 22, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  overviewBody: { flex: 1, minWidth: 140, gap: 4 },
  overviewTitle: { ...typography.titleLg, color: colors.neutral, letterSpacing: -0.4 },
  metricRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  metricCell: { flex: 1, minWidth: 84, padding: spacing.sm, gap: 2, borderRadius: radius.md, backgroundColor: colors.shell },
  metricValue: { ...typography.titleLg, color: colors.neutral, fontVariant: ['tabular-nums'] },
  metricError: { color: colors.negative },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center', justifyContent: 'flex-end', marginBottom: spacing.sm },
  refresh: { minWidth: 48, minHeight: 48, flexDirection: 'row', gap: spacing.xs, paddingHorizontal: spacing.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  support: { gap: spacing.sm, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, marginBottom: spacing.md },
  supportIcon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.lg, backgroundColor: colors.accentSubtle },
  sectionTitle: { ...typography.titleMd, color: colors.neutral },
  supportRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
  rowBody: { flex: 1, minWidth: 0 },
  label: { ...typography.labelLg, color: colors.neutral },
  caption: { ...typography.caption, color: colors.secondary },
  legacyList: { gap: spacing.md },
  legacyItem: { gap: spacing.sm, borderTopWidth: 1, borderColor: colors.divider, paddingTop: spacing.md },
});
