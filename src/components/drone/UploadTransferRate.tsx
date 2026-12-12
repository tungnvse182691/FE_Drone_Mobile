import { useOperatorStyles, type OperatorPalette } from './appearance';
import React, { useEffect, useState } from 'react';
import { AppState, StyleSheet, Text } from 'react-native';

import { uploadBytesPerSecond, uploadRateNow, type UploadRateSample } from './uploadRate';

/** Mounted only during upload; do not show network speed for local preparation or verification. */
export function UploadTransferRate({sample}:{sample:UploadRateSample | null}) {
  const { styles } = useOperatorStyles(createStyles);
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
  const value = rate === null ? 'Đang đo tốc độ…' : rate >= 1_000_000
    ? `${(rate/1_000_000).toFixed(2).replace('.',',')} MB/s`
    : rate >= 1_000 ? `${(rate/1_000).toFixed(1).replace('.',',')} KB/s` : `${rate.toFixed(0)} B/s`;
  return <Text testID="upload-transfer-rate" style={styles.rate}>Tốc độ tải TB · {value}</Text>;
}
const createStyles = ({ colors, typography }: OperatorPalette) => StyleSheet.create({rate:{...typography.bodyMd,color:colors.secondary,fontVariant:['tabular-nums']}});
