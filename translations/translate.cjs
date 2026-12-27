'use strict';

// Keeps the translations of messages.json complete.

const fs = require('node:fs');
const path = require('node:path');

const languages = ['es', 'fr', 'pt-PT', 'de', 'it', 'pl', 'uk', 'nl', 'ro', 'ru'];

/** The plural cases a language needs beside those of the English. */
const pluralCases = {
  pl: ['few', 'many'],
  uk: ['one', 'few', 'many'],
  ro: ['few'],
  ru: ['one', 'few', 'many'],
};

/** A lock older than this was left behind: a run holds it for well under a second. */
const staleMs = 30_000;

/** How long a run waits for another's lock before it gives up. */
const waitMs = 60_000;

const usage = `node translations/translate.cjs <command>
  missing [--out <file>]   the texts without a current translation in every language, as JSON
  merge <file>             add them: { "<id>": { "es": "...", "fr": "...", and so on for ${languages.join(', ')} } }
  prune                    drop the translations of texts that are gone
  check                    say what is wrong, if anything`;

const defaultDir = () => process.env['TRANSLATIONS_DIR'] ?? path.join(__dirname, '../src/locale');

const sameAsEnglish = () => new Set(JSON.parse(fs.readFileSync(path.join(__dirname, 'same.json'), 'utf8')));

const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** A message's placeholders in their order, and its plurals and selects with a message for each case. */
function parse(text) {
  let at = 0;

  const match = pattern => {
    const found = pattern.exec(text.slice(at));

    if (found) at += found[0].length;

    return found;
  };

  function message(inCase) {
    const node = { placeholders: [], choices: [] };

    while (at < text.length) {
      if (text[at] === '}') {
        if (inCase) return node;

        throw new Error('a closing brace too many');
      }

      if (text[at] !== '{') {
        at++;
        continue;
      }

      const placeholder = match(/^\{\$?[A-Za-z_][A-Za-z0-9_]*\}/);

      if (placeholder) {
        node.placeholders.push(placeholder[0]);
        continue;
      }

      const head = match(/^\{\s*(VAR_[A-Z0-9_]+)\s*,\s*(plural|select|selectordinal)\s*,/);

      if (!head)
        throw new Error(`a brace that opens no placeholder, plural or select: ${text.slice(at, at + 20)}`);

      const choice = { variable: head[1], type: head[2], cases: new Map() };

      for (
        let key = match(/^\s*(=\d+|[A-Za-z0-9_]+)\s*\{/);
        key;
        key = match(/^\s*(=\d+|[A-Za-z0-9_]+)\s*\{/)
      ) {
        if (choice.cases.has(key[1])) throw new Error(`the case ${key[1]} twice`);

        choice.cases.set(key[1], message(true));

        if (!match(/^\}/)) throw new Error(`the case ${key[1]} is not closed`);
      }

      if (!match(/^\s*\}/)) throw new Error(`a ${choice.type} that is not closed`);

      node.choices.push(choice);
    }

    if (inCase) throw new Error('a brace that is not closed');

    return node;
  }

  return message(false);
}

const counted = placeholders => [...placeholders].sort().join(' ') || 'none';

/** Whether every tag placeholder that opens is closed in turn. */
function tagsNest(placeholders) {
  const open = [];

  for (const placeholder of placeholders) {
    const tag = /^\{\$(START|CLOSE)_(.+)\}$/.exec(placeholder);

    if (!tag || tag[2].startsWith('TAG_') === false) continue;
    if (tag[1] === 'START') open.push(tag[2]);
    else if (open.pop() !== tag[2]) return false;
  }

  return open.length === 0;
}

function compare(source, target, where, language) {
  const found = [];

  if (counted(source.placeholders) !== counted(target.placeholders))
    found.push(
      `${where}placeholders are ${counted(target.placeholders)}, not ${counted(source.placeholders)}`,
    );
  else if (tagsNest(source.placeholders) && !tagsNest(target.placeholders))
    found.push(`${where}a closing tag comes before its opening one`);

  const sorted = choices => [...choices].sort((a, b) => a.variable.localeCompare(b.variable));
  const wanted = sorted(source.choices);
  const given = sorted(target.choices);

  if (wanted.length !== given.length)
    return [...found, `${where}${given.length} plurals and selects, not ${wanted.length}`];

  wanted.forEach((choice, index) => {
    const other = given[index];

    if (choice.variable !== other.variable || choice.type !== other.type) {
      found.push(`${where}${other.variable} ${other.type}, not ${choice.variable} ${choice.type}`);
      return;
    }

    const own = (choice.type === 'plural' && pluralCases[language]) || [];

    for (const key of new Set([...choice.cases.keys(), ...own])) {
      const message = choice.cases.get(key) ?? choice.cases.get('other');
      const translated = other.cases.get(key);

      if (translated) found.push(...compare(message, translated, `${where}case ${key}: `, language));
      else found.push(`${where}the case ${key} is missing`);
    }

    // French says 0 as it says 1, so a plural may add a case of its own for it.
    for (const key of other.cases.keys())
      if (!choice.cases.has(key) && !own.includes(key) && !(key === '=0' && choice.type === 'plural'))
        found.push(`${where}the case ${key} is not in the English`);
  });

  return found;
}

/** What is wrong with one translation of one English text; nothing for a good one. */
function problemsOf(english, translation, language, same = sameAsEnglish()) {
  if (typeof translation !== 'string' || !translation.trim()) return ['empty'];

  let found;

  try {
    found = compare(parse(english), parse(translation), '', language);
  } catch (error) {
    return [error.message];
  }

  const words = english.replace(/\{\$?[A-Za-z_][A-Za-z0-9_]*\}/g, '');

  if (translation.trim() === english.trim() && /\p{L}/u.test(words) && !same.has(english.trim()))
    found.push('the same as the English; if that is right, add the text to translations/same.json');

  return found;
}

function readJson(file, fallback) {
  for (let tries = 0; ; tries++) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT' && fallback !== undefined) return fallback;
      // extract-i18n may be writing it this moment.
      if (tries === 10) throw error;

      sleep(200);
    }
  }
}

/** Writes beside the file and moves it over, so nobody reads half of it. */
function writeJson(file, value) {
  const beside = `${file}.${process.pid}.tmp`;

  fs.writeFileSync(beside, JSON.stringify(value, null, 2));

  for (let tries = 0; ; tries++) {
    try {
      return fs.renameSync(beside, file);
    } catch (error) {
      if (tries === 50) throw error;

      sleep(100);
    }
  }
}

function read(dir) {
  const file = language => path.join(dir, `messages.${language}.json`);

  return {
    source: readJson(path.join(dir, 'messages.json')).translations,
    translations: Object.fromEntries(
      languages.map(language => [language, readJson(file(language), { translations: {} }).translations]),
    ),
    /** The English each translation was made from. */
    from: readJson(path.join(dir, 'translated-from.json'), {}),
  };
}

/** Writes the translations in the source's order, dropping those of texts that are gone. */
function write(dir, { source, translations, from }) {
  const ordered = texts =>
    Object.fromEntries(Object.keys(source).flatMap(id => (id in texts ? [[id, texts[id]]] : [])));

  for (const language of languages)
    writeJson(path.join(dir, `messages.${language}.json`), {
      locale: language,
      translations: ordered(translations[language]),
    });

  writeJson(path.join(dir, 'translated-from.json'), ordered(from));
}

const isStale = file => {
  try {
    return Date.now() - fs.statSync(file).mtimeMs > staleMs;
  } catch {
    return false;
  }
};

/** Removes a lock left behind; a second lock keeps two runs from removing a fresh one. */
function clearStale(lock) {
  if (!isStale(lock)) return;

  const breaker = `${lock}.break`;

  try {
    fs.writeFileSync(breaker, '', { flag: 'wx' });
  } catch {
    if (isStale(breaker)) fs.rmSync(breaker, { force: true });

    return;
  }

  try {
    if (isStale(lock)) fs.rmSync(lock, { force: true });
  } finally {
    fs.rmSync(breaker, { force: true });
  }
}

function withLock(dir, work) {
  const lock = path.join(dir, 'translations.lock');
  const started = Date.now();

  for (;;) {
    try {
      fs.writeFileSync(lock, String(process.pid), { flag: 'wx' });
      break;
    } catch (error) {
      // Windows answers EPERM for a file that is still being deleted.
      if (error.code !== 'EEXIST' && error.code !== 'EPERM') throw error;
      if (Date.now() - started > waitMs) throw new Error(`Another run holds ${lock}.`, { cause: error });

      clearStale(lock);
      sleep(20 + Math.random() * 60);
    }
  }

  try {
    return work();
  } finally {
    fs.rmSync(lock, { force: true });
  }
}

/** Every fault of the translations, each as a language, an id and what is wrong. */
function faults({ source, translations, from }) {
  const same = sameAsEnglish();
  const found = [];

  for (const language of languages) {
    const texts = translations[language];

    for (const [id, english] of Object.entries(source)) {
      if (!(id in texts)) found.push({ language, id, fault: 'missing' });
      else if (from[id] !== english)
        found.push({ language, id, fault: 'the English changed since it was translated' });
      else
        for (const fault of problemsOf(english, texts[id], language, same))
          found.push({ language, id, fault });
    }

    for (const id of Object.keys(texts))
      if (!(id in source)) found.push({ language, id, fault: 'no longer in the source: run prune' });
  }

  return found;
}

/** The faults of a locale folder's translations, one line each. */
function check(dir = defaultDir()) {
  return withLock(dir, () =>
    faults(read(dir)).map(({ language, id, fault }) => `${language} ${id}: ${fault}`),
  );
}

/** The texts that need a translation, each with its English and, if it changed, the English it was translated from. */
function missing(dir = defaultDir()) {
  return withLock(dir, () => {
    const state = read(dir);
    const ids = new Set(faults(state).map(fault => fault.id));

    return Object.fromEntries(
      Object.entries(state.source)
        .filter(([id]) => ids.has(id))
        .map(([id, english]) => [
          id,
          { en: english, ...(id in state.from && state.from[id] !== english ? { was: state.from[id] } : {}) },
        ]),
    );
  });
}

/** The translation with the space around it that the English has. */
function spaced(english, translation) {
  return /^\s*/.exec(english)[0] + translation.trim() + /\s*$/.exec(english)[0];
}

/** Takes { id: { <language>: text } } for every language, all or nothing; returns what was refused, or nothing once it is written. */
function merge(entries, dir = defaultDir()) {
  return withLock(dir, () => {
    const state = read(dir);
    const same = sameAsEnglish();
    const refused = [];

    for (const [id, entry] of Object.entries(entries)) {
      const english = state.source[id];

      if (english === undefined) {
        refused.push(`${id}: not in messages.json; run extract-i18n first`);
        continue;
      }

      if (typeof entry.en === 'string' && entry.en !== english)
        refused.push(`${id}: the English is now ${JSON.stringify(english)}`);

      for (const language of languages) {
        const translation = entry[language];

        if (typeof translation !== 'string') refused.push(`${id}: no ${language}`);
        else
          for (const fault of problemsOf(english, translation, language, same))
            refused.push(`${id} ${language}: ${fault}`);
      }
    }

    if (refused.length) return refused;

    for (const [id, entry] of Object.entries(entries)) {
      for (const language of languages)
        state.translations[language][id] = spaced(state.source[id], entry[language]);

      state.from[id] = state.source[id];
    }

    write(dir, state);

    return [];
  });
}

/** Drops the translations of texts that are gone; returns their ids. */
function prune(dir = defaultDir()) {
  return withLock(dir, () => {
    const state = read(dir);
    const gone = new Set();

    for (const texts of Object.values(state.translations))
      for (const id of Object.keys(texts)) if (!(id in state.source)) gone.add(id);

    write(dir, state);

    return [...gone];
  });
}

function main([command, ...rest]) {
  if (command === 'missing') {
    const texts = missing();
    const json = JSON.stringify(texts, null, 2);
    const out = rest.indexOf('--out');

    if (out === -1) console.log(json);
    else fs.writeFileSync(rest[out + 1], json);

    console.error(`${Object.keys(texts).length} texts to translate`);
  } else if (command === 'merge' && rest[0]) {
    const entries = JSON.parse(fs.readFileSync(rest[0], 'utf8').replace(/^\uFEFF/, ''));
    const refused = merge(entries);

    if (refused.length) {
      console.error(`Nothing written:\n${refused.join('\n')}`);
      process.exitCode = 1;
    } else console.log(`merged ${Object.keys(entries).length} texts`);
  } else if (command === 'prune') {
    console.log(`dropped ${prune().length} texts`);
  } else if (command === 'check') {
    const found = check();

    console.log(found.length ? found.join('\n') : 'all translations are complete');
    process.exitCode = found.length ? 1 : 0;
  } else {
    console.error(usage);
    process.exitCode = 2;
  }
}

module.exports = { languages, parse, problemsOf, check, missing, merge, prune };

if (require.main === module) main(process.argv.slice(2));
