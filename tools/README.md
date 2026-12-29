# The checks

Long checks of the page beside a real server: bad connections, odd players, memory, speed. They need a server of the rooms **on this computer** and refuse any other. Each makes its own unlisted rooms there. Nothing goes to an address outside this computer.

```
pnpm exec playwright install chromium firefox webkit
pnpm check:page
pnpm check:line --server http://localhost:8080 --minutes 2 --players 4 --theirs 1
```

`check:page` builds the page so that the checks can look inside it, into `dist/checks/page`. The comparison takes the real page instead, from `pnpm build`. `REAGGIE_LOCAL` can hold the server's address, so that `--server` isn't needed. `--help` names the options of each check.

| Command           | What it does                                                                                                                                    |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `check:line`      | Many players in one room, half of them on the server's own page, over lines that stall, break and lose data, and a room that starts again       |
| `check:buttons`   | Presses every control it finds, with mouse, finger and keys: on every page, as guest and as host, alone, in the studio and on a solved board    |
| `check:sequences` | Short games in which players do odd things in an odd order: reload with a piece in the hand, two tabs, back and forth, keys in the middle       |
| `check:memory`    | Goes in and out of rooms, changes the way of drawing, opens and closes popups, and looks whether memory comes back. `--leak` shows it would see |
| `check:beside`    | The same room and the same movements in this page and in the server's own, measured beside each other                                           |
| `check:program`   | Leaves the program open with two rooms while the computer sleeps, wakes and changes networks                                                    |

Each writes what it found to a folder of its own in `dist/checks` and ends with 1 when something was wrong. The same `--seed` gives the same players and the same troubles again; `check:sequences --game 12` plays one game again, and `--only 12` plays it over and over. For a game with a fault it writes down what each of our pages heard, sent and told its table.

## How the first one judges

After each round every line is made good and everyone comes to rest. Then these must be the same: what a player without a page was told, what somebody who comes in now is told, what each page keeps of the room, and what it shows. Furthermore:

- Each chat line of a player on this page is in the room exactly once.
- The last move of a player on this page is where it was laid, unless someone else moved the piece afterwards or the page said that moves were put back.
- No move comes back after someone else has moved the piece.

`shared/told.ts` reads the server's messages by itself, not with the page's code, so that a fault there shows. What the server's own page has wrong is listed apart and is no fault here.

A room ends a minute after its last player has left it, so cutting every line for a little longer starts it again. With a server on localhost to start again, give the command: `--restart "docker restart rooms"`.

## Speed

`check:beside` does the same things in both pages: nothing, moving the table, carrying one piece, drawing a selection box, carrying about forty pieces, looking on while others play, zooming, moving the table again from closer by. On the screens `tablet` and `phone` it does them with fingers.

- `--cpu 1,2,4,6` makes the page's own thread that many times slower, with a table for each. It slows neither the graphics process nor other threads, so there the numbers flatter both pages.
- `--no-card` lets the processor do the work of the graphics card. `whole browser (ms a frame)` then says how much there is to draw, which a strong card hides.
- `--canvas` draws without WebGL in both pages.
- `--quality low` draws our page at that quality: `low`, `high` or `auto`.
- `--why` follows the browser and says what the time went to, in processor time. It also says what each drawing takes of the graphics card and at what clock speed, as a card with little to do runs slowly and seems slower than it is. `fetched again` counts the pixels of what a drawing left for another image and came back to, which costs a tablet or phone much and a computer nothing. It slows the pages and takes away our page's own card timer, by which it chooses its quality, so take the frames from a run without it.
- `--also dist/other` measures another build of the page beside the two, and `--only "zooming,carrying"` leaves the rest out.
- `--times 3` measures the pages in turn, takes the middle one and says how far the times lie apart. A row counts as worse when it is over a tenth worse and further apart than the times are.

Nothing else may run on the computer meanwhile: a browser suite beside it changes the frames by ten times.

## Machines

Without a graphics card everything is drawn by the processor, which is right for looking at boards and says nothing about speed. `--card` draws with the card. On Windows, start no more than a few of those in ten minutes: every new browser of that kind tries once whether your Windows password is empty, Windows counts that as a failed sign-in, and ten of them in ten minutes lock you out of your account for a while. `--browser firefox` and `--browser webkit` need `playwright install firefox webkit` once; `CHECK_BROWSER` can name the program of another version that is there already. Twenty players take about 10 GB of memory; four are enough to try it. `node --test "tools/test/*.test.ts"` tests what the checks themselves are made of.
