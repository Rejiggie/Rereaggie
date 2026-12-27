import { Component, inject } from '@angular/core';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { faHardDrive } from '@fortawesome/free-solid-svg-icons';
import { PageHeaderComponent } from 'rejiggie-client/page-header/page-header.cmp';
import { FooterComponent } from 'rejiggie-client/pages/lobby/footer/footer.cmp';
import { SoloListComponent } from 'rejiggie-client/solo/solo-list/solo-list.cmp';
import { rereaggieHome, roomPath } from '../home';
import { SoloRoomsService } from '../solo/solo-rooms.svc';

@Component({
  templateUrl: './puzzles.p.html',
  imports: [FooterComponent, PageHeaderComponent, SoloListComponent],
})
export class PuzzlesPage {
  private readonly _home = inject(rereaggieHome);

  readonly rooms = inject(SoloRoomsService);
  readonly pathOf = (id: string) => roomPath(this._home, id);

  constructor() {
    inject(FaIconLibrary).addIcons(faHardDrive);
  }
}
