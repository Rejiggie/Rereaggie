import { claimSolo } from 'rejiggie-client/solo/solo-claim';
import { SoloSaver } from 'rejiggie-client/solo/solo-saver';
import type { SoloRoomsService } from './solo-rooms.svc';
import { SoloRoom } from './solo.s';
import { soloElsewhere, soloUnread } from './solo.m';
import { SoloAnswer, SoloTable } from './solo-table.m';

const endCode = 4900;

class SoloSocket {
  binaryType = 'arraybuffer';
  onopen?: () => void;
  onmessage?: (event: { data: string | ArrayBuffer }) => void;
  onclose?: (event: { code: number; reason: string }) => void;
  onerror?: () => void;

  private _table?: SoloTable;
  private _isClosed = false;
  private _saver?: SoloSaver;
  private _letGo?: () => void;
  private readonly _flips = new Set<ReturnType<typeof setTimeout>>();

  constructor(
    private readonly _rooms: SoloRoomsService,
    private readonly _id: string,
    private readonly _unsaved: () => void,
  ) {
    void this.open();
  }

  send(data: string | ArrayBuffer) {
    if (!this._table || this._isClosed) return;

    this.answer(this._table.hear(data, Date.now()));
    this._saver?.changed();
  }

  close() {
    if (this._isClosed) return;

    this._isClosed = true;
    this._flips.forEach(clearTimeout);

    if (this._saver) void this._saver.close().then(this._letGo);
    else this._letGo?.();
  }

  private async open() {
    this._letGo = await claimSolo(this._id);

    if (this._isClosed) return this._letGo?.();
    if (!this._letGo) return this.onclose?.({ code: endCode, reason: soloElsewhere });

    let room: SoloRoom | undefined;

    try {
      room = await this._rooms.open(this._id);
    } catch {
      return this._isClosed ? undefined : this.onclose?.({ code: endCode, reason: soloUnread });
    }

    if (this._isClosed) return;
    if (!room) return this.answer([{ type: 'noroom' }]);

    const table = (this._table = new SoloTable(room));

    this._saver = new SoloSaver(
      isLeaving => this._rooms.save(table.room, isLeaving),
      isUnsaved => isUnsaved && this._unsaved(),
    );
    room.facts.sets.forEach(({ autoflip }, set) => autoflip && this.flipLater(set, autoflip.times));
    this.onopen?.();
  }

  private flipLater(set: number, times: readonly number[], at = 0) {
    if (this._table?.isSolved(set)) return;

    const timer = setTimeout(
      () => {
        this._flips.delete(timer);

        if (!this._table || this._table.isSolved(set)) return;

        this.answer([this._table.turnOver(set)]);
        this.flipLater(set, times, at + 1);
      },
      times[at % times.length] * 1000,
    );

    this._flips.add(timer);
  }

  private answer(answers: readonly SoloAnswer[]) {
    for (const answer of answers) {
      const data = answer instanceof ArrayBuffer ? answer : JSON.stringify(answer);

      queueMicrotask(() => this._isClosed || this.onmessage?.({ data }));
    }
  }
}

export function openSolo(rooms: SoloRoomsService, id: string, unsaved: () => void): WebSocket {
  return new SoloSocket(rooms, id, unsaved) as unknown as WebSocket;
}
