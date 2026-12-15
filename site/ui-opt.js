/* Quick build (plain English) and Optimizer (full controls) views. Uses window.SD from index.html and window.OPT. */
(function () {
'use strict';
const $ = s => document.getElementById(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const f1 = v => v == null || isNaN(v) ? '' : Number(v).toFixed(1);
const money = v => '$' + Number(v).toLocaleString();
let S = null, P = [], sims = null, simsFor = '', last = null, gameNow = '';
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} } };

function players() {
  const D = SD.D(), g = SD.game(), sal = SD.SAL()[g] || {};
  return D.players.filter(p => p.game_id === g).map(p => {
    const e = sal[p.pos === 'DST' ? SD.norm(p.team) + 'dst' : SD.norm(p.player)];
    return { pid: p.pid, name: p.player, pos: p.pos, team: p.team, med: p.flex_median, ceil: p.flex_ceiling, mean: p.flex_mean,
      flex: e ? e.flex : null, cpt: e ? e.cpt : null, flexId: e ? e.flex_id : null, cptId: e ? e.cpt_id : null, status: e ? e.status : '' };
  });
}
async function loadSims(g) {
  if (simsFor === g) return sims;
  try {
    const j = await (await fetch('sims/' + g + '.json')).json();
    const b = atob(j.data), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    sims = { n: j.n, scale: j.scale, a: new Int16Array(u.buffer), row: Object.fromEntries(j.pids.map((p, i) => [p, i])) };
  } catch (_) { sims = null; }
  simsFor = g; return sims;
}
const key = () => 'sd-opt-' + SD.game();
function saveS() { store.set(key(), S); }

function onGame() {
  const g = SD.game(); if (g === gameNow) return; gameNow = g;
  P = players(); last = null;
  S = Object.assign(OPT.defaults(), store.get(key()) || {});
  const priced = P.filter(p => p.flex).length;
  const none = priced < 6;
  for (const id of ['q-none', 'a-none']) $(id).hidden = !none;
  for (const id of ['q-body', 'a-body']) $(id).hidden = none;
  renderAdv(); $('results').innerHTML = ''; $('q-said').innerHTML = '';
  loadSims(g);
}

// ---------------------------------------------------------------- results (shared)
function lineupRows(r) {
  const nm = p => esc(p.name) + (p.status && p.status !== 'None' ? ` <span class="st">${esc(p.status)}</span>` : '');
  return r.lineups.map((L, i) => `<tr><td>${i + 1}</td><td class="cp">${nm(L.c)} <span class="sub">${esc(L.c.pos)}</span></td>${L.F.slice().sort((a, b) => b.flex - a.flex).map(p => `<td>${nm(p)}</td>`).join('')}<td>${money(L.sal)}</td><td class="n">${f1(L.med)}</td><td>${f1(L.ceil)}</td><td class="ceil">${L.sim ? f1(L.sim.p90) : ''}</td></tr>`).join('');
}
function showResults(r) {
  last = r;
  const N = r.lineups.length;
  const exp = Object.entries(r.count || {}).map(([pid, c]) => ({ p: P.find(x => x.pid === pid), c, cp: r.lineups.filter(L => L.c.pid === pid).length })).filter(x => x.p).sort((a, b) => b.c - a.c);
  $('results').innerHTML = `<h2>Lineups</h2><p class="sub">${esc(r.msg)}</p>` + (N ? `
  <div class="ctl"><button class="plain" id="r-dk">Copy DK upload CSV</button><button class="plain" id="r-txt">Copy as text</button></div>
  <div class="scroll"><table class="lu"><thead><tr><th>#</th><th>Captain</th><th>Flex</th><th>Flex</th><th>Flex</th><th>Flex</th><th>Flex</th><th>Salary</th><th>Median</th><th>Ceiling</th><th>Sim 90th</th></tr></thead><tbody>${lineupRows(r)}</tbody></table></div>
  <h2>Exposure</h2><div class="expo">${exp.map(x => `<div class="er"><span>${esc(x.p.name)} <span class="sub">${esc(x.p.team)} ${esc(x.p.pos)}</span></span><span class="eb"><i style="width:${x.c / N * 100}%"></i><b style="width:${x.cp / N * 100}%"></b></span><span>${Math.round(x.c / N * 100)}%${x.cp ? ` <span class="sub">(${Math.round(x.cp / N * 100)}% CPT)</span>` : ''}</span></div>`).join('')}</div>
  <p class="sub">Dark bar is total exposure, red is the captain share. Sim 90th is the lineup's 90th-percentile score across the correlated game simulations, so it rewards lineups that win together.</p>` : '');
  if (!N) return;
  $('r-dk').onclick = () => copy($('r-dk'), dkCsv(r));
  $('r-txt').onclick = () => copy($('r-txt'), r.lineups.map((L, i) => `${i + 1}. CPT ${L.c.name} | ${L.F.map(p => p.name).join(', ')} | ${money(L.sal)} | med ${f1(L.med)}`).join('\n'));
  if (S) { const cnt = r.count; for (const tr of document.querySelectorAll('#a-pool tr[data-pid]')) { const c = tr.querySelector('.ex'); if (c) c.textContent = cnt[tr.dataset.pid] ? Math.round(cnt[tr.dataset.pid] / N * 100) + '%' : ''; } }
}
function dkCsv(r) {
  const id = (p, cpt) => (cpt ? p.cptId : p.flexId) || p.name;
  return ['CPT,FLEX,FLEX,FLEX,FLEX,FLEX'].concat(r.lineups.map(L => [id(L.c, true), ...L.F.map(p => id(p, false))].join(','))).join('\n');
}
async function copy(btn, txt) {
  const t = btn.textContent;
  try { await navigator.clipboard.writeText(txt); btn.textContent = 'Copied'; } catch (_) { btn.textContent = 'Copy blocked'; }
  setTimeout(() => btn.textContent = t, 1500);
}
async function run(settings, btn) {
  const pool = P.filter(p => p.flex);
  btn.disabled = true; const t = btn.textContent; btn.textContent = 'Building…';
  await loadSims(SD.game());
  await new Promise(r => setTimeout(r, 30));
  try { showResults(OPT.optimize(pool, settings, sims, Date.now() % 100000)); }
  catch (e) { $('results').innerHTML = `<p class="sub">Something went wrong: ${esc(e.message)}</p>`; }
  btn.disabled = false; btn.textContent = t;
  $('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------------------------------------------------------------- quick build
const EXAMPLES = g => [`20 lineups for a tournament`, `Cash game, 3 lineups, use all the salary`,
  `${g.home} stack with the QB at captain, no kickers`, `Mix it up, max 50% exposure, no ${g.away} DST`];
function renderQuickExamples() {
  const g = SD.D().games.find(x => x.game_id === SD.game());
  $('q-ex').innerHTML = EXAMPLES(g).map(e => `<button class="chip" type="button">${esc(e)}</button>`).join('');
}
function quick() {
  const g = SD.D().games.find(x => x.game_id === SD.game());
  const r = OPT.parsePrompt($('q-text').value, P.filter(p => p.flex), [g.away, g.home]);
  $('q-said').innerHTML = `<h3>What I understood</h3><ul>${(r.said.length ? r.said : ['Nothing specific, so default settings: 20 tournament lineups']).map(s => `<li>${esc(s)}</li>`).join('')}</ul>` +
    (r.miss.length ? `<p class="sub">Couldn't read: ${r.miss.map(m => '“' + esc(m) + '”').join(', ')}. Try the Optimizer tab for full control.</p>` : '') +
    `<button class="plain" id="q-tweak" type="button">Open these settings in the Optimizer</button>`;
  $('q-tweak').onclick = () => { S = r.S; saveS(); renderAdv(); SD.view('adv'); };
  run(r.S, $('q-go'));
}

// ---------------------------------------------------------------- optimizer (advanced)
const OBJ = [['sim', 'Simulated ceiling (tournaments)'], ['median', 'Median (cash games)'], ['ceiling', 'Sum of ceilings'], ['blend', 'Blend median and ceiling']];
function renderAdv() {
  if (!S) return;
  const teams = [...new Set(P.map(p => p.team))];
  $('a-set').innerHTML = `
  <label>Lineups<input id="o-n" type="number" min="1" max="150" value="${S.n}"></label>
  <label>Optimize for<select id="o-obj">${OBJ.map(([v, t]) => `<option value="${v}"${S.objective === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
  <label${S.objective === 'blend' ? '' : ' hidden'} id="o-bl-w">Ceiling weight %<input id="o-bl" type="number" min="0" max="100" value="${Math.round(S.blend * 100)}"></label>
  <label>Randomness %<input id="o-rnd" type="number" min="0" max="50" value="${S.randomness}"></label>
  <label>Min unique players<input id="o-uni" type="number" min="1" max="6" value="${S.minUnique}"></label>
  <label>Max exposure %<input id="o-exp" type="number" min="1" max="100" value="${Math.round(S.maxExpAll * 100)}"></label>
  <label>Min salary<input id="o-mins" type="number" min="0" max="50000" step="100" value="${S.minSal}"></label>
  <label>Max salary<input id="o-maxs" type="number" min="0" max="50000" step="100" value="${S.maxSal}"></label>
  <label>Max from one team<select id="o-mpt">${[3, 4, 5].map(k => `<option${S.maxPerTeam === k ? ' selected' : ''}>${k}</option>`).join('')}</select></label>
  <fieldset><legend>Captain can be</legend>${Object.keys(S.cptPos).map(k => `<label class="ck"><input type="checkbox" data-cpos="${k}"${S.cptPos[k] ? ' checked' : ''}>${k}</label>`).join('')}</fieldset>
  <fieldset><legend>Rules</legend>
   <label class="ck"><input type="checkbox" id="o-qbs"${S.qbStack ? ' checked' : ''}>Captain QB needs one of his pass catchers</label>
   <label class="ck"><input type="checkbox" id="o-dst"${S.noOppDst ? ' checked' : ''}>No defense against the captain</label>
  </fieldset>
  <fieldset class="wide"><legend>Team rules</legend>
   <div id="o-groups">${S.groups.map((g, i) => `<span class="chip">${esc(g.min != null ? 'At least ' + g.min : 'At most ' + g.max)} from ${esc(g.team)}${g.pos ? ' ' + esc(g.pos.join('/')) : ''} <button type="button" data-delg="${i}" aria-label="Remove rule">×</button></span>`).join('') || '<span class="sub">None</span>'}</div>
   <div class="row"><select id="g-kind"><option value="min">At least</option><option value="max">At most</option></select>
   <select id="g-k">${[1, 2, 3, 4, 5].map(k => `<option${k === 3 ? ' selected' : ''}>${k}</option>`).join('')}</select>
   <select id="g-team">${teams.map(t => `<option>${esc(t)}</option>`).join('')}</select>
   <select id="g-pos"><option value="">any position</option><option>QB</option><option>RB</option><option>WR</option><option value="WR,TE">WR/TE</option><option value="QB,WR,TE">QB/WR/TE</option><option>TE</option></select>
   <button class="plain" type="button" id="g-add">Add rule</button></div>
  </fieldset>`;
  $('a-pool').innerHTML = `<thead><tr><th>Player</th><th>Pos</th><th>Team</th><th>Flex $</th><th>CPT $</th><th>Median</th><th>Ceiling</th><th>My proj</th><th>Lock</th><th>Out</th><th>Min %</th><th>Max %</th><th>Exp</th></tr></thead><tbody>` +
    P.filter(p => p.flex).sort((a, b) => b.flex - a.flex).map(p => `<tr data-pid="${esc(p.pid)}"><td>${esc(p.name)}${p.status && p.status !== 'None' ? ` <span class="st">${esc(p.status)}</span>` : ''}</td><td>${esc(p.pos)}</td><td>${esc(p.team)}</td><td>${money(p.flex)}</td><td>${money(p.cpt)}</td><td class="n">${f1(p.med)}</td><td class="ceil">${f1(p.ceil)}</td>
    <td><input class="sm" data-f="proj" type="number" step="0.1" value="${S.proj[p.pid] ?? ''}" aria-label="Custom projection for ${esc(p.name)}"></td>
    <td><select data-f="lock" aria-label="Lock ${esc(p.name)}">${[['', '—'], ['any', 'Any'], ['cpt', 'CPT'], ['flex', 'FLEX']].map(([v, t]) => `<option value="${v}"${(S.locks[p.pid] || '') === v ? ' selected' : ''}>${t}</option>`).join('')}</select></td>
    <td><input type="checkbox" data-f="excl"${S.excl[p.pid] ? ' checked' : ''} aria-label="Exclude ${esc(p.name)}"></td>
    <td><input class="sm" data-f="min" type="number" min="0" max="100" value="${S.minExp[p.pid] != null ? Math.round(S.minExp[p.pid] * 100) : ''}" aria-label="Min exposure ${esc(p.name)}"></td>
    <td><input class="sm" data-f="max" type="number" min="0" max="100" value="${S.maxExp[p.pid] != null ? Math.round(S.maxExp[p.pid] * 100) : ''}" aria-label="Max exposure ${esc(p.name)}"></td><td class="ex"></td></tr>`).join('') + '</tbody>';
}
function readAdv(e) {
  const t = e.target, v = t.value;
  const num = (x, d) => x === '' || isNaN(+x) ? d : +x;
  const map = { 'o-n': () => S.n = Math.max(1, Math.min(150, num(v, 20))), 'o-obj': () => { S.objective = v; $('o-bl-w').hidden = v !== 'blend'; },
    'o-bl': () => S.blend = num(v, 50) / 100, 'o-rnd': () => S.randomness = num(v, 0), 'o-uni': () => S.minUnique = num(v, 1),
    'o-exp': () => S.maxExpAll = num(v, 100) / 100, 'o-mins': () => S.minSal = num(v, 0), 'o-maxs': () => S.maxSal = num(v, 50000),
    'o-mpt': () => S.maxPerTeam = +v, 'o-qbs': () => S.qbStack = t.checked, 'o-dst': () => S.noOppDst = t.checked };
  if (map[t.id]) map[t.id]();
  else if (t.dataset.cpos) S.cptPos[t.dataset.cpos] = t.checked;
  else if (t.dataset.f) {
    const pid = t.closest('tr').dataset.pid, f = t.dataset.f;
    const set = (o, val) => { if (val === '' || val == null || val === false) delete o[pid]; else o[pid] = val; };
    if (f === 'proj') set(S.proj, v === '' ? '' : +v);
    if (f === 'lock') { if (v === 'cpt') for (const k in S.locks) if (S.locks[k] === 'cpt') delete S.locks[k]; set(S.locks, v); if (v === 'cpt') renderAdv(); }
    if (f === 'excl') set(S.excl, t.checked);
    if (f === 'min') set(S.minExp, v === '' ? '' : num(v, 0) / 100);
    if (f === 'max') set(S.maxExp, v === '' ? '' : num(v, 100) / 100);
  }
  saveS();
}

function init() {
  $('a-set').addEventListener('change', readAdv); $('a-pool').addEventListener('change', readAdv);
  $('a-set').addEventListener('click', e => {
    const d = e.target.closest('[data-delg]');
    if (d) { S.groups.splice(+d.dataset.delg, 1); saveS(); renderAdv(); }
    if (e.target.id === 'g-add') {
      const k = +$('g-k').value, kind = $('g-kind').value, pos = $('g-pos').value;
      S.groups.push({ team: $('g-team').value, [kind]: k, ...(pos ? { pos: pos.split(',') } : {}) }); saveS(); renderAdv();
    }
  });
  $('a-go').onclick = () => run(S, $('a-go'));
  $('a-reset').onclick = () => { S = OPT.defaults(); saveS(); renderAdv(); $('results').innerHTML = ''; };
  $('q-go').onclick = quick;
  $('q-ex').onclick = e => { const b = e.target.closest('.chip'); if (b) { $('q-text').value = b.textContent; quick(); } };
  $('q-text').onkeydown = e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) quick(); };
}
window.OPTUI = { init, onGame: () => { onGame(); renderQuickExamples(); }, refresh: () => { gameNow = ''; onGame(); renderQuickExamples(); } };
})();
