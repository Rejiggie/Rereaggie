import { inject, Injectable, InjectionToken, Injector, signal } from '@angular/core';
import { PointerNotes } from 'rejiggie-client/pointer-note/pointer-note.svc';
import { IHubService, PlayerPoints, Puzzle, RoomSnapshot, ScoresEvent } from 'rejiggie-client/shapes/hub.s';
import { noRules, RoomSettings } from 'rejiggie-client/shapes/room.s';
import { giveCuts } from 'rejiggie-client/tabletop/piece/piece.m';
import { serveFilmFrom, servePictureFrom } from 'rejiggie-client/tabletop/surface/picture-store';
import { HubListeners } from 'rejiggie-client/tabletop/transport/listeners';
import { drawFace } from '../cut/face-drawing';
import { steerFilm } from '../film/film-steer';
import { boardFamily } from './board-family.m';
import { heardEveryMs } from './own-moves.m';
import { asCommand, asWords } from './command.m';
import { encodeHeartbeat, encodeJoin, Opcode, readMessage, readRoomSync } from './codec.m';
import {
  MakeReaggieFamily,
  ReaggieDesk,
  ReaggieEvents,
  ReaggieFamily,
  ReaggieSends,
  ReaggieText,
} from './family.s';
import { ReaggieMessage, ReaggieRoom } from './frames.s';
import { reaggieGate, refusedClose } from '../gate';
import { reaggieAddress } from '../origin';
import { playerIdOf, ReaggieProblem, ReaggieReplica } from './replica.m';
import { roomFamilies } from '../room/families';
import { isSolo } from '../solo/solo.m';
import { SoloRoomsService } from '../solo/solo-rooms.svc';
import { openSolo } from '../solo/solo-socket';

export const reaggieSocket = new InjectionToken<(url: string, roomId: string) => WebSocket>('reaggieSocket', {
  providedIn: 'root',
  factory: () => {
    const solo = inject(SoloRoomsService);
    const injector = inject(Injector);
    const unsaved = () =>
      injector
        .get(PointerNotes)
        .warn(
          $localize`:@@jiggieSolo.unsaved:Your browser can't save this puzzle. What you do now is gone once you close this tab.`,
        );

    return (url, roomId) => (isSolo(roomId) ? openSolo(solo, roomId, unsaved) : new WebSocket(url));
  },
});

export const reaggieFamilies = new InjectionToken<readonly MakeReaggieFamily[]>('reaggieFamilies', {
  providedIn: 'root',
  factory: () => [boardFamily, ...roomFamilies],
});

export type ReaggieRefusal =
  'address' | 'roomId' | 'missing' | 'silent' | 'closed' | 'unreachable' | 'refused';

const openTimeout = 8000;
const directTimeout = 3000;

/** Their server may take 25 seconds to start a room that nobody was in. */
const answerTimeout = 30_000;

const calmAfter = 60_000;

/** Their server sends a heartbeat every two seconds, so this long without a word the line is dead. */
const lookEvery = 5000;
const silentLooks = 3;

/** What a room's process needs to end before a visitor starts it again. */
const endsWithin = 1000;

const noSuchRoom = 'No such room';

const initialFrameTimeout = 'Initial frame timeout';

@Injectable({ providedIn: 'root' })
export class ReaggieHubService extends HubListeners implements IHubService, ReaggieDesk {
  readonly name = 'outside' as const;

  clientId = '';

  readonly problem = signal<ReaggieProblem | undefined>(undefined);

  readonly refusal = signal<ReaggieRefusal | undefined>(undefined);

  readonly said = signal('');

  readonly unread = new Map<string, number>();

  readonly replica = new ReaggieReplica();

  lastHeard = 0;
  lastSilence = { from: 0, to: 0 };

  private readonly _address = inject(reaggieAddress);
  private readonly _open = inject(reaggieSocket);
  private readonly _gate = inject(reaggieGate);

  private _socket?: WebSocket;
  private _heard = 0;
  private _me = -1;
  private _sequence = 0;
  private _ready = false;

  private _toldPuzzles?: readonly Puzzle[];
  private _roomId = '';
  private _reachedRoom = '';

  private _rejoins = 0;
  private _rejoinedAt = 0;
  private _rejoinTimer?: ReturnType<typeof setTimeout>;

  private readonly _points = new Map<string, number>();

  private _ahead = 0;

  private _shownRoom?: string;
  private _shownPictures: string[] = [];

  private readonly _families: readonly ReaggieFamily[] = inject(reaggieFamilies).map(make => make(this));

  readonly grab = this.asking('grab');
  readonly grabs = this.asking('grabs');
  readonly steal = this.asking('steal');
  readonly move = this.asking('move');
  readonly moves = this.asking('moves');
  readonly drop = this.asking('drop');
  readonly dropMany = this.asking('dropMany');
  readonly area = this.asking('area');
  readonly removeArea = this.asking('removeArea');
  readonly chat = this.asking('chat');
  readonly whisper = this.asking('whisper');
  readonly queue = this.asking('queue');
  readonly push = this.asking('push');
  readonly skip = this.asking('skip');
  readonly unqueue = this.asking('unqueue');
  readonly requeue = this.asking('requeue');
  readonly card = this.asking('card');
  readonly kick = this.asking('kick');
  readonly ban = this.asking('ban');
  readonly voteKick = this.asking('voteKick');
  readonly makeHost = this.asking('makeHost');
  readonly blockJukebox = this.asking('blockJukebox');
  readonly blockAreas = this.asking('blockAreas');
  readonly unsay = this.asking('unsay');
  readonly unsayAll = this.asking('unsayAll');
  readonly edit = this.asking('edit');
  readonly trustIdOf = this.asking('trustIdOf');
  readonly callHelper = this.asking('callHelper');
  readonly dismissHelper = this.asking('dismissHelper');
  readonly feedHelper = this.asking('feedHelper');
  readonly holdHelper = this.asking('holdHelper');
  readonly moveHelper = this.asking('moveHelper');
  readonly dropHelper = this.asking('dropHelper');
  readonly makePoll = () => undefined;
  readonly votePoll = () => undefined;
  readonly closePoll = () => undefined;
  readonly removePoll = () => undefined;
  readonly patHelper = this.asking('patHelper');
  readonly placeFun = this.asking('placeFun');
  readonly board = this.asking('board');
  readonly restore = this.asking('restore');
  readonly select = this.asking('select');
  readonly deselect = this.asking('deselect');
  readonly lock = this.asking('lock');
  readonly unlock = this.asking('unlock');
  readonly profile = this.asking('profile');
  readonly present = this.asking('present');

  get me(): number {
    return this._me;
  }

  get ready(): boolean {
    return this._ready;
  }

  get roomId(): string {
    return this._roomId;
  }

  startConnection(roomId: string): Promise<void> {
    const alone = isSolo(roomId);
    const url = alone ? '' : this._address.socket;

    if (url === undefined) return this.refuse('address', 'Reaggie rooms are only opened on a local server');

    if (!/^[^/?#\p{Cc}]{1,40}$/u.test(roomId)) return this.refuse('roomId', 'Not a Reaggie room id');

    if (!alone && this._gate.refused()) return this.refuse('refused', 'jiggie.fun refused');

    if (roomId !== this._roomId) this.sayTheRest();

    this.stopConnection();
    this.refusal.set(undefined);

    if (roomId !== this._roomId) {
      this.said.set('');
      this._roomId = roomId;
      this._points.clear();
      this._families.forEach(family => family.entering?.(roomId));
    }

    return new Promise<void>((resolve, reject) => {
      const socket = this._open(url, roomId);
      const isDirect = !alone && this._address.isDirect;
      let isOpen = false;
      const silent = () => {
        if (isDirect && !isOpen && this._socket === socket) return ordinary();

        fail('silent', 'The Reaggie room did not answer');
      };
      let timer = setTimeout(silent, isDirect ? directTimeout : openTimeout);
      const ordinary = () => {
        clearTimeout(timer);
        this._address.isDirect = false;
        this.startConnection(roomId).then(resolve, reject);
      };
      const fail = (refusal: ReaggieRefusal, reason: string) => {
        clearTimeout(timer);
        socket.close();
        if (this._socket === socket) this._socket = undefined;
        if (!this._socket) this.refusal.set(refusal);
        reject(new Error(reason));
      };
      const missing = () => {
        if (this._ready) {
          this._socket = undefined;
          this._ready = false;
          socket.close();
          this.rejoin(endsWithin);
          return;
        }

        if (this._reachedRoom === roomId) this.tell('onDeleted');
        fail('missing', 'No such Reaggie room');
      };

      this._socket = socket;
      this._ready = false;
      socket.binaryType = 'arraybuffer';
      socket.onopen = () => {
        isOpen = true;
        clearTimeout(timer);
        timer = setTimeout(silent, answerTimeout);
        socket.send(encodeJoin(roomId, this.join()));
      };
      socket.onmessage = event => {
        if (this._socket !== socket) return;

        this._heard++;
        if (this._ready) this.hears(Date.now());

        const message = readMessage(event.data as string | ArrayBuffer);

        if (message.type === 'noroom') return missing();

        this.handle(message);

        if (this._ready && this.replica.outOfStep) this.rejoin();

        if (message.type === 'ready' && !this._ready) {
          this._ready = true;
          this.lastHeard = Date.now();
          this.said.set('');
          this._reachedRoom = roomId;
          clearTimeout(timer);
          if (!alone) this.watch(socket);
          resolve();
        }
      };
      socket.onclose = event => {
        if (this._socket !== socket) return;

        if (isDirect && !isOpen) return ordinary();

        this._socket = undefined;

        if (event.reason === noSuchRoom) return missing();

        this.said.set(event.reason === initialFrameTimeout ? '' : (event.reason ?? ''));

        if (event.code === refusedClose) this._gate.shut(Number(event.reason));

        const dealtWith = this._families.some(family => family.closed?.(event.code, event.reason));

        if (!this._ready) return fail('closed', `The Reaggie room closed (${event.code})`);

        if (dealtWith) return;

        this.tell('onClosed', `reaggie ${event.code}`);
      };
      socket.onerror = () => {
        if (!this._ready) fail('unreachable', 'The Reaggie room could not be reached');
      };
    });
  }

  private hears(now: number) {
    if (now - this.lastHeard > heardEveryMs) this.lastSilence = { from: this.lastHeard, to: now };

    this.lastHeard = now;
  }

  /** A line can go dead without a word: counted in looks, so that a computer that slept is not taken for one. */
  private watch(socket: WebSocket) {
    let heard = this._heard;
    let looks = 0;
    const timer = setInterval(() => {
      if (this._socket !== socket) return clearInterval(timer);

      looks = heard === this._heard ? looks + 1 : 0;
      heard = this._heard;

      if (looks < silentLooks) return;

      clearInterval(timer);
      this._socket = undefined;
      this._ready = false;
      socket.close();
      this.tell('onClosed', 'reaggie silent');
    }, lookEvery);
  }

  private sayTheRest() {
    if (this._ready) this._families.forEach(family => family.leaving?.());
  }

  stopConnection(isLeaving = false) {
    if (isLeaving) this.sayTheRest();

    const socket = this._socket;

    clearTimeout(this._rejoinTimer);
    this._rejoinTimer = undefined;
    this._socket = undefined;
    this._ready = false;
    socket?.close();

    // The page goes on with this board while the line is away.
    if (!isLeaving) return;

    this.unshow();
    this._toldPuzzles = undefined;
    this._families.forEach(family => family.left?.());
    this.replica.forget();
  }

  send(message: ReaggieText | ArrayBuffer) {
    if (message instanceof ArrayBuffer) this.pass(message);
    else if (message['type'] !== 'chat') this.pass(JSON.stringify(message));
    else this.pass(JSON.stringify({ ...message, message: asWords(String(message['message'])) }));
  }

  say(command: string) {
    this.pass(JSON.stringify({ type: 'chat', message: asCommand(command) }));
  }

  private pass(data: string | ArrayBuffer) {
    if (this._ready) this._socket?.send(data);
  }

  override tell<K extends keyof ReaggieEvents>(event: K, ...told: Parameters<ReaggieEvents[K]>) {
    if (event === 'onDrops') this.count(...(told as Parameters<ReaggieEvents['onDrops']>));
    else if (event === 'onScores') this.recount(...(told as Parameters<ReaggieEvents['onScores']>));

    super.tell(event, ...told);
  }

  nextSequence(): number {
    return ++this._sequence;
  }

  tellRules() {
    this.tell('onRules', { type: 'Rules', sender: '', hosted: true, settings: this.rules() });
  }

  tellState() {
    const sequence = this.nextSequence();
    const board = (this.problem() ? new ReaggieReplica() : this.replica).snapshot(sequence);
    const isDelta = this._ready && board.hasBoard && this._toldPuzzles === this.replica.puzzles;
    const parts = this._families.map(family => family.state?.(isDelta) ?? {});

    this._toldPuzzles = board.hasBoard ? this.replica.puzzles : undefined;

    this.tell(
      'onState',
      Object.assign({}, board, isDelta ? this.replica.changes(this._me, sequence) : {}, ...parts, {
        hosted: true,
        settings: this.rules(),
        ...(this._points.size ? { scores: this.scores() } : {}),
      }) as RoomSnapshot,
    );

    if (isDelta) return;

    // The board clears every hold once it has built itself anew, which it does before the next task.
    setTimeout(() => this._families.forEach(family => family.stated?.()));
  }

  cover(problem: ReaggieProblem) {
    this.problem.set(problem);
    this.unshow();
    this.tellState();
  }

  rejoin(atLeast = 0) {
    if (this._rejoinTimer !== undefined) return;

    if (Date.now() - this._rejoinedAt > calmAfter) this._rejoins = 0;

    const wait = Math.max(atLeast, this._rejoins ? Math.min(1000 * 2 ** (this._rejoins - 1), 15_000) : 0);

    this._rejoins++;
    this._rejoinedAt = Date.now() + wait;

    if (wait) this._rejoinTimer = setTimeout(() => this.joinAgain(), wait);
    else this.joinAgain();
  }

  private joinAgain() {
    this.startConnection(this._roomId).catch((error: unknown) =>
      this.tell('onClosed', error instanceof Error ? error.message : String(error)),
    );
  }

  useAccount() {
    if (!this.replica.room?.anon) this.send({ type: 'token', token: this.join().token });
  }

  private count(...[, senderId, , points]: Parameters<ReaggieEvents['onDrops']>) {
    if (points) this._points.set(senderId, (this._points.get(senderId) ?? 0) + points);
  }

  private recount({ scores }: ScoresEvent) {
    if (!scores) return;

    this._points.clear();

    for (const { playerId, points } of scores) this._points.set(playerId, points);
  }

  private scores(): PlayerPoints[] {
    return [...this._points].map(([playerId, points]) => ({ playerId, points }));
  }

  private become(me: number) {
    const points = this._points.get(this.clientId);

    if (points !== undefined) this._points.delete(this.clientId);

    this._me = me;
    this.clientId = playerIdOf(me);

    if (points !== undefined) this._points.set(this.clientId, points);
  }

  private refuse(refusal: ReaggieRefusal, reason: string): Promise<never> {
    this.refusal.set(refusal);

    return Promise.reject(new Error(reason));
  }

  private join() {
    return Object.assign(
      { name: '', color: '', secret: '', token: '', ts: 0, bingoToken: '' },
      ...this._families.map(family => family.joining?.() ?? {}),
    ) as Parameters<typeof encodeJoin>[1];
  }

  private rules(): RoomSettings {
    return Object.assign(
      {},
      noRules,
      ...this._families.map(family => family.settings?.() ?? {}),
      this.replica.table,
    ) as RoomSettings;
  }

  private show() {
    this.unshow();

    if (this.problem()) return;

    this._shownRoom = this._roomId;
    this._shownPictures = this.replica.puzzles.flatMap(puzzle =>
      [puzzle.picture, puzzle.back?.picture].filter(url => url !== undefined),
    );
    giveCuts(this._shownRoom, this.replica.cuts);

    for (const url of this._shownPictures) {
      const face = this.replica.faces.get(url);

      if (face) servePictureFrom(url, face.url, file => drawFace(face, file));
      else servePictureFrom(url, url);

      if (face?.film) {
        const { film, at } = face;

        serveFilmFrom(url, {
          url: face.url,
          lies: at,
          begin: video =>
            steerFilm(
              video,
              film,
              () => this.replica.isSolved(film.set),
              () => this.serverNow(),
            ),
        });
      }
    }
  }

  private unshow() {
    if (this._shownRoom !== undefined) giveCuts(this._shownRoom);

    for (const url of this._shownPictures) {
      servePictureFrom(url);
      serveFilmFrom(url);
    }

    this._shownRoom = undefined;
    this._shownPictures = [];
  }

  serverNow(): number {
    return Date.now() - this._ahead;
  }

  private handle(message: ReaggieMessage) {
    if (message.opcode === Opcode.Heartbeat) {
      const ahead = message.view && message.view.byteLength >= 11 ? message.view.getFloat64(3, true) : NaN;

      if (Number.isFinite(ahead)) this._ahead = ahead;
      if (this._me >= 0) this._socket?.send(encodeHeartbeat(this._me, Date.now()));

      return;
    }

    this._families.forEach(family => family.settle?.());

    if (message.opcode === Opcode.RoomSync && message.view) {
      const room = readRoomSync(message.view);

      if (room) this.adopt(room);
      else if (this._ready) this.rejoin();
      else this._socket?.close();

      return;
    }

    switch (message.type) {
      case 'version':
        return;
      case 'me':
        this.become(Number(message.text?.['id']));
        return;
      case 'room':
        this.adopt(message.text?.['room'] as ReaggieRoom, true);
        return;
    }

    let taken = false;

    for (const family of this._families) {
      if (message.text && family.texts && Object.hasOwn(family.texts, message.type)) {
        family.texts[message.type](message.text);
        taken = true;
      } else if (message.view && message.opcode !== undefined && family.opcodes?.[message.opcode]) {
        family.opcodes[message.opcode](message.view);
        taken = true;
      }
    }

    if (!taken) this.unread.set(message.type, (this.unread.get(message.type) ?? 0) + 1);
  }

  adopt(room: ReaggieRoom, isForAll = false) {
    if (!this._ready) this.replica.forgetHolders();

    const again = this.replica.adopt(room, image => this._address.picture(image), !this._ready);

    this.problem.set(this.replica.problem);

    if (!again || !this._ready) this.show();

    for (const family of this._families) {
      if (this._ready) family.resynced?.(room, again, isForAll);
      else family.adopt?.(room);
    }

    this.tellState();
  }

  private asking<K extends keyof ReaggieSends>(name: K) {
    return (...asked: Parameters<NonNullable<ReaggieSends[K]>>) => {
      const send = this._families.find(family => family.sends?.[name])?.sends?.[name];

      (send as ((...args: unknown[]) => void) | undefined)?.(...(asked as unknown[]));
    };
  }
}
