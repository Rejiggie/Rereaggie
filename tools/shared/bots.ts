import { setTimeout as sleep } from 'node:timers/promises';
import { Dice } from './dice.ts';
import { Onlooker } from './onlooker.ts';
import type { Lump } from './told.ts';

export async function busyBots(server: URL, room: string, count: number): Promise<() => Promise<void>> {
  const bots = Array.from(
    { length: count },
    (_, at) => new Onlooker(server, room, `Hazel${at + 1}`, `10.81.0.${at + 1}`),
  );
  let isOver = false;

  for (const bot of bots) await bot.enter();

  const playing = bots.map(async (bot, at) => {
    const dice = new Dice(at + 1);

    while (!isOver) {
      await sleep(dice.int(100, 600));

      const lump = dice.pick(bot.lumps);
      const { boardWidth, boardHeight } = bot.told.room!;

      if (!lump || lump.locked) continue;

      await carry(bot, lump, { x: dice.next() * boardWidth, y: dice.next() * boardHeight }, () => isOver);
    }
  });

  return async () => {
    isOver = true;
    await Promise.all(playing);
    for (const bot of bots) bot.leave();
  };
}

const stepMs = 50;

async function carry(bot: Onlooker, lump: Lump, to: { x: number; y: number }, isOver: () => boolean) {
  const from = { x: lump.x, y: lump.y };
  const steps = 50;

  bot.place('pick', [lump]);

  for (let step = 1; step <= steps && !isOver(); step++) {
    lump.x = from.x + ((to.x - from.x) * step) / steps;
    lump.y = from.y + ((to.y - from.y) * step) / steps;
    bot.place('move', [lump]);
    await sleep(stepMs);
  }

  bot.place('drop', [lump]);
}
