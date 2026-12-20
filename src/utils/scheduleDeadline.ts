const MAX_TIMER_MS = 2_147_483_647;

export function scheduleDeadline(deadline: number, refresh: () => void): (() => void) | undefined {
  if (!Number.isFinite(deadline)) return;
  let timer: ReturnType<typeof setTimeout>;
  const schedule = () => {
    const remaining = deadline - Date.now() + 1000;
    timer = setTimeout(remaining > MAX_TIMER_MS ? schedule : refresh, Math.min(Math.max(0, remaining), MAX_TIMER_MS));
  };
  schedule();
  return () => clearTimeout(timer);
}
