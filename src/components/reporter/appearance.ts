import { radius, roadGuardThemes, spacing, type RoadGuardTheme } from '../../design-tokens';

function createReporterAppearance({ colors }: RoadGuardTheme) {
  return {
    border: colors.border,
    pressed: colors.surfaceHover,
    card: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.lg,
      elevation: 0,
      shadowOpacity: 0,
    },
  };
}

export const reporterAppearance = createReporterAppearance(roadGuardThemes.light);
const darkReporterAppearance = createReporterAppearance(roadGuardThemes.dark);

export function getReporterAppearance(theme: RoadGuardTheme) {
  return theme.isDark ? darkReporterAppearance : reporterAppearance;
}

// Reporter rows embed the verified routing, progress and evidence metadata.
export function reporterListStyles(theme: RoadGuardTheme) {
  const { colors, tones } = theme;
  return {
    list: { ...getReporterAppearance(theme).card, overflow: 'hidden' as const },
    reportTouch: { position: 'relative' as const, overflow: 'hidden' as const },
    rowDivider: { position: 'absolute' as const, left: 64, right: 12, top: 0, height: 1, backgroundColor: colors.divider },
    reportRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, minHeight: 68, paddingHorizontal: 12, paddingVertical: 10 },
    compactRow: { flexWrap: 'wrap' as const, rowGap: spacing.xs },
    compactTail: { width: '100%' as const, paddingLeft: 52, justifyContent: 'space-between' as const },
    reportGlyph: { width: 40, height: 40, flexShrink: 0, borderRadius: radius.full, backgroundColor: tones.accent.background, alignItems: 'center' as const, justifyContent: 'center' as const },
    reportCopy: { flex: 1, minWidth: 0, gap: spacing.xs },
  };
}
