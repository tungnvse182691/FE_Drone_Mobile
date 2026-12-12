import { crewTaskDisplayCode } from '../../src/utils/display-code';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';
import React, { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useRouter, useLocalSearchParams, useFocusEffect, useIsFocused } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { CameraCapturedPicture } from 'expo-camera';
import * as DocumentPicker from 'expo-document-picker';
import { ViewFinder, type Coords, type CaptureMetadata } from '../../src/components/ViewFinder';
import { Button } from '../../src/components/Button';
import { defectTypeLabel } from '../../src/constants/defect-types';
import { CrewTaskBoundary, useCrewIdentity } from './tasks';
import { fieldCapabilityBlock, type CrewTask } from '../../src/api/crewApi';
import { localFieldStartAllowsCapture, currentFieldContext, openFieldRuntime, loadFieldDraft, captureFieldPhoto, fieldDraftPending, fieldErrorMessage, type FieldDraft } from '../../src/api/crewFieldDraft';
import { radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { createCrewStyles } from '../../src/components/crew/crewTheme';
import { CrewPressable } from '../../src/components/crew/CrewMotion';

type ViewfinderMode = 'before' | 'after' | 'measurement';

const MODES: { key: ViewfinderMode; label: string }[] = [
  { key: 'before', label: 'Trước' },
  { key: 'after', label: 'Sau' },
  { key: 'measurement', label: 'Đo' },
];

function pad(value: number): string {
  return value.toString().padStart(2, '0');
}

function formatDateTime(date: Date): string {
  const dd = pad(date.getDate());
  const mm = pad(date.getMonth() + 1);
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `${dd}/${mm}/${date.getFullYear()} ${hh}:${min}:${ss}`;
}

export default function CrewViewfinderScreen() {
  return <CrewTaskBoundary operational={false} localDraft>{task => <CrewViewfinderScreenContent key={`${task.projectId}:${task.id}`} task={task} />}</CrewTaskBoundary>;
}
function CrewViewfinderScreenContent({ task }: { task: CrewTask }) {
  const { colors, styles, terrain } = useStyles();
  const router = useRouter();
  const isFocused = useIsFocused();
  const params = useLocalSearchParams<{ id?: string; mode?: string; supplement?: string; signed?: string; local?: string }>();
  const measureOnly = task.detail?.mode === 'MEASURE_ONLY';
  const initialMode: ViewfinderMode = measureOnly || params.mode === 'MEASUREMENT' ? 'measurement' : params.mode === 'AFTER' ? 'after' : 'before';

  const [mode, setMode] = useState<ViewfinderMode>(initialMode);
  const [flashOn, setFlashOn] = useState(false);
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [coords, setCoords] = useState<Coords | null>(null);

  const { user, scope } = useCrewIdentity();
  const [draft, setDraft] = useState<FieldDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [localRecoveryBlocked, setLocalRecoveryBlocked] = useState(false);
  const [ready, setReady] = useState(false);
  const [postRepairCapture,setPostRepairCapture]=useState(false);
  const [cameraShooting, setCameraShooting] = useState(false);
  const [locationStatus, setLocationStatus] = useState<'locating' | 'ready' | 'unavailable'>('locating');
  const p1AfterOnly=params.signed==='1'&&!!draft?.offlineRepair?.fastTrackP1&&!!draft.repairClaim;
  const normalAfter=mode==='after'&&(task.detail?.mode==='NORMAL'||task.detail?.mode==='CONDITIONAL_FT');
  const afterBlocked=normalAfter&&(!draft?.repairClaim||!postRepairCapture);
  const activeRef=useRef(false),savingRef=useRef(false),pickerRef=useRef(false),cameraShootingRef=useRef(false);
  const handleShootingChange = useCallback((value: boolean) => { cameraShootingRef.current = value; setCameraShooting(value); }, []);
  const matches=(c:ReturnType<typeof currentFieldContext>)=>!!c&&JSON.stringify(currentFieldContext(task.projectId,task.id))===JSON.stringify(c);
  useFocusEffect(useCallback(() => {
    let active=true;activeRef.current=true;setReady(false);setCoords(null);setLocalRecoveryBlocked(false);
    const context=currentFieldContext(task.projectId,task.id);
    if (context) void openFieldRuntime(context).then(runtime=>loadFieldDraft(context,runtime)).then(value=>{if(active&&matches(context)){setDraft(value);setReady(true);}}).catch(error=>{if(active&&matches(context)){setDraft({ ...context, captures: [], measurements: [], locationProof: null });setReady(true);setLocalRecoveryBlocked(true);setNotice(`Không thể dùng nháp cũ: ${fieldErrorMessage(error)} Chỉ đọc hồ sơ máy chủ; cần đối soát trước khi lưu ảnh mới.`);}});
    return ()=>{active=false;activeRef.current=false;};
  },[task.id,task.projectId,scope]));
  const block = !user || !scope || !task.detail ? 'Phiên đội sửa chữa không hợp lệ.' : params.signed==='1'&&draft?.offlineStart&&localFieldStartAllowsCapture(draft,task.detail,user.id)?null:fieldCapabilityBlock(task.detail,task.etag??'',user.id,'capture');
  const primaryPhotoReady = !!draft?.captures.some(c=>c.purpose===(mode==='measurement'?'MEASUREMENT':'BEFORE'));
  const afterReady = !!draft?.captures.some(c=>c.purpose==='AFTER');
  const photoCount = draft?.captures.length??0;
  const pendingPhotoCount = draft?.captures.filter(c=>!c.verified&&c.cancelState!=='CONFIRMED').length??0;
  const previewDate = new Date();
  const gpsText = coords ? `GPS ${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)}` : locationStatus === 'locating' ? 'Đang lấy GPS…' : 'Chưa có GPS · Chọn Lấy lại GPS để thử lại';
  const savePhoto = async (uri: string, mediaType: string, camera: boolean, metadata?: CaptureMetadata) => {
    if (!isFocused || !activeRef.current || savingRef.current || busy || block || afterBlocked || localRecoveryBlocked || !ready || !draft || draft.command) {
      if (activeRef.current && !busy && (block || afterBlocked || localRecoveryBlocked)) setNotice(block || (afterBlocked ? 'Cần xác nhận điều kiện ảnh sau sửa.' : 'Cần đối soát nháp cũ trước khi lưu ảnh mới.'));
      return;
    }
    const context=currentFieldContext(task.projectId,task.id);if(!context)return;
    savingRef.current=true;setBusy(true);
    try {
      const value=await captureFieldPhoto(context,uri,mode==='after'?'AFTER':mode==='measurement'?'MEASUREMENT':'BEFORE',mediaType,metadata?.coordinates??null,camera,normalAfter&&postRepairCapture,metadata?.capturedAt,{...context,data:task.detail!,etag:task.etag??''});
      if(!activeRef.current||!matches(context))return;
      setDraft(value);setNotice(camera&&!metadata?.coordinates?'Ảnh vừa lưu chưa có GPS. Xem Thông tin ảnh trong hồ sơ.':'');
    } catch(error) {if(activeRef.current&&matches(context))setNotice(fieldErrorMessage(error));}
    finally {savingRef.current=false;if(activeRef.current&&matches(context))setBusy(false);}
  };
  const renderedContext=currentFieldContext(task.projectId,task.id);
  const handleCapture = (photo: CameraCapturedPicture, metadata?: CaptureMetadata) => {if(matches(renderedContext))void savePhoto(photo.uri,'image/jpeg',true,metadata);};
  const fieldHref = { pathname: '/(crew)/field-review' as const, params: { id: task.id, projectId: task.projectId, ...(params.supplement === '1' ? { supplement: '1' } : {}), ...(params.signed === '1' ? { signed: '1' } : {}), ...(params.local === '1' ? {local:'1'} : {}) } };
  const closeCamera = () => { if (router.canGoBack()) router.back(); else router.dismissTo(fieldHref); };
  if (block) return <SafeAreaView style={styles.blockedSafe}>
    <ScrollView contentContainerStyle={styles.blockedContent}>
      <View style={styles.blockedPanel}>
        <View style={styles.blockedIcon}><MaterialIcons name="no-photography" size={28} color={colors.secondary} /></View>
        <Text style={styles.blockedTitle}>Chưa thể chụp ảnh</Text>
        <Text style={styles.blockedMessage}>{block}</Text>
        <View style={styles.blockedAction}><Button appearance="warm" variant="secondary" title="Quay lại" onPress={closeCamera} /></View>
      </View>
    </ScrollView>
  </SafeAreaView>;

  const watermark = (
    <View style={styles.watermarkCard} pointerEvents="none">
      <View style={styles.watermarkRow}>
        <View style={styles.watermarkGps}>
          <MaterialIcons name="location-on" size={14} color={colors.warning} />
          <Text style={[typography.labelSm, styles.watermarkGpsText]}>{gpsText}</Text>
        </View>
      </View>
      <View style={styles.watermarkMeta}>
        <MaterialIcons name="description" size={13} color={terrain.onHeaderMuted} />
        <DisplayCodeText value={task.wo_code || task.id} label={crewTaskDisplayCode(task)} style={[typography.caption, styles.watermarkMetaText]} />
      </View>
      {task.defect_type_code ? <View style={styles.watermarkMeta}>
        <MaterialIcons name="info-outline" size={13} color={terrain.onHeaderMuted} />
        <Text style={[typography.caption, styles.watermarkMetaText]}>
          {defectTypeLabel(task.defect_type_code)}
        </Text>
      </View> : null}
      <View style={styles.watermarkMeta}>
        <MaterialIcons name="calendar-today" size={13} color={terrain.onHeaderMuted} />
        <Text style={[typography.caption, styles.watermarkMetaText]}>{formatDateTime(previewDate)}</Text>
      </View>
    </View>
  );

  const thumbs = (
    <View style={styles.thumbsRow}>
      <View style={styles.thumb}>
        <MaterialIcons name="image" size={18} color={terrain.onHeaderMuted} />
        <View style={[styles.thumbCheck, primaryPhotoReady ? styles.thumbCheckGreen : styles.thumbCheckPending]}>
          <MaterialIcons name={primaryPhotoReady ? 'check' : 'add'} size={10} color={colors.surface} />
        </View>
        <Text style={[typography.labelSm, primaryPhotoReady ? styles.thumbLabelGreen : styles.thumbLabelPending]}>
          {mode==='measurement'?'Ảnh đo kiểm':'TRƯỚC'}
        </Text>
      </View>

      {task.detail?.purpose === 'PostRepair' || p1AfterOnly ? (
        <View style={styles.thumb}>
          <MaterialIcons name="image" size={18} color={terrain.onHeaderMuted} />
          <View style={[styles.thumbCheck, afterReady ? styles.thumbCheckGold : styles.thumbCheckPending]}>
            <MaterialIcons name={afterReady ? 'check' : 'add'} size={10} color={colors.surface} />
          </View>
          <Text style={[typography.labelSm, afterReady ? styles.thumbLabelGold : styles.thumbLabelPending]}>
            SAU
          </Text>
        </View>
      ) : null}

      <View style={styles.readyBlock}>
        <Text style={[typography.labelLg, styles.readyCount]}>
          {photoCount} ảnh nháp
        </Text>
        <Text
          style={[
            typography.labelLg,
            photoCount > 0 ? styles.readyOk : styles.readyWaiting,
          ]}
        >
          {photoCount > 0 ? 'Đã lưu nháp' : 'Chưa có ảnh'}
        </Text>
      </View>
    </View>
  );

  const handlePickGallery = async () => {
    if(!isFocused||pickerRef.current||savingRef.current||busy||!ready||normalAfter||draft?.command||localRecoveryBlocked){if(localRecoveryBlocked)setNotice('Cần đối soát nháp cũ trước khi chọn ảnh mới.');return;}
    const pickedContext=currentFieldContext(task.projectId,task.id),pickedMode=mode;
    if(!pickedContext)return;pickerRef.current=true;
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['image/*', 'image/jpeg', 'image/png'],
        // Read the granted source URI, then captureFieldPhoto preserves it in
        // this experience's document directory. Expo Go's shared picker cache
        // is outside the scoped File API permissions.
        copyToCacheDirectory: false,
      });
      if (activeRef.current && matches(pickedContext) && mode===pickedMode && !res.canceled && res.assets && res.assets.length > 0) {
        await savePhoto(res.assets[0].uri,res.assets[0].mimeType ?? '',false);
      }
    } catch { if(activeRef.current&&matches(pickedContext))setNotice('Không chọn được ảnh. Vui lòng thử lại.'); } finally {pickerRef.current=false;}
  };

  const galleryButton = (
    <CrewPressable
      accessibilityRole="button"
      accessibilityLabel="Chọn ảnh từ thiết bị"
      disabled={!isFocused||normalAfter||busy||!ready||!!draft?.command||localRecoveryBlocked}
      onPress={handlePickGallery}
      style={({ pressed }) => [styles.sideControl, pressed && styles.sideControlPressed]}
    >
      <MaterialIcons name="photo-library" size={20} color={colors.surface} />
    </CrewPressable>
  );

  const switchButton = (
    <CrewPressable
      accessibilityRole="button"
      accessibilityLabel="Đổi máy ảnh trước/sau"
      disabled={!isFocused||busy||cameraShooting}
      accessibilityState={{ disabled: !isFocused||busy||cameraShooting }}
      onPress={() => { if (!isFocused||busy||cameraShootingRef.current) return; setFacing((f) => (f === 'back' ? 'front' : 'back')); }}
      style={({ pressed }) => [styles.sideControl, (!isFocused||busy||cameraShooting) && styles.sideControlDisabled, pressed && !cameraShooting && styles.sideControlPressed]}
    >
      <MaterialIcons name="flip-camera-android" size={20} color={colors.surface} />
    </CrewPressable>
  );

  const handleConfirm = () => {
    router.dismissTo(fieldHref);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      {isFocused ? <StatusBar style="light" /> : null}
      <View style={styles.topBar}>
        <CrewPressable onPress={closeCamera} accessibilityRole="button" accessibilityLabel="Đóng máy ảnh" style={({ pressed }) => [styles.iconButton, pressed && styles.iconButtonPressed]}>
          <MaterialIcons name="close" size={20} color={colors.surface} />
        </CrewPressable>

        <View style={styles.modePills}>
          {MODES.filter(item=>p1AfterOnly?item.key==='after':measureOnly?item.key==='measurement':item.key!=='after'||task.detail?.purpose==='PostRepair').map((item) => {
            const active = item.key === mode;
            return (
              <CrewPressable
                key={item.key}
                disabled={busy||pickerRef.current}
                onPress={() => {if(savingRef.current||pickerRef.current)return;setMode(item.key);setPostRepairCapture(false);}}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.modePill, active && styles.modePillActive]}
              >
                {active && <View style={styles.modeDot} />}
                <Text style={[typography.labelLg, active ? styles.modeTextActive : styles.modeText]}>{item.label}</Text>
              </CrewPressable>
            );
          })}
        </View>

        <View style={styles.rightActions}>
          <CrewPressable
            onPress={() => setFlashOn((value) => !value)}
            accessibilityRole="button"
            accessibilityLabel={flashOn ? 'Tắt đèn flash' : 'Bật đèn flash'}
            accessibilityState={{ selected: flashOn }}
            style={({ pressed }) => [styles.iconButton, pressed && styles.iconButtonPressed]}
          >
            <MaterialIcons name={flashOn ? 'flash-on' : 'flash-off'} size={19} color={colors.surface} />
          </CrewPressable>
        </View>
      </View>

      {normalAfter?<View style={{padding:spacing.sm}}>
        <Text style={{...typography.bodyMd,color:colors.surface,marginBottom:spacing.sm}}>{draft?.repairClaim?'Chụp trực tiếp hiện trạng sau khi đã sửa xong.':'Chưa đến bước chụp sau sửa. Cần lưu số đo và tải ảnh trước, gửi đánh giá, sau đó bắt đầu và kết thúc thi công.'}</Text>
        {draft?.repairClaim?<Pressable accessibilityRole="checkbox" accessibilityLabel="Tôi xác nhận đang chụp hiện trạng sau sửa" accessibilityState={{checked:postRepairCapture,disabled:busy||!!draft.command}} disabled={busy||!!draft.command} onPress={()=>setPostRepairCapture(v=>!v)} style={({pressed})=>[styles.afterConfirmation,postRepairCapture&&styles.afterConfirmationSelected,pressed&&styles.afterConfirmationPressed]}>
          <MaterialIcons name={postRepairCapture?'check-box':'check-box-outline-blank'} size={26} color="#FFFFFF"/>
          <Text style={styles.afterConfirmationText}>{postRepairCapture?'Đã xác nhận chụp sau sửa':'Xác nhận chụp sau sửa'}</Text>
        </Pressable>:<Button appearance="warm" variant="secondary" style={{backgroundColor:colors.surface}} title="Xem bước cần làm để chụp sau" disabled={busy||cameraShooting||pickerRef.current} onPress={()=>router.dismissTo({pathname:'/(crew)/progress',params:{id:task.id,projectId:task.projectId}})}/>}
      </View>:null}
      {!ready?<Button appearance="warm" variant="secondary" style={{backgroundColor:colors.surface}} title="Quay lại hồ sơ để tải lại nháp" onPress={()=>router.dismissTo(fieldHref)}/>:null}
      <View style={styles.viewport}>
        <ViewFinder
          appearance="crew"
          key={`${task.projectId}:${task.id}:${isFocused}`}
          active={isFocused}
          taskKey={`${task.projectId}:${task.id}`}
          disabled={busy||!ready||!!draft?.command||afterBlocked||localRecoveryBlocked}
          disabledReason={localRecoveryBlocked ? 'Nháp phiên cũ cần đối soát trước khi chụp ảnh.' : !ready ? 'Đang mở hồ sơ hiện trường…' : draft?.command ? 'Hồ sơ có lệnh đang chờ đối soát.' : afterBlocked ? 'Cần xác nhận điều kiện ảnh sau sửa.' : busy ? 'Đang lưu ảnh vào nháp…' : undefined}
          onCapture={handleCapture}
          freshLocationOnCapture
          onShootingChange={handleShootingChange}
          onCoordsChange={setCoords}
          onLocationStatusChange={setLocationStatus}
          defectType={task.defect_type_code ? defectTypeLabel(task.defect_type_code) : ''}
          flashMode={flashOn ? 'on' : 'off'}
          facing={facing}
          watermarkContent={watermark}
          hudItems={thumbs}
          leftControl={galleryButton}
          rightControl={switchButton}
        />
      </View>

      <View style={styles.bottomSheet}>
        <View style={styles.savedFeedback} accessibilityLiveRegion="polite" accessibilityState={{busy}}>
          <View style={styles.savedIcon}><MaterialIcons name={busy?'save':photoCount?'photo-library':'add-a-photo'} size={24} color={colors.primaryDark}/></View>
          <View style={styles.savedCopy}>
            <Text style={styles.savedTitle}>{busy?'Đang lưu ảnh…':!ready?'Đang mở ảnh đã lưu…':photoCount?`Đã lưu ${photoCount} ảnh trên thiết bị`:'Chưa có ảnh trên thiết bị'}</Text>
            <Text style={styles.sheetHint}>{pendingPhotoCount?`${pendingPhotoCount} ảnh chờ đồng bộ · Tiếp tục trong hồ sơ.`:photoCount?'Xem ảnh và trạng thái đồng bộ trong hồ sơ.':'Chụp ảnh để bổ sung hồ sơ hiện trường.'}</Text>
          </View>
        </View>
        {notice?<Text accessibilityRole="alert" style={styles.sheetHint}>{notice}</Text>:null}
        <Button appearance="warm" variant="primary" title="Quay về hồ sơ hiện trường" disabled={busy || !ready} onPress={handleConfirm} />
      </View>
    </SafeAreaView>
  );
}

const useStyles = createCrewStyles(({ colors, tones, header }) => {
  const terrain = { header: header.background, onHeader: header.text, onHeaderMuted: header.muted, headerPressed: header.pressed };
  const styles = StyleSheet.create({
    blockedSafe: { flex: 1, backgroundColor: colors.surfaceAlt },
    blockedContent: { flexGrow: 1, padding: spacing.lg, justifyContent: 'center' },
    blockedPanel: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
    blockedIcon: { width: 48, height: 48, borderRadius: radius.lg, backgroundColor: colors.accentSubtle, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xs },
    blockedTitle: { ...typography.titleMd, color: colors.neutral },
    blockedMessage: { ...typography.bodyMd, color: colors.secondary },
    blockedAction: { alignSelf: 'flex-start', minWidth: 144, marginTop: spacing.md },
    afterConfirmation: {minHeight:52,padding:spacing.md,gap:spacing.sm,flexDirection:'row',alignItems:'center',borderWidth:1,borderColor:terrain.onHeaderMuted,borderRadius:radius.lg,backgroundColor:terrain.header},
    afterConfirmationSelected: {backgroundColor:'#14532D',borderColor:'#86EFAC'},
    afterConfirmationPressed: {opacity:0.85},
    afterConfirmationText: {...typography.labelLg,color:'#FFFFFF',flex:1,flexShrink:1},
    safe: {
      flex: 1,
      backgroundColor: '#17130F',
    },
    topBar: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: terrain.header,
      borderBottomWidth: 1,
      borderBottomColor: 'rgba(234,216,202,0.18)',
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    iconButton: {
      width: 48,
      height: 48,
      borderRadius: radius.full,
      backgroundColor: 'rgba(255, 255, 255, 0.1)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    iconButtonPressed: {
      backgroundColor: 'rgba(255, 255, 255, 0.2)',
    },
    rightActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    modePills: {
      flex: 1,
      flexDirection: 'row',
      flexWrap: 'wrap',
      flexShrink: 1,
      alignItems: 'center',
      backgroundColor: 'rgba(0,0,0,0.18)',
      borderWidth: 1,
      borderColor: 'rgba(234,216,202,0.22)',
      borderRadius: radius.lg,
      padding: 2,
    },
    modePill: {
      flexGrow: 1,
      minHeight: 48,
      minWidth: 48,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      justifyContent: 'center',
      borderRadius: radius.md,
      paddingVertical: 4,
      paddingHorizontal: spacing.sm,
    },
    modePillActive: {
      backgroundColor: colors.primary,
    },
    modeDot: {
      width: 6,
      height: 6,
      borderRadius: radius.full,
      backgroundColor: colors.onPrimary,
    },
    modeText: {
      ...typography.bodyMd,
      color: terrain.onHeaderMuted,
    },
    modeTextActive: {
      ...typography.bodyMd,
      color: colors.onPrimary,
      fontWeight: '500',
    },
    viewport: {
      flex: 1,
    },
    watermarkCard: {
      alignSelf: 'flex-start',
      maxWidth: '100%',
      backgroundColor: 'rgba(23,19,15,0.82)',
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.15)',
      borderRadius: radius.lg,
      paddingVertical: spacing.sm + 2,
      paddingHorizontal: spacing.sm + 2,
      gap: spacing.xs,
    },
    watermarkRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    watermarkGps: {
      flexDirection: 'row',
      flexShrink: 1,
      alignItems: 'center',
      gap: spacing.xs,
    },
    watermarkGpsText: {
      ...typography.caption,
      flexShrink: 1,
      color: colors.warning,
    },
    rtkBadge: {
      borderWidth: 1,
      borderRadius: radius.sm,
      paddingHorizontal: spacing.xs + 2,
      paddingVertical: 2,
      marginLeft: spacing.sm,
      ...typography.caption,
      overflow: 'hidden',
    },
    gpsReady: { backgroundColor: 'rgba(16,185,129,0.22)', borderColor: '#6EE7B7', color: '#A7F3D0' },
    gpsPending: { backgroundColor: 'rgba(245,158,11,0.16)', borderColor: '#FCD34D', color: '#FDE68A' },
    watermarkMeta: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    watermarkMetaText: {
      ...typography.caption,
      flexShrink: 1,
      color: terrain.onHeaderMuted,
    },
    thumbsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    thumb: {
      minWidth: 64,
      minHeight: 64,
      maxWidth: '100%',
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
      borderRadius: radius.lg,
      backgroundColor: terrain.header,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
      overflow: 'hidden',
      marginRight: spacing.sm,
    },
    thumbPending: {
      borderWidth: 2,
      borderStyle: 'dashed',
      borderColor: colors.muted,
      backgroundColor: 'rgba(30, 41, 59, 0.4)',
    },
    thumbFilled: {
      borderStyle: 'solid',
      borderColor: colors.primary,
      backgroundColor: colors.surface,
    },
    thumbCheck: {
      position: 'absolute',
      top: 4,
      right: 4,
      width: 14,
      height: 14,
      borderRadius: radius.full,
      alignItems: 'center',
      justifyContent: 'center',
    },
    thumbCheckGreen: {
      backgroundColor: colors.success,
    },
    thumbCheckGold: {
      backgroundColor: colors.primary,
    },
    thumbCheckPending: {
      backgroundColor: colors.secondary,
    },
    thumbLabelGreen: {
      alignSelf: 'center',
      color: colors.surface,
      backgroundColor: 'rgba(4, 120, 87, 0.8)',
      borderRadius: radius.sm,
      paddingHorizontal: 2,
      overflow: 'hidden',
    },
    thumbLabelGold: {
      alignSelf: 'center',
      color: colors.onPrimary,
      backgroundColor: colors.primary,
      borderRadius: radius.sm,
      paddingHorizontal: 2,
      overflow: 'hidden',
    },
    thumbLabelPending: {
      alignSelf: 'center',
      color: terrain.onHeaderMuted,
      marginTop: 2,
    },
    readyBlock: {
      flexShrink: 1,
      alignItems: 'flex-end',
    },
    readyCount: {
      ...typography.bodyMd,
      color: colors.surface,
    },
    readyOk: {
      ...typography.caption,
      color: '#86EFAC',
    },
    readyWaiting: {
      ...typography.caption,
      color: colors.warning,
    },
    sideControl: {
      width: 48,
      height: 48,
      borderRadius: radius.full,
      backgroundColor: 'rgba(255, 255, 255, 0.1)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    sideControlPressed: {
      backgroundColor: 'rgba(255, 255, 255, 0.2)',
    },
    sideControlDisabled: {
      opacity: 0.45,
    },
    bottomSheet: {
      backgroundColor: colors.surfaceWarm,
      borderTopLeftRadius: radius.lg,
      borderTopRightRadius: radius.lg,
      padding: spacing.md,
      gap: spacing.sm,
    },
    sheetHint: {
      ...typography.bodyMd,
      color: colors.secondary,
      textAlign: 'left',
    },
    savedFeedback: {flexDirection:'row',alignItems:'center',gap:spacing.sm},
    savedIcon: {width:48,height:48,borderRadius:radius.md,backgroundColor:colors.accentSubtle,alignItems:'center',justifyContent:'center'},
    savedCopy: {flex:1,gap:spacing.xs},
    savedTitle: {...typography.labelLg,color:colors.neutral},
  });
  return { colors, terrain, styles };
});
