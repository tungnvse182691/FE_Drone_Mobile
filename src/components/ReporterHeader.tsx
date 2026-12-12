import React, { type ReactNode } from 'react';
import { RoadGuardHeader } from './AppHeader';

interface ReporterHeaderProps {
  title: string;
  onBack?: () => void;
  rightAction?: ReactNode;
  variant?: 'inner' | 'hero';
}

export function ReporterHeader({ title, onBack, rightAction, variant = 'inner' }: ReporterHeaderProps) {
  return <RoadGuardHeader
    title={variant === 'hero' ? undefined : title}
    onBack={onBack}
    rightAction={rightAction}
    backTestID="reporter-header-back"
    markTestID="reporter-logo-backing"
  />;
}
