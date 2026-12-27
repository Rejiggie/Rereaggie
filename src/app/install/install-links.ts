import { computed } from '@angular/core';
import { faDownload } from '@fortawesome/free-solid-svg-icons';
import type { Front } from 'rejiggie-client/front/front';
import { offer } from './offer';

export type FrontLink = NonNullable<Front['links']>[number];

export const installLinks = computed((): readonly FrontLink[] => {
  const prompt = offer();
  const act = () => {
    offer.set(undefined);
    void prompt?.prompt();
  };

  return prompt ? [{ act, icon: faDownload, label: $localize`:@@install.app:Install as an app` }] : [];
});
