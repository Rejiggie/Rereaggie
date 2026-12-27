import {
  CentersCall,
  RunsScripts,
  ScriptAnswer,
  SpreadAnswer,
  SpreadCall,
} from 'rejiggie-client/scripts/script.s';
import { ScriptKind, workerSource } from 'rejiggie-client/scripts/worker-source.m';
import { CutPoint as Point } from 'rejiggie-client/tabletop/cut/cut.m';

interface FakeSelf {
  onmessage?: (event: { data: unknown }) => void;
  postMessage: (answers: unknown[]) => void;
}

export const linesAbove = 2;

export function answersOf(kind: ScriptKind, code: string, calls: readonly unknown[]): unknown[] {
  let told: unknown[] = [];
  const self: FakeSelf = { postMessage: answers => (told = answers) };
  const maths: Math = Object.create(Math) as Math;

  const work = new Function('self', 'Math', workerSource(kind, code)) as (
    self: FakeSelf,
    maths: Math,
  ) => void;

  work(self, maths);
  self.onmessage!({ data: calls });

  return told;
}

export function lineIn(error: Error): number {
  return Number(/<anonymous>:(\d+):\d+\)/.exec(error.stack ?? '')?.[1]) - linesAbove;
}

export function fakeRunner(): RunsScripts {
  return {
    spread: (code: string, calls: readonly SpreadCall[]) => {
      const answers = answersOf('spread', code, calls) as SpreadAnswer[];

      return Promise.resolve<ScriptAnswer<SpreadAnswer>>({ answers });
    },
    centers: (code: string, calls: readonly CentersCall[]) => {
      const answers = (answersOf('generateSites', code, calls) as Float64Array[]).map(sites =>
        Array.from({ length: sites.length / 2 }, (_, at): Point => [sites[at * 2], sites[at * 2 + 1]]),
      );

      return Promise.resolve<ScriptAnswer<Point[]>>({ answers });
    },
  };
}
