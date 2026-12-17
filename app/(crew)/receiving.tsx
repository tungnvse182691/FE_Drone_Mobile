import React, { useCallback, useMemo, useState, useRef, useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { CrewContentTransition, CrewPressable as Pressable } from '../../src/components/crew/CrewMotion';
import { useFocusEffect } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { Card } from '../../src/components/Card';
import { Chip, type ChipVariant } from '../../src/components/Chip';
import { Button } from '../../src/components/Button';
import { EmptyState } from '../../src/components/EmptyState';
import { useAuthStore } from '../../src/store/auth';
import { currentReceivingIdentity, sameReceivingIdentity, type ReceivingIdentity } from '../../src/api/crewReceivingDraft';
import { discoverReceivingProjects, listReceiving, readReceivingForAck, assessReceivingAck, acknowledgeReceiving, receivingErrorMessage, receivingSourceChanged,
  type ReceivingAckState, type ReceivingView as BusinessDutyView } from '../../src/api/crewReceivingWorkflow';
import type { CrewProject } from '../../src/api/crewApi';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';

export function kindLabel(kind: string | null): string {
  switch (kind) {
    case 'CrewSupplement': case 'CREW_SUPPLEMENT': return 'Yêu cầu bổ sung hồ sơ sửa chữa';
    case 'REPAIR_REVIEW_REQUEST': return 'Yêu cầu quản lý duyệt lượt sửa';
    case 'FIELD_VERIFICATION': return 'Xác minh kết quả đo hiện trường';
    case 'HANDOVER_RECEIPT': return 'Biên nhận bàn giao';
    default: return 'Yêu cầu cần tiếp nhận';
  }
}

export function sourceKindLabel(sourceKind: string | null | undefined): string | null {
  switch (sourceKind) {
    case 'FieldReview': case 'FIELD_SUBMISSION': return 'Kết quả đo hiện trường';
    case 'RepairReview': case 'REPAIR_ATTEMPT': return 'Lượt sửa đã nộp';
    case 'REPAIR_HANDOVER': return 'Bàn giao hạng mục sửa chữa';
    default: return null;
  }
}

export function selectReceivingProject(projects: CrewProject[], current: string | null, hasMore = false): string | null {
  if (projects.length === 1 && !hasMore) return projects[0].projectId;
  return current && projects.some(project => project.projectId === current) ? current : null;
}

export async function reconcileReceivingProjects(
  firstPage: { items: CrewProject[]; nextCursor: string | null },
  current: string | null,
  fetchPage: (cursor: string) => Promise<{ items: CrewProject[]; nextCursor: string | null }>,
  maxPages = 40,
) {
  const pages: CrewProject[] = [];
  let page = firstPage;
  let pageCount = 0;
  let foundCurrent = page.items.some(project => project.projectId === current);
  const append = (items: CrewProject[]) => {
    pages.push(...items);
    const unique = new Map(pages.map(project => [project.projectId, project]));
    pages.splice(0, pages.length, ...unique.values());
  };
  append(page.items);
  while (page.nextCursor && pageCount < maxPages && current && !foundCurrent) {
    page = await fetchPage(page.nextCursor);
    pageCount += 1;
    append(page.items);
    foundCurrent = page.items.some(project => project.projectId === current) || pages.some(project => project.projectId === current);
  }
  const verified = !page.nextCursor;
  const selected = current
    ? foundCurrent ? current : null
    : pages.length === 1 && !page.nextCursor ? pages[0].projectId : null;
  return { items: pages, nextCursor: page.nextCursor, selected, verified };
}

export function formatWaiting(seconds: number): string {
  if (seconds <= 0) {
    return '—';
  }
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  if (days > 0) return remainingHours > 0 ? `${days} ngày ${remainingHours} giờ` : `${days} ngày`;
  return hours > 0 ? `${hours} giờ ${minutes} phút` : `${minutes} phút`;
}

export function receivingTimingLabel(request: BusinessDutyView, state: ReceivingAckState): string {
  if (state === 'INCONSISTENT') return 'Cần kiểm tra lại thời điểm xác nhận';
  if (state === 'CLOSED' || state === 'CLOSED_ACKNOWLEDGED') return `Đóng lúc ${formatDateTime(request.completedAt)}`;
  const waiting = formatWaiting(request.waitingSeconds);
  const timing = state === 'ACKNOWLEDGED' ? `Đã xác nhận sau ${waiting}` : `Chờ ${waiting}`;
  return `Gửi lúc ${formatDateTime(request.requestedAt)} • ${timing}`;
}

function formatDateTime(iso: string | null): string {
  if (!iso) {
    return '—';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return 'Chưa có thời điểm hợp lệ';
  }
  return `${date.toLocaleDateString('vi-VN')} ${date.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

export function ackStateChip(state: ReceivingAckState): { variant: ChipVariant; label: string } {
  if (state === 'CLOSED' || state === 'CLOSED_ACKNOWLEDGED') return { variant: 'status-pending', label: 'Đã đóng' };
  if (state === 'INCONSISTENT') {
    return { variant: 'status-pending', label: 'Đang đối soát' };
  }
  return state === 'ACKNOWLEDGED'
    ? { variant: 'approved', label: 'Đã xác nhận' }
    : { variant: 'status-pending', label: 'Chưa xác nhận' };
}

export default function CrewReceivingScreen() {
  useAuthStore(s => s.token); useAuthStore(s => s.user); useAuthStore(s => s.status);
  const identity=currentReceivingIdentity();
  if(!identity)return <SafeAreaScreen appearance="crew" header={<AppHeader title="Yêu cầu cần tiếp nhận" subtitle="" showBack fallbackRoute="/(crew)/home" />}><Text>Cần phiên đăng nhập đội sửa chữa hợp lệ.</Text></SafeAreaScreen>;
  return <ReceivingProjects key={JSON.stringify(identity)} identity={identity} />;
}
function ReceivingProjects({identity}:{identity:ReceivingIdentity}) {
  const [projects,setProjects]=useState<CrewProject[]>([]), [cursor,setCursor]=useState<string|null>(null);
  const [selected,setSelected]=useState<string|null>(null),[error,setError]=useState<string|null>(null),[loading,setLoading]=useState(true);
  const selectedRef=useRef<string|null>(null);
  const [showHelp,setShowHelp]=useState(false);
  const sequence=useRef(0),mounted=useRef(true);
  const current = useCallback(() => mounted.current && sameReceivingIdentity(identity, currentReceivingIdentity()), [identity]);
  const projectIdentity = useMemo(() => selected ? { ...identity, projectId: selected } : null, [identity, selected]);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;sequence.current++;};},[]);
  useEffect(()=>{selectedRef.current=selected;},[selected]);
  const load=useCallback(async(after?: string)=>{
    if (!current()) return;
    const n=++sequence.current;setLoading(true);setError(null);
    try {const page=await discoverReceivingProjects(identity,after);
      if(!current()||n!==sequence.current)return;
      const reconciled=after ? {items:page.items,nextCursor:page.nextCursor,selected:selectedRef.current} : await reconcileReceivingProjects(page,selectedRef.current,
        nextCursor=>discoverReceivingProjects(identity,nextCursor),40);
      if(!current()||n!==sequence.current)return;
      setProjects(old=>Array.from(new Map([...(after?old:[]),...reconciled.items].map(p=>[p.projectId,p])).values()));
      setCursor(reconciled.nextCursor);
      if(!after)setSelected(reconciled.selected);
    }catch(e){if(current()&&n===sequence.current)setError(receivingErrorMessage(e,'API-135'));}
    finally{if(current()&&n===sequence.current)setLoading(false);}
  },[current,identity]);
  useFocusEffect(useCallback(()=>{void load();return ()=>{sequence.current++;};},[load]));
  return <SafeAreaScreen appearance="crew" scroll header={<AppHeader title="Yêu cầu cần tiếp nhận" subtitle="" showBack fallbackRoute="/(crew)/home" />}>
    <CrewContentTransition ready={!loading} replayOnFocus>
    <Pressable onPress={()=>setShowHelp(value=>!value)} accessibilityRole="button" accessibilityState={{expanded:showHelp}} style={styles.helpToggle}>
      <MaterialIcons name="help-outline" size={18} color={colors.brandGold}/><Text style={styles.helpLabel}>Trợ giúp và cập nhật dự án</Text>
    </Pressable>
    {showHelp?<Text style={[typography.caption,styles.helpText]}>Chỉ hiển thị yêu cầu trong các dự án mà máy chủ xác nhận quyền hiện tại. Danh sách có thể chưa bao phủ tất cả dự án của bạn.</Text>:null}
    <View style={styles.projectHeader}>
      <Text style={typography.labelLg}>Dự án</Text>
      {showHelp || error || !projects.length ? <Button appearance="warm" variant="text" title="Cập nhật dự án" loading={loading} disabled={loading} onPress={()=>void load()} style={styles.compactButton} /> : null}
    </View>
    {projects.map(p=>selected===p.projectId&&projects.length===1?
      <View key={p.projectId} style={styles.projectSelected}><MaterialIcons name="check-circle" size={18} color={colors.success}/><View style={styles.projectText}><Text style={typography.labelLg}>{p.projectCode}</Text><Text style={typography.caption}>{p.name}</Text></View></View>:
      <Pressable key={p.projectId} accessibilityRole="button" accessibilityState={{selected:selected===p.projectId,disabled:loading||!!error}} disabled={loading||!!error} onPress={()=>setSelected(p.projectId)} style={({pressed})=>[styles.projectOption,pressed&&styles.pressed]}>
        <MaterialIcons name={selected===p.projectId?'radio-button-checked':'radio-button-unchecked'} size={18} color={selected===p.projectId?colors.brandGold:colors.secondary}/><View style={styles.projectText}><Text style={typography.labelLg}>{p.projectCode}</Text><Text style={typography.caption}>{p.name}</Text></View>
      </Pressable>)}
    {error?<Text accessibilityRole="alert">{error}</Text>:null}
    {!loading&&!error&&!projects.length?<Text>Không có dự án trong phạm vi được máy chủ trả về.</Text>:null}
    {cursor&&!error?<Button appearance="warm" variant="secondary" title="Thêm dự án" disabled={loading} onPress={()=>void load(cursor)} />:null}
    {projectIdentity&&!loading&&!error?<ReceivingRequests key={projectIdentity.projectId} identity={projectIdentity} />:null}
    </CrewContentTransition>
  </SafeAreaScreen>;
}
function ReceivingRequests({identity}:{identity:ReceivingIdentity}) {
  const [step, setStep] = useState<'list' | 'detail'>('list');
  const [items, setItems] = useState<BusinessDutyView[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [selected, setSelected] = useState<BusinessDutyView | null>(null);
  const [needsReview, setNeedsReview] = useState<Set<string>>(() => new Set());
  const [ackAction, setAckAction] = useState<'acknowledge' | 'retry' | null>(null);
  const [detailRetryId, setDetailRetryId] = useState<string | null>(null);
  const [acking, setAcking] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [feedbackType,setFeedbackType]=useState<'error'|'success'>('error');
  const [cursor,setCursor]=useState<string|null>(null);
  const sequence=useRef(0),mounted=useRef(true),ackLock=useRef(false);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;sequence.current++;};},[]);
  const active=useCallback(()=>mounted.current&&sameReceivingIdentity(identity,currentReceivingIdentity(identity.projectId)),[identity]);
  const loadList = useCallback(async (more=false) => {
    if (!active() || ackLock.current) return;
    const n=++sequence.current;setLoading(true);setListError(null);setStep('list');setSelected(null);setAckAction(null);setFeedback(null);setDetailRetryId(null);
    try {const result=await listReceiving(identity,{limit:25,after:more?cursor??undefined:undefined});
      if(!active()||n!==sequence.current)return;
      setNeedsReview(old => {
        const next = more ? new Set(old) : new Set<string>();
        if (more) result.items.forEach(item => next.delete(item.id));
        result.needsReviewIds.forEach(id => next.add(id));
        return next;
      });
      setItems(old=>Array.from(new Map([...(more?old:[]),...result.items].map(v=>[v.id,v])).values()));setCursor(result.continuation);
    }catch(error){if(active()&&n===sequence.current)setListError(receivingErrorMessage(error,'API-135'));}
    finally{if(active()&&n===sequence.current)setLoading(false);}
  },[active,identity,cursor]);
  useEffect(()=>{void loadList();},[identity.projectId]);
  const openDetail=async(requestId:string)=>{
    if(!active()||ackLock.current)return;
    const n=++sequence.current;setLoading(true);setFeedback(null);setDetailRetryId(null);setAckAction(null);
    try {
      const { view, action, blocked, sourceChanged } = await readReceivingForAck(identity, requestId);
      if (!active() || n !== sequence.current) return;
      setNeedsReview(old => {
        if (sourceChanged) return new Set(old).add(requestId);
        if (!old.has(requestId)) return old;
        const next = new Set(old);
        next.delete(requestId);
        return next;
      });
      setSelected(view);
      setItems(old => old.map(item => item.id === view.id ? view : item));
      setAckAction(action);
      setStep('detail');
      if (blocked) {
        setFeedbackType('error');
        setFeedback(receivingErrorMessage(blocked, 'API-137'));
        setDetailRetryId(requestId);
      }
    }
    catch(e){if(active()&&n===sequence.current){setFeedbackType('error');setFeedback(receivingErrorMessage(e,'API-136'));setDetailRetryId(requestId);}}
    finally{if(active()&&n===sequence.current)setLoading(false);}
  };
  const handleAck=async()=>{
    if (!active() || !selected || !ackAction || assessReceivingAck(selected, identity) !== 'PENDING' ||
        loading || ackLock.current) return;
    ackLock.current=true;setAcking(true);setFeedback(null);
    try {
      const result = await acknowledgeReceiving(identity, selected.id);
      if (active()) {
        setSelected(result);setAckAction(null);setItems(old=>old.map(v=>v.id===result.id?result:v));setFeedbackType('success');setFeedback('Máy chủ đã xác nhận bạn tiếp nhận yêu cầu.');
      }
    } catch (error) {
      if (active()) {
        if (receivingSourceChanged(error)) setNeedsReview(old => new Set(old).add(selected.id));
        setAckAction(null);
        setFeedbackType('error');
        setFeedback(receivingErrorMessage(error, 'API-137'));
        setDetailRetryId(selected.id);
      }
    }
    finally{ackLock.current=false;if(active())setAcking(false);}
  };

  const acknowledgmentFor = (request: BusinessDutyView) => needsReview.has(request.id) ? 'INCONSISTENT' : assessReceivingAck(request, identity);

  const renderList = () => {
    if (loading && items.length === 0) {
      return (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.primary} />
          <Text style={[typography.caption, styles.loadingText]}>Đang tải yêu cầu cần tiếp nhận…</Text>
        </View>
      );
    }
    if (listError) {
      return (
        <EmptyState
          icon="error-outline"
          title="Không tải được yêu cầu cần tiếp nhận"
          message={listError}
          actionLabel="Tải lại"
          onAction={() => void loadList()}
        />
      );
    }
    if (items.length === 0) {
      return (
        <EmptyState
          icon="inbox"
          title="Chưa có yêu cầu cần tiếp nhận"
          message="Khi có yêu cầu được gửi cho đội sửa chữa, yêu cầu sẽ xuất hiện tại đây để bạn xác nhận đã tiếp nhận."
        />
      );
    }
    return (
      <View style={styles.list}>
        {items.map((request) => {
          const acknowledgment = acknowledgmentFor(request);
          const state = ackStateChip(acknowledgment);
          return (
            <Pressable
              key={request.id}
              disabled={acking || loading}
              onPress={() => void openDetail(request.id)}
              accessibilityRole="button"
              accessibilityLabel={`${kindLabel(request.kind)} — ${state.label}`}
              style={({ pressed }) => pressed && styles.pressed}
            >
              <Card style={styles.rowCard}>
                <View style={styles.rowHeader}>
                  <View style={styles.rowTitleWrap}>
                    <Text style={[typography.labelLg, styles.rowTitle]}>{kindLabel(request.kind)}</Text>
                  </View>
                  <Chip variant={state.variant} label={state.label} uppercase={false} />
                </View>
                {request.currentDueAt ? <Text style={[typography.labelLg,styles.metaText]}>Hạn xử lý: {formatDateTime(request.currentDueAt)}</Text> : null}
                <View style={styles.metaRow}>
                  <Text style={[typography.caption, styles.metaText]}>{receivingTimingLabel(request, acknowledgment)}</Text>
                </View>
                <View style={styles.metaRow}>
                  <Text style={[typography.caption, styles.metaText]}>
                    {sourceKindLabel(request.sourceKind) ? `Nguồn: ${sourceKindLabel(request.sourceKind)}` : null}
                  </Text>
                </View>
              </Card>
            </Pressable>
          );
        })}
      </View>
    );
  };

  const renderFeedback = () => feedback ? (
    <View accessibilityRole={feedbackType === 'error' ? 'alert' : undefined} accessibilityLiveRegion="polite"
      style={[styles.feedback, { borderLeftColor: feedbackType === 'error' ? colors.error : colors.success }]}>
      <Text style={styles.feedbackText}>{feedback}</Text>
    </View>
  ) : null;

  const renderDetail = () => {
    if (!selected) {
      return null;
    }
    const acknowledgment = acknowledgmentFor(selected);
    const state = ackStateChip(acknowledgment);
    const acknowledged = acknowledgment === 'ACKNOWLEDGED' || acknowledgment === 'CLOSED_ACKNOWLEDGED';
    const ackInconsistent = acknowledgment === 'INCONSISTENT';
    const closed = acknowledgment === 'CLOSED' || acknowledgment === 'CLOSED_ACKNOWLEDGED';
    const sourceLabel = sourceKindLabel(selected.sourceKind);
    return (
      <View>
        <Card style={styles.detailCard}>
          <View style={styles.rowHeader}>
            <Text style={[typography.titleMd, styles.detailTitle]}>{kindLabel(selected.kind)}</Text>
            <Chip variant={state.variant} label={state.label} uppercase={false} />
          </View>

          {selected.currentDueAt ? <View style={styles.infoRow}>
            <Text style={[typography.caption,styles.infoLabel]}>Hạn xử lý</Text><Text style={[typography.bodyMd,styles.infoValue]}>{formatDateTime(selected.currentDueAt)}</Text>
          </View> : null}
          {sourceLabel ? (
            <View style={styles.infoRow}>
              <Text style={[typography.caption, styles.infoLabel]}>Nguồn yêu cầu</Text>
              <Text style={[typography.bodyMd, styles.infoValue]}>{sourceLabel}</Text>
            </View>
          ) : null}
          <View style={styles.infoRow}>
            <Text style={[typography.caption, styles.infoLabel]}>Gửi lúc</Text>
            <Text style={[typography.bodyMd, styles.infoValue]}>
              {formatDateTime(selected.requestedAt)}
            </Text>
          </View>
          {!ackInconsistent ? <View style={styles.infoRow}>
            <Text style={[typography.caption, styles.infoLabel]}>{closed ? 'Đóng lúc' : acknowledged ? 'Đã chờ trước khi nhận' : 'Thời gian chờ'}</Text>
            <Text style={[typography.bodyMd, styles.infoValue]}>
              {closed ? formatDateTime(selected.completedAt) : formatWaiting(selected.waitingSeconds)}
            </Text>
          </View> : null}
          {acknowledged ? (
            <View style={styles.infoRow}>
              <Text style={[typography.caption, styles.infoLabel]}>Đã xác nhận lúc</Text>
              <Text style={[typography.bodyMd, styles.infoValue]}>
                {formatDateTime(selected.acknowledgedAt)}
              </Text>
            </View>
          ) : null}
        </Card>

        {!closed && !acknowledged ? <View style={styles.notice}>
          <MaterialIcons name="info-outline" size={16} color={colors.brandGold} />
          <Text style={[typography.caption, styles.noticeText]}>
            {ackInconsistent ? 'Cần kiểm tra lại dữ liệu xác nhận trước khi tiếp tục.' : 'Hệ thống ghi nhận người tiếp nhận đầu tiên. Xác nhận xong sẽ không thể hoàn tác.'}
          </Text>
        </View> : null}

        {renderFeedback()}
        <Button appearance="warm"
          variant={ackAction ? 'primary' : 'secondary'}
          title={closed ? 'Đã đóng' : acknowledged ? 'Đã xác nhận' : !ackAction ? 'Đang đối soát' :
            ackAction === 'retry' ? 'Thử lại xác nhận' : 'Xác nhận đã tiếp nhận yêu cầu'}
          loading={acking}
          disabled={!ackAction || acking || loading}
          onPress={() => void handleAck()}
          style={styles.ackButton}
        />
      </View>
    );
  };

  return (
    <View style={styles.screen}>
      {step==='detail'?<Pressable disabled={acking} onPress={()=>{sequence.current++;setStep('list');setSelected(null);setAckAction(null);setFeedback(null);setDetailRetryId(null);}} accessibilityRole="button" accessibilityLabel="Quay lại danh sách" style={{minHeight:48,justifyContent:'center'}}><Text style={typography.labelLg}>← Danh sách yêu cầu</Text></Pressable>:null}
      {step === 'list' ? <>
        <View style={styles.listHeader}>
          <Text style={typography.labelLg}>Danh sách yêu cầu</Text>
          {!listError ? <Button appearance="warm" variant="text" title="Làm mới yêu cầu" loading={loading} disabled={loading||acking} onPress={()=>void loadList()} style={styles.compactButton} /> : null}
        </View>
        {renderFeedback()}
        {renderList()}
        {cursor?<Button appearance="warm" variant="secondary" title="Tải thêm yêu cầu" disabled={loading||acking} onPress={()=>void loadList(true)} />:null}
      </> : renderDetail()}
      {detailRetryId || (selected && acknowledgmentFor(selected) === 'INCONSISTENT') ?
        <Button appearance="warm" variant="text" title="Tải lại chi tiết yêu cầu" disabled={loading || acking}
          onPress={() => {
            const requestId = detailRetryId ?? selected?.id;
            if (requestId) void openDetail(requestId);
          }} />
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  feedback: {
    marginTop: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderLeftWidth: 3,
  },
  feedbackText: { ...typography.bodyMd, color: colors.onSurface },
  loading: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xl,
    gap: spacing.sm,
  },
  loadingText: {
    color: colors.secondary,
  },
  list: {
    paddingBottom: spacing.lg,
  },
  rowCard: {
    marginBottom: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rowHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  rowTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 1,
  },
  rowTitle: {
    color: colors.neutral,
    fontSize: 16,
    lineHeight: 24,
    flexShrink: 1,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  metaText: {
    color: colors.secondary,
    flexShrink: 1,
  },
  detailCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  detailTitle: {
    color: colors.neutral,
    fontSize: 16,
    lineHeight: 24,
    flexShrink: 1,
  },
  infoRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  infoLabel: {
    color: colors.secondary,
    flexShrink: 0,
    minWidth: 112,
  },
  infoValue: {
    color: colors.neutral,
    fontSize: 14,
    lineHeight: 21,
    flexShrink: 1,
    textAlign: 'left',
    flexBasis: 190,
    flexGrow: 1,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
    marginTop: spacing.md,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.accentSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  noticeText: {
    color: colors.secondary,
    flex: 1,
  },
  ackButton: {
    marginTop: spacing.lg,
  },
  helpToggle: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  helpLabel: {
    ...typography.labelLg,
    color: colors.secondary,
    flexShrink: 1,
  },
  helpText: {
    color: colors.secondary,
    marginBottom: spacing.sm,
  },
  projectOption: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    marginBottom: spacing.sm,
  },
  projectSelected: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    marginBottom: spacing.sm,
  },
  projectText: { flex: 1, gap: spacing.xs },
  projectHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
    marginBottom: spacing.xs,
  },
  listHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  compactButton: {
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: colors.accentSubtle,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  topBarTitle: {
    color: colors.neutral,
  },
  backButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pressed: {
    opacity: 0.7,
  },
});
