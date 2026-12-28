import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  LOCALE_ID,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { Choice, ChoiceComponent } from 'rejiggie-client/choice/choice.cmp';
import { CreateRoomComponent } from 'rejiggie-client/create-room/create-room.cmp';
import { injectRoomMaking } from 'rejiggie-client/create-room/room-making';
import { SettingsOf } from 'rejiggie-client/last-rooms/last-rooms.m';
import { LastSettingsComponent } from 'rejiggie-client/last-rooms/last-settings/last-settings.cmp';
import { LayoutPickerComponent } from 'rejiggie-client/layout-picker/layout-picker.cmp';
import { PieceShapeComponent } from 'rejiggie-client/piece-shape/piece-shape.cmp';
import { PieceSwitchesComponent } from 'rejiggie-client/piece-switches/piece-switches.cmp';
import { PuzzlePickerComponent } from 'rejiggie-client/puzzle-picker/puzzle-picker.cmp';
import { isNothing } from 'rejiggie-client/puzzle-picker/staged.m';
import { sizeText } from 'rejiggie-client/puzzle-picker/upload.m';
import { RoomExampleComponent } from 'rejiggie-client/room-form/room-example/room-example.cmp';
import { RoomFormComponent } from 'rejiggie-client/room-form/room-form.cmp';
import { RoomNameComponent } from 'rejiggie-client/room-name/room-name.cmp';
import { RoomRulesComponent } from 'rejiggie-client/room-rules/room-rules.cmp';
import { Rule, Rules } from 'rejiggie-client/room-rules/room-rules.m';
import { CreateBlock } from 'rejiggie-client/services/new-room-draft.m';
import { SliderRowComponent } from 'rejiggie-client/slider-row/slider-row.cmp';
import { SwitchRowComponent } from 'rejiggie-client/switch-row/switch-row.cmp';
import { heldVideo } from 'rejiggie-client/tabletop/surface/picture-store';
import { TagFieldComponent } from 'rejiggie-client/tag-field/tag-field.cmp';
import { reaggieDraftServices } from '../../draft-services';
import { FilmPace, ownPace } from '../../film/film-time.m';
import {
  BackFit,
  FlippingRules,
  RoomChoice,
  SelfFlipping,
  StagedReaggie,
  StartFace,
  addressLimit,
  keyLimit,
  nameLimit,
  neededBy,
  secondsOf,
  selfFlipLimits,
  tagLimit,
  turnsAsOne,
  withFlips,
} from '../../making.m';
import { ReaggieDraftService } from '../../new-room-draft.svc';
import { reaggieAddress } from '../../origin';
import { oppositeRules } from '../../room/rules.m';
import { VideoChoicesComponent } from '../video-choices/video-choices.cmp';
import { heavy, tooHeavy, weightOf } from './weight.m';

interface ChoiceRow {
  choice: RoomChoice;
  isOpposite?: boolean;
  label: string;
  hint?: string;
}

const choicesOf: Partial<Record<Rule, readonly RoomChoice[]>> = {
  pre: ['hidePreview'],
  lock: ['nolock'],
  select: ['nomultisel', 'norect'],
  stacking: ['nostack'],
  votekick: ['votekick'],
  anonymous: ['forceanon'],
};

@Component({
  selector: 'rereaggie-new-jiggie-room',
  templateUrl: './new-jiggie-room.cmp.html',
  providers: [reaggieDraftServices],
  imports: [
    ChoiceComponent,
    CreateRoomComponent,
    FormsModule,
    InputTextModule,
    LastSettingsComponent,
    LayoutPickerComponent,
    NgTemplateOutlet,
    PieceShapeComponent,
    PieceSwitchesComponent,
    PuzzlePickerComponent,
    RoomExampleComponent,
    RoomFormComponent,
    RoomNameComponent,
    RoomRulesComponent,
    SliderRowComponent,
    SwitchRowComponent,
    TagFieldComponent,
    VideoChoicesComponent,
  ],
})
export class NewJiggieRoomComponent {
  private readonly _router = inject(Router);
  private readonly _making = injectRoomMaking();
  private readonly _locale = inject(LOCALE_ID);

  readonly draft = inject(ReaggieDraftService);

  readonly limits = { address: addressLimit, key: keyLimit, tags: tagLimit };
  readonly isTouch = matchMedia('(pointer: coarse)').matches;

  readonly creating = this._making.creating;
  readonly failure = this._making.failure;

  readonly picker = viewChild(PuzzlePickerComponent);
  readonly isReading = computed(() => this.picker()?.reading() ?? false);

  readonly previewing = signal(0);

  private readonly _picked = signal<number | undefined>(undefined);

  readonly exampleNote = $localize`:@@jiggieNew.example:An example. Add a picture to see your own pieces.`;

  readonly roomRows: readonly ChoiceRow[] = [
    { choice: 'listable', isOpposite: true, label: $localize`:@@newRoom.private:Private` },
    { choice: 'nsfw', label: $localize`:@@newRoom.nsfw:NSFW` },
    { choice: 'juke', label: $localize`:@@jiggieNew.juke:Jukebox` },
    { choice: 'jukemusic', label: $localize`:@@jiggieNew.jukemusic:Only music in the jukebox` },
    { choice: 'jigchan', label: $localize`:@@jiggieNew.jigchan:Allow Jig-chan` },
    ...(inject(reaggieAddress).isTheirSite
      ? [
          {
            choice: 'auth' as const,
            label: $localize`:@@jiggieNew.auth:Only players signed in with Twitch or Discord`,
          },
        ]
      : []),
    {
      choice: 'sd',
      label: $localize`:@@jiggieNew.selfDestruct:Delete the room afterwards`,
      hint: $localize`:@@jiggieNew.selfDestructHint:It's deleted once it's solved, or once everyone has left.`,
    },
  ];

  readonly solvingRules: readonly Rule[] = ['pre', 'lock', 'select', 'stacking'];
  readonly playerRules: readonly Rule[] = ['votekick', 'anonymous'];

  readonly pieceRows: readonly ChoiceRow[] = [
    { choice: 'square', label: $localize`:@@jiggieNew.square:Rectangular pieces` },
    { choice: 'mixsets', label: $localize`:@@jiggieNew.mixsets:Mix the pieces of all puzzles` },
    {
      choice: 'sticky',
      label: $localize`:@@jiggieNew.sticky:Pieces stick`,
      hint: $localize`:@@jiggieNew.stickyHint:You can't let go of your first two pieces until one of them joins.`,
    },
    {
      choice: 'rotting',
      label: $localize`:@@jiggieNew.rotting:Pieces fade`,
      hint: $localize`:@@jiggieNew.rottingHint:Joined pieces fade away in five minutes, unless another piece joins them.`,
    },
  ];

  private readonly _starts: Choice<StartFace>[] = [
    { value: 'random', label: $localize`:@@jiggieNew.startRandom:Random` },
    { value: 'front', label: $localize`:@@jiggieNew.startFront:Front` },
    { value: 'back', label: $localize`:@@jiggieNew.startBack:Back` },
  ];
  private readonly _startsAsOne = this._starts.slice(1);

  readonly selfFlips: Choice<SelfFlipping>[] = [
    { value: 'off', label: $localize`:@@jiggieNew.selfFlipOff:Never` },
    { value: 'on', label: $localize`:@@jiggieNew.selfFlipOn:Players can too` },
    { value: 'only', label: $localize`:@@jiggieNew.selfFlipOnly:Players can't` },
  ];

  readonly fits: Choice<BackFit>[] = [
    { value: 'pad', label: $localize`:@@jiggieNew.fitPad:Black edges` },
    { value: 'crop', label: $localize`:@@jiggieNew.fitCrop:Crop` },
    { value: 'stretch', label: $localize`:@@jiggieNew.fitStretch:Stretch` },
  ];

  readonly fittedLabel = $localize`:@@jiggieNew.fitted:Side that is fitted`;
  readonly fitted: Choice<FlippingRules['fitted']>[] = [
    { value: 'back', label: $localize`:@@jiggieNew.fitBack:Fit the back` },
    { value: 'front', label: $localize`:@@jiggieNew.fitFront:Fit the front` },
  ];

  readonly times = signal('');

  constructor() {
    this.draft.begin();

    const paste = this.draft.paste();
    const changes = inject(ChangeDetectorRef);

    afterNextRender(() => {
      void paste?.(files => this.picker()!.take(files as unknown as FileList)).then(() => {
        this.showTimes();
        changes.markForCheck();
      });
    });

    this.showTimes();
  }

  get isMany(): boolean {
    return this.draft.staged.length > (this.draft.flipping ? 2 : 1);
  }

  get hasNoPuzzles(): boolean {
    return this.hasNoPicture && !this.picker()?.steps().length;
  }

  get hasNoPicture(): boolean {
    return isNothing(this.draft.staged);
  }

  get rules(): Rules {
    return Object.fromEntries(
      Object.entries(choicesOf).map(([rule, choices]) => [
        rule,
        choices.every(choice => this.draft.isOn(choice)) !== oppositeRules.includes(rule as Rule),
      ]),
    );
  }

  setRule({ rule, isOn }: { rule: Rule; isOn: boolean }) {
    for (const choice of choicesOf[rule] ?? [])
      this.draft.choose(choice, isOn !== oppositeRules.includes(rule));
  }

  isOn(choice: RoomChoice): boolean {
    return this.draft.isOn(choice) && !this.needs(choice);
  }

  needs(choice: RoomChoice): string {
    switch (neededBy(choice, this.draft.room.choices)) {
      case 'juke':
        return $localize`:@@jiggieNew.needsJukebox:Turn on the jukebox first.`;
      case 'voronoi':
        return $localize`:@@jiggieNew.notVoronoi:Not for Voronoi pieces.`;
      default:
        return '';
    }
  }

  cutToLimit() {
    this.draft.name = this.draft.name.slice(0, nameLimit);
  }

  chooseSettings(whose: SettingsOf) {
    this.draft.chooseSettings(whose);
    this.pick(undefined);
  }

  get isInCells(): boolean {
    return this.draft.staged.every(({ voronoi = this.draft.voronoi }) => voronoi);
  }

  pieces(): number {
    return this.draft.shownPuzzles().reduce((sum, { rows, cols }) => sum + rows * cols, 0);
  }

  cellCounts(): number[] | undefined {
    const puzzles = this.draft.shownPuzzles();

    return puzzles.some(({ cells }) => cells) ? puzzles.map(({ rows, cols }) => rows * cols) : undefined;
  }

  weight(): { text: string; isTooHeavy: boolean } | undefined {
    const bytes = weightOf(this.draft.staged);

    if (bytes < heavy) return undefined;

    const memory = sizeText(bytes, this._locale);

    return {
      text: $localize`:@@jiggieNew.weight:These pictures take about ${memory}:memory: of memory.`,
      isTooHeavy: bytes >= tooHeavy,
    };
  }

  films(): { picture: string; name: string; pace: FilmPace }[] {
    return this.draft.staged.flatMap(({ picture, name = '' }) =>
      picture && heldVideo(picture) ? [{ picture, name, pace: this.draft.films[picture] ?? ownPace }] : [],
    );
  }

  play(picture: string, pace: FilmPace) {
    this.draft.films = { ...this.draft.films, [picture]: pace };
  }

  edit(row: number) {
    this.previewing.set(row);
    if (row !== this.selected) this.pick(row);
  }

  pick(row: number | undefined) {
    this._picked.set(row);
    this.showTimes();
  }

  get selected(): number | undefined {
    const row = this._picked();

    return this.draft.flipping && this.isMany && row !== undefined && row < this.draft.staged.length
      ? row - (row % 2)
      : undefined;
  }

  private get chosen(): StagedReaggie | undefined {
    return this.selected === undefined ? undefined : this.draft.staged[this.selected];
  }

  get flips(): FlippingRules {
    return this.chosen?.flips ?? this.draft.flips;
  }

  get ownFlips(): boolean {
    return !!this.chosen?.flips;
  }

  get flipsTitle(): string {
    if (this.selected === undefined) return $localize`:@@jiggieNew.flips:Flipping`;

    const puzzle = $localize`:@@puzzlePicker.selectPuzzle:Puzzle ${this.selected / 2 + 1}:number:`;

    return $localize`:@@jiggieNew.flipsOf:Flipping: ${puzzle}:puzzle:`;
  }

  flip(part?: Partial<FlippingRules>) {
    const flips = part && { ...this.flips, ...part };

    if (this.selected !== undefined) this.draft.staged = withFlips(this.draft.staged, this.selected, flips);
    else if (flips) this.draft.flips = flips;

    if (!part) this.showTimes();
  }

  get starts(): Choice<StartFace>[] {
    return turnsAsOne(this.flips) ? this._startsAsOne : this._starts;
  }

  get start(): StartFace {
    const { start } = this.flips;

    return start === 'random' && turnsAsOne(this.flips) ? 'front' : start;
  }

  time(text: string) {
    const every = secondsOf(text);

    this.times.set(text);

    if (every) this.flip({ every });
  }

  private showTimes() {
    this.times.set(this.flips.every.join(', '));
  }

  get badTimes(): boolean {
    return this.draft.flipping && this.flips.self !== 'off' && !secondsOf(this.times());
  }

  get block(): CreateBlock | undefined {
    const { count, least, most } = selfFlipLimits;

    return this.badTimes
      ? {
          why: $localize`:@@jiggieNew.badTimes:Enter up to ${count}:count: numbers from ${least}:least: to ${most}:most:, like 60, 20.`,
        }
      : this.draft.blockedBy(this.isReading());
  }

  openStudio() {
    this.draft.isStarted = true;

    void this._router.navigateByUrl('/new/studio');
  }

  onSubmit(): Promise<void> {
    return this.badTimes ? Promise.resolve() : this._making.make(this.isReading());
  }
}
