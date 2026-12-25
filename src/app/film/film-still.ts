export async function filmStill(file: Blob, seconds: number): Promise<ImageBitmap> {
  const video = document.createElement('video');
  const url = URL.createObjectURL(file);
  const happened = (event: string) =>
    new Promise<void>((resolve, reject) => {
      video.addEventListener(event, () => resolve(), { once: true });
      video.addEventListener('error', () => reject(new Error('This video is unreadable.')), { once: true });
    });

  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  try {
    const isLoaded = happened('loadeddata');

    video.src = url;
    await isLoaded;

    if (seconds) {
      const isThere = happened('seeked');

      video.currentTime = seconds;
      await isThere;
    }

    return await createImageBitmap(video);
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}
