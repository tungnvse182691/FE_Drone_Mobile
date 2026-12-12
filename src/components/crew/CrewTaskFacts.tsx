import React, { useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { CrewPressable as Pressable } from './CrewMotion';
import { MaterialIcons } from '@expo/vector-icons';
import { radius, spacing, warmTypography as typography } from '../../design-tokens';
import { createCrewStyles } from './crewTheme';
import { Button } from '../Button';
import { Card } from '../Card';
import { readAssignedFieldFacts, currentQueueIdentity, crewReadGuard } from '../../api/crewSafetyWorkflow';
import { sameQueueIdentity } from '../../offline/upload-queue';
import { useRouter } from 'expo-router';
import { CREW_TASK_MAP } from '../../constants/routes';
import { crewDefectCoordinates } from '../../utils/crew-map-geometry';
import { crewLocationReferences } from '../../utils/crew-task-location';
import { CrewTechnicalDetails } from './CrewTechnicalDetails';

/** Kind values verified against Candidate3 FieldInspectionWorkflowRepository emit calls. */
export function crewEventLabel(kind: string): string {
  const labels: Record<string,string> = { ASSIGNED:'Đã giao nhiệm vụ', REASSIGNED:'Đã điều chỉnh phân công', ACCEPTED:'Đã nhận nhiệm vụ', REJECTED:'Đã từ chối nhiệm vụ', CANCELLED:'Đã hủy nhiệm vụ', STARTED:'Đã bắt đầu nhiệm vụ', SUBMITTED:'Đã gửi kết quả', SUPPLEMENT:'Đã yêu cầu bổ sung', REVIEWED:'Đã ghi nhận xem xét', IMPACT_CONTINUE:'Tiếp tục sau đánh giá ảnh hưởng', IMPACT_VERIFY:'Kiểm tra sau đánh giá ảnh hưởng' };
  return labels[kind] ?? 'Sự kiện nhiệm vụ chưa có nhãn';
}
export function crewHistoryTime(value?: string | null): string {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Chưa có thời gian hợp lệ';
  try { return new Intl.DateTimeFormat('vi-VN', { timeZone:'Asia/Ho_Chi_Minh', day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit', hourCycle:'h23' }).format(new Date(value)); }
  catch { return 'Chưa có thời gian hợp lệ'; }
}

/** Mounted on the real assigned detail route. Explicit reads only; no mutation on mount/focus. */
export function CrewTaskFacts({projectId,taskId}:{projectId:string;taskId:string}) {
  const { colors, styles } = useStyles();
  const router = useRouter();
  const [identity]=useState(currentQueueIdentity);
  const [facts,setFacts]=useState<Awaited<ReturnType<typeof readAssignedFieldFacts>>|null>(null);
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [showGeometry,setShowGeometry]=useState(false);
  const [showFacts,setShowFacts]=useState(false);
  const [showAllHistory,setShowAllHistory]=useState(false);
  const sequence=useRef(0);
  React.useEffect(()=>()=>{sequence.current++;},[]);
  const read=async()=>{
    if(!identity||busy)return;const n=++sequence.current;setBusy(true);setError('');setFacts(null);setShowGeometry(false);setShowAllHistory(false);
    try {const result=await readAssignedFieldFacts(identity,projectId,taskId);crewReadGuard(identity);if(n===sequence.current){setFacts(result);setShowFacts(true);}}
    catch(e) {if(n===sequence.current && sameQueueIdentity(identity)) {
      const status=(e as {response?:{status?:number}})?.response?.status;
      const changed = ['crew_task_changed', 'crew_location_references_changed', 'geometry_source_changed'].includes((e as Error)?.message);
      setError(status===401?'Phiên đã hết hạn.':status===403?'Không có quyền đọc nhiệm vụ.':status===404?'Nguồn không còn tồn tại.':status===409||changed?'Dữ liệu nhiệm vụ đã thay đổi. Vui lòng tải lại.':'Không đọc được dữ liệu. Tải lại để thử lại.');
    }} finally {if(n===sequence.current)setBusy(false);}
  };
  try {if(!identity)return null;crewReadGuard(identity);}catch{return null;}
  const target=crewDefectCoordinates(facts?.defectTarget);
  const referenceCount = crewLocationReferences(facts?.locationReferences).items.length;
  const events=facts?.history.events??[];
  const visibleEvents=showAllHistory?events:events.slice(0,3);
  return <Card style={styles.card}>
    {!facts ? <Pressable testID="crew-task-facts-open" accessibilityRole="button" accessibilityLabel="Xem vị trí / lịch sử" accessibilityState={{disabled:busy,busy}} disabled={busy} style={({pressed})=>[styles.entryRow,pressed&&styles.pressed]} onPress={()=>void read()}>
      <View style={styles.entryIcon}><MaterialIcons name="map" size={22} color={colors.brandGold}/></View>
      <View style={styles.flex}><Text style={styles.title}>Vị trí và lịch sử</Text></View>
      {busy?<ActivityIndicator size="small" color={colors.brandGold}/>:<MaterialIcons name="chevron-right" size={22} color={colors.brandGold}/>}
    </Pressable> : <View style={styles.heading}><View style={styles.accent}/><Text style={[styles.title,styles.flex]}>Vị trí và lịch sử</Text>
      {facts?<Pressable accessibilityRole="button" accessibilityLabel="Tải lại vị trí và lịch sử" accessibilityState={{disabled:busy,busy}} disabled={busy} style={styles.refresh} onPress={()=>void read()}>
        <MaterialIcons name="refresh" size={24} color={colors.brandGold}/>
      </Pressable>:busy?<ActivityIndicator size="small" color={colors.brandGold}/>:null}
    </View>}
    {error?<Text style={styles.message} accessibilityLiveRegion="polite">{error}</Text>:null}
    {facts ? <Pressable accessibilityRole="button" accessibilityLabel={showFacts?'Thu gọn hồ sơ':'Xem hồ sơ đã tải'} accessibilityState={{expanded:showFacts}} style={({pressed})=>[styles.disclosure,pressed&&styles.pressed]} onPress={()=>setShowFacts(v=>!v)}>
      <Text style={[{ color: colors.onSurface }, typography.labelLg,styles.flex]}>{showFacts?'Thu gọn hồ sơ':'Xem hồ sơ đã tải'}</Text><MaterialIcons name={showFacts?'expand-less':'expand-more'} size={22} color={colors.brandGold}/>
    </Pressable> : null}
    {facts&&showFacts?<View style={styles.group}>
      <View style={styles.locationPanel}>
        <View style={styles.locationSummary}><View style={styles.flex}><Text style={styles.locationTitle}>Bản đồ nhiệm vụ</Text><Text style={styles.hint}>{referenceCount ? `${target ? 'Có điểm hư hỏng · ' : ''}${referenceCount} điểm GPS tham khảo` : target ? 'Điểm hư hại từ hồ sơ nhiệm vụ' : 'Chưa có vị trí hư hại'}</Text></View></View>
        <Button appearance="warm" style={styles.mapAction} variant="secondary" title="Mở bản đồ" onPress={()=>router.push({pathname:CREW_TASK_MAP,params:{id:taskId,projectId}})} />
      </View>
      <View style={styles.historyHeading}><Text style={[styles.locationTitle,styles.flex]}>Lịch sử xử lý</Text><Text style={styles.hint}>{events.length} sự kiện</Text></View>
      {events.length===0?<Text style={styles.hint}>Chưa có sự kiện được ghi nhận.</Text>:visibleEvents.map(e=><View key={e.id} style={styles.event}>
        <View style={styles.eventTrack}><View style={styles.eventRail}/><View style={styles.eventDot}/></View><View style={styles.eventContent}><Text style={styles.eventTitle}>{crewEventLabel(e.kind)}</Text><Text style={styles.hint}>{crewHistoryTime(e.occurredAt)}</Text>{e.reason&&['REJECTED','SUPPLEMENT','REVIEWED'].includes(e.kind)?<Text style={styles.hint}>{e.reason}</Text>:null}</View>
      </View>)}
      {events.length>3?<Pressable accessibilityRole="button" accessibilityState={{expanded:showAllHistory}} style={styles.disclosure} onPress={()=>setShowAllHistory(v=>!v)}><Text style={[{ color: colors.onSurface }, typography.labelLg,styles.flex]}>{showAllHistory?'Thu gọn sự kiện':`Xem thêm ${events.length-3} sự kiện`}</Text><MaterialIcons name={showAllHistory?'expand-less':'expand-more'} size={22} color={colors.brandGold}/></Pressable>:null}
      {facts.geometry?<>
        <Pressable accessibilityRole="button" accessibilityState={{expanded:showGeometry}} style={styles.technicalToggle} onPress={()=>setShowGeometry(v=>!v)}><Text style={[styles.hint,styles.flex]}>Thông tin kỹ thuật vị trí</Text><MaterialIcons name={showGeometry?'expand-less':'expand-more'} size={22} color={colors.secondary}/></Pressable>
        {showGeometry && <View style={styles.group}>
          <Text style={styles.locationTitle}>{facts.geometry.segments.length} phân đoạn tuyến đã tải</Text>
          <CrewTechnicalDetails rows={[
            ['Phiên bản tuyến', facts.geometry.routeVersionId],
            ['Hệ tọa độ nguồn', `SRID ${facts.geometry.route.spatialSrid}`],
            ['Dữ liệu WGS84', facts.geometry.route.wgs84Geometry ? 'Có lớp tọa độ WGS84' : 'Chưa có lớp tọa độ WGS84'],
            ...(facts.geometry.route.profileStatus === 'LEGACY_UNKNOWN' ? [['Hồ sơ hệ tọa độ', 'Chưa được xác nhận'] as const] : []),
          ]}/>
        </View>}
      </>:null}
    </View>:null}

  </Card>;
}

const useStyles = createCrewStyles(({ colors, tones }) => {
  const styles=StyleSheet.create({
    card:{gap:spacing.sm,padding:spacing.md,marginBottom:spacing.md,borderWidth:1,borderColor:colors.border,borderRadius:radius.lg,overflow:'hidden'},
    title:{...typography.titleMd,color:colors.secondary},
    entryRow:{minHeight:48,flexDirection:'row',alignItems:'center',gap:spacing.md,borderRadius:radius.md},
    entryIcon:{width:40,height:40,backgroundColor:colors.surfaceAlt,borderRadius:radius.md,alignItems:'center',justifyContent:'center'},
    accent:{width:3,height:18,borderRadius:2,backgroundColor:colors.primary},
    mapAction:{alignSelf:'center',marginLeft:'auto',maxWidth:'100%',backgroundColor:colors.surface,borderColor:colors.accentBorder},
    heading:{minHeight:48,flexDirection:'row',alignItems:'center',gap:spacing.sm},
    flex:{flex:1,minWidth:0},
    hint:{...typography.caption,lineHeight:19,color:colors.secondary},group:{gap:16},
    locationPanel:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:12,padding:12,borderRadius:12,backgroundColor:colors.surfaceWarm,borderWidth:1,borderColor:colors.border},
    locationTitle:{...typography.labelLg,lineHeight:22,color:colors.neutral},
    refresh:{minWidth:48,minHeight:48,alignItems:'center',justifyContent:'center',borderRadius:24},
    disclosure:{minHeight:48,paddingVertical:8,flexDirection:'row',alignItems:'center',gap:spacing.sm,borderRadius:8},
    pressed:{backgroundColor:colors.surfaceHover},
    locationSummary:{flexGrow:1,flexShrink:1,flexBasis:150,minWidth:0,flexDirection:'row',alignItems:'center',gap:spacing.sm},
    message:{...typography.bodyMd,color:colors.secondary,padding:spacing.md,backgroundColor:colors.surfaceAlt,borderRadius:8},
    historyHeading:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:spacing.sm,paddingTop:8},
    event:{flexDirection:'row',gap:12},
    eventTrack:{width:10,alignItems:'center',alignSelf:'stretch'},
    eventRail:{position:'absolute',top:8,bottom:-16,width:1,backgroundColor:colors.border},
    eventDot:{width:8,height:8,borderRadius:4,backgroundColor:colors.muted,marginTop:7},
    eventContent:{flex:1,minWidth:0,gap:4,paddingBottom:8},
    eventTitle:{...typography.labelLg,lineHeight:22,color:colors.neutral},
    technicalToggle:{minHeight:48,flexDirection:'row',alignItems:'center',gap:spacing.sm,borderTopWidth:1,borderColor:colors.border,marginTop:spacing.sm},
    unavailable:{gap:spacing.sm,borderTopWidth:1,borderTopColor:colors.border,paddingTop:spacing.md},
  });
  return { colors, styles };
});
