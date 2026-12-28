import { MakeReaggieFamily } from '../transport/family.s';
import { funFamily } from './board-fun/fun-family';
import { boardThingsFamily } from './board-things-family';
import { chatFamily } from './chat-family';
import { mascotFamily } from './mascot-family';
import { notesFamily } from './notes/notes-family';
import { peopleFamily } from './people-family';
import { playlistFamily } from './playlist-family';
import { rulesFamily } from './rules-family';
import { scratchFamily } from './scratch-family';

export const roomFamilies: readonly MakeReaggieFamily[] = [
  peopleFamily,
  rulesFamily,
  chatFamily,
  playlistFamily,
  mascotFamily,
  boardThingsFamily,
  funFamily,
  notesFamily,
  scratchFamily,
];
