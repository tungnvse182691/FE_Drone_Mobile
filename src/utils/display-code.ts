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

type CrewCodeSource = { id: string; wo_code?: string | null; rawMode?: string };
export function crewTaskDisplayCode(task: CrewCodeSource, peers: readonly CrewCodeSource[] = []): string {
  const prefix = task.rawMode === 'NORMAL' || task.rawMode === 'CONDITIONAL_FT' ? 'REPAIR' : 'FIELD';
  return displayCode(task.wo_code?.trim() ? task.wo_code : task.id, {
    prefix, peers: peers.map(peer => peer.wo_code?.trim() ? peer.wo_code : peer.id),
  });
}
