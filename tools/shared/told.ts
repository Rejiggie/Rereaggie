export interface Lump {
  id: number;
  set: number;
  x: number;
  y: number;
  rot: number;
  flipped: boolean;
  locked: boolean;
  pieces: number[];
}

export interface RoomTold {
  boardWidth: number;
  boardHeight: number;
  rotation?: boolean;
  sets: { cols: number; rows: number; width: number; height: number }[];
}

export type Marking = 'select' | 'deselect' | 'release';

export interface Doing {
  at: number;
  kind: 'pick' | 'move' | 'drop' | 'merge' | 'turn' | 'flip' | 'lock' | 'unlock' | Marking;
  name: string;
  /** Any piece of the lump, as `set:index`: numbers of lumps change when they join. */
  piece: string;
  x: number;
  y: number;
  rot: number;
}

const placing = { 0x01: 'pick', 0x02: 'move', 0x03: 'drop' } as const;
const marking = { 0x04: 'select', 0x05: 'deselect', 0x0a: 'release' } as const;

/** What one connection was told, read without the page's own code, so that a fault there shows. */
export class Told {
  room?: RoomTold;
  me = -1;
  isReady = false;
  isMissing = false;
  syncs = 0;
  readonly users = new Map<number, string>();
  readonly chat = new Map<number, string>();
  readonly unknown = new Set<number>();
  onDoing?: (doing: Doing) => void;
  onMarking?: (doing: Doing) => void;

  private readonly _lumps = new Map<number, Lump>();

  get lumps(): Lump[] {
    return [...new Set(this._lumps.values())];
  }

  lumpOf(id: number): Lump | undefined {
    return this._lumps.get(id);
  }

  read(data: string | Buffer) {
    if (typeof data === 'string') this.readText(data);
    else if (data.length) this.readBinary(data);
  }

  private readText(data: string) {
    const text = JSON.parse(data) as Record<string, unknown>;

    if (text['type'] === 'me') this.me = Number(text['id']);
    else if (text['type'] === 'ready') this.isReady = true;
    else if (text['type'] === 'noroom') this.isMissing = true;
    else if (text['type'] === 'chat') this.chat.set(Number(text['mid']), String(text['message']));
    else if (text['type'] === 'users') {
      this.users.clear();

      for (const { id, name } of text['users'] as { id: number; name: string }[]) this.users.set(id, name);
    }
  }

  private readBinary(data: Buffer) {
    const opcode = data[0];

    if (opcode === 0x70) return this.sync(data);

    const user = data.length >= 3 ? data.readUInt16LE(1) : 0;
    const each = (size: number, read: (at: number) => void) => {
      for (let at = 3; at + size <= data.length; at += size) read(at);
    };
    const known = (at: number) => {
      const lump = this._lumps.get(data.readUInt16LE(at));

      if (!lump) this.unknown.add(data.readUInt16LE(at));

      return lump;
    };
    const doing = (kind: Doing['kind'], { set, pieces, x, y, rot }: Lump): Doing => ({
      at: Date.now(),
      kind,
      name: this.users.get(user) ?? '',
      piece: `${set}:${pieces[0]}`,
      x,
      y,
      rot,
    });
    const tell = (kind: Doing['kind'], lump: Lump) => this.onDoing?.(doing(kind, lump));

    if (opcode === 0x01 || opcode === 0x02 || opcode === 0x03)
      each(10, at => {
        const lump = known(at);

        if (!lump) return;

        lump.x = data.readFloatLE(at + 2);
        lump.y = data.readFloatLE(at + 6);
        tell(placing[opcode], lump);
      });
    else if (opcode === 0x06) {
      const [kept, merged] = [known(3), known(5)];

      if (!kept || !merged) return;

      this.join(kept, merged, data.readFloatLE(7), data.readFloatLE(11));
      tell('merge', kept);
    } else if (opcode === 0x04 || opcode === 0x05 || opcode === 0x0a)
      each(2, at => {
        const lump = known(at);

        if (lump) this.onMarking?.(doing(marking[opcode], lump));
      });
    else if (opcode === 0x07)
      each(3, at => {
        const lump = known(at);

        if (!lump) return;

        lump.rot = data[at + 2] & 3;
        tell('turn', lump);
      });
    else if (opcode === 0x08 || opcode === 0x09)
      each(2, at => {
        const lump = known(at);

        if (!lump) return;

        lump.locked = opcode === 0x08;
        tell(lump.locked ? 'lock' : 'unlock', lump);
      });
    else if (opcode === 0x0f)
      each(11, at => {
        const lump = known(at);

        if (!lump) return;

        const isFlipped = (data[at + 2] & 1) === 1;

        if (isFlipped !== lump.flipped) lump.rot = this.room?.rotation ? (4 - lump.rot) % 4 : 0;

        lump.flipped = isFlipped;
        lump.x = data.readFloatLE(at + 3);
        lump.y = data.readFloatLE(at + 7);
        tell('flip', lump);
      });
  }

  private join(kept: Lump, merged: Lump, x: number, y: number) {
    if (kept !== merged) {
      for (const [id, lump] of this._lumps) if (lump === merged) this._lumps.set(id, kept);

      kept.id = Math.max(kept.id, merged.id);
      kept.pieces.push(...merged.pieces);
      kept.locked ||= merged.locked;
    }

    kept.x = x;
    kept.y = y;
  }

  private sync(data: Buffer) {
    const length = data.readUInt32LE(1);
    const room = JSON.parse(data.toString('utf8', 5, 5 + length)) as RoomTold & {
      ext?: { rotting?: boolean };
    };
    let at = 5 + length;
    const number = () => data.readUInt16LE((at += 2) - 2);

    this.room = room;
    this.syncs++;
    this._lumps.clear();

    for (let left = number(); left > 0; left--) {
      const id = number();
      const status = number();
      const [x, y] = [data.readFloatLE(at), data.readFloatLE(at + 4)];

      at += 8;

      const [idCount, pieceCount] = [number(), number()];

      if (room.ext?.rotting) at += 8;
      if (status & 16) at += 2;

      const ids = Array.from({ length: idCount }, number);
      const lump: Lump = {
        id,
        set: status >> 8,
        x,
        y,
        rot: status & 3,
        locked: (status & 4) !== 0,
        flipped: (status & 8) !== 0,
        pieces: Array.from({ length: pieceCount }, number),
      };

      for (const own of [id, ...ids]) this._lumps.set(own, lump);
    }
  }
}

const nearness = 0.6;

export function differences(one: readonly Lump[], other: readonly Lump[]): string[] {
  const nameOf = ({ set, pieces }: Lump) => `${set}:${[...pieces].sort((a, b) => a - b).join(',')}`;
  const others = new Map(other.map(lump => [nameOf(lump), lump]));
  const found: string[] = [];

  for (const lump of one) {
    const name = nameOf(lump);
    const same = others.get(name);
    const short = name.length > 40 ? `${name.slice(0, 40)}… (${lump.pieces.length})` : name;

    others.delete(name);

    if (!same) found.push(`${short} is one lump only in the first`);
    else if (Math.abs(lump.x - same.x) > nearness || Math.abs(lump.y - same.y) > nearness)
      found.push(
        `${short} lies at ${Math.round(lump.x)},${Math.round(lump.y)} and at ${Math.round(same.x)},${Math.round(same.y)}`,
      );
    else if (lump.rot !== same.rot || lump.flipped !== same.flipped)
      found.push(`${short} is turned otherwise`);
    else if (lump.locked !== same.locked) found.push(`${short} is locked in one`);
  }

  for (const name of others.keys()) found.push(`${name.slice(0, 40)} is one lump only in the second`);

  return found.length > 6 ? [...found.slice(0, 6), `and ${found.length - 6} more`] : found;
}
