import { Component, computed, inject, input, output } from '@angular/core';
import { FaIconLibrary, FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { faCheck } from '@fortawesome/free-solid-svg-icons';
import { ReaggieBingoCard } from '../server.svc';
import { fullLines } from './card-lines.m';

@Component({
  selector: 'rereaggie-jiggie-card',
  templateUrl: './jiggie-card.cmp.html',
  imports: [FontAwesomeModule],
  host: { class: 'block [container-type:inline-size]' },
})
export class JiggieCardComponent {
  readonly grid = input.required<ReaggieBingoCard['grid']>();

  readonly chosen = input<number>();
  readonly picked = output<number>();

  readonly squares = computed(() => {
    const full = new Set(fullLines(this.grid()).flat());

    return this.grid().map((square, at) => ({ ...square, at, won: full.has(at) }));
  });

  constructor() {
    inject(FaIconLibrary).addIcons(faCheck);
  }
}
