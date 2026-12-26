const texts = new URL(location.href).searchParams;
const site = 'https://jiggie.fun/';

self.addEventListener('push', event => event.waitUntil(tell(event.data?.json())));

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(open(event.notification.data));
});

async function tell({ event, rid, name } = {}) {
  const text = texts.get(event);

  if (!text || !/^[\w-]+$/.test(rid)) return;

  const pages = await self.clients.matchAll({ type: 'window' });

  if (pages.some(page => page.focused && page.url.endsWith(`/${rid}`))) return;

  await self.registration.showNotification(text.replace('{name}', name), { tag: rid, data: rid });
}

async function open(rid) {
  const here = self.registration.scope;
  const isUp = await fetch(here, { signal: AbortSignal.timeout(2000) }).then(
    ({ ok }) => ok,
    () => false,
  );

  await self.clients.openWindow(isUp ? `${here}#/${rid}` : site + rid);
}
