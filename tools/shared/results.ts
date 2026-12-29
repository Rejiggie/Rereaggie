import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type Row = Record<string, string | number | boolean | undefined>;

export class Results {
  readonly folder: string;
  readonly faults: string[] = [];
  private readonly _startedAt = Date.now();

  constructor(check: string) {
    const time = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');

    this.folder = join(import.meta.dirname, '../../dist/checks', `${check}-${time}-${process.pid}`);
    mkdirSync(this.folder, { recursive: true });
  }

  say(text: string) {
    const line = `${this.time()}  ${text}`;

    console.log(line);
    appendFileSync(join(this.folder, 'log.txt'), `${line}\n`);
  }

  fault(text: string) {
    this.faults.push(`${this.time()}  ${text}`);
    this.say(`FAULT  ${text}`);
  }

  note(event: object) {
    appendFileSync(join(this.folder, 'events.jsonl'), `${JSON.stringify({ at: Date.now(), ...event })}\n`);
  }

  table(name: string, rows: readonly Row[]) {
    const columns = [...new Set(rows.flatMap(row => Object.keys(row)))];
    const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
    const text = [
      line(columns),
      line(columns.map(() => '---')),
      ...rows.map(row => line(columns.map(column => String(row[column] ?? '')))),
    ].join('\n');

    console.log(`\n${text}\n`);
    writeFileSync(join(this.folder, `${name}.md`), `${text}\n`);
    writeFileSync(join(this.folder, `${name}.json`), JSON.stringify(rows, undefined, 2));
  }

  end(summary: object = {}): never {
    writeFileSync(
      join(this.folder, 'result.json'),
      JSON.stringify({ seconds: this.seconds(), faults: this.faults, ...summary }, undefined, 2),
    );
    console.log(
      this.faults.length ? `\n${this.faults.length} faults:\n${this.faults.join('\n')}` : '\nNo faults.',
    );
    console.log(`Everything is in ${this.folder}`);
    process.exit(this.faults.length ? 1 : 0);
  }

  private seconds(): number {
    return Math.round((Date.now() - this._startedAt) / 1000);
  }

  private time(): string {
    const seconds = this.seconds();

    return `${String(Math.floor(seconds / 60)).padStart(3)}:${String(seconds % 60).padStart(2, '0')}`;
  }
}
