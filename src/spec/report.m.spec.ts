import { reportQuery } from '../app/report.m';

describe('a report of a room', () => {
  it.each([
    ['csam', '3131746989'],
    ['drawn', '1280131407'],
    ['evading', '184594741'],
    ['scripts', '3405689018'],
  ] as const)(
    'of %s carries the code their server knows it by, and its words in any language',
    (kind, code) => {
      const query = reportQuery(kind, ' één ☃ ');
      const sent = Buffer.from(decodeURIComponent(query), 'base64').toString('utf8');

      expect(sent).toBe(`${code}|één ☃`);
    },
  );
});
