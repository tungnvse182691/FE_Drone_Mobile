export function isDroneB6MissionEtag(value: string | undefined): value is string {
  return typeof value === 'string' && /^"[^"\r\n]+"$/.test(value);
}
