import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join } from 'node:path';
import { getAssetKeys, getRawAsset, isSea } from 'node:sea';

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.avif': 'image/avif',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webm': 'audio/webm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

export type PageFiles = (name: string) => Promise<Buffer | undefined>;

const packedFolder = 'page/';

/** Installed from the program or the add-on, the page would open without what it needs. */
export function withoutManifest(page: string): string {
  return page.replace(/\s*<link\b[^>]*\brel="manifest"[^>]*>/g, '');
}

export function filesIn(folder: string): PageFiles {
  return async name => {
    if (/[\\:\0]/.test(name) || name.split('/').includes('..')) return undefined;

    return readFile(join(folder, name)).catch(() => undefined);
  };
}

export function packedFiles(): PageFiles | undefined {
  if (!isSea()) return undefined;

  const names = new Set(getAssetKeys());

  return async name =>
    names.has(packedFolder + name) ? Buffer.from(getRawAsset(packedFolder + name)) : undefined;
}

export function giveFile(request: IncomingMessage, response: ServerResponse, name: string, body: Buffer) {
  const tag = `"${createHash('sha1').update(body).digest('base64url')}"`;
  const isNamedByContent = /-[\w-]{8}\.(js|css)$/.test(name);
  const headers = {
    etag: tag,
    'cache-control': isNamedByContent ? 'max-age=31536000, immutable' : 'no-cache',
    'cross-origin-resource-policy': 'same-origin',
    'content-security-policy': "frame-ancestors 'self'",
    'x-content-type-options': 'nosniff',
  };

  if (request.headers['if-none-match'] === tag) response.writeHead(304, headers).end();
  else
    response
      .writeHead(200, {
        ...headers,
        'content-type': types[extname(name)] ?? 'application/octet-stream',
        'content-length': body.length,
      })
      .end(request.method === 'HEAD' ? undefined : body);
}
