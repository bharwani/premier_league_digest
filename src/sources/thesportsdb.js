// Fallback source: TheSportsDB's free-tier JSON events endpoints. Used only when
// Football-Data.org returns nothing (no key, or the request failed). Structured JSON,
// no scraping — a strict upgrade over the old Sporting News HTML-regex fallback,
// and it even includes team badge images.

import { CacheOverride } from "fastly:cache-override";
import { THESPORTSDB, USER_AGENT, TTL } from "../config.js";

async function getEvents(endpoint, status) {
  try {
    const url = `${THESPORTSDB.base}/${THESPORTSDB.key}/${endpoint}?id=${THESPORTSDB.leagueId}`;
    const res = await fetch(url, {
      backend: "thesportsdb",
      headers: { "User-Agent": USER_AGENT, Accept: "application/json", "Accept-Encoding": "identity" },
      cacheOverride: new CacheOverride("override", { ttl: TTL.fixtures }),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.events || []).map((e) => normalizeEvent(e, status));
  } catch {
    return [];
  }
}

function normalizeEvent(e, status) {
  const homeScore = e.intHomeScore != null ? parseInt(e.intHomeScore, 10) : null;
  const awayScore = e.intAwayScore != null ? parseInt(e.intAwayScore, 10) : null;
  return {
    id: e.idEvent || null,
    matchday: e.intRound ? Number(e.intRound) : null,
    // dateEvent/strTime are UTC (dateEventLocal/strTimeLocal are the local-zone pair).
    kickoff: new Date(`${e.dateEvent}T${e.strTime || "00:00:00"}Z`),
    venue: e.strVenue || "",
    city: "",
    status,
    minute: null,
    home: {
      name: e.strHomeTeam || "TBD",
      code: "",
      crest: e.strHomeTeamBadge || "",
      score: homeScore,
    },
    away: {
      name: e.strAwayTeam || "TBD",
      code: "",
      crest: e.strAwayTeamBadge || "",
      score: awayScore,
    },
    penalties: { home: null, away: null },
    scorers: [],
  };
}

// Last ~15 finished Premier League matches.
export function fetchResultsFallback() {
  return getEvents("eventspastleague.php", "finished");
}

// Next ~15 upcoming Premier League fixtures.
export function fetchFixturesFallback() {
  return getEvents("eventsnextleague.php", "upcoming");
}
