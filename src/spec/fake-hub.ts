import { CardAnswer, CardAsk, CardNews, PointsLedger } from 'rejiggie-client/scratch-card/card.s';
import { Area, DropSorting, SortClaim } from 'rejiggie-client/shapes/area.s';
import {
  BingoState,
  BingoWin,
  BoardEvent,
  ChatLine,
  HelperState,
  IHubService,
  JukeboxState,
  PicturesEvent,
  PiecePlacement,
  Puzzle,
  RestoreEvent,
  RoomMember,
  RoomSnapshot,
  RoomTransport,
  ScoresEvent,
  WhisperLine,
} from 'rejiggie-client/shapes/hub.s';
import { noRules, RoomRight, RoomSettings } from 'rejiggie-client/shapes/room.s';
import { HubListeners } from 'rejiggie-client/tabletop/transport/listeners';

export class FakeHub extends HubListeners implements IHubService {
  clientId = '';
  readonly sent: { kind: string; pieceId: string; x?: number; y?: number; since?: number }[] = [];
  answersBoards = true;
  readonly boards: {
    puzzles: Puzzle[];
    scatterMode: string;
    seed: number;
    placements: PiecePlacement[];
  }[] = [];
  readonly restores: number[] = [];
  readonly sets: { kind: string; pieceIds: string[] }[] = [];
  readonly batches: PiecePlacement[][] = [];
  readonly joins: number[] = [];
  readonly sorts: SortClaim[][] = [];
  readonly areasSent: Area[] = [];
  readonly areasRemoved: string[] = [];
  readonly said: string[] = [];
  readonly whispered: { to: string; text: string }[] = [];
  readonly queued: string[] = [];
  readonly pushed: string[] = [];
  readonly requests: string[] = [];
  readonly skipped: number[] = [];
  readonly unqueued: number[] = [];
  readonly moveBatches: PiecePlacement[][] = [];
  readonly grabBatches: string[][] = [];
  readonly profiles: { name: string; color: string; avatar?: string; banner?: string }[] = [];
  readonly cardAsks: CardAsk[] = [];
  readonly started: string[] = [];
  readonly sinceOnConnect: number[] = [];
  private _state: ((state: RoomSnapshot) => void | Promise<void>)[] = [];
  override readonly onState = (cb: Parameters<IHubService['onState']>[0]) => {
    this._state.push(cb);

    return () => undefined;
  };
  constructor(readonly name: RoomTransport) {
    super();
  }

  emitPutBack(count: number) {
    this.tell('onPutBack', count);
  }

  readonly presented: { key: string; trust: string }[] = [];
  readonly kicks: string[] = [];
  readonly bans: string[] = [];
  readonly voteKicks: string[] = [];
  readonly madeHost: string[] = [];
  readonly jukeboxBlocks: { playerId: string; blocked: boolean }[] = [];
  readonly areaBlocks: { playerId: string; blocked: boolean }[] = [];
  readonly unsays: number[] = [];
  readonly unsayAlls: string[] = [];
  readonly edits: { sequence: number; text: string }[] = [];
  readonly requeued: number[] = [];
  readonly trustAsks: string[] = [];
  present(key: string, trust: string) {
    this.presented.push({ key, trust });
  }
  ban(playerId: string) {
    this.bans.push(playerId);
  }
  kick(playerId: string) {
    this.kicks.push(playerId);
  }
  voteKick(playerId: string) {
    this.voteKicks.push(playerId);
  }
  makeHost(playerId: string) {
    this.madeHost.push(playerId);
  }
  blockJukebox(playerId: string, blocked: boolean) {
    this.jukeboxBlocks.push({ playerId, blocked });
  }
  blockAreas(playerId: string, blocked: boolean) {
    this.areaBlocks.push({ playerId, blocked });
  }
  unsay(sequence: number) {
    this.unsays.push(sequence);
  }
  unsayAll(playerId: string) {
    this.unsayAlls.push(playerId);
  }
  edit(sequence: number, text: string) {
    this.edits.push({ sequence, text });
  }
  requeue(trackId: number) {
    this.requeued.push(trackId);
  }
  trustIdOf(playerId: string) {
    this.trustAsks.push(playerId);
  }
  readonly helperCalls: { method: string; args: unknown[] }[] = [];
  callHelper() {
    this.helperCalls.push({ method: 'callHelper', args: [] });
  }
  dismissHelper(id: number) {
    this.helperCalls.push({ method: 'dismissHelper', args: [id] });
  }
  feedHelper(id: number, cakes: number) {
    this.helperCalls.push({ method: 'feedHelper', args: [id, cakes] });
  }
  holdHelper(id: number, x: number, y: number) {
    this.helperCalls.push({ method: 'holdHelper', args: [id, x, y] });
  }
  moveHelper(id: number, x: number, y: number) {
    this.helperCalls.push({ method: 'moveHelper', args: [id, x, y] });
  }
  dropHelper(id: number, x: number, y: number) {
    this.helperCalls.push({ method: 'dropHelper', args: [id, x, y] });
  }
  patHelper(id: number, patting: boolean) {
    this.helperCalls.push({ method: 'patHelper', args: [id, patting] });
  }
  placeFun() {
    return undefined;
  }
  makePoll() {
    return undefined;
  }
  votePoll() {
    return undefined;
  }
  closePoll() {
    return undefined;
  }
  removePoll() {
    return undefined;
  }
  emitHelper(helper: HelperState) {
    this.tell('onHelper', helper);
  }
  emitHelperGone(id: number) {
    this.tell('onHelperGone', id);
  }
  emitHelperRefused(reason: string) {
    this.tell('onHelperRefused', reason);
  }
  emitBingo(state: BingoState) {
    this.tell('onBingo', state);
  }
  emitBingoWin(win: BingoWin) {
    this.tell('onBingoWin', win);
  }
  emitDeleted() {
    this.tell('onDeleted');
  }
  emitHosting(key: string) {
    this.tell('onHosting', { type: 'Hosting', sender: 'server', key });
  }
  emitKicked(minutes: number, banned = false) {
    this.tell('onKicked', { type: 'Kicked', sender: 'server', minutes, banned });
  }
  emitEdit(line: number, text: string, sequence = line + 100, atUtc = '2026-12-11T20:05:00Z') {
    this.tell('onEdit', { type: 'Edit', sender: 'p1', sequence, line, text, atUtc });
  }
  emitUnsaid(...sequences: number[]) {
    this.tell('onUnsaid', { type: 'Unsaid', sender: 'server', sequences });
  }
  emitTrust(playerId: string, trustId: string) {
    this.tell('onTrust', { type: 'Trust', sender: 'server', playerId, trustId });
  }
  emitRules(hosted: boolean, settings: Partial<RoomSettings> = {}, tableChangedBy?: string) {
    this.tell('onRules', {
      type: 'Settings',
      sender: 'server',
      hosted,
      settings: { ...noRules, ...settings },
      tableChangedBy,
    });
  }
  emitAccess(host: boolean, rights: RoomRight[] = []) {
    this.tell('onAccess', { type: 'Access', sender: 'server', host, rights });
  }
  async startConnection(roomId: string, since = -1) {
    this.started.push(roomId);
    this.sinceOnConnect.push(since);
    this.clientId = `${this.name}-id`;
  }
  stopConnection() {
    // nothing to tear down
  }
  grab(pieceId: string) {
    this.sent.push({ kind: 'grab', pieceId });
  }
  grabs(pieceIds: string[]) {
    this.grabBatches.push(pieceIds);
  }
  steal(pieceId: string) {
    this.sent.push({ kind: 'steal', pieceId });
  }
  move(pieceId: string, x: number, y: number, since?: number) {
    this.sent.push({ kind: 'move', pieceId, x, y, since });
  }
  moves(placements: PiecePlacement[]) {
    this.moveBatches.push(placements);
  }
  drop(pieceId: string, x: number, y: number, since?: number) {
    this.sent.push({ kind: 'drop', pieceId, x, y, since });
  }
  dropMany(placements: PiecePlacement[], since?: number, joins = 0, sorts: SortClaim[] = []) {
    this.batches.push(placements);
    this.joins.push(joins);
    this.sorts.push(sorts);

    for (const at of placements)
      this.sent.push({ kind: 'drop', pieceId: at.pieceId, x: at.x, y: at.y, since });
  }
  profile(name: string, color: string, avatar?: string, banner?: string) {
    this.profiles.push({ name, color, ...(avatar ? { avatar } : {}), ...(banner ? { banner } : {}) });
  }
  chat(text: string) {
    this.said.push(text);
  }
  whisper(to: string, text: string) {
    this.whispered.push({ to, text });
  }
  queue(video: string, request: string) {
    this.queued.push(video);
    this.requests.push(request);
  }
  push(video: string, request: string) {
    this.pushed.push(video);
    this.requests.push(request);
  }
  skip(trackId: number) {
    this.skipped.push(trackId);
  }
  unqueue(trackId: number) {
    this.unqueued.push(trackId);
  }
  board(puzzles: Puzzle[], scatterMode: string, seed: number, placements: PiecePlacement[]) {
    this.boards.push({ puzzles, scatterMode, seed, placements });

    if (this.answersBoards && (this.name === 'sse' || this.name === 'signalr'))
      this.emitBoard({
        sender: this.clientId,
        hand: (this as IHubService).handId || this.clientId,
        puzzles,
        scatterMode,
        seed,
        placements,
      });
  }
  restore(toSequence: number) {
    this.restores.push(toSequence);
  }
  select(pieceIds: string[]) {
    this.sets.push({ kind: 'select', pieceIds });
  }
  deselect(pieceIds: string[]) {
    this.sets.push({ kind: 'deselect', pieceIds });
  }
  lock(pieceIds: string[]) {
    this.sets.push({ kind: 'lock', pieceIds });
  }
  unlock(pieceIds: string[]) {
    this.sets.push({ kind: 'unlock', pieceIds });
  }
  pause(seconds: number) {
    this.tell('onPaused', seconds);
  }
  saves(isSaving: boolean) {
    this.tell('onUnsaved', !isSaving);
  }
  card(ask: CardAsk) {
    this.cardAsks.push(ask);
  }
  emitPictures(event: PicturesEvent) {
    this.tell('onPictures', event);
  }
  emitGrab(pieceId: string, senderId: string) {
    this.tell('onGrab', pieceId, senderId);
  }
  emitGrabs(pieceIds: string[], senderId: string) {
    this.tell('onGrabs', pieceIds, senderId);
  }
  emitSteal(pieceId: string, thiefId: string, previous: string) {
    this.tell('onSteal', pieceId, thiefId, previous);
  }
  emitMove(pieceId: string, x: number, y: number) {
    this.tell('onMove', pieceId, x, y);
  }
  emitMoves(placements: PiecePlacement[]) {
    this.tell('onMoves', placements);
  }
  emitCarry(hand: string, dx: number, dy: number) {
    this.tell('onCarry', hand, dx, dy);
  }
  emitDrop(
    pieceId: string,
    x: number,
    y: number,
    sequence = -1,
    senderId = 'peer',
    points = 0,
    sorting?: DropSorting,
  ) {
    this.tell('onDrop', pieceId, x, y, sequence, senderId, points, sorting);
  }
  emitDrops(
    placements: PiecePlacement[],
    senderId: string,
    sequence = -1,
    points = 0,
    sorting?: DropSorting,
  ) {
    this.tell('onDrops', placements, senderId, sequence, points, sorting);
  }
  area(area: Area) {
    this.areasSent.push(area);
  }
  removeArea(id: string) {
    this.areasRemoved.push(id);
  }
  emitAreas(areas: Area[], senderId = 'server') {
    this.tell('onAreas', areas, senderId);
  }
  emitChat(line: ChatLine) {
    this.tell('onChat', line);
  }
  emitWhisper(line: WhisperLine) {
    this.tell('onWhisper', line);
  }
  emitWhispers(lines: WhisperLine[]) {
    this.tell('onWhispers', lines);
  }
  emitJukebox(state: JukeboxState) {
    this.tell('onJukebox', state);
  }
  emitJukeboxRefused(reason: string) {
    this.tell('onJukeboxRefused', reason);
  }
  emitBalance(balance: number, ledger?: PointsLedger) {
    this.tell('onBalance', balance, ledger);
  }
  emitScores(event: ScoresEvent) {
    this.tell('onScores', event);
  }
  emitPresence(members: RoomMember[]) {
    this.tell('onPresence', members);
  }
  emitSelect(pieceIds: string[], senderId: string) {
    this.tell('onSelect', pieceIds, senderId);
  }
  emitDeselect(pieceIds: string[], senderId: string) {
    this.tell('onDeselect', pieceIds, senderId);
  }
  emitLock(pieceIds: string[], senderId: string) {
    this.tell('onLock', pieceIds, senderId);
  }
  emitUnlock(pieceIds: string[], senderId: string) {
    this.tell('onUnlock', pieceIds, senderId);
  }
  /** The facade does not await a Board's consumers; await {@link settle} before reading the result. */
  emitBoard(event: Partial<BoardEvent> = {}) {
    const full: BoardEvent = {
      type: 'Board',
      sender: 'peer',
      puzzles: [],
      scatterMode: '',
      seed: 0,
      chapter: 1,
      sequence: -1,
      placements: [],
      ...event,
    };

    this.tell('onBoard', full);
  }
  emitRestore(event: Partial<RestoreEvent> = {}) {
    const full: RestoreEvent = {
      type: 'Restore',
      sender: 'peer',
      chapter: 1,
      sequence: -1,
      toSequence: 0,
      newChapter: false,
      puzzles: [],
      scatterMode: '',
      seed: 0,
      placements: [],
      ...event,
    };

    this.tell('onRestore', full);
  }
  async emitState(state: Partial<RoomSnapshot> = {}) {
    const full: RoomSnapshot = {
      sequence: 0,
      isDelta: false,
      hasBoard: false,
      chapter: 0,
      puzzles: [],
      scatterMode: '',
      seed: 0,
      pieces: [],
      events: [],
      selections: [],
      locks: [],
      ...state,
    };

    for (const cb of this._state) await cb(full);
  }
  emitCard(answer: CardAnswer) {
    this.tell('onCard', answer);
  }
  emitCardNews(news: CardNews) {
    this.tell('onCardNews', news);
  }
  emitClosed(reason = 'lost') {
    this.tell('onClosed', reason);
  }
  emitVote(
    voter: string,
    target: string,
    count: number,
    needed: number,
    voterId = 'p1',
    targetId = 'p2',
    second?: boolean,
  ) {
    this.tell('onVote', {
      type: 'Vote',
      sender: 'server',
      voterId,
      voter,
      targetId,
      target,
      count,
      needed,
      second,
    });
  }
}

export const settle = () => new Promise(resolve => setTimeout(resolve, 0));
