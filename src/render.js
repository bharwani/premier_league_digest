// Render the digest as a self-contained HTML page styled like a morning sports text.
// Yesterday's results live inside a <details> so the user opts in to spoilers.
// Logged-in users get their favorite clubs/players highlighted in gold with a ⭐.

import { matchesPlayer } from "./favorites.js";

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}

function crestImg(t) {
  if (t.crest) return `<img class="crest" src="${esc(t.crest)}" alt="" loading="lazy">`;
  const initials = (t.code || t.name || "?").slice(0, 3).toUpperCase();
  return `<span class="crest crest-fallback">${esc(initials)}</span>`;
}

function statLink(t) {
  if (!t.afId) return "";
  const name = esc(t.name);
  return ` <a class="stat-link" href="/team-stats?team=${t.afId}" title="${name} season stats" target="_blank" rel="noopener">📊</a>`;
}

function teamLine(t, fav) {
  const name = esc(t.name);
  const crest = crestImg(t);
  const stat = statLink(t);
  if (t.code && fav.clubs.has(t.code)) {
    return `${crest} <span class="fav-team">${name} ⭐</span>${stat}`;
  }
  return `${crest} ${name}${stat}`;
}

function cardHasFav(m, fav) {
  return (
    (m.home.code && fav.clubs.has(m.home.code)) ||
    (m.away.code && fav.clubs.has(m.away.code)) ||
    (m.scorers || []).some((g) => matchesPlayer(g.player, fav.players))
  );
}

function favStar(m, fav) {
  return cardHasFav(m, fav) ? `<span class="fav-card-badge">⭐</span>` : "";
}

function fixtureCard(m, fav) {
  const live = m.status === "live";
  const tag = live
    ? `<span class="tag live">🔴 LIVE${m.minute ? " " + esc(m.minute) : ""}</span>`
    : "";
  const hasScore = m.home.score != null && m.away.score != null;
  let score;
  if (hasScore && live) {
    // A live scoreline is a spoiler — keep it hidden until the user taps to reveal.
    score = `<details class="live-spoiler"><summary aria-label="Reveal live score">👁️ score</summary><span class="score live-score">${m.home.score}–${m.away.score}</span></details>`;
  } else if (hasScore) {
    score = `<span class="score">${m.home.score}–${m.away.score}</span>`;
  } else {
    score = `<span class="vs">vs</span>`;
  }
  const venue = [m.venue, m.city].filter(Boolean).map(esc).join(", ");
  return `
    <div class="card${live ? " is-live" : ""}${cardHasFav(m, fav) ? " has-fav" : ""}">
      <div class="card-top">
        ${m.matchday ? `<span class="group">Matchday ${esc(m.matchday)}</span>` : ""}
        ${tag}${favStar(m, fav)}
        <span class="kick">⏰ ${esc(m.kickoffLabel)}</span>
      </div>
      <div class="matchup">
        <span class="team">${teamLine(m.home, fav)}</span>
        ${score}
        <span class="team away">${teamLine(m.away, fav)}</span>
      </div>
      ${venue ? `<div class="venue">📍 ${venue}</div>` : ""}
    </div>`;
}

function scorerList(m, fav) {
  if (!m.scorers || !m.scorers.length) return "";
  const fmt = (g) => {
    const crest = crestImg(g.side === "home" ? m.home : m.away);
    const name = matchesPlayer(g.player, fav.players)
      ? `<span class="fav-player">${esc(g.player)} ⭐</span>`
      : esc(g.player);
    return `${crest} ${name} ${esc(g.minute)}${g.annotation ? ` (${g.annotation})` : ""}`;
  };
  return `<div class="scorers">⚽ ${m.scorers.map(fmt).join(" · ")}</div>`;
}

function highlightBlock(h) {
  if (!h) return "";
  const thumb = h.thumbnail ? `<img class="highlight-thumb" src="${esc(h.thumbnail)}" alt="" loading="lazy">` : "";
  return `<a class="highlight" href="${esc(h.matchviewUrl || "#")}" target="_blank" rel="noopener">${thumb}<span>▶ Watch highlights</span></a>`;
}

function resultCard(m, fav) {
  const pens =
    m.penalties && (m.penalties.home != null || m.penalties.away != null)
      ? ` <span class="pens">(${m.penalties.home}–${m.penalties.away} pens)</span>`
      : "";
  return `
    <div class="card result${cardHasFav(m, fav) ? " has-fav" : ""}">
      <div class="card-top">
        ${m.matchday ? `<span class="group">Matchday ${esc(m.matchday)}</span>` : ""}
        ${favStar(m, fav)}
        <span class="kick">${esc(m.dayLabel)}</span>
      </div>
      <div class="matchup">
        <span class="team">${teamLine(m.home, fav)}</span>
        <span class="score final">${m.home.score}–${m.away.score}${pens}</span>
        <span class="team away">${teamLine(m.away, fav)}</span>
      </div>
      ${scorerList(m, fav)}
      ${m.talkingPoint ? `<div class="point">💬 ${esc(m.talkingPoint)}</div>` : ""}
      ${highlightBlock(m.highlight)}
    </div>`;
}

// --- Favorites account UI -------------------------------------------------

function pollSelect() {
  let opts = `<option value="0">No updates</option>`;
  for (let s = 15; s <= 120; s += 15) opts += `<option value="${s}">Every ${s}s</option>`;
  return `<select id="poll" class="btn" aria-label="Auto-refresh scores" title="Auto-refresh scores">${opts}</select>`;
}

function accountControl(account) {
  if (account) {
    return `
      <span class="acct">★ ${esc(account.email)}</span>
      <button type="button" class="btn" onclick="favDlg()">Edit</button>
      ${pollSelect()}
      <form method="POST" action="/logout" class="logout">
        <button type="submit" class="btn ghost">Log out</button>
      </form>`;
  }
  return `<button type="button" class="btn" onclick="favDlg()">⭐ Favorites</button>${pollSelect()}`;
}

function favDialog(teams, account, favClubs, favPlayers) {
  const clubSelect = (i) => {
    const sel = favClubs[i] || "";
    const opts =
      `<option value="">—</option>` +
      teams
        .map((t) => `<option value="${esc(t.code)}"${t.code === sel ? " selected" : ""}>${esc(t.name)}</option>`)
        .join("");
    return `<select name="club" aria-label="Favorite club ${i + 1}">${opts}</select>`;
  };
  const playerInput = (i) =>
    `<input type="text" name="player" maxlength="40" placeholder="Player ${i + 1}" value="${esc(favPlayers[i] || "")}">`;

  return `
  <dialog id="favdlg" class="favdlg">
    <button type="button" class="favdlg-x" aria-label="Close" onclick="favClose()">✕</button>
    <form method="POST" action="/favorites">
      <h3>⭐ Your favorites</h3>
      <p class="hint">Follow up to 3 clubs and 5 players — we'll highlight them in your digest.</p>

      <label>Email <span class="hint">(no verification yet)</span>
        <input type="email" name="email" required placeholder="you@example.com" value="${esc(account ? account.email : "")}">
      </label>

      <fieldset>
        <legend>Favorite clubs</legend>
        <div class="row">${clubSelect(0)}${clubSelect(1)}${clubSelect(2)}</div>
      </fieldset>

      <fieldset>
        <legend>Favorite players</legend>
        <div class="grid">${[0, 1, 2, 3, 4].map(playerInput).join("")}</div>
      </fieldset>

      <div class="actions">
        <button type="button" class="btn ghost" onclick="favClose()">Cancel</button>
        <button type="submit" class="btn primary">Save &amp; Continue</button>
      </div>
    </form>

    <hr>
    <form method="POST" action="/login" class="login-row">
      <span class="hint">Returning? Log in with your email:</span>
      <input type="email" name="email" required placeholder="you@example.com">
      <button type="submit" class="btn">Log in</button>
    </form>
  </dialog>`;
}

function banner(loginNote, fav) {
  if (loginNote === "notfound")
    return `<div class="banner warn">No favorites found for that email — set them below. <button type="button" class="btn ghost" onclick="favDlg()">Open</button></div>`;
  if (fav === "saved" || fav === "welcome")
    return `<div class="banner ok">✓ Favorites saved — look for the ⭐ highlights below.</div>`;
  if (fav === "bademail")
    return `<div class="banner warn">That didn't look like a valid email. <button type="button" class="btn ghost" onclick="favDlg()">Try again</button></div>`;
  return "";
}

// --- Team season stats (/team-stats) --------------------------------------

// Proxied page for a per-team "season stats" link — see index.js's /team-stats route
// for why this is server-rendered instead of embedding API-Football's own JS widget.
export function renderTeamStats(stats) {
  const shell = (body) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>📊 Season Stats</title>
<style>
  body { margin: 0; font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: radial-gradient(1200px 600px at 50% -10%, #14361f, #0a0f0d 60%); color: #e8f0ea; }
  .wrap { max-width: 420px; margin: 0 auto; padding: 24px 18px 60px; }
  a.back { color: #9fd6ff; font-size: .85rem; text-decoration: none; }
  h1 { display: flex; align-items: center; gap: 10px; font-size: 1.3rem; margin: 14px 0 0; }
  h1 img { width: 32px; height: 32px; object-fit: contain; }
  table { width: 100%; border-collapse: collapse; margin-top: 16px; }
  th, td { text-align: left; padding: 8px 6px; border-bottom: 1px solid #ffffff14; font-size: .92rem; }
  th { color: #93b4a1; font-weight: 600; }
  td { text-align: right; font-variant-numeric: tabular-nums; }
  .empty { color: #8fb39c; padding: 10px 2px; }
</style></head>
<body><div class="wrap"><a class="back" href="/">← Back to digest</a>${body}</div></body></html>`;

  if (!stats) {
    return shell(`
    <h1>📊 Stats unavailable</h1>
    <p class="empty">No API-Football key configured, or this team's season data couldn't be found.</p>`);
  }

  const team = stats.team || {};
  const fx = stats.fixtures || {};
  const g = stats.goals || {};
  const row = (label, v) => `<tr><th>${esc(label)}</th><td>${esc(v ?? "—")}</td></tr>`;
  return shell(`
    <h1>${team.logo ? `<img src="${esc(team.logo)}" alt="">` : ""}${esc(team.name || "Team")} — Season Stats</h1>
    <table>
      ${row("Form", stats.form)}
      ${row("Played", fx.played?.total)}
      ${row("Won", fx.wins?.total)}
      ${row("Drawn", fx.draws?.total)}
      ${row("Lost", fx.loses?.total)}
      ${row("Goals for", g.for?.total?.total)}
      ${row("Goals against", g.against?.total?.total)}
      ${row("Clean sheets", stats.clean_sheet?.total)}
    </table>`);
}

// --- Page -----------------------------------------------------------------

export function renderHtml(digest) {
  const { today, tomorrow, yesterday, tz, tzLabel, sources } = digest;
  const fav = digest.favorites || { clubs: new Set(), players: [] };
  const teams = digest.teams || [];
  const account = digest.account || null;
  const favClubs = [...fav.clubs];

  const todayBlock = today.matches.length
    ? today.matches.map((m) => fixtureCard(m, fav)).join("")
    : `<div class="empty">No Premier League matches today — enjoy the breather. 😴</div>`;

  const tomorrowBlock = tomorrow.matches.length
    ? tomorrow.matches.map((m) => fixtureCard(m, fav)).join("")
    : `<div class="empty">Nothing on the calendar for tomorrow yet. 🤷</div>`;

  const resultsBlock = yesterday.matches.length
    ? yesterday.matches.map((m) => resultCard(m, fav)).join("")
    : `<div class="empty">No finished matches yesterday. 🤷</div>`;

  const sourceNote = Object.entries(sources)
    .map(([k, v]) => `${esc(k)}: ${v ? "✅" : "—"}`)
    .join(" · ");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>⚽ Premier League — Daily Digest</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: radial-gradient(1200px 600px at 50% -10%, #14361f, #0a0f0d 60%); color: #e8f0ea; }
  .wrap { max-width: 640px; margin: 0 auto; padding: 24px 18px 60px; }
  header h1 { font-size: 1.6rem; margin: 0 0 4px; }
  header .sub { color: #8fb39c; font-size: .92rem; margin-bottom: 14px; }
  .acctbar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 22px; }
  .acct { font-size: .85rem; color: #ffd24a; font-weight: 700; }
  .acctbar .logout { margin-left: auto; }
  select.btn { -webkit-appearance: menulist; appearance: auto; }
  h2 { font-size: 1.05rem; letter-spacing: .04em; text-transform: uppercase; color: #b8e0c6;
    border-bottom: 1px solid #ffffff1a; padding-bottom: 6px; margin: 26px 0 14px; }
  .card { background: #ffffff0a; border: 1px solid #ffffff14; border-radius: 14px;
    padding: 13px 15px; margin: 11px 0; }
  .card.is-live { border-color: #ff5a5a55; background: #ff5a5a0f; }
  .card.has-fav { border-color: #ffd24a66; background: #ffd24a0d; }
  .card-top { display: flex; gap: 8px; align-items: center; flex-wrap: wrap;
    font-size: .78rem; color: #93b4a1; margin-bottom: 8px; }
  .group { background: #ffffff14; padding: 2px 8px; border-radius: 20px; }
  .tag.live { color: #ff8585; font-weight: 700; }
  .fav-card-badge { color: #ffd24a; }
  .kick { margin-left: auto; }
  .matchup { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 10px; }
  .team { font-weight: 600; font-size: 1.02rem; }
  .team.away { text-align: right; }
  .fav-team { color: #ffd24a; font-weight: 800; text-shadow: 0 0 10px #ffd24a55; }
  .fav-player { color: #ffd24a; font-weight: 700; }
  .score { font-weight: 800; font-size: 1.25rem; font-variant-numeric: tabular-nums; }
  .score.final { color: #fdf6c8; }
  .vs { color: #6f8c7c; font-size: .85rem; }
  .live-spoiler { display: inline-block; }
  .live-spoiler > summary { cursor: pointer; list-style: none; user-select: none; white-space: nowrap;
    font-size: .72rem; font-weight: 700; color: #ff8585; background: #ff5a5a1f;
    border: 1px dashed #ff5a5a66; border-radius: 20px; padding: 3px 10px; }
  .live-spoiler > summary::-webkit-details-marker { display: none; }
  .live-spoiler[open] > summary { display: none; }
  .live-score { color: #ff8585; }
  .pens { font-size: .7rem; color: #c8a0ff; font-weight: 600; }
  .venue { font-size: .8rem; color: #8fb39c; margin-top: 8px; }
  .crest { width: 20px; height: 20px; vertical-align: -5px; object-fit: contain; }
  .crest-fallback { display: inline-flex; align-items: center; justify-content: center;
    width: 20px; height: 20px; border-radius: 5px; background: #ffffff14; color: #b8e0c6;
    font-size: .58rem; font-weight: 800; vertical-align: -5px; }
  .stat-link { text-decoration: none; font-size: .78rem; opacity: .75; }
  .stat-link:hover { opacity: 1; }
  .scorers { font-size: .85rem; color: #cfe6d6; margin-top: 9px; }
  .scorers .crest, .scorers .crest-fallback { width: 15px; height: 15px; vertical-align: -3px; font-size: .5rem; }
  .point { font-size: .9rem; color: #ffe9a8; margin-top: 7px; font-style: italic; }
  .highlight { display: flex; align-items: center; gap: 8px; margin-top: 9px; text-decoration: none;
    color: #9fd6ff; font-size: .85rem; font-weight: 600; }
  .highlight-thumb { width: 64px; height: 36px; object-fit: cover; border-radius: 6px; }
  .empty { color: #8fb39c; padding: 10px 2px; }
  details.spoiler { margin-top: 8px; }
  details.spoiler > summary { cursor: pointer; list-style: none; user-select: none;
    background: #ffffff12; border: 1px dashed #ffffff33; border-radius: 12px;
    padding: 14px 16px; font-weight: 700; color: #ffd27a; }
  details.spoiler > summary::-webkit-details-marker { display: none; }
  details.spoiler[open] > summary { border-style: solid; color: #b8e0c6; }
  footer { margin-top: 34px; font-size: .75rem; color: #5f7e6e; text-align: center; }
  footer code { color: #8fb39c; }
  .btn { font: inherit; font-size: .85rem; cursor: pointer; border-radius: 10px;
    border: 1px solid #ffffff2a; background: #ffffff14; color: #e8f0ea; padding: 6px 12px; }
  .btn.primary { background: #ffd24a; color: #1a1300; border-color: #ffd24a; font-weight: 700; }
  .btn.ghost { background: transparent; color: #9fc1ad; }
  .banner { border-radius: 12px; padding: 10px 14px; margin-bottom: 16px; font-size: .9rem; }
  .banner.ok { background: #1f7a4422; border: 1px solid #2fae6a55; color: #b8f0cd; }
  .banner.warn { background: #7a531f22; border: 1px solid #d9a34a55; color: #ffe1ad; }
  .favdlg { position: relative; border: 1px solid #ffffff22; border-radius: 16px; background: #0e1714; color: #e8f0ea;
    max-width: 460px; width: calc(100% - 32px); padding: 20px; }
  .favdlg::backdrop { background: #000a; }
  .favdlg-x { position: absolute; top: 10px; right: 12px; width: 30px; height: 30px;
    border: none; background: transparent; color: #9fc1ad; font-size: 1.15rem; line-height: 1;
    cursor: pointer; border-radius: 8px; }
  .favdlg-x:hover { background: #ffffff14; color: #e8f0ea; }
  .favdlg h3 { margin: 0 0 4px; padding-right: 28px; }
  .favdlg .hint { color: #8fb39c; font-size: .78rem; font-weight: 400; }
  .favdlg label { display: block; margin: 12px 0 0; font-size: .85rem; }
  .favdlg input, .favdlg select { width: 100%; margin-top: 4px; padding: 8px 10px;
    border-radius: 8px; border: 1px solid #ffffff26; background: #ffffff10; color: #e8f0ea; font: inherit; }
  .favdlg fieldset { border: 1px solid #ffffff1a; border-radius: 12px; margin: 14px 0 0; padding: 10px 12px; }
  .favdlg legend { color: #b8e0c6; font-size: .8rem; padding: 0 6px; }
  .favdlg .row { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }
  .favdlg .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .favdlg .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px; }
  .favdlg hr { border: none; border-top: 1px solid #ffffff1a; margin: 18px 0 12px; }
  .favdlg .login-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .favdlg .login-row input { flex: 1; min-width: 160px; width: auto; margin: 0; }
  @media (max-width: 420px) { .favdlg .row { grid-template-columns: 1fr; } }
</style>
</head>
<body>
  <div class="wrap">
    <header>
      <h1>⚽ Your Premier League Digest</h1>
      <div class="sub">☕ ${esc(digest.greeting)} · times in <strong>${esc(tzLabel)}</strong> (${esc(tz)})</div>
      <div class="acctbar">${accountControl(account)}</div>
    </header>

    ${banner(digest.loginNote, digest.favFlag || "")}

    <section>
      <h2>📅 Today — ${esc(today.heading)}</h2>
      ${todayBlock}
    </section>

    <section>
      <h2>➡️ Tomorrow — ${esc(tomorrow.heading)}</h2>
      ${tomorrowBlock}
    </section>

    <section>
      <h2>🌙 Yesterday — ${esc(yesterday.heading)}</h2>
      <details class="spoiler">
        <summary>RESULTS ▼ &nbsp;tap to reveal scores (${yesterday.matches.length})</summary>
        <div class="results-body">
          ${resultsBlock}
        </div>
      </details>
    </section>

    <footer>
      Sources — ${sourceNote}<br>
      Built on Fastly Compute · <code>?tz=America/New_York</code> to change timezone
    </footer>
  </div>

  ${favDialog(teams, account, favClubs, fav.players)}
  <script>
    var favDirty = false;
    var favForm = document.querySelector('#favdlg form[action="/favorites"]');
    if (favForm) {
      favForm.addEventListener('input', function(){ favDirty = true; });
      favForm.addEventListener('submit', function(){ favDirty = false; });
    }
    function favDlg(){ favDirty = false; document.getElementById('favdlg').showModal(); }
    function favClose(){
      if (favDirty && !confirm('You have unsaved changes — click "Save & Continue" to save them first.\\n\\nDismiss anyway?')) return;
      document.getElementById('favdlg').close();
    }
    // Route the native Esc-to-cancel through the same unsaved-changes guard.
    document.getElementById('favdlg').addEventListener('cancel', function(e){ e.preventDefault(); favClose(); });
    ${digest.loginNote === "notfound" ? "favDlg();" : ""}

    // Auto-refresh scores. Choice persists in localStorage; default off.
    // ponytail: reload() respects HTTP cache — anon pages (max-age=60) refresh at most
    // every 60s regardless of interval; logged-in pages are no-store so always fresh.
    (function(){
      var sel = document.getElementById('poll');
      if (!sel) return;
      var timer;
      sel.value = localStorage.getItem('pollSecs') || '0';
      function apply(){
        clearInterval(timer);
        var s = parseInt(sel.value, 10);
        if (s > 0) timer = setInterval(function(){ location.reload(); }, s * 1000);
      }
      sel.addEventListener('change', function(){ localStorage.setItem('pollSecs', sel.value); apply(); });
      apply();
    })();
  </script>
</body>
</html>`;
}
