import { bootstrapApplication } from '@angular/platform-browser';
import { App } from 'rejiggie-client/app';
import { fetchPage } from 'rejiggie-client/app.ahead';
import { providers } from './app/providers';
import { pageAt } from './app/routes';
import { WelcomeService } from './app/welcome/welcome.svc';

fetchPage(pageAt(location.hash));

bootstrapApplication(App, { providers })
  .then(app => app.injector.get(WelcomeService).atFirstVisit())
  .catch(error => console.error(error));
