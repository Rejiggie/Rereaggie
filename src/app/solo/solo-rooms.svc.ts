import { Injectable, inject } from '@angular/core';
import { SoloKeeper } from 'rejiggie-client/solo/solo-keeper';
import { soloFileName, soloId } from 'rejiggie-client/solo/solo.m';
import { reaggieAddress } from '../origin';
import { listingOf, soloRoomOf } from './solo.m';
import { soloRoomFrom } from './solo-check.m';
import { SoloRoom } from './solo.s';

@Injectable({ providedIn: 'root' })
export class SoloRoomsService extends SoloKeeper<SoloRoom> {
  private readonly _address = inject(reaggieAddress);

  constructor() {
    super({
      database: 'rejiggie-solo',
      fileTypes: /^(image\/(png|jpeg|webp|gif|avif)|video\/(mp4|webm))$/,
      listingOf,
      writtenOf: room => room,
      readRoom: soloRoomFrom,
    });
  }

  async make(fields: Readonly<Record<string, string>>, files: readonly Blob[]): Promise<string> {
    const id = soloId();
    const pictures = files.map((file, at) => ({ name: soloFileName(id, at, file.type), file }));
    const room = soloRoomOf(fields, { id, madeAt: Date.now(), pictures: pictures.map(({ name }) => name) });

    await this.keep(room, pictures);

    return id;
  }

  async open(id: string): Promise<SoloRoom | undefined> {
    const kept = await this.read(id);

    for (const { name, file } of kept?.files ?? [])
      if (!this._address.own.has(name)) this._address.own.set(name, URL.createObjectURL(file));

    return kept?.room;
  }

  override async remove(id: string): Promise<void> {
    const kept = await this.read(id);

    await super.remove(id);

    for (const name of kept?.room.pictures ?? []) {
      URL.revokeObjectURL(this._address.own.get(name) ?? '');
      this._address.own.delete(name);
    }
  }
}
