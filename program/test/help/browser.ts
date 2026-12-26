import { request as ask, type IncomingHttpHeaders, type OutgoingHttpHeaders } from 'node:http';
import { connect } from 'node:net';

export interface Answer {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
}

export function get(
  port: number,
  path: string,
  {
    headers = {},
    method = 'GET',
    body = '',
  }: { headers?: OutgoingHttpHeaders; method?: string; body?: string } = {},
): Promise<Answer> {
  const sent = {
    host: `localhost:${port}`,
    'sec-fetch-site': 'same-origin',
    'sec-fetch-mode': 'cors',
    ...headers,
  };

  return new Promise((done, failed) => {
    const asked = ask(
      {
        host: '127.0.0.1',
        port,
        path,
        method,
        agent: false,
        headers: Object.fromEntries(Object.entries(sent).filter(([, value]) => value !== undefined)),
      },
      answer => {
        let text = '';

        answer.setEncoding('utf8');
        answer.on('data', (part: string) => (text += part));
        answer.on('end', () => done({ status: answer.statusCode ?? 0, headers: answer.headers, body: text }));
        answer.on('error', failed);
      },
    );

    asked.on('error', failed);
    asked.end(body);
  });
}

export const visit = { 'sec-fetch-site': 'none', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' };

export interface Line {
  messages: string[];
  closed: Promise<{ code: number; reason: string }>;
  next(): Promise<string>;
  socket: WebSocket;
}

export function socketTo(port: number, path: string): Line {
  const socket = new WebSocket(`ws://localhost:${port}${path}`, {
    headers: { origin: `http://localhost:${port}`, cookie: 'other-program=secret' },
  } as unknown as string[]);
  const messages: string[] = [];
  const waiting: ((message: string) => void)[] = [];

  socket.onmessage = ({ data }) => {
    const wants = waiting.shift();

    if (wants) wants(String(data));
    else messages.push(String(data));
  };

  return {
    messages,
    socket,
    next: async () => messages.shift() ?? new Promise(done => waiting.push(done)),
    closed: new Promise(done => (socket.onclose = ({ code, reason }) => done({ code, reason }))),
  };
}

export function knock(port: number, path: string, headers: Record<string, string>): Promise<string> {
  return new Promise(done => {
    let said = '';
    const socket = connect(port, '127.0.0.1', () =>
      socket.write(
        [
          `GET ${path} HTTP/1.1`,
          ...Object.entries({
            connection: 'Upgrade',
            upgrade: 'websocket',
            'sec-websocket-version': '13',
            'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
            ...headers,
          }).map(([name, value]) => `${name}: ${value}`),
          '\r\n',
        ].join('\r\n'),
      ),
    );

    socket.on('data', part => {
      said += part.toString('latin1');
      if (said.includes('welcome')) socket.destroy();
    });
    socket.on('error', () => undefined);
    socket.on('close', () => done(said));
  });
}
