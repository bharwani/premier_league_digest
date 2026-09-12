/// <reference types="@fastly/js-compute" />
// Premier League daily digest — Fastly Compute entrypoint.
// GET /            -> HTML digest (yesterday's results, today's + tomorrow's fixtures)
// GET /healthz     -> plain "ok"
// Query: ?tz=Europe/Paris to override the timezone (default Europe/London).

import { fetchMatches, fetchTeams } from "./sources/football-data.js";
import { fetchResultsFallback, fetchFixturesFallback } from "./sources/thesportsdb.js";
import { attachScorers, fetchTeamIds, resolveTeamId, fetchTeamStatistics } from "./sources/api-football.js";
import { getScorebatToken, highlightFor } from "./sources/scorebat.js";
import { talkingPointFor } from "./talking-points.js";
import { renderHtml, renderTeamStats } from "./render.js";
import {
  loadFavorites,
  saveFavorites,
  readEmailCookie,
  setCookie,
  clearCookie,
} from "./favorites.js";
import {
  resolveZone,
  localDateKey,
  dateKeyOffset,
  dayHeading,
  clockLabel,
  localHour,
} from "./datetime.js";

addEventListener("fetch", (event) => event.respondWith(handle(event)));

async function handle(event) {
  const req = event.request;
  const url = new URL(req.url);
  const secure = url.protocol === "https:";
  const now = new Date();

  if (url.pathname === "/healthz") {
    return new Response("ok", { headers: { "content-type": "text/plain" } });
  }
  if (url.pathname === "/favicon.ico") {
    return new Response(null, { status: 204 });
  }

  // Season-stats link target: Compute fetches API-Football server-side (key stays in
  // Secret Store) and renders the page itself, instead of embedding API-Football's own
  // JS widget, which would put the key in the page source.
  if (url.pathname === "/team-stats") {
    const teamId = Number(url.searchParams.get("team"));
    const stats = teamId ? await fetchTeamStatistics(teamId, now) : null;
    return new Response(renderTeamStats(stats), {
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=60" },
    });
  }

  // --- Favorites account actions (form POSTs) ---
  if (req.method === "POST" && url.pathname === "/favorites") {
    return saveFavoritesAction(req, secure);
  }
  if (req.method === "POST" && url.pathname === "/login") {
    return loginAction(req, secure);
  }
  if (req.method === "POST" && url.pathname === "/logout") {
    return redirect("/", clearCookie(secure));
  }

  // --- The digest (GET /) ---
  const zone = resolveZone({
    tz: url.searchParams.get("tz") || req.headers.get("x-timezone") || undefined,
    offsetParam: url.searchParams.get("offset"),
    label: url.searchParams.get("label"),
    now,
  });

  // Personalization from the login cookie.
  const email = readEmailCookie(req.headers.get("cookie"));
  const favorites = email ? await loadFavorites(email) : null;

  try {
    const [digest, teams] = await Promise.all([buildDigest(zone, now), fetchTeams()]);
    digest.favorites = favorites;
    digest.teams = teams;
    digest.account = email ? { email } : null;
    digest.loginNote = url.searchParams.get("login");
    digest.favFlag = url.searchParams.get("fav");
    return new Response(renderHtml(digest), {
      headers: {
        "content-type": "text/html; charset=utf-8",
        // Personalized pages must never be shared by the CDN across users.
        "cache-control": email ? "private, no-store" : "public, max-age=60",
      },
    });
  } catch (err) {
    return new Response(errorPage(err), {
      status: 502,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
}

// 303-redirect back to the digest, optionally setting/clearing the login cookie.
function redirect(location, cookie) {
  const headers = { Location: location, "cache-control": "no-store" };
  if (cookie) headers["Set-Cookie"] = cookie;
  return new Response(null, { status: 303, headers });
}

async function formBody(req) {
  return new URLSearchParams(await req.text());
}

// Save favorites to KV and log the user in (set cookie).
async function saveFavoritesAction(req, secure) {
  const form = await formBody(req);
  const email = form.get("email");
  if (!email || !email.includes("@")) return redirect("/?fav=bademail");
  try {
    const teams = await fetchTeams();
    // No known team list (e.g. no Football-Data.org key yet) -> don't filter, trust input.
    const validCodes = teams.length ? new Set(teams.map((t) => t.code)) : undefined;
    await saveFavorites(email, form.getAll("club"), form.getAll("player"), validCodes);
    return redirect("/?fav=saved", setCookie(email, secure));
  } catch {
    return redirect("/?fav=error");
  }
}

// Log in by email: set the cookie only if this email already has favorites.
async function loginAction(req, secure) {
  const form = await formBody(req);
  const email = form.get("email");
  if (!email) return redirect("/?login=notfound");
  const fav = await loadFavorites(email);
  return fav
    ? redirect("/?fav=welcome", setCookie(email, secure))
    : redirect("/?login=notfound");
}

async function buildDigest(zone, now) {
  const todayKey = localDateKey(now, zone);
  const yesterdayKey = dateKeyOffset(now, zone, -1);
  const tomorrowKey = dateKeyOffset(now, zone, 1);

  // Query a generous UTC window so yesterday/today/tomorrow are all fully covered
  // regardless of the visitor's timezone offset.
  const from = new Date(now.getTime() - 60 * 3600000); // 2.5 days back
  const to = new Date(now.getTime() + 60 * 3600000); // 2.5 days forward

  let matches = [];
  const sources = { "Football-Data": false, TheSportsDB: false, "API-Football": false, Scorebat: false };
  try {
    matches = await fetchMatches(from, to);
    sources["Football-Data"] = matches.length > 0;
  } catch {
    matches = [];
  }

  // Fallback: if Football-Data.org gave us nothing, try TheSportsDB's free events feed.
  if (!matches.length) {
    const [past, next] = await Promise.all([fetchResultsFallback(), fetchFixturesFallback()]);
    matches = [...past, ...next];
    sources.TheSportsDB = matches.length > 0;
  }

  // Resolve each team's API-Football numeric id (for the "season stats" link) by fuzzy
  // name match — cheap, since fetchTeamIds() is a single edge-cached call (see getJson's
  // TTL.scorersFinished in api-football.js), and stays [] (no links rendered) without a key.
  const afTeams = await fetchTeamIds(now);
  for (const m of matches) {
    m.home.afId = resolveTeamId(afTeams, m.home.name);
    m.away.afId = resolveTeamId(afTeams, m.away.name);
  }

  // Bucket by local calendar date.
  const todayMatches = matches.filter((m) => localDateKey(m.kickoff, zone) === todayKey);
  const tomorrowMatches = matches.filter((m) => localDateKey(m.kickoff, zone) === tomorrowKey);
  const yesterdayMatches = matches
    .filter((m) => localDateKey(m.kickoff, zone) === yesterdayKey)
    .filter((m) => m.home.score != null && m.away.score != null);

  // Decorate today's/tomorrow's fixtures with local kickoff labels.
  for (const m of [...todayMatches, ...tomorrowMatches]) m.kickoffLabel = clockLabel(m.kickoff, zone);

  // Enrich yesterday's results: scorers (API-Football) + a highlight (Scorebat or derived).
  const scorebatToken = await getScorebatToken();
  await Promise.all(
    yesterdayMatches.map(async (m) => {
      m.dayLabel = dayHeading(m.kickoff, zone);
      await attachScorers(m);
      sources["API-Football"] = sources["API-Football"] || m.scorers.length > 0;
      m.highlight = await highlightFor(m, scorebatToken);
      sources.Scorebat = sources.Scorebat || Boolean(m.highlight);
      m.talkingPoint = talkingPointFor(m);
    }),
  );

  sortByKickoff(todayMatches);
  sortByKickoff(tomorrowMatches);
  sortByKickoff(yesterdayMatches);

  return {
    tz: zone.id,
    tzLabel: zone.abbr,
    greeting: greeting(now, zone),
    today: { heading: dayHeading(now, zone), matches: todayMatches },
    tomorrow: {
      heading: dayHeading(new Date(now.getTime() + 86400000), zone),
      matches: tomorrowMatches,
    },
    yesterday: {
      heading: dayHeading(new Date(now.getTime() - 86400000), zone),
      matches: yesterdayMatches,
    },
    sources,
  };
}

function sortByKickoff(list) {
  list.sort((a, b) => a.kickoff - b.kickoff);
}

function greeting(now, zone) {
  const hour = localHour(now, zone);
  if (hour < 12) return "Morning briefing";
  if (hour < 18) return "Afternoon catch-up";
  return "Evening recap";
}

function errorPage(err) {
  return `<!doctype html><meta charset="utf-8"><title>Digest unavailable</title>
  <body style="font-family:sans-serif;background:#0a0f0d;color:#e8f0ea;padding:40px;max-width:600px;margin:auto">
  <h1>⚽ Couldn't load the digest</h1>
  <p>The data sources didn't respond in time. Give it another refresh in a moment.</p>
  <pre style="color:#8fb39c;white-space:pre-wrap">${String(err && err.message ? err.message : err)}</pre>
  </body>`;
}
