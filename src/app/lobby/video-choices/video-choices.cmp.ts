import {
  Component,
  ElementRef,
  LOCALE_ID,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { formatNumber } from '@angular/common';
import { SliderRowComponent } from 'rejiggie-client/slider-row/slider-row.cmp';
import { SwitchRowComponent } from 'rejiggie-client/switch-row/switch-row.cmp';
import { heldVideo } from 'rejiggie-client/tabletop/surface/picture-store';
import { FilmPace, ownPace, slowestSpeed, speedAt, speedPlace } from '../../film/film-time.m';

let nextId = 0;

@Component({
  selector: 'rereaggie-video-choices',
  templateUrl: './video-choices.cmp.html',
  imports: [SliderRowComponent, SwitchRowComponent],
  host: { class: 'flex min-w-0 flex-col gap-2' },
})
export class VideoChoicesComponent {
  private readonly _locale = inject(LOCALE_ID);
  private readonly _video = viewChild<ElementRef<HTMLVideoElement>>('video');

  readonly picture = input.required<string>();
  readonly pace = input<FilmPace>(ownPace);

  readonly changed = output<FilmPace>();

  readonly id = `video-choices-${nextId++}`;
  readonly slowest = speedPlace(slowestSpeed);
  readonly seconds = signal(0);

  readonly place = computed(() => speedPlace(this.pace().speed));
  readonly speedText = computed(() =>
    this.pace().speed < 0.1
      ? `1/${Math.round(1 / this.pace().speed)}`
      : `${formatNumber(this.pace().speed, this._locale, '1.0-2')}×`,
  );
  readonly holdText = computed(() => `${formatNumber(this.pace().hold ?? 0, this._locale, '1.1-1')} s`);

  constructor() {
    effect(onCleanup => {
      const video = this._video()?.nativeElement;
      const file = heldVideo(this.picture());

      if (!video || !file) return;

      const url = URL.createObjectURL(file);

      video.src = url;
      onCleanup(() => URL.revokeObjectURL(url));
    });

    effect(() => {
      const video = this._video()?.nativeElement;

      if (video && this.seconds()) video.currentTime = this.pace().hold ?? 0;
    });
  }

  slide(place: number) {
    this.changed.emit({ ...this.pace(), speed: speedAt(place) });
  }

  standStill(still: boolean) {
    const { speed, resets } = this.pace();

    this.changed.emit({ speed, resets, ...(still ? { hold: 0 } : {}) });
  }
}
