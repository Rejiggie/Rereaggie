export interface TheirComic {
  description?: unknown;
  filepath?: unknown;
}

export interface Comic {
  picture: string;
  description: string;
  ownPage?: number;
}

const laterComics = [
  '7ab0bdcc-f59c-4398-b204-ca7a6288d3b7',
  'c171ed4a-b04a-4cab-a5a2-c92d2d0fbb59',
  'a69efabc-8b43-4bc8-bbc2-5e336a1a44cf',
  'e35ba320-bfcd-45d9-be13-7d70182b65d4',
  'aeef853a-0b21-4726-9ce7-751083b1874a',
  '61a3135b-9e25-489f-97f2-cbe167a391a7',
  '04ea8f54-fba7-4ae1-b928-417ab3f045de',
  '88076e37-c987-4a59-a854-e12517bf1536',
  '3a069822-1aa2-4a87-a906-b6f9f8db30de',
  '74dd6e58-026f-4d35-9768-7785e5277227',
  'b15452cd-cc1c-4d3f-8e53-ecc6c51171c4',
];

export function ownPageOf(path: string): number | undefined {
  const [, early] = /^\/([1-9]|1\d|2[0-4])\.png\.webp$/.exec(path) ?? [];

  if (early) return Number(early) - 1;

  const later = laterComics.findIndex(name => path === `/${name}.webp`);

  return later < 0 ? undefined : 24 + later;
}

export function comicsFrom(told: unknown, urlOf: (path: string) => string): Comic[] {
  if (!Array.isArray(told)) return [];

  return [...(told as (TheirComic | null)[])].reverse().flatMap(comic => {
    const { filepath, description } = comic ?? {};

    return typeof filepath === 'string' && /^\/[\w-]+(\.\w+)+$/.test(filepath)
      ? [
          {
            picture: urlOf(`assets/comics${filepath}`),
            description: typeof description === 'string' ? description : '',
            ownPage: ownPageOf(filepath),
          },
        ]
      : [];
  });
}
