import { CrewWorkHeader } from '../../src/components/crew/PointScreen';
import React from 'react';
import {StyleSheet,Text} from 'react-native';
import {useRouter} from 'expo-router';
import {SafeAreaScreen} from '../../src/components/SafeAreaScreen';
import {Card} from '../../src/components/Card';
import {NormalRepairPanel} from '../../src/components/crew/NormalRepairPanel';
import {CrewTaskBoundary} from './tasks';
import {warmColors as colors,radius,spacing,warmTypography as typography} from '../../src/design-tokens';
export default function CrewRepairCompleteScreen(){
  const router = useRouter();
 return <CrewTaskBoundary operational={false}>{task=><SafeAreaScreen appearance="crew" scroll header={<CrewWorkHeader mode={task.detail?.mode==='NORMAL'?'Theo kế hoạch':task.detail?.mode==='CONDITIONAL_FT'?'Fast Track':'Hiện trường'} title="Hồ sơ hoàn tất thi công" back={()=>router.back()}/>}>
 {(task.detail?.mode==='NORMAL'||task.detail?.mode==='CONDITIONAL_FT')?<NormalRepairPanel task={task} stage="closeout"/>:<Card style={styles.summary}><Text style={styles.body}>Chưa có ngữ cảnh sửa chữa theo kế hoạch phù hợp. Chức năng thi công chưa khả dụng.</Text></Card>}
 </SafeAreaScreen>}</CrewTaskBoundary>;
}

const styles=StyleSheet.create({
 summary:{gap:spacing.md,padding:spacing.md,marginBottom:spacing.md,borderWidth:1,borderColor:colors.border,borderRadius:radius.lg,backgroundColor:colors.surfaceWarm},
 body:{...typography.bodyMd,color:colors.secondary},
});
