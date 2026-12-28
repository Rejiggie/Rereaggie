import { Route } from '@angular/router';
import { StudioRules, studioRules } from 'rejiggie-client/pages/studio/studio-rules';
import { reaggieDraftServices } from '../draft-services';

const rules: StudioRules = {
  form: { path: '/', fragment: 'new' },
  picturesOnly: true,
  canWait: true,
  hasOneShape: true,
  hasOwnCells: true,
};

export const studioRoutes: Route[] = [
  {
    path: '',
    providers: [...reaggieDraftServices, { provide: studioRules, useValue: rules }],
    loadComponent: () => import('rejiggie-client/pages/studio/studio.p').then(m => m.StudioPage),
  },
];
