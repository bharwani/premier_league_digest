// Per-user favorites: persistence in the Fastly KV Store (edge key-value database),
// the delimited value format, cookie helpers, and player-name matching.
//
// KV layout — key: normalized email, value: "CODE,CODE,CODE|Player,Player,..."
// (favorite club codes, then a "|", then favorite player names).
//
// NOTE: email is collected without verification (long-term TODO) — anyone can claim any email.

import { KVStore } from "fastly:kv-store";
import { FAVORITES_STORE, EMAIL_COOKIE } from "./config.js";

const MAX_CLUBS = 3;
const MAX_PLAYERS = 5;

export function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

// Strip the delimiter characters so user input can't corrupt the stored format.
const clean = (s) => String(s || "").replace(/[,|]/g, " ").trim();

export function encode(clubs, players) {
  return `${clubs.join(",")}|${players.join(",")}`;
}

export function decode(value) {
  const [c = "", p = ""] = String(value || "").split("|");
  return {
    clubs: c.split(",").map((x) => x.trim()).filter(Boolean),
    players: p.split(",").map((x) => x.trim()).filter(Boolean),
  };
}

function store() {
  return new KVStore(FAVORITES_STORE);
}

// Returns { email, clubs: Set<code>, players: string[] } or null.
export async function loadFavorites(email) {
  const key = normalizeEmail(email);
  if (!key) return null;
  try {
    const entry = await store().get(key);
    if (!entry) return null;
    const { clubs, players } = decode(await entry.text());
    return { email: key, clubs: new Set(clubs), players };
  } catch {
    return null; // store not linked / not configured
  }
}

// Sanitizes input (caps counts, strips delimiters, uppercases codes) and writes to KV.
// `validCodes` (optional Set) restricts clubs to known teams.
export async function saveFavorites(email, clubs, players, validCodes) {
  const key = normalizeEmail(email);
  if (!key) throw new Error("email required");

  let codes = clubs
    .map((c) => clean(c).toUpperCase())
    .filter(Boolean);
  if (validCodes) codes = codes.filter((c) => validCodes.has(c));
  codes = [...new Set(codes)].slice(0, MAX_CLUBS);

  const names = players.map(clean).filter(Boolean).slice(0, MAX_PLAYERS);

  await store().put(key, encode(codes, names));
  return { email: key, clubs: new Set(codes), players: names };
}

// --- Cookie helpers -------------------------------------------------------

export function readEmailCookie(cookieHeader) {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    if (name === EMAIL_COOKIE) {
      try {
        return normalizeEmail(decodeURIComponent(part.slice(idx + 1).trim()));
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function setCookie(email, secure) {
  const base = `${EMAIL_COOKIE}=${encodeURIComponent(normalizeEmail(email))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`;
  return secure ? `${base}; Secure` : base;
}

export function clearCookie(secure) {
  const base = `${EMAIL_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
  return secure ? `${base}; Secure` : base;
}

// --- Highlighting match ---------------------------------------------------

// Best-effort: scorer names come from the API as-is, user input is free text.
export function matchesPlayer(scorerName, favPlayers) {
  const s = String(scorerName || "").toLowerCase().trim();
  if (!s || s === "—") return false;
  return favPlayers.some((p) => {
    const q = String(p).toLowerCase().trim();
    return q.length >= 2 && (s.includes(q) || q.includes(s));
  });
}
