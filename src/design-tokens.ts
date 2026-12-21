export const colors = {
  primary:      '#C9A227',
  primaryDark:  '#6B5219',
  brandGold:    '#8C6D1F',
  secondary:    '#2D3748',
  neutral:      '#1A1D20',
  surface:      '#FFFFFF',
  surfaceAlt:   '#F8F9FA',
  onPrimary:    '#FFFFFF',
  onSurface:    '#1A1D20',
  border:       '#E2E5E9',
  success:      '#2F9E44',
  warning:      '#F59E0B',
  error:        '#E5484D',
  info:         '#3B82F6',
};

export const typography = {
  headlineLg: { fontFamily: 'Sansation', fontSize: 24, lineHeight: 31.2 },
  titleLg:    { fontFamily: 'Roboto-Medium', fontSize: 20, lineHeight: 26 },
  titleMd:    { fontFamily: 'Roboto-Medium', fontSize: 16, lineHeight: 22.4 },
  bodyLg:     { fontFamily: 'Roboto', fontSize: 16, lineHeight: 24 },
  bodyMd:     { fontFamily: 'Roboto', fontSize: 14, lineHeight: 21 },
  labelLg:    { fontFamily: 'Roboto-Medium', fontSize: 14, lineHeight: 16.8 },
  labelSm:    { fontFamily: 'Roboto-Medium', fontSize: 11, lineHeight: 13.2, letterSpacing: 0.02 },
  caption:    { fontFamily: 'Roboto', fontSize: 12, lineHeight: 16.8 },
};

export const spacing = {
  xs: 4, sm: 8, md: 16, lg: 24, xl: 32,
  screenMargin: 16,
  cardPadding: 16,
};

export const radius = {
  sm: 4, md: 8, lg: 12, xl: 20, full: 9999,
};

// Warm Minimalism, opt-in during the Auth/Reporter migration. Legacy role
// aliases above remain stable until their own UI checkpoint is authorized.
export const warmColors = {
  ...colors,
  completedSurface: '#E2F4EB', completedText: '#176343',
  inProgressSurface: '#E3F4F2', inProgressText: '#126262',
  background: '#FEFAF7', shell: '#FEF5EF', surfaceWarm: '#FEFDFC',
  surfaceHover: '#FFF3E9', accentSoft: '#FEE9D5', accentSubtle: '#FFF2E7',
  accent: '#F47C20', primary: '#C44D0A', primaryDark: '#A83E08',
  brandGold: '#A94109', accentText: '#A94109', accentBorder: '#E9A77E',
  focus: '#A94109', neutral: '#241D19', onSurface: '#241D19',
  secondary: '#645B55', muted: '#756A62', surfaceAlt: '#FEFAF7',
  border: '#EADFD7', divider: '#F0E7E0', disabledBg: '#F3EEEA',
  disabledText: '#776D65', overlay: 'rgba(36,29,25,0.36)',
};

export const warmTypography = {
  headlineLg: { fontFamily: 'Roboto-Bold', fontSize: 24, lineHeight: 32 },
  titleLg: { fontFamily: 'Roboto-Bold', fontSize: 20, lineHeight: 28 },
  titleMd: { fontFamily: 'Roboto-Medium', fontSize: 16, lineHeight: 24 },
  bodyLg: { fontFamily: 'Roboto', fontSize: 16, lineHeight: 24 },
  bodyMd: { fontFamily: 'Roboto', fontSize: 14, lineHeight: 20 },
  labelLg: { fontFamily: 'Roboto-Medium', fontSize: 14, lineHeight: 20 },
  labelSm: { fontFamily: 'Roboto-Medium', fontSize: 12, lineHeight: 18 },
  caption: { fontFamily: 'Roboto', fontSize: 12, lineHeight: 18 },
};

// Terrain Reporter is opt-in; Auth, Crew and Operator retain their palettes.
export const reporterTerrain = {
  header: '#35241C',
  onHeader: '#FFF9F3',
  onHeaderMuted: '#EAD8CA',
  headerPressed: 'rgba(255,249,243,0.12)',
};

// Crew opt-in visual sizes for narrow viewports. Text still uses system scaling;
// touch targets and provider safe-area insets are independent of these sizes.
export const crewCompact = {
  breakpoint: 380,
  inset: spacing.sm + spacing.xs,
  logo: 40,
  headerIcon: 22,
  navIcon: 20,
  text: { fontSize: 13, lineHeight: 20 },
  headerText: { fontSize: 13, lineHeight: 18 },
  navText: { fontSize: 11, lineHeight: 16 },
  headline: { fontSize: 24, lineHeight: 32 },
  metric: { fontSize: 24, lineHeight: 30 },
};
