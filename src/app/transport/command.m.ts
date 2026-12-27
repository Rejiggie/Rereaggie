import { maxLine, maxRows } from '../room/talk.m';

const commands = new Map(
  `clear cleanup acceptfollowrequest addnote auth banlist botnet br card clearallnotes closewrtc dbg
  del delegate delegateid delnote endstats feed funny grow help ids impact initwrtc kys largebug
  lock mod modid muteid pladd playlist plgrant pljam plskip requestfollowid reselect resync revert s
  scores setnsfw setupZone slowmode spawn startpoll stats stopdvd stoppoll sudoku superlock title
  togglepublic trustid unmute votekick votekickid whisper whisperid`
    .split(/\s+/)
    .map(name => [name.toLowerCase(), name]),
);

const lookalike = '\u2215';

const harmless = (word: string) =>
  /^https?:\/\//i.test(word) ? word.replace(/\/[\w-]+$/, '$&#') : word.replace(/\/(?=[\w-]+$)/, lookalike);

/** Their server hangs up on whoever types it. */
export const isBroken = (line: string): boolean => /^\/whispergid(\s|$)/i.test(line);

const cut = (line: string) => line.slice(0, maxLine).split('\n').slice(0, maxRows).join('\n');

/** Their server knows a command only in its own spelling and before a space, and shows any other to everybody. */
export function asSpelled(line: string): string {
  const [, typed = '', rest = ''] = /^\/(\S+)\s*(.*)$/s.exec(line) ?? [];
  const name = commands.get(typed.toLowerCase());

  return name ? `/${name} ${rest}`.trimEnd() : line;
}

/** Their server runs a command that stands anywhere in a line that begins with a slash. */
export function asCommand(line: string): string {
  const [command, ...words] = cut(line).split(' ');
  const safe = [command.slice(0, 1) + harmless(command.slice(1)), ...words.map(harmless)].join(' ');

  return safe.slice(0, maxLine).replace(/( \S*)\/[\w-]+$/, '$1');
}

export function asWords(line: string): string {
  return line.replace(/^\//, lookalike);
}
