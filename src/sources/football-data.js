// Primary data source: Football-Data.org v4 API. Free tier needs a registered
// X-Auth-Token key (see README) — if it's missing, every export here degrades to an
// empty result so the caller falls through to the TheSportsDB fallback.

import { CacheOverride } from "fastly:cache-override";
import { FOOTBALL_DATA, SECRETS, USER_AGENT, TTL } from "../config.js";

export async function getFootballDataKey() {
  try {
    const { SecretStore } = await import("fastly:secret-store");
    const store = new SecretStore(SECRETS.store);
    const entry = await store.get(SECRETS.footballDataKey);
    return entry ? entry.plaintext() : null;
  } catch {
    return null; // store not linked / not configured
  }
}

async function getJson(url, key, ttl) {
  const res = await fetch(url, {
    backend: "footballdata",
    headers: {
      "X-Auth-Token": key,
      "User-Agent": USER_AGENT,
      Accept: "application/json",
      // Fastly's fetch doesn't auto-decompress; ask the origin for plain bytes.
      "Accept-Encoding": "identity",
    },
    cacheOverride: new CacheOverride("override", { ttl }),
  });
  if (!res.ok) throw new Error(`football-data ${res.status} for ${url}`);
  return res.json();
}

function mapStatus(raw) {
  if (raw === "IN_PLAY" || raw === "PAUSED") return "live";
  if (raw === "FINISHED") return "finished";
  return "upcoming"; // SCHEDULED, TIMED, POSTPONED, SUSPENDED, CANCELLED
}

function normalizeMatch(raw) {
  const home = raw.homeTeam || {};
  const away = raw.awayTeam || {};
  const full = (raw.score && raw.score.fullTime) || {};
  return {
    id: raw.id,
    matchday: raw.matchday || null,
    kickoff: new Date(raw.utcDate),
    venue: "",
    city: "",
    status: mapStatus(raw.status),
    minute: null, // not available on the free tier
    home: {
      name: home.shortName || home.name || "TBD",
      code: home.tla || "",
      crest: home.crest || "",
      score: Number.isInteger(full.home) ? full.home : null,
    },
    away: {
      name: away.shortName || away.name || "TBD",
      code: away.tla || "",
      crest: away.crest || "",
      score: Number.isInteger(full.away) ? full.away : null,
    },
    penalties: { home: null, away: null },
    scorers: [],
  };
}

const isoDate = (date) => date.toISOString().slice(0, 10);

// Fetch all matches in [from, to] (UTC Date objects). Returns [] without a key,
// or if the request fails for any reason.
export async function fetchMatches(from, to) {
  const key = await getFootballDataKey();
  if (!key) return [];
  try {
    const url =
      `${FOOTBALL_DATA.base}/competitions/${FOOTBALL_DATA.competition}/matches` +
      `?dateFrom=${isoDate(from)}&dateTo=${isoDate(to)}`;
    const data = await getJson(url, key, TTL.fixtures);
    return (data.matches || []).map(normalizeMatch);
  } catch {
    return [];
  }
}

// The current Premier League clubs, for the favorites dropdown. [] on failure/no key.
export async function fetchTeams() {
  const key = await getFootballDataKey();
  if (!key) return [];
  try {
    const url = `${FOOTBALL_DATA.base}/competitions/${FOOTBALL_DATA.competition}/teams`;
    const data = await getJson(url, key, TTL.teams);
    return (data.teams || [])
      .map((t) => ({ code: t.tla || "", name: t.shortName || t.name, crest: t.crest || "" }))
      .filter((t) => t.code)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}
