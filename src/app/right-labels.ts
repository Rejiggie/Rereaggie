import { FollowEvent } from './accounts.m';
import { ReaggieRight } from './rights.m';

export const rightLabels: Record<ReaggieRight, string> = {
  ChangeRoomSettings: $localize`:@@jiggieHost.right.settings:Change the rules`,
  KickImmune: $localize`:@@jiggieHost.right.unkickable:Can't be kicked`,
  Kick: $localize`:@@jiggieHost.right.kick:Kick players`,
  Lock: $localize`:@@jiggieHost.right.lock:Close the room to newcomers`,
  Restart: $localize`:@@jiggieHost.right.restart:Restart the room`,
  Delete: $localize`:@@jiggieHost.right.delete:Delete the room`,
  SlowMode: $localize`:@@jiggieHost.right.slowMode:Slow mode`,
  Cleanup: $localize`:@@jiggieHost.right.cleanup:Tidy up the pieces`,
  Playlist: $localize`:@@jiggieHost.right.playlist:Manage the jukebox`,
  Poll: $localize`:@@jiggieHost.right.poll:Start polls`,
  Rollback: $localize`:@@jiggieHost.right.rollback:Go back to an earlier board`,
  Delegate: $localize`:@@jiggieHost.right.delegate:Give rights to others`,
  Notes: $localize`:@@jiggieHost.right.notes:Draw areas on the board`,
  ManageChat: $localize`:@@jiggieHost.right.chat:Delete chat messages`,
  ResizeBoard: $localize`:@@jiggieHost.right.resize:Resize the table`,
};

export const followLabels: Record<FollowEvent, string> = {
  newPublic: $localize`:@@jiggieAccount.newPublic:You make a public room`,
  newPrivate: $localize`:@@jiggieAccount.newPrivate:You make a private room`,
  joinPublic: $localize`:@@jiggieAccount.joinPublic:You join a public room`,
  joinPrivate: $localize`:@@jiggieAccount.joinPrivate:You join a private room`,
};

export const theirFollowLabels: Record<FollowEvent, string> = {
  newPublic: $localize`:@@jiggieFollow.newPublic:Makes a public room`,
  newPrivate: $localize`:@@jiggieFollow.newPrivate:Makes a private room`,
  joinPublic: $localize`:@@jiggieFollow.joinPublic:Joins a public room`,
  joinPrivate: $localize`:@@jiggieFollow.joinPrivate:Joins a private room`,
};
