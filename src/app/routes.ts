import { Route } from '@angular/router';

const lobby: Route = {
  path: '',
  loadComponent: () => import('./lobby/jiggie-lobby.p').then(m => m.JiggieLobbyPage),
};

const room: Route = {
  path: ':room',
  loadComponent: () => import('./room/jiggie.p').then(m => m.JiggiePage),
};

const framed: Route = {
  path: '',
  loadComponent: () => import('./frame/frame.p').then(m => m.FramePage),
  children: [
    { path: 'account', loadComponent: () => import('./account/account.p').then(m => m.AccountPage) },
    { path: 'puzzles', loadComponent: () => import('./puzzles/puzzles.p').then(m => m.PuzzlesPage) },
    { path: 'bingo', loadComponent: () => import('./bingo/bingo.p').then(m => m.BingoPage) },
    {
      path: 'lorecomics',
      loadComponent: () => import('rejiggie-client/pages/lore/lore.p').then(m => m.LorePage),
    },
    {
      path: 'rules',
      loadComponent: () => import('rejiggie-client/pages/rules/rules.p').then(m => m.RulesPage),
    },
  ],
};

const studio: Route = {
  path: 'new/studio',
  loadChildren: () => import('./studio/studio.routes').then(m => m.studioRoutes),
};

const clone: Route = {
  path: 'clone/:key',
  loadComponent: () => import('rejiggie-client/pages/clone/clone.p').then(m => m.ClonePage),
};

export const appRoutes: Route[] = [lobby, framed, studio, clone, room, { path: '**', redirectTo: '' }];

export const pageAt: (address: string) => Route | undefined = () => {
  const [, path] = /^#\/([^?#]+)/.exec(location.hash) ?? [];

  if (!path) return lobby;
  if (path === studio.path) return undefined;
  if (path.startsWith('clone/')) return clone;

  return framed.children?.some(child => child.path === path) ? framed : room;
};
