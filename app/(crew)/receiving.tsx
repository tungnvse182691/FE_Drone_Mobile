import React, { useCallback, useState, useRef, useEffect } from 'react';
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
import { repairCommandErrorMessage } from '../../src/hooks/useRepairBootstrap';
import { useAuthStore } from '../../src/store/auth';
import { currentReceivingIdentity, sameReceivingIdentity, type ReceivingIdentity } from '../../src/api/crewReceivingDraft';
import { discoverReceivingProjects, listReceiving, readReceiving, readReceivingTask, acknowledgeReceiving, type ReceivingView as BusinessDutyView } from '../../src/api/crewReceivingWorkflow';
import type { CrewProject, FieldTaskViewFact } from '../../src/api/crewApi';
import { radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { createCrewStyles } from '../../src/components/crew/crewTheme';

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
    ? foundCurrent || !page.nextCursor ? (foundCurrent ? current : null) : current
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

export function receivingTimingLabel(request: Pick<BusinessDutyView, 'completedAt' | 'requestedAt' | 'waitingSeconds' | 'acknowledgedAt'>): string {
  const displayDate = (iso: string | null) => {
    if (!iso) return '—';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return 'Chưa có thời điểm hợp lệ';
    return `${date.toLocaleDateString('vi-VN')} ${date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`;
  };
  const displayWaiting = (seconds: number) => {
    if (seconds <= 0) return '—';
    const hours = Math.floor(seconds / 3600), minutes = Math.floor((seconds % 3600) / 60);
    const days = Math.floor(hours / 24), remainingHours = hours % 24;
    if (days > 0) return remainingHours > 0 ? `${days} ngày ${remainingHours} giờ` : `${days} ngày`;
    return hours > 0 ? `${hours} giờ ${minutes} phút` : `${minutes} phút`;
  };
  if (request.completedAt) return `Đóng lúc ${displayDate(request.completedAt)}`;
  if (request.acknowledgedAt) return `Gửi lúc ${displayDate(request.requestedAt)} • Đã xác nhận sau ${displayWaiting(request.waitingSeconds)}`;
  return `Gửi lúc ${displayDate(request.requestedAt)} • Chờ ${displayWaiting(request.waitingSeconds)}`;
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

export function ackStateChip(request: BusinessDutyView): { variant: ChipVariant; label: string } {
  if (request.completedAt) return { variant: 'status-pending', label: 'Đã đóng' };
  if (Boolean(request.acknowledgmentId) !== Boolean(request.acknowledgedAt)) {
    return { variant: 'status-pending', label: 'Đang đối soát' };
  }
  return request.acknowledgmentId && request.acknowledgedAt
    ? { variant: 'approved', label: 'Đã xác nhận' }
    : { variant: 'status-pending', label: 'Chưa xác nhận' };
}

export function canAcknowledgeReceiving(request: Pick<BusinessDutyView, 'acknowledgmentId' | 'acknowledgedAt' | 'completedAt'>): boolean {
  return !request.completedAt && !request.acknowledgmentId && !request.acknowledgedAt;
}

export default function CrewReceivingScreen() {
  const { colors } = useStyles();
  useAuthStore(s => s.token); useAuthStore(s => s.user); useAuthStore(s => s.status);
  const identity=currentReceivingIdentity();
  if(!identity)return <SafeAreaScreen appearance="crew" header={<AppHeader subtitle="Yêu cầu cần tiếp nhận" showBack fallbackRoute="/(crew)/home" />}><Text style={{ color: colors.onSurface }}>Cần phiên đăng nhập đội sửa chữa hợp lệ.</Text></SafeAreaScreen>;
  return <ReceivingProjects key={JSON.stringify(identity)} identity={identity} />;
}
function ReceivingProjects({identity}:{identity:ReceivingIdentity}) {
  const { colors, styles } = useStyles();
  const [projects,setProjects]=useState<CrewProject[]>([]), [cursor,setCursor]=useState<string|null>(null);
  const [selected,setSelected]=useState<string|null>(null),[error,setError]=useState<string|null>(null),[loading,setLoading]=useState(false);
  const selectedRef=useRef<string|null>(null);
  const [showHelp,setShowHelp]=useState(false);
  const sequence=useRef(0),mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;sequence.current++;};},[]);
  useEffect(()=>{selectedRef.current=selected;},[selected]);
  const load=useCallback(async(more=false)=>{
    const n=++sequence.current;setLoading(true);setError(null);
    try {const page=await discoverReceivingProjects(identity,more?cursor??undefined:undefined);
      if(!mounted.current||n!==sequence.current)return;
      const reconciled=more ? {items:page.items,nextCursor:page.nextCursor,selected:selectedRef.current} : await reconcileReceivingProjects(page,selectedRef.current,
        nextCursor=>discoverReceivingProjects(identity,nextCursor),40);
      if(!mounted.current||n!==sequence.current)return;
      setProjects(old=>Array.from(new Map([...(more?old:[]),...reconciled.items].map(p=>[p.projectId,p])).values()));
      setCursor(reconciled.nextCursor);
      if(!more)setSelected(reconciled.selected);
    }catch(e){if(mounted.current&&n===sequence.current)setError(repairCommandErrorMessage(e));}
    finally{if(mounted.current&&n===sequence.current)setLoading(false);}
  },[identity,cursor]);
  useFocusEffect(useCallback(()=>{void load(false);},[identity]));
  return <SafeAreaScreen appearance="crew" scroll header={<AppHeader subtitle="Yêu cầu cần tiếp nhận" showBack fallbackRoute="/(crew)/home" />}>
    <CrewContentTransition ready={!loading} replayOnFocus>
    <Pressable onPress={()=>setShowHelp(value=>!value)} accessibilityRole="button" accessibilityState={{expanded:showHelp}} style={styles.helpToggle}>
      <MaterialIcons name="help-outline" size={18} color={colors.brandGold}/><Text style={styles.helpLabel}>Trợ giúp và cập nhật dự án</Text>
    </Pressable>
    {showHelp?<Text style={[typography.caption,styles.helpText]}>Chỉ hiển thị yêu cầu trong các dự án mà máy chủ xác nhận quyền hiện tại. Danh sách có thể chưa bao phủ tất cả dự án của bạn.</Text>:null}
    <View style={styles.projectHeader}>
      <Text style={[{ color: colors.onSurface }, typography.labelLg]}>Dự án</Text>
      {showHelp || error || !projects.length ? <Button appearance="warm" variant="text" title="Cập nhật dự án" loading={loading} onPress={()=>void load(false)} style={styles.compactButton} /> : null}
    </View>
    {projects.map(p=>selected===p.projectId&&projects.length===1?
      <View key={p.projectId} style={styles.projectSelected}><MaterialIcons name="check-circle" size={18} color={colors.success}/><View style={styles.projectText}><Text style={[{ color: colors.onSurface }, typography.labelLg]}>{p.projectCode}</Text><Text style={[{ color: colors.onSurface }, typography.caption]}>{p.name}</Text></View></View>:
      <Pressable key={p.projectId} accessibilityRole="button" accessibilityState={{selected:selected===p.projectId}} onPress={()=>setSelected(p.projectId)} style={({pressed})=>[styles.projectOption,pressed&&styles.pressed]}>
        <MaterialIcons name={selected===p.projectId?'radio-button-checked':'radio-button-unchecked'} size={18} color={selected===p.projectId?colors.brandGold:colors.secondary}/><View style={styles.projectText}><Text style={[{ color: colors.onSurface }, typography.labelLg]}>{p.projectCode}</Text><Text style={[{ color: colors.onSurface }, typography.caption]}>{p.name}</Text></View>
      </Pressable>)}
    {error?<Text style={{ color: colors.onSurface }} accessibilityRole="alert">{error}</Text>:null}
    {!loading&&!error&&!projects.length?<Text style={{ color: colors.onSurface }}>Không có dự án trong phạm vi được máy chủ trả về.</Text>:null}
    {cursor?<Button appearance="warm" variant="secondary" title="Thêm dự án" disabled={loading} onPress={()=>void load(true)} />:null}
    {selected?<ReceivingRequests key={selected} identity={{...identity,projectId:selected}} />:null}
    </CrewContentTransition>
  </SafeAreaScreen>;
}
function ReceivingRequests({identity}:{identity:ReceivingIdentity}) {
  const { colors, styles } = useStyles();
  const [step, setStep] = useState<'list' | 'detail'>('list');
  const [items, setItems] = useState<BusinessDutyView[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [selected, setSelected] = useState<BusinessDutyView | null>(null);
  const [taskDetail,setTaskDetail]=useState<FieldTaskViewFact|null>(null);
  const [taskError,setTaskError]=useState(false),[technical,setTechnical]=useState(false);
  const [acking, setAcking] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [feedbackType,setFeedbackType]=useState<'error'|'success'>('error');
  const [cursor,setCursor]=useState<string|null>(null);
  const sequence=useRef(0),mounted=useRef(true),ackLock=useRef(false);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;sequence.current++;};},[]);
  const active=()=>mounted.current&&sameReceivingIdentity(identity,currentReceivingIdentity(identity.projectId));
  const loadList = useCallback(async (more=false) => {
    const n=++sequence.current;setLoading(true);setListError(null);setStep('list');setSelected(null);setFeedback(null);
    try {const result=await listReceiving(identity,{limit:25,after:more?cursor??undefined:undefined});
      if(!active()||n!==sequence.current)return;
      setItems(old=>Array.from(new Map([...(more?old:[]),...result.items].map(v=>[v.id,v])).values()));setCursor(result.continuation);
    }catch(error){if(active()&&n===sequence.current)setListError(repairCommandErrorMessage(error));}
    finally{if(active()&&n===sequence.current)setLoading(false);}
  },[identity,cursor]);
  useEffect(()=>{void loadList();},[identity.projectId]);
  const openDetail=async(requestId:string)=>{
    if(ackLock.current)return;
    const n=++sequence.current;setLoading(true);setFeedback(null);setTaskDetail(null);setTaskError(false);setTechnical(false);
    try{const detail=await readReceiving(identity,requestId);if(!active()||n!==sequence.current)return;
      setSelected(detail);setStep('detail');
      if(detail.kind==='CrewSupplement'&&detail.scopeId){
        try{const task=await readReceivingTask(identity,detail);if(active()&&n===sequence.current)setTaskDetail(task);}
        catch{if(active()&&n===sequence.current)setTaskError(true);}
      }
    }
    catch(e){if(active()&&n===sequence.current){setFeedbackType('error');setFeedback(repairCommandErrorMessage(e));}}
    finally{if(active()&&n===sequence.current)setLoading(false);}
  };
  const handleAck=async()=>{
    if(!selected||selected.acknowledgmentId||selected.completedAt||ackLock.current)return;
    ackLock.current=true;setAcking(true);setFeedback(null);
    try{const result=await acknowledgeReceiving(identity,selected.id);if(active()){
      setSelected(result);setItems(old=>old.map(v=>v.id===result.id?result:v));setFeedbackType('success');setFeedback('Máy chủ đã xác nhận bạn tiếp nhận yêu cầu. Đây không phải phê duyệt hay hoàn thành sửa chữa.');
    }}catch(e){if(active()){setFeedbackType('error');setFeedback(repairCommandErrorMessage(e)+' Lệnh được giữ để đối soát; thử lại giữ nguyên khóa và phiên bản.');}}
    finally{ackLock.current=false;if(active())setAcking(false);}
  };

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
          const state = ackStateChip(request);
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
                  <Text style={[typography.caption, styles.metaText]}>{receivingTimingLabel(request)}</Text>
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
    const state = ackStateChip(selected);
    const acknowledged = Boolean(selected.acknowledgmentId && selected.acknowledgedAt);
    const ackInconsistent = Boolean(selected.acknowledgmentId) !== Boolean(selected.acknowledgedAt);
    const closed = Boolean(selected.completedAt);
    const sourceLabel = sourceKindLabel(selected.sourceKind);
    return (
      <View>
        <Card style={styles.detailCard}>
          <View style={styles.rowHeader}>
            <Text style={[typography.titleMd, styles.detailTitle]}>{kindLabel(selected.kind)}</Text>
            <Chip variant={state.variant} label={state.label} uppercase={false} />
          </View>

          {taskDetail?.instructions ? <Text style={[typography.bodyMd,styles.infoValue]}>{taskDetail.instructions}</Text> : null}
          {taskDetail?.purpose ? <Text style={[typography.caption,styles.metaText]}>{taskDetail.purpose==='Verification'?'Xác minh hiện trường':taskDetail.purpose==='PreMeasurement'?'Đo kiểm hiện trường':taskDetail.purpose==='PostRepair'?'Kiểm tra sau sửa chữa':'Nhiệm vụ hiện trường'}</Text> : null}
          {selected.currentDueAt || taskDetail?.dueAt ? <View style={styles.infoRow}>
            <Text style={[typography.caption,styles.infoLabel]}>Hạn xử lý</Text><Text style={[typography.bodyMd,styles.infoValue]}>{formatDateTime(selected.currentDueAt??taskDetail?.dueAt??null)}</Text>
          </View> : null}
          {taskError ? <Text style={[typography.caption,styles.metaText]}>Chưa tải được thông tin nhiệm vụ liên quan. Thông tin yêu cầu bên dưới vẫn được giữ.</Text> : null}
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
          <View style={styles.infoRow}>
            <Text style={[typography.caption, styles.infoLabel]}>{closed ? 'Đóng lúc' : acknowledged ? 'Đã chờ trước khi nhận' : 'Thời gian chờ'}</Text>
            <Text style={[typography.bodyMd, styles.infoValue]}>
              {closed ? formatDateTime(selected.completedAt) : formatWaiting(selected.waitingSeconds)}
            </Text>
          </View>
          {acknowledged ? (
            <View style={styles.infoRow}>
              <Text style={[typography.caption, styles.infoLabel]}>Đã xác nhận lúc</Text>
              <Text style={[typography.bodyMd, styles.infoValue]}>
                {formatDateTime(selected.acknowledgedAt)}
              </Text>
            </View>
          ) : null}
          <Button appearance="warm" variant="text" title={technical?'Ẩn chi tiết kỹ thuật':'Chi tiết kỹ thuật'} onPress={()=>setTechnical(value=>!value)}/>
          {technical ? <Text selectable style={[typography.caption,styles.metaText]}>Mã yêu cầu: {selected.id}</Text> : null}
        </Card>

        {!closed && !acknowledged ? <View style={styles.notice}>
          <MaterialIcons name="info-outline" size={16} color={colors.brandGold} />
          <Text style={[typography.caption, styles.noticeText]}>
            {ackInconsistent ? 'Dữ liệu xác nhận chưa đầy đủ; cần đối soát trước khi tiếp tục.' : 'Xác nhận là thao tác bất biến: yêu cầu sẽ được ghi nhận cho người tiếp nhận đầu tiên. Xác nhận là không thể hoàn tác.'}
          </Text>
        </View> : null}

        {renderFeedback()}
        <Button appearance="warm"
          variant={closed || acknowledged || ackInconsistent ? 'secondary' : 'primary'}
          title={closed ? 'Đã đóng' : acknowledged ? 'Đã xác nhận' : ackInconsistent ? 'Đang đối soát' : 'Xác nhận đã tiếp nhận yêu cầu'}
          loading={acking}
          disabled={!canAcknowledgeReceiving(selected) || acking}
          onPress={() => void handleAck()}
          style={styles.ackButton}
        />
      </View>
    );
  };

  return (
    <View style={styles.screen}>
      {step==='detail'?<Pressable disabled={acking} onPress={()=>{sequence.current++;setStep('list');setSelected(null);setFeedback(null);}} accessibilityRole="button" accessibilityLabel="Quay lại danh sách" style={{minHeight:48,justifyContent:'center'}}><Text style={[{ color: colors.onSurface }, typography.labelLg]}>← Danh sách yêu cầu</Text></Pressable>:null}
      {step === 'list' ? <>
        <View style={styles.listHeader}>
          <Text style={[{ color: colors.onSurface }, typography.labelLg]}>Danh sách yêu cầu</Text>
          {!listError ? <Button appearance="warm" variant="text" title="Làm mới yêu cầu" loading={loading} disabled={loading||acking} onPress={()=>void loadList()} style={styles.compactButton} /> : null}
        </View>
        {renderFeedback()}
        {renderList()}
        {cursor?<Button appearance="warm" variant="secondary" title="Tải thêm yêu cầu" disabled={loading||acking} onPress={()=>void loadList(true)} />:null}
      </> : renderDetail()}
    </View>
  );
}

const useStyles = createCrewStyles(({ colors, tones }) => {
  const styles = StyleSheet.create({
    requestId: { ...typography.labelSm, color: colors.neutral, backgroundColor: colors.divider, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, lineHeight: 18, flexShrink: 1 },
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
  return { colors, styles };
});
