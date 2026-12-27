import {
  HttpClient,
  HttpErrorResponse,
  HttpEventType,
  HttpHeaders,
  HttpResponse,
} from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import {
  Observable,
  catchError,
  filter,
  firstValueFrom,
  lastValueFrom,
  map,
  tap,
  throwError,
  timeout,
} from 'rxjs';
import { fileSizeOf, StagedPuzzle } from 'rejiggie-client/puzzle-picker/staged.m';
import { PictureStep, withStep } from 'rejiggie-client/puzzle-picker/upload.m';
import { ReportKind } from 'rejiggie-client/report-room/report-kinds.m';
import { fittedIn } from 'rejiggie-client/scale/scale.m';
import { Size } from 'rejiggie-client/shapes/plane.s';
import { compressed } from 'rejiggie-client/tabletop/surface/picture-fit';
import { heldVideo, pictureFile } from 'rejiggie-client/tabletop/surface/picture-store';
import { reaggieGate } from './gate';
import { reaggieAddress, reaggieLive } from './origin';
import { ReaggieRecord, RecordList } from './accounts.m';
import { reaggieCredentials } from './credentials';
import { ListedReaggieRoom } from './listing.m';
import { LaidPuzzle, NewReaggieRoom, StagedReaggie, fieldsOf, unevenPairs } from './making.m';
import { ReviewProblem, reviewed } from './review';
import { SoloRoomsService } from './solo/solo-rooms.svc';
import { reportQuery } from './report.m';

/** A server on this computer sees no provider behind an address, and makes no room without one. */
const networkHeader = { 'x-asnum': '64512' };

const accountMs = 8_000;
const reasonLimit = 120;

const thumbnailSide = 480;
const thumbnailBytes = 100 * 1024;

/** So few pixels along the longest side that a hidden picture shows its colors and no more. */
const hiddenSide = 8;

export interface ReaggieCounts {
  active: number;
  unique_players: number;
  freespace?: string;
  announcement?: string;
  announcement_time?: number;
  announcement_timestamp?: number;
}

export interface ReaggieWarning {
  offense?: string;
  reason?: string;
  ban?: boolean;
  warn?: boolean;
  expiration?: string;
}

export interface ReaggieBingoCard {
  token: string;
  editable: boolean;
  grid: { id: string; condition: string; checked: boolean }[];
}

export interface ReaggieCondition {
  id: string;
  desc: string;
}

export interface FollowedPlayer {
  name: string;
  date: number;
  perms: number;
}

export type ReaggieReward = 'icon' | 'banner';

@Injectable({ providedIn: 'root' })
export class ReaggieServerService {
  private readonly _http = inject(HttpClient);
  private readonly _address = inject(reaggieAddress);
  private readonly _credentials = inject(reaggieCredentials);
  private readonly _gate = inject(reaggieGate);
  private readonly _solo = inject(SoloRoomsService);
  private readonly _headers: Record<string, string> = inject(reaggieLive) ? {} : networkHeader;

  readonly uploads = signal<PictureStep[]>([]);

  rooms(key = ''): Observable<ListedReaggieRoom[]> {
    return this.at('api/search', url =>
      this._http.get<ListedReaggieRoom[]>(url, { params: key ? { key } : {} }),
    );
  }

  counts(): Observable<ReaggieCounts> {
    return this.at('stats', url => this._http.get<ReaggieCounts>(url));
  }

  comics(): Observable<unknown> {
    return this.at('api/comic', url => this._http.get<unknown>(url));
  }

  pushKey(): Observable<{ vapid: string }> {
    return this.at('api/vapid', url => this._http.get<{ vapid: string }>(url));
  }

  followed(endpoint: string): Observable<{ following?: FollowedPlayer[] }> {
    return this.at(`api/sub/${encodeURIComponent(endpoint)}`, url =>
      this._http.get<{ following?: FollowedPlayer[] }>(url),
    );
  }

  unfollow(endpoint: string, place: number): Observable<unknown> {
    return this.at(`api/sub/${encodeURIComponent(endpoint)}`, url =>
      this._http.patch(url, { deleteIndex: place }),
    );
  }

  warning(): Observable<ReaggieWarning> {
    return this.at('banned', url => this._http.get<ReaggieWarning>(url));
  }

  heedWarning(): Observable<unknown> {
    return this.at('ack', url => this._http.get(url, { responseType: 'text' }));
  }

  report(room: string, kind: ReportKind, reason: string): Observable<unknown> {
    return this.at(`report/${encodeURIComponent(room)}?reason=${reportQuery(kind, reason)}`, url =>
      this._http.get(url, { responseType: 'text' }),
    );
  }

  account(token: string): Observable<ReaggieRecord> {
    // Asked for a code it doesn't know, the server never answers.
    return this.at(accountPath(token), url => this._http.get<ReaggieRecord>(url)).pipe(timeout(accountMs));
  }

  forgetEntry(token: string, list: RecordList, id: string): Observable<unknown> {
    return this.at(accountPath(token), url => this._http.patch(url, { name: 'Anonymous', [list]: [{ id }] }));
  }

  bingoCard(token: string): Observable<ReaggieBingoCard> {
    return this.at('api/bingo', url =>
      this._http.get<ReaggieBingoCard>(url, { params: token ? { token } : {} }),
    );
  }

  bingoConditions(): Observable<ReaggieCondition[]> {
    return this.at('api/bingoconds', url => this._http.get<ReaggieCondition[]>(url));
  }

  saveBingoCard(token: string, squares: readonly string[]): Observable<unknown> {
    return this.at('api/bingo', url => this._http.patch(url, { token, grid_ids: squares }));
  }

  rewardBingo(kind: ReaggieReward, token: string, picture: Blob): Observable<unknown> {
    return this.at(kind === 'icon' ? 'api/bingoimg' : 'api/bingobanner', url =>
      this._http.post(url, formOf({ token }, picture, 'file')),
    );
  }

  replay(room: string): Promise<ArrayBuffer> {
    return firstValueFrom(
      this.at(`replays/${encodeURIComponent(room)}.jiggie`, url =>
        this._http.get(url, { responseType: 'arraybuffer' }),
      ),
    );
  }

  async make(
    room: NewReaggieRoom,
    puzzles: readonly LaidPuzzle[],
    staged: readonly StagedReaggie[],
  ): Promise<{ id: string } | { failure: string }> {
    try {
      if (room.solo) {
        const files = await filesOf(staged);

        return { id: await this._solo.make(fieldsOf(room, puzzles, staged), files) };
      }

      const intent = await this.send(staged, room.choices);
      const form = formOf({
        ...fieldsOf(room, puzzles, staged),
        intent,
        thumbnail: 'yes',
        ...(this._credentials.token ? { token: this._credentials.token } : {}),
      });
      const made = await firstValueFrom(
        this.at('api/create-room', url =>
          this._http.post<{ id?: string; secret?: string; error?: string }>(url, form, {
            headers: this._headers,
          }),
        ),
      );

      if (!made.id) return { failure: refusalOf(made.error) };
      if (made.secret) this._credentials.keep(made.id, made.secret);

      return { id: made.id };
    } catch (problem) {
      return { failure: (!room.solo && this._gate.refused()) || failureOf(problem) };
    } finally {
      this.uploads.set([]);
    }
  }

  private async send(
    staged: readonly StagedPuzzle[],
    { hidePreview, sd }: NewReaggieRoom['choices'],
  ): Promise<string> {
    const files = await filesOf(staged);

    this.uploads.set(
      staged.map(({ name }, at) => ({
        id: `${at}`,
        name: name ?? `${at + 1}`,
        bytes: files[at].size,
        sent: 0,
        state: 'waiting',
      })),
    );

    const { id } = await firstValueFrom(
      this.at(sd ? 'api/intent?sd' : 'api/intent', url =>
        this._http.get<{ id: string }>(url, { headers: this._headers }),
      ),
    );

    const [first] = staged;
    const shown = first && (await pictureFile(first.picture ?? ''));
    const thumbnail = shown && (await thumbnailOf(shown, !!hidePreview, first.turns));

    const change = (step: string, to: Partial<PictureStep>) =>
      this.uploads.update(steps => withStep(steps, step, to));

    // First, as their server counts the pictures it already has against it.
    if (thumbnail)
      await this.upload(formOf({ id, thumb: 'true' }, thumbnail), ({ note }) => change('0', { note }));

    for (const [at, file] of files.entries()) {
      const { width, height } = fileSizeOf(staged[at]);

      await this.upload(formOf({ id, sizes: `${width},${height}` }, file), to => change(`${at}`, to));
    }

    return id;
  }

  private async upload(form: FormData, change: (to: Partial<PictureStep>) => void): Promise<void> {
    const headers = new HttpHeaders(this._headers);

    const answer = await lastValueFrom(
      this.at('api/intent', url =>
        this._http
          .post<{ ok: boolean; tracking?: string }>(url, form, {
            headers,
            reportProgress: true,
            observe: 'events',
          })
          .pipe(
            tap(event => {
              if (event.type === HttpEventType.UploadProgress)
                change({ sent: event.loaded, state: 'working' });
            }),
            filter(event => event instanceof HttpResponse),
            map(({ body }) => body),
          ),
      ),
    );
    const review = answer?.tracking && this._address.api(`api/track/${encodeURIComponent(answer.tracking)}`);

    if (review) await reviewed(review, inFront => change({ note: queueText(inFront) }));

    change({ state: 'done', note: undefined });
  }

  private at<T>(path: string, ask: (url: string) => Observable<T>): Observable<T> {
    const url = this._address.api(path);

    if (!url || this._gate.refused()) return throwError(() => new HttpErrorResponse({ status: 0 }));

    return ask(url).pipe(
      catchError((problem: unknown) => {
        if (problem instanceof HttpErrorResponse) this._gate.heed(problem);

        return throwError(() => problem);
      }),
    );
  }
}

function filesOf(staged: readonly StagedPuzzle[]): Promise<Blob[]> {
  return Promise.all(
    staged.map(async ({ picture = '' }) => {
      const file = heldVideo(picture) ?? (await pictureFile(picture));

      if (!file) throw new Error('missing');

      return file;
    }),
  );
}

function accountPath(token: string): string {
  return `api/token/${encodeURIComponent(token)}`;
}

function formOf(fields: Record<string, string>, file?: Blob, field = 'files'): FormData {
  const form = new FormData();

  for (const [name, value] of Object.entries(fields)) form.append(name, value);

  if (file) form.append(field, file, `picture.${file.type.split('/')[1] ?? 'png'}`);

  return form;
}

async function thumbnailOf(file: Blob, hidden: boolean, turns = 0): Promise<Blob | undefined> {
  try {
    const picture = turned(await createImageBitmap(file), turns);
    const small = drawn(picture, fittedIn(picture, thumbnailSide));

    const shown = hidden ? drawn(drawn(small, fittedIn(small, hiddenSide)), small) : small;
    const thumbnail = await compressed(shown, 0.8);

    return thumbnail.size <= thumbnailBytes ? thumbnail : undefined;
  } catch {
    return undefined;
  }
}

function refusalOf(error: string | undefined): string {
  switch (error) {
    case 'already_exists':
      return $localize`:@@jiggieNew.taken:A room with that address already exists.`;
    case 'proxytor':
      return $localize`:@@jiggieNew.network:You can't make rooms from this network.`;
    case 'Upload is too large':
    case 'Too many files':
      return $localize`:@@jiggieNew.tooLarge:jiggie.fun takes up to 64 pictures of at most 50 MB each.`;
    case 'Need an even number of files':
    case 'Each pair of files need to have the same resolution':
    case 'Layout count does not match file count':
      return unevenPairs();
    default:
      return error
        ? $localize`:@@jiggieNew.refused:jiggie.fun didn't make the room: "${error.slice(0, reasonLimit)}:reason:"`
        : $localize`:@@newRoom.notCreated:Couldn't make the room.`;
  }
}

function failureOf(problem: unknown): string {
  if (problem instanceof ReviewProblem)
    return problem.end === 'refused'
      ? $localize`:@@jiggieReview.refused:jiggie.fun didn't accept one of your pictures.`
      : $localize`:@@jiggieReview.broken:Couldn't check your pictures. Try again later.`;

  if (!(problem instanceof HttpErrorResponse)) return refusalOf(undefined);

  const said = (problem.error as { error?: unknown } | null)?.error;
  const reason = typeof said === 'string' ? said : undefined;

  if (problem.status === 413) return refusalOf('Upload is too large');

  if (problem.status === 403)
    return /review/i.test(reason ?? '')
      ? $localize`:@@jiggieReview.nobody:Nobody at jiggie.fun can check your pictures right now. Try again later.`
      : refusalOf('proxytor');

  return problem.status === 0 ? $localize`:@@newRoom.noAnswer:The server didn't answer.` : refusalOf(reason);
}

function queueText(inFront: number): string {
  return inFront
    ? $localize`:@@jiggieReview.queue:Waiting for jiggie.fun to check your pictures. Ahead of you: ${inFront}:count:`
    : $localize`:@@jiggieReview.checking:jiggie.fun is checking your pictures.`;
}

function turned(picture: ImageBitmap, turns: number): OffscreenCanvas {
  const { width, height } = picture;
  const canvas = turns % 2 ? new OffscreenCanvas(height, width) : new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d')!;

  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((turns * Math.PI) / 2);
  context.drawImage(picture, -width / 2, -height / 2);
  picture.close();

  return canvas;
}

function drawn(picture: CanvasImageSource, { width, height }: Size): OffscreenCanvas {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d')!;

  context.imageSmoothingQuality = 'high';
  context.drawImage(picture, 0, 0, width, height);

  return canvas;
}
