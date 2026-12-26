import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as ts from 'typescript';
import { pieceOutline } from 'rejiggie-client/tabletop/cut/outline.m';
import { ReaggieSet } from '../../app/transport/frames.s';
import { ReaggieCutRules, reaggieCuts } from '../../app/cut/lattice.m';

const reaggieFrontend = join(__dirname, '../../../node_modules/reaggie/src');

const hasReaggieClone = existsSync(join(reaggieFrontend, 'room/generatePieceShape.ts'));

const stubs: Record<string, unknown> = {
  earcut: () => [],
  svelte: { getContext: () => undefined, setContext: () => undefined },
};

function loadReaggie(relativePath: string): Record<string, unknown> {
  const source = readFileSync(join(reaggieFrontend, relativePath), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} as Record<string, unknown> };
  const require = (name: string) => {
    if (name in stubs) return stubs[name];

    throw new Error(`no stub for ${name}`);
  };

  new Function('exports', 'require', 'module', outputText)(module.exports, require, module);

  return module.exports;
}

type Command = (string | number)[];

interface Case {
  name: string;
  rules: ReaggieCutRules;
  sets: { cols: number; rows: number; width: number; height: number; seed?: number }[];
}

const base: ReaggieCutRules = {
  seed: 5207,
  tabSize: 0.1,
  jitter: 0.04,
  cornerJitter: 0.008,
  fakeEdge: false,
  zigzag: false,
  noEdge: false,
};

const cases: Case[] = [
  {
    name: 'the recorded room',
    rules: base,
    sets: [{ cols: 6, rows: 4, width: 2666.666666666667, height: 1500 }],
  },
  {
    name: 'two sets sharing the room seed',
    rules: { ...base, seed: 41, jitter: 0.15, cornerJitter: 0.15 },
    sets: [
      { cols: 5, rows: 3, width: 1000, height: 600 },
      { cols: 4, rows: 7, width: 800, height: 1400 },
    ],
  },
  {
    name: 'a set with its own seed',
    rules: { ...base, seed: 9 },
    sets: [
      { cols: 3, rows: 3, width: 300, height: 300 },
      { cols: 4, rows: 2, width: 400, height: 200, seed: 77 },
    ],
  },
  {
    name: 'no corner jitter',
    rules: { ...base, cornerJitter: 0 },
    sets: [{ cols: 4, rows: 4, width: 400, height: 400 }],
  },
  {
    name: 'corner jitter missing',
    rules: { ...base, cornerJitter: NaN },
    sets: [{ cols: 4, rows: 3, width: 400, height: 300 }],
  },
  { name: 'zigzag', rules: { ...base, zigzag: true }, sets: [{ cols: 7, rows: 5, width: 700, height: 500 }] },
  {
    name: 'fake edges',
    rules: { ...base, fakeEdge: true, cornerJitter: 0.4, seed: 123 },
    sets: [{ cols: 8, rows: 6, width: 800, height: 600 }],
  },
  {
    name: 'no edge',
    rules: { ...base, noEdge: true, seed: 3 },
    sets: [{ cols: 5, rows: 4, width: 500, height: 400 }],
  },
  {
    name: 'square pieces',
    rules: { ...base, tabSize: 0 },
    sets: [{ cols: 3, rows: 2, width: 300, height: 200 }],
  },
];

function asSets(spec: Case['sets']): ReaggieSet[] {
  return spec.map(set => ({ ...set, image: '', imageWidth: set.width, imageHeight: set.height }));
}

function portPaths(spec: Case): Command[][][] {
  const sets = asSets(spec.sets);
  const cuts = reaggieCuts(sets, spec.rules);

  return cuts.map((cut, index) => {
    const pieceWidth = sets[index].width / cut.cols;
    const pieceHeight = sets[index].height / cut.rows;
    const paths: Command[][] = [];

    for (let row = 0; row < cut.rows; row++) {
      for (let col = 0; col < cut.cols; col++) {
        const outline = pieceOutline(cut, row, col, pieceWidth, pieceHeight);
        const path: Command[] = [['M', ...outline.start]];

        for (const segment of outline.segments)
          path.push(
            segment.c1 && segment.c2
              ? ['C', ...segment.c1, ...segment.c2, ...segment.to]
              : ['L', ...segment.to],
          );

        paths.push(path);
      }
    }

    return paths;
  });
}

function reaggiePaths(spec: Case): Command[][][] {
  const shapes = loadReaggie('room/generatePieceShape.ts');
  const utils = loadReaggie('utils.ts');
  const Random = utils['Random'] as new (seed: number) => { state: number };
  const generatePieceShape = shapes['generatePieceShape'] as (...args: unknown[]) => { pieceShape: unknown };
  const drawNubPath = shapes['drawNubPath'] as (...args: unknown[]) => void;

  const random = new Random(spec.rules.seed);

  return asSets(spec.sets).map(set => {
    const random2 = new Random(set.seed === undefined ? random.state : (set.seed as number));
    const pieceWidth = set.width / set.cols;
    const pieceHeight = set.height / set.rows;
    const pieces: { puzzle: Record<string, unknown> }[] = [];
    const paths: Command[][] = [];

    for (let row = 0; row < set.rows; row++) {
      for (let col = 0; col < set.cols; col++) {
        const { pieceShape } = generatePieceShape(
          random2,
          pieces,
          col,
          row,
          set,
          pieceWidth,
          pieceHeight,
          { x: 0, y: 0 },
          spec.rules.jitter,
          spec.rules.cornerJitter,
          spec.rules.fakeEdge,
          spec.rules.zigzag,
          spec.rules.noEdge,
        );
        const p = pieceShape as Record<string, unknown>;
        const path: Command[] = [];
        const ctx = {
          moveTo: (x: number, y: number) => path.push(['M', x, y]),
          lineTo: (x: number, y: number) => path.push(['L', x, y]),
          bezierCurveTo: (a: number, b: number, c: number, d: number, x: number, y: number) =>
            path.push(['C', a, b, c, d, x, y]),
        };
        const t = spec.rules.tabSize;

        drawNubPath(ctx, 0, 0, pieceWidth, pieceHeight, true, false, p['top'], t, p['tl'], p['tr'], true);
        drawNubPath(ctx, 1, 0, pieceWidth, pieceHeight, false, false, p['right'], t, p['tr'], p['br']);
        drawNubPath(ctx, 0, 1, pieceWidth, pieceHeight, true, true, p['bottom'], t, p['bl'], p['br']);
        drawNubPath(ctx, 0, 0, pieceWidth, pieceHeight, false, true, p['left'], t, p['tl'], p['bl']);

        pieces.push({ puzzle: p });
        paths.push(path);
      }
    }

    random.state = random2.state;

    return paths;
  });
}

function expectSamePaths(actual: Command[][][], expected: Command[][][]) {
  expect(actual.length).toBe(expected.length);

  let worst = 0;

  actual.forEach((set, s) => {
    expect(set.length).toBe(expected[s].length);

    set.forEach((path, p) => {
      expect(path.map(command => command[0]).join('')).toBe(
        expected[s][p].map(command => command[0]).join(''),
      );

      path.forEach((command, c) =>
        command.slice(1).forEach((value, v) => {
          worst = Math.max(worst, Math.abs((value as number) - (expected[s][p][c][v + 1] as number)));
        }),
      );
    });
  });

  expect(worst).toBeLessThan(1e-9);
}

describe('Reaggie lattice cut', () => {
  it('matches the outlines recorded from Reaggie code', () => {
    const golden = JSON.parse(readFileSync(join(__dirname, '../fixtures/lattice-golden.json'), 'utf8')) as {
      cases: string[];
      paths: Command[][][][];
    };

    golden.cases.forEach((name, index) => {
      const spec = cases.find(candidate => candidate.name === name)!;

      expectSamePaths(portPaths(spec), golden.paths[index]);
    });
  });

  (hasReaggieClone ? describe : describe.skip)('against the Reaggie clone', () => {
    it.each(cases.map(spec => [spec.name, spec] as const))('%s', (_name, spec) => {
      expectSamePaths(portPaths(spec), reaggiePaths(spec));
    });

    (process.env['REAGGIE_GOLDEN'] === 'write' ? it : it.skip)('writes the golden file', () => {
      const names = ['the recorded room'];
      const paths = names.map(name => reaggiePaths(cases.find(spec => spec.name === name)!));

      writeFileSync(
        join(__dirname, '../fixtures/lattice-golden.json'),
        JSON.stringify({ cases: names, paths }) + '\n',
      );
    });
  });
});
