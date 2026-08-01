// Derive a one-sentence "highlight" for a finished match from its own data.
// Used as a fallback (and default) when no Exa highlight is available.

function lastGoalMinute(scorers) {
  let max = 0;
  for (const g of scorers) {
    const m = parseInt(String(g.minute).replace(/\D/g, ""), 10);
    if (!Number.isNaN(m) && m > max) max = m;
  }
  return max;
}

export function talkingPointFor(match) {
  const { home, away } = match;
  const hs = home.score ?? 0;
  const as = away.score ?? 0;
  const total = hs + as;
  const margin = Math.abs(hs - as);
  const winner = hs > as ? home : as > hs ? away : null;
  const loser = hs > as ? away : as > hs ? home : null;
  const scorers = match.scorers || [];
  const lastMin = lastGoalMinute(scorers);

  // Penalty shootout
  if (match.penalties && (match.penalties.home != null || match.penalties.away != null)) {
    const pw = match.penalties.home > match.penalties.away ? home : away;
    return `${pw.flag} ${pw.name} held their nerve from the spot to settle it on penalties \u{1F3AF}`;
  }

  if (winner) {
    if (margin >= 4)
      return `${winner.flag} ${winner.name} ran riot — a ${hs}-${as} demolition of ${loser.name} \u{1F4A5}`;
    if (margin >= 3)
      return `${winner.flag} ${winner.name} cruised past ${loser.name} with plenty to spare \u{1F60E}`;
    if (lastMin >= 85 && margin === 1)
      return `${winner.flag} ${winner.name} nicked it late — heartbreak for ${loser.name} ⏱️`;
    if ((winner === home ? as : hs) === 0)
      return `${winner.flag} ${winner.name} kept it tidy at the back for a clean-sheet win over ${loser.name} \u{1F9F1}`;
    if (margin === 1)
      return `${winner.flag} ${winner.name} edged a tight one against ${loser.name} ⚡`;
    return `${winner.flag} ${winner.name} saw off ${loser.name}, ${hs}-${as} ⚽`;
  }

  // Draw
  if (total === 0)
    return `Goalless grind — ${home.name} and ${away.name} cancel each other out \u{1F636}`;
  if (total >= 4)
    return `End-to-end thriller — ${home.name} ${hs}-${as} ${away.name}, goals everywhere \u{1F525}`;
  return `Honours even — ${home.name} and ${away.name} share the points \u{1F91D}`;
}
