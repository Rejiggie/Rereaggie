# The program

Shows Re:reaggie on one computer and passes everything else on to the server of the rooms. The same code is the program that players download, the way to see the page beside Reaggie on localhost, and what the tests go through. It needs Node 26 and no packages.

## Beside Reaggie on localhost

```
node program/src/program.ts --server http://localhost:3000 --page dist/page
```

Open `http://localhost:23545/rereaggie/`. reaggie-frontend is at `http://localhost:23545/`, so both can be in one room. `--page` also takes the address of a development server that serves the page under `/rereaggie/` too: then a changed line shows at once, which is what `pnpm start` does. `--help` names the rest.

Without `--server` the rooms are those of jiggie.fun, at `http://localhost:23544/rereaggie/`.

## The download

```
node program/build/make.ts
node program/build/addon.ts
```

Both take the built page from `dist/page`. The first makes the program for the system it runs on, with the Node it runs in and the page inside, and starts it once without a window to see that it answers:

| On      | `dist/program/` gets         |
| ------- | ---------------------------- |
| Windows | `Rereaggie.exe`              |
| Linux   | `rereaggie-linux-x64.tar.gz` |
| macOS   | `rereaggie-macos-arm64.zip`  |

A release holds no program for macOS.

The page must hold its `licenses.txt`, which `licenses/list.ts` writes. The second makes `dist/addon/rereaggie-addon.zip`, for Chrome, Edge, Brave and Firefox.

`--server http://localhost:3000` makes either of them for that server instead of jiggie.fun.

## What it does and doesn't

- Only this computer reaches it, and only its own page may use it: another site in the same browser gets nothing passed on.
- To a server elsewhere a request goes as the browser sent it, but for the host. Cookies stay behind, both ways: every program at `localhost` shares them.
- A room's socket to `https://jiggie.fun` goes to `ws.jiggie.fun` first, as the site's own page does, and the ordinary way when that can't be reached; `--no-direct` always takes the ordinary way.
- What that server sends may run nothing when it is opened by itself.
- The program opens the page in a browser tab, or in a window of its own if the player chose that in the page's footer. It remembers the choice in `opens-in.txt`, beside `browser.txt`. The tab is in the same browser and profile as the window when the computer's standard browser is one that can show the window. The old page closes, and the choice is kept, once the new one is there.
- In the window a link to elsewhere opens in the computer's standard browser, and a link to a room of jiggie.fun or to the page itself in a second window. In a tab the browser follows links itself, except those to the site of the rooms, which the program opens as a tab. Only the program's own page can ask the program to open anything, for `http` and `https` addresses, at most five times in ten seconds.
- The program takes the web app manifest out of the page, so that a browser doesn't install the page without the program.
- A server on this computer gets its own page and cookies untouched, and the header `x-asnum`, without which it makes no rooms.
- The address never changes, because a browser keeps accounts and settings by address.
- The program names the server of the rooms in the page it shows, as `<meta name="reaggie-site">`: always the one it really asks.
- `releases` in the project's `package.json` is the address of the project's releases page, such as `https://github.com/<name>/<project>/releases`. It is empty here, and then nobody is asked for a newer version. The workflow that makes a release fills it in.

## Tests

`node --test "program/test/*.test.ts"`
