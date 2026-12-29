import type { CDPSession } from '@playwright/test';

/** An event of the browser's own trace; times are in microseconds. */
export interface Traced {
  name: string;
  ph: string;
  pid: number;
  tid: number;
  ts: number;
  dur?: number;
  tdur?: number;
  args?: { name?: string };
}

const kinds: Record<string, string> = {
  UpdateLayoutTree: 'style',
  Layout: 'layout',
  HitTest: 'layout',
  PrePaint: 'paint',
  Paint: 'paint',
  Layerize: 'paint',
  Commit: 'paint',
  UpdateLayer: 'paint',
  MinorGC: 'memory',
  MajorGC: 'memory',
  'V8.GC_MC_INCREMENTAL': 'memory',
  FunctionCall: 'script',
  EvaluateScript: 'script',
  EventDispatch: 'script',
  FireAnimationFrame: 'script',
  TimerFire: 'script',
  RunMicrotasks: 'script',
};

export type Costs = Record<string, number>;

export function costsOf(events: readonly Traced[]): Costs {
  const names = new Map<string, string>();
  const programs = new Map<number, string>();

  for (const { ph, name, pid, tid, args } of events) {
    if (ph !== 'M' || !args?.name) continue;
    if (name === 'thread_name') names.set(`${pid}:${tid}`, args.name);
    if (name === 'process_name') programs.set(pid, args.name);
  }

  const threads = Map.groupBy(
    events.filter(({ ph }) => ph === 'X'),
    ({ pid, tid }) => `${pid}:${tid}`,
  );
  const costs: Costs = {};
  const add = (what: string, ms: number) => (costs[what] = (costs[what] ?? 0) + ms);

  for (const [thread, all] of threads) {
    const program = programs.get(all[0].pid) ?? '';
    const name = names.get(thread) ?? '';
    const isPage = name === 'CrRendererMain';

    for (const { event, own, within } of nested(all)) {
      if (isPage) {
        const kind = kinds[event.name] ?? 'other';

        add(`page: ${kind}`, own / 1000);
        if ((kind === 'style' || event.name === 'Layout') && within.some(each => kinds[each] === 'script'))
          add('forced layouts', 1);
      } else if (!within.length) {
        const part =
          program === 'GPU Process'
            ? name === 'CrGpuMain'
              ? 'graphics: main'
              : 'graphics: rest'
            : program === 'Renderer'
              ? name === 'Compositor'
                ? 'compositor'
                : 'other threads of the page'
              : 'browser';

        add(part, spentIn(event) / 1000);
      }
    }
  }

  return costs;
}

const spentIn = ({ tdur, dur = 0 }: Traced) => tdur ?? dur;

function* nested(events: readonly Traced[]): Generator<{ event: Traced; own: number; within: string[] }> {
  const sorted = events.toSorted((one, two) => one.ts - two.ts || (two.dur ?? 0) - (one.dur ?? 0));
  const open: { event: Traced; own: number }[] = [];
  const endOf = ({ ts, dur = 0 }: Traced) => ts + dur;
  const close = () => {
    const { event, own } = open.pop()!;

    return { event, own, within: open.map(({ event: { name } }) => name) };
  };

  for (const event of sorted) {
    while (open.length && endOf(open.at(-1)!.event) <= event.ts) yield close();
    if (open.length) open.at(-1)!.own -= spentIn(event);

    open.push({ event, own: spentIn(event) });
  }

  while (open.length) yield close();
}

export async function traced(browser: CDPSession, act: () => Promise<void>): Promise<Traced[]> {
  const events: Traced[] = [];
  const hear = ({ value }: { value: object[] }) => void events.push(...(value as Traced[]));

  browser.on('Tracing.dataCollected', hear);
  await browser.send('Tracing.start', {
    transferMode: 'ReportEvents',
    traceConfig: {
      recordMode: 'recordUntilFull',
      includedCategories: ['toplevel', 'devtools.timeline', 'v8', 'gpu', 'viz', '__metadata'],
      excludedCategories: ['*'],
    },
  });
  await act();

  const isOver = new Promise(done => browser.once('Tracing.tracingComplete', done));

  await browser.send('Tracing.end');
  await isOver;
  browser.off('Tracing.dataCollected', hear);

  return events;
}
