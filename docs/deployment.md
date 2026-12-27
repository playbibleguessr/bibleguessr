# Deployment

The live site, https://bibleguessr.io, is one Node.js web service on Render that redeploys when the `main` branch of this repository changes.

## Running it anywhere

| Setting | Value |
| --- | --- |
| Runtime | Node.js 20 or newer |
| Install | `npm install` |
| Start | `npm start` (runs `node server.js`) |
| Port | `PORT`, or 3000 when it is not set |
| Health check | `GET /healthz` answers `200` and starts with `ok` |

The process keeps rooms and matches in memory. Run **one instance**: two instances would not see each other's rooms. A restart ends the matches that are being played, so deploy when few people are playing.

WebSockets must be allowed through to the process (Socket.IO falls back to long polling when they are not, which is slower).

## Environment variables

None is required to start the server. Each one switches a feature on. Values are secrets or addresses of your own; none belongs in this repository.

### Accounts

| Variable | What it does |
| --- | --- |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Where accounts, friends, coins, leaderboards and challenge links are stored. Without both, sign-in stays switched off on a public server: a host's own disk is usually wiped at each deploy, and accounts would be lost. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Switches on "Sign in with Google". |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | Switches on "Sign in with Discord". |
| `SITE_URL` | The site's public address, for example `https://bibleguessr.io`. Used to build the addresses the sign-in providers send players back to. |
| `ALLOWED_ORIGIN` | One more origin allowed to call the server, besides the one the page was loaded from. Usually not needed. |
| `ADMIN_KEY` | The key the back office page (`/admin`) asks for, at least 12 characters long. Without it, or with a shorter one, the back office is closed. |
| `AUTH_DEV` | `1` on your own machine only: sign-in codes are printed in the log instead of being emailed, and accounts may be kept in the local file. Never set it on a public server. |

With no sign-in method switched on, the "Sign in" key does not appear and every mode is open to guests.

### Email

| Variable | What it does |
| --- | --- |
| `RESEND_API_KEY` | A Resend key. Sends sign-in codes and the letters from "Write to us". |
| `MAIL_FROM` | The sender address, on a domain verified in Resend. With Resend's trial address, email sign-in stays off (it can only send to the account's owner). |
| `MAIL_TO` | The inbox that receives "Write to us" letters. |
| `MAIL_PER_DAY` | The most letters accepted in a day. Default 200. |

Without these, letters are still written to the log and to a file in `DATA_DIR`.

### Everything else

| Variable | What it does |
| --- | --- |
| `PORT` | The port to listen on. Default 3000. Most hosts set it themselves. |
| `DATA_DIR` | The folder for local files (accounts when Upstash is not configured, a copy of received letters). Default `data/` beside `server.js`. |
| `MAX_ROOMS` | The most rooms open at once. Default 200. |
| `DONATE_URL` | An `https` address for the "Support us" key in the top bar. Without it the key does not appear. |

## Sign-in providers

Each provider needs the site's callback address registered on its side. The addresses are under `/auth/` on your `SITE_URL`; `accounts.js` has the exact paths. Coming back from a provider with an address that does not match is the usual cause of a sign-in that fails right after it is set up.

## After a deploy

- `/healthz` answers `ok`, and its second line says the verse notes were read.
- The front page loads and its title starts with `BibleGuessr`.
- `/about` and `/about/zh` load (they are built at start-up, so a start-up error shows here first).
- Start a solo match and punch once. Open a room in two browsers and check that each sees the other.
- If a picture was replaced, check that the place it is used asks for it with a new `?v=` number; browsers may keep the old one for a day otherwise.

## Removing files

Files that are deleted from the project must also be deleted from the repository. The packing script used for this site only adds and updates files, so a removal is a separate, deliberate `git rm`.

## Search engines

`public/robots.txt` and `public/sitemap.xml` are served as they are. When a page that players can read changes, update its `lastmod` in the sitemap. The privacy policy and terms (`public/legal/`) carry their own "last updated" date, in both languages.
