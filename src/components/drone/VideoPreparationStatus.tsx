import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import type { DronePreparationProgress, DronePreparationStage } from '../../api/droneLocalFiles';
import { warmColors as colors, spacing, warmTypography as typography } from '../../design-tokens';

export type VideoPreparationState = Omit<Partial<DronePreparationProgress>, 'stage'> & {
  stage: DronePreparationStage | 'PICK' | 'OPEN' | 'RESTORE' | 'WAIT' | 'ERROR';
  error?: string;
};
const labels: Record<VideoPreparationState['stage'], string> = {
  PICK:'Đang chọn video', OPEN:'Đang mở tệp đã chọn', CHECK:'Đang kiểm tra thông tin tệp',
  PROVENANCE:'Đang lưu thông tin tệp', COPY:'Đang sao lưu video', PUBLISH:'Đang kiểm tra bản sao',
  HASH:'Đang kiểm tra tính toàn vẹn', SEAL:'Đang bảo vệ tệp trên thiết bị',
  PERSIST:'Đang lưu kết quả bảo vệ', READY:'Đã lưu trên thiết bị',
  RESTORE:'Đang đọc và kiểm tra tệp đã lưu', ERROR:'Chưa chuẩn bị được video',
  WAIT:'Đang kết thúc thao tác trước',
};

/** No byte counter is exposed by the installed provider. Never invent a percentage. */
export function PreparationBar() {
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const position = useSharedValue(0);
  useEffect(() => {
    position.value = -width * 0.36;
    if (!reduced && width > 0) position.value = withRepeat(withTiming(width, {duration:1400, easing:Easing.linear}), -1, false);
    return () => cancelAnimation(position);
  }, [position, reduced, width]);
  const motion = useAnimatedStyle(() => ({transform:[{translateX:position.value}]}));
  return <View onLayout={event=>setWidth(event.nativeEvent.layout.width)} accessibilityRole="progressbar" accessibilityLabel="Đang chuẩn bị trên thiết bị" accessibilityState={{busy:true}} style={styles.track}>
    {reduced ? <View style={[styles.bar,styles.staticBar]}/> : <Animated.View style={[styles.bar,motion]}/>}
  </View>;
}

export function VideoPreparationStatus({state}:{state:VideoPreparationState}) {
  const ready=state.stage==='READY',failed=state.stage==='ERROR';
  const size=state.size===undefined?null:state.size>=1024**2?`${(state.size/1024**2).toFixed(1).replace('.',',')} MiB`:`${state.size.toLocaleString('vi-VN')} B`;
  return <View testID="video-preparation-status" style={[styles.container,failed&&styles.failed]} accessibilityLiveRegion="polite">
    <View style={styles.row}>
      <MaterialIcons name={failed?'error-outline':ready?'check-circle-outline':'videocam'} size={24} color={failed?colors.error:ready?colors.success:colors.primary} accessible={false}/>
      <View style={styles.copy}>
        <Text style={styles.name} numberOfLines={2} ellipsizeMode="middle">{state.name??'Video MP4'}</Text>
        {size?<Text style={styles.caption}>{size}</Text>:null}
      </View>
    </View>
    <Text style={styles.title}>{ready||failed?labels[state.stage]:'Đang chuẩn bị video'}</Text>
    {!ready&&!failed?<PreparationBar/>:null}
    <Text accessibilityRole={failed?'alert':undefined} style={styles.caption}>
      {failed?state.error:ready?'Sẵn sàng để gửi · Chưa tải lên máy chủ.':`${labels[state.stage]}.`}
    </Text>
  </View>;
}
const styles=StyleSheet.create({
  container:{gap:spacing.sm,padding:spacing.md,borderRadius:12,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surfaceAlt},
  failed:{borderColor:colors.error},row:{flexDirection:'row',alignItems:'center',gap:spacing.sm},
  copy:{flex:1,minWidth:0,gap:spacing.xs},name:{...typography.labelLg,color:colors.neutral},
  title:{...typography.titleMd,color:colors.neutral},caption:{...typography.bodyMd,color:colors.secondary},
  track:{height:4,borderRadius:2,overflow:'hidden',backgroundColor:colors.border},
  bar:{position:'absolute',top:0,bottom:0,width:'36%',borderRadius:2,backgroundColor:colors.primary},staticBar:{left:'32%'},
});
