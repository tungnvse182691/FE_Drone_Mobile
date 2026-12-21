import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { radius, spacing, warmColors as colors, warmTypography as typography } from '../../design-tokens';

interface Props {
  title: string;
  summary?: string;
  tone?: 'info' | 'success' | 'error';
  detail?: string;
  expanded?: boolean;
  onToggle?: () => void;
  onDismiss?: () => void;
  /** Keeps long operational copy closed until the user asks for it. */
  collapsible?: boolean;
  defaultExpanded?: boolean;
  children?: React.ReactNode;
}

export function CrewOfflineNotice({ title, summary, tone = 'info', detail, expanded, onToggle, onDismiss, children, collapsible = false, defaultExpanded = false }: Props) {
  const [localExpanded, setLocalExpanded] = useState(defaultExpanded);
  const isExpanded = onToggle ? !!expanded : collapsible ? localExpanded : true;
  const toggle = onToggle ?? (collapsible ? () => setLocalExpanded(value => !value) : undefined);
  const icon = tone === 'error' ? 'error-outline' : tone === 'success' ? 'check-circle' : 'info-outline';
  const color = tone === 'error' ? colors.error : tone === 'success' ? colors.success : colors.primaryDark;
  return <View style={[styles.notice, tone === 'info' && styles.attention]}>
    <View style={styles.row}>
      <MaterialIcons name={icon} size={20} color={color} accessible={false} />
      <View style={styles.copy} accessibilityLiveRegion="polite">
        <Text style={styles.title}>{title}</Text>
        {summary ? <Text numberOfLines={collapsible && !isExpanded ? 2 : undefined} style={styles.body}>{summary}</Text> : null}
      </View>
      {toggle ? <Pressable accessibilityRole="button" accessibilityLabel={isExpanded ? 'Thu gọn thông báo' : 'Mở chi tiết thông báo'}
        accessibilityState={{ expanded: isExpanded }} onPress={toggle} style={styles.control}>
        <MaterialIcons name={isExpanded ? 'expand-less' : 'expand-more'} size={22} color={colors.secondary} />
      </Pressable> : null}
      {onDismiss ? <Pressable accessibilityRole="button" accessibilityLabel="Đóng thông báo" onPress={onDismiss} style={styles.control}>
        <MaterialIcons name="close" size={20} color={colors.secondary} />
      </Pressable> : null}
    </View>
    {isExpanded && detail ? <Text selectable style={[styles.body, styles.detail]}>{detail}</Text> : null}
    {isExpanded ? children : null}
  </View>;
}

const styles = StyleSheet.create({
  notice: { backgroundColor: colors.surfaceAlt, borderRadius: radius.md, padding: spacing.sm + spacing.xs, gap: spacing.sm },
  attention: { backgroundColor: colors.accentSubtle },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  copy: { flex: 1, minWidth: 0, gap: spacing.xs },
  title: { ...typography.labelLg, color: colors.neutral },
  body: { ...typography.bodyMd, color: colors.secondary },
  detail: { paddingTop: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
  control: { minWidth: 48, minHeight: 48, marginVertical: -spacing.xs, alignItems: 'center', justifyContent: 'center' },
});
