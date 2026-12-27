import '@angular/compiler';
import { Injector } from '@angular/core';
import { of } from 'rxjs';
import { reaggieCredentials } from '../../app/credentials';
import { JiggieCardService } from '../../app/jiggie-card/jiggie-card.svc';
import { reaggieLive } from '../../app/origin';
import { ReaggieServerService } from '../../app/server.svc';

describe('the code of a bingo card', () => {
  const squares = [{ id: 'cond-1', condition: 'Tea', checked: false }];

  const made = (bingoToken: string, grid: object[], emptyCardAt = 0) => {
    const credentials = { bingoToken, emptyCardAt };
    const bingoCard = jest.fn((code: string) => of({ token: code || 'new card', editable: true, grid }));
    const service = Injector.create({
      providers: [
        { provide: reaggieCredentials, useValue: credentials },
        { provide: reaggieLive, useValue: false },
        { provide: ReaggieServerService, useValue: { bingoCard } },
        JiggieCardService,
      ],
    }).get(JiggieCardService);

    return { bingoCard, credentials, service };
  };

  it('is kept when asked, and not when only looked at', async () => {
    const { credentials, service } = made('', squares);

    await service.show('juno card');
    expect(credentials.bingoToken).toBe('');

    await service.show('juno card', true);
    expect(credentials.bingoToken).toBe('juno card');
  });

  it('is not kept for a new card without squares, which still shows', async () => {
    const { bingoCard, credentials, service } = made('', []);

    await service.show('', true);

    expect(credentials.bingoToken).toBe('');
    expect(service.card()).toMatchObject({ token: 'new card', grid: [] });
    expect(bingoCard).toHaveBeenCalledTimes(1);
  });

  it('is forgotten once its card turns out to have no squares, however it was asked', async () => {
    for (const keeps of [true, false]) {
      const { bingoCard, credentials, service } = made('juno card', []);

      await service.show('juno card', keeps);

      expect(credentials.bingoToken).toBe('');
      expect(bingoCard).toHaveBeenCalledTimes(1);
    }
  });

  it('is asked for anew once a day while there are no squares, and the line shows without asking', async () => {
    jest.useFakeTimers({ now: Date.UTC(2026, 11, 25, 12) });

    const { bingoCard, credentials, service } = made('', []);

    expect(service.restsEmpty()).toBe(false);
    await service.show('', true);

    const later = made('', [], credentials.emptyCardAt);

    jest.advanceTimersByTime(23 * 3_600_000);
    expect(later.service.restsEmpty()).toBe(true);
    expect(later.service.card()?.grid).toEqual([]);
    expect(later.bingoCard).not.toHaveBeenCalled();

    jest.advanceTimersByTime(2 * 3_600_000);
    expect(later.service.restsEmpty()).toBe(false);
    expect(bingoCard).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });

  it('does not wait a day after an old card without squares, nor after a new one with them', async () => {
    const stuck = made('juno card', []);

    await stuck.service.show('juno card', true);
    expect(stuck.service.restsEmpty()).toBe(false);

    const lucky = made('', squares, Date.now());

    expect(lucky.service.restsEmpty()).toBe(true);
    await lucky.service.show('', true);
    expect(lucky.service.restsEmpty()).toBe(false);
    expect(lucky.credentials.bingoToken).toBe('new card');
  });

  it('stays when the card of somebody else has no squares', async () => {
    const { credentials, service } = made('juno card', []);

    await service.show('vesper card', true);

    expect(credentials.bingoToken).toBe('juno card');
  });
});
