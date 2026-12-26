# Re:reaggie beside Reaggie

Re:reaggie is another page for [Reaggie](https://git.coom.tech/ebin2/reaggie), the server behind jiggie.fun: the list of rooms, making one, and playing in it. It is only files, in the folder `rereaggie/`. It speaks to the server as [reaggie-frontend](https://git.coom.tech/coomdev/reaggie-frontend) does, so players on both pages share the same rooms, and nothing in the server changes.

## On localhost

With Reaggie running, here on port 8080, this shows both pages side by side:

```
node try.mjs http://localhost:8080
```

Re:reaggie is then at `http://localhost:23545/rereaggie/` and reaggie-frontend at `http://localhost:23545/`, so both can be in one room. It needs Node 22.24 or later, and only this computer reaches it. `--port` takes another port, and `--folder /` puts Re:reaggie at the top, as on a subdomain.

To change something in Re:reaggie, take [its source](https://github.com/Rejiggie/Rereaggie#run-it-from-the-source): `pnpm start` shows both pages in the same way, and builds Re:reaggie again whenever a file is saved.

## On a subdomain

Copy `rereaggie/` to the server, here to `/srv/rereaggie`. Its files stand at the top of the subdomain, and everything that isn't one of them goes on to Reaggie. In nginx, with Reaggie on port 8080:

```
map $http_upgrade $connection_upgrade {
  default upgrade;
  ''      close;
}

server {
  server_name rereaggie.example.com;
  root /srv/rereaggie;
  client_max_body_size 100m;

  location / {
    try_files $uri $uri/ @reaggie;
  }

  location @reaggie {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $connection_upgrade;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_read_timeout 1h;
  }
}
```

- **Reaggie has to get the player's address.** It takes whoever comes from its own computer for the admin, so without `X-Forwarded-For` everybody on the subdomain would be one. Behind Cloudflare it reads `cf-connecting-ip` first, which nginx passes on by itself.
- **Accounts:** a browser keeps every subdomain apart, so players bring their accounts once. **Export All Setups to Clipboard** in reaggie-frontend copies them, and the **Account** page of Re:reaggie takes them.
- **Twitch and Discord:** signing in happens in reaggie-frontend. It holds for Reaggie's `DOMAIN` and every subdomain of it, so rooms that ask for it open in Re:reaggie too. Making such a room is only possible in reaggie-frontend.
- **Pictures** can be 50 MB, so requests of that size have to get through.
- **Changes:** browsers should ask for `index.html` again at every visit. The `.js` and `.css` files get a new name whenever they change.

## As an app

Over https, browsers offer to install the page as an app, on a phone, a tablet or a computer. Where they allow it, **Install as an app** also stands at the bottom of the front page.

## A button in reaggie-frontend

`open-in-rereaggie.patch` adds **Open in Re:reaggie** to the menu of a room. In the folder of reaggie-frontend:

```
git apply open-in-rereaggie.patch
```

It changes one file, `RoomMenu.svelte`. The button leads to `/rereaggie/`, which is right with `try.mjs`. For a subdomain, put its address there, such as `https://rereaggie.example.com/`.
