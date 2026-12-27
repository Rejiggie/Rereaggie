import { createSeededRandom } from 'rejiggie-client/shared/helpers';
import { newReaggieRoom, fieldsOf, NewReaggieRoom, StagedReaggie } from '../../app/making.m';
import {
  Opcode,
  encodeFlips,
  encodeGroupIds,
  encodeJoin,
  encodeMerge,
  encodePlacements,
  encodeTurns,
  readFlips,
  readMessage,
  readPlacements,
} from '../../app/transport/codec.m';
import { ReaggieRoom } from '../../app/transport/frames.s';
import { ReaggieReplica, isHidden } from '../../app/transport/replica.m';
import { SoloAnswer, SoloTable } from '../../app/solo/solo-table.m';
import { fileOf, readFile } from 'rejiggie-client/solo/solo-file';
import { isSolo, soloId } from 'rejiggie-client/solo/solo.m';
import { soloRoomFrom } from '../../app/solo/solo-check.m';
import { listingOf, soloRoomOf } from '../../app/solo/solo.m';
import { laid } from '../laid';
import { SoloRoom } from '../../app/solo/solo.s';

const staged: StagedReaggie = {
  picture: 'front',
  width: 600,
  height: 400,
  pieceTarget: 6,
  pieceAspect: 1,
} as StagedReaggie;

const own = { id: 'solo~2', madeAt: 9 };
const kind = { fileTypes: /^image\/png$/, readRoom: soloRoomFrom };

const hello = encodeJoin('solo~1', { name: 'Juno', color: '#112233' } as never);

function made(
  part: Partial<NewReaggieRoom> = {},
  puzzles = [staged],
  bent = (fields: Record<string, string>) => fields,
) {
  const seeded = createSeededRandom(7);
  const random = () => seeded(0, 1);
  const room = { ...newReaggieRoom(), name: 'Vesper', ...part };
  const fields = bent(fieldsOf(room, [laid(3, 2, staged)], puzzles, random));

  return soloRoomOf(
    fields,
    { id: 'solo~1', madeAt: 5, pictures: puzzles.map((_, at) => `solo-1-${at}.png`) },
    random,
  );
}

const typesOf = (answers: readonly SoloAnswer[]) =>
  answers.map(answer => (answer instanceof ArrayBuffer ? readMessage(answer).type : answer.type));

function enter(room: SoloRoom) {
  const table = new SoloTable(room);
  const answers = table.hear(hello, 0);
  const replica = new ReaggieReplica();
  const told = answers.find(
    answer => !(answer instanceof ArrayBuffer) && answer.type === 'room',
  ) as unknown as {
    room: ReaggieRoom;
  };

  replica.adopt(JSON.parse(JSON.stringify(told.room)) as ReaggieRoom);

  return { table, answers, replica };
}

describe('a room without a server', () => {
  it('has a name of its own that no other room is taken for', () => {
    expect(isSolo(soloId())).toBe(true);
    expect(isSolo('planet')).toBe(false);
  });

  it('lets its player in as a server would', () => {
    const { table, answers, replica } = enter(made());

    expect(typesOf(answers)).toEqual(['me', 'users', 'room', 'ready']);
    expect(replica.problem).toBeUndefined();
    expect(replica.groups()).toHaveLength(6);
    expect(typesOf(table.hear(hello, 1))).toEqual(['users']);
  });

  it('lays every piece within the table', () => {
    const { boardWidth, boardHeight, groups } = made({ choices: { rotation: true } }).facts;

    for (const { x, y } of groups) {
      expect(x).toBeGreaterThan(400);
      expect(y).toBeGreaterThan(400);
      expect(x).toBeLessThan(boardWidth - 400);
      expect(y).toBeLessThan(boardHeight - 400);
    }
  });

  it('is solved once every piece is joined, and tells when it began and ended', () => {
    const { table, replica } = enter(made());
    const told: string[] = [];

    for (let index = 1; index < 6; index++) {
      const kept = replica.groupAt(0, 0)!;
      const merged = replica.groupAt(0, index)!;
      const merge = { kept: kept.id, merged: merged.id, x: 900, y: 900 };

      told.push(...typesOf(table.hear(encodeMerge(1, merge), 100 + index)));
      replica.merge(merge.kept, merge.merged, merge.x, merge.y);
    }

    expect(told).toEqual(['update', 'update']);
    expect(table.room.facts).toMatchObject({ startTime: 101, endTime: 105 });
    expect(table.room.facts.groups).toHaveLength(1);
    expect(table.room.facts.groups[0].id).toBe(replica.groupAt(0, 0)?.id);
    expect(listingOf(table.room)).toMatchObject({ name: 'Vesper', pieces: 6, percent: 100 });
    expect(table.isSolved(0)).toBe(true);
  });

  it('keeps where a piece lies, how it is turned and whether it is locked, and puts strays back on the table', () => {
    const { table } = enter(made({ choices: { rotation: true } }));

    expect(typesOf(table.hear(encodePlacements(Opcode.Drop, 1, [{ id: 2, x: 700, y: 800 }]), 3))).toEqual([
      'update',
    ]);
    table.hear(encodeTurns(1, [{ id: 2, rot: 3 }]), 4);
    expect(typesOf(table.hear(encodeGroupIds(Opcode.Lock, 1, [2]), 5))).toEqual(['0x08']);
    expect(table.room.facts.groups.find(({ id }) => id === 2)).toMatchObject({
      x: 700,
      y: 800,
      rot: 3,
      locked: true,
    });

    expect(table.hear(encodePlacements(Opcode.Drop, 1, [{ id: 3, x: -50, y: 800 }]), 6)).toEqual([
      { type: 'position_correction', groups: [{ id: 3, x: 0, y: 800 }] },
    ]);
  });

  it('turns a two-sided puzzle over whole when its pieces flip together', () => {
    const back = { ...staged, picture: 'back', pieceTarget: 0 };
    const flips = { ...newReaggieRoom().flips, linked: true };
    const room = made({ choices: { flipping: true }, flips }, [staged, back]);
    const { table } = enter(room);

    expect(room.facts.sets[0]).toMatchObject({ image: 'solo-1-0.png', image2: 'solo-1-1.png', linked: true });

    const [answer] = table.hear(encodeFlips(1, [{ id: 0, f: true }]), 1);

    expect(readFlips(new DataView(answer as ArrayBuffer)).map(({ f }) => f)).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(table.room.facts.groups.every(({ f }) => f)).toBe(true);
  });

  it('turns it over as jiggie.fun does: a block about its middle, what lies together about its own', () => {
    const back = { ...staged, picture: 'back', pieceTarget: 0 };
    const flips = { ...newReaggieRoom().flips, linked: true };
    const room = made({ choices: { flipping: true }, flips }, [staged, back]);

    Object.assign(room.facts, { boardWidth: 8000, boardHeight: 6000 });

    const { table } = enter(room);
    const lying = [
      { id: 0, x: 1000, y: 1000 },
      { id: 1, x: 4000, y: 1000 },
      { id: 2, x: 1000, y: 3000 },
      { id: 3, x: 2300, y: 3000 },
      { id: 4, x: 6000, y: 3000 },
      { id: 5, x: 6000, y: 5000 },
    ];

    table.hear(encodePlacements(Opcode.Drop, 1, lying), 1);
    table.hear(
      encodeFlips(
        1,
        [0, 1].map(id => ({ id, f: true, asOne: true })),
      ),
      2,
    );

    const places = new Map(table.room.facts.groups.map(({ id, x, y }) => [id, [x, y]]));

    expect(lying.map(({ id }) => places.get(id))).toEqual([
      [4000, 1000],
      [1000, 1000],
      [2300, 3000],
      [1000, 3000],
      [6000, 3000],
      [6000, 5000],
    ]);
  });

  it('brings held back pieces once nothing beside the joined ones is left', () => {
    const room = made({}, [staged], fields => ({ ...fields, censor: '[5]' }));
    const { table } = enter(room);
    const lies = () => table.room.facts.groups.find(({ indices }) => indices.includes(5))!;

    expect(isHidden(lies())).toBe(true);

    let told: SoloAnswer[] = [];

    for (const merged of [1, 2, 3, 4]) {
      const kept = table.room.facts.groups.find(({ indices }) => indices.includes(0))!;

      expect(isHidden(lies())).toBe(true);
      told = table.hear(encodeMerge(1, { kept: kept.id, merged, x: 900, y: 900 }), 1);
    }

    expect(isHidden(lies())).toBe(false);
    expect(readPlacements(new DataView(told.at(-1) as ArrayBuffer)).map(({ id }) => id)).toEqual([5]);
  });

  it('brings the pieces of a part once the part before it is joined', () => {
    const room = made({}, [staged], fields => {
      const [layout] = JSON.parse(fields['layouts']) as [{ bags: object[] }];
      const bag = (id: number, pieces: number[], more = {}) => ({
        id,
        name: '',
        color: '',
        pieces,
        presolved: false,
        ...more,
      });

      return {
        ...fields,
        layouts: JSON.stringify([
          { ...layout, bags: [bag(0, [0, 1]), bag(1, [2, 3, 4, 5], { hiddenUntil: 0, presolved: true })] },
        ]),
      };
    });
    const { table } = enter(room);

    expect(table.room.facts.groups).toHaveLength(3);
    expect(table.room.facts.groups.filter(isHidden)).toHaveLength(1);

    table.hear(encodeMerge(1, { kept: 0, merged: 1, x: 900, y: 900 }), 1);

    expect(table.room.facts.groups.filter(isHidden)).toHaveLength(0);
  });

  it('keeps notes', () => {
    const { table } = enter(made());
    const say = (message: string) => table.hear(JSON.stringify({ type: 'chat', message }), 1);

    expect(say('/addnote 1 2 30 40 sky;#ff0000;center;2')).toMatchObject([
      { type: 'notes', notes: [{ id: 0, text: 'sky' }] },
    ]);
    expect(say('hello')).toEqual([]);
    expect(typesOf(new SoloTable(table.room).hear(hello, 0))).toContain('notes');
    expect(say('/delnote 0')).toEqual([{ type: 'notes', notes: [] }]);

    say('/addnote 1 2 30 40 sky;#ff0000;center;2');
    say('/addnote 1 2 30 40 sea;#ff0000;center;2');
    expect(say('/clearallnotes')).toEqual([{ type: 'notes', notes: [] }]);
    expect(table.room.notes).toEqual([]);
  });

  it('goes to a file and comes back the same, beside the one it came from', async () => {
    const room = made({ choices: { rotation: true } });
    const picture = new Blob(['picture'], { type: 'image/png' });
    const back = await readFile(fileOf(room, [picture]), own, kind);

    expect(back?.room).toMatchObject({ id: 'solo~2', madeAt: 9, pictures: ['solo-2-0.png'] });
    expect(back?.room.facts.groups).toHaveLength(6);
    expect(back?.room.facts.sets[0].image).toBe('solo-2-0.png');
    expect(await back?.files[0].file.text()).toBe('picture');
  });

  it('refuses a file that holds no room, or one that lacks pieces', async () => {
    const room = made();
    const picture = new Blob(['picture'], { type: 'image/png' });
    const short = { ...room, facts: { ...room.facts, groups: room.facts.groups.slice(1) } };
    const page = new Blob(['<p>'], { type: 'text/html' });

    expect(await readFile(new Blob(['something else']), own, kind)).toBeUndefined();
    expect(await readFile(fileOf(short, [picture]), own, kind)).toBeUndefined();
    expect(await readFile(fileOf(room, [page]), own, kind)).toBeUndefined();
  });
});
