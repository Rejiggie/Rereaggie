import { comicsFrom, ownPageOf } from '../../app/comics/comics.m';

describe('the comics their server tells', () => {
  const urlOf = (path: string) => `http://here/${path}`;

  it('have a picture on that server and a text, the oldest first where they tell the newest first', () => {
    expect(
      comicsFrom(
        [{ filepath: '/b2-c.webp', description: 'Second <b>one</b>' }, { filepath: '/1.png.webp' }],
        urlOf,
      ),
    ).toEqual([
      { picture: 'http://here/assets/comics/1.png.webp', description: '', ownPage: 0 },
      { picture: 'http://here/assets/comics/b2-c.webp', description: 'Second <b>one</b>' },
    ]);
  });

  it('are none where the answer is something else', () => {
    expect(comicsFrom([null, {}, { filepath: '/../secret.webp' }, { filepath: 4 }], urlOf)).toEqual([]);
    expect(comicsFrom({ error: 'no' }, urlOf)).toEqual([]);
  });

  it('are known as ours by the name of their file, the first 24 by number and the later ones by name', () => {
    expect(ownPageOf('/24.png.webp')).toBe(23);
    expect(ownPageOf('/7ab0bdcc-f59c-4398-b204-ca7a6288d3b7.webp')).toBe(24);
    expect(ownPageOf('/b15452cd-cc1c-4d3f-8e53-ecc6c51171c4.webp')).toBe(34);
    expect(ownPageOf('/25.png.webp')).toBeUndefined();
    expect(ownPageOf('/00000000-0000-0000-0000-000000000000.webp')).toBeUndefined();
  });
});
