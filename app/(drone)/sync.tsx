import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import * as SQLite from 'expo-sqlite';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { Card } from '../../src/components/Card';
import { operatorAppearance } from '../../src/components/drone/appearance';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';

import { initDatabase, openDatabase } from '../../src/offline/database';
import { currentQueueIdentity, sameQueueIdentity, createQueueReader, queueChecksumLabel, type QueueIdentity, type OutboxItem } from '../../src/offline/upload-queue';
import { useAuthStore } from '../../src/store/auth';
import { LocalState } from '../../src/types/enums';
import { useOperatorReadScope } from '../../src/hooks/useOperatorReadScope';
import { listDroneB6RecoveryItems, type DroneB6RecoveryItem } from '../../src/api/droneB6Journal';
import { DRONE_REQUEST_DETAIL } from '../../src/constants/routes';
import { displayCode } from '../../src/utils/display-code';

const RECOVERY_LABELS: Record<DroneB6RecoveryItem['state'], string> = {
  ATTACH_PENDING: 'Chờ đối soát việc gắn clip',
  COMPLETE_PENDING: 'Cần kiểm tra trạng thái xác minh',
  TRANSFER_COMPLETE: 'Có kết quả hoàn tất tải, cần kiểm tra chặng',
  TRANSFER_SAVED: 'Có tiến trình tải đã lưu',
};

/** Map `LocalState` → nhãn tiếng Việt + nhóm hiển thị. Không suy diễn trạng thái từ timer. */
const STATE_PRESENTATION: Record<
  string,
  { label: string; tone: 'pending' | 'done' | 'blocked' }
> = {
  [LocalState.DRAFT]: { label: 'Bản nháp', tone: 'pending' },
  [LocalState.WAITING_DEPENDENCIES]: { label: 'Chờ phụ thuộc', tone: 'pending' },
  [LocalState.READY]: { label: 'Sẵn sàng gửi', tone: 'pending' },
  [LocalState.IN_FLIGHT]: { label: 'Đang gửi', tone: 'pending' },
  [LocalState.PAUSED_RETRY]: { label: 'Tạm hoãn, cần kiểm tra', tone: 'pending' },
  [LocalState.AUTH_REQUIRED]: { label: 'Cần đăng nhập lại', tone: 'blocked' },
  [LocalState.BLOCKED_CONTRACT]: { label: 'Thiếu dữ liệu hợp đồng', tone: 'blocked' },
  [LocalState.CONFLICT]: { label: 'Xung đột phiên bản', tone: 'blocked' },
  [LocalState.REJECTED]: { label: 'Máy chủ từ chối', tone: 'blocked' },
  [LocalState.UNKNOWN_OUTCOME]: { label: 'Chưa rõ kết quả', tone: 'blocked' },
  [LocalState.ACKED]: { label: 'Đã ghi nhận cục bộ — chưa xác minh biên nhận', tone: 'pending' },
};

const KIND_ICON: Record<string, 'videocam' | 'photo-library' | 'description'> = {
  submit_dataset: 'videocam',
  submit_inspection: 'description',
  submit_repair: 'description',
  start_measurement: 'description',
};

interface SyncItem {
  id: string;
  name: string;
  meta: string;
  type: 'video' | 'photo' | 'form';
  tone: 'pending' | 'done' | 'blocked';
  statusText: string;
  sha256: string;
}

function kindToType(kind: string): SyncItem['type'] {
  return KIND_ICON[kind] === 'videocam'
    ? 'video'
    : KIND_ICON[kind] === 'photo-library'
      ? 'photo'
      : 'form';
}

function describeItem(row: OutboxItem): SyncItem {
  const presentation = STATE_PRESENTATION[row.status] ?? {
    label: 'Cần kiểm tra trạng thái',
    tone: 'blocked' as const,
  };
  const title = row.kind === 'submit_dataset' ? 'Hồ sơ khảo sát' : 'Bản ghi được lưu trên thiết bị';
  const meta = `${row.attempt} lần gửi đã ghi nhận`;
  return {
    id: row.id,
    name: title,
    meta,
    type: kindToType(row.kind),
    tone: presentation.tone,
    statusText: presentation.label,
    sha256: queueChecksumLabel(row.checksum_sha256),
  };
}

export default function DroneSyncScreen() {
  useAuthStore(s=>s.token);useAuthStore(s=>s.user);useAuthStore(s=>s.status);
  const identity=currentQueueIdentity();
  if(!identity||identity.role!=='DRONE_OPERATOR')return <SafeAreaScreen appearance="operator" header={<AppHeader title="Đồng bộ clip" subtitle="" variant="operatorCompact" />}><Text>Cần phiên Operator hợp lệ.</Text></SafeAreaScreen>;
  return <DroneSyncContent key={JSON.stringify(identity)} identity={identity} />;
}
function DroneSyncContent({identity}:{identity:QueueIdentity}) {
  const router = useRouter();
  const scope = useOperatorReadScope();
  const [db, setDb] = useState<SQLite.SQLiteDatabase | null>(null);
  const [queueTab, setQueueTab] = useState<'pending' | 'completed'>('pending');
  const [outboxRows, setOutboxRows] = useState<OutboxItem[]>([]);
  const [recoveryItems, setRecoveryItems] = useState<DroneB6RecoveryItem[]>([]);
  const [recoveryReadFailed, setRecoveryReadFailed] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [queueState, setQueueState] = useState<'loading' | 'ready' | 'error'>('loading');
  const purgedCount = 0;
  const reader=useMemo(()=>createQueueReader(identity),[identity]),mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;reader.cancel();};},[reader]);
  const active=()=>mounted.current&&sameQueueIdentity(identity);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);

  }, []);

  useEffect(() => {
    let cancelled = false;
    const isCurrent = scope.capture();
    void (async () => {
      try {
        const database = openDatabase();
        await initDatabase(database);
        if (!cancelled && isCurrent()) {
          setDb(database);
        }
      } catch {
        if (!cancelled && isCurrent()) {
          setQueueState('error');
          setToastMsg('Không mở được kho dữ liệu cục bộ.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const reload=useCallback(async(database:SQLite.SQLiteDatabase|null=db)=>{
    const isCurrent=scope.capture();
    if(!database||!isCurrent())return false;
    const [history, recovery] = await Promise.allSettled([reader.read(database), listDroneB6RecoveryItems(database)]);
    if (!active() || !isCurrent()) return false;
    if (recovery.status === 'fulfilled') setRecoveryItems(recovery.value);
    setRecoveryReadFailed(recovery.status === 'rejected');
    if (history.status === 'fulfilled' && history.value) {
      setOutboxRows(history.value);
      setQueueState('ready');
      return recovery.status === 'fulfilled';
    }
    setQueueState('error');
    return false;
  },[db,reader,scope.capture]);
  useFocusEffect(useCallback(() => { if (db) void reload(); }, [reload, db]));

  const pendingQueue = useMemo(
    () => outboxRows.filter((row) => row.status !== LocalState.ACKED).map(describeItem),
    [outboxRows],
  );
  const completedQueue = useMemo(
    () => outboxRows.filter((row) => row.status === LocalState.ACKED).map(describeItem),
    [outboxRows],
  );
  const activeItems = queueTab === 'pending' ? pendingQueue : completedQueue;
  const handleSyncAll=useCallback(async()=>{
    const isCurrent=scope.capture();
    if(syncing||!active()||!isCurrent())return;setSyncing(true);
    try{
      let database=db;
      if(!database){database=openDatabase();await initDatabase(database);if(!isCurrent())return;setDb(database);}
      const read=await reload(database);
      if(read&&active()&&isCurrent())showToast('Đã làm mới danh sách trên thiết bị. Chưa gửi dữ liệu lên máy chủ.');
    }catch{if(active()&&isCurrent()){setQueueState('error');setToastMsg('Không mở được kho dữ liệu cục bộ. Có thể thử đọc lại; dữ liệu vẫn được giữ.');}}
    finally{if(active()&&isCurrent())setSyncing(false);}
  },[db,reload,showToast,identity,syncing,scope.capture]);
  const handleSafePurge=()=>{if(active())showToast('Chưa có receipt đối soát hợp lệ. Không xóa bản sao cục bộ.');};


  return (
    <SafeAreaScreen appearance="operator" scroll header={<AppHeader title="Đồng bộ clip" subtitle="" variant="operatorCompact" />}>
      {/* Toast Notification */}
      {toastMsg && (
        <View style={styles.toast}>
          <MaterialIcons name="info" size={18} color={colors.surface} />
          <Text style={styles.toastText}>{toastMsg}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Đóng thông báo" onPress={() => setToastMsg(null)} style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
            <MaterialIcons name="close" size={20} color={colors.surface} />
          </Pressable>
        </View>
      )}

      <Card style={styles.summaryCard}>
        <Text style={[typography.titleMd, styles.summaryCount]}>Clip B6 trên thiết bị</Text>
        {recoveryReadFailed ? <Text style={[typography.caption, styles.totalSize]}>Chưa đọc được tiến trình clip B6.</Text> : null}
        {!recoveryReadFailed && !recoveryItems.length && db && queueState !== 'loading'
          ? <Text style={[typography.caption, styles.totalSize]}>Chưa có clip cần tiếp tục trên thiết bị này.</Text> : null}
        {recoveryItems.map(item => (
          <Pressable key={`${item.projectId}:${item.missionId}:${item.legId}`} style={styles.summaryLink} accessibilityRole="button"
            onPress={() => {
              if (active() && scope.key) router.push({ pathname: DRONE_REQUEST_DETAIL,
                params: { projectId: item.projectId, missionId: item.missionId, recoveryLegId: item.legId } });
            }}>
            <MaterialIcons name="videocam" size={22} color={colors.accentText} />
            <View style={styles.summaryInfo}>
              <Text style={styles.summaryLinkText}>{displayCode(item.missionId, { prefix: 'B6' })}</Text>
              <Text style={[typography.caption, styles.totalSize]}>{RECOVERY_LABELS[item.state]}</Text>
              {'fileName' in item ? <Text numberOfLines={1} style={[typography.caption, styles.totalSize]}>
                {item.fileName} · {item.parts} phần đã ghi nhận
              </Text> : null}
            </View>
            <MaterialIcons name="chevron-right" size={20} color={colors.secondary} />
          </Pressable>
        ))}
      </Card>

      {/* Switcher */}
      {outboxRows.length > 0 ? <View style={styles.headerRow}>
        <Text style={[typography.labelSm, styles.headerTitle]}>Lịch sử đồng bộ trên thiết bị</Text>
        <View style={styles.tabToggle}>
          <Pressable
            style={[styles.toggleBtn, queueTab === 'pending' && styles.toggleBtnActive]}
            accessibilityRole="tab"
            accessibilityState={{ selected: queueTab === 'pending' }}
            aria-selected={queueTab === 'pending'}
            onPress={() => setQueueTab('pending')}
          >
            <Text
              style={[styles.toggleBtnText, queueTab === 'pending' && styles.toggleBtnTextActive]}
            >
              Đang chờ ({pendingQueue.length})
            </Text>
          </Pressable>

          <Pressable
            style={[styles.toggleBtn, queueTab === 'completed' && styles.toggleBtnActive]}
            accessibilityRole="tab"
            accessibilityState={{ selected: queueTab === 'completed' }}
            aria-selected={queueTab === 'completed'}
            onPress={() => setQueueTab('completed')}
          >
            <Text
              style={[styles.toggleBtnText, queueTab === 'completed' && styles.toggleBtnTextActive]}
            >
              Đã ghi nhận ({completedQueue.length})
            </Text>
          </Pressable>
        </View>
      </View> : null}

      {/* Summary & Single CTA */}
      <Card style={styles.summaryCard}>
        <View style={styles.syncPulseRow}>
          <View style={styles.queueIcon}>
            <MaterialIcons name={queueState === 'error' ? 'cloud-off' : 'cloud-queue'} size={28}
              color={queueState === 'ready' ? colors.positive : colors.accentText} />
          </View>
          <View style={styles.summaryInfo}>
            <Text style={[typography.caption, styles.totalSize]}>Lịch sử đồng bộ trên thiết bị</Text>
            <Text accessibilityLiveRegion="polite" style={[typography.titleMd, styles.summaryCount]}>
              {queueState === 'error' ? 'Chưa đọc được kho dữ liệu' : queueState === 'loading' ? 'Đang đọc hàng đợi…'
                : pendingQueue.length > 0 ? `${pendingQueue.length} mục chờ xử lý` : 'Không có mục chờ xử lý'}
            </Text>
          </View>
        </View>
        <Text style={[typography.caption, styles.totalSize]}>Chọn chặng trong Khảo sát để nộp video 4K RGB.</Text>
        <Pressable testID="b6-sync-open-survey" accessibilityRole="button" onPress={() => router.push({ pathname: '/(drone)/requests' })}
          style={styles.summaryLink}>
          <MaterialIcons name="flight-takeoff" size={22} color={colors.accentText} />
          <Text style={styles.summaryLinkText}>Xem các chuyến khảo sát</Text>
          <MaterialIcons name="chevron-right" size={20} color={colors.secondary} />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Đọc lại hàng đợi"
          accessibilityState={{ disabled: syncing, busy: syncing }}
          disabled={syncing}
          onPress={handleSyncAll}
          style={({ pressed }) => [styles.operatorReload, pressed && !syncing && styles.operatorReloadPressed, syncing && styles.operatorReloadDisabled]}
        >
          {syncing ? <ActivityIndicator color={colors.neutral} /> : <MaterialIcons name="refresh" size={18} color={colors.neutral} />}
          <Text style={styles.operatorReloadText}>{syncing ? 'Đang đọc hàng đợi…' : 'Đọc lại hàng đợi'}</Text>
        </Pressable>
        <Text style={[typography.caption, styles.reloadNote]}>Làm mới danh sách trên máy, không gửi dữ liệu.</Text>
      </Card>

      {/* Section Title */}
      {activeItems.length > 0 ? <View style={styles.sectionHeader}>
        <Text style={[typography.labelSm, styles.sectionTitle]}>
          {queueTab === 'pending' ? 'Các mục chờ xử lý' : 'Bản ghi cục bộ'}
        </Text>
        <Text style={[typography.caption, styles.sectionSub]}>
          {queueTab === 'pending' ? 'Yêu cầu vẫn được giữ trên thiết bị' : 'Chưa xác minh biên nhận máy chủ'}
        </Text>
      </View> : null}

      {/* Queue Items */}
      <View style={styles.itemsList}>
        {activeItems.length === 0 ? null : (
          activeItems.map((item) => (
            <Card key={item.id} style={[styles.itemCard, { borderLeftColor: item.tone === 'blocked' ? colors.error : item.tone === 'done' ? colors.success : colors.warning }]}>
              <View style={styles.itemMain}>
                <View style={styles.itemIconWrap}>
                  {item.type === 'video' && (
                    <MaterialIcons name="videocam" size={20} color={colors.primary} />
                  )}
                  {item.type === 'photo' && (
                    <MaterialIcons name="photo-library" size={20} color={colors.secondary} />
                  )}
                  {item.type === 'form' && (
                    <MaterialIcons name="description" size={20} color={colors.secondary} />
                  )}
                </View>

                <View style={styles.itemInfo}>
                  <Text style={[typography.bodyMd, styles.itemName]}>
                    {item.name}
                  </Text>
                  <Text style={[typography.caption, styles.itemMeta]}>{item.meta}</Text>
                  <Text style={[typography.caption, styles.itemHash]}>SHA: {item.sha256}</Text>
                </View>
              </View>

              <View style={styles.statusBadge}>
                {item.tone === 'pending' && (
                  <View style={styles.queuedPill}>
                    <Text style={styles.queuedText}>{item.statusText}</Text>
                  </View>
                )}
                {item.tone === 'done' && (
                  <View style={styles.confirmedPill}>
                    <MaterialIcons name="info-outline" size={12} color={colors.secondary} />
                    <Text style={styles.confirmedText}>{item.statusText}</Text>
                  </View>
                )}
                {item.tone === 'blocked' && (
                  <View style={styles.queuedPill}>
                    <MaterialIcons name="report-problem" size={12} color={colors.error} />
                    <Text style={styles.queuedText}>{item.statusText}</Text>
                  </View>
                )}
              </View>
            </Card>
          ))
        )}
      </View>


      {/* Safe Local Purge Section */}
      {outboxRows.length > 0 ? <Card style={styles.purgeCard}>
        <View style={styles.purgeHeader}>
          <MaterialIcons name="inventory-2" size={20} color={colors.secondary} />
          <Text style={[typography.labelSm, styles.purgeTitle]}>
            Bảo toàn dữ liệu trên thiết bị
          </Text>
        </View>

        <Text style={[typography.bodyMd, styles.purgeDesc]}>
          Dữ liệu được giữ để đối soát. Ghi nhận cục bộ chưa phải biên nhận máy chủ.
        </Text>

        <Pressable
          style={[styles.purgeBtn, purgedCount > 0 && styles.purgeBtnDisabled]}
          onPress={handleSafePurge}
          disabled={purgedCount > 0}
          accessibilityRole="button"
        >
          <MaterialIcons name="info-outline" size={16} color={colors.secondary} />
          <Text style={[typography.labelSm, { color: colors.secondary }]}>
            {purgedCount > 0
              ? `Đã giải phóng an toàn ${purgedCount} bản sao`
              : 'Vì sao dữ liệu vẫn được giữ?'}
          </Text>
        </Pressable>
      </Card> : null}
    </SafeAreaScreen>
  );
}

const styles = StyleSheet.create({
  toast: {
    backgroundColor: colors.neutral,
    padding: spacing.sm,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  toastText: {
    color: colors.surface,
    fontSize: 12,
    flex: 1,
  },
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  headerTitle: {
    ...typography.titleMd,
    color: colors.neutral,
  },
  tabToggle: {
    width: '100%',
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 4,
  },
  toggleBtn: {
    minHeight: 48,
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  toggleBtnActive: {
    backgroundColor: colors.primary,
  },
  toggleBtnText: {
    fontSize: 13,
    textAlign: 'center',
    color: colors.secondary,
  },
  toggleBtnTextActive: {
    color: colors.surface,
    fontFamily: 'Roboto-Medium',
  },
  summaryCard: {
    marginBottom: spacing.md,
    ...operatorAppearance.card,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 22,
    padding: 16,
    gap: 10,
  },
  summaryInfo: {
    gap: 3,
    flex: 1,
    minWidth: 0,
  },
  syncPulseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  queueIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: colors.accentSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryLink: {
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: colors.accentSubtle,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  summaryLinkText: {
    ...typography.labelLg,
    color: colors.accentText,
    flex: 1,
  },
  summaryCount: {
    ...typography.titleMd,
    color: colors.neutral,
    flex: 1,
  },
  totalSize: {
    color: colors.secondary,
    fontFamily: 'Roboto',
  },
  sectionHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  sectionTitle: {
    ...typography.titleMd,
    color: colors.neutral,
  },
  sectionSub: {
    color: colors.secondary,
  },
  itemsList: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  itemCard: {
    ...operatorAppearance.card,
    borderColor: colors.border,
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: spacing.sm,
    justifyContent: 'space-between',
    padding: spacing.md,
    borderLeftWidth: 2,
    borderLeftColor: colors.secondary,
  },
  itemMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
    marginRight: spacing.xs,
  },
  itemIconWrap: {
    width: 40,
    height: 40,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemInfo: {
    minWidth: 0,
    flex: 1,
  },
  itemName: {
    color: colors.neutral,
    fontFamily: 'Roboto-Medium',
  },
  itemMeta: {
    color: colors.secondary,
    marginTop: 1,
  },
  itemHash: {
    color: colors.secondary,
    fontSize: 12,
    marginTop: 1,
  },
  statusBadge: {
    alignItems: 'flex-end',
  },
  uploadingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surfaceAlt,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  uploadingText: {
    color: colors.secondary,
    fontSize: 10,
    fontFamily: 'Roboto-Bold',
  },
  queuedPill: {
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  queuedText: {
    color: colors.secondary,
    fontSize: 12,
    fontFamily: 'Roboto-Medium',
  },
  confirmedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  confirmedText: {
    color: colors.success,
    fontSize: 12,
    fontFamily: 'Roboto-Bold',
  },
  emptyCard: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xl,
  },
  operatorReload: {
    minHeight: 48,
    alignSelf: 'flex-start',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    borderRadius: radius.md,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
  },
  operatorReloadPressed: { backgroundColor: colors.surfaceHover },
  operatorReloadDisabled: { opacity: 0.5 },
  operatorReloadText: { ...typography.labelLg, color: colors.neutral },
  reloadNote: { color: colors.secondary, lineHeight: 20 },
  purgeCard: {
    marginBottom: spacing.xl,
    gap: spacing.sm,
    ...operatorAppearance.card,
    borderColor: colors.border,
  },
  purgeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  purgeTitle: {
    ...typography.titleMd,
    color: colors.neutral,
    flex: 1,
  },
  purgeDesc: {
    color: colors.secondary,
    lineHeight: 20,
    fontSize: 12,
  },
  purgeBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: 10,
    backgroundColor: colors.surface,
    marginTop: spacing.xs,
  },
  purgeBtnDisabled: {
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt,
  },
});
