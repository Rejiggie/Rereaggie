import { MuteRange } from './accounts.m';

export const muteLabels: Record<MuteRange | 'provider', string> = {
  exact: $localize`:@@jiggieMute.exact:Only their address`,
  narrow: $localize`:@@jiggieMute.narrow:Addresses near theirs`,
  large: $localize`:@@jiggieMute.large:Many addresses around theirs`,
  provider: $localize`:@@jiggieMute.provider:Everyone at their provider`,
};
