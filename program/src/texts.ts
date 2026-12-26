export interface Texts {
  newer: string;
  title: string;
  taken: string;
  remedy: string;
}

const texts: Record<string, Texts> = {
  en: {
    newer: 'Version {version} is out',
    title: "Re:reaggie can't start yet",
    taken: 'Another program on this computer uses the address that Re:reaggie needs, {address}.',
    remedy:
      'Close that program, or restart the computer. This page goes on by itself once the address is free.',
  },
  nl: {
    newer: 'Versie {version} is uit',
    title: 'Re:reaggie kan nog niet starten',
    taken: 'Een ander programma op deze computer gebruikt het adres dat Re:reaggie nodig heeft, {address}.',
    remedy:
      'Sluit dat programma, of start de computer opnieuw op. Deze pagina gaat vanzelf verder zodra het adres vrij is.',
  },
  de: {
    newer: 'Version {version} ist da',
    title: 'Re:reaggie kann noch nicht starten',
    taken: 'Ein anderes Programm auf diesem Computer benutzt die Adresse, die Re:reaggie braucht: {address}.',
    remedy:
      'Schließ das Programm oder starte den Computer neu. Diese Seite macht von selbst weiter, sobald die Adresse frei ist.',
  },
  fr: {
    newer: 'La version {version} est sortie',
    title: 'Re:reaggie ne peut pas encore démarrer',
    taken: "Un autre programme de cet ordinateur utilise l'adresse dont Re:reaggie a besoin, {address}.",
    remedy:
      "Ferme ce programme ou redémarre l'ordinateur. Cette page continue d'elle-même dès que l'adresse est libre.",
  },
  es: {
    newer: 'Ya está la versión {version}',
    title: 'Re:reaggie todavía no puede empezar',
    taken: 'Otro programa de este ordenador usa la dirección que Re:reaggie necesita, {address}.',
    remedy:
      'Cierra ese programa o reinicia el ordenador. Esta página sigue sola en cuanto la dirección quede libre.',
  },
  it: {
    newer: 'È uscita la versione {version}',
    title: 'Re:reaggie non può ancora partire',
    taken: "Un altro programma su questo computer usa l'indirizzo che serve a Re:reaggie, {address}.",
    remedy:
      "Chiudi quel programma o riavvia il computer. Questa pagina va avanti da sola appena l'indirizzo è libero.",
  },
  pl: {
    newer: 'Jest już wersja {version}',
    title: 'Re:reaggie nie może jeszcze wystartować',
    taken: 'Inny program na tym komputerze używa adresu, którego potrzebuje Re:reaggie: {address}.',
    remedy:
      'Zamknij ten program albo uruchom komputer ponownie. Ta strona ruszy sama, gdy adres będzie wolny.',
  },
  ro: {
    newer: 'A apărut versiunea {version}',
    title: 'Re:reaggie nu poate porni încă',
    taken: 'Alt program de pe acest calculator folosește adresa de care are nevoie Re:reaggie, {address}.',
    remedy:
      'Închide programul acela sau repornește calculatorul. Pagina merge singură mai departe când adresa e liberă.',
  },
  pt: {
    newer: 'Já saiu a versão {version}',
    title: 'O Re:reaggie ainda não consegue arrancar',
    taken: 'Outro programa neste computador usa o endereço de que o Re:reaggie precisa, {address}.',
    remedy:
      'Fecha esse programa ou reinicia o computador. Esta página continua sozinha assim que o endereço estiver livre.',
  },
  uk: {
    newer: 'Вийшла версія {version}',
    title: 'Re:reaggie ще не може запуститися',
    taken: "Інша програма на цьому комп'ютері займає адресу, потрібну Re:reaggie: {address}.",
    remedy:
      "Закрий ту програму або перезапусти комп'ютер. Щойно адреса звільниться, ця сторінка продовжить сама.",
  },
  ru: {
    newer: 'Вышла версия {version}',
    title: 'Re:reaggie пока не может запуститься',
    taken: 'Другая программа на этом компьютере занимает адрес, который нужен Re:reaggie: {address}.',
    remedy:
      'Закрой ту программу или перезапусти компьютер. Как только адрес освободится, эта страница продолжит сама.',
  },
};

export const newerIn: Record<string, string> = Object.fromEntries(
  Object.entries(texts).map(([language, { newer }]) => [language, newer]),
);

export function textsFor(wanted = ''): Texts & { language: string } {
  const language = wanted
    .split(',')
    .map(part => part.trim().slice(0, 2).toLowerCase())
    .find(name => name in texts);

  return { ...(texts[language ?? 'en'] as Texts), language: language ?? 'en' };
}
