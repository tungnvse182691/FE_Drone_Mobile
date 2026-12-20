import React from 'react';
import { Image, Text, View, StyleSheet, type ImageSourcePropType } from 'react-native';

import { MaterialIcons } from '@expo/vector-icons';
import { radius, spacing, warmColors as colors, warmTypography } from '../../design-tokens';

const covers = {
  crew: require('../../../assets/crew/r4-profile-cover.jpg') as ImageSourcePropType,
  operator: require('../../../assets/drone/r4-profile-cover.jpg') as ImageSourcePropType,
  reporter: require('../../../assets/reporter/r4-profile-cover.jpg') as ImageSourcePropType,
} as const;

type ProfileCoverRole = keyof typeof covers;

export function R4ProfileCover({ role }: { role: ProfileCoverRole }) {
  return React.createElement(Image, {
    source: covers[role],
    resizeMode: 'cover',
    accessible: false,
    accessibilityElementsHidden: true,
    importantForAccessibility: 'no-hide-descendants',
    pointerEvents: 'none',
    style: styles.cover,
  });
}

export function ProfileAvatar({ name }: { name?: string | null }) {
  const parts = name?.trim().split(/\s+/).filter(Boolean) ?? [];
  const initials = (parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts)
    .map(part => Array.from(part)[0]).join('').toLocaleUpperCase('vi-VN');
  return React.createElement(View, { accessible: false, style: styles.avatar }, initials
    ? React.createElement(Text, { style: styles.initials }, initials)
    : React.createElement(MaterialIcons, { name: 'person', size: 34, color: colors.accentText }));
}

const styles = StyleSheet.create({
  avatar: {
    width: 80, height: 80, borderRadius: radius.full, marginTop: -34, marginBottom: spacing.sm,
    alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accentSoft,
    borderWidth: 4, borderColor: colors.surface,
  },
  initials: { ...warmTypography.titleLg, color: colors.accentText },
  cover: {
    width: '100%',
    height: 106,
  },
});
