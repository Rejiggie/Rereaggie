import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { reaggieRoom } from '../room-store';
import { RunningText } from './effects.m';

@Component({
  selector: 'rereaggie-board-effects',
  templateUrl: './board-effects.cmp.html',
  styleUrl: './board-effects.cmp.scss',
  host: { class: 'pointer-events-none fixed inset-0 block overflow-hidden', 'aria-hidden': 'true' },
})
export class BoardEffectsComponent {
  readonly texts = signal<readonly { text: string; top: string; size: string }[]>([]);

  constructor() {
    inject(reaggieRoom)
      .runningTexts.pipe(takeUntilDestroyed())
      .subscribe(text => this.run(text));
  }

  ended(run: object) {
    this.texts.update(texts => texts.filter(text => text !== run));
  }

  private run({ text, top, size }: RunningText) {
    const high = Math.trunc(size);

    this.texts.update(texts => [
      ...texts,
      { text, top: `calc(${Math.trunc(top)}% - ${high}vh)`, size: `${high}vh` },
    ]);
  }
}
