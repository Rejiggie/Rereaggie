import { roomLinkOf } from '../../app/room/room-link.m';

describe('the link to a room', () => {
  it('opens the page where it is, wherever that is', () => {
    for (const page of [
      'https://jiggie.fun/rereaggie/',
      'https://puzzles.test/',
      'https://192.168.1.20:4304/rereaggie/',
    ])
      expect(roomLinkOf('tea', page, true)).toBe(`${page}#/tea`);
  });

  it('leads to jiggie.fun from the program and the add-on, which nobody else can open', () => {
    for (const page of ['http://localhost:23544/rereaggie/', 'chrome-extension://abcdef/rereaggie/'])
      expect(roomLinkOf('tea', page, true)).toBe('https://jiggie.fun/tea');
  });

  it('stays on this computer beside a server on it', () => {
    const page = 'http://localhost:23545/rereaggie/';

    expect(roomLinkOf('tea', page, false)).toBe(`${page}#/tea`);
  });

  it('keeps a name with spaces and signs whole', () => {
    expect(roomLinkOf('juno & amber', 'https://puzzles.test/', false)).toBe(
      'https://puzzles.test/#/juno%20%26%20amber',
    );
  });
});
