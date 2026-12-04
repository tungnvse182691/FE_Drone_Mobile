import { warmColors, reporterTerrain, warmTypography } from '../../design-tokens';

/** Opt-in Operator presentation; no workflow or permission authority. */
export const operatorAppearance = {
  border: warmColors.border,
  pressed: warmColors.accentSoft,
  header: reporterTerrain.header,
  onHeader: reporterTerrain.onHeader,
  mutedHeader: reporterTerrain.onHeaderMuted,
  card: {
    backgroundColor: warmColors.surface,
    borderWidth: 1,
    borderColor: warmColors.border,
    borderRadius: 12,
    elevation: 0,
    shadowOpacity: 0,
  },
};
export { warmColors as operatorColors, warmTypography as operatorTypography };
