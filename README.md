# BibleGuessr

**How well do you know the Bible?**

**[Play now at bibleguessr.io](https://bibleguessr.io)**

English | [简体中文](README.zh-CN.md)

![The BibleGuessr main menu: a boxing ring on a village green, with signs for Solo, Champion's Road, Multiplayer and the Daily Duel](docs/img/menu.jpg)

## About

BibleGuessr is a free Bible verse guessing game that runs in the browser. Each round shows you a verse, and you guess where it comes from: the book, the chapter and the verse. The closer your guess, the harder your punch lands.

All 31,102 verses of the Bible are in the game, in English (Berean Standard Bible) and Chinese (和合本, Chinese Union Version). You can switch language at any time.

The game is free, shows no ads and uses no tracking tools.

## Features

- **Daily Duel**: the same five verses for every player each day, one-on-one against a CPU fighter, with a daily leaderboard. No account needed.
- **Solo**: a match against a CPU fighter at one of three strengths, on the books and verse difficulty you choose.
- **Multiplayer**: real-time rooms for 2 to 8 players, joined by link, QR code or from the public room list. Three modes: Brawl, Team Duel and Battle Royale. Rooms have chat, and latecomers can watch.
- **Champion's Road**: 16 animal boxers, each stronger than the last.
- **Six abilities**, paid for with mana you earn by guessing well (see the table below).
- **Challenge links**: finish a run and send the same verses to a friend.
- **Accounts** (optional): sign in with Google, Discord or an email code to keep your stats, add friends and dress your animal. Coins for outfits are earned by playing and cannot be bought with money.
- **Two languages**: English and Chinese, in the game and on every page around it.

![A match: the verse on the board above the ring, the six abilities and the Book, Chapter and Verse buttons below](docs/img/match.jpg)

## How to play

1. A verse appears on the verse board above the ring.
2. Pick its **Book**, then its **Chapter**, then its **Verse**. Each button opens a panel of choices, and the next panel opens by itself.
3. Press **Punch**.

An exact match earns full points. The further off your guess, counted in verses through the whole Bible, the fewer points you earn and the lighter your punch. Good guesses also fill your mana bar, and mana pays for abilities.

### Abilities

| Ability | 中文 | Key | Target | Mana | What it does |
| --- | --- | --- | --- | --- | --- |
| Oracle | 天启 | `Q` | You | 25 | Reveals which book set the answer is in, such as Paul's Letters. |
| Trace | 寻迹 | `W` | You | 50 | Pick a verse first. Reveals whether the answer comes before or after it, and exactly how many verses away. |
| Ironfist | 铁拳 | `E` | You | 75 | Guess the book only. The right book scores full points; the wrong book scores zero. |
| Babel | 巴别 | `A` | All opponents | 50 | Reverses the verse for opponents and cuts the round timer to 15 seconds for everyone. |
| Eclipse | 熄灯 | `S` | All opponents | 100 | Blacks out the verse for opponents. |
| Disarm | 缴械 | `D` | All opponents | 75 | Removes opponents' Book, Chapter and Verse buttons for the round. They can only use the slider. |

Costs and cooldowns are the server's numbers (`brawl-config.js`); the table shows them as they are today. The Daily Duel has only the three abilities for yourself, and so do challenge links.

## Keyboard controls

Everything can be played with a mouse or a finger alone. On a computer the keyboard does the same things:

![The Book panel open, with the keyboard focus on one book](docs/img/verse-picker.jpg)

### Choosing a verse

| Key | What it does |
| --- | --- |
| `B` / `C` / `V` | Open the Book / Chapter / Verse panel. |
| Arrow keys | In an open panel: move the focus to the next button in that direction, as the buttons are drawn on screen. The focus stops at the edges and skips books that cannot be chosen. With no panel open: move between the Book, Chapter, Verse and Punch buttons. |
| `Home` / `End` | Jump to the first / last button of the open panel. |
| `0`–`9` | In the Chapter or Verse panel: type a number to jump to it. |
| `Enter` or `Space` | Press the button that has the focus. Choosing a book opens the chapters; choosing a chapter opens the verses; choosing a verse moves the focus to Punch. Moving the focus never chooses anything, and choosing a verse never punches. |
| `Enter` | With the focus on no button: Punch. On a result screen: next verse or play again. |
| `Esc` | Close the open panel, or drop the opponent you picked as your target. With neither: ask to leave the match. |
| `Tab` / `Shift`+`Tab` | Move between controls in the usual way. The buttons of a panel count as one stop, and Tab stays inside a panel while it is open. |

When an opponent's Disarm has taken your three buttons, the left and right arrows move the slider (`Shift` for ten verses at a time, `Home` and `End` for the two ends).

### Abilities

| Key | Ability | Target |
| --- | --- | --- |
| `Q` | Oracle (天启) | You |
| `W` | Trace (寻迹) | You |
| `E` | Ironfist (铁拳) | You |
| `A` | Babel (巴别) | All opponents |
| `S` | Eclipse (熄灯) | All opponents |
| `D` | Disarm (缴械) | All opponents |

- A key does exactly what a click on the ability does. Not enough mana, a cooldown, a mode that does not allow it: the key is refused with the same message a click gets.
- The keys go by their position on the keyboard, so Caps Lock and the language you type in do not matter. On a keyboard that is not QWERTY the same six positions are used.
- Keys are ignored while you type in the chat or any other field, while an input method is composing, with `Ctrl`, `Alt`, `Cmd` or `Shift` held, and while a dialog is open.
- Holding a key down counts as one press.
- On a computer each ability shows its key in the corner of its button, and in the note that appears under the mouse. Phones and tablets do not show them.
- `1`–`6` cast the same six abilities in the same order, as they did before the letters were added.

There is no settings page for shortcuts: the keys are fixed.

## Tech stack

- **Server**: Node.js 20 or newer, the built-in `http` module and [Socket.IO](https://socket.io/) 4.8. No web framework.
- **Client**: plain HTML, CSS and JavaScript modules. No framework and no build step: the files in `public/` are served as they are.
- **Dependencies**: two, `socket.io` and `qrcode-generator`.
- **Storage**: Upstash Redis over its REST API when configured; a JSON file on disk otherwise (for local use).
- **Email**: Resend, for sign-in codes and the "Write to us" form, when configured.
- **Hosting**: one Node process. The live site runs on Render.

## Getting started

You need Node.js 20 or newer.

```bash
git clone https://github.com/playbibleguessr/bibleguessr.git
cd bibleguessr
npm install
npm start
```

Then open http://localhost:3000.

With no environment variables set, sign-in is switched off and every mode is open to everyone; nothing is saved to an account. To try accounts on your own machine:

```bash
AUTH_DEV=1 npm start
```

Email sign-in then works without sending email: the code is printed in the server's log. `AUTH_DEV` is for local testing only and must never be set on a public server.

All environment variables are listed in [docs/deployment.md](docs/deployment.md).

## Project structure

```
server.js            HTTP server, static files, rooms and Socket.IO relay
brawl.js             match rules, run on the server (rounds, damage, abilities, CPU fighters)
brawl-config.js      the numbers of a match: costs, cooldowns, health, timing
road-config.js       the 16 stages of Champion's Road
accounts.js          sign-in, profiles, friends, coins, shop, daily leaderboard, admin API
challenge.js         challenge links
mailbox.js           the "Write to us" form
about.js             builds the /about pages from the game's own FAQ
bible-text.json      every verse, English and Chinese
bible-notes.json     a short note on each verse's context
public/
  bible/             the game: app.js (screens), brawl.js (match screen), pick.js (verse picker),
                     keys.js (keyboard), hall.js (menu and rooms), and their style sheets
  js/, css/          shared code and look: language, top bar, sounds, the scene behind the page
  img/               pictures
  legal/             privacy policy and terms
  admin/             the back office page
docs/                architecture, deployment and compatibility notes
```

More detail is in [docs/architecture.md](docs/architecture.md).

## Documentation

- [docs/architecture.md](docs/architecture.md): how the server, the match rules and the pages fit together.
- [docs/deployment.md](docs/deployment.md): environment variables, hosting, and what to check after a deploy.
- [docs/compatibility.md](docs/compatibility.md): names that must not be changed (saved browser data, cookies, addresses, events), including the ones left from the project's earlier name.
- [docs/design-notes.zh-CN.md](docs/design-notes.zh-CN.md): dated notes on rule changes (Chinese).

## Contributing

BibleGuessr is made and run by one person. Bug reports, corrections and suggestions are welcome: open an issue, or write to playbibleguessr@gmail.com.

If you send a change:

- Keep the game's rules and numbers as they are unless the change is about them, and say so when it is.
- Text that players read exists in English and Chinese; change both.
- Do not rename anything listed in [docs/compatibility.md](docs/compatibility.md).
- Check the game with a mouse, with the keyboard, and at a phone's width.

## Credits

- **English text**: [Berean Standard Bible](https://berean.bible/) (BSB), in the public domain.
- **Chinese text**: 和合本 (Chinese Union Version), in the public domain.
- **Game, code and pictures**: BibleGuessr. This repository has no licence file; the game's [terms](https://bibleguessr.io/terms) say how its code, artwork and name may be used.
