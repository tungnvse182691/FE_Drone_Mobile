import React, { useState } from 'react';
import { Text } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { normalDetail, normalPage, normalRoute } from '../../api/crewNormalDispatch';
import { useBatchProjects } from '../../hooks/useCrewGroupBatch';
import { sameQueueIdentity, type QueueIdentity } from '../../offline/upload-queue';
import { Button } from '../Button';
import { Card } from '../Card';
import { spacing, warmTypography } from '../../design-tokens';

export function CrewNormalDispatch({owner}:{owner:QueueIdentity}) {
  const [project,setProject]=useState('');
  const [group,setGroup]=useState('');
  const [focused,setFocused]=useState(false);
  useFocusEffect(React.useCallback(()=>{setFocused(true);return ()=>setFocused(false);},[]));
  if (!focused || !sameQueueIdentity(owner)) return null;
  return <Card style={{gap:spacing.sm}}>
    {project ? <Button appearance="warm" variant="text" title={group?'Quay lại nhóm':'Chọn lại dự án'}
      onPress={()=>group?setGroup(''):setProject('')}/> : null}
    <Selection key={JSON.stringify([project,group])} owner={owner} project={project} group={group}
      select={project?setGroup:setProject}/>
  </Card>;
}
function Selection({owner,project,group,select}:{owner:QueueIdentity;project:string;group:string;select:(id:string)=>void}) {
  if (!project) return <Projects owner={owner} select={select}/>;
  return <Groups owner={owner} project={project} group={group} select={select}/>;
}
function Projects({owner,select}:{owner:QueueIdentity;select:(id:string)=>void}) {
  const q=useBatchProjects(owner);
  const rows=q.data?.pages.flatMap(p=>p.items)??[];
  return <>{q.isError || !rows.length ? <Text style={warmTypography.bodyMd}>{q.isError?'Không tải được dự án.':q.isPending?'Đang tải dự án…':'Chưa có dự án được giao.'}</Text> :
    rows.map(p=><Button key={p.projectId} appearance="warm" variant="secondary" title={p.name}
      onPress={()=>{if(sameQueueIdentity(owner))select(p.projectId);}}/>)}
    {q.hasNextPage && !q.isError && <Button appearance="warm" variant="text" title="Xem thêm dự án" disabled={q.isFetching}
      onPress={()=>void q.fetchNextPage()}/>}</>;
}
function Groups({owner,project,group,select}:{owner:QueueIdentity;project:string;group:string;select:(id:string)=>void}) {
  const base=['crew-normal-dispatch',owner.environment,owner.actor,owner.scope,project];
  const options={retry:false,gcTime:0,networkMode:'always'} as const;
  const list=useInfiniteQuery({...options,queryKey:base,enabled:!group,initialPageParam:undefined as string|undefined,
    queryFn:({pageParam,signal})=>normalPage(owner,project,pageParam,signal),getNextPageParam:p=>p.nextAfterGroupId??undefined});
  const detail=useQuery({...options,queryKey:[...base,group],enabled:!!group,queryFn:({signal})=>normalDetail(owner,project,group,signal)});
  const current=group?detail:list;
  if(current.isError || current.isPending) return <Text style={warmTypography.bodyMd}>{current.isError?'Không tải được nhóm được giao.':'Đang tải nhóm…'}</Text>;
  const data=detail.data;
  if(group && data) return <><Text style={warmTypography.bodyMd}>{data.name} · Phần việc của bạn</Text>
    {data.members.map((m,index)=>{
      const route=normalRoute(data,m);
      return <Button key={m.itemId} appearance="warm" variant="secondary" disabled={!route}
        title={'Công việc '+(index+1)+(m.confirmed?' · Đã xác nhận':!route?' · Chưa có phân công':'')}
        onPress={()=>{if(route && sameQueueIdentity(owner))router.push(route);}}/>;
    })}</>;
  const rows=list.data?.pages.flatMap(p=>p.items)??[];
  return <>{!rows.length && <Text style={warmTypography.bodyMd}>Chưa có nhóm được giao.</Text>}
    {rows.map(g=><Button key={g.id} appearance="warm" variant="secondary" title={g.name}
      onPress={()=>{if(sameQueueIdentity(owner))select(g.id);}}/>)}
    {list.hasNextPage && <Button appearance="warm" variant="text" title="Xem thêm nhóm" disabled={list.isFetching}
      onPress={()=>void list.fetchNextPage()}/>}</>;
}
