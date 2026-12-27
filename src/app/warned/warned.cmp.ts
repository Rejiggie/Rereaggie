import {
  Component,
  LOCALE_ID,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { RoomDoorComponent } from 'rejiggie-client/room-door/room-door.cmp';
import { ReaggieServerService, ReaggieWarning } from '../server.svc';
import { timeLeftOf } from './warned.m';

@Component({
  selector: 'rereaggie-warned',
  templateUrl: './warned.cmp.html',
  imports: [ButtonModule, RoomDoorComponent],
})
export class WarnedComponent {
  private readonly _server = inject(ReaggieServerService);
  private readonly _locale = inject(LOCALE_ID);

  readonly askAgain = input<unknown>();
  readonly heeded = output();

  readonly warning = signal<ReaggieWarning | undefined>(undefined);

  readonly until = computed(() => {
    const left = timeLeftOf(this.warning()?.expiration);

    return left
      ? new Intl.RelativeTimeFormat(this._locale, { numeric: 'always' }).format(left.count, left.unit)
      : '';
  });

  constructor() {
    effect(() => {
      this.askAgain();
      untracked(() => this.ask());
    });
  }

  heed() {
    this._server.heedWarning().subscribe({
      next: () => {
        this.warning.set(undefined);
        this.heeded.emit();
      },
      error: () => undefined,
    });
  }

  private ask() {
    this._server.warning().subscribe({
      next: warning => this.warning.set(warning?.offense ? warning : undefined),
      error: () => undefined,
    });
  }
}
