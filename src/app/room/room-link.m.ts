import { isLoopback } from '../address.m';
import { theirSite } from '../their-site';

/** The program and the add-on show the page at an address that only this computer can open. */
const opensElsewhere = ({ protocol, hostname }: URL) => /^https?:$/.test(protocol) && !isLoopback(hostname);

export function roomLinkOf(roomId: string, page: string, isTheirs: boolean): string {
  const room = encodeURIComponent(roomId);

  return isTheirs && !opensElsewhere(new URL(page))
    ? `${theirSite}/${room}`
    : new URL(`#/${room}`, page).href;
}
