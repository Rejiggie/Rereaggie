import { effectOf } from '../../../app/room/board-effects/effects.m';

function viewOf(...parts: (number[] | Float32Array | Int32Array)[]): DataView {
  const bytes = parts.flatMap(part =>
    Array.isArray(part) ? part : [...new Uint8Array(part.buffer, part.byteOffset, part.byteLength)],
  );

  return new DataView(new Uint8Array(bytes).buffer);
}

describe('what players buy for the board', () => {
  it('is a text that runs across the screen', () => {
    const text = [...new TextEncoder().encode('Grüße')];

    expect(effectOf(viewOf([0xaa, 2, 0, ...text, 0], new Float32Array([62.5, 20])))).toEqual({
      text: { text: 'Grüße', top: 62.5, size: 20 },
    });
  });

  it('or a swarm of bugs', () => {
    expect(
      effectOf(viewOf([0xaa, 1, 0], new Float32Array([1200, 340]), new Int32Array([987654321]))),
    ).toEqual({ swarm: { x: 1200, y: 340, seed: 987654321 } });
  });

  it('and nothing of what it cannot read', () => {
    expect(effectOf(viewOf([0xaa, 0, 0, 1, 2, 3]))).toBeUndefined();
    expect(effectOf(viewOf([0xaa, 2, 0, 65, 66]))).toBeUndefined();
    expect(effectOf(viewOf([0xaa, 1, 0, 1]))).toBeUndefined();
  });
});
