import '@angular/compiler';
import { Injector, runInInjectionContext, signal } from '@angular/core';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { BehaviorSubject } from 'rxjs';
import { reaggieCredentials } from '../../app/credentials';
import { JiggieCardService } from '../../app/jiggie-card/jiggie-card.svc';
import { BingoPage } from '../../app/bingo/bingo.p';
import { ReaggieServerService } from '../../app/server.svc';

jest.mock('@fortawesome/angular-fontawesome', () => ({
  FaIconLibrary: class {},
  FontAwesomeModule: class {},
}));
jest.mock('@openng/optimus-ui/button', () => ({ ButtonModule: class {} }));
jest.mock('@openng/optimus-ui/inputtext', () => ({ InputTextModule: class {} }));
jest.mock('@openng/optimus-ui/select', () => ({ SelectModule: class {} }));
jest.mock('rejiggie-client/account/picture-field/picture-field.cmp', () => ({
  PictureFieldComponent: class {},
}));
jest.mock('rejiggie-client/page-header/page-header.cmp', () => ({ PageHeaderComponent: class {} }));
jest.mock('rejiggie-client/pages/lobby/footer/footer.cmp', () => ({ FooterComponent: class {} }));
jest.mock('rejiggie-client/pointer-note/barred.dir', () => ({ PointerNoteDirective: class {} }));
jest.mock('../../app/jiggie-card/jiggie-card.cmp', () => ({ JiggieCardComponent: class {} }));

describe('BingoPage', () => {
  let address: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let shown: [code: string, isKept: boolean][];

  function openWith(bingoToken: string): BingoPage {
    const injector = Injector.create({
      providers: [
        { provide: ActivatedRoute, useValue: { queryParamMap: address } },
        {
          provide: Router,
          useValue: { navigate: () => Promise.resolve(address.next(convertToParamMap({}))) },
        },
        { provide: FaIconLibrary, useValue: { addIcons: () => undefined } },
        { provide: ReaggieServerService, useValue: {} },
        { provide: reaggieCredentials, useValue: { bingoToken } },
        {
          provide: JiggieCardService,
          useValue: {
            card: signal(undefined),
            lines: signal([]),
            follow: () => () => undefined,
            news: () => [],
            restsEmpty: () => !bingoToken,
            show: (code: string, isKept: boolean) => {
              shown.push([code, isKept]);

              return Promise.resolve({ token: code, grid: [{ id: 'one' }] });
            },
          },
        },
      ],
    });

    return runInInjectionContext(injector, () => new BingoPage());
  }

  const settled = () => new Promise(resolve => setTimeout(resolve));

  beforeEach(() => {
    address = new BehaviorSubject(convertToParamMap({}));
    shown = [];
  });

  it('shows the card of a link that is opened while the page is already there', async () => {
    const page = openWith('own');

    await settled();
    address.next(convertToParamMap({ token: ' theirs ' }));
    await settled();

    expect(shown).toEqual([
      ['own', true],
      ['theirs', false],
    ]);
    expect(page.code()).toBe('theirs');
  });

  it('asks once for the card of the link it is opened with, and keeps it when this browser has none', async () => {
    address.next(convertToParamMap({ token: 'theirs' }));
    openWith('');
    await settled();

    expect(shown).toEqual([['theirs', true]]);
  });

  it('asks for nothing without a code', async () => {
    openWith('');
    await settled();

    expect(shown).toEqual([]);
  });
});
