import '@angular/compiler';
import { Injector, runInInjectionContext, ɵINJECTOR_SCOPE } from '@angular/core';
import { AreaToolService } from 'rejiggie-client/sorting/area-tool.svc';
import { TabletopService } from 'rejiggie-client/tabletop/tabletop.svc';
import { BoardPollComponent } from '../../../app/room/board-poll/board-poll.cmp';
import { ReaggieRoomStore, reaggieRoom } from '../../../app/room/room-store';
import { ReaggieHubService } from '../../../app/transport/transport-reaggie.svc';

const effects: (() => void)[] = [];

jest.mock('@angular/core', () => ({
  ...jest.requireActual<object>('@angular/core'),
  effect: (run: () => void) => void effects.push(run),
}));

describe('starting a poll', () => {
  const rect = { x: 10, y: 20, w: 30, h: 40 };
  let said: string[];
  let ready: boolean;
  let askedAway: jest.Mock;
  let store: ReaggieRoomStore;
  let tool: AreaToolService;
  let poll: BoardPollComponent;
  let leave: () => void;

  beforeEach(() => {
    said = [];
    ready = true;
    askedAway = jest.fn();
    effects.length = 0;
    store = new ReaggieRoomStore();
    tool = new AreaToolService();

    const injector = Injector.create({
      providers: [
        { provide: ɵINJECTOR_SCOPE, useValue: 'root' },
        { provide: AreaToolService, useValue: tool },
        { provide: reaggieRoom, useValue: store },
        { provide: TabletopService, useValue: { room: { askedAway: { set: askedAway } } } },
        {
          provide: ReaggieHubService,
          useValue: {
            get ready() {
              return ready;
            },
            say: (line: string) => said.push(line),
            replica: { toRoom: (x: number, y: number) => ({ x: x * 2, y: y * 2 }) },
          },
        },
      ],
    });

    leave = () => injector.destroy();
    poll = runInInjectionContext(injector, () => new BoardPollComponent());
    store.pollOpen.set(true);
    poll.question.set('Tea?');
    poll.answers.set('yes\nno');
  });

  it('keeps the question and the answers while the line is broken', () => {
    ready = false;
    poll.draw();

    expect(askedAway).toHaveBeenCalled();
    expect(store.pollOpen()).toBe(true);
    expect(tool.request()).toBeUndefined();

    ready = true;
    poll.draw();
    tool.finishDrawing(rect);
    ready = false;
    tool.finishDrawing(rect);

    expect(said).toEqual([]);
    expect(askedAway).toHaveBeenCalledTimes(2);
    expect(store.pollOpen()).toBe(true);
    expect([poll.question(), poll.answers()]).toEqual(['Tea?', 'yes\nno']);
    expect(store.pollDraft()).toEqual([]);
  });

  it('asks for a square for every answer, and starts with the last', () => {
    poll.draw();

    expect(store.pollOpen()).toBe(false);
    expect(tool.request()).toMatchObject({ label: 'yes' });

    tool.finishDrawing(rect);

    expect(tool.request()).toMatchObject({ label: 'no' });
    expect(store.pollDraft().map(({ label }) => label)).toEqual(['yes']);
    expect(said).toEqual([]);

    tool.finishDrawing(rect);

    expect(said).toEqual(['/startpoll Tea?;yes;no', '/setupZone 20 40 80 120', '/setupZone 20 40 80 120']);
    expect(store.pollDraft()).toEqual([]);
    expect(tool.mode()).toBe('idle');
    expect(poll.question()).toBe('');
  });

  it('goes back one answer at a time, and then to the form as it was', () => {
    poll.draw();
    tool.finishDrawing(rect);
    tool.back();

    expect(tool.request()).toMatchObject({ label: 'yes' });
    expect(store.pollDraft()).toEqual([]);

    tool.back();

    expect(tool.mode()).toBe('idle');
    expect(store.pollOpen()).toBe(true);
    expect(poll.question()).toBe('Tea?');
  });

  it.each([
    ['somebody else starts one', () => store.poll.set({ question: 'Milk?', zones: [zone] })],
    ['the room is left', () => leave()],
  ])('is given up when %s', (_, change) => {
    store.me.set(1);
    store.users.set([{ id: 1, isHost: ['Poll'] } as never]);
    poll.draw();
    tool.finishDrawing(rect);
    change();
    effects.forEach(run => run());

    expect(tool.mode()).toBe('idle');
    expect(store.pollDraft()).toEqual([]);
    expect(said).toEqual([]);
  });

  it('leaves alone an area that is drawn for something else', () => {
    tool.startDrawing();
    leave();

    expect(tool.mode()).toBe('draw');
  });

  it('needs a question and two to eight answers', () => {
    poll.answers.set('yes');
    poll.draw();

    expect(poll.lack()).not.toBe('');
    expect(tool.mode()).toBe('idle');
  });
});

const zone = {
  label: 'yes',
  region: [
    [0, 0],
    [1, 1],
  ] as const,
};
