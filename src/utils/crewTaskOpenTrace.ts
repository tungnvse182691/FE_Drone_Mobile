type Entry = 'home' | 'list' | 'notification';
type Span = 'API-037' | 'API-080' | 'API-094' | 'safety-list' | 'API-152' | 'signed-origin' | 'late-claim-list' | 'offline-preparation' |
  'native-capability' | 'journal-read' | 'journal-decode' | 'sqlite-retain-transaction' |
  'detail-validation' | 'field-command-journal' | 'repair-history-journal';
type Mark = 'navigation' | 'boundary-API-080-dispatch' | 'boundary-API-080-finished' |
  'online-authority-ready' | 'first-detail-layout' | 'action-ready' | 'full-panels-ready';
export type CrewOpenPanel = 'safety' | 'repair-overview' | 'offline-preparation' | 'late-claim';

let sequence = 0;
const development = typeof __DEV__ !== 'undefined' && __DEV__;

/** A timestamp and a closed entry name are the only values forwarded by navigation. */
export function crewTaskOpenParam(entry: Entry) {
  return development ? { openTrace: `${entry}.${Math.floor(performance.now())}` } : {};
}

export function createCrewTaskOpenTrace(value?: string): CrewTaskOpenTrace | undefined {
  if (!development) return;
  const now = performance.now();
  const tap = /^(home|list|notification)\.(\d+)$/.exec(value ?? '');
  const start = tap ? Number(tap[2]) : now;
  const validTap = !!tap && start <= now && now - start <= 30_000;
  return new CrewTaskOpenTrace(++sequence, validTap ? start : now, validTap ? tap[1] as Entry : 'direct');
}

/** A mounted detail route owns this trace. No interceptor, resource IDs or payloads. */
export class CrewTaskOpenTrace {
  private readonly counts = new Map<Span, number>();
  private readonly marks = new Set<Mark>();
  private readonly panels = new Set<CrewOpenPanel>();
  private expectedPanels?: readonly CrewOpenPanel[];
  private focusedAt = 0;
  private focusCount = 0;
  private presentedFocus = 0;

  constructor(private readonly id: number, private readonly start: number, entry: Entry | 'direct') {
    this.mark('navigation');
    this.log({ entry });
    if (entry === 'notification') {
      this.counts.set('API-080', 1);
      this.log({ stage: 'API-080', phase: 'notification-preflight', count: 1 });
    }
  }

  private log(event: object) {
    console.info('[CrewTaskOpen]', { trace: this.id, elapsedMs: Math.round(performance.now() - this.start), ...event });
  }

  mark(stage: Mark) {
    if (this.marks.has(stage)) return;
    this.marks.add(stage);
    this.log({ stage });
  }

  focus() {
    this.focusedAt = performance.now();
    this.focusCount++;
    this.log({ stage: 'detail-focus', focus: this.focusCount });
  }

  presented() {
    if (this.presentedFocus === this.focusCount) return;
    this.presentedFocus = this.focusCount;
    this.log({ stage: 'detail-presented', focus: this.focusCount, focusMs: Math.round(performance.now() - this.focusedAt) });
  }

  begin(stage: Span) {
    const started = performance.now();
    const count = (this.counts.get(stage) ?? 0) + 1;
    this.counts.set(stage, count);
    this.log({ stage, phase: 'start', count });
    return () => this.log({ stage, phase: 'end', count, durationMs: Math.round(performance.now() - started) });
  }

  ready(panel: CrewOpenPanel) {
    if (!this.panels.has(panel)) this.log({ panel, stage: 'panel-ready' });
    this.panels.add(panel);
    this.checkPanels();
  }

  expectPanels(panels: readonly CrewOpenPanel[]) {
    this.expectedPanels ??= panels;
    this.checkPanels();
  }

  private checkPanels() {
    if (this.expectedPanels?.every(panel => this.panels.has(panel))) this.mark('full-panels-ready');
  }
}
