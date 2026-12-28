import { DOCUMENT, DestroyRef, Signal, computed, inject, signal } from '@angular/core';
import {
  faCompress,
  faExpand,
  faHourglassHalf,
  faSquarePollVertical,
} from '@fortawesome/free-solid-svg-icons';
import { ExtraAction } from 'rejiggie-client/actions/actions.m';
import { injectStowedFunRows } from 'rejiggie-client/board-fun/fun-rows';
import { LayoutService } from 'rejiggie-client/layout/layout.svc';
import { PointerNotes } from 'rejiggie-client/pointer-note/pointer-note.svc';
import { isSolo } from '../../solo/solo.m';
import { ReaggieHubService } from '../../transport/transport-reaggie.svc';
import { injectHeard } from '../heard';
import { reaggieRoom } from '../room-store';

const rotHint = () =>
  $localize`:@@jiggieNew.rottingHint:Joined pieces fade away in five minutes, unless another piece joins them.`;

function injectFullScreen(): Signal<readonly ExtraAction[]> {
  const document = inject(DOCUMENT);
  const isFull = signal(!!document.fullscreenElement);
  const follow = () => isFull.set(!!document.fullscreenElement);
  const toggle = () =>
    void (
      document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
    ).catch(() => undefined);

  document.addEventListener('fullscreenchange', follow);
  inject(DestroyRef).onDestroy(() => document.removeEventListener('fullscreenchange', follow));

  return computed(() =>
    document.fullscreenEnabled
      ? [
          {
            id: 'fullScreen',
            label: isFull()
              ? $localize`:@@jiggieFullScreen.leave:Leave full screen`
              : $localize`:@@jiggieFullScreen.enter:Full screen`,
            icon: isFull() ? faCompress : faExpand,
            act: toggle,
          },
        ]
      : [],
  );
}

function injectPollRow(): Signal<readonly ExtraAction[]> {
  const store = inject(reaggieRoom);
  const desk = inject(ReaggieHubService);
  const isHeard = injectHeard();

  return computed(() => {
    if (!store.rights().has('Poll') || isSolo(store.roomId())) return [];

    return [
      store.poll().zones.length
        ? {
            id: 'poll',
            label: $localize`:@@jiggiePoll.close:Close poll`,
            icon: faSquarePollVertical,
            act: () => {
              if (isHeard()) desk.say('/stoppoll');
            },
          }
        : {
            id: 'poll',
            label: $localize`:@@polls.new:New poll`,
            icon: faSquarePollVertical,
            act: () => store.pollOpen.set(true),
          },
    ];
  });
}

export function injectStowedPollRow(): Signal<readonly ExtraAction[]> {
  const layout = inject(LayoutService);
  const rows = injectPollRow();

  return computed(() => (layout.isHidden('actions') ? rows() : []));
}

export function injectBoardActions(): Signal<readonly ExtraAction[]> {
  const store = inject(reaggieRoom);
  const notes = inject(PointerNotes);
  const funRows = injectStowedFunRows();
  const fullScreen = injectFullScreen();
  const pollRow = injectPollRow();

  return computed(() => [
    ...(store.room()?.ext?.rotting
      ? [
          {
            id: 'rot',
            label: $localize`:@@jiggieRot.why:Why pieces fade`,
            icon: faHourglassHalf,
            act: () => notes.warn(rotHint()),
          },
        ]
      : []),
    ...pollRow(),
    ...(store.room()?.juke && !isSolo(store.roomId()) ? funRows() : []),
    ...fullScreen(),
  ]);
}
