import { StyleSheet, Text, View } from 'react-native';
import { CrewPhotoInfo } from '../crew/CrewPhotoInfo';
import type { DraftPhoto } from '../../store/reporter';
import { colors, spacing, typography } from '../../design-tokens';

/** Display this photo's saved metadata only; never infer its role from list order. */
export function PhotoDetails({ photo, index }: { photo?: DraftPhoto; index: number }) {
  const label = photo?.captureRole === 'PRIMARY' ? 'Ảnh chính'
    : photo?.captureRole === 'SECONDARY' ? 'Ảnh phụ' : `Ảnh ${index + 1}`;
  return <View style={styles.details}>
    <Text style={[typography.labelLg, styles.label]}>{label}</Text>
    <CrewPhotoInfo label={label} localMetadata
      reporterPhoto={{ captureRole: photo?.captureRole }}
      coordinates={photo?.photoLocation ? { ...photo.photoLocation, source: photo.locationSource } : null}
      capturedAt={photo?.capturedAt} triggerVariant="inline" />
  </View>;
}

const styles = StyleSheet.create({
  details: { paddingTop: spacing.sm, gap: spacing.xs },
  label: { color: colors.neutral },
});
