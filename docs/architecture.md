# Architecture

BibleGuessr is one Node.js process and a folder of static files. There is no build step, no web framework and no database server of its own.

## The server

`server.js` does three things.

1. **Serves files.** Everything in `public/` goes to the browser as it is, gzipped when the browser accepts it. Pictures (`.png`, `.jpg`, `.webp`) may be cached for a day, so a picture that is replaced needs a new `?v=` number where it is used. Scripts, style sheets and pages are sent with `no-cache`, so a deploy reaches players on their next load.
2. **Answers the game's own requests**: verses (`/bible/verses`), verse notes (`/bible/context`), the public room list (`/bible/rooms`), Champion's Road stages (`/bible/road`), challenge links (`/bible/challenge`), the "Write to us" form (`/bible/mail`), sign-in (`/auth/...`), and the back office (`/admin/api/...`).
3. **Runs the rooms.** Socket.IO carries everything that happens in a room: who is there, chat, sparring on the room screen, invitations, and the match itself.

`/healthz` answers `ok` with a line about the verse notes and a line about the match engine. The packing check and the host's health check read it.

`/about` and `/about/zh` are built once at start-up by `about.js`, from the hand-written introduction in that file and the game's own FAQ (`public/bible/faq.js`), so the page and the game cannot drift apart. Restart the server after changing either.

Addresses of the games this site had before it became BibleGuessr (`/outlier/`, `/atlas/`, `/stakes/`) redirect to the front page.

## Matches are decided on the server

`brawl.js` (the one in the project root, not the one in `public/bible/`) holds the rules of a match: it picks the verses, runs the clock, takes each player's guess, works out damage, mana and abilities, and plays the CPU fighters. Browsers send what the player did (`bw:answer`, `bw:skill`, `bw:aim`) and are told what happened. A browser never decides whether an ability may be cast or how hard a punch lands, which is why a keyboard shortcut and a click can share one path: both end in the same request, and the server refuses what the rules refuse.

The numbers are in `brawl-config.js` (costs, cooldowns, health, timing, the eight sets of books) and `road-config.js` (the 16 stages of Champion's Road).

Solo, the Daily Duel and Champion's Road are matches in a private room with a CPU fighter, run by the same code as a multiplayer room.

## Accounts and storage

`accounts.js` keeps accounts, sessions, friends, coins, the shop, invitations, the daily leaderboard and the back office API. It stores everything through one small key-value interface:

- **Upstash Redis** (REST) when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set. This is what the live site uses.
- **A JSON file** in `DATA_DIR` otherwise. Good for a laptop; on a host whose disk is wiped at each deploy, accounts would not survive.

`challenge.js` (challenge links, which expire after 30 days) uses the same store. `mailbox.js` sends letters from the "Write to us" form through Resend and also appends them to a file in `DATA_DIR`.

Full email addresses are not stored. What is kept and why is described on the privacy page (`public/legal/privacy.html`), which must be updated together with any change to what the code stores.

## The pages

`public/bible/index.html` is the whole game: one page, with JavaScript modules loaded directly by the browser.

| File | What it is |
| --- | --- |
| `app.js` | The screens (menu, setup, rooms, results), the text in both languages, and the one keyboard listener for the page. |
| `brawl.js` | The match screen: the ring, the verse board, the deck of abilities and buttons, what each server message looks and sounds like. |
| `pick.js` | The verse picker: three buttons (Book, Chapter, Verse) that open panels of choices one after another. |
| `keys.js` | The keyboard: which key casts which ability, how the arrow keys walk a set of buttons, and whether the player is using the keyboard just now. |
| `rod.js` | The slider used when Disarm has taken the three buttons. |
| `hall.js`, `scene.js`, `leaves.js` | The menu, the room screen and the backdrop. |
| `account.js`, `shop.js`, `wardrobe.js`, `road.js`, `daily.js`, `share.js`, `papers.js`, `chat.js`, `fightlog.js`, `tape.js` | Profile and friends, shop, outfits, Champion's Road, Daily Duel, share sheet, letter-paper sheets (FAQ, mail), chat, fight log, the round summary. |
| `net.js` | The Socket.IO connection and the room object the rest of the page talks to. |

Shared by every page: `public/js/arcade.js` (language, top bar, icons, button sounds), `sound.js`, `theme.js`, `life.js` (the slow-moving scene behind the page) and `public/css/arcade.css`.

### Text in two languages

Each file that shows text has its own small dictionary, `{ en: {...}, zh: {...} }`, with `{name}` placeholders, and a `t(key, vars)` function. A new string goes into both languages. The language a player chose is remembered in the browser (see [compatibility.md](compatibility.md)); until they choose, Chinese is used when the browser is set to Chinese and English otherwise.

### Keyboard

There is one `keydown` listener for the game, in `app.js`. It is added once when the page loads; rounds and matches add and remove nothing. It hands the key to the match screen (`brawl.key`), which hands it to the verse picker (`picker.key`) when a panel is open.

- **Abilities** (`Q W E`, `A S D`) are matched by `KeyboardEvent.code` in `keys.js`, then go through the same `useSkill()` a click goes through.
- **Arrow keys** move the focus by where the buttons are drawn (`neighbour()` in `keys.js` measures them), so no column count is written down anywhere and a panel that wraps differently on another screen needs nothing changed.
- **Focus** is moved for the player only while they are using the keyboard (`usingKeys()`): to the next thing to choose after a choice, and back to where it was after an ability repaints the deck. Someone using a mouse or a finger is left alone.
- The **keycaps** on the ability buttons are only pictures (`.sk-key`). A media query shows them where there is a mouse and the window is at least 600px wide; whether a key works does not depend on them.

## Tests

The rule tests run the server's own match code with a clock of their own, without a network. They live outside this repository at the moment. Before a deploy, the packing script installs a clean copy, starts it and requests every page and file the game needs.
