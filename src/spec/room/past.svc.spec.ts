import '@angular/compiler';
import { Injector, runInInjectionContext, signal, ɵINJECTOR_SCOPE } from '@angular/core';
import { PointerNotes } from 'rejiggie-client/pointer-note/pointer-note.svc';
import { TabletopService } from 'rejiggie-client/tabletop/tabletop.svc';
import { RoomPastService } from '../../app/room/past.svc';
import { reaggieRoom } from '../../app/room/room-store';
import { outOfSight } from '../../app/solo/solo.m';
import { readGroups } from '../../app/transport/codec.m';
import { ReaggieGroup, ReaggieRoom } from '../../app/transport/frames.s';
import { ReaggieReplica } from '../../app/transport/replica.m';
import { ReaggieHubService } from '../../app/transport/transport-reaggie.svc';

jest.mock('@angular/core', () => ({ ...jest.requireActual('@angular/core'), effect: () => undefined }));

const set = { image: 'a.png', width: 1200, height: 800, imageWidth: 600, imageHeight: 400, cols: 3, rows: 2 };

const groupsOf = (puzzle: number, first = 0): ReaggieGroup[] =>
  Array.from({ length: 6 }, (_, index) => ({
    id: first + index,
    ids: [],
    indices: [index],
    set: puzzle,
    x: 1000 + index * 500,
    y: 1000 + puzzle * 1500,
  }));

const room = (change: Partial<ReaggieRoom> = {}): ReaggieRoom => ({
  name: 'spec',
  seed: 7,
  boardWidth: 6000,
  boardHeight: 4000,
  jitter: '0.1',
  tabSize: '0.1',
  cornerJitter: '0.1',
  sets: [set],
  groups: groupsOf(0),
  ...change,
});

describe('going back to an earlier board', () => {
  let replica: ReaggieReplica;
  let sent: ArrayBuffer[];
  let ready: boolean;
  let askedAway: jest.Mock;
  let warned: string[];
  let past: RoomPastService;

  const enter = (now: ReaggieRoom) => {
    replica.adopt(now);

    const injector = Injector.create({
      providers: [
        { provide: ɵINJECTOR_SCOPE, useValue: 'root' },
        {
          provide: ReaggieHubService,
          useValue: {
            replica,
            serverNow: () => 5,
            send: (data: ArrayBuffer) => sent.push(data),
            get ready() {
              return ready;
            },
          },
        },
        {
          provide: TabletopService,
          useValue: { pieceCount: signal(6), room: { askedAway: { set: askedAway } } },
        },
        { provide: PointerNotes, useValue: { warn: (text: string) => warned.push(text) } },
        { provide: reaggieRoom, useValue: { room: signal(now), rights: signal(new Set(['Rollback'])) } },
      ],
    });

    past = runInInjectionContext(injector, () => new RoomPastService());
  };

  const laid = () => readGroups(new DataView(sent[0]), 1, false);

  beforeEach(() => {
    replica = new ReaggieReplica();
    sent = [];
    warned = [];
    ready = true;
    askedAway = jest.fn();
  });

  afterEach(() => past.ngOnDestroy());

  const heldBack = () =>
    groupsOf(0).map(group => (group.id === 5 ? { ...group, x: outOfSight, y: outOfSight } : group));

  it('leaves a piece that was held back then where it lies now', () => {
    enter(room());
    past.bringBack(heldBack().map(group => (group.id === 0 ? { ...group, x: 300 } : group)));

    expect(laid().find(({ id }) => id === 0)?.x).toBe(300);
    expect(laid().find(({ id }) => id === 5)?.x).toBeCloseTo(3500, 2);
    expect(laid().find(({ id }) => id === 5)?.y).toBeCloseTo(1000, 2);
  });

  it('leaves it at its own place when it has joined another by now', () => {
    enter(room());

    const [placed] = replica.placementsOf(replica.group(5)!);
    const pair = replica.joined(replica.group(5)!, replica.group(4)!);

    replica.merge(5, 4, pair.x, pair.y);
    expect(replica.group(5)?.x).not.toBeCloseTo(3500, 0);
    past.bringBack(heldBack());

    const back = laid().find(({ id }) => id === 5)!;

    expect(back.indices).toEqual([5]);
    expect(back.x).toBeCloseTo(3500, 2);
    replica.adopt(room({ groups: laid() }));
    expect(replica.placementsOf(replica.group(5)!)[0].x).toBeCloseTo(placed.x, 2);
  });

  it('keeps out of sight what is still held back', () => {
    enter(room({ groups: heldBack() }));
    past.bringBack(heldBack());

    expect(laid().find(({ id }) => id === 5)?.x).toBeGreaterThan(0xdead0000);
  });

  it('sends no earlier board while the line is gone', () => {
    enter(room());
    ready = false;
    past.bringBack(groupsOf(0));

    expect(sent).toEqual([]);
    expect(askedAway).toHaveBeenCalled();
  });

  it('refuses a board from before a puzzle that is on the table now', () => {
    enter(room({ sets: [set, set], groups: [...groupsOf(0), ...groupsOf(1, 6)] }));
    past.bringBack(groupsOf(0));

    expect(sent).toEqual([]);
    expect(warned).toEqual(['A puzzle was added after this moment.']);

    past.bringBack([...groupsOf(0), ...groupsOf(1, 6)]);

    expect(sent).toHaveLength(1);
  });
});
