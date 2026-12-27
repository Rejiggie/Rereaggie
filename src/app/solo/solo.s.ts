import { SoloRecord } from 'rejiggie-client/solo/solo.s';
import { ReaggiePlacement } from '../transport/frames.s';
import type { BoardNote } from '../room/board-things.m';
import type { ReaggieRoomFacts } from '../room/room-store';

/** Pieces that stay out of sight until these other pieces are joined. */
export interface SoloBag {
  until: readonly number[];
  places: readonly ReaggiePlacement[];
}

export interface SoloRoom extends SoloRecord {
  facts: ReaggieRoomFacts;
  bags: readonly SoloBag[];

  /** Pieces that come once nothing on the board fits beside them. */
  heldBack: readonly ReaggiePlacement[];

  /** Per piece of the first puzzle, where its pieces are no grid. */
  neighbors?: readonly (readonly number[])[];
  notes?: readonly BoardNote[];
}
