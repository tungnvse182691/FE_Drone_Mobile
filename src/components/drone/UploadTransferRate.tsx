import React, { useEffect, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { warmColors as colors, warmTypography as typography } from '../../design-tokens';
import { uploadBytesPerSecond, uploadRateNow, type UploadRateSample } from './uploadRate';

/** Mounted only during upload; do not show network speed for local preparation or verification. */
export function UploadTransferRate({sample}:{sample:UploadRateSample | null}) {
  const [now, setNow] = useState(uploadRateNow);
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const stop = () => { if (timer !== undefined) { clearInterval(timer); timer = undefined; } };
    const start = () => { stop(); setNow(uploadRateNow()); timer = setInterval(() => setNow(uploadRateNow()), 1000); };
    if (!AppState.currentState || AppState.currentState === 'active') start();
    const listener = AppState.addEventListener('change', state => state === 'active' ? start() : stop());
    return () => { stop(); listener.remove(); };
  }, []);
  // New ACKs can arrive before the next timer tick.
  const rate = uploadBytesPerSecond(sample, Math.max(now, sample?.sampledAtMs ?? now));
  const seconds = Math.max(0, Math.floor((now - (sample?.startedAtMs ?? now)) / 1000));
  const elapsed = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const value = rate === null ? null : rate >= 1_000_000
    ? `${(rate/1_000_000).toFixed(2).replace('.',',')} MB/s`
    : rate >= 1_000 ? `${(rate/1_000).toFixed(1).replace('.',',')} KB/s` : `${rate.toFixed(0)} B/s`;
  return <View testID="upload-transfer-rate" style={styles.row}>
    <Text style={styles.rate}>{value ? `Tốc độ tải TB · ${value}` : 'Đang truyền dữ liệu'}</Text>
    <Text accessibilityLabel={`Đã tải trong ${Math.floor(seconds / 60)} phút ${seconds % 60} giây`} style={styles.rate}>{elapsed}</Text>
  </View>;
}
const styles = StyleSheet.create({
  row:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',alignItems:'center',gap:8},
  rate:{...typography.labelLg,color:colors.secondary,fontVariant:['tabular-nums']},
});
