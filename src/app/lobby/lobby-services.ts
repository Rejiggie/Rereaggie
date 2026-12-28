import { Provider } from '@angular/core';
import { RoomService } from 'rejiggie-client/services/room.svc';
import { SiteLineService } from 'rejiggie-client/services/site-line.svc';
import { ReaggieRoomLine } from './room-line';
import { ReaggieRoomListing } from './room-listing';

export const reaggieLobbyServices: Provider[] = [
  ReaggieRoomListing,
  { provide: RoomService, useExisting: ReaggieRoomListing },
  { provide: SiteLineService, useClass: ReaggieRoomLine },
];
