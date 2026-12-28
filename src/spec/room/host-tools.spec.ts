import '@angular/compiler';
import { Injector, runInInjectionContext, ɵINJECTOR_SCOPE } from '@angular/core';
import { TableResizeService } from 'rejiggie-client/table-resize/table-resize.svc';
import { TabletopService } from 'rejiggie-client/tabletop/tabletop.svc';
import { rereaggieHome } from '../../app/home';
import { HostToolsComponent } from '../../app/room/host-tools/host-tools.cmp';
import { ReaggieRoomStore, reaggieRoom } from '../../app/room/room-store';
import { ReaggieHubService } from '../../app/transport/transport-reaggie.svc';

jest.mock('@angular/core', () => ({
  ...jest.requireActual<object>('@angular/core'),
  viewChild: { required: () => () => undefined },
}));

describe('the settings of a room while the line is gone', () => {
  let ready: boolean;
  let sent: unknown[];
  let askedAway: jest.Mock;
  let resize: jest.Mock;
  let store: ReaggieRoomStore;
  let tools: HostToolsComponent;

  beforeEach(() => {
    ready = false;
    sent = [];
    askedAway = jest.fn();
    resize = jest.fn();
    store = new ReaggieRoomStore();

    const injector = Injector.create({
      providers: [
        { provide: ɵINJECTOR_SCOPE, useValue: 'root' },
        { provide: rereaggieHome, useValue: '' },
        { provide: reaggieRoom, useValue: store },
        { provide: TableResizeService, useValue: { start: resize } },
        { provide: TabletopService, useValue: { room: { askedAway: { set: askedAway } } } },
        {
          provide: ReaggieHubService,
          useValue: {
            get ready() {
              return ready;
            },
            say: (line: string) => sent.push(line),
            send: (message: unknown) => sent.push(message),
          },
        },
      ],
    });

    tools = runInInjectionContext(injector, () => new HostToolsComponent());
    store.settingsOpen.set(true);
    store.room.set({ name: 'Boats' } as never);
  });

  it('sends nothing, says so and keeps the settings open', () => {
    tools.name.set('Ships');
    tools.ticked.set(['Poll']);
    tools.rename();
    tools.command('/lock');
    tools.unblockAll();
    tools.markNsfw();
    tools.tidyUp();
    tools.resizeTable();
    tools.give(2);

    expect(sent).toEqual([]);
    expect(resize).not.toHaveBeenCalled();
    expect(askedAway).toHaveBeenCalledTimes(7);
    expect(store.settingsOpen()).toBe(true);
    expect(store.room()?.nsfw).toBeUndefined();
    expect(tools.ticked()).toEqual(['Poll']);
  });

  it('makes the switches anew, so that none shows as turned', () => {
    tools.setRule({ rule: 'votekick', isOn: true });
    tools.togglePrivate();

    expect(tools.unsent()).toBe(2);
    expect(sent).toEqual([]);

    ready = true;
    tools.togglePrivate();

    expect(tools.unsent()).toBe(2);
    expect(sent).toEqual(['/togglepublic']);
  });
});
