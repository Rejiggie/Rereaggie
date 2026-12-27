import { SeededPuzzle, countedBoard } from 'rejiggie-client/tabletop/cut/count.m';

addEventListener('message', ({ data }: MessageEvent<{ puzzles: SeededPuzzle[]; most: number }>) => {
  const board = countedBoard(data.puzzles, data.most);

  postMessage(board, { transfer: board.sites.map(sites => sites.buffer) });
});
