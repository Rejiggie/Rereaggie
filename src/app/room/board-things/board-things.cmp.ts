import {
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { moveClear } from 'rejiggie-client/layout/clear-top';
import { LayoutService } from 'rejiggie-client/layout/layout.svc';
import { fillOf } from 'rejiggie-client/sorting/area-rule.m';
import { areaTab } from 'rejiggie-client/sorting/area-tab';
import { chipShift, viewChanged } from 'rejiggie-client/sorting/area-view.m';
import { SoundService } from 'rejiggie-client/sound/sound.svc';
import { BoardView } from 'rejiggie-client/tabletop/surface/view.m';
import { TabletopService } from 'rejiggie-client/tabletop/tabletop.svc';
import { ReaggieHubService } from '../../transport/transport-reaggie.svc';
import { Region, encodeKitten, encodeKittenHold, isRareMeow, votesIn, zoneTint } from '../board-things.m';
import { injectHeard } from '../heard';
import { reaggieRoom } from '../room-store';

const kittenUnits = 64;

const smallestKitten = 28;

const emojiCatPicture = 'url(assets/sprites/emoji-faces.png) 0 0 / 200% auto no-repeat';

@Component({
  selector: 'rereaggie-board-things',
  templateUrl: './board-things.cmp.html',
  host: { class: 'pointer-events-none fixed inset-0 block overflow-hidden' },
})
export class BoardThingsComponent {
  private readonly _asked = viewChild<ElementRef<HTMLElement>>('asked');
  private readonly _desk = inject(ReaggieHubService);
  private readonly _isHeard = injectHeard();
  private readonly _layout = inject(LayoutService);
  private readonly _sound = inject(SoundService);
  private readonly _store = inject(reaggieRoom);
  private readonly _tabletop = inject(TabletopService);
  private readonly _plane = viewChild.required<ElementRef<HTMLElement>>('plane');
  private _frame = 0;
  private _held?: number;
  private readonly _view = signal<BoardView | undefined>(undefined);

  readonly question = computed(() => (this._store.poll().zones.length ? this._store.poll().question : ''));

  private readonly _unit = computed(() => {
    this._store.room();

    return this._desk.replica.toBoard(1, 0).x - this._desk.replica.toBoard(0, 0).x;
  });

  readonly emojiCatPicture = emojiCatPicture;
  readonly areaTab = areaTab;

  kittenSide(share = 1): string {
    return `max(${kittenUnits * this._unit() * share}px, ${smallestKitten * share}px / var(--j-view-scale, 1))`;
  }

  readonly kittens = computed(() => {
    this._store.room();

    return this._store.kittens().map(({ x, y }) => this._desk.replica.toBoard(x, y));
  });

  readonly boxes = computed(() => {
    const running = this._store.poll().zones;

    return (running.length ? running : this._store.pollDraft()).map((zone, at) => {
      const tint = zoneTint(at);

      return {
        key: `zone-${at}`,
        text: zone.label,
        tint,
        fill: fillOf(tint),
        votes: running.length ? votesIn(zone, this._store.kittens()) : undefined,
        ...this.rectOf(zone.region),
      };
    });
  });

  readonly tabs = computed(() => {
    const view = this._view();
    const size = { width: innerWidth, height: innerHeight };

    return this.boxes().map(box =>
      view ? chipShift(box, view, size, this._layout.covered(), this._layout.panelRects()) : undefined,
    );
  });

  constructor() {
    effect(() => {
      const shown = this.boxes().length + this.kittens().length > 0;

      cancelAnimationFrame(this._frame);

      if (shown) this.follow();
    });

    inject(DestroyRef).onDestroy(() => cancelAnimationFrame(this._frame));

    afterRenderEffect(() => {
      const panels = this._layout.panelRects();
      const asked = this._asked()?.nativeElement;

      if (this.question() && asked) moveClear(asked, panels);
    });
  }

  hold(event: PointerEvent, at: number) {
    event.preventDefault();

    if (!this._isHeard()) return;

    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this._held = at;
    this._sound.meow(isRareMeow());
    this._desk.send(encodeKittenHold(at, true));
  }

  move(event: PointerEvent, at: number) {
    // A poll that ended took the kitten away before it was let go.
    if (!event.buttons) this.release(at);

    const room = this._store.room();

    if (this._held !== at || !room) return;

    const { view } = this._tabletop.surface;
    const to = this._desk.replica.toRoom(
      event.clientX / view.scale - view.x,
      event.clientY / view.scale - view.y,
    );
    const x = Math.min(room.boardWidth, Math.max(0, to.x));
    const y = Math.min(room.boardHeight, Math.max(0, to.y));

    this._store.kittens.update(kittens => kittens.map((held, index) => (index === at ? { x, y } : held)));
    this._desk.send(encodeKitten(at, x, y));
  }

  release(at: number) {
    if (this._held !== at) return;

    this._held = undefined;
    this._desk.send(encodeKittenHold(at, false));
  }

  private follow() {
    const { view } = this._tabletop.surface;
    const { x, y, scale } = view;

    if (viewChanged(this._view(), view)) this._view.set({ ...view });

    const { style } = this._plane().nativeElement;

    style.transform = `scale(${scale}) translate(${x}px, ${y}px)`;
    style.setProperty('--j-view-scale', `${scale}`);
    style.setProperty('--inv', `${1 / scale}`);
    this._frame = requestAnimationFrame(() => this.follow());
  }

  private rectOf([[ax, ay], [bx, by]]: Region) {
    this._store.room();

    const from = this._desk.replica.toBoard(Math.min(ax, bx), Math.min(ay, by));
    const to = this._desk.replica.toBoard(Math.max(ax, bx), Math.max(ay, by));

    return { x: from.x, y: from.y, w: to.x - from.x, h: to.y - from.y };
  }
}
