import { asCommand, asSpelled, asWords, isBroken } from '../../app/transport/command.m';

const names = ['lock', 's', 'del', 'title', 'addnote', 'startpoll', 'pladd', 'votekick'];

const run = (message: string) => {
  const line = message.slice(0, 300).split('\n').slice(0, 4).join('\n');

  return line.startsWith('/') ? names.filter(name => new RegExp(`/${name}( |$)`).test(line)) : [];
};

describe('a command for their server', () => {
  it('runs alone, whatever stands in its text', () => {
    const lines = [
      '/addnote 1 2 3 4 Put the name/title here;#ffffff;center;1',
      '/addnote 1 2 3 4 100 km/s now;#ffffff;center;1',
      '/addnote 1 2 3 4 Never type /del here;#ffffff;center;1',
      '/startpoll Shall we /lock ;yes;no /del',
      '/title see https://example.test/del and https://example.test/lock',
      '/pladd 5 https://example.test/s',
    ];

    for (const line of lines) expect([line, run(asCommand(line))]).toEqual([line, [line.split(/[ /]/)[1]]]);
  });

  it('runs alone where the server cuts the line', () => {
    for (const rest of ['/delta', '/del', 'https://example.test/del', 'https://example.test/delta'])
      for (let length = 240; length < 300; length++)
        expect(run(asCommand(`/title ${'a'.repeat(length)} ${rest}`))).toEqual(['title']);

    expect(run(asCommand('/title a\nb\nc\nd /del\ne'))).toEqual(['title']);
  });

  it('is no command when only its first word ends in one', () => {
    expect(run(asCommand('/r/del is a page'))).toEqual([]);
  });

  it('keeps its own words and links', () => {
    for (const line of [
      '/del',
      '/plskip',
      '/pladd 5 https://www.youtube.com/watch?v=abcdefghijk',
      '/addnote 1 2 3 4 a, b (c);#ffffff;center;1',
    ])
      expect(asCommand(line)).toBe(line);
  });
});

describe('the spelling of a command', () => {
  it('is the one their server knows, before a space', () => {
    expect(['/DEL', '/setupzone 1', '/Title a\nb', '/whisperid\t1;hi', '/s\n\nhi'].map(asSpelled)).toEqual([
      '/del',
      '/setupZone 1',
      '/title a\nb',
      '/whisperid 1;hi',
      '/s hi',
    ]);
  });

  it('leaves alone what is no command of theirs', () => {
    for (const line of ['/Sup all', '/r/del', 'say /S hi', '/']) expect(asSpelled(line)).toBe(line);
  });
});

describe('words for their server', () => {
  it('never run a command', () => {
    expect(run(asWords('/del deletes the room'))).toEqual([]);
    expect(asWords('type /del')).toBe('type /del');
  });
});

describe('the command their server hangs up on', () => {
  it('is known in any spelling their server reads, and no other', () => {
    expect(['/whispergid', '/whispergid 1 hi', '/WhisperGid 1'].map(isBroken)).toEqual([true, true, true]);
    expect(['/whisperid 1;hi', '/whispergids', 'say /whispergid'].map(isBroken)).toEqual([
      false,
      false,
      false,
    ]);
  });
});
