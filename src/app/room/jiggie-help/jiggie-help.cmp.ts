import { Component, inject } from '@angular/core';
import { PointerNotes } from 'rejiggie-client/pointer-note/pointer-note.svc';
import { isSolo } from '../../solo/solo.m';
import { reaggieRoom } from '../room-store';

@Component({
  selector: 'rereaggie-jiggie-help',
  templateUrl: './jiggie-help.cmp.html',
  host: { class: 'contents' },
})
export class JiggieHelpComponent {
  private readonly _store = inject(reaggieRoom);

  readonly byTouch = inject(PointerNotes).byTouch;
  readonly hasServer = () => !isSolo(this._store.roomId());
}
