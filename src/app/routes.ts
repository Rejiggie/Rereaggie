import { Route } from '@angular/router';

const framed: Route = {
  path: '',
  loadComponent: () => import('./frame/frame.p').then(m => m.FramePage),
  children: [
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
