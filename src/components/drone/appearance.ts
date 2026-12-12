import { useMemo } from 'react';
import type { TextStyle } from 'react-native';
import { roadGuardThemes, warmTypography, type RoadGuardTheme } from '../../design-tokens';
import { useRoadGuardTheme } from '../../hooks/useRoadGuardTheme';

function operatorPalette(theme: RoadGuardTheme) {
  const { colors, header, radius } = theme;
  const typography = Object.fromEntries(
    Object.entries(warmTypography).map(([key, style]) => [key, { ...style, color: colors.neutral }]),
  ) as Record<keyof typeof warmTypography, TextStyle>;
  return {
    theme, colors, typography,
    terrain: {
      header: header.background,
      onHeader: header.text,
      onHeaderMuted: header.muted,
      headerPressed: header.pressed,
    },
    appearance: {
      border: colors.border,
      pressed: colors.accentSoft,
      header: header.background,
      onHeader: header.text,
      mutedHeader: header.muted,
      card: {
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        elevation: 0,
        shadowOpacity: 0,
      },
    },
  };
}

export type OperatorPalette = ReturnType<typeof operatorPalette>;

const palettes = {
  light: operatorPalette(roadGuardThemes.light),
  dark: operatorPalette(roadGuardThemes.dark),
};

export function useOperatorStyles<Styles>(createStyles: (palette: OperatorPalette) => Styles) {
  const { isDark } = useRoadGuardTheme();
  const palette = palettes[isDark ? 'dark' : 'light'];
  return useMemo(() => ({ ...palette, styles: createStyles(palette) }), [createStyles, palette]);
}

export const operatorAppearance = palettes.light.appearance;
export { warmColors as operatorColors, warmTypography as operatorTypography } from '../../design-tokens';
