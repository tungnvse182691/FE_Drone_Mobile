import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';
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
import { droneB6MissionKey, listDroneMissionsM15 } from '../../src/api/droneB6Api';
import { DRONE_REQUEST_DETAIL } from '../../src/constants/routes';
import { readPm13Code } from '../../src/utils/display-code';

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

function syncHeaderDate(): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      weekday: 'short',
      day: '2-digit',
      month: '2-digit',
      timeZone: 'Asia/Ho_Chi_Minh',
    }).format(new Date());
  } catch {
    return '';
  }
}

export default function DroneSyncScreen() {
  useAuthStore(s => s.token);
  useAuthStore(s => s.user);
  useAuthStore(s => s.status);
  const identity = currentQueueIdentity();
  if (!identity || identity.role !== 'DRONE_OPERATOR') {
    return (
      <SafeAreaScreen appearance="operator" header={<AppHeader title="Đồng bộ clip" subtitle="" variant="operatorCompact" />}>
        <View style={styles.sessionNotice}>
          <MaterialIcons name="lock-outline" size={24} color={colors.secondary} />
          <Text style={styles.sessionText}>Cần phiên Operator hợp lệ.</Text>
        </View>
      </SafeAreaScreen>
    );
  }
  return <DroneSyncContent key={JSON.stringify(identity)} identity={identity} />;
}

function DroneSyncContent({ identity }: { identity: QueueIdentity }) {
  const router = useRouter();
  const dark = useColorScheme?.() === 'dark';
  const scope = useOperatorReadScope();
  const [db, setDb] = useState<SQLite.SQLiteDatabase | null>(null);
  const [queueTab, setQueueTab] = useState<'pending' | 'completed'>('pending');
  const [legacyExpanded, setLegacyExpanded] = useState(false);
  const [outboxRows, setOutboxRows] = useState<OutboxItem[]>([]);
  const [recoveryItems, setRecoveryItems] = useState<DroneB6RecoveryItem[]>([]);
  const [missionCodes, setMissionCodes] = useState<Map<string, string>>(() => new Map());
  const [recoveryReadFailed, setRecoveryReadFailed] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [queueState, setQueueState] = useState<'loading' | 'ready' | 'error'>('loading');
  const reader = useMemo(() => createQueueReader(identity), [identity]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      reader.cancel();
    };
  }, [reader]);
  const active = () => mounted.current && sameQueueIdentity(identity);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const subtitle = useMemo(syncHeaderDate, []);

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

  const reload = useCallback(async (database: SQLite.SQLiteDatabase | null = db) => {
    const isCurrent = scope.capture();
    if (!database || !isCurrent()) return false;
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
  }, [db, reader, scope.capture]);

  useFocusEffect(useCallback(() => { if (db) void reload(); }, [reload, db]));

  const hasRecoveryItems = recoveryItems.length > 0;
  useFocusEffect(useCallback(() => {
    setMissionCodes(new Map());
    const isCurrent = scope.capture();
    if (!hasRecoveryItems || !isCurrent() || !sameQueueIdentity(identity)) return;
    let cancelled = false;
    // Keep offline recovery usable even when the mission is outside this page.
    void listDroneMissionsM15(undefined, 100).then(({ items }) => {
      if (cancelled || !isCurrent() || !sameQueueIdentity(identity)) return;
      const codes = new Map<string, string>();
      for (const item of items) {
        const code = readPm13Code(item.missionCode);
        if (code && typeof item.projectId === 'string' && typeof item.missionId === 'string') {
          codes.set(droneB6MissionKey(item.projectId, item.missionId), code);
        }
      }
      setMissionCodes(codes);
    }).catch(() => { /* The local queue does not depend on M15. */ });
    return () => { cancelled = true; };
  }, [hasRecoveryItems, identity, scope.capture]));
  const isCurrentRecoveryScope = scope.capture();

  const pendingQueue = useMemo(
    () => outboxRows.filter((row) => row.status !== LocalState.ACKED).map(describeItem),
    [outboxRows],
  );
  const completedQueue = useMemo(
    () => outboxRows.filter((row) => row.status === LocalState.ACKED).map(describeItem),
    [outboxRows],
  );
  const activeItems = queueTab === 'pending' ? pendingQueue : completedQueue;

  const handleSyncAll = useCallback(async () => {
    const isCurrent = scope.capture();
    if (syncing || !active() || !isCurrent()) return;
    setSyncing(true);
    try {
      let database = db;
      if (!database) {
        database = openDatabase();
        await initDatabase(database);
        if (!isCurrent()) return;
        setDb(database);
      }
      const read = await reload(database);
      if (read && active() && isCurrent()) {
        showToast('Đã làm mới danh sách trên thiết bị. Chưa gửi dữ liệu lên máy chủ.');
      }
    } catch {
      if (active() && isCurrent()) {
        setQueueState('error');
        setToastMsg('Không mở được kho dữ liệu cục bộ. Có thể thử đọc lại; dữ liệu vẫn được giữ.');
      }
    } finally {
      if (active() && isCurrent()) setSyncing(false);
    }
  }, [db, reload, showToast, identity, syncing, scope.capture]);

  const handleSafePurge = () => {
    if (active()) showToast('Chưa có receipt đối soát hợp lệ. Không xóa bản sao cục bộ.');
  };

  const hasReadError = queueState === 'error' || recoveryReadFailed;
  const isInitialLoading = queueState === 'loading' && !hasReadError;
  const pendingCount = recoveryItems.length;

  const statusTone = hasReadError ? 'danger' : isInitialLoading ? 'pending' : pendingCount > 0 ? 'pending' : 'success';
  const emblemBg = statusTone === 'danger'
    ? (dark ? '#3d1c22' : '#fdecef')
    : statusTone === 'success'
      ? (dark ? '#173322' : '#eaf7ee')
      : colors.accentSubtle;
  const emblemColor = statusTone === 'danger'
    ? colors.negative
    : statusTone === 'success'
      ? colors.positive
      : colors.accentText;
  const emblemIcon: React.ComponentProps<typeof MaterialIcons>['name'] =
    statusTone === 'danger' ? 'cloud-off' : pendingCount > 0 ? 'cloud-upload' : 'cloud-done';

  const statusBadgeLabel = hasReadError
    ? 'Cần kiểm tra bộ nhớ máy'
    : isInitialLoading
      ? 'Đang đọc trên thiết bị'
      : pendingCount > 0
        ? 'Có tiến trình chưa hoàn tất'
        : 'Trên thiết bị';
  const statusBadgeIcon: React.ComponentProps<typeof MaterialIcons>['name'] =
    hasReadError ? 'error-outline' : isInitialLoading ? 'sync' : pendingCount > 0 ? 'schedule' : 'check-circle-outline';

  const overviewTitle = hasReadError
    ? 'Chưa đọc đủ dữ liệu trên máy'
    : isInitialLoading
      ? 'Đang đọc hàng đợi…'
      : pendingCount > 0
        ? `${pendingCount} clip chờ xử lý`
        : 'Hàng đợi trống';

  const overviewNote = hasReadError
    ? 'Dữ liệu và tệp video trên thiết bị vẫn được giữ nguyên. Bấm làm mới để đọc lại.'
    : pendingCount > 0
      ? 'Tách riêng trạng thái tải tệp, tiếp nhận clip và kết quả độ phủ. Chọn chặng bên dưới để tiếp tục.'
      : 'Chọn chặng cần nộp trong Khảo sát để tải video MP4 gốc. Làm mới chỉ đọc dữ liệu trên thiết bị, không gửi lên máy chủ.';

  return (
    <SafeAreaScreen
      appearance="operator"
      scroll
      header={<AppHeader title="Đồng bộ clip" subtitle={subtitle} variant="operatorCompact" />}
    >
      {toastMsg ? (
        <View style={styles.toast} accessibilityLiveRegion="polite">
          <MaterialIcons name="info-outline" size={18} color={colors.surface} />
          <Text style={styles.toastText}>{toastMsg}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Đóng thông báo"
            onPress={() => setToastMsg(null)}
            style={styles.toastClose}
          >
            <MaterialIcons name="close" size={20} color={colors.surface} />
          </Pressable>
        </View>
      ) : null}

      {/* Unified Overview Card (Dong-bo.png / drone-390 visual standard) */}
      <Card style={styles.overviewCard}>
        <View style={styles.syncIntro}>
          <View style={[styles.syncEmblem, { backgroundColor: emblemBg }]}>
            {isInitialLoading ? (
              <ActivityIndicator color={colors.accentText} />
            ) : (
              <MaterialIcons name={emblemIcon} size={32} color={emblemColor} />
            )}
          </View>

          <View style={styles.syncIntroBody}>
            <View style={[styles.statusChip, { backgroundColor: emblemBg }]}>
              <MaterialIcons name={statusBadgeIcon} size={13} color={emblemColor} />
              <Text style={[styles.statusChipText, { color: emblemColor }]}>{statusBadgeLabel}</Text>
            </View>
            <Text accessibilityLiveRegion="polite" style={styles.overviewTitle}>
              {overviewTitle}
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Đọc lại hàng đợi"
            accessibilityState={{ disabled: syncing, busy: syncing }}
            disabled={syncing}
            onPress={handleSyncAll}
            style={({ pressed }) => [
              styles.refreshIconBtn,
              pressed && !syncing && styles.refreshIconBtnPressed,
              syncing && styles.refreshIconBtnDisabled,
            ]}
          >
            {syncing ? (
              <ActivityIndicator size="small" color={colors.accentText} />
            ) : (
              <MaterialIcons name="refresh" size={22} color={colors.secondary} />
            )}
          </Pressable>
        </View>

        <Text style={styles.overviewHint}>{overviewNote}</Text>

        {/* Entry 1: B6 Clip Queue */}
        <View style={styles.entryBlock}>
          <View style={styles.syncEntryRow}>
            <View style={[styles.entryGlyph, styles.entryGlyphAccent]}>
              <MaterialIcons name="inbox" size={20} color={colors.accentText} />
            </View>
            <View style={styles.entryGrow}>
              <Text style={styles.entryTitle}>Hàng đợi clip</Text>
              <Text style={styles.entrySub}>
                {recoveryReadFailed
                  ? 'Chưa đọc được tiến trình clip B6 trên thiết bị'
                  : pendingCount > 0
                    ? `${pendingCount} chặng có tiến trình đã lưu trên máy`
                    : 'Chưa có clip cần tiếp tục trên thiết bị này'}
              </Text>
            </View>
            <Text style={styles.localCount}>{pendingCount}</Text>
          </View>

          {recoveryItems.length > 0 ? (
            <View style={styles.recoveryList}>
              {recoveryItems.map((item) => (
                <Pressable
                  key={`${item.projectId}:${item.missionId}:${item.legId}`}
                  style={({ pressed }) => [styles.recoveryItem, pressed && styles.recoveryItemPressed]}
                  accessibilityRole="button"
                  onPress={() => {
                    if (active() && isCurrentRecoveryScope()) {
                      router.push({
                        pathname: DRONE_REQUEST_DETAIL,
                        params: {
                          projectId: item.projectId,
                          missionId: item.missionId,
                          recoveryLegId: item.legId,
                        },
                      });
                    }
                  }}
                >
                  <View style={styles.recoveryIconWrap}>
                    <MaterialIcons name="videocam" size={20} color={colors.accentText} />
                  </View>
                  <View style={styles.entryGrow}>
                    <Text style={styles.recoveryCode}>
                      {(isCurrentRecoveryScope() && missionCodes.get(droneB6MissionKey(item.projectId, item.missionId))) || 'Chuyến bay khảo sát'}
                    </Text>
                    <Text style={styles.recoveryState}>{RECOVERY_LABELS[item.state]}</Text>
                    {'fileName' in item ? (
                      <Text numberOfLines={2} ellipsizeMode="middle" style={styles.recoveryMeta}>
                        {item.fileName} · {item.parts} phần đã ghi nhận
                      </Text>
                    ) : null}
                  </View>
                  <MaterialIcons name="chevron-right" size={20} color={colors.muted} />
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>

        {/* Entry 2: Open Survey Missions */}
        <Pressable
          testID="b6-sync-open-survey"
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/(drone)/requests' })}
          style={({ pressed }) => [styles.syncEntryRow, styles.entryPressable, pressed && styles.entryPressed]}
        >
          <View style={[styles.entryGlyph, styles.entryGlyphNeutral]}>
            <MaterialIcons name="flight-takeoff" size={20} color={colors.secondary} />
          </View>
          <View style={styles.entryGrow}>
            <Text style={styles.entryTitle}>Chuyến khảo sát</Text>
            <Text style={styles.entrySub}>Mở danh sách để chọn chặng cần nộp clip</Text>
          </View>
          <MaterialIcons name="chevron-right" size={20} color={colors.muted} />
        </Pressable>
      </Card>

      {/* Secondary Section: Legacy Outbox History (only when retained legacy rows exist) */}
      {outboxRows.length > 0 ? (
        <Card style={styles.legacyCard}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: legacyExpanded }}
            onPress={() => setLegacyExpanded((prev) => !prev)}
            style={styles.legacyHeader}
          >
            <View style={[styles.entryGlyph, styles.entryGlyphNeutral]}>
              <MaterialIcons name="history" size={20} color={colors.secondary} />
            </View>
            <View style={styles.entryGrow}>
              <Text style={styles.entryTitle}>Lịch sử đồng bộ cũ trên thiết bị</Text>
              <Text style={styles.entrySub}>
                {pendingQueue.length > 0
                  ? `${pendingQueue.length} mục chờ · ${completedQueue.length} bản ghi cục bộ`
                  : `${outboxRows.length} bản ghi cục bộ được giữ để đối soát`}
              </Text>
            </View>
            <Text style={styles.localCount}>{outboxRows.length}</Text>
            <MaterialIcons
              name={legacyExpanded ? 'expand-less' : 'expand-more'}
              size={22}
              color={colors.muted}
            />
          </Pressable>

          {legacyExpanded ? (
            <View style={styles.legacyBody}>
              <View style={styles.tabToggle}>
                <Pressable
                  style={[styles.toggleBtn, queueTab === 'pending' && styles.toggleBtnActive]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: queueTab === 'pending' }}
                  aria-selected={queueTab === 'pending'}
                  onPress={() => setQueueTab('pending')}
                >
                  <Text style={[styles.toggleBtnText, queueTab === 'pending' && styles.toggleBtnTextActive]}>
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
                  <Text style={[styles.toggleBtnText, queueTab === 'completed' && styles.toggleBtnTextActive]}>
                    Đã ghi nhận ({completedQueue.length})
                  </Text>
                </Pressable>
              </View>

              {activeItems.length === 0 ? (
                <Text style={styles.entrySub}>Không có bản ghi nào trong nhóm này.</Text>
              ) : (
                <View style={styles.itemsList}>
                  {activeItems.map((item) => (
                    <View
                      key={item.id}
                      style={[
                        styles.legacyItemRow,
                        {
                          borderLeftColor:
                            item.tone === 'blocked'
                              ? colors.negative
                              : item.tone === 'done'
                                ? colors.positive
                                : colors.attention,
                        },
                      ]}
                    >
                      <View style={styles.itemMain}>
                        <View style={styles.itemIconWrap}>
                          <MaterialIcons
                            name={item.type === 'video' ? 'videocam' : item.type === 'photo' ? 'photo-library' : 'description'}
                            size={18}
                            color={item.type === 'video' ? colors.accentText : colors.secondary}
                          />
                        </View>
                        <View style={styles.entryGrow}>
                          <Text style={styles.itemName}>{item.name}</Text>
                          <Text style={styles.itemMeta}>{item.meta}</Text>
                          <Text style={styles.itemHash}>SHA: {item.sha256}</Text>
                        </View>
                      </View>

                      <View style={styles.statusBadgeRow}>
                        <View style={styles.queuedPill}>
                          {item.tone === 'blocked' ? (
                            <MaterialIcons name="report-problem" size={12} color={colors.negative} />
                          ) : null}
                          <Text style={styles.queuedText}>{item.statusText}</Text>
                        </View>
                      </View>
                    </View>
                  ))}
                </View>
              )}

              <View style={styles.purgeNotice}>
                <Text style={styles.purgeDesc}>
                  Dữ liệu cũ được giữ để đối soát. Ghi nhận cục bộ chưa phải biên nhận máy chủ.
                </Text>
                <Pressable
                  style={styles.purgeBtn}
                  onPress={handleSafePurge}
                  accessibilityRole="button"
                >
                  <MaterialIcons name="info-outline" size={16} color={colors.secondary} />
                  <Text style={styles.purgeBtnText}>Vì sao dữ liệu vẫn được giữ?</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </Card>
      ) : null}
    </SafeAreaScreen>
  );
}

const styles = StyleSheet.create({
  sessionNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sessionText: {
    ...typography.bodyMd,
    color: colors.neutral,
    flex: 1,
  },
  toast: {
    backgroundColor: colors.neutral,
    paddingLeft: spacing.md,
    paddingRight: spacing.xs,
    paddingVertical: spacing.xs,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  toastText: {
    ...typography.caption,
    color: colors.surface,
    flex: 1,
  },
  toastClose: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overviewCard: {
    ...operatorAppearance.card,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 6,
    marginBottom: spacing.md,
    gap: 0,
  },
  syncIntro: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  syncEmblem: {
    width: 64,
    height: 64,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  syncIntroBody: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  statusChip: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  statusChipText: {
    ...typography.labelSm,
    flexShrink: 1,
  },
  overviewTitle: {
    ...typography.titleLg,
    color: colors.neutral,
    letterSpacing: -0.4,
  },
  refreshIconBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.shell,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  refreshIconBtnPressed: {
    backgroundColor: colors.surfaceHover,
  },
  refreshIconBtnDisabled: {
    opacity: 0.55,
  },
  overviewHint: {
    ...typography.subtitle,
    color: colors.secondary,
    marginTop: 12,
    marginBottom: 14,
    lineHeight: 19,
  },
  entryBlock: {
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  syncEntryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    minHeight: 56,
  },
  entryPressable: {
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  entryPressed: {
    opacity: 0.72,
  },
  entryGlyph: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  entryGlyphAccent: {
    backgroundColor: colors.accentSubtle,
  },
  entryGlyphNeutral: {
    backgroundColor: colors.shell,
  },
  entryGrow: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  entryTitle: {
    ...typography.titleMd,
    color: colors.neutral,
  },
  entrySub: {
    ...typography.subtitle,
    color: colors.muted,
  },
  localCount: {
    ...typography.titleMd,
    color: colors.neutral,
    fontVariant: ['tabular-nums'],
    paddingLeft: 4,
  },
  recoveryList: {
    gap: 8,
    paddingBottom: 14,
  },
  recoveryItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    minHeight: 56,
    borderRadius: 16,
    backgroundColor: colors.shell,
    borderWidth: 1,
    borderColor: colors.border,
  },
  recoveryItemPressed: {
    backgroundColor: colors.surfaceHover,
    borderColor: colors.accentBorder,
  },
  recoveryIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.accentSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  recoveryCode: {
    ...typography.labelLg,
    color: colors.accentText,
    fontFamily: 'Roboto-Bold',
  },
  recoveryState: {
    ...typography.bodyMd,
    color: colors.neutral,
  },
  recoveryMeta: {
    ...typography.caption,
    color: colors.muted,
  },
  legacyCard: {
    ...operatorAppearance.card,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 6,
    marginBottom: spacing.xl,
    gap: 0,
  },
  legacyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    minHeight: 56,
  },
  legacyBody: {
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingTop: 12,
    paddingBottom: 10,
    gap: 12,
  },
  tabToggle: {
    width: '100%',
    flexDirection: 'row',
    backgroundColor: colors.shell,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    padding: 4,
  },
  toggleBtn: {
    minHeight: 48,
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
  },
  toggleBtnActive: {
    backgroundColor: colors.primary,
  },
  toggleBtnText: {
    ...typography.labelLg,
    fontSize: 13,
    textAlign: 'center',
    color: colors.secondary,
  },
  toggleBtnTextActive: {
    color: colors.onPrimary,
  },
  itemsList: {
    gap: 8,
  },
  legacyItemRow: {
    backgroundColor: colors.shell,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    borderLeftWidth: 3,
    padding: 12,
    gap: 8,
  },
  itemMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  itemIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  itemName: {
    ...typography.labelLg,
    color: colors.neutral,
  },
  itemMeta: {
    ...typography.caption,
    color: colors.secondary,
  },
  itemHash: {
    ...typography.caption,
    color: colors.muted,
  },
  statusBadgeRow: {
    alignItems: 'flex-start',
  },
  queuedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  queuedText: {
    ...typography.labelSm,
    color: colors.secondary,
  },
  purgeNotice: {
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingTop: 10,
    gap: 8,
  },
  purgeDesc: {
    ...typography.caption,
    color: colors.secondary,
    lineHeight: 18,
  },
  purgeBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: colors.surface,
  },
  purgeBtnText: {
    ...typography.labelLg,
    color: colors.secondary,
  },
});
