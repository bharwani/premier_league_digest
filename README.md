# ⚽ Premier League — Daily Digest (Fastly Compute)

[![CI](https://github.com/bharwani/premier_league_digest/actions/workflows/ci.yml/badge.svg)](https://github.com/bharwani/premier_league_digest/actions/workflows/ci.yml)

A punchy, friend-texting-you-the-highlights daily briefing for the **English Premier League**,
served from the edge on **Fastly Compute** (JavaScript).

- **Today's matches** and **tomorrow's fixtures** — clubs + crests, matchday, kickoff in your timezone.
- **Yesterday's results** — final scores, goal scorers, a one-line talking point, and a video
  highlight link when one's available — hidden behind a collapsible **`RESULTS ▼`** spoiler so
  you reveal scores on your terms.
- **Live matches** — an in-progress scoreline is hidden behind a per-game **`👁️ score`** toggle in
  today's list, so a live result never spoils itself until you tap to reveal it.
- **Auto-refresh** — a dropdown by the account controls polls for fresh scores every 15–120s
  (default off). The choice is client-side only (`localStorage` + `setInterval` page reload).
- **Favorites** — follow 3 clubs + 5 players; they're highlighted in gold with a ⭐ so
  they pop when scanning. Stored at the edge in a **KV Store** (edge key-value database)
  keyed by email; a cookie acts as a lightweight "login" (personalization at the edge).
- **Season stats** — every club gets a small **📊** link to that team's season statistics
  (games, form, goals for/against, clean sheets), fetched from API-Football and rendered by
  Compute itself — the API key stays server-side, never in the page.

## Data sources

Three keyed APIs, each doing one narrow job, plus one free fallback:

1. **[Football-Data.org](https://www.football-data.org/)** (primary) — Premier League
   fixtures, results, live status, scores, and club crests via `/v4/competitions/PL/matches`
   and `/v4/competitions/PL/teams`. Free tier: register for an `X-Auth-Token`, 10 requests/min.
2. **[TheSportsDB](https://www.thesportsdb.com/)** (fallback) — used only if Football-Data.org
   returns nothing (no key configured, or the request fails). Structured JSON, no scraping,
   via the free test key `123` (publicly documented, not a real secret). Also supplies team
   badge images so the fallback path still looks right.
3. **[API-Football](https://www.api-football.com/)** — goal-scorer/event detail for
   *yesterday's finished matches only*, plus the per-team **season stats** link (`/team-stats`).
   Its free tier is a tight 100 requests/day, so it's deliberately scoped narrow and cached hard
   (6h) rather than used as a primary source. It has no shared match/team id with the other
   providers, so matches and clubs are looked up by fuzzy name match, not by id.
4. **[Scorebat Video API](https://www.scorebat.com/video-api/docs/)** — match highlight
   videos for finished matches, when a title/competition match is found in the feed. The old
   no-auth free feed has been retired; a registered Developer plan token is now required
   (passed as a query param). With no token, or no match found, no highlight is shown — the
   digest just omits that part of the card.

If Football-Data.org has no key or fails, the app falls back to TheSportsDB alone and still
works end-to-end (fixtures/results render; scorer detail and highlights are simply absent
without their own keys). Registering for keys is free; see **API key setup** below.

### Timezone

The Fastly JS runtime ships **no Intl/ICU**, so timezone conversion uses a curated offset
table (`src/datetime.js`). Unlike a World Cup, a Premier League season runs August–May and
straddles the real DST transition in the UK/EU/US zones this app supports, so each zone
carries either a single fixed offset (zones with no DST) or a `{std, dst}` pair with the
correct EU or US transition rule — recomputed per date, not once per request, so results
straddling a transition still get correct local labels. Run `node src/datetime.test.js` to
verify. Default is **Europe/London**. Override per request:

- `?tz=America/New_York` (any IANA id in the table — UK, Europe, US zones, Tokyo, IST, etc.)
- `?offset=5.5&label=IST` for an arbitrary UTC offset.

## Favorites (KV Store + cookie personalization)

Click **⭐ Favorites**, enter an email, pick up to 3 clubs (pulled live from Football-Data.org,
if a key is configured — see note below) and 5 players, and hit **Save & Continue**. The app:

- writes to the **KV Store** (edge key-value database) `epl_favorites` —
  key = email, value = `CODE,CODE,CODE|Player,Player,...` (delimited per spec);
- sets an `epl_email` cookie so you're "logged in" on return (`POST /login` reloads an existing
  email; `POST /logout` clears it);
- highlights matching clubs (by short code) and scorers (fuzzy name match) in gold + ⭐.

The dialog has a **✕** in the top-right; ✕, **Cancel**, and **Esc** all close it. If you've edited
the form without saving, a confirm prompt nudges you to **Save & Continue** first — but you can still
dismiss.

**Without a Football-Data.org key**, the club picker dropdown has no clubs to choose from (there's
no separate free source for a clean club-code list) — results still render fine via the TheSportsDB
fallback, you just can't pick favorite clubs until a key is added.

**Edge-cache note:** personalized responses are served `Cache-Control: private, no-store` so the
CDN never shares one user's page with another; anonymous responses stay `public, max-age=60`.

**Email is NOT verified** (long-term TODO) — anyone can claim any email. Fine for a demo; add
verification before treating the email as an identity.

Locally, Viceroy seeds an empty store (`[local_server.kv_stores]`) and does **not** persist writes
across `fastly compute serve` restarts. On deploy, `[setup.kv_stores.epl_favorites]` provisions and
links the real store.

## Run locally

```bash
npm install
npm run build          # compiles src/index.js -> bin/main.wasm
fastly compute serve   # Viceroy at http://127.0.0.1:7676
```

Then open <http://127.0.0.1:7676/> (try `?tz=America/New_York`).

Routes: `/` (digest) · `/healthz` (liveness) · `/team-stats?team=<id>` (season stats).

Works with zero API keys configured (TheSportsDB fallback carries the page); add keys via the
Secret Store (below) to get Football-Data.org as primary, scorer detail, video highlights, and
season stats links.

CI (`.github/workflows/ci.yml`) runs `npm run build` + the datetime self-check on every push/PR
to `main`.

## API key setup

All three keyed sources read from the same Fastly **Secret Store**, `epl_secrets`:

```bash
fastly secret-store create --name epl_secrets
fastly resource-link create --name epl_secrets --service-id <SERVICE_ID> --version latest --autoclone
```

Then add whichever keys you have:

```bash
# Football-Data.org — free registration: https://www.football-data.org/client/register
echo -n "<YOUR_FOOTBALL_DATA_TOKEN>" | fastly secret-store-entry create --store-id <STORE_ID> --name FOOTBALL_DATA_API_KEY --stdin

# API-Football — free tier: https://www.api-football.com/ (or via RapidAPI)
echo -n "<YOUR_API_FOOTBALL_KEY>" | fastly secret-store-entry create --store-id <STORE_ID> --name API_FOOTBALL_KEY --stdin

# Scorebat — requires a paid Developer plan token: https://www.scorebat.com/video-api/
echo -n "<YOUR_SCOREBAT_TOKEN>" | fastly secret-store-entry create --store-id <STORE_ID> --name SCOREBAT_API_TOKEN --stdin
```

Any key left unset just means that source is skipped — see **Data sources** above.

## Deploy

```bash
fastly compute publish
```

On the **first** run this builds, creates the service, wires the four backends declared under
`[setup.backends]`, and provisions + links the `epl_favorites` **KV Store** from
`[setup.kv_stores]`. Subsequent runs deploy a new version of the same service (the `service_id`
is written back into `fastly.toml`).

**Live:** <https://readily-talented-monster.edgecompute.app>
(service `f8OZ2KV4alOOQcKzjRosam` · manage at
<https://manage.fastly.com/configure/services/f8OZ2KV4alOOQcKzjRosam>).

## Project layout

```
src/
  index.js              # routing (/, /favorites, /login, /logout), date logic, orchestration
  config.js              # API ids/bases, default tz, TTLs, KV/cookie/secret names
  datetime.js            # Intl-free timezone conversion, DST-transition-aware
  datetime.test.js        # self-check for the DST offset logic — node src/datetime.test.js
  favorites.js            # KV Store I/O, delimited format, cookie helpers, player matching
  talking-points.js       # derive a one-liner from a finished match
  render.js               # HTML page + RESULTS spoiler + favorites dialog & highlighting
  sources/
    football-data.js      # primary: fixtures + results + fetchTeams() via Football-Data.org
    thesportsdb.js         # fallback: structured events feed via TheSportsDB
    api-football.js        # goal-scorer/event enrichment via API-Football
    scorebat.js             # video highlight lookup via the Scorebat Video API
```
