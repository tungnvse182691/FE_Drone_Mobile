import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from './Button';
import { radius, spacing, warmTypography as typography, type RoadGuardTheme } from '../design-tokens';
import { useRoadGuardTheme } from '../hooks/useRoadGuardTheme';
import { useAuthStore } from '../store/auth';
import { loadLocalOperatorTasks, loadLocalOperatorWork, type LocalOperatorTask, type LocalOperatorWork } from '../offline/operatorLocalTasks';
import { openLocalOperatorUploadDraft, type OperatorUploadDraft } from '../api/operatorUploadDraft';
import { formatOperatorTaskDeadline, operatorSurveyTypeLabel, operatorTaskDisplayCode, operatorTaskStatusLabel } from '../api/operator-task-view';
import { OperatorLocalFiles } from './drone/OperatorLocalFiles';
import { RecordingDateTimeField } from './drone/RecordingDateTimeField';

/** Local reading/editing only: no role routes, API calls or command dispatch. */
export function OperatorLocalTasks({ onClose }: { onClose: () => void }) {
  const theme = useRoadGuardTheme();
  const { colors, header } = theme;
  const styles = useMemo(() => createStyles(theme), [theme]);
  const owner = useAuthStore(s => s.user);
  const [tasks, setTasks] = useState<LocalOperatorTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState<LocalOperatorTask | null>(null);
  useEffect(() => {
    if (selected) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => subscription.remove();
  }, [onClose, selected]);
  useEffect(() => {
    let active = true;
    const unsubscribe = useAuthStore.subscribe(() => {
      active = false;
      setTasks([]);
      onClose();
    });
    void (async () => {
      try {
        const scope = await useAuthStore.getState().operatorLocalReadScope();
        if (!scope) throw Error('local_session_unavailable');
        const rows = await loadLocalOperatorTasks(scope, () => active);
        if (active) setTasks(rows);
      } catch { if (active) setError(true); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; unsubscribe(); };
  }, [owner, onClose]);
  if (selected) return <OperatorLocalTaskDetail task={selected} onBack={()=>setSelected(null)} />;
  return <SafeAreaView style={styles.root}>
    <View style={styles.toolbar}>
      <Pressable accessibilityRole="button" accessibilityLabel="Quay lại kết nối" onPress={onClose} style={styles.backButton}>
        <MaterialIcons name="arrow-back" size={24} color={header.text}/>
      </Pressable>
      <View style={styles.toolbarTitle}><Text style={styles.title}>Nhiệm vụ đã tải</Text><Text style={[styles.caption, styles.headerCaption]}>Bản lưu trên thiết bị</Text></View>
      {!loading&&!error?<View style={styles.countBadge} accessibilityLabel={`${tasks.length} nhiệm vụ đã tải`}><Text style={styles.count}>{tasks.length}</Text></View>:null}
    </View>
    <ScrollView contentContainerStyle={styles.detailContent}>
      <View style={styles.notice}><MaterialIcons name="cloud-off" size={18} color={colors.secondary} accessible={false}/><Text style={styles.noticeText}>Có thể xem và lưu nháp. Kết nối lại để cập nhật phân công và gửi dữ liệu.</Text></View>
      {loading ? <ActivityIndicator color={colors.primary} /> : null}
      {error ? <Text style={styles.description}>Chưa đọc được bản lưu của tài khoản này. Dữ liệu vẫn được giữ trên máy.</Text> : null}
      {!loading && !error && !tasks.length ? <Text style={styles.description}>Chưa có nhiệm vụ đã tải cho phiên đăng nhập này.</Text> : null}
      {tasks.map(task => <Pressable key={task.id} accessibilityRole="button"
        accessibilityLabel={`Mở nhiệm vụ ${operatorTaskDisplayCode(task.id, null, tasks.map(item => item.id))}, ${operatorSurveyTypeLabel(task.surveyType)}, ${operatorTaskStatusLabel(task.status)}`}
        onPress={()=>setSelected(task)} style={({pressed})=>[styles.taskRow,pressed&&styles.taskPressed]}>
        <View style={styles.taskHeading}>
          <Text style={styles.taskTitle}>{operatorSurveyTypeLabel(task.surveyType)}</Text>
          <MaterialIcons name="chevron-right" size={22} color={colors.secondary} accessible={false}/>
        </View>
        <View style={styles.taskMetadata}>
          <Text style={styles.taskCode}>Mã {operatorTaskDisplayCode(task.id, null, tasks.map(item => item.id))}</Text>
          <Text style={styles.caption}>{task.segmentCount} đoạn khảo sát</Text>
        </View>
        <View style={styles.taskFooter}>
          <View style={styles.statusBadge}><Text style={styles.statusText}>{operatorTaskStatusLabel(task.status)}</Text></View>
          <Text style={styles.cachedAt}>Đã tải {formatOperatorTaskDeadline(task.cachedAt)??'Chưa rõ thời gian'}</Text>
        </View>
      </Pressable>)}
    </ScrollView>
    <View style={styles.saveBar}><Button appearance="warm" variant="primary" title="Quay lại kết nối" onPress={onClose}
      icon={<MaterialIcons name="wifi" size={20} color={colors.onPrimary} accessible={false}/>}
      style={styles.connectionButton}/></View>
  </SafeAreaView>;
}

function OperatorLocalTaskDetail({task,onBack}:{task:LocalOperatorTask;onBack:()=>void}) {
  const theme = useRoadGuardTheme();
  const { colors, header } = theme;
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [work,setWork]=useState<LocalOperatorWork|null>(null);
  const [draft,setDraft]=useState<OperatorUploadDraft>({recordedAt:'',timeOffset:'',videoKey:null,telemetryKey:null});
  const [runtime,setRuntime]=useState<Awaited<ReturnType<typeof openLocalOperatorUploadDraft>>|null>(null);
  const activeRef=useRef(false), saveLock=useRef(false);
  const [dirty,setDirty]=useState(false);
  const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[message,setMessage]=useState<string|null>(null);
  useEffect(()=>{
    let active=true,opened:Awaited<ReturnType<typeof openLocalOperatorUploadDraft>>|undefined;
    activeRef.current=true;
    const unsubscribe=useAuthStore.subscribe(()=>{active=false;activeRef.current=false;setRuntime(null);setWork(null);});
    void(async()=>{
      try {
        const scope=await useAuthStore.getState().operatorLocalReadScope();
        if(!scope||!active)throw Error('local_session_changed');
        // A missing/unreadable work snapshot must not hide a separately saved draft.
        let cached:LocalOperatorWork|null=null;
        try{cached=await loadLocalOperatorWork(scope,task.id,()=>active);}catch{if(!active)return;}
        if(!active)return;setWork(cached);
        opened=await openLocalOperatorUploadDraft(task.id);
        if(!active){opened.close();return;}
        const saved=await opened.read();if(!active)return;
        if(saved)setDraft(saved);setRuntime(opened);
      }catch{opened?.close();if(active)setMessage('Chưa mở được bản nháp. Dữ liệu đã lưu vẫn được giữ.');}
      finally{if(active)setLoading(false);}
    })();
    return()=>{active=false;activeRef.current=false;unsubscribe();opened?.close();};
  },[task.id]);
  const save=async()=>{
    if(!runtime||saveLock.current||!activeRef.current)return;
    saveLock.current=true;setSaving(true);setMessage(null);
    try{await runtime.save(draft);if(activeRef.current){setDirty(false);setMessage('Đã lưu nháp trên máy. Chưa gửi.');}}
    catch{if(activeRef.current)setMessage('Không lưu được thay đổi. Bản nháp trước vẫn được giữ.');}
    finally{saveLock.current=false;if(activeRef.current)setSaving(false);}
  };
  const back=()=>{
    if(saveLock.current)return;
    if(!dirty){onBack();return;}
    Alert.alert('Thay đổi chưa lưu','Lưu nháp trước khi quay lại để giữ thay đổi.',[
      {text:'Tiếp tục chỉnh sửa',style:'cancel'},
      {text:'Bỏ thay đổi',style:'destructive',onPress:onBack},
    ]);
  };
  useEffect(()=>{
    const subscription=BackHandler.addEventListener('hardwareBackPress',()=>{back();return true;});
    return()=>subscription.remove();
  },[dirty,onBack]);
  return <SafeAreaView style={styles.root}>
    <View style={styles.toolbar}>
      <Pressable accessibilityRole="button" accessibilityLabel="Quay lại nhiệm vụ đã tải" disabled={saving} onPress={back} style={styles.backButton}>
        <MaterialIcons name="arrow-back" size={24} color={header.text}/>
      </Pressable>
      <View style={styles.toolbarTitle}>
        <Text style={styles.title}>Nháp khảo sát</Text>
        <View style={styles.taskMetadata}><Text style={[styles.caption, styles.headerCaption]}>Mã {operatorTaskDisplayCode(task.id)}</Text><View style={styles.offlineBadge}><MaterialIcons name="cloud-off" size={14} color={colors.secondary} accessible={false}/><Text style={styles.caption}>Ngoại tuyến</Text></View></View>
      </View>
    </View>
    <KeyboardAvoidingView style={styles.body} behavior={Platform.OS==='ios'?'padding':'height'}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.detailContent}>
        <View style={styles.notice}><MaterialIcons name="info-outline" size={18} color={colors.secondary} accessible={false}/><Text style={styles.noticeText}>Lưu nháp trên máy. Kết nối lại để cập nhật và gửi.</Text></View>
        <View style={styles.detailCard}>
          <View style={styles.sectionHeading}><MaterialIcons name="assignment" size={18} color={colors.brandGold} accessible={false}/><Text style={styles.sectionLabel}>Gói công việc</Text></View>
          {loading?<ActivityIndicator/>:work?<>
            <Text style={styles.surveyTitle}>{operatorSurveyTypeLabel(work.surveyType)}</Text>
            <View style={styles.summaryGrid}>
              <View style={styles.summaryField}><Text style={styles.caption}>Phạm vi</Text><Text style={styles.summaryValue}>{work.segmentCount} đoạn khảo sát</Text></View>
              <View style={styles.summaryField}><Text style={styles.caption}>Hạn bay</Text><Text style={styles.summaryValue}>{formatOperatorTaskDeadline(work.dueAt)??'Chưa có thời hạn'}</Text></View>
            </View>
            <View style={styles.accessRow}><MaterialIcons name="place" size={20} color={colors.brandGold} accessible={false}/><View style={styles.accessText}><Text style={styles.caption}>Điểm tiếp cận</Text><Text selectable style={styles.summaryValue}>{work.access?`${work.access[1].toFixed(6)}, ${work.access[0].toFixed(6)}`:'Chưa có trong bản lưu'}</Text></View></View>
          </>:<Text style={styles.description}>Chưa có gói công việc trong bản lưu.</Text>}
        </View>
        <View style={styles.detailCard}>
          <View style={styles.sectionHeading}><MaterialIcons name="video-library" size={18} color={colors.brandGold} accessible={false}/><Text style={styles.sectionTitle}>Tệp khảo sát</Text></View>
          {runtime?<OperatorLocalFiles taskId={task.id} selectedVideoKey={draft.videoKey} onSelect={file=>{if(!activeRef.current||saveLock.current||file.kind!=='VIDEO')return;setDraft(d=>({...d,videoKey:file.key}));setDirty(true);setMessage(null);}}/>:<Text style={styles.caption}>Đang mở tệp đã lưu…</Text>}
        </View>
        <View style={styles.detailCard}>
          <View style={styles.sectionHeading}><MaterialIcons name="schedule" size={18} color={colors.brandGold} accessible={false}/><Text style={styles.sectionTitle}>Thông tin ghi hình</Text></View>
          <View style={styles.field}>
            <Text style={styles.description}>Thời gian ghi hình</Text>
            <RecordingDateTimeField value={draft.recordedAt} disabled={!runtime||loading||saving} onChangeText={recordedAt=>{if(!activeRef.current||saveLock.current)return;setDraft(d=>({...d,recordedAt}));setDirty(true);setMessage(null);}}/>
          </View>
        </View>
      </ScrollView>
      <View style={styles.saveBar}>
        <Text accessibilityLiveRegion="polite" style={styles.caption}>{message??(dirty?'Có thay đổi chưa lưu':'Bản nháp trên thiết bị · Chưa gửi')}</Text>
        <Button appearance="warm" variant="primary" title="Lưu nháp trên máy" style={styles.saveButton} loading={saving} disabled={!runtime||loading||saving} onPress={()=>void save()}/>
      </View>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

const createStyles = ({ colors, header }: RoadGuardTheme) => StyleSheet.create({
  root: { flex: 1, width: '100%', backgroundColor: header.background },
  description: { ...typography.bodyMd, color: colors.secondary },
  caption: { ...typography.caption, color: colors.secondary },
  countBadge:{minWidth:40,minHeight:40,padding:spacing.sm,alignItems:'center',justifyContent:'center',borderRadius:radius.lg,backgroundColor:colors.surfaceAlt,marginRight:spacing.sm},
  count:{...typography.titleMd,color:colors.secondary,fontVariant:['tabular-nums']},
  taskRow:{gap:spacing.xs,paddingHorizontal:spacing.md,paddingVertical:spacing.sm+spacing.xs,minHeight:100,borderWidth:1,borderColor:colors.border,borderRadius:radius.lg,backgroundColor:colors.surface},
  taskPressed:{backgroundColor:colors.surfaceAlt},
  taskHeading:{flexDirection:'row',alignItems:'center',gap:spacing.sm},
  taskTitle:{...typography.titleMd,color:colors.neutral,flex:1,minWidth:0},
  taskMetadata:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:spacing.sm},
  taskCode:{...typography.caption,color:colors.secondary,fontVariant:['tabular-nums']},
  taskFooter:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:spacing.sm,borderTopWidth:1,borderTopColor:colors.border,paddingTop:spacing.sm},
  statusBadge:{paddingHorizontal:spacing.sm,paddingVertical:spacing.xs,borderRadius:radius.full,backgroundColor:colors.surfaceAlt,maxWidth:'100%'},
  statusText:{...typography.caption,fontFamily:typography.labelLg.fontFamily,color:colors.secondary},
  cachedAt:{...typography.caption,color:colors.secondary,flexShrink:1},
  body:{flex:1,backgroundColor:colors.background},
  toolbar:{flexDirection:'row',alignItems:'center',gap:spacing.sm,paddingHorizontal:spacing.sm,paddingVertical:spacing.sm,borderBottomWidth:1,borderBottomColor:header.border,backgroundColor:header.background},
  backButton:{minWidth:48,minHeight:48,alignItems:'center',justifyContent:'center'},
  toolbarTitle:{flex:1,minWidth:0,gap:spacing.xs},
  title:{...typography.titleLg,color:header.text},
  headerCaption:{color:header.muted},
  offlineBadge:{flexDirection:'row',alignItems:'center',gap:spacing.xs,paddingHorizontal:spacing.sm,paddingVertical:spacing.xs,backgroundColor:colors.surfaceAlt,borderRadius:radius.full},
  detailContent:{padding:spacing.md,gap:spacing.md,flexGrow:1,backgroundColor:colors.background},
  notice:{flexDirection:'row',alignItems:'flex-start',gap:spacing.sm,padding:spacing.sm,backgroundColor:colors.surface,borderRadius:radius.md},
  noticeText:{...typography.caption,color:colors.secondary,flex:1},
  detailCard:{padding:spacing.md,gap:spacing.md,borderWidth:1,borderColor:colors.border,borderRadius:radius.xl,backgroundColor:colors.surface},
  sectionHeading:{flexDirection:'row',alignItems:'center',gap:spacing.sm},
  sectionLabel:{...typography.labelLg,color:colors.secondary},
  sectionTitle:{...typography.titleMd,color:colors.neutral},
  surveyTitle:{...typography.titleLg,color:colors.neutral},
  summaryGrid:{flexDirection:'row',flexWrap:'wrap',gap:spacing.md},
  summaryField:{flexGrow:1,flexBasis:120,gap:spacing.xs},
  summaryValue:{...typography.bodyMd,fontFamily:typography.labelLg.fontFamily,color:colors.neutral},
  accessRow:{flexDirection:'row',alignItems:'center',gap:spacing.sm,borderTopWidth:1,borderTopColor:colors.border,paddingTop:spacing.md},
  accessText:{flex:1,minWidth:0,gap:spacing.xs},
  field:{gap:spacing.sm},
  saveBar:{padding:spacing.md,gap:spacing.sm,borderTopWidth:1,borderTopColor:colors.border,backgroundColor:colors.surface},
  saveButton:{minHeight:52,borderRadius:radius.lg},
  connectionButton:{minHeight:52,borderRadius:radius.lg},
});
