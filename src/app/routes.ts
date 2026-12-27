import { Route } from '@angular/router';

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

export const appRoutes: Route[] = [framed, { path: '**', redirectTo: 'rules' }];

export const pageAt: (address: string) => Route | undefined = () => {
  const [, path] = /^#\/([^?#]+)/.exec(location.hash) ?? [];

  if (!path) return framed;

  return framed.children?.some(child => child.path === path) ? framed : undefined;
};
