import { britishTranslations } from 'rejiggie-client/language/british.m';
import type { Language } from 'rejiggie-client/language/language.m';
import type { Texts } from 'rejiggie-client/language/texts';

const files: Record<Exclude<Language, 'en-US'>, () => Promise<Texts>> = {
  'en-GB': async () => britishTranslations((await import('../locale/messages.json')).default.translations),
  es: async () => (await import('../locale/messages.es.json')).default.translations,
  fr: async () => (await import('../locale/messages.fr.json')).default.translations,
  'pt-PT': async () => (await import('../locale/messages.pt-PT.json')).default.translations,
  de: async () => (await import('../locale/messages.de.json')).default.translations,
  it: async () => (await import('../locale/messages.it.json')).default.translations,
  pl: async () => (await import('../locale/messages.pl.json')).default.translations,
  uk: async () => (await import('../locale/messages.uk.json')).default.translations,
  nl: async () => (await import('../locale/messages.nl.json')).default.translations,
  ro: async () => (await import('../locale/messages.ro.json')).default.translations,
  ru: async () => (await import('../locale/messages.ru.json')).default.translations,
};

export function ownTextsOf(language: Exclude<Language, 'en-US'>): Promise<Texts> {
  return files[language]();
}
