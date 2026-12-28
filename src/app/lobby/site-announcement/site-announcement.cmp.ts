import { Component, computed, input, signal } from '@angular/core';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { faBullhorn, faXmark } from '@fortawesome/free-solid-svg-icons';
import { storedText, storeText } from 'rejiggie-client/stored/stored';
import { ReaggieCounts } from '../../server.svc';

const hiddenKey = 'rejiggie-reaggie-announcement';

@Component({
  selector: 'rereaggie-site-announcement',
  templateUrl: './site-announcement.cmp.html',
  imports: [FontAwesomeModule],
})
export class SiteAnnouncementComponent {
  readonly said = input.required<ReaggieCounts>();

  readonly horn = faBullhorn;
  readonly close = faXmark;

  private readonly _time = computed(
    () => this.said().announcement_time || this.said().announcement_timestamp || 0,
  );
  private readonly _hidden = signal(storedText(hiddenKey));

  readonly isHidden = computed(() => this._hidden() === `${this._time()}`);

  hide() {
    storeText(hiddenKey, `${this._time()}`);
    this._hidden.set(`${this._time()}`);
  }

  show() {
    storeText(hiddenKey, undefined);
    this._hidden.set(undefined);
  }
}
