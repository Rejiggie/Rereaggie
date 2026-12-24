import { HttpErrorResponse } from '@angular/common/http';
import { InjectionToken, computed, signal } from '@angular/core';

export const refusedClose = 4403;

const refusals = [403, 429, 503];

/** Once their site itself refuses, nothing more is asked until the page is loaded again. */
export class ReaggieGate {
  private readonly _status = signal(0);

  readonly refused = computed(() => {
    const status = this._status();

    return status
      ? $localize`:@@jiggieLive.refused:jiggie.fun didn't let us in (error ${status}:status:). Reload to try again.`
      : '';
  });

  shut(status: number) {
    this._status.set(status || refusals[0]);
  }

  heed({ status, headers }: HttpErrorResponse) {
    if (refusals.includes(status) && headers.get('content-type')?.startsWith('text/html')) this.shut(status);
  }
}

export const reaggieGate = new InjectionToken<ReaggieGate>('reaggieGate', {
  providedIn: 'root',
  factory: () => new ReaggieGate(),
});
