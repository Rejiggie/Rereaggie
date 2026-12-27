import type { Used } from './packages.ts';

export interface Other {
  name: string;
  package?: string;
  what: string;
  license: string;
  source: string;
  text?: string;
  isInProgramOnly?: boolean;
  isNotOpen?: boolean;
}

export interface Part {
  isNotOpen?: boolean;
  name: string;
  license: string;
  source?: string;
  text: string;
}

const line = '-'.repeat(80);

export function partsOfPage(written: string, packages: readonly Used[]): Part[] {
  return written
    .replaceAll('\r\n', '\n')
    .split(/^-{80}$/m)
    .map(part => /^\s*Package: (.+)\nLicense: "(.*)"\n([^]*)$/.exec(part))
    .filter(found => !!found)
    .map(([, name = '', license = '', text = '']) => {
      const used = packages.find(known => known.name === name);
      const source = used ? used.source : `https://www.npmjs.com/package/${name}`;

      return { name, license, source, text: text.trim() };
    });
}

export function textOf(parts: readonly Part[]): string {
  return `${parts
    .map(
      ({ name, license, source, text }) => `${[name, license, source].filter(Boolean).join('\n')}\n\n${text}`,
    )
    .join(`\n\n${line}\n\n`)}\n`;
}
