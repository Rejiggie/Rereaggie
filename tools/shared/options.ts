import { parseArgs } from 'node:util';
import { isOnThisComputer, serverAt } from '../../program/src/address.ts';

export type Defaults = Record<string, string | number | boolean>;

type Chosen<D extends Defaults> = {
  [K in keyof D]: D[K] extends number ? number : D[K] extends boolean ? boolean : string;
} & { server: URL };

export function someOf(option: string, given: string, all: object): string[] {
  const words = given.split(',');

  if (words.some(word => !Object.hasOwn(all, word)))
    refuse(`--${option} is some of ${Object.keys(all).join(',')}`);

  return words;
}

/** Every check runs against a server on this computer only: none of them may ever load someone else's. */
export function optionsOf<D extends Defaults>(
  about: string,
  defaults: D,
  notes: Record<keyof D, string>,
): Chosen<D> {
  const all: Defaults = { server: process.env['REAGGIE_LOCAL'] ?? 'http://localhost:8080', ...defaults };
  const explained: Record<string, string> = {
    server: 'the server of the rooms, on this computer',
    ...(notes as Record<string, string>),
  };
  const { values } = parseArgs({
    allowNegative: true,
    options: {
      help: { type: 'boolean' },
      ...Object.fromEntries(
        Object.entries(all).map(([name, value]) => [
          name,
          { type: typeof value === 'boolean' ? ('boolean' as const) : ('string' as const) },
        ]),
      ),
    },
  });

  if (values.help) {
    console.log(`${about}\n`);
    for (const [name, value] of Object.entries(all))
      console.log(`  --${name.padEnd(10)} ${explained[name]}${value === false ? '' : ` (${value})`}`);
    process.exit(0);
  }

  const chosen = Object.fromEntries(
    Object.entries(all).map(([name, value]) => {
      const given = (values as Record<string, string | boolean | undefined>)[name] ?? value;

      if (typeof value !== 'number') return [name, given];
      if (!/^\d+(\.\d+)?$/.test(String(given))) refuse(`--${name} must be a number, not "${given}"`);

      return [name, Number(given)];
    }),
  );
  const server = serverAt(String(chosen['server']));

  if (!server || !isOnThisComputer(server))
    refuse('--server must be the address of a server on this computer, such as http://localhost:8080');

  return { ...chosen, server } as Chosen<D>;
}

function refuse(why: string): never {
  console.error(why);
  process.exit(2);
}
