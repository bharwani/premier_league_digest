// Static configuration for the Premier League digest.

// Football-Data.org — primary fixtures/results source (free tier, needs a registered key).
export const FOOTBALL_DATA = {
  base: "https://api.football-data.org/v4",
  competition: "PL",
};

// API-Football — goal-scorer/event enrichment for finished matches (free tier: 100 req/day).
export const API_FOOTBALL = {
  base: "https://v3.football.api-sports.io",
  leagueId: 39,
};

// TheSportsDB — fallback fixtures/results source. "123" is the publicly documented free
// test key (not a secret; every free-tier caller uses the same literal value).
export const THESPORTSDB = {
  base: "https://www.thesportsdb.com/api/v1/json",
  key: "123",
  leagueId: "4328",
};

// Scorebat — video highlights. Free no-auth feed was retired; now requires a registered
// Developer plan token passed as a query param.
export const SCOREBAT = {
  feedUrl: "https://www.scorebat.com/video-api/v3/feed/",
};

// Default timezone if the visitor doesn't pass ?tz= and we can't geolocate.
export const DEFAULT_TZ = "Europe/London";

// A browser-ish UA — some of these APIs are choosier about default clients.
export const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36";

// Edge cache TTLs (seconds). Short for anything that can still change; long for
// finished-match data that never will (API-Football's free tier is only 100 req/day,
// so caching goal events aggressively matters).
export const TTL = {
  fixtures: 120, // upcoming/scoreline list
  scorersFinished: 21600, // per-match goal detail, finished matches only (6h)
  highlight: 1800, // Scorebat highlight lookup
  teams: 86400, // full club list (changes rarely)
};

// KV store (edge key-value database) holding per-user favorites, keyed by email.
export const FAVORITES_STORE = "epl_favorites";
export const EMAIL_COOKIE = "epl_email";

// Secret Store + key names for the optional keyed sources. Any of these missing just
// means that source is skipped (see each sources/*.js module).
export const SECRETS = {
  store: "epl_secrets",
  footballDataKey: "FOOTBALL_DATA_API_KEY",
  apiFootballKey: "API_FOOTBALL_KEY",
  scorebatToken: "SCOREBAT_API_TOKEN",
};
