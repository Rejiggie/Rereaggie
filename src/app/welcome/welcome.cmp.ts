import { Component, LOCALE_ID, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FaIconLibrary, FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import {
  faBug,
  faCube,
  faGaugeHigh,
  faKey,
  faLanguage,
  faMemory,
  faPuzzlePiece,
  faTableCells,
  faTableColumns,
  faWifi,
} from '@fortawesome/free-solid-svg-icons';
import { DialogComponent } from 'rejiggie-client/dialog/dialog.cmp';
import { languageChooser } from 'rejiggie-client/language/choose-language';
import type { Language } from 'rejiggie-client/language/language.m';
import { LanguageSelectComponent } from 'rejiggie-client/language/language-select/language-select.cmp';
import { feedbackRoom } from '../contact';
import { rereaggieHome, roomPath } from '../home';
import { welcomeAgain } from './welcome.m';

@Component({
  selector: 'rereaggie-welcome',
  templateUrl: './welcome.cmp.html',
  imports: [DialogComponent, FontAwesomeModule, LanguageSelectComponent, RouterLink],
})
export class WelcomeComponent {
  readonly visible = signal(false);

  private readonly _home = inject(rereaggieHome);
  private readonly _keepLanguage = languageChooser();

  readonly feedbackPath = roomPath(this._home, feedbackRoom);
  readonly accountPath = roomPath(this._home, 'account');
  readonly accountIcon = faKey;
  readonly bugIcon = faBug;
  readonly language = inject(LOCALE_ID) as Language;

  readonly points = [
    {
      icon: faGaugeHigh,
      name: $localize`:@@welcome.speed:Speed.`,
      text: $localize`:@@welcome.speedText:This was one of the main goals. Rooms open faster, especially large ones.`,
    },
    {
      icon: faMemory,
      name: $localize`:@@welcome.memory:Less memory.`,
      text: $localize`:@@welcome.memoryText:Large rooms use a lot less, so phones and older computers can show more puzzles.`,
    },
    {
      icon: faCube,
      name: $localize`:@@welcome.graphics:A fresh look.`,
      text: $localize`:@@welcome.graphicsText:The whole application is redesigned. Pieces look like real cardboard, with thickness and shadows. The table has new high-quality textures.`,
    },
    {
      icon: faTableCells,
      name: $localize`:@@welcome.studio:New studio.`,
      text: $localize`:@@welcome.studioText:The board studio, where you lay out a new room, is completely redesigned. You see every change right away and can drag the pieces where you want them.`,
    },
    {
      icon: faPuzzlePiece,
      name: $localize`:@@welcome.features:Same features.`,
      text: $localize`:@@welcome.featuresText:Everything you know from jiggie.fun should be here too, but it can be in a different menu.`,
    },
    {
      icon: faTableColumns,
      name: $localize`:@@welcome.setup:Your own setup.`,
      text: $localize`:@@welcome.setupText:You can move, resize or hide every panel, and pick your own colors. It's all in the User settings.`,
    },
    {
      icon: faWifi,
      name: $localize`:@@welcome.connection:Lost connection.`,
      text: $localize`:@@welcome.connectionText:You can keep playing for up to five minutes. Your moves are sent when it's back.`,
    },
    {
      icon: faLanguage,
      name: $localize`:@@welcome.languages:Languages.`,
      text: $localize`:@@welcome.languagesText:The page comes in multiple languages and can translate the chat for you.`,
    },
  ];

  constructor() {
    inject(FaIconLibrary).addIcons(
      faBug,
      faCube,
      faGaugeHigh,
      faKey,
      faLanguage,
      faMemory,
      faPuzzlePiece,
      faTableCells,
      faTableColumns,
      faWifi,
    );
  }

  chooseLanguage(language: Language) {
    if (language !== this.language) welcomeAgain();

    this._keepLanguage(language);
  }
}
