import React, { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { AppHeader } from '../AppHeader';
import { SafeAreaScreen } from '../SafeAreaScreen';
import { Card } from '../Card';
import { Button } from '../Button';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../design-tokens';
import { currentQueueIdentity, sameQueueIdentity } from '../../offline/upload-queue';
import { readOfflineCrewTask, recordOfflineFieldStart, prepareOfflineFieldSubmission } from '../../api/crewOfflineField';
import { prepareOfflineRepairAssessment, prepareOfflineRepairStart, prepareOfflineRepairFinish } from '../../api/crewOfflineRepair';
import { currentFieldContext, openFieldRuntime, loadFieldDraft } from '../../api/crewFieldDraft';
import { downloadCrewOfflineTask } from '../../api/crewOfflinePreparation';
import { openOfflineJournal, type OfflineJournalRecord } from '../../api/crewOfflineJournal';

/** Explicit snapshot screen, separate from online permission/error handling. */
export function CrewOfflineFieldTask({projectId,taskId}:{projectId:string;taskId:string}) {
  const router=useRouter(),[identity]=useState(currentQueueIdentity);
  const [source,setSource]=useState<Awaited<ReturnType<typeof readOfflineCrewTask>>|null>(null);
  const [localStarted,setLocalStarted]=useState(false);
  const [reading,setReading]=useState(true);
  const [record,setRecord]=useState<OfflineJournalRecord|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const live=useRef(true),running=useRef(false);
  useFocusEffect(useCallback(()=>{
    let active=true;
    live.current=true;
    setReading(true);
    if(identity)void (async()=>{
      try {
        const loaded=await readOfflineCrewTask(identity,projectId,taskId);
        const rows=await (await openOfflineJournal(identity)).list();
        const context=currentFieldContext(projectId,taskId);
        const draft=context&&loaded.facts.repair==null?await loadFieldDraft(context,await openFieldRuntime(context)):null;
        if(active&&live.current&&sameQueueIdentity(identity)){
          setSource(loaded);setLocalStarted(!!draft?.offlineStart);setRecord(rows.filter(r=>r.projectId===projectId&&r.proof.kind==='signed-field-batch'&&
            (JSON.parse(r.body).operations??[]).some((o:{taskId?:string})=>o.taskId===taskId)).at(-1)??null);
        }
      }catch {if(active&&live.current&&identity&&sameQueueIdentity(identity))setNotice('Chưa đọc được dữ liệu offline hợp lệ. Dữ liệu hiện có được giữ nguyên.');}
      finally {if(active&&live.current&&sameQueueIdentity(identity))setReading(false);}
    })();
    return()=>{active=false;live.current=false;};
  },[identity,projectId,taskId]));
  const prepare=async()=>{
    if(!identity||running.current||!sameQueueIdentity(identity))return;
    running.current=true;setBusy(true);setNotice('');
    try {
      await recordOfflineFieldStart(identity,projectId,taskId);
      if(live.current&&sameQueueIdentity(identity)){setLocalStarted(true);setNotice('');}
    }catch(error) {
      const message=(error as Error)?.message;
      const code=message&&[
        'offline_field_start_not_available','offline_field_packet_exists','field_session_changed',
        'field_command_pending','offline_local_start_source_mismatch','offline_journal_cas_failed',
        'offline_session_changed','field_signed_capture_locked','field_draft_invalid',
        'offline_protocol_invalid_or_unproved','offline_registration_reconciliation_required',
        'offline_snapshot_reconciliation_required','BLOCKED_NATIVE',
      ].includes(message)?message:'unknown';
      console.warn(`[CrewOfflineFieldStart] failed:${code}`);
      if(live.current&&sameQueueIdentity(identity))setNotice('Chưa lưu được thao tác mới. Kiểm tra Đồng bộ; không tạo lại lệnh đang chờ hoặc chưa rõ kết quả.');
    }
    finally{running.current=false;if(live.current&&sameQueueIdentity(identity))setBusy(false);}
  };
  const refreshSnapshot=async()=>{
    if(!identity||running.current||!sameQueueIdentity(identity))return;
    running.current=true;setBusy(true);setNotice('');
    try{
      await downloadCrewOfflineTask(identity,projectId,taskId,true);
      const loaded=await readOfflineCrewTask(identity,projectId,taskId);
      const rows=await (await openOfflineJournal(identity)).list();
      if(live.current&&sameQueueIdentity(identity)){
        setSource(loaded);setRecord(rows.filter(r=>r.projectId===projectId&&r.proof.kind==='signed-field-batch'&&
          (JSON.parse(r.body).operations??[]).some((o:{taskId?:string})=>o.taskId===taskId)).at(-1)??null);
        setNotice('Đã tải và đối soát bản dữ liệu mới. Lịch sử và gói ký cũ vẫn được giữ nguyên.');
      }
    }catch{if(live.current&&sameQueueIdentity(identity))setNotice('Chưa tải được phiên bản mới. Kiểm tra kết nối và Đồng bộ; bản đã lưu được giữ nguyên.');}
    finally{running.current=false;if(live.current&&sameQueueIdentity(identity))setBusy(false);}
  };
  const prepareSubmission=async()=>{
    if(!identity||running.current||!sameQueueIdentity(identity))return;
    running.current=true;setBusy(true);setNotice('');
    try {
      const context=currentFieldContext(projectId,taskId);
      if(!context)throw Error('field_session_changed');
      const runtime=await openFieldRuntime(context),draft=await loadFieldDraft(context,runtime);
      if(!sameQueueIdentity(identity))return;
      const saved=await prepareOfflineFieldSubmission(identity,projectId,taskId,draft);
      if(live.current&&sameQueueIdentity(identity)){setRecord(saved);setNotice('');}
    }catch(error){
      if(live.current&&sameQueueIdentity(identity))setNotice((error as Error)?.message==='field_evidence_not_verified'
        ?'Ảnh chưa đủ dữ liệu gốc để ký hoặc đang có lượt tải chưa xác định. Giữ nguyên nháp và kiểm tra trạng thái ảnh.'
        :(error as Error)?.message==='field_measurements_required'?'Nháp chưa có đủ số đo và thông tin đo đạc. Hoàn thiện hồ sơ đo kiểm trước khi ký.'
        :'Chưa ký được hồ sơ. Kiểm tra nháp, dữ liệu nhiệm vụ và biên nhận bắt đầu tại Đồng bộ; dữ liệu hiện có được giữ nguyên.');
    }finally{running.current=false;if(live.current&&sameQueueIdentity(identity))setBusy(false);}
  };
  const prepareRepair=async(kind:'assessment'|'start'|'finish')=>{
    if(!identity||running.current||!sameQueueIdentity(identity))return;
    running.current=true;setBusy(true);setNotice('');
    try{
      let saved:OfflineJournalRecord;
      if(kind==='finish')saved=await prepareOfflineRepairFinish(identity,projectId,taskId);
      else if(kind==='start')saved=await prepareOfflineRepairStart(identity,projectId,taskId);
      else {
        const context=currentFieldContext(projectId,taskId);
        if(!context)throw Error('field_session_changed');
        const runtime=await openFieldRuntime(context),draft=await loadFieldDraft(context,runtime);
        if(!sameQueueIdentity(identity))return;
        saved=await prepareOfflineRepairAssessment(identity,projectId,taskId,draft);
      }
      if(live.current&&sameQueueIdentity(identity)){setRecord(saved);setNotice('Đã lưu gói ký trên thiết bị. Mở Đồng bộ để gửi và kiểm tra biên nhận máy chủ.');}
    }catch(error){
      const msg=(error as Error)?.message;
      const rawStage=(error as {repairDiagStage?:string})?.repairDiagStage;
      const safeCode=msg&&[
        'offline_repair_not_available','offline_fasttrack_authority_source_required','offline_repair_predecessor_required',
        'offline_device_revocation_requires_online_check','offline_repair_first_start_required','offline_repair_snapshot_refresh_required',
        'offline_repair_pending_reconciliation','repair_verified_evidence_required','repair_measurements_required',
        'repair_field_source_invalid','repair_assessment_source_changed','field_session_changed','field_draft_invalid',
        'repair_online_history_reconciliation_required','repair_signed_command_pending','offline_current_snapshot_required',
        'offline_session_changed','BLOCKED_NATIVE',
      ].includes(msg)?msg:'unknown';
      const safeStage=rawStage&&[
        'invalid_effect_id','no_reconciled_batch','reg_or_device_mismatch','scope_unconfirmed','op_mismatch',
        'verified_missing','receipt_missing','outcome_mismatch','multiple_matches','evidence_missing',
        'evidence_unverified','evidence_origin_mismatch','evidence_size_mismatch','readiness_mismatch',
        'first_start_mismatch','draft_source_mismatch',
      ].includes(rawStage)?rawStage:'none';
      console.warn(`[CrewOfflineRepairSign] failed:${safeCode}:${safeStage}`);
      if(live.current&&sameQueueIdentity(identity))setNotice(
        msg==='offline_repair_first_start_required'
          ?'Chưa có mốc bắt đầu sửa chữa hợp lệ từ máy chủ nên chưa thể ký đánh giá; dữ liệu cũ được giữ nguyên.'
          :msg==='offline_fasttrack_authority_source_required'
            ?'Chưa có điều kiện Sửa Nhanh hợp lệ. Kết nối mạng rồi tải phiên bản mới.'
          :msg==='repair_verified_evidence_required'||msg==='repair_measurements_required'
            ?'Nháp chưa đủ số đo hoặc ảnh gốc hợp lệ để ký đánh giá sửa chữa; dữ liệu cũ được giữ nguyên.'
            :'Chưa tạo được lệnh sửa chữa. Kiểm tra nháp, ảnh gốc đã lưu, bản dữ liệu mới và biên nhận ở Đồng bộ; dữ liệu cũ được giữ nguyên.');
    }finally{running.current=false;if(live.current&&sameQueueIdentity(identity))setBusy(false);}
  };
  if(!identity||!sameQueueIdentity(identity))return null;
  const state=String(source?.facts.status??'');
  const repair=source?.facts.repair as Record<string,unknown>|null|undefined;
  const usedSnapshot=!!source&&record?.phase==='RECONCILED'&&(JSON.parse(record.body).operations??[]).some((o:{snapshotId?:string})=>o.snapshotId===source.snapshot.id);
  const approved=!!repair&&typeof repair.approvedBy==='string'&&typeof repair.approvedPlanHash==='string'&&repair.approvedPlanHash===repair.proposalPlanHash;
  const submission=!!record&&(JSON.parse(record.body).operations??[]).some((o:{kind?:string})=>o.kind==='FIELD_SUBMISSION');
  return <SafeAreaScreen appearance="crew" scroll header={<AppHeader subtitle="Nhiệm vụ offline" showBack fallbackRoute="/(crew)/sync"/>}>
    <Card style={styles.card}>
      <View style={styles.headingRow}>
        <View style={styles.savedIcon}><MaterialIcons name="save-alt" size={24} color={colors.brandGold} accessible={false}/></View>
        <View style={styles.headingText}>
          <Text style={styles.title}>Bản lưu nhiệm vụ</Text>
          {source?<Text style={styles.caption}>Đã tải: {new Date(source.snapshot.downloadedAt).toLocaleString('vi-VN')}</Text>:null}
        </View>
      </View>
      <View style={styles.instructions}>
        <Text style={styles.instructionsLabel}>Hướng dẫn nhiệm vụ</Text>
        <Text style={styles.instructionBody}>{typeof source?.facts.instructions==='string'?source.facts.instructions:source?'Chưa có hướng dẫn trong bản đã tải.':reading?'Đang đọc bản lưu nhiệm vụ…':'Chưa đọc được bản lưu nhiệm vụ.'}</Text>
      </View>
      {!source||(!record||record.phase==='RECONCILED')&&(['NewAssigned','Accepted'].includes(state)||!!repair)?<View style={styles.snapshotFooter}>
        <Button appearance="warm" title={source?'Tải phiên bản mới':'Tải và đối soát dữ liệu nhiệm vụ'} icon={<MaterialIcons name="refresh" size={20} color={colors.brandGold} accessible={false}/>} variant="text" style={styles.refreshAction} pressedStyle={styles.pressed} loading={busy} disabled={busy} onPress={()=>void refreshSnapshot()}/>
      </View>:null}
    </Card>
    <Card style={styles.card}>
      <Text style={styles.title}>Bước tiếp theo</Text>
      {repair?<>
        <View style={styles.facts}>
          <Text style={styles.caption}>Trạng thái trong bản lưu</Text>
          <Text style={styles.status}>{repair.state==='Assigned'?'Đã phân công':repair.state==='InProgress'?'Đang thi công':'Chưa xác định'}</Text>
          <Text style={styles.planLabel}>Phương án xử lý</Text>
          <Text style={styles.body}>{typeof repair.repairPlan==='string'&&repair.repairPlan.trim()?repair.repairPlan:'Phương án xử lý chưa có trong bản đã tải.'}</Text>
        </View>
        {record&&record.phase!=='RECONCILED'?<Text style={styles.callout}>Gói ký đang chờ gửi hoặc đối soát tại Đồng bộ.</Text>:null}
        {usedSnapshot?<View style={styles.callout}>
          <Text style={styles.status}>Cần cập nhật bản lưu</Text>
          <Text style={styles.body}>Thao tác đã được xác nhận. Chọn Tải phiên bản mới để xem trạng thái tiếp theo.</Text>
        </View>:null}
        {repair.currentAssessmentId!=null&&repair.currentExecutionStartId==null&&!approved?<Text style={styles.callout}>Chưa có phê duyệt phương án khớp bản dữ liệu. Tải phiên bản mới sau khi người phụ trách phê duyệt.</Text>:null}
        {repair.currentExecutionFinishId!=null?<Text style={styles.callout}>Đã ghi nhận kết thúc thi công; đây không phải nghiệm thu. Hồ sơ ảnh sau sửa và số đo thuộc bước nộp hồ sơ riêng khi có nguồn hợp lệ.</Text>:null}
        {state==='InProgress'&&repair.state==='Assigned'?<Button appearance="warm" title="Mở số đo và ảnh" variant="secondary" style={styles.secondaryAction} disabled={busy} onPress={()=>router.push({pathname:'/(crew)/field-review',params:{id:taskId,projectId,signed:'1'}})}/>:null}
        {source&&!usedSnapshot&&(!record||record.phase==='RECONCILED')&&state==='InProgress'&&repair.state==='Assigned'&&repair.currentAssessmentId==null?<Button appearance="warm" title="Ký đánh giá hiện trường" variant="primary" style={styles.primaryAction} pressedStyle={styles.primaryPressed} loading={busy} disabled={busy} onPress={()=>void prepareRepair('assessment')}/>:null}
        {source&&!usedSnapshot&&approved&&(!record||record.phase==='RECONCILED')&&state==='InProgress'&&repair.state==='Assigned'&&repair.currentAssessmentId!=null&&repair.currentExecutionStartId==null&&repair.mode==='Normal'?<Button appearance="warm" title="Ký bắt đầu sửa chữa" variant="primary" style={styles.primaryAction} pressedStyle={styles.primaryPressed} loading={busy} disabled={busy} onPress={()=>void prepareRepair('start')}/>:null}
        {source&&!usedSnapshot&&(!record||record.phase==='RECONCILED')&&state==='InProgress'&&repair.state==='InProgress'&&repair.currentExecutionStartId!=null&&repair.currentExecutionFinishId==null?<Button appearance="warm" title="Ký kết thúc sửa chữa" variant="primary" style={styles.primaryAction} pressedStyle={styles.primaryPressed} loading={busy} disabled={busy} onPress={()=>void prepareRepair('finish')}/>:null}
      </>:record?<>
        <Text accessibilityLiveRegion="polite" style={styles.body}>{submission
          ?record.phase==='RECONCILED'?'Máy chủ đã xác nhận hồ sơ đo kiểm. Chưa phải kết quả nghiệm thu.':'Hồ sơ đã ký được giữ trên thiết bị. Gửi và kiểm tra biên nhận tại Đồng bộ.'
          :record.phase==='RECONCILED'?'Máy chủ đã xác nhận thao tác nhận / bắt đầu.':'Đã có thao tác nhận / bắt đầu lưu trên thiết bị. Kiểm tra kết quả tại Đồng bộ.'}</Text>
      </>:source&&!localStarted&&['NewAssigned','Accepted'].includes(state)?<>
        <Text style={styles.body}>{state==='NewAssigned'?'Nhận và bắt đầu trên thiết bị, sau đó bổ sung số đo và ảnh.':'Bắt đầu trên thiết bị, sau đó bổ sung số đo và ảnh.'} Chưa gửi tới máy chủ.</Text>
        <Button appearance="warm" title={state==='NewAssigned'?'Nhận và bắt đầu offline':'Bắt đầu offline'} variant="primary" style={styles.primaryAction} pressedStyle={styles.primaryPressed} loading={busy} disabled={busy} onPress={()=>void prepare()}/>
      </>:localStarted?<View style={styles.localStatus}>
        <MaterialIcons name="save-alt" size={20} color={colors.brandGold} accessible={false}/>
        <View style={styles.headingText}><Text style={styles.status}>Đã bắt đầu trên thiết bị</Text><Text style={styles.caption}>Chưa gửi tới máy chủ.</Text></View>
      </View>:<Text style={styles.body}>{!source?reading?'Đang đọc trạng thái nhiệm vụ…':'Cần bản lưu hợp lệ để hiển thị các thao tác.':'Bản dữ liệu này không cho phép tạo thao tác nhận / bắt đầu mới.'}</Text>}
      {!repair&&source&&(state==='InProgress'||localStarted)&&!submission&&(!record||record.phase==='RECONCILED')?<>
        <View style={styles.nextStep}>
          <Text style={styles.status}>Hoàn thiện hồ sơ</Text>
          <Text style={styles.body}>Lưu số đo và ảnh, rồi ký nháp. Khi có mạng, mở Đồng bộ để tải ảnh, xác minh và gửi hồ sơ.</Text>
          <View style={styles.actions}>
            <Button appearance="warm" title="Mở hồ sơ đo kiểm" variant="secondary" style={styles.secondaryAction} disabled={busy} onPress={()=>router.push({pathname:'/(crew)/field-review',params:{id:taskId,projectId,signed:'1'}})}/>
            <Button appearance="warm" title="Ký hồ sơ từ nháp đã lưu" variant="primary" style={styles.primaryAction} pressedStyle={styles.primaryPressed} loading={busy} disabled={busy} onPress={()=>void prepareSubmission()}/>
          </View>
        </View>
      </>:null}
      {notice?<Text accessibilityLiveRegion="polite" style={styles.callout}>{notice}</Text>:null}
    </Card>
  </SafeAreaScreen>;
}
const styles=StyleSheet.create({
  card:{gap:spacing.md,marginBottom:spacing.md,borderRadius:radius.lg,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface},
  title:{...typography.titleMd,color:colors.neutral},
  body:{...typography.bodyMd,color:colors.secondary},
  instructionBody:{...typography.bodyMd,color:colors.neutral},
  caption:{...typography.caption,color:colors.secondary},
  headingRow:{flexDirection:'row',alignItems:'center',gap:spacing.sm},
  headingText:{flex:1,gap:spacing.xs},
  savedIcon:{width:40,height:40,borderRadius:radius.md,backgroundColor:colors.accentSubtle,alignItems:'center',justifyContent:'center'},
  instructions:{gap:spacing.xs,padding:spacing.md,borderRadius:radius.md,backgroundColor:colors.surfaceAlt},
  instructionsLabel:{...typography.labelLg,color:colors.secondary},
  snapshotFooter:{gap:spacing.sm,borderTopWidth:1,borderTopColor:colors.border,paddingTop:spacing.sm},
  localStatus:{flexDirection:'row',alignItems:'flex-start',gap:spacing.sm,padding:spacing.sm,borderRadius:radius.md,backgroundColor:colors.accentSubtle},
  nextStep:{gap:spacing.xs},
  actions:{gap:spacing.sm,marginTop:spacing.sm},
  pressed:{backgroundColor:colors.surfaceAlt},
  facts:{padding:spacing.md,borderRadius:radius.md,backgroundColor:colors.surfaceAlt,gap:spacing.xs},
  status:{...typography.labelLg,color:colors.neutral},
  planLabel:{...typography.caption,color:colors.secondary,marginTop:spacing.sm},
  callout:{...typography.bodyMd,color:colors.secondary,padding:spacing.md,borderRadius:radius.md,backgroundColor:colors.accentSubtle,gap:spacing.sm},
  refreshAction:{borderWidth:1,borderColor:colors.border},
  secondaryAction:{borderColor:colors.border,backgroundColor:colors.surfaceAlt},
  primaryAction:{backgroundColor:colors.primary},
  primaryPressed:{backgroundColor:colors.primaryDark},
});
