import { crewTaskDisplayCode } from '../../src/utils/display-code';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';
import React from 'react';
import {StyleSheet,Text,View} from 'react-native';
import {useRouter} from 'expo-router';
import {SafeAreaScreen} from '../../src/components/SafeAreaScreen';
import {AppHeader} from '../../src/components/AppHeader';
import {Card} from '../../src/components/Card';
import {NormalRepairPanel} from '../../src/components/crew/NormalRepairPanel';
import {CrewTaskStatus} from '../../src/components/CrewTaskStatus';
import {CrewContentTransition} from '../../src/components/crew/CrewMotion';
import {CrewTaskBoundary,crewStatusLabel} from './tasks';
import { radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { createCrewStyles } from '../../src/components/crew/crewTheme';
export default function CrewRepairProgressScreen(){
  const { styles } = useStyles();
  const router = useRouter();
 return <CrewTaskBoundary operational={false}>{task=><SafeAreaScreen appearance="crew" scroll header={<AppHeader subtitle="Theo dõi thi công" showBack onBack={()=>router.back()}/>}>
 <CrewContentTransition ready>
 <Card style={styles.summary}>
 <View style={styles.identity}><DisplayCodeText value={task.wo_code || task.id} style={styles.code} label={crewTaskDisplayCode(task)} /></View>
 <Text style={styles.title}>{task.title||'Nhiệm vụ hiện trường'}</Text>
 <View style={styles.location}><Text style={[styles.body,styles.flex]}>{[task.route_code,task.section_name,task.chainage].filter(Boolean).join(' • ')||'Chưa có thông tin tuyến đường'}</Text></View>
 <View style={styles.statusRow}><Text style={styles.caption}>Trạng thái nhiệm vụ</Text><CrewTaskStatus status={task.status} label={crewStatusLabel(task.status)}/></View>
 </Card>
 </CrewContentTransition>
 {(task.detail?.mode==='NORMAL'||task.detail?.mode==='CONDITIONAL_FT')?<NormalRepairPanel task={task} stage="progress"/>:<Card style={styles.summary}><Text style={styles.body}>Chưa có ngữ cảnh sửa chữa theo kế hoạch phù hợp. Chức năng thi công chưa khả dụng.</Text></Card>}
 </SafeAreaScreen>}</CrewTaskBoundary>;
}

const useStyles = createCrewStyles(({ colors, tones }) => {
  const styles=StyleSheet.create({
   summary:{borderWidth:1,borderColor:colors.border,borderRadius:radius.lg,gap:spacing.md,padding:spacing.md,marginBottom:spacing.md,backgroundColor:colors.surfaceWarm},
   identity:{alignSelf:'flex-start',maxWidth:'100%',paddingHorizontal:spacing.sm,paddingVertical:spacing.xs,backgroundColor:colors.shell,borderRadius:radius.md},
   code:{...typography.labelSm,lineHeight:18,color:colors.neutral,flexShrink:1},
   title:{...typography.titleMd,color:colors.neutral},
   location:{flexDirection:'row',alignItems:'flex-start',gap:spacing.xs},
   flex:{flex:1,minWidth:0},
   statusRow:{borderTopWidth:1,borderTopColor:colors.border,paddingTop:spacing.sm,flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:spacing.sm},
   caption:{...typography.caption,color:colors.secondary},
   body:{...typography.bodyMd,color:colors.secondary},
  });
  return { colors, styles };
});
