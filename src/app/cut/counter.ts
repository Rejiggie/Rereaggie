export const startCounter = async () =>
  new Worker(new URL('./count.worker', import.meta.url), { type: 'module' });
