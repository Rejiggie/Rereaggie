import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { reaggieFront } from '../reaggie-front';
import { showTabTitle } from '../tab-title';
import { WarnedComponent } from '../warned/warned.cmp';

@Component({
  template: '<router-outlet /><rereaggie-warned />',
  providers: [reaggieFront],
  imports: [RouterOutlet, WarnedComponent],
})
export class FramePage {
  constructor() {
    showTabTitle();
  }
}
