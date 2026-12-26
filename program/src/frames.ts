import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

const closing = 8;
const text = 1;

export function greeting({ headers }: IncomingMessage): string {
  const accept = createHash('sha1')
    .update(`${headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
    .digest('base64');

  return [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${accept}`,
    '\r\n',
  ].join('\r\n');
}

export function textFrame(message: string): Buffer {
  return frame(text, Buffer.from(message));
}

export function closeFrame(code: number, reason: string): Buffer {
  return frame(closing, Buffer.concat([Buffer.from([code >> 8, code & 255]), Buffer.from(reason)]));
}

function frame(kind: number, body: Buffer): Buffer {
  const isShort = body.length < 126;
  const head = Buffer.alloc(isShort ? 2 : 4);

  head[0] = 0x80 | kind;
  head[1] = isShort ? body.length : 126;
  if (!isShort) head.writeUInt16BE(body.length, 2);

  return Buffer.concat([head, body]);
}
