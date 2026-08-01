// Self-check for the DST-transition-aware offsets in datetime.js.
// Run directly: node src/datetime.test.js
import { resolveZone } from "./datetime.js";

function assertEqual(actual, expected, msg) {
  if (actual !== expected) throw new Error(`FAIL ${msg}: expected ${expected}, got ${actual}`);
  console.log(`ok ${msg}`);
}

const offset = (tz, iso) => resolveZone({ tz, now: new Date(iso) }).offset;

// Mid-season sanity: opposite sides of the DST transition, EU and US rules.
assertEqual(offset("Europe/London", "2026-07-15T12:00:00Z"), 60, "London BST in July");
assertEqual(offset("Europe/London", "2026-01-15T12:00:00Z"), 0, "London GMT in January");
assertEqual(offset("America/New_York", "2026-07-15T12:00:00Z"), -240, "New York EDT in July");
assertEqual(offset("America/New_York", "2026-01-15T12:00:00Z"), -300, "New York EST in January");

// Transition-instant boundaries (2026: EU last Sun Mar = Mar 29, last Sun Oct = Oct 25;
// US 2nd Sun Mar = Mar 8, 1st Sun Nov = Nov 1).
assertEqual(offset("Europe/London", "2026-03-29T00:59:00Z"), 0, "London just before spring-forward");
assertEqual(offset("Europe/London", "2026-03-29T01:00:00Z"), 60, "London at spring-forward instant");
assertEqual(offset("Europe/London", "2026-10-25T00:59:00Z"), 60, "London just before fall-back");
assertEqual(offset("Europe/London", "2026-10-25T01:00:00Z"), 0, "London at fall-back instant");
assertEqual(offset("America/New_York", "2026-03-08T06:59:00Z"), -300, "New York just before spring-forward");
assertEqual(offset("America/New_York", "2026-03-08T07:00:00Z"), -240, "New York at spring-forward instant");
assertEqual(offset("America/New_York", "2026-11-01T06:59:00Z"), -240, "New York just before fall-back");
assertEqual(offset("America/New_York", "2026-11-01T07:00:00Z"), -300, "New York at fall-back instant");

// No-DST zones stay fixed year-round.
assertEqual(offset("Asia/Kolkata", "2026-07-15T12:00:00Z"), 330, "Kolkata fixed in July");
assertEqual(offset("Asia/Kolkata", "2026-01-15T12:00:00Z"), 330, "Kolkata fixed in January");

console.log("datetime self-check passed");
