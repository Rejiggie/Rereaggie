import { rightLabels } from '../../right-labels';
import { ReaggieRight } from '../../rights.m';

export const hostReasons = {
  none: $localize`:@@jiggieHost.none:Only the host can change this room.`,
  hostOnly: $localize`:@@jiggieHost.hostOnly:Only the room's host can do this.`,
  isNsfw: $localize`:@@jiggieHost.isNsfw:This room is marked as NSFW already.`,
  noName: $localize`:@@jiggieHost.noName:Give the room a name first.`,
  noPoll: $localize`:@@jiggieHost.noPoll:Write a question and two to eight answers first.`,
  longPoll: $localize`:@@jiggieHost.longPoll:Make the question or the answers shorter first.`,
  noTick: $localize`:@@jiggieHost.noTick:Choose the rights to give first.`,
  hasAll: $localize`:@@jiggieHost.hasAll:They already have every right you can give.`,
};

export function needsRight(right: ReaggieRight): string {
  return $localize`:@@jiggieHost.needsRight:Only the host and players with this right can do it: ${rightLabels[right]}:right:`;
}
