import { inject } from '@angular/core';
import { unsavedWordsIn } from 'rejiggie-client/chat/chat.m';
import { ScratchCardService } from 'rejiggie-client/scratch-card/scratch-card.svc';
import { RoomMember, Scorer, ScoresEvent } from 'rejiggie-client/shapes/hub.s';
import { reaggieLive } from '../origin';
import { Allowance } from '../transport/allowance.m';
import { MakeReaggieFamily, ReaggieText } from '../transport/family.s';
import { asSpelled, isBroken } from '../transport/command.m';
import { heardEveryMs } from '../transport/own-moves.m';
import { playerIdOf } from '../transport/replica.m';
import { burstOf, toReaggieEmotes } from './emotes.m';
import { memberOf } from './people.m';
import { isUnfinished } from './jiggie-scratch/ticket.m';
import { reaggieRoom } from './room-store';
import { awardsOf } from './solved/solved.m';
import { ReaggieChat, ReaggieTalk, Said, linesFor, maxLine, maxRows, newKeyIn, rankingOf } from './talk.m';
import { whisperGone } from './whisper-gone';

/** Their server reports whoever says more than four things at once, or one a second after that, as a bot. */
const linesAtOnce = 3;
const emoteCost = 1.4;

const keptFor = 60_000;

/** What went into the old line can still come in just after the return. */
const lateMs = 3000;

const heardWithinMs = 6000;

interface Uttered {
  message: string;
  at: number;
  sentAt: number;
}

export const chatFamily: MakeReaggieFamily = desk => {
  const store = inject(reaggieRoom);
  const isLive = inject(reaggieLive);
  const { open: cardOpen } = inject(ScratchCardService);
  const talk = new ReaggieTalk(() => desk.nextSequence());
  const me = () => playerIdOf(desk.me);
  const members = () => store.users().map(user => memberOf(user));

  const allowed = new Allowance(0.9, linesAtOnce);
  let waiting: { utter: () => void; cost: number; at: number }[] = [];
  let unheard: Uttered[] = [];
  let speaking: ReturnType<typeof setTimeout> | undefined;
  let listening: ReturnType<typeof setTimeout> | undefined;

  const speakRest = () => {
    speaking = undefined;

    if (!desk.ready) return;

    waiting = waiting.filter(({ at }) => Date.now() - at < keptFor);

    while (waiting.length && allowed.take(waiting[0].cost)) waiting.splice(0, 1)[0].utter();

    if (waiting.length) speaking = setTimeout(speakRest, 500);
  };
  const speak = (utter: () => void, cost = 1) => {
    waiting.push({ utter, cost, at: Date.now() });

    if (speaking === undefined) speakRest();
  };

  const sayLine = (message: string, at = Date.now()) => {
    unheard.push({ message, at, sentAt: Date.now() });
    desk.send({ type: 'chat', message });
    listening ??= setTimeout(listen, heardWithinMs);
  };

  const sayAgain = (lost: readonly Uttered[]) => {
    unheard = unheard.filter(line => !lost.includes(line));
    waiting.unshift(
      ...lost
        .filter(({ at }) => Date.now() - at < keptFor)
        .map(({ message, at }) => ({ utter: () => sayLine(message, at), cost: 1, at })),
    );

    if (speaking === undefined) speakRest();
  };

  /** Lines that wait out a silence reach the server all at once, and it leaves out what comes too fast. */
  const listen = () => {
    listening = undefined;

    if (!desk.ready || !unheard.length) return;

    const now = Date.now();
    const { from, to } = desk.lastSilence;

    if (now - desk.lastHeard > heardEveryMs || now - to < 2 * heardWithinMs)
      listening = setTimeout(listen, heardWithinMs);
    else sayAgain(unheard.filter(({ sentAt }) => sentAt > from && sentAt <= to + heardWithinMs));
  };

  const sayLost = () => {
    speaking = undefined;
    sayAgain(unheard);
  };

  const seen = new Map<string, RoomMember>();

  let table: ScoresEvent = {};
  let askedRanking = false;

  let logRead = false;

  const tellScores = (scores: { name: string; points: number }[]) => {
    const scorers: Scorer[] = scores.map(({ name }) => {
      const member = seen.get(name);

      return { id: member?.id ?? `was:${name}`, name, color: member?.color ?? '' };
    });

    table = { scores: scores.map(({ points }, at) => ({ playerId: scorers[at].id, points })), scorers };
    desk.tell('onScores', table);
  };

  const tell = (said: Said) => {
    switch (said.kind) {
      case 'line':
        return desk.tell('onChat', said.line);
      case 'whisper':
        return desk.tell('onWhisper', said.line);
      case 'vote':
        return desk.tell('onVote', said.vote);
      case 'scores':
        return tellScores(said.scores);
      default:
        return undefined;
    }
  };

  const askRanking = () => {
    const room = store.room();

    if (!room?.endTime || !room.scores || askedRanking) return;

    askedRanking = true;
    desk.say('/endstats');
  };

  store.remarks.subscribe(text => tell(talk.noticed(text)));
  store.quietCommands.subscribe(line => {
    const deleted = /^\/delnote (\d+)$/.exec(line)?.[1];

    if (deleted) talk.leaveOut(`Note ${deleted} deleted.`, `Note ${deleted} not found.`);

    speak(() => desk.say(line));
  });

  return {
    entering: () => {
      waiting = [];
      unheard = [];
      talk.forget();
      seen.clear();
      table = {};
      askedRanking = false;
    },
    joining: () => ({ ts: talk.since }),
    adopt: () => talk.startReplay(),
    resynced: askRanking,
    state: isDelta => {
      const chat = isDelta && !logRead ? {} : { chat: talk.lines };

      logRead = false;

      return { ...chat, scores: table.scores, scorers: table.scorers };
    },
    sends: {
      chat: text => {
        const line = asSpelled(toReaggieEmotes(text));
        const [command] = line.split(' ', 1);
        const unsaved = unsavedWordsIn(line);
        const burst = burstOf(line);

        if (command === '/clear')
          desk.tell('onUnsaid', { type: 'Unsaid', sender: '', sequences: talk.clear() });
        else if (command === '/cleanup') desk.send({ type: 'cleanup_layout' });
        else if (line === '/card' && isUnfinished(store.ticket())) cardOpen.set(true);
        else if (unsaved !== undefined)
          for (const words of linesFor(unsaved.replace(/\s+/g, ' '), maxLine - '/s '.length))
            speak(() => desk.say(`/s ${words}`));
        else if (isBroken(line)) tell(talk.noticed(brokenCommand()));
        else if (line.startsWith('/')) speak(() => desk.say(line));
        else if (burst) speak(() => desk.send({ type: 'emote', emotes: burst }), emoteCost);
        else for (const message of linesFor(line)) speak(() => sayLine(message));
      },
      whisper: (to, text) => {
        if (!members().some(member => member.id === to)) {
          tell(talk.noticed(whisperGone()));
          return;
        }

        for (const line of linesFor(toReaggieEmotes(text), 270, Infinity)) {
          speak(() => {
            talk.whispered(to, line);
            desk.send({ type: 'whisperid', id: Number(to.slice(1)), msg: `;${line}` });
          }, 0);
        }
      },
      edit: (sequence, text) => {
        const mid = talk.midOf(sequence);
        const message = toReaggieEmotes(text);

        if (message.length > maxLine || message.split('\n').length > maxRows)
          tell(talk.noticed(editTooLong()));
        else if (mid !== undefined) desk.send({ type: 'chat_edit', mid, message });
      },
      unsay: sequence => {
        if (!store.rights().has('ManageChat')) {
          tell(talk.noticed(noDeleting()));
          return;
        }

        const mid = talk.midOf(sequence);

        if (mid !== undefined) desk.send({ type: 'chat_delete', mid });
      },
      unsayAll: playerId => {
        const mid = talk.lastMidOf(playerId);

        if (mid !== undefined) desk.send({ type: 'chat_delete', mid, allFromIp: true });
      },
    },
    texts: {
      users: () => {
        members().forEach(member => seen.set(member.name, member));
        talk.forgetGone(members());
      },
      ready: () => {
        const before = talk.lines.length;

        talk.settle(me());
        logRead = true;

        if (before || talk.lines.length) desk.tellState();

        if (unheard.length) {
          clearTimeout(speaking);
          speaking = setTimeout(sayLost, lateMs);
        } else setTimeout(speakRest);

        setTimeout(askRanking);

        if (isLive || !store.room()?.scores) return;

        setTimeout(() => {
          talk.expectScores();
          desk.say('/scores');
        });
      },
      chat: message => {
        const at = unheard.findIndex(line => line.message === message['message']);

        if (at >= 0) unheard.splice(at, 1);

        const key = newKeyIn(message);

        if (key !== undefined) store.room.update(room => room && { ...room, key });

        tell(talk.said(message as unknown as ReaggieChat, me(), members()));
      },
      emote: message => {
        const emotes = Array.isArray(message['emotes']) ? message['emotes'].map(String) : [];

        desk.tell(
          'onChat',
          talk.burst(numberIn(message, 'id'), textIn(message, 'name'), textIn(message, 'color'), emotes),
        );
      },
      update: askRanking,
      endstats: message => {
        const ranking = rankingOf(message['ranking']);

        if (ranking.length) tellScores(ranking);

        store.awards.set(awardsOf(message));
      },
      chat_edit: message => {
        const edit = talk.edited(
          numberIn(message, 'mid'),
          textIn(message, 'message'),
          numberIn(message, 'editedAt'),
        );

        if (edit) desk.tell('onEdit', edit);
      },
      chat_delete: message => {
        const sequences = talk.deleted(Array.isArray(message['mids']) ? message['mids'].map(Number) : []);

        if (sequences.length) desk.tell('onUnsaid', { type: 'Unsaid', sender: '', sequences });
      },
    },
  };
};

const brokenCommand = () =>
  $localize`:@@jiggieChat.brokenCommand:That command doesn't work. To whisper, press the name of a player.`;

const noDeleting = () => $localize`:@@jiggieChat.noDeleting:You can't delete messages here.`;

const editTooLong = () =>
  $localize`:@@jiggieChat.editTooLong:Your change wasn't saved: a message here can have ${maxLine}:count: characters and ${maxRows}:rows: lines at most.`;

function numberIn(message: ReaggieText, key: string): number {
  return Number(message[key]);
}

function textIn(message: ReaggieText, key: string): string {
  const value = message[key];

  return typeof value === 'string' ? value : '';
}
