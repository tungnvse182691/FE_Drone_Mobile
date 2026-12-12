import React from 'react';
import { Button as SharedButton, type ButtonProps } from '../Button';

type ReporterButtonProps = Omit<ButtonProps, 'appearance' | 'progressAccessibilityLabel'>;

export function Button(props: ReporterButtonProps) {
  return <SharedButton {...props} progressAccessibilityLabel="Tiến độ tải ảnh" />;
}
