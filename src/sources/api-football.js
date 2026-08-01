// Goal-scorer/event enrichment via API-Football. Free tier is only 100 requests/day,
// so this is deliberately narrow: only called for yesterday's finished matches, and
// cached hard (TTL.scorersFinished) since finished-match goal data never changes.
//
// API-Football has no shared id with Football-Data.org/TheSportsDB, so a finished match
// is looked up by date + team name (fuzzy) rather than by id.

import { CacheOverride } from "fastly:cache-override";
import { API_FOOTBALL, SECRETS, USER_AGENT, TTL } from "../config.js";

export async function getApiFootballKey() {
  try {
    const { SecretStore } = await import("fastly:secret-store");
    const store = new SecretStore(SECRETS.store);
    const entry = await store.get(SECRETS.apiFootballKey);
    return entry ? entry.plaintext() : null;
  } catch {
    return null;
  }
}

async function getJson(path, key) {
  const res = await fetch(`${API_FOOTBALL.base}${path}`, {
    backend: "apifootball",
    headers: {
      "x-apisports-key": key,
      "User-Agent": USER_AGENT,
      Accept: "application/json",
      "Accept-Encoding": "identity",
    },
    cacheOverride: new CacheOverride("override", { ttl: TTL.scorersFinished }),
  });
  if (!res.ok) throw new Error(`api-football ${res.status} for ${path}`);
  return res.json();
}

// EPL season is named by its start year (Aug-Dec -> this year, Jan-Jul -> last year).
function currentSeasonYear(now) {
  const y = now.getUTCFullYear();
  return now.getUTCMonth() >= 7 ? y : y - 1;
}

// Loose, case-insensitive either-direction match — tolerates provider name variants
// like "Man United" vs "Manchester United".
function namesMatch(a, b) {
  const x = String(a || "").toLowerCase().trim();
  const y = String(b || "").toLowerCase().trim();
  return x.length >= 3 && y.length >= 3 && (x.includes(y) || y.includes(x));
}

function annotationFor(detail) {
  if (detail === "Penalty") return "pen";
  if (detail === "Own Goal") return "OG";
  return null;
}

function minuteLabel(time) {
  const extra = time && time.extra;
  return `${time ? time.elapsed : ""}${extra ? `+${extra}` : ""}`;
}

// EPL club list (id + name), for resolving a club's API-Football numeric id — cached
// hard via getJson like everything else here, since the club list barely changes.
export async function fetchTeamIds(now) {
  const key = await getApiFootballKey();
  if (!key) return [];
  try {
    const season = currentSeasonYear(now);
    const data = await getJson(`/teams?league=${API_FOOTBALL.leagueId}&season=${season}`, key);
    return (data.response || []).map((t) => ({ id: t.team.id, name: t.team.name }));
  } catch {
    return [];
  }
}

// Fuzzy-match a match's team name against the fetchTeamIds() list. null on no match,
// which is what tells render.js to skip the "season stats" link for that team.
export function resolveTeamId(teamList, name) {
  const hit = teamList.find((t) => namesMatch(t.name, name));
  return hit ? hit.id : null;
}

// Team season statistics, proxied through Compute for /team-stats so the API-Football
// key stays server-side (never sent to the browser, unlike API-Football's own JS widgets).
export async function fetchTeamStatistics(teamId, now) {
  const key = await getApiFootballKey();
  if (!key) return null;
  try {
    const season = currentSeasonYear(now);
    const data = await getJson(
      `/teams/statistics?league=${API_FOOTBALL.leagueId}&season=${season}&team=${teamId}`,
      key,
    );
    return data.response || null;
  } catch {
    return null;
  }
}

// Enrich a finished match with goal scorers, in place. Never throws — any lookup miss
// just leaves match.scorers as [].
export async function attachScorers(match) {
  const key = await getApiFootballKey();
  if (!key) return match;
  try {
    const date = match.kickoff.toISOString().slice(0, 10);
    const season = currentSeasonYear(match.kickoff);
    const fixtures = await getJson(
      `/fixtures?league=${API_FOOTBALL.leagueId}&season=${season}&date=${date}`,
      key,
    );
    const fixture = (fixtures.response || []).find(
      (f) => namesMatch(f.teams?.home?.name, match.home.name) && namesMatch(f.teams?.away?.name, match.away.name),
    );
    if (!fixture) return match;

    const events = await getJson(`/fixtures/events?fixture=${fixture.fixture.id}`, key);
    const scorers = (events.response || [])
      .filter((e) => e.type === "Goal")
      .map((e) => ({
        side: namesMatch(e.team?.name, match.home.name) ? "home" : "away",
        player: e.player?.name || "—",
        minute: minuteLabel(e.time),
        annotation: annotationFor(e.detail),
      }));
    match.scorers = scorers;
  } catch {
    // scorers are best-effort
  }
  return match;
}
