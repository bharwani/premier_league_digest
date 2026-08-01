// Timezone helpers WITHOUT Intl (the Fastly JS runtime ships no ICU/Intl).
//
// A Premier League season runs Aug-May, straddling the real DST transition in nearly
// every zone below (UK/EU/US all change clocks in autumn and spring) — unlike the World
// Cup window this app originally shipped for, which sat inside a single DST period.
// So each zone below carries either a single `fixed` offset (zones with no DST) or a
// {std, dst, rule} pair, and the correct one is picked per-date, not once per request.

import { DEFAULT_TZ } from "./config.js";

// offsets = minutes east of UTC.
const ZONES = {
  UTC: { fixed: 0, abbr: "UTC" },

  // US/Canada: DST 2nd Sunday of March -> 1st Sunday of November, 2am local standard time.
  "America/New_York": { std: -300, dst: -240, rule: "us", stdAbbr: "EST", dstAbbr: "EDT" },
  "America/Toronto": { std: -300, dst: -240, rule: "us", stdAbbr: "EST", dstAbbr: "EDT" },
  "America/Chicago": { std: -360, dst: -300, rule: "us", stdAbbr: "CST", dstAbbr: "CDT" },
  "America/Denver": { std: -420, dst: -360, rule: "us", stdAbbr: "MST", dstAbbr: "MDT" },
  "America/Los_Angeles": { std: -480, dst: -420, rule: "us", stdAbbr: "PST", dstAbbr: "PDT" },
  "America/Anchorage": { std: -540, dst: -480, rule: "us", stdAbbr: "AKST", dstAbbr: "AKDT" },
  "America/Phoenix": { fixed: -420, abbr: "MST" }, // Arizona doesn't observe DST
  "America/Mexico_City": { fixed: -360, abbr: "CST" }, // Mexico dropped DST in 2022
  "America/Sao_Paulo": { fixed: -180, abbr: "-03" }, // Brazil dropped DST in 2019

  // UK/EU: DST last Sunday of March -> last Sunday of October, 01:00 UTC (same instant
  // for every EU zone, unlike the US rule which is anchored to each zone's own local time).
  "Europe/London": { std: 0, dst: 60, rule: "eu", stdAbbr: "GMT", dstAbbr: "BST" },
  "Europe/Lisbon": { std: 0, dst: 60, rule: "eu", stdAbbr: "WET", dstAbbr: "WEST" },
  "Europe/Madrid": { std: 60, dst: 120, rule: "eu", stdAbbr: "CET", dstAbbr: "CEST" },
  "Europe/Paris": { std: 60, dst: 120, rule: "eu", stdAbbr: "CET", dstAbbr: "CEST" },
  "Europe/Berlin": { std: 60, dst: 120, rule: "eu", stdAbbr: "CET", dstAbbr: "CEST" },
  "Europe/Rome": { std: 60, dst: 120, rule: "eu", stdAbbr: "CET", dstAbbr: "CEST" },
  "Europe/Amsterdam": { std: 60, dst: 120, rule: "eu", stdAbbr: "CET", dstAbbr: "CEST" },
  "Europe/Moscow": { fixed: 180, abbr: "MSK" }, // Russia dropped DST in 2014

  "Africa/Lagos": { fixed: 60, abbr: "WAT" },
  "Africa/Cairo": { fixed: 120, abbr: "EET" }, // Egypt dropped DST in 2014
  "Asia/Dubai": { fixed: 240, abbr: "+04" },
  "Asia/Kolkata": { fixed: 330, abbr: "IST" },
  "Asia/Shanghai": { fixed: 480, abbr: "CST" },
  "Asia/Tokyo": { fixed: 540, abbr: "JST" },
  "Asia/Seoul": { fixed: 540, abbr: "KST" },

  // ponytail: southern-hemisphere DST (Sydney/Auckland) wraps across the calendar-year
  // boundary (Oct->Apr), which the eu/us rule shapes below don't model — pinned to their
  // standard (non-DST) offset instead. Add an "au"-style wrapping rule if these zones'
  // kickoff-time accuracy ever matters as much as UK/EU/US's does.
  "Australia/Sydney": { fixed: 600, abbr: "AEST" },
  "Pacific/Auckland": { fixed: 720, abbr: "NZST" },
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Date (UTC day-of-month) of the nth weekday in `month` (0-11) of `year`.
// `weekday`: 0=Sun..6=Sat. `nth`: 1,2,3... from the start of the month, or -1 for "last".
function nthWeekday(year, month, weekday, nth) {
  if (nth === -1) {
    const last = new Date(Date.UTC(year, month + 1, 0));
    const back = (last.getUTCDay() - weekday + 7) % 7;
    return last.getUTCDate() - back;
  }
  const first = new Date(Date.UTC(year, month, 1));
  const fwd = (weekday - first.getUTCDay() + 7) % 7;
  return 1 + fwd + (nth - 1) * 7;
}

// Resolve the correct offset (minutes east of UTC) for `zone` at UTC instant `date`.
function offsetFor(zone, date) {
  if (zone.fixed != null) return zone.fixed;
  const year = date.getUTCFullYear();
  const t = date.getTime();
  let dstStart, dstEnd;
  if (zone.rule === "eu") {
    // Fixed UTC instant, same for every EU zone regardless of its own std offset.
    dstStart = Date.UTC(year, 2, nthWeekday(year, 2, 0, -1), 1, 0, 0);
    dstEnd = Date.UTC(year, 9, nthWeekday(year, 9, 0, -1), 1, 0, 0);
  } else {
    // "us": 2am local *standard* time, so the UTC instant depends on the zone's own std offset.
    dstStart = Date.UTC(year, 2, nthWeekday(year, 2, 0, 2), 2, 0, 0) - zone.std * 60000;
    dstEnd = Date.UTC(year, 10, nthWeekday(year, 10, 0, 1), 2, 0, 0) - zone.std * 60000;
  }
  return t >= dstStart && t < dstEnd ? zone.dst : zone.std;
}

function abbrFor(zone, date) {
  if (zone.fixed != null) return zone.abbr;
  return offsetFor(zone, date) === zone.dst ? zone.dstAbbr : zone.stdAbbr;
}

// Resolve a request into a zone descriptor. Accepts ?tz=<IANA id from table> and/or
// ?offset=<hours> with optional ?label=. `now` is only used to pick a representative
// abbr/offset for display (e.g. the page header) — actual date math below always
// recomputes per-date via offsetFor/abbrFor, so DST transitions mid-window are handled
// correctly even though a single `zone` object is reused across today/yesterday/tomorrow.
export function resolveZone({ tz, offsetParam, label, now } = {}) {
  const at = now || new Date();
  const lookup = (id) => {
    const z = ZONES[id];
    return z ? { id, ...z, offset: offsetFor(z, at), abbr: abbrFor(z, at) } : null;
  };
  if (tz) {
    const hit = tz in ZONES ? tz : Object.keys(ZONES).find((k) => k.toLowerCase() === tz.toLowerCase());
    if (hit) return lookup(hit);
  }
  if (offsetParam != null && offsetParam !== "") {
    const hrs = Number(offsetParam);
    if (!Number.isNaN(hrs) && hrs >= -12 && hrs <= 14) {
      return { id: tz || "custom", offset: Math.round(hrs * 60), abbr: label || `UTC${hrs >= 0 ? "+" : ""}${hrs}` };
    }
  }
  return lookup(DEFAULT_TZ);
}

// Wall-clock components for `date` in `zone`, recomputing the offset for this exact date
// (not the zone's request-time snapshot) so DST transitions inside the digest's date
// window are handled correctly.
function parts(date, zone) {
  const raw = ZONES[zone.id];
  const offset = raw ? offsetFor(raw, date) : zone.offset;
  const s = new Date(date.getTime() + offset * 60000);
  return {
    y: s.getUTCFullYear(),
    mo: s.getUTCMonth(),
    d: s.getUTCDate(),
    dow: s.getUTCDay(),
    h: s.getUTCHours(),
    mi: s.getUTCMinutes(),
    offset,
    abbr: raw ? abbrFor(raw, date) : zone.abbr,
  };
}

const pad = (n) => String(n).padStart(2, "0");

// "YYYY-MM-DD" local calendar date.
export function localDateKey(date, zone) {
  const p = parts(date, zone);
  return `${p.y}-${pad(p.mo + 1)}-${pad(p.d)}`;
}

// Date key `days` away (used for "yesterday"/"tomorrow").
export function dateKeyOffset(date, zone, days) {
  return localDateKey(new Date(date.getTime() + days * 86400000), zone);
}

// "Tue, Jun 16"
export function dayHeading(date, zone) {
  const p = parts(date, zone);
  return `${WEEKDAYS[p.dow]}, ${MONTHS[p.mo]} ${p.d}`;
}

// "3:00 PM EDT"
export function clockLabel(date, zone) {
  const p = parts(date, zone);
  const ampm = p.h < 12 ? "AM" : "PM";
  const h12 = p.h % 12 === 0 ? 12 : p.h % 12;
  return `${h12}:${pad(p.mi)} ${ampm} ${p.abbr}`;
}

// Local hour 0-23 (for greetings).
export function localHour(date, zone) {
  return parts(date, zone).h;
}
