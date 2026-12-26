interface Entry {
  id: number | string;
  inside: Entry[] | Leaf;
}

interface Leaf {
  bytes: Buffer;
  codePage: number;
}

export interface Looks {
  name: string;
  maker: string;
  version: string;
  file: string;
  icon: Buffer;
}

const kinds = { icon: 3, icons: 14, version: 16 };
const english = 1033;
const withoutConsole = 2;

/** The same program under its own name and icon, that opens no console and no longer says it is signed by its maker. */
export function dressed(program: Buffer, looks: Looks): Buffer {
  const signature = program.readUInt32LE(0x3c);
  const optional = signature + 24;
  const directories = optional + 112;
  const signedAt = program.readUInt32LE(directories + 4 * 8);
  const made = Buffer.from(signedAt ? program.subarray(0, signedAt) : program);
  const section = sectionOf(made, optional + made.readUInt16LE(signature + 20), signature);
  const resources = made.subarray(section.at, section.at + section.size);
  const kept = entriesIn(resources, 0, section.address).filter(
    ({ id }) => !Object.values(kinds).includes(id as number),
  );
  const packed = packedTree([...kept, ...iconEntries(looks.icon), versionEntry(looks)], section.address);

  if (packed.length > section.size)
    throw new Error(`The icon is ${packed.length - section.size} bytes too large.`);

  resources.fill(0);
  packed.copy(resources);
  made.writeUInt32LE(packed.length, directories + 2 * 8 + 4);
  made.fill(0, directories + 4 * 8, directories + 5 * 8);
  made.writeUInt32LE(0, optional + 64);
  made.writeUInt16LE(withoutConsole, optional + 68);

  return made;
}

function sectionOf(program: Buffer, table: number, signature: number) {
  for (let at = 0; at < program.readUInt16LE(signature + 6); at++) {
    const header = table + at * 40;

    if (program.toString('latin1', header, header + 8).startsWith('.rsrc'))
      return {
        address: program.readUInt32LE(header + 12),
        size: program.readUInt32LE(header + 16),
        at: program.readUInt32LE(header + 20),
      };
  }

  throw new Error('This program holds no icon to replace.');
}

function entriesIn(from: Buffer, at: number, address: number): Entry[] {
  const count = from.readUInt16LE(at + 12) + from.readUInt16LE(at + 14);

  return Array.from({ length: count }, (_, nth) => {
    const name = from.readUInt32LE(at + 16 + nth * 8);
    const place = from.readUInt32LE(at + 20 + nth * 8);
    const id = name >>> 31 ? textAt(from, name & 0x7fffffff) : name;

    if (place >>> 31) return { id, inside: entriesIn(from, place & 0x7fffffff, address) };

    const start = from.readUInt32LE(place) - address;

    return {
      id,
      inside: {
        bytes: Buffer.from(from.subarray(start, start + from.readUInt32LE(place + 4))),
        codePage: from.readUInt32LE(place + 8),
      },
    };
  });
}

function textAt(from: Buffer, at: number): string {
  return from.toString('utf16le', at + 2, at + 2 + from.readUInt16LE(at) * 2);
}

/** Directories first, then names, then what they lead to; Windows wants names before numbers, each in order. */
export function packedTree(tree: Entry[], address: number): Buffer {
  const directories: Buffer[] = [];
  const names: Buffer[] = [];
  const leaves: { entry: Buffer; at: number; leaf: Leaf }[] = [];
  const sizeOf = (entries: Entry[]): number =>
    entries.reduce(
      (sum, { inside }) => sum + (Array.isArray(inside) ? sizeOf(inside) : 16),
      16 + entries.length * 8,
    );
  const namesAt = sizeOf(tree);
  let next = 0;
  let nameAt = namesAt;

  const place = (size: number): Buffer => {
    const part = Buffer.alloc(size);

    directories.push(part);
    next += size;

    return part;
  };
  const write = (entries: Entry[]): number => {
    const sorted = entries.toSorted((one, other) =>
      typeof one.id === typeof other.id ? (one.id < other.id ? -1 : 1) : typeof one.id === 'string' ? -1 : 1,
    );
    const at = next;
    const directory = place(16 + sorted.length * 8);

    directory.writeUInt16LE(sorted.filter(({ id }) => typeof id === 'string').length, 12);
    directory.writeUInt16LE(sorted.filter(({ id }) => typeof id === 'number').length, 14);

    for (const [nth, { id, inside }] of sorted.entries()) {
      if (typeof id === 'number') directory.writeUInt32LE(id, 16 + nth * 8);
      else {
        const text = Buffer.alloc(2 + id.length * 2);

        text.writeUInt16LE(id.length);
        text.write(id, 2, 'utf16le');
        names.push(text);
        directory.writeUInt32LE((nameAt | 0x80000000) >>> 0, 16 + nth * 8);
        nameAt += text.length;
      }

      if (Array.isArray(inside)) directory.writeUInt32LE((write(inside) | 0x80000000) >>> 0, 20 + nth * 8);
      else {
        directory.writeUInt32LE(next, 20 + nth * 8);
        leaves.push({ at: next, entry: place(16), leaf: inside });
      }
    }

    return at;
  };

  write(tree);

  const bodies: Buffer[] = [];
  let bodyAt = nameAt + (-nameAt & 7);

  bodies.push(Buffer.alloc(bodyAt - nameAt));

  for (const { entry, leaf } of leaves) {
    entry.writeUInt32LE(address + bodyAt, 0);
    entry.writeUInt32LE(leaf.bytes.length, 4);
    entry.writeUInt32LE(leaf.codePage, 8);

    const padded = Buffer.concat([leaf.bytes, Buffer.alloc(-leaf.bytes.length & 7)]);

    bodies.push(padded);
    bodyAt += padded.length;
  }

  return Buffer.concat([...directories, ...names, ...bodies]);
}

function resource(id: number, bytes: Buffer): Entry {
  return { id, inside: [{ id: english, inside: { bytes, codePage: 0 } }] };
}

/** In a program each picture of an icon stands by itself, and the list names it by number instead of place. */
function iconEntries(icon: Buffer): Entry[] {
  const count = icon.readUInt16LE(4);
  const list = Buffer.alloc(6 + count * 14);
  const pictures: Entry[] = [];

  icon.copy(list, 0, 0, 6);

  for (let nth = 0; nth < count; nth++) {
    const from = 6 + nth * 16;
    const at = icon.readUInt32LE(from + 12);

    icon.copy(list, 6 + nth * 14, from, from + 12);
    list.writeUInt16LE(nth + 1, 6 + nth * 14 + 12);
    pictures.push(resource(nth + 1, icon.subarray(at, at + icon.readUInt32LE(from + 8))));
  }

  return [
    { id: kinds.icon, inside: pictures },
    { id: kinds.icons, inside: [resource(1, list)] },
  ];
}

function versionEntry({ name, maker, version, file }: Looks): Entry {
  const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number);
  const numbers = Buffer.alloc(52);

  numbers.writeUInt32LE(0xfeef04bd, 0);
  numbers.writeUInt32LE(0x10000, 4);
  for (const at of [8, 16]) {
    numbers.writeUInt32LE(((major << 16) | minor) >>> 0, at);
    numbers.writeUInt32LE((patch << 16) >>> 0, at + 4);
  }
  numbers.writeUInt32LE(0x3f, 24);
  numbers.writeUInt32LE(0x40004, 32);
  numbers.writeUInt32LE(1, 36);

  const strings = Object.entries({
    CompanyName: maker,
    FileDescription: name,
    FileVersion: version,
    InternalName: file,
    OriginalFilename: file,
    ProductName: name,
    ProductVersion: version,
  }).map(([key, value]) => block(key, value, []));
  const translation = Buffer.from([0x09, 0x04, 0xb0, 0x04]);
  const bytes = block('VS_VERSION_INFO', numbers, [
    block('StringFileInfo', '', [block('040904b0', '', strings)]),
    block('VarFileInfo', '', [block('Translation', translation, [])]),
  ]);

  return { id: kinds.version, inside: [resource(1, bytes)] };
}

function block(key: string, value: string | Buffer, children: Buffer[]): Buffer {
  const isText = typeof value === 'string';
  const body = isText ? (value ? Buffer.from(`${value}\0`, 'utf16le') : Buffer.alloc(0)) : value;
  const head = Buffer.concat([Buffer.alloc(6), Buffer.from(`${key}\0`, 'utf16le')]);
  const whole = [padded(head), body, ...children].reduce((made, part) => Buffer.concat([padded(made), part]));

  whole.writeUInt16LE(whole.length, 0);
  whole.writeUInt16LE(isText ? body.length / 2 : body.length, 2);
  whole.writeUInt16LE(isText ? 1 : 0, 4);

  return whole;
}

function padded(part: Buffer): Buffer {
  return Buffer.concat([part, Buffer.alloc(-part.length & 3)]);
}
