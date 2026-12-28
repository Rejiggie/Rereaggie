import '@angular/compiler';
import { Injector } from '@angular/core';
import { of, throwError } from 'rxjs';
import { reaggieCredentials } from '../../app/credentials';
import { ReaggieReportsService } from '../../app/room/reaggie-reports.svc';
import { ReaggieServerService } from '../../app/server.svc';

describe('the report of a jiggie.fun room', () => {
  const report = jest.fn();
  const markReported = jest.fn();

  function reports() {
    return Injector.create({
      providers: [
        { provide: ReaggieReportsService, deps: [] },
        { provide: ReaggieServerService, useValue: { report } },
        { provide: reaggieCredentials, useValue: { markReported } },
      ],
    }).get(ReaggieReportsService);
  }

  beforeEach(() => jest.resetAllMocks());

  it('goes to jiggie.fun and is remembered', async () => {
    report.mockReturnValue(of(undefined));

    await expect(reports().send('room', 'drawn', 'why')).resolves.toBe('sent');
    expect(report).toHaveBeenCalledWith('room', 'drawn', 'why');
    expect(markReported).toHaveBeenCalledWith('room');
  });

  it('is not remembered when it fails', async () => {
    report.mockReturnValue(throwError(() => new Error()));

    await expect(reports().send('room', 'drawn', 'why')).resolves.toBe('failed');
    expect(markReported).not.toHaveBeenCalled();
  });
});
