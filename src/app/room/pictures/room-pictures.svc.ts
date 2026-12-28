import { Injectable, inject, signal } from '@angular/core';
import { CloneRoomService } from 'rejiggie-client/clone-room/clone-room.svc';
import { PointerNotes } from 'rejiggie-client/pointer-note/pointer-note.svc';
import { reaggieAddress } from '../../origin';
import type { ReaggieDraftService } from '../../new-room-draft.svc';
import { ReaggieRoomFacts, reaggieRoom } from '../room-store';
import { fileNameOf, picturesOf, zipOf } from './zip.m';

const notArrived = () => $localize`:@@jiggiePictures.failed:The pictures didn't arrive. Try again.`;

@Injectable({ providedIn: 'root' })
export class RoomPicturesService {
  private readonly _store = inject(reaggieRoom);
  private readonly _address = inject(reaggieAddress);
  private readonly _notes = inject(PointerNotes);
  private readonly _clones = inject(CloneRoomService);

  readonly isBusy = signal(false);
  readonly isCloning = this._clones.busy;

  async download(): Promise<void> {
    const room = this._store.room();

    if (!room || this.isBusy()) return;

    this.isBusy.set(true);

    try {
      const files = await Promise.all(
        (await this.fetch(room.sets)).map(async ({ name, file }) => ({
          name,
          bytes: new Uint8Array(await file.arrayBuffer()),
        })),
      );
      const url = URL.createObjectURL(new Blob(zipOf(files), { type: 'application/zip' }));
      const link = document.createElement('a');

      link.href = url;
      link.download = `${fileNameOf(room.name || this._store.roomId())}.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      this._notes.warn(notArrived());
    } finally {
      this.isBusy.set(false);
    }
  }

  clone(): void {
    const room = this._store.room();

    if (!room) return;

    this._clones.open(async () => {
      const pictures = (await this.fetch(room.sets)).map(({ image, name, file }) => ({
        image,
        file: new File([file], name, { type: file.type }),
      }));

      return { room, pictures } satisfies ReaggieDraftService['copied'];
    });
  }

  private fetch(sets: ReaggieRoomFacts['sets']): Promise<{ image: string; name: string; file: Blob }[]> {
    return Promise.all(
      picturesOf(sets).map(async ({ image, name }) => {
        const answer = await fetch(this._address.picture(image) ?? '');

        if (!answer.ok) throw new Error(`${answer.status}`);

        return { image, name, file: await answer.blob() };
      }),
    );
  }
}
