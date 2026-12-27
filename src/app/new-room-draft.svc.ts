import { formatNumber } from '@angular/common';
import { Injectable, LOCALE_ID, inject } from '@angular/core';
import { SettingsOf } from 'rejiggie-client/last-rooms/last-rooms.m';
import { defaultLayout } from 'rejiggie-client/layout-picker/layout-picker.m';
import { injectExamplePicture } from 'rejiggie-client/piece-preview/example-picture';
import {
  fitStaged,
  stagedOf,
  stagingLimits,
  totalOf,
  withoutOwn,
} from 'rejiggie-client/puzzle-picker/staged.m';
import { openingDeal } from 'rejiggie-client/sent-pictures/opening-deal.m';
import { CreateBlock, NewRoomDraft, scriptsOf } from 'rejiggie-client/services/new-room-draft.m';
import { NewRoomDraftService } from 'rejiggie-client/services/new-room-draft.svc';
import { Puzzle } from 'rejiggie-client/shapes/hub.s';
import { defaultPuzzle } from 'rejiggie-client/tabletop/tabletop.svc';
import { laidOf } from './laying.m';
import { keepLastRoom, keepUnmadeRoom, lastRoom, unmadeRoom } from './lobby/new-jiggie-room/last-room';
import {
  NewReaggieRoom,
  RoomChoice,
  StagedReaggie,
  newReaggieRoom,
  pieceLimits,
  unevenPairs,
  wholesOf,
} from './making.m';
import { settingsOf, withPieces, withSettings } from './new-room-settings.m';
import { ReaggieServerService } from './server.svc';
import { draftOf } from './room/copy-draft.m';
import type { ReaggieRoomFacts } from './room/room-store';

const onBoard = ['rotation', 'flipping', 'voronoi'] as const;

const isOnBoard = (choice: RoomChoice): choice is (typeof onBoard)[number] =>
  (onBoard as readonly RoomChoice[]).includes(choice);

const laidFor = 'new-room';

const piecesIn = (puzzles: readonly Puzzle[]) =>
  puzzles.reduce((sum, { rows, cols }) => sum + rows * cols, 0);

@Injectable({ providedIn: 'root' })
export class ReaggieDraftService extends NewRoomDraftService {
  private readonly _server = inject(ReaggieServerService);
  private readonly _locale = inject(LOCALE_ID);
  private readonly _example = injectExamplePicture();

  override readonly uploads = this._server.uploads;
  override readonly limits = { ...stagingLimits(), pieces: pieceLimits.most };

  readonly isEven = true;
  override readonly isUpright = true;
  override readonly isRecut = true;

  override staged: StagedReaggie[] = [stagedOf(defaultPuzzle)];

  override solo = false;
  key = '';
  flips = newReaggieRoom().flips;
  films: NewReaggieRoom['films'] = {};
  heldBack = 0;

  private _choices: NewReaggieRoom['choices'] = {};

  private _opened = '';

  constructor() {
    super();
    addEventListener('pagehide', () => this.keepUnmade());
  }

  get mixes(): boolean {
    return this.isOn('mixsets');
  }

  get mostHeldBack(): number {
    return Math.max(1, Math.floor(totalOf(this.staged) / 2));
  }

  isOn(choice: RoomChoice): boolean {
    return isOnBoard(choice) ? this[choice] : !!this._choices[choice];
  }

  choose(choice: RoomChoice, on: boolean) {
    if (isOnBoard(choice)) this[choice] = on;
    else this._choices = { ...this._choices, [choice]: on };

    if (choice === 'voronoi') this.staged = withoutOwn(this.staged, 'voronoi');
  }

  get room(): NewReaggieRoom {
    const { solo, name, titleSuffix, address, tags, key, cut, flips, films, centers } = this;
    const { rotation, flipping, voronoi } = this;

    return {
      solo,
      name,
      titleSuffix,
      address,
      tags,
      key,
      choices: { ...this._choices, rotation, flipping, voronoi },
      cut,
      flips,
      films,
      heldBack: Math.min(this.heldBack, this.mostHeldBack),
      centers,
      ...(this.isScripted ? { scripted: this.scripted } : { layout: this.layout }),
    };
  }

  private take(room: NewReaggieRoom) {
    const { solo = false, name, address, tags, key, cut, flips, films, heldBack, centers } = room;
    const { rotation = false, flipping = false, voronoi = false, ...choices } = room.choices;

    Object.assign(this, { solo, name, address, tags: [...tags], key, flips, films, heldBack });
    Object.assign(this, { rotation, flipping, voronoi, _choices: choices });

    this.placed = undefined;
    this.scripted = undefined;
    this.chooseCut({ ...cut });
    this.chooseLayout(room.layout ?? defaultLayout);
    if (room.scripted) this.write(room.scripted);
    this.chooseCenters(centers);
  }

  override example(row: number) {
    const shown = super.example(row);

    return shown.picture ? shown : { ...shown, picture: this._example() };
  }

  protected override get dealt(): NewRoomDraft {
    const staged = wholesOf(this.staged, this);

    return staged === this.staged ? this : this.copy(staged);
  }

  private copy(staged: readonly StagedReaggie[] = this.staged): ReaggieDraftService {
    const copy = Object.create(ReaggieDraftService.prototype) as ReaggieDraftService;

    return Object.assign(copy, this, { staged });
  }

  override get isBarred(): boolean {
    return false;
  }

  override askWhetherBarred() {
    // Their server refuses only when the room is made.
  }

  override get mayAwaitPictures(): boolean {
    return false;
  }

  override get isTouched(): boolean {
    return JSON.stringify(settingsOf(this.room, this.staged)) !== this._opened;
  }

  override begin() {
    if (this.isBegun) return;

    this.isBegun = true;
    this.take(newReaggieRoom());
    this.chooseSettings('last');
    this._opened = JSON.stringify(settingsOf(this.room, this.staged));

    const unmade = unmadeRoom();

    if (unmade) this.fill(unmade);
  }

  copied?: { room: ReaggieRoomFacts; pictures: { image: string; file: File }[] };

  /**
   * In the place of whatever the form held. The form's picker has to hold the pictures, so what is left
   * to do is handed back for once it is there.
   */
  paste(): ((add: (files: File[]) => Promise<void>) => Promise<void>) | undefined {
    const copied = this.copied;

    if (!copied) return undefined;

    this.copied = undefined;
    keepUnmadeRoom(undefined);
    this.reset();

    return async add => {
      await add(copied.pictures.map(({ file }) => file));

      const images = new Map(copied.pictures.map(({ image, file }) => [file.name, image]));
      const held = new Map(this.staged.map(puzzle => [images.get(puzzle.name ?? '') ?? '', puzzle]));

      held.delete('');

      const { name, settings, films, staged, grids } = draftOf(copied.room, held);

      this.fill(settings);
      Object.assign(this, { name, films, staged });
      this.keepGrids(grids);
    };
  }

  /** Their rows and columns come out of the pieces wanted and the shape of a piece; the shape gives way. */
  private keepGrids(grids: ({ rows: number; cols: number } | undefined)[]) {
    const cuts = grids.some(grid => grid) ? this.puzzles() : [];

    cuts.forEach(({ rows, cols, width, height }, at) => {
      const grid = grids[at];
      const front = this.flipping ? at * 2 : at;

      if (!grid || (grid.rows === rows && grid.cols === cols)) return;

      this.staged = this.staged.map((puzzle, side) =>
        side === front ? { ...puzzle, pieceAspect: ((width / height) * grid.rows) / grid.cols } : puzzle,
      );
    });
  }

  private keepUnmade() {
    if (this.isBegun) keepUnmadeRoom(this.isTouched ? settingsOf(this.room, this.staged) : undefined);
  }

  override follow() {}

  override chooseSettings(whose: SettingsOf) {
    const last = whose === 'last' ? lastRoom() : undefined;

    this.fill(last ?? {});
    this.settingsOf = last ? 'last' : 'standard';
  }

  override get shownSettings(): SettingsOf | undefined {
    return this.settingsOf === 'last' ? 'last' : undefined;
  }

  override get offeredSettings(): SettingsOf[] {
    return lastRoom() ? [this.settingsOf === 'last' ? 'standard' : 'last'] : [];
  }

  private fill(settings: Record<string, unknown>) {
    const { name, address, key, solo, films } = this;

    this.take(withSettings({ ...newReaggieRoom(), name, address, key, solo, films }, settings));
    this.staged = withPieces(this.staged, { pieces: pieceLimits.usual, ...settings });
    this.settingsOf = 'standard';
  }

  override blockedBy(reading = false): CreateBlock | undefined {
    if (reading) return 'reading';

    const why = this.missing();

    return why ? { why } : undefined;
  }

  private missing(): string {
    if (this.staged.some(puzzle => !puzzle.picture))
      return $localize`:@@jiggieNew.needsPicture:Add a picture first.`;

    if (this.flipping && this.staged.length < 2) return unevenPairs();

    const wanted = totalOf(this.staged);
    const cut = piecesIn(this.shownPuzzles());

    if (Math.min(wanted, cut) < pieceLimits.fewest) return this.tooFew();

    return Math.max(wanted, cut) > pieceLimits.most ? this.tooMany() : '';
  }

  private tooFew(): string {
    return $localize`:@@jiggieNew.needsPieces:A room needs at least ${pieceLimits.fewest}:count: pieces.`;
  }

  private tooMany(): string {
    return $localize`:@@jiggieNew.tooManyPieces:A room can have ${formatNumber(pieceLimits.most, this._locale)}:count: pieces at most. Choose fewer.`;
  }

  override async create(): Promise<{ url: string } | { failure: string }> {
    this.staged = fitStaged(this.staged, this.limits);

    const asked = this.copy();
    const settings = settingsOf(asked.room, asked.staged);

    await asked.placeCenters();

    const puzzles = asked.puzzles();

    const pieces = piecesIn(puzzles);

    if (pieces < pieceLimits.fewest) return { failure: this.tooFew() };
    if (pieces > pieceLimits.most) return { failure: this.tooMany() };

    await asked.layPieces(puzzles, { roomId: laidFor, seed: asked.seed });

    const deal = openingDeal(laidFor, asked.dealt, asked, asked.limits, asked.deal().placements);
    const made = await this._server.make(asked.room, laidOf(deal, scriptsOf(asked)), asked.staged);

    if ('failure' in made) return made;

    keepLastRoom(settings);
    keepUnmadeRoom(undefined);
    this.reset();

    return { url: made.id };
  }
}
