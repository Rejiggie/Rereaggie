import { inject } from '@angular/core';
import { pushPriceOf, videoIdOf } from 'rejiggie-client/jukebox/jukebox.m';
import { MakeReaggieFamily } from '../transport/family.s';
import { ReaggiePlaylist, answerIn, fetchedIn, jukeboxOf, withNews } from './playlist.m';
import { reaggieRoom } from './room-store';
import { isOfServer } from './talk.m';

export const playlistFamily: MakeReaggieFamily = desk => {
  const store = inject(reaggieRoom);
  const price = () => jukeboxOf(store.playlist()).price;
  let balance = 0;
  let asked = false;
  let fetched: number | undefined;

  const read = (news: ReaggiePlaylist) => store.playlist.update(held => withNews(held, news));
  const tell = () => desk.tell('onJukebox', jukeboxOf(store.playlist(), fetched));
  const buy = (name: string, offer: number, link: string) => {
    const video = videoIdOf(link);

    asked = true;
    desk.say(`/${name} ${offer} ${video ? `https://www.youtube.com/watch?v=${video}` : link}`);
  };

  return {
    entering: () => {
      balance = 0;
      asked = false;
      fetched = undefined;
      store.playlist.set({});
    },
    adopt: room => {
      // Their server tells how far a song is only to the connection that asked for it.
      fetched = undefined;
      store.playlist.set({});
      read((room as { ext?: ReaggiePlaylist }).ext ?? {});
    },
    state: () => ({
      balance: store.room()?.juke ? balance : undefined,
      jukebox: jukeboxOf(store.playlist(), fetched),
    }),
    sends: {
      queue: link => buy('pladd', price(), link),
      push: link => buy('pljam', pushPriceOf(price()), link),
      skip: () => desk.say('/plskip'),
      unqueue: id => desk.say(`/plskip ${id}`),
      requeue: id => desk.say(`/plskip ${id}`),
    },
    texts: {
      points: message => {
        balance = Number(message['qty']) || 0;
        if (store.room()?.juke) desk.tell('onBalance', balance);
      },
      playlist: message => {
        read(message as ReaggiePlaylist);
        tell();
      },
      chat: message => {
        if (!asked || !isOfServer(message)) return;

        const answer = answerIn(String(message['message']));

        if (!answer) return;

        asked = false;
        desk.tell('onJukeboxRefused', answer);
      },
      proc: message => {
        fetched = fetchedIn(String(message['code']));
        tell();
      },
      remproc: () => {
        fetched = undefined;
        tell();
      },
    },
  };
};
