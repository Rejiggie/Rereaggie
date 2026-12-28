import { BoardFun } from 'rejiggie-client/board-fun/board-fun.s';
import { funFamily } from '../../../app/room/board-fun/fun-family';
import { mascotOpcode } from '../../../app/room/mascot.m';

describe('bugs, chuu and lick in the words of their server', () => {
  let said: string[];
  let sent: object[];
  let told: BoardFun[];
  let family: ReturnType<typeof funFamily>;

  const hears = (...bytes: (number[] | Float32Array | Int32Array)[]) =>
    family.opcodes![mascotOpcode.told]!(
      new DataView(
        new Uint8Array(bytes.flatMap(part => (Array.isArray(part) ? part : [...new Uint8Array(part.buffer)])))
          .buffer,
      ),
    );

  beforeEach(() => {
    said = [];
    sent = [];
    told = [];
    family = funFamily({
      replica: {
        toBoard: (x: number, y: number) => ({ x: x / 2, y: y / 2 }),
        toRoom: (x: number, y: number) => ({ x: x * 2, y: y * 2 }),
      },
      say: (command: string) => said.push(command),
      send: (message: object) => sent.push(message),
      tell: (_: string, fun: BoardFun) => told.push(fun),
    } as unknown as Parameters<typeof funFamily>[0]);
  });

  it('asks for bugs with their command, in whole dots of the room', () => {
    family.sends!.placeFun!({ kind: 'bugs', x: 100.3, y: 50, scale: 0.25 });

    expect(said).toEqual(['/largebug 200 100']);
    expect(sent).toEqual([]);
  });

  it('asks for a chuu with their message', () => {
    family.sends!.placeFun!({ kind: 'chuu', x: 500, y: 400, scale: 0.25 });

    expect(said).toEqual([]);
    expect(sent).toEqual([{ type: 'funny', id: expect.any(Number), x: 794, y: 650, scale: 0.5 }]);
  });

  it('tells of a swarm once for each seed, the same way on every page', () => {
    for (const seed of [987654321, -5])
      hears([0xaa, 1, 0], new Float32Array([1200, 340]), new Int32Array([seed]));

    expect(told).toEqual([
      { id: -987654322, kind: 'bugs', x: 600, y: 170, scale: 1 },
      { id: -4294967292, kind: 'bugs', x: 600, y: 170, scale: 1 },
    ]);
  });

  it('leaves a running text and a mascot to others', () => {
    hears([0xaa, 2, 0, 65, 0], new Float32Array([62.5, 20]));
    hears([0xaa, 0, 0, 1, 2, 3]);

    expect(told).toEqual([]);
  });
});
