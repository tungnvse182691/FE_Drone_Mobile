import type { RoadGuardTheme } from '../../design-tokens';
import { useRoadGuardTheme } from '../../hooks/useRoadGuardTheme';

/** Một bộ style cho mỗi chế độ, dùng chung giữa màn và các phần của màn. */
export function createCrewStyles<T>(build: (theme: RoadGuardTheme) => T) {
  const cache = new WeakMap<RoadGuardTheme, T>();
  return function useCrewStyles() {
    const theme = useRoadGuardTheme();
    const cached = cache.get(theme);
    if (cached) return cached;
    const styles = build(theme);
    cache.set(theme, styles);
    return styles;
  };
}
