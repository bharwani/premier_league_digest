// Video highlight enrichment via the Scorebat Video API. The old no-auth free feed has
// been retired — Scorebat now requires a registered Developer plan token (see README).
// Silently disabled if absent, same as the other optional sources: "highlights if
// available" means no token configured = no highlight shown, not an error.

import { CacheOverride } from "fastly:cache-override";
import { SCOREBAT, SECRETS, USER_AGENT, TTL } from "../config.js";

export async function getScorebatToken() {
  try {
    const { SecretStore } = await import("fastly:secret-store");
    const store = new SecretStore(SECRETS.store);
    const entry = await store.get(SECRETS.scorebatToken);
    return entry ? entry.plaintext() : null;
  } catch {
    return null;
  }
}

function namesMatch(a, b) {
  const x = String(a || "").toLowerCase().trim();
  const y = String(b || "").toLowerCase().trim();
  return x.length >= 3 && y.length >= 3 && (x.includes(y) || y.includes(x));
}

// Returns { title, embed, thumbnail, matchviewUrl } for a finished match, or null if
// no token is configured, nothing matches, or the request fails.
export async function highlightFor(match, token) {
  if (!token) return null;
  try {
    const res = await fetch(`${SCOREBAT.feedUrl}?token=${encodeURIComponent(token)}`, {
      backend: "scorebat",
      headers: { "User-Agent": USER_AGENT, Accept: "application/json", "Accept-Encoding": "identity" },
      cacheOverride: new CacheOverride("override", { ttl: TTL.highlight }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const items = data.response || [];
    const hit = items.find(
      (item) =>
        /premier league/i.test(item.competition || "") &&
        namesMatch(item.title, match.home.name) &&
        namesMatch(item.title, match.away.name),
    );
    if (!hit) return null;
    const video = (hit.videos && hit.videos[0]) || {};
    return {
      title: hit.title || "",
      embed: video.embed || "",
      thumbnail: hit.thumbnail || "",
      matchviewUrl: hit.matchviewUrl || "",
    };
  } catch {
    return null;
  }
}
