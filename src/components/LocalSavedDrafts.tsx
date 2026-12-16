import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, FlatList, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { Button } from './Button';
import { fieldMeasurementTitle } from '../utils/crew-field-presentation';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../design-tokens';
import { useAuthStore } from '../store/auth';
import { loadLocalDraftSummaries, openLocalCrewSavedDraft, type LocalDraftReadIdentity, type LocalDraftSummary } from '../offline/localDraftRead';

/** Isolated local drafts. Does not mount role routes, sign or dispatch commands. */
export function LocalSavedDrafts({ role, onClose }: {role: LocalDraftReadIdentity['role']; onClose: () => void}) {
  const owner = useAuthStore(state => state.user);
  const [rows, setRows] = useState<LocalDraftSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [showTechnical,setShowTechnical] = useState(false);
  const [viewer,setViewer] = useState<Awaited<ReturnType<typeof openLocalCrewSavedDraft>> | null>(null);
  const identityRef = useRef<LocalDraftReadIdentity | null>(null), live = useRef(false), running = useRef(false);
  const [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    live.current = true;
    const unsubscribe = useAuthStore.subscribe(() => { active = false; live.current = false; identityRef.current = null; setRows([]); setViewer(null); onClose(); });
    const back = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    void (async () => {
      try {
        const identity = await useAuthStore.getState().localDraftReadIdentity(role);
        if (!identity || !active) throw Error('local_session_changed');
        identityRef.current = identity;
        const saved = await loadLocalDraftSummaries(identity, () => active);
        if (active) setRows(saved);
      } catch { if (active) setError(true); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; live.current = false; identityRef.current = null; unsubscribe(); back.remove(); };
  }, [role, owner, onClose]);
  const view = async (key: string) => {
    if (!identityRef.current || running.current || !live.current) return;
    running.current = true; setBusy(true); setNotice('');
    try {
      const saved = await openLocalCrewSavedDraft(identityRef.current,key,()=>live.current);
      if (live.current) setViewer(saved);
    } catch { if (live.current) setNotice('Chưa đọc được bản lưu này. Dữ liệu vẫn được giữ trên máy; quay lại để thử lại.'); }
    finally { running.current = false; if (live.current) setBusy(false); }
  };
  return <SafeAreaView style={styles.root}>
    <View style={styles.header}>
      <View style={styles.localLabel}>
        <MaterialIcons name="phone-android" size={16} color={colors.secondary} importantForAccessibility="no" />
        <Text style={styles.caption}>{role === 'REPAIR_CREW' ? 'Dữ liệu trên thiết bị' : 'Chỉ xem trên thiết bị'}</Text>
      </View>
      <Text accessibilityRole="header" style={styles.title}>Bản nháp đã lưu</Text>
      <Text style={styles.body}>{viewer ? 'Nội dung bản lưu gốc · Chỉ xem.' : 'Bản lưu của phiên này. Khôi phục đăng nhập để tiếp tục.'}</Text>
      {notice ? <Text accessibilityLiveRegion="polite" style={styles.body}>{notice}</Text> : null}
    </View>
    {viewer ? <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.reference}>{viewer.taskCode || 'Hồ sơ đã lưu · Chỉ xem'}</Text>
      <Text style={styles.caption}>{viewer.taskKind || 'Chưa có loại nhiệm vụ trong bản lưu'}</Text>
      <Text style={styles.body}>{viewer.photoCount} ảnh · {viewer.measurements.length} số đo</Text>
      {viewer.measurements.map((m,index)=><View key={index} style={styles.card}><Text style={styles.reference}>{fieldMeasurementTitle(m.type)}</Text><Text style={styles.body}>{m.value == null ? 'Chưa đo' : `${m.value} ${m.unit}`}</Text></View>)}
      <Button appearance="warm" title="Quay lại danh sách nháp" variant="secondary" onPress={()=>setViewer(null)} />
    </ScrollView> : <FlatList data={rows.filter(row=>row.recordKind!=='technical'||showTechnical)} keyExtractor={row => row.key} contentContainerStyle={styles.content}
      ListEmptyComponent={<View style={styles.empty} accessibilityLiveRegion="polite">
        {loading ? <ActivityIndicator color={colors.brandGold} /> :
          <View style={styles.stateIcon}>
            <MaterialIcons name={error ? 'error-outline' : 'drafts'} size={28} color={colors.secondary} importantForAccessibility="no" />
          </View>}
        <Text style={styles.stateTitle}>{loading ? 'Đang đọc bản nháp' : error
          ? 'Chưa đọc được bản lưu' : rows.some(row=>row.recordKind==='technical') ? 'Chỉ có nhật ký kỹ thuật được giữ trên máy' : 'Chưa tìm thấy bản nháp của phiên này'}</Text>
        <Text style={styles.body}>{loading ? 'Đang kiểm tra dữ liệu trên thiết bị.' : error
          ? 'Dữ liệu vẫn được giữ trên máy. Quay lại màn khôi phục phiên để thử lại.'
          : rows.some(row=>row.recordKind==='technical') ? 'Mở nhật ký bên dưới để xem các lệnh đã lưu. Kết nối lại để đối soát kết quả.' : 'Dữ liệu phiên cũ vẫn được giữ trên máy. Kết nối lại để kiểm tra.'}</Text>
      </View>}
      ListFooterComponent={<View style={styles.footer}>
        {rows.some(row=>row.recordKind==='technical')?<Button appearance="warm" variant="text" title={`${showTechnical?'Thu gọn':'Xem'} nhật ký kỹ thuật (${rows.filter(row=>row.recordKind==='technical').length})`} onPress={()=>setShowTechnical(value=>!value)} />:null}
        <Button appearance="warm" variant="secondary" title="Quay lại khôi phục phiên" onPress={onClose}
          icon={<MaterialIcons name="arrow-back" size={20} color={colors.secondary} importantForAccessibility="no" />} />
      </View>}
      renderItem={({item}) => <View style={styles.card}>
        <Text style={styles.reference}>{item.taskCode ?? item.referenceLabel ?? (item.hasCommand ? 'Lệnh đã lưu' : role === 'REPAIR_CREW' ? 'Bản nháp nhiệm vụ' : 'Bản nháp phản ánh')}</Text>
        {role==='REPAIR_CREW' && (item.recordKind==='dossier'||item.taskCode) ? <Text style={styles.caption}>{item.taskKind ?? 'Chưa có loại nhiệm vụ trong bản lưu'}{!item.taskCode ? ' · Chưa lưu mã nhiệm vụ' : ''}</Text> : null}
        {item.description ? <Text style={styles.body}>{item.description}</Text> : null}
        {item.photoCount>0||item.measurementCount>0?<Text style={styles.body}>{item.photoCount>0?`${item.photoCount} ảnh`:''}{item.photoCount>0&&role==='REPAIR_CREW'&&item.measurementCount>0?' · ':''}{role==='REPAIR_CREW'&&item.measurementCount>0?`${item.measurementCount} số đo`:''}</Text>:null}
        <Text style={styles.caption}>{item.statusLabel ?? (item.hasCommand ? 'Có lệnh đã lưu · Cần đối soát khi kết nối lại' : 'Bản nháp trên thiết bị · Chưa gửi')}</Text>
        <Text style={styles.caption}>Đã lưu {new Date(item.updatedAt).toLocaleString('vi-VN')}</Text>
        {role === 'REPAIR_CREW' && item.recordKind === 'dossier' ? <Button appearance="warm" title="Xem hồ sơ đã lưu" variant="secondary" disabled={busy} onPress={()=>void view(item.key)} /> : null}
      </View>}/>}
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  root: {flex: 1, width: '100%', backgroundColor: colors.surfaceAlt},
  header: {padding: spacing.md, paddingBottom: spacing.sm, gap: spacing.sm},
  localLabel: {flexDirection: 'row', alignItems: 'center', gap: spacing.xs},
  title: {...typography.titleLg, color: colors.neutral},
  body: {...typography.bodyMd, color: colors.secondary},
  caption: {...typography.caption, color: colors.secondary},
  reference: {...typography.labelLg, color: colors.neutral},
  content: {padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.md},
  empty: {padding: spacing.lg, gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radius.lg,
    borderWidth: 1, borderColor: colors.border},
  stateIcon: {alignSelf: 'flex-start', marginBottom: spacing.sm},
  stateTitle: {...typography.titleMd, color: colors.neutral},
  card: {padding: spacing.md, gap: spacing.sm, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg},
  footer: {gap: spacing.md, paddingTop: spacing.sm},
});
