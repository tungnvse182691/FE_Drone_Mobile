import { colors, radius } from '../../design-tokens';

// Owner-approved Reporter accents. Do not change the shared role palette.
export const reporterAppearance = {
  border: '#E8D9A8',
  pressed: '#FFF9EB',
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: '#E8D9A8',
    borderRadius: radius.lg,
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
