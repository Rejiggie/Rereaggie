import { fittedIn } from 'rejiggie-client/scale/scale.m';
import { placementOf } from 'rejiggie-client/tabletop/moving/printed.m';
import { ReaggieFace, isWhole } from './face.m';
import { filmStill } from '../film/film-still';

const sameShape = 0.005;

const longest = 8192;

export async function drawFace(face: ReaggieFace, file: Blob): Promise<Blob> {
  const { film } = face;
  const picture = await (film ? filmStill(file, film.hold ?? 0) : createImageBitmap(file));

  try {
    const ratio = picture.width / picture.height / (face.width / face.height);

    if (!film && isWhole(face.at) && Math.abs(ratio - 1) < sameShape) return file;

    const size = fittedIn(face, longest);
    const canvas = new OffscreenCanvas(size.width, size.height);
    const context = canvas.getContext('2d');

    if (!context) return file;

    context.fillStyle = 'black';
    context.fillRect(0, 0, size.width, size.height);
    context.setTransform(...placementOf(face.at, picture, size));
    context.clearRect(0, 0, picture.width, picture.height);
    context.drawImage(picture, 0, 0);

    return await canvas.convertToBlob({ type: 'image/webp', quality: 0.95 });
  } finally {
    picture.close();
  }
}
