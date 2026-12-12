import { useColorScheme } from 'react-native';
import { getRoadGuardTheme } from '../design-tokens';

export function useRoadGuardTheme() {
  return getRoadGuardTheme(useColorScheme?.());
}
