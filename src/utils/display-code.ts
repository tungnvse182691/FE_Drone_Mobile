/** Presentation only. Never use these labels as identity, wire values or storage keys. */
export interface DisplayCodeOptions {
  prefix?: string;
  peers?: readonly (string | null | undefined)[];
  empty?: string;
  uppercase?: boolean;
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function parts(value: string, prefix: string) {
  const task = /^(FIELD|REPAIR)-([0-9a-f]{32})$/i.exec(value);
  if (task) return { prefix: task[1].toUpperCase(), hex: task[2] };
  return UUID.test(value) ? { prefix, hex: value.replace(/-/g, '') } : null;
}
function label(prefix: string, hex: string, length: number, uppercase: boolean) {
  const text = hex.slice(0, length);
  return `${prefix}${prefix && !prefix.endsWith('-') ? '-' : ''}${uppercase ? text.toUpperCase() : text}`;
}

export function displayCode(value?: string | null, options: DisplayCodeOptions = {}): string {
  if (!value?.trim()) return options.empty ?? 'Chưa có mã';
  const prefix = options.prefix ?? '', uppercase = options.uppercase !== false;
  const source = parts(value, prefix);
  if (!source) return value;
  let length = 8;
  const peers = (options.peers ?? []).filter((peer): peer is string => !!peer?.trim());
  while (length < source.hex.length) {
    const candidate = label(source.prefix, source.hex, length, uppercase).toLowerCase();
    const collision = peers.some(peer => {
      const other = parts(peer, prefix);
      if (!other) return peer.toLowerCase() === candidate;
      if (other.prefix.toLowerCase() === source.prefix.toLowerCase() && other.hex.toLowerCase() === source.hex.toLowerCase()) return false;
      return label(other.prefix, other.hex, length, uppercase).toLowerCase() === candidate;
    });
    if (!collision) break;
    length++;
  }
  return label(source.prefix, source.hex, length, uppercase);
}

export function readPm13Code(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const code = value.trim();
  return /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$/.test(code) ? code : undefined;
}

// Inspection tasks carry the stored taskCode (up to 80 characters), including pre-PM13 codes.
export function readCrewTaskCode(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const code = value.trim();
  if (!code || code.length > 80 || UUID.test(code) || /^[0-9a-f]{32}$/i.test(code)) return;
  return /[\x00-\x1f\x7f]/.test(code) ? undefined : code;
}

export function crewTaskDisplayCode(task: { wo_code?: string | null }): string {
  return readCrewTaskCode(task.wo_code) ?? 'Nhiệm vụ hiện trường';
}
