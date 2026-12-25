import { crc32, fileNameOf, picturesOf, zipOf } from '../../../app/room/pictures/zip.m';

const bytes = (text: string) => new TextEncoder().encode(text);

describe('the pictures of a room in one file', () => {
  it('has the checksum a zip asks for', () => {
    expect(crc32(bytes('123456789'))).toBe(0xcbf43926);
  });

  it('can be read back by its list at the end', () => {
    const files = [
      { name: '1.png', bytes: bytes('first') },
      { name: '2.webm', bytes: bytes('the second') },
    ];
    const zip = Buffer.concat(zipOf(files));
    const end = zip.length - 22;

    expect(zip.readUInt32LE(end)).toBe(0x06054b50);
    expect(zip.readUInt16LE(end + 10)).toBe(2);

    let at = zip.readUInt32LE(end + 16);

    expect(at + zip.readUInt32LE(end + 12)).toBe(end);

    for (const { name, bytes: held } of files) {
      const header = zip.readUInt32LE(at + 42);
      const nameLength = zip.readUInt16LE(at + 28);
      const from = header + 30 + zip.readUInt16LE(header + 26);

      expect(zip.readUInt32LE(at)).toBe(0x02014b50);
      expect(zip.readUInt32LE(header)).toBe(0x04034b50);
      expect(zip.toString('utf8', at + 46, at + 46 + nameLength)).toBe(name);
      expect(zip.readUInt32LE(at + 16)).toBe(crc32(held));
      expect(new Uint8Array(zip.subarray(from, from + zip.readUInt32LE(at + 24)))).toEqual(held);
      at += 46 + nameLength;
    }
  });

  it('takes each picture once, fronts and backs', () => {
    expect(
      picturesOf([{ image: 'ab/x.png', image2: 'ab/y.webm' }, { image: 'ab/x.png' }, { image: 'odd' }]),
    ).toEqual([
      { image: 'ab/x.png', name: '1.png' },
      { image: 'ab/y.webm', name: '2.webm' },
      { image: 'odd', name: '3.png' },
    ]);
  });

  it('is named after the room, as far as a file can be', () => {
    expect(fileNameOf('Lake: day/night?')).toBe('Lake day night');
    expect(fileNameOf('??')).toBe('jiggie');
  });
});
