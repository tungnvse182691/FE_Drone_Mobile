import { StepReview, type ReviewStep } from '../StepReview';
import React from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { reporterTerrain as terrain, warmColors as c, warmTypography as t } from '../../design-tokens';
import { OverviewRoadImage } from '../OverviewRoadImage';
import { Button } from '../Button';

type Icon = React.ComponentProps<typeof MaterialIcons>['name'];
export interface PointAction { title: string; icon: Icon; onPress: () => void }
export function PointScreen({ title, back, sync, busy, children, action, notice, page, sourceOnly, mode }: {
  title: string; back: () => void; sync?: () => void; busy?: boolean; children: React.ReactNode;
  action?: PointAction; notice?: string; page?: string; sourceOnly?: boolean; mode?: string;
}) {
  const scroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  React.useEffect(() => { scroll.current?.scrollTo({ y: 0, animated: false }); }, [page]);
  return <Modal visible animationType="slide" onRequestClose={() => { if (!busy) back(); }}>
    <SafeAreaProvider><SafeAreaView style={s.screen} edges={['top','left','right']}>
      <CrewWorkHeader title={title} back={back} sync={sync} busy={busy} mode={mode ?? (sourceOnly ? 'Đo kiểm' : 'Fast Track')} />
      <KeyboardAvoidingView style={s.content} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={s.scroll}>{children}</ScrollView>
        <SafeAreaView edges={['bottom']} style={(notice || action) ? s.footer : undefined}>
          {!!notice && <PointHint text={notice} />}
          {action && <Button appearance="warm" variant="primary" style={s.cta} title={action.title} loading={busy}
            icon={<MaterialIcons name={action.icon} color={c.onPrimary} size={21} />} onPress={action.onPress} />}
        </SafeAreaView>
      </KeyboardAvoidingView>
    </SafeAreaView></SafeAreaProvider>
  </Modal>;
}
export function CrewWorkHeader({title, mode, back, sync, busy, refreshOnly}: {
  title: string; mode: string; refreshOnly?: boolean; back: () => void; sync?: () => void; busy?: boolean;
}) {
  return (
      <View style={s.header}>
        <Pressable style={s.touch} accessibilityRole="button" accessibilityLabel="Quay lại" disabled={busy} onPress={back}>
          <MaterialIcons name="arrow-back" color={terrain.onHeader} size={24} />
        </Pressable>
        <View style={s.grow}><Text style={s.title}>{title}</Text>{!refreshOnly && <Text style={s.sub}>Crew · {mode}</Text>}</View>
        {sync && <Pressable style={s.touch} accessibilityRole="button" accessibilityLabel={refreshOnly ? "Tải lại hồ sơ hiện trường" : "Đồng bộ hiện trường"} disabled={busy} onPress={sync}>
          <MaterialIcons name={refreshOnly ? "refresh" : "cloud-sync"} color={terrain.onHeader} size={24} />
        </Pressable>}
      </View>
  );
}
export function PointHint({text}: {text: string}) {
  return <View style={s.hint}><MaterialIcons name="info-outline" size={20} color={c.accentText} />
    <Text accessibilityLiveRegion="polite" style={s.hintText}>{text}</Text></View>;
}
export function PointOverview({ step, status, location, title, subtitle, onPress, complete, code, reviews, finished = false }: {
  step: number; reviews: ReviewStep[]; code?: React.ReactNode; finished?: boolean; status: React.ReactNode; location: string; title: string; subtitle: string; onPress?: () => void; complete: boolean;
}) {
  return <>
    {step === 0 && typeof status !== 'string' && status}
    {step > 0 && <View style={{gap: 9}}><View style={s.line}>
      <Text style={s.number}>Bước {step} / {reviews.length}</Text>
      {typeof status === 'string' ? <View style={[s.pill, !complete && s.wait]}><MaterialIcons name={complete?'check-circle':'schedule'} size={16} color={complete?green:c.accentText} />
        <Text style={[s.status, !complete && s.number]}>{status}</Text></View> : status}
    </View><StepReview steps={reviews} done={reviews.map((_,i)=>finished || i+1<step)} current={step-1}/></View>}
    <Pressable style={s.hero} disabled={!onPress} accessibilityRole={onPress ? "button" : undefined} accessibilityLabel={onPress ? `${title}, ${subtitle}. Xem hồ sơ điểm` : undefined} onPress={onPress}>
      <OverviewRoadImage source={require('../../../assets/reporter/terrain-road.png')} />
      <View style={s.location}><MaterialIcons name="place" size={16} color="#FFDFB2" /><Text style={[s.km,{flexShrink:1}]}>{location}</Text></View>
      <Text style={s.title}>{title}</Text><Text style={s.sub}>{subtitle}</Text>{code}
    </Pressable>
  </>;
}
export function PointRow({icon,title,detail,onPress,ready}: {icon:Icon;title:string;detail:string;onPress:()=>void;ready:boolean}) {
  return <Pressable accessibilityRole="button" style={s.row} onPress={onPress}>
    <View style={[s.icon,!ready && s.wait]}><MaterialIcons name={icon} size={22} color={ready?green:c.accentText} /></View>
    <View style={s.grow}><Text style={s.label}>{title}</Text><Text style={s.detail}>{detail}</Text></View>
    <MaterialIcons name="chevron-right" size={22} color={c.neutral} />
  </Pressable>;
}
const green = '#216C50';
const s = StyleSheet.create({
  screen:{flex:1,backgroundColor:terrain.header},header:{flexDirection:'row',alignItems:'center',paddingHorizontal:8,paddingVertical:9,gap:8},
  touch:{width:48,height:48,alignItems:'center',justifyContent:'center'},grow:{flex:1},title:{...t.titleLg,color:terrain.onHeader},
  sub:{...t.bodyMd,fontSize:13,color:terrain.onHeader},content:{flex:1,backgroundColor:c.background},scroll:{padding:16,gap:12},
  footer:{backgroundColor:c.surface,paddingHorizontal:16,paddingVertical:12,borderTopWidth:1,borderTopColor:c.border,gap:8},cta:{minHeight:52,borderRadius:12},
  hint:{flexDirection:'row',alignItems:'center',gap:9,backgroundColor:c.accentSubtle,borderRadius:12,padding:12},hintText:{flex:1,...t.bodyMd,color:c.accentText},
  line:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,flexWrap:'wrap'},number:{...t.labelLg,color:c.accentText},
  pill:{flexDirection:'row',alignItems:'center',gap:5,paddingVertical:5,paddingHorizontal:10,borderRadius:24,backgroundColor:'#E5F4EB'},
  status:{...t.labelSm,color:green},
  hero:{minHeight:123,justifyContent:'center',padding:18,gap:4,overflow:'hidden',borderRadius:18,backgroundColor:terrain.header},location:{maxWidth:'100%',alignSelf:'flex-start',backgroundColor:terrain.header,flexDirection:'row',alignItems:'center',borderRadius:24,paddingHorizontal:10,paddingVertical:5,gap:5},km:{...t.labelSm,color:'#FFDFB2'},
  row:{flexDirection:'row',alignItems:'center',gap:10,minHeight:80,paddingHorizontal:15,paddingVertical:12},icon:{width:42,height:42,alignItems:'center',justifyContent:'center',borderRadius:13,backgroundColor:'#E5F4EB'},wait:{backgroundColor:c.accentSubtle},label:{...t.titleMd,fontSize:15,color:c.neutral},detail:{...t.bodyMd,fontSize:13,color:c.secondary},
});
