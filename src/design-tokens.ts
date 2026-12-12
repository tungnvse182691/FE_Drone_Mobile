export const spacing = {
  xs: 4, sm: 8, md: 16, lg: 24, xl: 32,
  screenMargin: 16,
  cardPadding: 14,
};

export const radius = {
  sm: 8, md: 10, lg: 14, xl: 18, sheet: 20, full: 9999,
};

export const typography = {
  headlineLg: { fontFamily: 'Roboto-Bold', fontSize: 24, lineHeight: 31 },
  titleLg: { fontFamily: 'Roboto-Bold', fontSize: 20, lineHeight: 27 },
  titleMd: { fontFamily: 'Roboto-Medium', fontSize: 16, lineHeight: 23 },
  bodyLg: { fontFamily: 'Roboto', fontSize: 16, lineHeight: 24 },
  bodyMd: { fontFamily: 'Roboto', fontSize: 14, lineHeight: 20 },
  labelLg: { fontFamily: 'Roboto-Medium', fontSize: 14, lineHeight: 20 },
  labelSm: { fontFamily: 'Roboto-Medium', fontSize: 11, lineHeight: 16 },
  caption: { fontFamily: 'Roboto', fontSize: 12, lineHeight: 17 },
};

export const warmTypography = {
  ...typography,
  labelSm: { fontFamily: 'Roboto-Medium', fontSize: 12, lineHeight: 17 },
};

const lightColors = {
  accent: '#F97316',
  accentStrong: '#EA580C',
  primary: '#B53808',
  primaryDark: '#B23707',
  onPrimary: '#FFFFFF',
  canvas: '#EFECE6',
  background: '#EFECE6',
  surface: '#FFFFFF',
  surfaceWarm: '#FFFFFF',
  surfaceAlt: '#EFECE6',
  surfaceHover: '#FFF7ED',
  shell: '#EFECE6',
  border: '#E6DDD5',
  divider: '#E6DDD5',
  neutral: '#171310',
  onSurface: '#171310',
  secondary: '#665D55',
  muted: '#665D55',
  // Tên token tương thích với các màn đã dùng màu nhấn từ trước V4.
  brandGold: '#B53808',
  accentText: '#B53808',
  accentSoft: '#FFF7ED',
  accentSubtle: '#FFF7ED',
  accentBorder: '#E6DDD5',
  focus: '#B53808',
  disabledBg: '#EFECE6',
  disabledText: '#665D55',
  overlay: 'rgba(24,20,17,0.34)',
  success: '#146C35',
  warning: '#754609',
  error: '#9C2932',
  info: '#245380',
};

const darkColors: typeof lightColors = {
  accent: '#F97316',
  accentStrong: '#FB8A3C',
  primary: '#FF9447',
  primaryDark: '#FB8A3C',
  onPrimary: '#14100D',
  canvas: '#0E0C0D',
  background: '#0E0C0D',
  surface: '#1C1819',
  surfaceWarm: '#1C1819',
  surfaceAlt: '#0E0C0D',
  surfaceHover: '#342216',
  shell: '#0E0C0D',
  border: '#393031',
  divider: '#393031',
  neutral: '#F5F2EE',
  onSurface: '#F5F2EE',
  secondary: '#BDB5AE',
  muted: '#BDB5AE',
  brandGold: '#FF9447',
  accentText: '#FF9447',
  accentSoft: '#342216',
  accentSubtle: '#342216',
  accentBorder: '#393031',
  focus: '#FF9447',
  disabledBg: '#272022',
  disabledText: '#BDB5AE',
  overlay: 'rgba(0,0,0,0.55)',
  success: '#4ADE80',
  warning: '#FFCA87',
  error: '#FFB4BA',
  info: '#B0D5F4',
};

const lightHeader = {
  background: '#181411',
  text: '#F5F1EB',
  muted: '#D5C9BE',
  accent: '#FFAC70',
  mark: '#F97316',
  onMark: '#14100D',
  avatar: '#34251C',
  pressed: 'rgba(255,255,255,0.12)',
  border: 'rgba(249,115,22,0.38)',
};

export type RoadGuardTone = 'success' | 'info' | 'warning' | 'danger' | 'neutral' | 'accent';
type ToneTokens = Record<RoadGuardTone, { background: string; foreground: string }>;

const lightTones: ToneTokens = {
  success: { background: '#E0F1E9', foreground: lightColors.success },
  info: { background: '#E2EBF8', foreground: lightColors.info },
  warning: { background: '#FBF0D4', foreground: lightColors.warning },
  danger: { background: '#FAE5E5', foreground: lightColors.error },
  neutral: { background: '#ECE7F8', foreground: '#514268' },
  accent: { background: lightColors.accentSoft, foreground: lightColors.accentText },
};

const darkTones: ToneTokens = {
  success: { background: '#20372A', foreground: darkColors.success },
  info: { background: '#24374B', foreground: darkColors.info },
  warning: { background: '#3E301A', foreground: darkColors.warning },
  danger: { background: '#41252E', foreground: darkColors.error },
  neutral: { background: '#352C49', foreground: '#DACCED' },
  accent: { background: darkColors.accentSoft, foreground: darkColors.accentText },
};

export const roadGuardThemes = {
  light: {
    isDark: false,
    colors: lightColors,
    header: lightHeader,
    tones: lightTones,
    map: { background: '#E9E4DA', contour: '#C7BBA9', road: '#AD9C88', outline: '#FFFFFF', label: '#665D55' },
    typography, spacing, radius,
  },
  dark: {
    isDark: true,
    colors: darkColors,
    header: { ...lightHeader, background: '#121011' },
    tones: darkTones,
    map: { background: '#201C1A', contour: '#544239', road: '#706156', outline: '#302923', label: '#BDB5AE' },
    typography, spacing, radius,
  },
};

export type RoadGuardTheme = (typeof roadGuardThemes)['light' | 'dark'];

export function getRoadGuardTheme(scheme?: 'light' | 'dark' | null): RoadGuardTheme {
  return roadGuardThemes[scheme === 'dark' ? 'dark' : 'light'];
}

export const colors = roadGuardThemes.light.colors;
export const warmColors = colors;
export const reporterTerrain = {
  header: lightHeader.background,
  onHeader: lightHeader.text,
  onHeaderMuted: lightHeader.muted,
  headerPressed: lightHeader.pressed,
};

export const crewCompact = {
  breakpoint: 380,
  inset: spacing.sm + spacing.xs,
  logo: 34,
  headerIcon: 22,
  navIcon: 20,
  text: { fontSize: 13, lineHeight: 20 },
  headerText: { fontSize: 13, lineHeight: 18 },
  navText: { fontSize: 11, lineHeight: 16 },
  headline: { fontSize: 24, lineHeight: 32 },
  metric: { fontSize: 24, lineHeight: 30 },
};
