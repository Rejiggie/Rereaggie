import { Provider } from '@angular/core';
import { NewRoomDraftService } from 'rejiggie-client/services/new-room-draft.svc';
import { RoomAddressService } from 'rejiggie-client/services/room-address.svc';
import { ReaggieDraftService } from './new-room-draft.svc';

/** SHA-1 of the end of a name that jiggie.fun shows in colors. */
const titleHash = 'cc319d22460c10bc27ab597635b67e386abe0bc5';

const roomAddresses: Pick<RoomAddressService, 'address' | 'titleHash'> = {
  address: () => Promise.resolve(undefined),
  titleHash: () => Promise.resolve(titleHash),
};

export const reaggieDraftServices: Provider[] = [
  { provide: NewRoomDraftService, useExisting: ReaggieDraftService },
  { provide: RoomAddressService, useValue: roomAddresses },
];
