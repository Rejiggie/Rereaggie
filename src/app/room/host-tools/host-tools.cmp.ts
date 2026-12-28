import { Component, computed, inject, linkedSignal, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputNumberModule } from '@openng/optimus-ui/inputnumber';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { CheckRowComponent } from 'rejiggie-client/check-row/check-row.cmp';
import { DialogComponent } from 'rejiggie-client/dialog/dialog.cmp';
import { BarredDirective } from 'rejiggie-client/pointer-note/barred.dir';
import { PointerNoteDirective } from 'rejiggie-client/pointer-note/pointer-note.dir';
import { QuestionComponent } from 'rejiggie-client/question/question.cmp';
import { RoomRulesComponent } from 'rejiggie-client/room-rules/room-rules.cmp';
import { Rule, Rules } from 'rejiggie-client/room-rules/room-rules.m';
import { SwitchRowComponent } from 'rejiggie-client/switch-row/switch-row.cmp';
import { TableResizeService } from 'rejiggie-client/table-resize/table-resize.svc';
import { ReaggieHubService } from '../../transport/transport-reaggie.svc';
import { rereaggieHome, roomPath } from '../../home';
import { nameLimit } from '../../making.m';
import { rightLabels } from '../../right-labels';
import { ReaggieRight, isHost, reaggieRights, rightsOf } from '../../rights.m';
import { injectHeard } from '../heard';
import { reaggieRoom } from '../room-store';
import { ReaggieFlags, flagsOf, oppositeRules, optionsOf } from '../rules.m';
import { hostReasons, needsRight } from './host-reasons';

const flagsOfRule = {
  pre: ['hidePreview'],
  lock: ['nolockunlock'],
  select: ['nomultiselect', 'norectselect'],
  stacking: ['nostack'],
  votekick: ['votekick'],
} as const satisfies Partial<Record<Rule, readonly (keyof ReaggieFlags)[]>>;

type HostRule = keyof typeof flagsOfRule;

@Component({
  selector: 'rereaggie-host-tools',
  templateUrl: './host-tools.cmp.html',
  imports: [
    BarredDirective,
    PointerNoteDirective,
    FormsModule,
    ButtonModule,
    CheckRowComponent,
    InputNumberModule,
    InputTextModule,
    RouterLink,
    SwitchRowComponent,
    DialogComponent,
    QuestionComponent,
    RoomRulesComponent,
  ],
})
export class HostToolsComponent {
  private readonly _desk = inject(ReaggieHubService);
  private readonly _isHeard = injectHeard();
  private readonly _store = inject(reaggieRoom);
  private readonly _tableResize = inject(TableResizeService);
  private readonly _question = viewChild.required(QuestionComponent);

  readonly deleteText = $localize`:@@jiggieHost.delete:Delete the room`;

  readonly accountPath = roomPath(inject(rereaggieHome), 'account');
  readonly visible = this._store.settingsOpen;
  readonly maxName = nameLimit;
  private readonly _roomName = computed(() => this._store.room()?.name ?? '');
  readonly name = linkedSignal(() => this._roomName());
  readonly slowSeconds = signal(15);
  readonly unsent = signal(0);

  readonly hasCode = computed(
    () => !!this._store.users().find(user => user.id === this._store.me())?.hasToken,
  );

  readonly alsoInLaterRooms = signal(false);

  readonly chosen = signal<number | undefined>(undefined);
  readonly ticked = signal<ReaggieRight[]>([]);

  readonly rights = this._store.rights;
  readonly flags = computed(() => flagsOf({ ...this._store.room() }));

  readonly reasons = hostReasons;
  readonly hostOnly = computed(() =>
    this.rights().size === reaggieRights.length ? '' : hostReasons.hostOnly,
  );
  readonly nsfw = computed(() => !!this._store.room()?.nsfw);
  readonly isPrivate = computed(() => typeof this._store.room()?.key !== 'string');

  readonly hostRules = Object.keys(flagsOfRule) as HostRule[];
  readonly rules = computed((): Rules => {
    const flags = this.flags();

    return Object.fromEntries(
      this.hostRules.map(rule => [
        rule,
        flagsOfRule[rule].some(flag => flags[flag]) !== oppositeRules.includes(rule),
      ]),
    );
  });
  readonly barredRules = computed(() => {
    const reason = this.without('ChangeRoomSettings');

    return reason ? Object.fromEntries(this.hostRules.map(rule => [rule, reason])) : {};
  });

  readonly rightLabels = rightLabels;

  readonly others = computed(() =>
    this._store
      .users()
      .filter(user => user.id !== this._store.me())
      .map(user => ({
        id: user.id,
        name: user.name,
        color: user.color,
        held: rightsOf(user.isHost),
        hasCode: !!user.hasToken,
      })),
  );

  readonly givable = computed(() => {
    const held = this.others().find(user => user.id === this.chosen())?.held;

    return held ? reaggieRights.filter(right => this.rights().has(right) && !held.has(right)) : [];
  });

  may(right: ReaggieRight): boolean {
    return this.rights().has(right);
  }

  without(right: ReaggieRight): string {
    return this.may(right) ? '' : needsRight(right);
  }

  isHost(held: ReadonlySet<ReaggieRight>): boolean {
    return isHost(held);
  }

  setRule({ rule, isOn }: { rule: Rule; isOn: boolean }) {
    const flags = flagsOfRule[rule as HostRule];
    const isSet = isOn !== oppositeRules.includes(rule);

    this.setFlags(Object.fromEntries(flags.map(flag => [flag, isSet])));
  }

  setFlag(flag: keyof ReaggieFlags, on: boolean) {
    this.setFlags({ [flag]: on });
  }

  private setFlags(changed: ReaggieFlags) {
    if (this._isHeard()) this._desk.send(optionsOf({ ...this.flags(), ...changed }));
    else this.putBack();
  }

  togglePrivate() {
    if (!this.command('/togglepublic')) this.putBack();
  }

  /** A switch turns by itself, so it is made anew to show what the room still has. */
  private putBack() {
    this.unsent.update(times => times + 1);
  }

  rename() {
    const name = this.name().trim();

    if (name && name !== this._store.room()?.name && this._isHeard())
      this._desk.send(optionsOf(this.flags(), name));
  }

  command(text: string): boolean {
    if (!this._isHeard()) return false;

    this._desk.say(text);

    return true;
  }

  unblockAll() {
    if (this._isHeard()) this._desk.send({ type: 'unkickall' });
  }

  markNsfw() {
    if (this.command('/setnsfw')) this._store.room.update(room => room && { ...room, nsfw: true });
  }

  tidyUp() {
    if (!this._isHeard()) return;

    this._desk.send({ type: 'cleanup_layout' });
    this.visible.set(false);
  }

  resizeTable() {
    if (!this._isHeard()) return;

    this.visible.set(false);
    this._tableResize.start();
  }

  choose(id: number) {
    this.chosen.set(this.chosen() === id ? undefined : id);
    this.alsoInLaterRooms.set(false);
    this.ticked.set([]);
  }

  give(id: number) {
    const rights = this.ticked();

    if (!rights.length || !this._isHeard()) return;

    this.command(`/delegateid ${rights.join(',')} ${id}`);

    if (this.alsoInLaterRooms()) this.command(`/trustid ${id} ${rights.join(' ')}`);

    this.ticked.set([]);
  }

  tick(right: ReaggieRight, on: boolean) {
    this.ticked.update(rights => (on ? [...rights, right] : rights.filter(other => other !== right)));
  }

  confirmDelete() {
    this._question().ask({
      header: this.deleteText,
      message: $localize`:@@jiggieHost.deleteSure:Delete this room for everyone? This can't be undone.`,
      yes: $localize`:@@jiggieHost.deleteYes:Delete it`,
      act: () => {
        if (this.command('/del')) this.visible.set(false);
      },
    });
  }
}
