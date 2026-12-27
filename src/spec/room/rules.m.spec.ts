import { isHost, rightsOf, roomRightsOf } from '../../app/rights.m';
import type { ReaggieRoomFacts } from '../../app/room/room-store';
import { flagsAfter, flagsOf, leftOutOf, optionsOf, rulesOf } from '../../app/room/rules.m';

describe('rights of a Reaggie user', () => {
  it('reads names, a creator and the number of an older room', () => {
    expect([...rightsOf(['Kick', 'Debug'])]).toEqual(['Kick']);
    expect(isHost(rightsOf(['RoomCreator']))).toBe(true);
    expect([...rightsOf(0b101)]).toEqual(['ChangeRoomSettings', 'Kick']);
    expect(rightsOf(undefined).size).toBe(0);
    expect(isHost(rightsOf(['Delegate']))).toBe(false);
  });

  it("gives the rights Rejiggie's panels act on", () => {
    expect(roomRightsOf(rightsOf(['Kick', 'Rollback', 'ManageChat', 'Notes']))).toEqual([
      'kick',
      'restore',
      'deleteMessages',
    ]);
  });
});

describe('rules of a Reaggie room', () => {
  it('turns its flags into rules', () => {
    const flags = flagsOf({ hidePreview: true, votekick: true, nostack: null });
    const rules = rulesOf(flags);

    expect(rules).toMatchObject({ pre: true, votekick: false, stacking: true, sorting: false });
    expect(rulesOf({}).votekick).toBe(true);
  });

  it('leaves whoever may change them free to lock and select, and nothing else', () => {
    const flags = {
      hidePreview: true,
      nolockunlock: true,
      nomultiselect: true,
      norectselect: true,
      nostack: true,
    };

    expect(rulesOf(flags)).toMatchObject({ lock: true, select: true, box: true });
    expect(rulesOf(flags, undefined, true)).toMatchObject({
      lock: false,
      select: false,
      box: false,
      pre: true,
      stacking: false,
    });
  });

  it('keeps for the others what does not hold for whoever changes a rule', () => {
    const held = { nolockunlock: true, norectselect: true, votekick: true };
    const shown = rulesOf(held, undefined, true);

    expect(flagsAfter(held, shown, { ...shown, pre: true })).toEqual({ ...held, hidePreview: true });
  });

  it('keeps what a frame leaves out', () => {
    expect(flagsOf({ nostack: true }, { hidePreview: true })).toEqual({ hidePreview: true, nostack: true });
  });

  it('sends every flag at once', () => {
    expect(optionsOf({ nostack: true }, 'Tea')).toEqual({
      type: 'options',
      hidePreview: false,
      nolockunlock: false,
      nomultiselect: false,
      norectselect: false,
      nostack: true,
      votekick: false,
      jigchan: false,
      name: 'Tea',
    });
  });
});

describe('what a Reaggie room can never have', () => {
  it('is a table to resize, and a way back once solved', () => {
    const room = { sets: [], juke: false } as unknown as ReaggieRoomFacts;

    expect(leftOutOf(room)).toEqual([]);
    expect(leftOutOf({ ...room, endTime: 5 })).toContain('restore');
    expect(leftOutOf(room, true)).toEqual(['settings', 'report']);
  });

  it('is not guessed before the room has come in', () => {
    expect(leftOutOf(undefined)).toEqual([]);
  });
});
