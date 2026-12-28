import { DOCUMENT, DestroyRef, inject } from '@angular/core';
import { LayoutService } from 'rejiggie-client/layout/layout.svc';
import { coveredBox } from 'rejiggie-client/tabletop/piece/orientation.m';
import { boxOf } from 'rejiggie-client/tabletop/piece/table.m';
import { TabletopService } from 'rejiggie-client/tabletop/tabletop.svc';
import { CameraMove, OpenWindow, cameraMoveOf, viewOfPart, viewOfPieces } from './camera-keys.m';

export function holdCameraKeys() {
  const document = inject(DOCUMENT);
  const layout = inject(LayoutService);
  const tabletop = inject(TabletopService);
  const { surface } = tabletop;
  const listeners = new AbortController();

  const move = (to: CameraMove, window: OpenWindow) => {
    if (to === 'table') surface.resetView();
    else if (to === 'pieces') {
      const box = boxOf(tabletop.pieces.map(piece => rectOf(coveredBox(piece))));

      if (box) surface.setView(viewOfPieces(box, window));
    } else if ('zoom' in to) surface.zoomBy(to.zoom, window.width / 2, window.height / 2);
    else {
      const margin = tabletop.pieces.reduce((widest, { w, h }) => Math.max(widest, w, h), 0);

      surface.setView(viewOfPart(to.part, tabletop.boardSize, window, surface.view.scale, margin));
    }
  };

  document.addEventListener(
    'keydown',
    event => {
      const { target } = event;
      const canvas = document.querySelector<HTMLCanvasElement>('rejiggie-tabletop canvas');
      const to = cameraMoveOf(event);

      if (!to || !canvas || (target !== document.body && target !== canvas)) return;

      const { width, height } = canvas.getBoundingClientRect();

      event.preventDefault();
      move(to, { width, height, covered: layout.covered() });
    },
    { signal: listeners.signal },
  );
  inject(DestroyRef).onDestroy(() => listeners.abort());
}

const rectOf = ({ left, top, width, height }: ReturnType<typeof coveredBox>) => ({
  x: left,
  y: top,
  w: width,
  h: height,
});
