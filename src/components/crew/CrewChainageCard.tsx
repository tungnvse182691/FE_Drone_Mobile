import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { radius, spacing, warmTypography as type } from '../../design-tokens';
import { createCrewStyles } from './crewTheme';
import type { CrewChainageComparison, CrewChainageView } from '../../utils/crew-chainage';

function display(value: number) {
  const rounded = value.toLocaleString('vi-VN', { maximumFractionDigits: 3, useGrouping: false });
  return `${value !== 0 && Number(rounded.replace(',', '.')) === 0 ? String(value).replace('.', ',') : rounded} m`;
}

export function CrewChainageCard({ view, comparison }: { view: CrewChainageView; comparison?: CrewChainageComparison | null }) {
  const { colors, styles } = useStyles();
  const r = view.reference;
  if (!r) return null;
  const range = ([a,b]: [number,number]) => `${display(a)} – ${display(b)}`;
  return <View style={styles.card}>
    <View style={styles.header}>
      <MaterialIcons name="straighten" size={20} color={colors.primaryDark} accessible={false}/>
      <Text accessibilityRole="header" style={styles.title}>{r.kind==='measure'?'Vị trí PM đề xuất':'Phạm vi sửa chữa được giao'}</Text>
    </View>
    {r.kind==='measure'?<>
      <Text style={styles.fact}>Lý trình: {display(r.station)}</Text>
      <Text style={styles.fact}>Khoảng cách từ đầu tuyến: {display(r.offset)}</Text>
      {r.segment!=null?<Text style={styles.fact}>Phân đoạn tham khảo: {r.segment}</Text>:null}
    </>:<>
      {r.frame!=='OFFSET'?<Text style={styles.fact}>{r.frame==='STATION'?'Phạm vi lý trình':'Phạm vi dọc gốc'}: {range(r.original)}</Text>:null}
      {r.offset?<Text style={styles.fact}>Khoảng cách dọc từ đầu tuyến: {range(r.offset)}</Text>:null}
      <Text style={styles.fact}>Phạm vi ngang: {range(r.lateral)}</Text>
    </>}
    <CrewChainageNotice comparison={comparison}/>
  </View>;
}

export function CrewChainageNotice({comparison}: {comparison: CrewChainageComparison | null | undefined}) {
  const { styles } = useStyles();
  if (!comparison) return null;
  return <Text accessibilityLiveRegion="polite" style={[styles.notice,comparison.kind==='outside'&&styles.outside]}>
    {comparison.kind==='inside'?'Vị trí khai báo nằm trong phạm vi dọc được giao.':
      comparison.kind==='different'?`Vị trí quan sát khác đề xuất của PM (lệch ${display(comparison.meters)}). Kiểm tra lại, nếu đúng thực tế vẫn tiếp tục nộp.`:
        `Vị trí quan sát nằm ngoài phạm vi sửa chữa được giao (vượt ${display(comparison.meters)}). Không tự ý thi công ngoài phạm vi; liên hệ PM để kiểm tra lại phương án.`}
  </Text>;
}

const useStyles = createCrewStyles(({ colors, tones }) => {
  const styles=StyleSheet.create({
    card:{gap:spacing.xs,padding:spacing.md,borderRadius:radius.md,backgroundColor:colors.accentSubtle},
    header:{flexDirection:'row',alignItems:'center',gap:spacing.sm},
    title:{...type.labelLg,color:colors.primaryDark,flex:1},
    fact:{...type.bodyMd,color:colors.secondary},
    notice:{...type.bodyMd,color:colors.primaryDark,marginTop:spacing.xs},
    outside:{color:colors.error},
  });
  return { colors, styles };
});
