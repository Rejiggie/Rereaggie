import { ReportKind } from 'rejiggie-client/report-room/report-kinds.m';

const codes: Record<ReportKind, string> = {
  csam: '3131746989',
  drawn: '1280131407',
  evading: '184594741',
  scripts: '3405689018',
};

export function reportQuery(kind: ReportKind, reason: string): string {
  const bytes = new TextEncoder().encode(`${codes[kind]}|${reason.trim()}`);

  return encodeURIComponent(btoa(String.fromCharCode(...bytes)));
}
