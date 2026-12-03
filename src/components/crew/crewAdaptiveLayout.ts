import { crewCompact, spacing } from '../../design-tokens';

/** Space-based Crew variant; no device model or system-font override. */
export function crewAdaptiveLayout(width: number, fontScale: number) {
  const compact = width < crewCompact.breakpoint;
  const inset = compact ? crewCompact.inset : spacing.screenMargin;
  const metricPadding = compact ? spacing.sm : spacing.sm + spacing.xs;
  const labelWidth = (width - inset * 2 - spacing.sm) / 2 - metricPadding * 2 - 2;
  // Budget the actual label width, not the card's fixed padding as scaled text.
  const homeLabelWidth = compact ? 104 : 112;
  return { compact, inset, metricPadding, stackedHomeMetrics: labelWidth < homeLabelWidth * fontScale };
}
