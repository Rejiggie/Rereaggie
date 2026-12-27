import {
  ApplicationRef,
  EnvironmentInjector,
  Injectable,
  createComponent,
  inject,
  signal,
} from '@angular/core';
import type { ComponentRef } from '@angular/core';
import { faCircleInfo } from '@fortawesome/free-solid-svg-icons';
import type { WelcomeComponent } from './welcome.cmp';
import { takeFirstVisit } from './welcome.m';

@Injectable({ providedIn: 'root' })
export class WelcomeService {
  private readonly _app = inject(ApplicationRef);
  private readonly _injector = inject(EnvironmentInjector);
  private _window?: Promise<ComponentRef<WelcomeComponent>>;

  readonly isOpening = signal(false);

  readonly link = {
    act: () => void this.open(),
    icon: faCircleInfo,
    label: $localize`:@@welcome.open:What's different`,
  };

  atFirstVisit() {
    if (!takeFirstVisit()) return;

    this.isOpening.set(true);
    void this.open().finally(() => this.isOpening.set(false));
  }

  async open() {
    this._window ??= this.put();
    (await this._window).instance.visible.set(true);
  }

  private async put() {
    const { WelcomeComponent } = await import('./welcome.cmp');
    const hostElement = document.body.appendChild(document.createElement('rereaggie-welcome'));
    const window = createComponent(WelcomeComponent, { environmentInjector: this._injector, hostElement });

    this._app.attachView(window.hostView);

    return window;
  }
}
