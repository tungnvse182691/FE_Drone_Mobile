import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { CrewPressable as Pressable } from './CrewMotion';
import { MaterialIcons } from '@expo/vector-icons';
import { Card } from '../Card';
import { Button } from '../Button';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../design-tokens';
import { crewReadGuard, currentQueueIdentity, readAssignedRepairFacts } from '../../api/crewSafetyWorkflow';
import { sameQueueIdentity } from '../../offline/upload-queue';
import { crewHistoryTime } from './CrewTaskFacts';
import { CrewSafetyInstallation } from './CrewSafetyInstallation';
import { CrewSafetyCheck } from './CrewSafetyCheck';
import { CrewSafetyAcknowledgement } from './CrewSafetyAcknowledgement';
import { CrewReviewRequest } from './CrewReviewRequest';
import type { ReviewResource } from '../../api/crewReviewRequest';
import type { CrewRepairPresentationSource } from '../../api/crewApi';

/** Current assigned Crew read projection. Mutations use separate durable command flows. */
export function CrewRepairFacts({projectId,taskId,trace,presentation,authorityCurrent,checkingAuthority=false}:{
  projectId:string; taskId:string; trace?:import('../../utils/crewTaskOpenTrace').CrewTaskOpenTrace;
  presentation?: CrewRepairPresentationSource; authorityCurrent?: () => boolean; checkingAuthority?: boolean;
}) {
  const [identity]=useState(currentQueueIdentity);
  const [facts,setFacts]=useState<Awaited<ReturnType<typeof readAssignedRepairFacts>>>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[expanded,setExpanded]=useState(true);
  const [loaded,setLoaded]=useState(false);
  const [installation,setInstallation]=useState<null|{projectId:string;packageId:string;itemId:string;measureId:string}>(null);
  const [check,setCheck]=useState<typeof installation>(null);
  const [ack,setAck]=useState<null|{resource:NonNullable<typeof installation>;warningId:string}>(null);
  const [review,setReview]=useState<ReviewResource|null>(null);
  const sequence=useRef(0);
  const focused=useRef(false);
  const read=useCallback(async(source?: CrewRepairPresentationSource)=>{
    if(!identity||!focused.current||checkingAuthority||authorityCurrent?.()===false)return;
    const n=++sequence.current;setBusy(true);
    try {const result=await readAssignedRepairFacts(identity,projectId,taskId,trace,source);crewReadGuard(identity);
      if(n===sequence.current&&authorityCurrent?.()!==false){setFacts(result);setError('');setLoaded(true);trace?.ready('safety');}}
    catch(e){if(n===sequence.current&&authorityCurrent?.()!==false&&sameQueueIdentity(identity)){
      const status=(e as {response?:{status?:number}})?.response?.status;
      setFacts(null);setLoaded(false);
      setError(status===403?'Bạn không còn phụ trách nội dung này.':status===404?'Hồ sơ không còn khả dụng.':'Chưa tải được hồ sơ. Vui lòng thử lại.');
    }}finally{if(n===sequence.current)setBusy(false);}
  },[identity,projectId,taskId,trace,checkingAuthority,authorityCurrent]);
  useFocusEffect(useCallback(()=>{
    focused.current=true;
    void read(presentation);
    return()=>{focused.current=false;sequence.current++;};
  },[read,presentation]));
  useEffect(() => {
    if (!checkingAuthority) return;
    setInstallation(null); setCheck(null); setAck(null); setReview(null); setBusy(false);
  }, [checkingAuthority]);
  try{if(!identity)return null;crewReadGuard(identity);}catch{return null;}
  const decision=facts?.context.finalDecision,requests=facts?.context.reviewRequests??[];
  const measureCount=facts?.measures.length??0;
  const assignmentChanged=loaded&&!facts;
  const summary=[
    measureCount?`${measureCount} biện pháp an toàn`:null,
    decision?'Quyết định cuối':null,
    requests.length?`${requests.length} yêu cầu xem xét`:null,
  ].filter(Boolean).join(' · ');
  const showCard=!!(summary||error||assignmentChanged);
  const actionsDisabled = busy || checkingAuthority;
  if(!showCard&&!installation&&!check&&!ack&&!review)return null;
  return <>
    {showCard?<Card style={styles.card}>
    <View style={styles.heading}><MaterialIcons name="verified-user" size={20} color={colors.brandGold}/><Text style={[styles.title,styles.flex]}>An toàn và kết quả sửa chữa</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Tải lại an toàn và kết quả" accessibilityState={{busy,disabled:actionsDisabled}} disabled={actionsDisabled} onPress={()=>void read()} style={styles.icon}>
        <MaterialIcons name="refresh" size={24} color={colors.secondary}/>
      </Pressable>
    </View>
    {busy?<Text accessibilityLiveRegion="polite" style={styles.notice}>Đang tải lại hồ sơ…</Text>:null}
    {!busy&&error?<Text accessibilityLiveRegion="polite" style={styles.notice}>{error}</Text>:null}
    {!busy&&assignmentChanged?<Text style={styles.notice}>Phân công sửa chữa đã thay đổi. Tải lại nhiệm vụ để xem hồ sơ hiện hành.</Text>:null}
    {facts&&summary?<>
      <Pressable accessibilityRole="button" accessibilityState={{expanded}} onPress={()=>setExpanded(v=>!v)} style={styles.disclosure}>
        <Text style={[typography.bodyMd,styles.flex]}>{summary}</Text>
        <MaterialIcons name={expanded?'expand-less':'expand-more'} size={24} color={colors.secondary}/>
      </Pressable>
      {expanded?<View style={styles.group}>
        {measureCount?<View style={styles.section}><Text style={typography.labelLg}>Biện pháp an toàn</Text>
          {facts.measures.map(({data:m},index)=><View key={m.id} style={styles.row}>
            <MaterialIcons name={m.installedAt?'verified-user':'shield'} size={22} color={colors.brandGold}/>
            <View style={styles.flex}><Text style={typography.labelLg}>Biện pháp {index+1} · {m.installedAt?'Đã lắp đặt':'Chưa lắp đặt'}</Text>
              {m.firstCheckDueAt?<Text style={styles.hint}>Hạn kiểm tra: {crewHistoryTime(m.firstCheckDueAt)}</Text>:null}
              <Text style={styles.hint}>{m.checks.length} lần kiểm tra · {new Set((m.eligibleEvidenceLinks??[]).map(l=>l.fileId)).size} ảnh đủ điều kiện</Text>
              {!m.installedAt?<Button appearance="warm" style={styles.action} variant="secondary" title="Xác nhận lắp đặt" disabled={actionsDisabled} onPress={()=>setInstallation({projectId,packageId:facts.context.packageId,itemId:facts.context.itemId,measureId:m.id})}/>:null}
              {m.installedAt?<Button appearance="warm" style={styles.action} variant="secondary" title="Kiểm tra an toàn" disabled={actionsDisabled} onPress={()=>setCheck({projectId,packageId:facts.context.packageId,itemId:facts.context.itemId,measureId:m.id})}/>:null}
              {m.warnings.filter(w=>w.intendedActorId===identity.actor&&!m.acknowledgements.some(a=>a.warningId===w.id)).map(w=><View key={w.id} style={styles.warningCard}>
                <Text style={styles.warning}>Cảnh báo cần tiếp nhận</Text><Text style={styles.hint}>{w.reason}</Text>
                <Button appearance="warm" variant="secondary" title="Tiếp nhận cảnh báo" disabled={actionsDisabled} onPress={()=>setAck({resource:{projectId,packageId:facts.context.packageId,itemId:facts.context.itemId,measureId:m.id},warningId:w.id})}/>
              </View>)}
            </View>
          </View>)}
        </View>:null}
        {decision?<View style={styles.section}><Text style={typography.labelLg}>Quyết định cuối</Text>
          <Text style={typography.bodyMd}>{decision.result==='CONFIRMED'?'Đã xác nhận kết quả':'Đã có quyết định từ quản lý'}</Text>
          <Text style={styles.hint}>{crewHistoryTime(decision.at)}</Text>
          <Button appearance="warm" variant="secondary" title="Yêu cầu xem xét lại" disabled={actionsDisabled} onPress={()=>setReview({projectId,taskId,packageId:facts.context.packageId,itemId:facts.context.itemId})}/>
        </View>:null}
        {requests.length?<View style={styles.section}><Text style={typography.labelLg}>Yêu cầu xem xét đã gửi</Text>{requests.map(r=><View key={r.requestId} style={styles.request}>
          <Text style={typography.bodyMd}>{r.reason}</Text><Text style={styles.hint}>{crewHistoryTime(r.at)}{decision&&r.decisionId!==decision.decisionId?' · Quyết định trước':''}</Text>
        </View>)}</View>:null}
      </View>:null}
    </>:null}
    </Card>:null}
    {!checkingAuthority && installation?<CrewSafetyInstallation identity={identity} resource={installation} onClose={()=>setInstallation(null)} onSaved={()=>void read()}/>:null}
    {!checkingAuthority && check?<CrewSafetyCheck identity={identity} resource={check} taskId={taskId} onClose={()=>setCheck(null)} onSaved={()=>void read()}/>:null}
    {!checkingAuthority && ack?<CrewSafetyAcknowledgement identity={identity} resource={ack.resource} warningId={ack.warningId} onClose={()=>setAck(null)} onSaved={()=>void read()}/>:null}
    {!checkingAuthority && review?<CrewReviewRequest identity={identity} resource={review} onClose={()=>setReview(null)} onSaved={()=>void read()}/>:null}
  </>;
}
const styles=StyleSheet.create({
  card:{gap:spacing.sm,padding:spacing.md,marginBottom:spacing.md,borderWidth:1,borderColor:colors.border,borderRadius:radius.lg,backgroundColor:colors.surfaceWarm},
  title:{...typography.titleMd,color:colors.neutral},
  flex:{flex:1,minWidth:0},heading:{minHeight:48,flexDirection:'row',alignItems:'center',gap:spacing.sm},
  icon:{minWidth:48,minHeight:48,alignItems:'center',justifyContent:'center',backgroundColor:colors.accentSubtle,borderRadius:radius.md,borderWidth:1,borderColor:colors.accentBorder},
  action:{alignSelf:'flex-start',maxWidth:'100%',marginTop:spacing.sm,backgroundColor:colors.accentSubtle,borderColor:colors.accentBorder},
  disclosure:{minHeight:48,paddingHorizontal:spacing.sm,flexDirection:'row',alignItems:'center',gap:spacing.sm,backgroundColor:colors.accentSubtle,borderRadius:radius.md,borderWidth:1,borderColor:colors.accentBorder},
  group:{gap:spacing.md},section:{gap:spacing.sm,paddingTop:spacing.md,borderTopWidth:1,borderTopColor:colors.border},
  row:{flexDirection:'row',alignItems:'flex-start',gap:spacing.sm,paddingVertical:spacing.xs},
  hint:{...typography.caption,color:colors.secondary},notice:{...typography.bodyMd,padding:spacing.sm,backgroundColor:colors.surfaceAlt,borderRadius:radius.md},
  warning:{...typography.labelLg,color:colors.error},request:{gap:spacing.xs,paddingVertical:spacing.sm,paddingLeft:spacing.sm,borderLeftWidth:2,borderLeftColor:colors.accentBorder},
  warningCard:{padding:spacing.sm,gap:spacing.sm,borderRadius:radius.md,borderWidth:1,borderColor:'#F1C8C4',backgroundColor:'#FFF5F4'},
});
