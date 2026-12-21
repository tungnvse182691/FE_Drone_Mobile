import React from 'react';
import { MaterialIcons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { radius, spacing, warmColors as colors, warmTypography as typography } from '../../design-tokens';

const layers = [
  { type: 'streets', label: 'Bản đồ' },
  { type: 'satellite', label: 'Vệ tinh' },
] as const;

export type MapLayer = (typeof layers)[number]['type'];

interface MapControlsBelowProps {
  layer: MapLayer;
  onLayerChange: (layer: MapLayer) => void;
  onRecenter: () => void;
  onZoomOut: () => void;
  onZoomIn: () => void;
  basemapError?: { message: string; onRetry: () => void };
}

export function MapControlsBelow({ layer, onLayerChange, onRecenter, onZoomOut, onZoomIn, basemapError }: MapControlsBelowProps) {
  return (
    <View style={styles.footer} testID="map-controls-below">
      <View style={styles.toolbar}>
        <View style={styles.layers}>
          {layers.map(({ type, label }) => {
            const selected = layer === type;
            return (
              <Pressable key={type} accessibilityRole="button" accessibilityState={{ selected }}
                onPress={() => onLayerChange(type)} style={[styles.layer, selected && styles.layerSelected]}>
                <Text style={[typography.labelLg, styles.layerLabel, selected && styles.selectedLabel]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" accessibilityLabel="Về vị trí ảnh chính" onPress={onRecenter} style={styles.iconButton}>
            <MaterialIcons name="my-location" size={22} color={colors.accentText} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Thu nhỏ" onPress={onZoomOut} style={styles.iconButton}>
            <MaterialIcons name="remove" size={22} color={colors.neutral} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Phóng to" onPress={onZoomIn} style={styles.iconButton}>
            <MaterialIcons name="add" size={22} color={colors.neutral} />
          </Pressable>
        </View>
      </View>
      {basemapError ? (
        <View style={styles.warning}>
          <Text accessibilityLiveRegion="polite" style={[typography.caption, styles.warningText]}>{basemapError.message}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Thử tải lại bản đồ" onPress={basemapError.onRetry} style={styles.retry}>
            <Text style={[typography.labelLg, styles.layerLabel]}>Thử lại</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  footer: { gap: spacing.xs, marginTop: spacing.sm },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
  layers: {
    flexGrow: 1, flexBasis: 138, flexDirection: 'row', borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.lg, backgroundColor: colors.surfaceAlt, overflow: 'hidden',
  },
  layer: { flex: 1, minHeight: 48, padding: spacing.xs, justifyContent: 'center', alignItems: 'center' },
  layerSelected: { backgroundColor: colors.primary },
  layerLabel: { color: colors.neutral, textAlign: 'center' },
  selectedLabel: { color: colors.onPrimary },
  actions: { flexDirection: 'row', gap: spacing.xs },
  iconButton: {
    width: 48, height: 48, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg,
  },
  warning: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  warningText: { flex: 1, color: colors.accentText },
  retry: { minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.sm },
});
