import { generateKeyPairSync, sign } from 'node:crypto';

export function certificateFor(name: string): { cert: string; key: string } {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const ecdsaWithSha256 = sequence(identifier('2a8648ce3d040302'));
  const names = sequence(part(0x31, sequence(identifier('550403'), part(0x0c, Buffer.from(name)))));
  const day = 86_400_000;
  const alternatives = sequence(identifier('551d11'), part(0x04, sequence(part(0x82, Buffer.from(name)))));
  const isAuthority = sequence(
    identifier('551d13'),
    part(0x01, Buffer.from([0xff])),
    part(0x04, sequence(part(0x01, Buffer.from([0xff])))),
  );
  const body = sequence(
    part(0xa0, part(0x02, Buffer.from([2]))),
    part(0x02, Buffer.from([1])),
    ecdsaWithSha256,
    names,
    sequence(time(Date.now() - day), time(Date.now() + day)),
    names,
    publicKey.export({ type: 'spki', format: 'der' }),
    part(0xa3, sequence(alternatives, isAuthority)),
  );
  const signature = sign('sha256', body, privateKey);
  const whole = sequence(body, ecdsaWithSha256, part(0x03, Buffer.concat([Buffer.from([0]), signature])));

  return {
    cert: `-----BEGIN CERTIFICATE-----\n${whole.toString('base64')}\n-----END CERTIFICATE-----\n`,
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
  };
}

function part(kind: number, body: Buffer): Buffer {
  const size =
    body.length < 128
      ? [body.length]
      : body.length < 256
        ? [0x81, body.length]
        : [0x82, body.length >> 8, body.length & 255];

  return Buffer.concat([Buffer.from([kind, ...size]), body]);
}

function sequence(...parts: Buffer[]): Buffer {
  return part(0x30, Buffer.concat(parts));
}

function identifier(bytes: string): Buffer {
  return part(0x06, Buffer.from(bytes, 'hex'));
}

function time(at: number): Buffer {
  return part(0x17, Buffer.from(`${new Date(at).toISOString().slice(2, 19).replace(/[-:T]/g, '')}Z`));
}
