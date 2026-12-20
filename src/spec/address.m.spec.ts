import { ReaggieAddress } from '../app/address.m';

describe('Reaggie address', () => {
  it('reaches a server on this machine', () => {
    const { socket, base } = new ReaggieAddress('http://localhost:5080/');

    expect(base).toBe('http://localhost:5080');
    expect(socket).toBe('ws://localhost:5080/ws');
    expect(new ReaggieAddress('http://127.0.0.1:5080').api('stats')).toBe('http://127.0.0.1:5080/stats');
    expect(new ReaggieAddress('http://localhost:5080').picture('40/fc/40fc.jpeg')).toBe(
      'http://localhost:5080/assets/pictures/40/fc/40fc.jpeg',
    );
  });

  it("reaches a server that the page's own host passes on, under its path and as securely as the page", () => {
    const address = new ReaggieAddress('https://10.0.0.71:4300/__reaggie', '10.0.0.71:4300');

    expect(address.socket).toBe('wss://10.0.0.71:4300/__reaggie/ws');
    expect(address.api('api/search')).toBe('https://10.0.0.71:4300/__reaggie/api/search');
    expect(address.picture('a.jpeg')).toBe('https://10.0.0.71:4300/__reaggie/assets/pictures/a.jpeg');
    expect(address.isOwnHost).toBe(true);
  });

  it.each([
    'https://jiggie.fun',
    'http://jiggie.fun',
    'https://ws.jiggie.fun/__reaggie',
    'http://localhost.jiggie.fun',
    'https://10.0.0.71',
    'https://10.0.0.71:4301/__reaggie',
    'https://10.0.0.71:4300@jiggie.fun/__reaggie',
    'https://10.0.0.71:4300.jiggie.fun/__reaggie',
    'ftp://localhost:5080',
    'not a url',
    '',
  ])('refuses "%s", another host than the page\'s', origin => {
    for (const ownHost of ['10.0.0.71:4300', '', undefined]) {
      const address = new ReaggieAddress(origin, ownHost);

      expect([address.base, address.socket, address.api('stats'), address.picture('a.jpeg')]).toEqual([
        '',
        undefined,
        undefined,
        undefined,
      ]);
    }
  });

  it('knows when it stands on their site itself', () => {
    const isTheirs = (page: string, origin = new URL(page).origin) =>
      new ReaggieAddress(origin, new URL(page).host, page).isTheirSite;

    expect(isTheirs('https://rooms.example/rereaggie/')).toBe(true);
    expect(isTheirs('https://rereaggie.rooms.example/')).toBe(false);
    expect(isTheirs('http://localhost:23544/rereaggie/')).toBe(false);
    expect(isTheirs('https://10.0.0.71:4300/rereaggie/', 'https://10.0.0.71:4300/__reaggie')).toBe(false);
    expect(isTheirs('http://localhost:4200/', 'http://localhost:5080')).toBe(false);
  });

  it('takes the direct line on their site until it is given up', () => {
    const address = new ReaggieAddress('https://jiggie.fun', 'jiggie.fun');

    expect(address.socket).toBe('wss://ws.jiggie.fun/ws');
    expect(address.api('stats')).toBe('https://jiggie.fun/stats');

    address.isDirect = false;

    expect(address.socket).toBe('wss://jiggie.fun/ws');
  });

  it('takes it on a subdomain of theirs too', () => {
    const address = new ReaggieAddress('https://rereaggie.jiggie.fun', 'rereaggie.jiggie.fun');

    expect(address.socket).toBe('wss://ws.jiggie.fun/ws');
    expect(address.api('stats')).toBe('https://rereaggie.jiggie.fun/stats');
  });

  it('has no direct line anywhere else', () => {
    for (const host of [
      'rooms.example',
      'localhost:4200',
      'dev.jiggie.fun',
      'pte.jiggie.fun',
      'jiggie.fun.example',
    ])
      expect(new ReaggieAddress(`https://${host}`, host).socket).toBe(`wss://${host}/ws`);
  });

  it('takes the two dots of a self-destructing picture', () => {
    expect(new ReaggieAddress('http://localhost:5080').picture('ab/b1/abb1-0..png')).toBe(
      'http://localhost:5080/assets/pictures/ab/b1/abb1-0..png',
    );
  });

  it('refuses a picture path that leaves the picture folder', () => {
    const address = new ReaggieAddress('http://localhost:5080');

    for (const image of ['../secret', 'ab/../../secret', 'ab/..', '..'])
      expect(address.picture(image)).toBeUndefined();

    expect(address.picture('https://jiggie.fun/x.jpeg')).toBeUndefined();
  });
});
