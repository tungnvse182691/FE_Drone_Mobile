import { displayCode } from '../../utils/display-code';
import { DisplayCodeText } from '../DisplayCodeText';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { CrewPressable as Pressable } from './CrewMotion';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { Card } from '../Card';
import { Button } from '../Button';
import { groupCrewLocalDrafts, readCrewLocalDrafts, readCrewLocalTaskCode, type CrewLocalDraftSummary } from '../../api/crewLocalDrafts';
import { sameQueueIdentity, type QueueIdentity } from '../../offline/upload-queue';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../design-tokens';
import { CREW_SYNC_DETAILS } from '../../constants/routes';
import { CrewDraftPreview } from './CrewDraftPreview';

/** Keep the document kind separate from the task's display code. */
export function crewDraftHeading(code?: string | null): string {
  if (!code || /^(FIELD|REPAIR)-[a-f0-9-]{32,36}$/i.test(code)) return code?.startsWith('REPAIR-') ? 'Hồ sơ sửa chữa' : code?.startsWith('FIELD-') ? 'Hồ sơ đo kiểm' : 'Hồ sơ nhiệm vụ';
  return code;
}

export function CrewLocalDraftPanel({identity,refreshSignal=0,overview=false}:{identity:QueueIdentity;refreshSignal?:number;overview?:boolean}) {
  const router = useRouter();
  const [rows,setRows]=useState<CrewLocalDraftSummary[]>([]),[error,setError]=useState('');
  const [loading,setLoading]=useState(false),[expanded,setExpanded]=useState(false);
  const [showVersions,setShowVersions]=useState<string[]>([]);
  const [preview,setPreview]=useState<CrewLocalDraftSummary|null>(null);
  const sequence=useRef(0);
  const lookup=useRef<AbortController|null>(null);
  useEffect(()=>()=>{sequence.current++;lookup.current?.abort();},[]);
  const refresh=useCallback(async()=>{
    const n=++sequence.current;
    lookup.current?.abort();
    const controller=new AbortController();lookup.current=controller;
    setLoading(true);
    try {
      const result=await readCrewLocalDrafts(identity);
      if(n!==sequence.current||!sameQueueIdentity(identity))return;
      setRows(result);setError('');setLoading(false);
      const codes=new Map<string,string|null>();
      // Sequential reads avoid a request burst when many historical drafts exist.
      for(const {latest:row} of groupCrewLocalDrafts(result)) {
        if(n!==sequence.current||!sameQueueIdentity(identity)||controller.signal.aborted)return;
        codes.set(JSON.stringify([row.projectId,row.taskId]),row.taskCode || await readCrewLocalTaskCode(identity,row,controller.signal));
      }
      if(n===sequence.current&&sameQueueIdentity(identity))setRows(result.map(row=>({...row,taskCode:codes.get(JSON.stringify([row.projectId,row.taskId]))??null})));
    }
    catch {if(n===sequence.current&&sameQueueIdentity(identity))setError('Không đọc được danh sách nháp. Dữ liệu vẫn được giữ trên máy.');}
    finally {if(n===sequence.current&&sameQueueIdentity(identity))setLoading(false);}
  },[identity]);
  useFocusEffect(useCallback(()=>{void refresh();return()=>{sequence.current++;lookup.current?.abort();};},[refresh]));
  useEffect(()=>{if(refreshSignal>0)void refresh();},[refresh,refreshSignal]);
  if(!sameQueueIdentity(identity))return null;
  const groups=groupCrewLocalDrafts(rows),visible=expanded?groups:groups.slice(0,3);
  if (overview) return <Pressable accessibilityRole="button" accessibilityLabel="Hồ sơ trên thiết bị" style={styles.overview} onPress={() => {
    if (sameQueueIdentity(identity)) router.push({pathname:CREW_SYNC_DETAILS,params:{section:'drafts'}});
  }}>
    <View style={styles.overviewIcon}><MaterialIcons name="folder-open" size={24} color={colors.brandGold}/></View>
    <View style={styles.overviewBody}><Text style={styles.taskTitle}>Hồ sơ trên thiết bị</Text><Text style={styles.secondaryText}>{loading ? 'Đang đọc hồ sơ…' : error || `${groups.length} nhiệm vụ · ${rows.length} bản lưu`}</Text></View>
    <MaterialIcons name="chevron-right" size={24} color={colors.secondary}/>
  </Pressable>;
  return <Card style={styles.panel}>
    <View style={{flexDirection:'row',alignItems:'center',gap:spacing.sm}}>
      <Text style={[typography.titleMd,{flex:1,color:colors.neutral}]}>Hồ sơ trên thiết bị</Text>
    </View>
    {loading?<View style={styles.loadingNotice} accessibilityLiveRegion="polite">
      <ActivityIndicator size="small" color={colors.brandGold}/>
      <Text style={[typography.caption,styles.loadingText]}>Đang đọc hồ sơ trên thiết bị…</Text>
    </View>:null}
    {error?<Text accessibilityLiveRegion="polite" style={{color:colors.error}}>{error}</Text>:null}
    {!loading&&!error&&!rows.length?<Text style={[typography.bodyMd,{color:colors.secondary}]}>Chưa có hồ sơ lưu trên thiết bị.</Text>:null}
    {visible.map(({latest:row,versions,hasCommand})=><View key={JSON.stringify([row.projectId,row.taskId])} style={styles.draftRow}>
      <View style={styles.draftHeading}><MaterialIcons name="description" size={22} color={colors.brandGold}/><Text style={[styles.taskTitle,{flex:1}]}>{crewDraftHeading(row.taskCode)}</Text></View>
      {row.taskCode ? <DisplayCodeText value={row.taskCode} label={`Mã nhiệm vụ: ${displayCode(row.taskCode, { peers: rows.map(item => item.taskCode) })}`} style={styles.technicalCode}/> : null}
      <Text style={[typography.caption,styles.secondaryText]}>
        {row.measurements} số đo · {row.photos} ảnh{row.verifiedPhotos > 0 ? ` · ${row.verifiedPhotos} ảnh đã xác minh` : ''}
      </Text>
      {row.updatedAt ? <Text style={[typography.caption,styles.secondaryText]}>Lưu lúc {new Date(row.updatedAt).toLocaleString('vi-VN')}</Text> : null}
      <Text style={[typography.bodyMd,styles.stateText]}>{row.assessmentConfirmed?'Đánh giá trước sửa đã xác nhận':row.hasCommand?'Có lịch sử gửi · mở hồ sơ để xem kết quả':row.currentSession?'Nháp chưa gửi':'Nháp từ lần đăng nhập trước'}</Text>
      {hasCommand&&!row.hasCommand?<Text style={typography.caption}>Bản lưu cũ có lịch sử gửi</Text>:null}
      {versions>1?<>
        <Pressable accessibilityRole="button" accessibilityLabel={`Xem ${versions} bản lưu`} accessibilityState={{expanded:showVersions.includes(row.id)}} style={styles.versionsButton} onPress={()=>setShowVersions(keys=>keys.includes(row.id)?keys.filter(key=>key!==row.id):[...keys,row.id])}>
          <Text style={styles.taskTitle}>{versions} bản lưu được giữ trên máy</Text><MaterialIcons name={showVersions.includes(row.id)?'expand-less':'expand-more'} size={22} color={colors.brandGold}/>
        </Pressable>
        {showVersions.includes(row.id)?rows.filter(value=>value.projectId===row.projectId&&value.taskId===row.taskId).map((version,index)=><View key={version.id} style={styles.version}>
          <Text style={styles.taskTitle}>Bản lưu {index+1}</Text>
          <Text style={styles.secondaryText}>{version.measurements} số đo · {version.photos} ảnh · {version.verifiedPhotos} ảnh đã xác minh</Text>
          <Text style={styles.secondaryText}>{version.updatedAt?new Date(version.updatedAt).toLocaleString('vi-VN'):'Chưa có thời điểm lưu'}</Text>
          <Text style={styles.secondaryText}>{version.assessmentConfirmed?'Đánh giá trước sửa đã xác nhận':version.hasCommand?'Có lịch sử gửi':version.currentSession?'Nháp chưa gửi':'Nháp từ lần đăng nhập trước'}</Text>
          <Button appearance="warm" title={`Xem bản lưu ${index+1}`} variant="text" style={styles.openButton} onPress={()=>{if(sameQueueIdentity(identity))setPreview(version);}}/>
        </View>):null}
      </>:null}
      <View style={styles.actions}>
        <Button appearance="warm" style={styles.openButton} variant="text" title="Mở hồ sơ" onPress={()=>{if(sameQueueIdentity(identity))router.push({pathname:'/(crew)/field-review',params:{id:row.taskId,projectId:row.projectId,local:'1'}});}}/>
        {versions===1?<Button appearance="warm" title="Xem bản lưu gốc" variant="text" onPress={()=>{if(sameQueueIdentity(identity))setPreview(row);}}/>:null}
      </View>
    </View>)}
    {groups.length>3?<Pressable
      accessibilityRole="button"
      accessibilityLabel={expanded?'Thu gọn':`Xem thêm ${groups.length-3} nhiệm vụ`}
      accessibilityState={{expanded}}
      onPress={()=>setExpanded(value=>!value)}
      style={({pressed})=>[styles.expandButton,pressed&&styles.expandButtonPressed]}
    >
      <Text style={styles.expandLabel}>{expanded?'Thu gọn':`Xem thêm ${groups.length-3} nhiệm vụ`}</Text>
      <MaterialIcons name={expanded?'expand-less':'expand-more'} size={22} color={colors.secondary}/>
    </Pressable>:null}
    {preview?<CrewDraftPreview identity={identity} row={preview} onClose={()=>setPreview(null)}/>:null}
  </Card>;
}

const styles=StyleSheet.create({
  panel:{gap:spacing.md,marginBottom:spacing.md,borderRadius:radius.lg,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface},
  overview:{flexDirection:'row',alignItems:'center',gap:spacing.md,backgroundColor:colors.surface,padding:spacing.md,borderRadius:radius.lg,borderWidth:1,borderColor:colors.border,marginBottom:spacing.lg,minHeight:80},
  overviewIcon:{width:44,height:44,borderRadius:radius.lg,backgroundColor:colors.accentSubtle,alignItems:'center',justifyContent:'center'},
  overviewBody:{flex:1,minWidth:0,gap:spacing.xs},
  draftHeading:{flexDirection:'row',alignItems:'center',gap:spacing.sm},
  technicalCode:{...typography.caption,color:colors.secondary},
  versionsButton:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:spacing.sm,minHeight:48},
  version:{padding:spacing.sm,backgroundColor:colors.surfaceAlt,borderRadius:radius.md,gap:spacing.xs},
  loadingNotice:{flexDirection:'row',alignItems:'center',gap:spacing.sm,padding:spacing.md,borderRadius:radius.md,backgroundColor:colors.accentSubtle},
  loadingText:{color:colors.secondary,flex:1,lineHeight:18},
  draftRow:{gap:spacing.sm,borderTopWidth:1,borderColor:colors.divider,paddingTop:spacing.md,paddingBottom:spacing.md},
  secondaryText:{...typography.caption,color:colors.secondary,lineHeight:18},
  actions:{flexDirection:'row',flexWrap:'wrap',gap:spacing.sm,alignItems:'center'},
  stateText:{color:colors.secondary},
  expandButton:{
    alignSelf:'center',minHeight:48,marginTop:spacing.sm,paddingVertical:12,paddingHorizontal:spacing.md,
    flexDirection:'row',alignItems:'center',justifyContent:'center',gap:spacing.sm,
    borderRadius:radius.lg,backgroundColor:colors.accentSubtle,
  },
  expandButtonPressed:{backgroundColor:colors.accentSoft},
  taskTitle:{...typography.labelLg,color:colors.neutral},
  openButton:{alignSelf:'flex-start',minHeight:48,maxWidth:'100%',paddingHorizontal:spacing.md,borderRadius:radius.md,backgroundColor:colors.accentSubtle},
  expandLabel:{...typography.labelLg,color:colors.secondary,flexShrink:1,textAlign:'center'},
});
