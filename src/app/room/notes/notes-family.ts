import { inject } from '@angular/core';
import { Area } from 'rejiggie-client/shapes/area.s';
import { MakeReaggieFamily } from '../../transport/family.s';
import { noteColor, notesOf } from '../board-things.m';
import { reaggieRoom } from '../room-store';
import { HeldNote, NoteBook, letterHeight, scaleFor } from './note-book.m';

export const notesFamily: MakeReaggieFamily = desk => {
  const store = inject(reaggieRoom);
  const book = new NoteBook();
  let roomId = '';

  const letterOf = (scale = 1) =>
    letterHeight * scale * (desk.replica.toBoard(1, 0).x - desk.replica.toBoard(0, 0).x);

  const areaOf = ({ key, text, color, align, region: [[ax, ay], [bx, by]], scale }: HeldNote): Area => {
    const from = desk.replica.toBoard(Math.min(ax, bx), Math.min(ay, by));
    const to = desk.replica.toBoard(Math.max(ax, bx), Math.max(ay, by));

    return {
      id: key,
      x: from.x,
      y: from.y,
      w: to.x - from.x,
      h: to.y - from.y,
      by: '',
      ...(text && { name: text }),
      color,
      note: { align, letter: letterOf(scale) },
    };
  };

  const areas = () => book.notes.map(areaOf);
  const tell = () => desk.tell('onAreas', areas(), '');
  const say = (commands: readonly string[]) => commands.forEach(command => store.quietCommands.next(command));

  return {
    entering: entered => {
      if (entered === roomId) book.forget();
      else book.leave();

      roomId = entered;
    },
    adopt: () => book.forget(),
    resynced: tell,
    state: () => ({ areas: areas() }),
    sends: {
      area: ({ id, x, y, w, h, name, color }) => {
        const from = desk.replica.toRoom(x, y);
        const to = desk.replica.toRoom(x + w, y + h);
        const held = book.find(id);

        say(
          book.change(id, {
            text: name ?? '',
            color: color ?? noteColor,
            align: held?.align ?? 'center',
            region: [
              [from.x, from.y],
              [to.x, to.y],
            ],
            scale: held?.scale ?? scaleFor(to.x - from.x, to.y - from.y),
          }),
        );
        tell();
      },
      removeArea: id => {
        say(book.remove(id));
        tell();
      },
    },
    texts: {
      notes: message => {
        say(book.hear(notesOf(message)));
        tell();
      },
      update: tell,
    },
  };
};
