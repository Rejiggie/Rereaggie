# Re:reaggie

Another page for the jigsaw rooms of [jiggie.fun](https://jiggie.fun): the list of rooms, making one, and playing in it. It connects to the same server, so you are in the same rooms as everybody on the site itself. It isn't made by the people of jiggie.fun: the site and its server are [Reaggie](https://git.coom.tech/ebin2/reaggie), by ebin2 and others.

**[Download for Windows](../../releases/latest/download/Rereaggie.exe)** · [Linux](../../releases/latest/download/rereaggie-linux-x64.tar.gz) · [Mac](#as-an-add-on) · [phone or tablet](#on-a-phone-or-tablet)

![A room in Re:reaggie: a half-solved puzzle, with the players and the chat at the side](.github/room.webp)

## Play on your computer

Download the file for your computer and open it. There is nothing to install. Re:reaggie opens in your browser and is connected to jiggie.fun. The program stops by itself a minute or so after you close the tab.

- **Windows:** [Rereaggie.exe](../../releases/latest/download/Rereaggie.exe). The first time, Windows says that it protected your PC, because it doesn't know the program yet. Press **More info**, then **Run anyway**. If your browser stops the download, choose **Keep**.
- **Mac:** there is no program for it, so use the [add-on](#as-an-add-on).
- **Linux:** [rereaggie-linux-x64.tar.gz](../../releases/latest/download/rereaggie-linux-x64.tar.gz). Unpack it and run `./rereaggie`.

Your name, color and account keys are kept in your browser, at `http://localhost:23544`. To play with an account you already have on jiggie.fun, press the setup button at the bottom of its front page, choose **Export All Setups to Clipboard**, and paste that on the **Account** page of Re:reaggie.

To check a download, compare it with `SHA256SUMS` in the [latest release](../../releases/latest).

If something is wrong, tell it in the [issues](../../issues) or in the **Feedback room**, with your system and browser. It's at the bottom of the front page and in the menu of every room. One thing can't be helped yet: the program doesn't use a proxy that you have to set by hand.

### As a separate application

At the bottom of the front page, press **Open in its own window**. From then on Re:reaggie opens like any other application, without the tabs and the address bar of a browser. **Open in a browser tab**, in the same place, puts it back.

The window needs Chrome, Edge, Brave, Vivaldi or Chromium on your computer. It uses the same browser as the tab wherever it can, so your accounts and settings are in both. With Firefox it can't: the window then has a name, settings and accounts of its own.

### As an add-on

[rereaggie-addon.zip](../../releases/latest/download/rereaggie-addon.zip) puts a button in your browser that opens the room you are in on jiggie.fun in Re:reaggie. Unzip it first.

- **Chrome, Edge, Brave:** open `chrome://extensions`, switch on **Developer mode**, press **Load unpacked** and choose the folder.
- **Firefox:** open `about:debugging#/runtime/this-firefox`, press **Load Temporary Add-on** and choose `manifest.json` in the folder. Firefox forgets it when it closes.

The add-on keeps a name, settings and accounts of its own, apart from those of the program and of jiggie.fun. You remove it on the page where you added it.

### On a phone or tablet

The program and the add-on are for computers. A phone or tablet needs the page on a website, and there it can be installed as an app, with an icon of its own and without the bars of the browser:

- **Android:** press **Install as an app** at the bottom of the front page, or choose it in the menu of Chrome, Edge or Brave.
- **iPhone, iPad:** press **Share** in the browser, then **Add to Home Screen**.

There is no such website yet. It takes somebody who runs a Reaggie server to [put the page beside it](#put-it-on-a-server).

### What leaves your computer

Everything goes to jiggie.fun, as it does with the site's own page. A few things go elsewhere:

- A chat line goes to Google's translator when you press the translate button beside it. If you switch on **Translate chat** in the settings, lines in another language go there by themselves. A browser with a translator of its own uses that first, on your computer.
- For the title, length and picture of a song you add, a public Invidious server is asked, the same ones the site uses.
- The program asks GitHub once a day whether there is a newer version.

### Remove it

Delete the file. Two small files stay behind, about which browser it opens, and whether in a window or a tab: in `%LOCALAPPDATA%\Rereaggie` on Windows and `~/.local/state/rereaggie` on Linux. Your name, settings and account keys go when you clear what your browser keeps for `localhost:23544`. Save your accounts first: **Save all accounts to a file**, on the **Account** page.

## Run it from the source

This is how to change something in it, or to run it without the program. You need Node 26 or later, [pnpm](https://pnpm.io) 12 and Git. Take Node from [nodejs.org](https://nodejs.org) or a version manager: `pnpm program` needs the license file that comes with it, and the package of a Linux system may not have that.

```
pnpm install
pnpm start
```

`pnpm install` also fetches jiggie.fun's page from git.coom.tech, so that server has to be up. With a copy of that repository on your computer, `pnpm add -D reaggie@file:<its folder>` takes it from there instead.

The page is at `http://localhost:23545/rereaggie/` and is built again whenever you save a file. It needs a server with rooms:

- **Reaggie on localhost:** [the server of jiggie.fun](https://git.coom.tech/ebin2/reaggie), last tried with commit `7b4bbe6`. It wants Linux, or WSL on Windows, and MongoDB; its README says how to start it. `pnpm start` looks for it at `http://localhost:8080`, and `pnpm start --server http://localhost:3000` somewhere else.
- **jiggie.fun itself:** `pnpm start --live`. Those are the real rooms with real people in them, so make a new room to try something.

| Command        | What it does                                                                                |
| -------------- | ------------------------------------------------------------------------------------------- |
| `pnpm test`    | the unit tests                                                                              |
| `pnpm e2e`     | the tests in a browser; they need Reaggie on localhost, with its address in `REAGGIE_LOCAL` |
| `pnpm texts`   | gathers the texts of the page after you changed one                                         |
| `pnpm lint`    | types and code rules                                                                        |
| `pnpm format`  | lays out every file                                                                         |
| `pnpm build`   | the page, in `dist/page`                                                                    |
| `pnpm program` | the page and the program for the system you are on, in `dist/program`                       |
| `pnpm site`    | the page and the zip for a subdomain, in `dist/site`                                        |

Before the first `pnpm e2e`, run `pnpm exec playwright install chromium`. The tests start the page themselves, so stop `pnpm start` first. Without `REAGGIE_LOCAL`, most of them are skipped.

The texts stand in the code in English, and the page shows them in the language of your browser. After you change one, run `pnpm texts` and then `pnpm translations missing`: that lists what still has to be translated. `pnpm translations` says how to add it.

Where things are:

- `src/`: the page, in Angular. The board, the chat and most panels come from `rejiggie-client`, a package in `vendor/` with its source inside.
- `src/locale/` and `translations/`: the texts in eleven languages, and what keeps them complete.
- `src/spec/` and `e2e/`: the unit tests and the tests in a browser.
- `art/`: the doodles of the background and the sound of a whisper.
- `program/`: what shows the page on one computer and passes the rest on to the server. [More about it](program/README.md).
- `site/`: the zip for a subdomain. [More about it](site/README.md).
- `tools/`: long checks beside a server, for bad connections, memory and speed. [More about them](tools/README.md).
- `licenses/`: makes the list of everything used from others.

Nearly all of jiggie.fun's pictures and sounds aren't in this repository: the build takes them from [its public source](https://git.coom.tech/coomdev/reaggie-frontend).

## Put it on a server

`rereaggie-site-<version>.zip` holds the page for a subdomain beside a [Reaggie](https://git.coom.tech/ebin2/reaggie) server. Nothing in the server changes. [How to try it on localhost and how to set it up](site/README.md).

## Thanks

To **ebin2**, the main developer of [Reaggie](https://git.coom.tech/ebin2/reaggie), the server and the page of jiggie.fun, and to everybody else who worked on it. Without that server there would be no rooms to play in here.

## License

The code is [MIT](LICENSE). The code of others that it uses is open source too: [the list](THIRD-PARTY.md). The drawings aren't: Jig & Gie, the comics, the emotes, the doodles in the background and the outline of the icon were drawn for jiggie.fun and are used with permission. In this repository that goes for `art/backgrounds/`, `program/icon/`, Jig & Gie and the comics in the package in `vendor/`.
