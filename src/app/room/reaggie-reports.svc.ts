import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ReportKind } from 'rejiggie-client/report-room/report-kinds.m';
import { ReportOutcome } from 'rejiggie-client/report-room/reports.svc';
import { reaggieCredentials } from '../credentials';
import { ReaggieServerService } from '../server.svc';

@Injectable()
export class ReaggieReportsService {
  private readonly _server = inject(ReaggieServerService);
  private readonly _credentials = inject(reaggieCredentials);

  async send(room: string, kind: ReportKind, reason: string): Promise<ReportOutcome> {
    try {
      await firstValueFrom(this._server.report(room, kind, reason));
    } catch {
      return 'failed';
    }

    this._credentials.markReported(room);

    return 'sent';
  }
}
