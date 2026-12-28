import '@angular/compiler';
import { DOCUMENT, Injector, runInInjectionContext, signal } from '@angular/core';
import { PointerNotes } from 'rejiggie-client/pointer-note/pointer-note.svc';
import { TabletopService } from 'rejiggie-client/tabletop/tabletop.svc';
import { ConnectionService } from 'rejiggie-client/tabletop/transport/connection.svc';
import { injectBoardActions } from '../../app/room/actions/board-actions';
import { reaggieRoom } from '../../app/room/room-store';
import { ReaggieHubService } from '../../app/transport/transport-reaggie.svc';

jest.mock('rejiggie-client/board-fun/fun-rows', () => ({ injectStowedFunRows: () => () => [] }));

class Page extends EventTarget {
  fullscreenEnabled = true;
  fullscreenElement: object | null = null;
  refuses = false;
  readonly documentElement = { requestFullscreen: () => this._change({}) };

  exitFullscreen = () => this._change(null);

  private _change(element: object | null): Promise<void> {
    if (this.refuses) return Promise.reject(new TypeError('Permissions check failed'));

    this.fullscreenElement = element;
    this.dispatchEvent(new Event('fullscreenchange'));

    return Promise.resolve();
  }
}

describe('full screen among the actions', () => {
  let page: Page;

  const actions = () => {
    const injector = Injector.create({
      providers: [
        { provide: DOCUMENT, useValue: page },
        {
          provide: reaggieRoom,
          useValue: { room: signal(undefined), rights: signal(new Set()), roomId: signal('boats') },
        },
        { provide: PointerNotes, useValue: {} },
        { provide: ReaggieHubService, useValue: {} },
        { provide: TabletopService, useValue: {} },
        { provide: ConnectionService, useValue: { areas: signal([]) } },
      ],
    });

    return runInInjectionContext(injector, injectBoardActions);
  };
  const offered = (all: ReturnType<typeof actions>) => all().find(({ id }) => id === 'fullScreen');

  beforeEach(() => {
    page = new Page();
  });

  it('goes full screen and back', () => {
    const all = actions();

    expect(offered(all)?.label).toBe('Full screen');

    offered(all)!.act();
    expect(page.fullscreenElement).not.toBeNull();
    expect(offered(all)?.label).toBe('Leave full screen');

    offered(all)!.act();
    expect(page.fullscreenElement).toBeNull();
    expect(offered(all)?.label).toBe('Full screen');
  });

  it('follows somebody who leaves it with Escape', () => {
    const all = actions();

    offered(all)!.act();
    void page.exitFullscreen();

    expect(offered(all)?.label).toBe('Full screen');
  });

  it("isn't there where the browser can't do it", () => {
    page.fullscreenEnabled = false;

    expect(offered(actions())).toBeUndefined();
  });

  it('takes a refusal quietly', async () => {
    const all = actions();

    page.refuses = true;
    offered(all)!.act();
    await Promise.resolve();

    expect(offered(all)?.label).toBe('Full screen');
  });
});
