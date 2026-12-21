import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { warmColors as c, warmTypography as t } from '../design-tokens';
import { Button } from './Button';

export type ReviewStep = { title: string; detail: string; content?: React.ReactNode };

/** Review uses the current screen's data. No draft setters, navigation or command dispatch. */
export function StepReview({ steps, done, current, disabled }: {
  steps: ReviewStep[]; done: boolean[]; current: number; disabled?: boolean;
}) {
  const [selected, select] = useState<number | null>(null);
  const active = selected !== null && done[selected] && !disabled ? steps[selected] : null;
  const close = () => select(null);
  return <View style={s.track}>
    {steps.map((item, index) => {
      const available = done[index] && !disabled;
      return <Pressable key={index} testID={`review-step-${index+1}`} accessibilityRole="button"
        accessibilityLabel={`${available ? 'Xem lại ' : ''}Bước ${index+1}, ${item.title}`}
        accessibilityState={{ disabled: !available }} disabled={!available} onPress={()=>{if(available)select(index);}}
        style={({pressed})=>[s.touch,pressed&&s.pressed]}>
        <View style={[s.line,done[index]?s.done:current===index&&s.current]}/>
      </Pressable>;
    })}
    {active && <Modal transparent animationType="fade" visible onRequestClose={close}>
      <View style={s.overlay}>
        <Pressable accessibilityLabel="Đóng bản xem lại" accessibilityRole="button" onPress={close} style={StyleSheet.absoluteFill}/>
        <SafeAreaView edges={['bottom','left','right']} style={s.sheet}>
          <View style={s.top}><MaterialIcons name="check-circle" size={19} color={c.success}/>
            <Text style={s.label}>Xem lại bước {Number(selected)+1} / {steps.length}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Đóng" onPress={close} style={s.close}><MaterialIcons name="close" size={24} color={c.neutral}/></Pressable>
          </View>
          <ScrollView contentContainerStyle={s.content}>
            <Text accessibilityRole="header" style={s.title}>{active.title}</Text>
            <Text style={s.detail}>{active.detail}</Text>
            {active.content}
          </ScrollView>
          <Button appearance="warm" title={done.every(Boolean) ? 'Đóng bản xem lại' : 'Quay lại bước đang làm'} variant="secondary" onPress={close}/>
        </SafeAreaView>
      </View>
    </Modal>}
  </View>;
}
const s=StyleSheet.create({
  track:{flexDirection:'row',gap:5,marginVertical:-16},touch:{flex:1,minHeight:48,justifyContent:'center'},pressed:{opacity:.6},
  line:{height:5,borderRadius:5,backgroundColor:c.border},done:{backgroundColor:c.success},current:{backgroundColor:c.accent},
  overlay:{flex:1,justifyContent:'flex-end',backgroundColor:'rgba(35,22,15,0.44)'},
  sheet:{backgroundColor:c.surface,borderTopLeftRadius:22,borderTopRightRadius:22,maxHeight:'82%',paddingHorizontal:18,paddingBottom:16,paddingTop:6},
  close:{width:48,height:48,alignItems:'center',justifyContent:'center'},top:{flexDirection:'row',alignItems:'center',gap:6},
  content:{gap:12,paddingBottom:20},label:{...t.labelLg,flex:1,color:c.success},title:{...t.titleLg,color:c.neutral},detail:{...t.bodyLg,color:c.secondary},
});
