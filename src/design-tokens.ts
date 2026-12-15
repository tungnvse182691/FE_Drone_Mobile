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

// Design reference: docs/design/shared-390. Keep the native values ordinary
// color strings. Web resolves the same styles immediately on a scheme change.
const light = {
  background: '#efece6', shell: '#f7f4ef', surface: '#FFFFFF', surfaceWarm: '#FFFFFF',
  surfaceHover: '#fff1e4', accentSoft: '#ffe6cf', accentSubtle: '#fff5ec',
  accent: '#f97316', primary: '#b83c08', primaryDark: '#9b3107', onPrimary: '#FFFFFF',
  brandGold: '#b53808', accentText: '#b53808', accentBorder: '#edbd97',
  focus: '#b53808', neutral: '#171310', onSurface: '#171310',
  secondary: '#4d453e', muted: '#665d55', surfaceAlt: '#efece6',
  border: '#e2ded9', divider: '#e9e5e0', disabledBg: '#e7e1dc',
  disabledText: '#675d56', overlay: 'rgba(24,17,13,0.48)',
  hero: '#ffdfb2', heroInk: '#21160f', dock: '#26211d', dockActive: '#50321f',
  dockText: '#e3dbd4', dockSelected: '#ffad6d',
  positive: '#146c35', negative: '#b41538', attention: '#9a4106', informative: '#075985',
};
const dark: typeof light = {
  background: '#0e0c0d', shell: '#141112', surface: '#1c1819', surfaceWarm: '#1c1819',
  surfaceHover: '#36251c', accentSoft: '#47291a', accentSubtle: '#322219',
  accent: '#f97316', primary: '#fc8737', primaryDark: '#e67526', onPrimary: '#14100d',
  brandGold: '#ff9447', accentText: '#ff9447', accentBorder: '#744328',
  focus: '#ff9447', neutral: '#f5f2ee', onSurface: '#f5f2ee',
  secondary: '#bdb5ae', muted: '#aea59e', surfaceAlt: '#0e0c0d',
  border: '#393334', divider: '#332e2f', disabledBg: '#332d2e',
  disabledText: '#c0b7b2', overlay: 'rgba(0,0,0,0.64)',
  hero: '#332225', heroInk: '#fff4eb', dock: '#211e1d', dockActive: '#472918',
  dockText: '#d9d2cc', dockSelected: '#ff9b55',
  positive: '#4ade80', negative: '#fb7185', attention: '#fbbf24', informative: '#38bdf8',
};

// MapLibre parses paint expressions outside the DOM. The basemap is independent of the app theme.
export const mapPaintColors = { route: light.primary, casing: light.primaryDark } as const;

function resolvePalette() {
  if (typeof document === 'undefined') return light;
  const palette = { ...light };
  for (const key of Object.keys(light) as (keyof typeof light)[]) {
    palette[key] = 'var(--rg-' + key + ', ' + light[key] + ')';
  }
  return palette;
}

export const webSchemeStyles = '@media (prefers-color-scheme: dark) { :root { ' +
  Object.entries(dark).map(([key, color]) => '--rg-' + key + ':' + color).join(';') + ' } }';
export const warmColors = { ...colors, ...resolvePalette() };

export const warmTypography = {
  headlineLg: { fontFamily: 'Roboto-Bold', fontSize: 22, lineHeight: 28 },
  titleLg: { fontFamily: 'Roboto-Bold', fontSize: 20, lineHeight: 26 },
  titleMd: { fontFamily: 'Roboto-Bold', fontSize: 16, lineHeight: 22 },
  bodyLg: { fontFamily: 'Roboto', fontSize: 16, lineHeight: 24 },
  bodyMd: { fontFamily: 'Roboto', fontSize: 14, lineHeight: 20 },
  labelLg: { fontFamily: 'Roboto-Medium', fontSize: 14, lineHeight: 20 },
  labelSm: { fontFamily: 'Roboto-Medium', fontSize: 12, lineHeight: 16 },
  caption: { fontFamily: 'Roboto', fontSize: 12, lineHeight: 17 },
  subtitle: { fontFamily: 'Roboto', fontSize: 13, lineHeight: 17 },
};

// Shared contrast palette for the Terrain Home backgrounds.
export const reporterTerrain = {
  header: '#35241C',
  headerScrim: 'rgba(28,20,14,0.62)',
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
