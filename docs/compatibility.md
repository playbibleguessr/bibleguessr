# Names that must stay as they are

Some names in this project are read by browsers, by players' saved data, or by other services. Renaming one of them breaks something for people who are already playing, so they are kept even where the name itself is out of date.

Several of them begin with `clack`. That was the project's name before it became BibleGuessr. The word no longer appears anywhere a player can read it, but these keys already exist in players' browsers, and a rename would silently reset their language, sound setting, saved settings and guest identity.

## Saved in the browser (localStorage)

| Key | What it holds |
| --- | --- |
| `clack-language` | The language the player chose (`en` or `zh`). Also read by the privacy, terms and About pages. |
| `clack-sound` | Sound on or off. |
| `bibleguessr-volume` | The volume of the sound effects, 0.1 to 1. |
| `clack-name` | The nickname typed by a guest. |
| `clack-bible-me` | A guest's own id and name, so a reload during a match is the same player. |
| `clack-bible-fighter` | The animal a guest chose. |
| `clack-bible-cfg` | The last match settings (difficulty, book range, health, seconds, mode). |
| `clack-bible-hpv` | The version of the health setting, used once to reset an outdated saved value. |
| `clack-bible-best`, `clack-bible-record` | A guest's best score and running record in challenge runs. |
| `clack-bible-day` | The last day the menu's "today's verse" was revealed. |
| `clack-bible-sparred` | Whether the "click to punch" hint on the menu has been used. |
| `clack-bible-daily-brief` | Whether the Daily Duel's first-time abilities window has been seen. |
| `clack-bible-age13` | That the age and terms box on the sign-in sheet was ticked. |
| `clack-bible-ref` | An invitation code from a friend's link, kept for two weeks until sign-in. |
| `clack-bible-nudge-off` | Accounts that closed the invitation bubble on the menu. |
| `clack-bible-rn` | A room name the host typed, for the room it belongs to. |

A new key for BibleGuessr may use any name. These stay.

## Cookies

| Cookie | What it is |
| --- | --- |
| `bg_s` | The sign-in session (HttpOnly). Renaming it signs every player out. |
| `bg_o` | Short-lived, used only during the trip to a sign-in provider and back. |
| `bg_adm` | The back office session. |

## Addresses

| Address | Why it must keep working |
| --- | --- |
| `/` and `/bible/` | Both serve the game. Old links and bookmarks use `/bible/`. |
| `/#room-1234` | Room links and QR codes that players have shared. |
| `/#c-xxxxxxx` | Challenge links, valid for 30 days after they are made. |
| `/?i=CODE` | Invitation links. |
| `/about`, `/about/zh`, `/privacy`, `/terms` | Linked from the game, from search results and from the sitemap. |
| `/auth/...` | Sign-in callbacks registered with Google and Discord. A changed path fails until it is registered again on their side. |
| `/outlier/`, `/atlas/`, `/stakes/` | Games this site had before BibleGuessr. They redirect to the front page so that old links land somewhere. |

## Socket.IO events

Browsers that loaded the page before a deploy keep talking to the new server until they reload, so an event that is renamed stops working for them in the middle of a match.

- Rooms: `join`, `leave`, `presence`, `owner`, `emit`, `spar`, `chat`, `who`, `pals`, `invite`
- Matches: `bw:start`, `bw:go`, `bw:answer`, `bw:skill`, `bw:aim`, `bw:sync`, `bw:rules`, `bw:stop`

Room names on the wire are `bg-` followed by the four digits of the room number.

## Ability names in code

The six abilities have code names that differ from what players read. They appear in server messages, saved match state and CSS, and are not renamed when a display name changes.

| Code name | Player reads |
| --- | --- |
| `book` | Oracle / 天启 |
| `compass` | Trace / 寻迹 |
| `fist` | Ironfist / 铁拳 |
| `babel` | Babel / 巴别 |
| `dark` | Eclipse / 熄灯 |
| `blank` | Disarm / 缴械 |

## Stored data

Accounts, friends, coins, leaderboards and challenge links are stored under keys written by `accounts.js` and `challenge.js`. Changing a key's shape needs a migration for the records that already exist; none of these was changed when the old games were removed.

## Environment variables

The names in [deployment.md](deployment.md) are set on the host. Renaming one in code means it must be renamed there in the same deploy.
