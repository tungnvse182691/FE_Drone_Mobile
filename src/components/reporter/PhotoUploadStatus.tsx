import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Animated, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { uploadedRatio, type UploadQueueItem } from '../../store/uploads';
import { roadGuardThemes, type RoadGuardTheme, radius, warmTypography as typography } from '../../design-tokens';
import { useRoadGuardTheme } from '../../hooks/useRoadGuardTheme';

/** Presentation only: confirmed parts measure transfer, never server verification. */
export function PhotoUploadStatus({ item, index, active = false, progressPercent }: { item?: UploadQueueItem; index: number; active?: boolean; progressPercent?: number }) {
  const { colors, header, isDark } = useRoadGuardTheme();
  const styles = isDark ? darkStyles : lightStyles;
  const [reduceMotion, setReduceMotion] = useState(true);
  const fade = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    let active = true;
    let changed = false;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      changed = true;
      if (active) setReduceMotion(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (active && !changed) setReduceMotion(value);
    }).catch(() => {});
    return () => { active = false; subscription.remove(); };
  }, []);
  const blocked = !!item?.cancelState || (!active && !!item?.lastErrorCode);
  const verified = !blocked && item?.mediaState === 'VERIFIED';
  const checking = item?.mediaState === 'COMPLETE_REQUESTED' || item?.mediaState === 'VERIFYING';
  const transferring = active || item?.mediaState === 'SESSION_CREATED' || item?.mediaState === 'UPLOADING';
  const busy = !blocked && (checking || transferring);
  const failed = blocked || (!active && item?.mediaState === 'FAILED');
  const label = failed ? 'Cần kiểm tra' : verified ? 'Đã xác minh' : checking ? 'Đang kiểm tra' : transferring ? 'Đang tải' : 'Chờ tải';
  const ratio = !blocked && item?.mediaState === 'UPLOADING' && item.sizeBytes > 0 && item.partSizeBytes > 0
    ? Math.max(0, Math.min(1, uploadedRatio(item))) : undefined;
  // Completion requested means all bytes transferred, not server verification success.
  const percent = !blocked && checking ? 100 : !blocked && !verified && transferring && Number.isFinite(progressPercent)
    ? Math.max(0, Math.min(100, Math.floor(progressPercent!)))
    : ratio === undefined ? undefined : Math.floor(ratio * 100);
  useEffect(() => {
    fade.stopAnimation();
    if (reduceMotion) { fade.setValue(1); return; }
    fade.setValue(0.65);
    const animation = Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [label, reduceMotion, fade]);
  return <View pointerEvents="none" testID={`photo-state-${index}`} accessible
    accessibilityLabel={`Ảnh ${index + 1}: ${checking && !blocked ? 'Đã tải 100% · Đang kiểm tra' : `${label}${percent === undefined ? '' : ` ${percent}%`}`}`}
    accessibilityState={{ busy }} accessibilityLiveRegion="polite"
    style={[styles.overlay, busy && styles.busy]}>
    <Animated.View style={[styles.content, { opacity: fade }]}>
      {busy ? <View style={styles.indicator}>
        {percent === undefined ? <ActivityIndicator size="small" color={header.text} animating={!reduceMotion} hidesWhenStopped={false} /> :
          <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: percent }} style={styles.ring}>
            <View style={[styles.half, styles.rightHalf]}><View style={[styles.arc, styles.rightArc, { transform: [{ rotate: `${Math.min(percent, 50) * 3.6 - 135}deg` }] }]} /></View>
            <View style={[styles.half, styles.leftHalf]}><View style={[styles.arc, styles.leftArc, { transform: [{ rotate: `${Math.max(0, percent - 50) * 3.6 + 45}deg` }] }]} /></View>
            <Text style={[typography.labelSm, styles.percent]}>{percent}%</Text>
          </View>}
      </View> : null}
      {verified || failed ? <View style={styles.badge}><MaterialIcons name={verified ? 'check-circle' : 'error-outline'} size={22} color={verified ? colors.success : colors.error} /></View> : null}
      {!verified ? <View style={[styles.caption, failed && styles.failureCaption]}><Text style={[typography.caption, styles.label, failed && styles.failureLabel]}>{label}</Text></View> : null}
    </Animated.View>
  </View>;
}
function createStyles(theme: RoadGuardTheme) {
  const { colors, header } = theme;
  return StyleSheet.create({
    overlay: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: 'transparent' },
    busy: { backgroundColor: 'rgba(0,0,0,0.18)' },
    content: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    indicator: { width: 40, height: 40, borderRadius: radius.full, backgroundColor: header.background, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
    ring: { width: 36, height: 36, borderRadius: 18, borderWidth: 3, borderColor: 'rgba(255,255,255,0.25)', alignItems: 'center', justifyContent: 'center' },
    half: { position: 'absolute', top: -3, width: 18, height: 36, overflow: 'hidden' },
    rightHalf: { right: -3 },
    leftHalf: { left: -3 },
    arc: { position: 'absolute', width: 36, height: 36, borderRadius: 18, borderWidth: 3, borderColor: 'transparent', borderTopColor: header.mark, borderRightColor: header.mark },
    rightArc: { right: 0 },
    leftArc: { left: 0 },
    percent: { color: header.text, fontSize: 12, lineHeight: 18 },
    badge: { position: 'absolute', left: 4, top: 4, borderRadius: radius.full, backgroundColor: colors.surface, padding: 1 },
    caption: { position: 'absolute', bottom: 4, left: 3, right: 3, borderRadius: radius.sm, backgroundColor: header.background, paddingVertical: 2 },
    failureCaption: { backgroundColor: colors.surface },
    failureLabel: { color: colors.secondary },
    label: { color: header.text, textAlign: 'center', fontSize: 12, lineHeight: 18 },
  });
}

const lightStyles = createStyles(roadGuardThemes.light);
const darkStyles = createStyles(roadGuardThemes.dark);
