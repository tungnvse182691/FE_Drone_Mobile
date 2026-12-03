import { warmColors as colors, radius } from '../../design-tokens';

// Owner-approved Reporter accents. Do not change the shared role palette.
export const reporterAppearance = {
  border: colors.border,
  pressed: colors.surfaceHover,
  card: {
    backgroundColor: colors.surfaceWarm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.xl,
    elevation: 0,
    shadowOpacity: 0,
  },
};

// Opt-in for the polished Reporter screens; legacy callers keep their appearance.
export const reporterCard = {
  ...reporterAppearance.card,
  borderColor: colors.border,
  borderRadius: radius.xl,
};
