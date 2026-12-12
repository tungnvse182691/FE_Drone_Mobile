import { useOperatorStyles, type OperatorPalette } from './appearance';
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import type { DronePreparationProgress, DronePreparationStage } from '../../api/droneLocalFiles';
import { spacing } from '../../design-tokens';
import { formatVideoBytes } from './fileDisplay';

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

/** Only observed copy bytes have a percentage; hash/seal remain indeterminate. */
export function PreparationBar({percent}:{percent?:number}={}) {
  const { styles } = useOperatorStyles(createStyles);
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const position = useSharedValue(0);
  useEffect(() => {
    position.value = -width * 0.36;
    if (percent===undefined&&!reduced&&width>0) position.value = withRepeat(withTiming(width, {duration:1400, easing:Easing.linear}), -1, false);
    return () => cancelAnimation(position);
  }, [position, reduced, width, percent]);
  const motion = useAnimatedStyle(() => ({transform:[{translateX:position.value}]}));
  return <View onLayout={event=>setWidth(event.nativeEvent.layout.width)} accessibilityRole="progressbar" accessibilityLabel={percent===undefined?'Đang chuẩn bị trên thiết bị':'Sao lưu video trên thiết bị'} accessibilityState={{busy:true}} accessibilityValue={percent===undefined?undefined:{min:0,max:100,now:percent,text:`${percent}% sao lưu`}} style={styles.track}>
    {percent!==undefined?<View style={[styles.bar,{width:`${percent}%`}]}/>:reduced ? <View style={[styles.bar,styles.staticBar]}/> : <Animated.View style={[styles.bar,motion]}/>}
  </View>;
}

export function VideoPreparationStatus({state}:{state:VideoPreparationState}) {
  const { colors, styles } = useOperatorStyles(createStyles);
  const ready=state.stage==='READY',failed=state.stage==='ERROR';
  const size=state.size===undefined?null:formatVideoBytes(state.size);
  const {size:totalBytes,copyBytes}=state;
  const measured=state.stage==='COPY'&&typeof totalBytes==='number'&&Number.isSafeInteger(totalBytes)&&totalBytes>0&&typeof copyBytes==='number'&&Number.isSafeInteger(copyBytes)&&copyBytes>=0&&copyBytes<=totalBytes;
  // Bytes reaching total still need size validation and publish. Never label
  // the ongoing copy, or overall preparation, as 100% before those checks.
  const percent=measured?Math.min(99,Math.floor(copyBytes/totalBytes*100)):undefined;
  return <View testID="video-preparation-status" style={[styles.container,failed&&styles.failed]} accessibilityLiveRegion="polite">
    <View style={styles.row}>
      <MaterialIcons name={failed?'error-outline':ready?'check-circle-outline':'videocam'} size={24} color={failed?colors.error:ready?colors.success:colors.primary} accessible={false}/>
      <View style={styles.copy}>
        <Text style={styles.name} numberOfLines={2} ellipsizeMode="middle">{state.name??'Video MP4'}</Text>
        {size&&!measured?<Text style={styles.caption}>{size}</Text>:null}
      </View>
    </View>
    <Text style={styles.title}>{labels[state.stage]}</Text>
    {!ready&&!failed?<PreparationBar percent={percent}/>:null}
    {measured?<View style={styles.progressRow}>
      <Text style={styles.caption}>{`${formatVideoBytes(copyBytes)} / ${size}`}</Text>
      <Text style={styles.percent}>{`${percent}%`}</Text>
    </View>:null}
    {failed||ready||(state.stage==='COPY'&&state.source==='PROVIDER'&&state.copyBytes===0)?
      <Text accessibilityRole={failed?'alert':undefined} style={styles.caption}>
        {failed?state.error:ready?'Chưa tải lên máy chủ.':'Chờ dữ liệu từ ứng dụng nguồn.'}
      </Text>:null}
  </View>;
}
const createStyles = ({ colors, typography }: OperatorPalette) => StyleSheet.create({
  container:{gap:spacing.sm,padding:spacing.md,borderRadius:12,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surfaceAlt},
  failed:{borderColor:colors.error},row:{flexDirection:'row',alignItems:'center',gap:spacing.sm},
  copy:{flex:1,minWidth:0,gap:spacing.xs},name:{...typography.labelLg,color:colors.neutral},
  title:{...typography.labelLg,color:colors.neutral},caption:{...typography.bodyMd,color:colors.secondary},
  progressRow:{flexDirection:'row',flexWrap:'wrap',alignItems:'baseline',justifyContent:'space-between',columnGap:spacing.sm,rowGap:spacing.xs},
  percent:{...typography.labelLg,color:colors.neutral},
  track:{height:4,borderRadius:2,overflow:'hidden',backgroundColor:colors.border},
  bar:{position:'absolute',top:0,bottom:0,width:'36%',borderRadius:2,backgroundColor:colors.primary},staticBar:{left:'32%'},
});
