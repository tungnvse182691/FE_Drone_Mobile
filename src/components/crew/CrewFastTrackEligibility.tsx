import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Button } from '../Button';
import { radius, spacing, warmTypography as typography } from '../../design-tokens';
import { createCrewStyles } from './crewTheme';
import { currentQueueIdentity, sameQueueIdentity, type QueueIdentity } from '../../offline/upload-queue';
import { readAssignedFastTrackEligibility } from '../../api/crewFastTrackEligibility';
import { fastTrackReason } from '../../api/crewFastTrackFeedback';

export function CrewFastTrackEligibility({projectId,taskId}:{projectId:string;taskId:string}) {
  const identity=currentQueueIdentity();
  if(!identity||identity.role!=='REPAIR_CREW')return null;
  return <EligibilityRead key={JSON.stringify([identity,projectId,taskId])} identity={identity} projectId={projectId} taskId={taskId} />;
}
function EligibilityRead({identity,projectId,taskId}:{identity:QueueIdentity;projectId:string;taskId:string}) {
  const { colors, styles } = useStyles();
  const stamp=JSON.stringify(identity);
  const sequence=useRef(0),inFlight=useRef(false);
  const [busy,setBusy]=useState(false),[technical,setTechnical]=useState(false),[error,setError]=useState('');
  const [saved,setSaved]=useState<{stamp:string;result:Awaited<ReturnType<typeof readAssignedFastTrackEligibility>>}|null>(null);
  useEffect(()=>()=>{sequence.current++;},[]);
  const read=async()=>{
    if(!identity||inFlight.current)return;
    const request=++sequence.current;inFlight.current=true;setBusy(true);setSaved(null);setError('');setTechnical(false);
    try {
      const result=await readAssignedFastTrackEligibility(identity,projectId,taskId);
      if(sequence.current!==request||!sameQueueIdentity(identity))return;
      setSaved({stamp,result});
    } catch {
      if(sequence.current===request&&sameQueueIdentity(identity))setError('Chưa đọc được điều kiện hiện tại. Tải lại để kiểm tra.');
    } finally {
      inFlight.current=false;
      if(sequence.current===request)setBusy(false);
    }
  };
  const view=saved?.stamp===stamp?saved.result.eligibility:null;
  const labels=view?view.missingReasons.map(fastTrackReason):[];
  return <View style={styles.group}>
    <Button appearance="warm" variant="secondary" title="Kiểm tra điều kiện sửa nhanh" loading={busy} disabled={busy} onPress={()=>void read()} />
    {error?<Text style={styles.hint} accessibilityLiveRegion="polite">{error}</Text>:null}
    {view?<View style={[styles.result,view.eligible?styles.success:styles.warning]} accessibilityLiveRegion="polite">
      <View style={styles.heading}><MaterialIcons name={view.eligible?'check-circle':'info-outline'} size={24} color={view.eligible?'#166534':'#92400E'}/><View style={styles.flex}>
        <Text style={styles.label}>{view.eligible?'Kết quả kiểm tra máy chủ':'Điều kiện máy chủ chưa xác nhận'}</Text><Text style={styles.label}>{view.eligible?'Đủ điều kiện sửa nhanh':'Chưa thể sửa nhanh'}</Text>
        <Text style={styles.hint}>{view.eligible?'Điều kiện sẽ được kiểm tra lại khi bắt đầu.':`${labels.length} điều kiện cần được xác nhận.`}</Text>
      </View></View>
      {!view.eligible?<>
        <Pressable accessibilityRole="button" accessibilityLabel="Điều kiện còn thiếu" accessibilityState={{expanded:technical}} style={styles.disclosure} onPress={()=>setTechnical(value=>!value)}><Text style={styles.label}>{technical?'Ẩn mã chẩn đoán':'Xem mã chẩn đoán'}</Text><MaterialIcons name={technical?'expand-less':'expand-more'} size={22} color={colors.secondary}/></Pressable>
        <View style={styles.group}>{labels.map(label=><View key={label.code} style={styles.heading}><MaterialIcons name="remove" size={18} color="#92400E"/><Text style={[styles.hint,styles.flex]}>{label.owner==='crew'?'Hồ sơ Crew: ':'Quản lý/nguồn máy chủ: '}{label.message}</Text></View>)}</View>
        {technical?<Text style={styles.hint}>{labels.map(label=>label.code).join(', ')}</Text>:null}
      </>:null}
    </View>:null}
  </View>;
}

const useStyles = createCrewStyles(({ colors, tones }) => {
  const styles=StyleSheet.create({
    label:{...typography.labelLg,color:colors.neutral},
    group:{gap:spacing.sm},
    result:{gap:spacing.sm,padding:spacing.md,borderRadius:radius.lg,backgroundColor:colors.surfaceAlt},
    heading:{flexDirection:'row',alignItems:'flex-start',gap:spacing.sm},
    flex:{flex:1,minWidth:0},
    warning:{backgroundColor:'#FFFBEB',borderLeftWidth:3,borderLeftColor:colors.warning},
    success:{backgroundColor:'#F0FDF4',borderLeftWidth:3,borderLeftColor:'#16A34A'},
    disclosure:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:spacing.sm,minHeight:48,paddingVertical:spacing.sm},
    hint:{...typography.bodyMd,color:colors.secondary,flexShrink:1},
  });
  return { colors, styles };
});
