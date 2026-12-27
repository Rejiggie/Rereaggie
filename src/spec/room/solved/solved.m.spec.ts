import { awardsOf, roomOfHost } from '../../../app/room/solved/solved.m';

describe('awardsOf', () => {
  it('keeps the names the server gave', () => {
    expect(awardsOf({ jcfav: 'Juno', deadweight: 'Vesper' })).toEqual({
      favorite: 'Juno',
      deadweight: 'Vesper',
    });
  });

  it('has none where the server gave none', () => {
    expect(awardsOf({ jcfav: '', deadweight: 7 })).toEqual({});
  });
});

describe('roomOfHost', () => {
  const rooms = [
    { id: 'one', name: 'One', hostName: 'Juno' },
    { id: 'two', name: 'Two', hostName: 'Vesper' },
    { id: 'three', name: 'Three', hostName: 'Juno' },
  ];

  it('finds another room of the host', () => {
    expect(roomOfHost(rooms, 'Juno', 'one')?.id).toBe('three');
  });

  it('finds none in the room itself, nor for a host without a name', () => {
    expect(roomOfHost(rooms, 'Vesper', 'two')).toBeUndefined();
    expect(roomOfHost([{ id: 'four', name: 'Four', hostName: '' }], '', 'one')).toBeUndefined();
  });

  it('offers no room of somebody else who has no name either', () => {
    expect(
      roomOfHost([{ id: 'five', name: 'Five', hostName: 'Anonymous' }], 'Anonymous', 'one'),
    ).toBeUndefined();
  });
});
