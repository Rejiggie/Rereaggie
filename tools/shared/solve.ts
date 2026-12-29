import { setTimeout as sleep } from 'node:timers/promises';
import { Onlooker } from './onlooker.ts';

const names = ['Vesper', 'Vesper', 'Kestrel', 'Vesper', 'Kestrel', 'Wren'];

/** The server ends a room only when players join its last pieces, and only then does the end card show. */
export async function solve(server: URL, room: string): Promise<void> {
  const players = [...new Set(names)].map(
    (name, at) => [name, new Onlooker(server, room, name, `10.79.2.${at + 1}`)] as const,
  );

  for (const [, player] of players) await player.enter();

  const hands = new Map(players);
  const { room: table, lumps } = players[0][1].told;
  const { cols, rows, width, height } = table!.sets[0];
  const cell = { x: width / cols, y: height / rows };
  const corner = { x: (table!.boardWidth - width) / 2, y: (table!.boardHeight - height) / 2 };
  const idOf = (piece: number) => lumps.find(({ pieces }) => pieces.includes(piece))!.id;
  let whole = idOf(0);

  for (let piece = 0; piece < cols * rows; piece++) {
    const id = idOf(piece);
    const [col, row] = [piece % cols, Math.floor(piece / cols)];
    const spot = { id, x: corner.x + (col + 0.5) * cell.x, y: corner.y + (row + 0.5) * cell.y };
    const hand = hands.get(names[piece % names.length])!;

    hand.place('pick', [spot]);
    hand.place('drop', [spot]);

    if (piece) {
      const [kept, merged] = [Math.max(whole, id), Math.min(whole, id)];

      hand.join(kept, merged, {
        x: corner.x + (Math.min(piece + 1, cols) * cell.x) / 2,
        y: corner.y + ((row + 1) * cell.y) / 2,
      });
      whole = kept;
    }

    await sleep(150);
  }

  await sleep(1000);

  for (const [, player] of players) player.leave();
}
