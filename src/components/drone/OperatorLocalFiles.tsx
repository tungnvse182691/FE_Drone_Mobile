import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { openLocalDroneFiles, type DroneLocalFile } from '../../api/droneLocalFiles';
import { useAuthStore } from '../../store/auth';
import { Button } from '../Button';
import { VideoPreparationStatus, type VideoPreparationState } from './VideoPreparationStatus';
import { warmColors as colors, spacing, warmTypography as typography } from '../../design-tokens';

/** Local bytes only. Selecting a file never dispatches an upload. */
export function OperatorLocalFiles({taskId,selectedVideoKey,onSelect}:{taskId:string;selectedVideoKey?:string|null;onSelect:(file:DroneLocalFile)=>void}) {
  const runtime=useRef<Awaited<ReturnType<typeof openLocalDroneFiles>>|null>(null);
  const active=useRef(false),lock=useRef(false);
  const [files,setFiles]=useState<Awaited<ReturnType<NonNullable<typeof runtime.current>['list']>>>([]);
  const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[message,setMessage]=useState<string|null>(null);
  const [preparation,setPreparation]=useState<VideoPreparationState|null>(null);
  useEffect(()=>{
    active.current=true;setPreparation(null);setBusy(lock.current);setLoading(true);setFiles([]);setMessage(null);let opened:typeof runtime.current=null;
    let current=true;
    const unsubscribe=useAuthStore.subscribe(()=>{current=false;active.current=false;runtime.current=null;opened?.close();setFiles([]);setPreparation(null);setBusy(false);setLoading(false);});
    void(async()=>{
      try{opened=await openLocalDroneFiles(taskId);if(!current){opened.close();return;}runtime.current=opened;
        const rows=await opened.list();if(current)setFiles(rows);
      }catch{if(current)setMessage('Chưa đọc được tệp đã lưu. Dữ liệu vẫn được giữ trên máy.');}
      finally{if(current)setLoading(false);}
    })();
    return()=>{current=false;active.current=false;runtime.current=null;unsubscribe();opened?.close();};
  },[taskId]);
  const select=async(key?:string)=>{
    const store=runtime.current;if(!active.current||!store||lock.current)return;
    const isCurrent=()=>active.current&&runtime.current===store;
    lock.current=true;setBusy(true);setMessage(null);setPreparation({stage:key?'RESTORE':'PICK'});
    try{
      let file:DroneLocalFile;
      if(key){
        if(!files.some(file=>file.key===key&&file.kind==='VIDEO'))return;
        file=await store.rehash(key);
      }
      else{
        // Match the online picker: preserve() immediately copies the granted URI
        // into our durable private directory before returning a selectable file.
        const result=await DocumentPicker.getDocumentAsync({type:'video/mp4',copyToCacheDirectory:false,multiple:false});
        if(!isCurrent())return;
        if(result.canceled){setPreparation(null);return;}
        const asset=result.assets[0];setPreparation({stage:'OPEN',name:asset.name,size:asset.size});
        file=await store.preserve('VIDEO',asset,event=>{if(isCurrent())setPreparation(event);});
      }
      if(!isCurrent()||file.kind!=='VIDEO')return;
      const rows=await store.list();if(!isCurrent())return;
      setFiles(rows);onSelect(file);setPreparation({stage:'READY',name:file.name,size:file.size});
    }catch(error){if(isCurrent()){
      const code=error instanceof Error?error.message:'';
      const errorMessage=['drone_file_cached_task_missing','drone_file_cached_task_invalid','drone_file_task_invalid'].includes(code)
        ? 'Chưa có đủ thông tin nhiệm vụ trên máy. Kết nối lại và mở nhiệm vụ trước khi thêm tệp. Tệp gốc vẫn được giữ.'
        : code==='drone_file_size_invalid'?'Không đọc được kích thước tệp hoặc tệp vượt giới hạn. Chọn lại video MP4 trên thiết bị.'
        : code==='drone_file_invalid'?'Chọn tệp video có đuôi .mp4.'
        : code==='drone_file_copy_incomplete'?'Bản sao tệp chưa đầy đủ. Tệp gốc vẫn được giữ, hãy thử chọn lại.'
        : 'Chưa chọn được tệp. Tệp gốc và lựa chọn trước vẫn được giữ. Kiểm tra dung lượng và quyền đọc rồi thử lại.';
      setPreparation(previous=>({...previous,stage:'ERROR',error:errorMessage}));
    }}
    finally{lock.current=false;if(active.current)setBusy(false);}
  };
  return <View style={styles.container}>
    {loading?<ActivityIndicator color={colors.primary}/>:null}
    {preparation?<VideoPreparationStatus state={preparation}/>:null}
    {!loading&&!files.some(file=>file.kind==='VIDEO')?<Text style={styles.support}>Chọn video MP4 trên thiết bị để lưu cùng nháp.</Text>:null}
    {files.filter(file=>file.kind==='VIDEO').map(file=>{
      const ready=['LOCAL_READY','LOCAL_UNHASHED'].includes(file.availability);
      const selected=file.key===selectedVideoKey;
      const kind='Video';
      const size=Number.isFinite(file.size)?(file.size>=1024**2?`${(file.size/1024**2).toFixed(1)} MB`:`${file.size} B`):'';
      return <Pressable key={file.key} testID={`local-file-${file.key}`} accessibilityRole="button"
        accessibilityLabel={`Dùng ${kind.toLowerCase()}: ${file.name}`}
        accessibilityState={{selected,disabled:busy||!ready}}
        disabled={busy||!ready} onPress={()=>void select(file.key)}
        style={({pressed})=>[styles.file,selected&&styles.selected,pressed&&styles.pressed]}>
        <View style={styles.fileIcon}><MaterialIcons name="videocam" size={24} color={colors.secondary}/></View>
        <View style={styles.fileText}>
          <Text style={styles.name} numberOfLines={1} ellipsizeMode="middle">{file.name}</Text>
          <Text style={styles.support}>{!ready?'Tệp không còn đọc được · Chọn lại':`${kind}${size?` · ${size}`:''}${selected?' · Đã chọn':''}`}</Text>
        </View>
        <MaterialIcons name={selected?'check-circle':'radio-button-unchecked'} size={22} color={selected?colors.success:colors.secondary}/>
      </Pressable>;
    })}
    <View style={styles.actions}>
      <Button appearance="warm" style={styles.action} icon={<MaterialIcons name="video-call" size={20} color={colors.brandGold} accessible={false}/>} variant="secondary" title="Thêm video MP4" disabled={loading||busy||!runtime.current} onPress={()=>void select()}/>
    </View>
    {message?<Text accessibilityLiveRegion="polite" style={styles.support}>{message}</Text>:null}
  </View>;
}

const styles=StyleSheet.create({
  container:{gap:spacing.sm},
  file:{flexDirection:'row',alignItems:'center',gap:spacing.sm,minHeight:72,padding:spacing.sm,borderWidth:1,borderColor:colors.border,borderRadius:12,backgroundColor:colors.surface},
  selected:{borderColor:colors.success},
  pressed:{backgroundColor:colors.surfaceAlt},
  fileIcon:{width:36,height:40,alignItems:'center',justifyContent:'center',backgroundColor:colors.surfaceAlt,borderRadius:8},
  fileText:{flex:1,minWidth:0,gap:spacing.xs},
  name:{...typography.labelLg,color:colors.neutral},
  support:{...typography.caption,color:colors.secondary},
  actions:{flexDirection:'row',flexWrap:'wrap',gap:spacing.sm,marginTop:spacing.xs},
  action:{flexGrow:1,flexBasis:160,minHeight:52,paddingHorizontal:spacing.sm,borderColor:colors.border,backgroundColor:colors.surfaceAlt},
});
