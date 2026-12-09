import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import CrewSyncScreen, { type CrewSyncSection } from './sync';
import { isCrewResourceId } from '../../src/api/crewApi';

/** Presentation destination only; the same session guards/readers/actions apply. */
export default function CrewSyncDetailsScreen() {
  const { section, recordId } = useLocalSearchParams<{ section?: string | string[]; recordId?: string }>();
  const value = Array.isArray(section) ? section[0] : section;
  const allowed: CrewSyncSection[] = ['queue', 'downloads', 'drafts', 'device', 'legacy'];
  const selected = allowed.includes(value as CrewSyncSection) ? value as CrewSyncSection : 'queue';
  return <CrewSyncScreen section={selected} recordId={selected === 'queue' && recordId && isCrewResourceId(recordId) ? recordId : undefined} />;
}
