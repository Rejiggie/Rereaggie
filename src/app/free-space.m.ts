/** In words what `df -h` prints: "123G" is "123 GB". */
export function freeSpaceOf(printed: unknown): string | undefined {
  const [, count, unit] = /^(\d+(?:[.,]\d+)?)([KMGTP])$/.exec(`${printed}`) ?? [];

  return count && `${count} ${unit}B`;
}
