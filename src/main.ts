import { registerLocaleData } from '@angular/common';
import { loadTranslations } from '@angular/localize';
import { type Language, browserLanguage, storedLanguage } from 'rejiggie-client/language/language.m';
import { textsOf } from 'rejiggie-client/language/texts';
import { storedText } from 'rejiggie-client/stored/stored';
import { hearOffer } from './app/install/offer';
import { ownTextsOf } from './app/own-texts';

const formats: Record<Exclude<Language, 'en-US'>, () => Promise<{ default: unknown }>> = {
  'en-GB': () => import('@angular/common/locales/en-GB'),
  es: () => import('@angular/common/locales/es'),
  fr: () => import('@angular/common/locales/fr'),
  'pt-PT': () => import('@angular/common/locales/pt-PT'),
  de: () => import('@angular/common/locales/de'),
  it: () => import('@angular/common/locales/it'),
  pl: () => import('@angular/common/locales/pl'),
  uk: () => import('@angular/common/locales/uk'),
  nl: () => import('@angular/common/locales/nl'),
  ro: () => import('@angular/common/locales/ro'),
  ru: () => import('@angular/common/locales/ru'),
};

async function load(language: Exclude<Language, 'en-US'>): Promise<void> {
  const [texts, ownTexts, { default: format }] = await Promise.all([
    textsOf(language),
    ownTextsOf(language),
    formats[language](),
  ]);

  loadTranslations({ ...texts, ...ownTexts });
  registerLocaleData(format);
}

hearOffer(window);

/** Settled before any of the app's modules runs: their texts are translated as they load. */
async function start(): Promise<void> {
  const language = storedLanguage(storedText('rejiggie-settings')) ?? browserLanguage(navigator.languages);

  document.documentElement.lang = language;

  if (language !== 'en-US') await load(language);

  await import('./bootstrap');
}

void start();
