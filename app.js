'use strict';

/* =========================================================
   Lift Log — workout logging + analytics. All data is stored
   on this device (localStorage). Back it up from Settings.
   ========================================================= */

const KEY = 'liftlog.v1'; // storage key stays the same; data format is versioned inside
const VERSION = 2;
const GROUPS = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Quads', 'Hamstrings', 'Glutes', 'Calves', 'Core']; // muscle groups
const CARDIO = 'Cardio';
const APP_VERSION = 'v13'; // keep in step with CACHE in sw.js
const ALL_GROUPS = [...GROUPS, CARDIO]; // the buttons at the top of a workout
const LIBRARY = {
  Chest: ['Bench Press', 'Incline Bench Press', 'Decline Bench Press', 'Dumbbell Bench Press', 'Incline Dumbbell Press',
    'Smith Machine Bench Press', 'Machine Chest Press', 'Dumbbell Fly', 'Cable Fly', 'Pec Deck', 'Chest Dip', 'Push-up'],
  Back: ['Deadlift', 'Rack Pull', 'Barbell Row', 'Pendlay Row', 'Dumbbell Row', 'T-Bar Row', 'Chest-Supported Row',
    'Seated Cable Row', 'Machine Row', 'Pull-up', 'Chin-up', 'Lat Pulldown', 'Close-Grip Lat Pulldown',
    'Straight-Arm Pulldown', 'Back Extension', 'Shrug'],
  Shoulders: ['Overhead Press', 'Push Press', 'Dumbbell Shoulder Press', 'Arnold Press', 'Machine Shoulder Press',
    'Landmine Press', 'Lateral Raise', 'Cable Lateral Raise', 'Front Raise', 'Rear Delt Fly', 'Reverse Pec Deck',
    'Face Pull', 'Upright Row'],
  Biceps: ['Barbell Curl', 'EZ-Bar Curl', 'Dumbbell Curl', 'Hammer Curl', 'Incline Dumbbell Curl', 'Preacher Curl',
    'Cable Curl', 'Concentration Curl'],
  Triceps: ['Tricep Pushdown', 'Rope Pushdown', 'Overhead Cable Extension', 'Dumbbell Overhead Extension',
    'Skull Crusher', 'Close-Grip Bench Press', 'Tricep Dip', 'Tricep Kickback'],
  Quads: ['Squat', 'Front Squat', 'Hack Squat', 'Smith Machine Squat', 'Goblet Squat', 'Leg Press', 'Leg Extension',
    'Bulgarian Split Squat', 'Walking Lunge', 'Step-up'],
  Hamstrings: ['Romanian Deadlift', 'Stiff-Leg Deadlift', 'Leg Curl', 'Seated Leg Curl', 'Good Morning', 'Nordic Curl'],
  Glutes: ['Hip Thrust', 'Glute Bridge', 'Sumo Deadlift', 'Cable Kickback', 'Hip Abduction Machine'],
  Calves: ['Calf Raise', 'Seated Calf Raise', 'Leg Press Calf Raise'],
  Core: ['Cable Crunch', 'Weighted Crunch', 'Decline Sit-up', 'Hanging Leg Raise', 'Ab Wheel', 'Russian Twist', 'Pallof Press'],
  Cardio: ['Treadmill', 'Cross-Trainer', 'Stair Stepper', 'Stationary Bike', 'Airdyne', 'Ski-Erg', 'Rower'],
};
const LIBRARY_GROUP = new Map(Object.entries(LIBRARY).flatMap(([g, names]) => names.map((n) => [n.toLowerCase(), g])));

/* ---------- storage ---------- */

function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

function freshState() {
  return {
    version: VERSION,
    exercises: Object.entries(LIBRARY).flatMap(([group, names]) => names.map((name) => ({ id: uid(), name, group }))),
    workouts: [],
    active: null,
    lastBackup: null,
  };
}

// Upgrade older saved data (v1 had 6 broad groups) to the current format.
function migrate(s) {
  if (s.version === 1) {
    const legs = ['Quads', 'Hamstrings', 'Glutes', 'Calves'];
    const arms = ['Biceps', 'Triceps'];
    for (const e of s.exercises) {
      const known = LIBRARY_GROUP.get(e.name.toLowerCase());
      if (known) e.group = known;
      else if (e.group === 'Legs') e.group = 'Quads';
      else if (e.group === 'Arms') e.group = 'Biceps';
    }
    const groupOf = new Map(s.exercises.map((e) => [e.id, e.group]));
    for (const w of [...s.workouts, s.active].filter(Boolean)) {
      if (!w.groups || !w.groups.length) continue;
      const used = new Set(w.entries.map((en) => groupOf.get(en.exerciseId)));
      const out = new Set(w.groups.filter((g) => g !== 'Legs' && g !== 'Arms'));
      for (const [old, fine] of [['Legs', legs], ['Arms', arms]]) {
        if (!w.groups.includes(old)) continue;
        const hit = fine.filter((g) => used.has(g));
        (hit.length ? hit : old === 'Legs' ? ['Quads'] : arms).forEach((g) => out.add(g));
      }
      w.groups = GROUPS.filter((g) => out.has(g));
    }
    s.version = 2;
  }
  // Add any built-in exercises that aren't in the library yet.
  const have = new Set(s.exercises.map((e) => e.name.toLowerCase()));
  for (const [group, names] of Object.entries(LIBRARY)) {
    for (const name of names) if (!have.has(name.toLowerCase())) s.exercises.push({ id: uid(), name, group });
  }
  return s;
}

function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && (s.version === 1 || s.version === 2) && Array.isArray(s.workouts)) return migrate(s);
  } catch (e) { /* fall through */ }
  return freshState();
}

let state = loadState();

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch (e) { toast('⚠️ Could not save — export a backup now'); }
}

/* ---------- theme: auto (follow phone) / light / dark ---------- */

const THEMES = ['auto', 'light', 'dark'];
const darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

function applyTheme() {
  const t = state.theme || 'auto';
  const root = document.documentElement;
  if (t === 'auto') delete root.dataset.theme; else root.dataset.theme = t;
  const meta = document.getElementById('theme-color');
  if (meta) meta.content = getComputedStyle(root).getPropertyValue('--bg').trim() || '#faf9f5';
}
if (darkQuery && darkQuery.addEventListener) darkQuery.addEventListener('change', applyTheme);

// Ask iOS/Chrome not to evict our data.
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

/* ---------- helpers ---------- */

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const exById = (id) => state.exercises.find((e) => e.id === id) || { id, name: 'Unknown exercise', group: 'Other' };
const nf = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 1 });
const fmtNum = (n) => nf.format(n);
const fmtKg = (n) => `${fmtNum(Math.round(n))} kg`;
const fmtAxis = (n) => (n >= 1000 ? `${nf.format(n / 1000)}t` : nf.format(n));
const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtDay = (d) => d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
const fmtSet = (s) => `${fmtNum(s.kg || 0)}×${s.reps}`;
const DAY = 86400000;

function dateInputValue(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function weekStart(d) { // Monday 00:00 local
  const x = startOfDay(d);
  const dow = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - dow);
  return x;
}
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }

const doneSets = (en) => en.sets.filter((s) => s.reps > 0);
const workoutVolume = (w) => w.entries.reduce((t, en) => t + doneSets(en).reduce((a, s) => a + (s.kg || 0) * s.reps, 0), 0);
const workoutSets = (w) => w.entries.reduce((t, en) => t + doneSets(en).length, 0);

/* ---------- cardio: time + distance (km) or calories (kcal) ---------- */

const isCardioEx = (id) => exById(id).group === CARDIO;
// A cardio entry counts once it has a time; a weights entry once it has a set with reps.
const entryDone = (en) => (en.cardio ? en.cardio.sec > 0 : doneSets(en).length > 0);
const cardioEntries = (w) => w.entries.filter((en) => en.cardio && en.cardio.sec > 0);
function cardioTotals(workouts) {
  const t = { sec: 0, km: 0, kcal: 0 };
  for (const w of workouts) for (const en of cardioEntries(w)) {
    t.sec += en.cardio.sec;
    if (en.cardio.value > 0) t[en.cardio.metric] += en.cardio.value;
  }
  return t;
}
function fmtDur(sec) {
  sec = Math.round(sec || 0);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
const fmtMins = (sec) => `${fmtNum(Math.round(sec / 60))} min`;
// Rowing and ski machines show pace per 500 m; everything else per km.
const per500 = (id) => /rower|ski-erg/i.test(exById(id).name);
function cardioDerived(en) {
  const c = en.cardio;
  if (!c || !(c.sec > 0) || !(c.value > 0)) return '';
  if (c.metric === 'kcal') return `${fmtNum(c.value / (c.sec / 60))} kcal/min`;
  const pace = per500(en.exerciseId) ? `${fmtDur(c.sec / (c.value * 2))} /500m` : `${fmtDur(c.sec / c.value)} /km`;
  return `${pace} · ${fmtNum(c.value / (c.sec / 3600))} km/h`;
}
const fmtCardio = (c) => `${fmtDur(c.sec)}${c.value > 0 ? ` · ${fmtNum(c.value)} ${c.metric}` : ''}`;

function sortWorkouts() { state.workouts.sort((a, b) => new Date(b.start) - new Date(a.start)); }

function cleanWorkout(w) {
  w.entries.forEach((en) => { en.sets = doneSets(en).map((s) => ({ kg: s.kg || 0, reps: s.reps })); });
  w.entries = w.entries.filter(entryDone);
  return w.entries.length > 0;
}

// Most recent earlier workout containing this exercise.
function lastTime(exerciseId, w) {
  const before = new Date(w.start);
  for (const p of state.workouts) { // sorted newest first
    if (p.id === w.id || new Date(p.start) >= before) continue;
    const en = p.entries.find((e) => e.exerciseId === exerciseId);
    if (en && entryDone(en)) return { date: p.start, sets: en.sets, cardio: en.cardio };
  }
  return null;
}

/* ---------- personal records ---------- */

// Estimated 1-rep max (Epley formula), rounded to 0.1 kg.
const e1rm = (s) => (s.reps > 0 && s.kg > 0 ? Math.round((s.reps === 1 ? s.kg : s.kg * (1 + s.reps / 30)) * 10) / 10 : 0);
const setsVolume = (sets) => sets.reduce((a, s) => a + (s.kg || 0) * s.reps, 0);

// Best weight / e1RM / session volume / most reps at each weight, for an exercise across workouts before `w`. null = never done.
function priorBests(exerciseId, w) {
  const before = new Date(w.start);
  let b = null;
  for (const p of state.workouts) {
    if (p.id === w.id || new Date(p.start) >= before) continue;
    for (const en of p.entries) {
      if (en.exerciseId !== exerciseId) continue;
      const sets = doneSets(en);
      if (!sets.length) continue;
      b = b || { kg: 0, e1rm: 0, vol: 0, repsAt: {} };
      for (const s of sets) {
        b.kg = Math.max(b.kg, s.kg || 0); b.e1rm = Math.max(b.e1rm, e1rm(s));
        if (s.kg > 0) b.repsAt[s.kg] = Math.max(b.repsAt[s.kg] || 0, s.reps);
      }
      b.vol = Math.max(b.vol, setsVolume(sets));
    }
  }
  return b;
}

// PRs hit by one exercise entry. First time doing an exercise doesn't count as a PR.
function entryPRs(en, w) {
  const out = { sets: {}, list: [] };
  const prior = priorBests(en.exerciseId, w);
  if (!prior) return out;
  const sets = en.sets.map((s, i) => ({ s, i })).filter(({ s }) => s.reps > 0 && s.kg > 0);
  if (!sets.length) return out;
  const top = (f) => sets.reduce((a, b) => (f(b.s) > f(a.s) ? b : a));
  const mark = (i, type) => { (out.sets[i] = out.sets[i] || []).push(type); };
  const hk = top((s) => s.kg);
  if (hk.s.kg > prior.kg) { mark(hk.i, 'weight'); out.list.push({ type: 'Weight', value: `${fmtNum(hk.s.kg)} kg`, prev: `${fmtNum(prior.kg)} kg` }); }
  const he = top(e1rm);
  if (e1rm(he.s) > prior.e1rm) { mark(he.i, '1rm'); out.list.push({ type: 'Est. 1RM', value: `${fmtNum(e1rm(he.s))} kg`, prev: `${fmtNum(prior.e1rm)} kg` }); }
  // Reps: beating your most reps at a weight you've lifted before. Every such set gets a ★; the list names the heaviest.
  const repHits = sets.filter(({ s }) => prior.repsAt[s.kg] && s.reps > prior.repsAt[s.kg]);
  repHits.forEach(({ i }) => mark(i, 'reps'));
  if (repHits.length) {
    const { s } = repHits.reduce((a, b) => (b.s.kg > a.s.kg || (b.s.kg === a.s.kg && b.s.reps > a.s.reps) ? b : a));
    out.list.push({ type: 'Reps', value: `${s.reps} × ${fmtNum(s.kg)} kg`, prev: `${prior.repsAt[s.kg]} reps` });
  }
  const vol = setsVolume(sets.map(({ s }) => s));
  if (vol > prior.vol) out.list.push({ type: 'Volume', value: fmtKg(vol), prev: fmtKg(prior.vol) });
  return out;
}
// Records to beat in the open exercise: heaviest weight, most reps at the weight you're on, best session volume.
function recordsLine(en, w) {
  const prior = priorBests(en.exerciseId, w);
  if (!prior) return '';
  const kgNow = (en.sets.filter((s) => s.kg > 0).pop() || {}).kg; // the latest set's weight
  const last = lastTime(en.exerciseId, w);
  const kg = kgNow || (last ? Math.max(0, ...last.sets.map((s) => s.kg || 0)) : 0);
  const parts = [`heaviest ${fmtNum(prior.kg)} kg`];
  if (kg && prior.repsAt[kg]) parts.push(`most reps at ${fmtNum(kg)} kg: ${prior.repsAt[kg]}`);
  else if (kg) parts.push(`first time at ${fmtNum(kg)} kg`);
  parts.push(`best volume ${fmtKg(prior.vol)}`);
  return `Records: ${parts.map(keepTogether).join(' · ')}`;
}
const workoutPRCount = (w) => w.entries.reduce((t, en) => t + entryPRs(en, w).list.length, 0);
// Non-breaking spaces, so a line only wraps between records, never inside "80 kg".
const keepTogether = (t) => t.replace(/ /g, '\u00a0');
const prLine = (pr) => (pr.list.length ? `★ new PR · ${pr.list.map((p) => keepTogether(`${p.type} ${p.value}`)).join(' · ')}` : '');
const setNum = (si, pr) => `${si + 1}${pr.sets[si] ? '<i class="pr" title="Personal record">★</i>' : ''}`;

// Update the ★ badges in one exercise card without re-rendering (keeps the keyboard open).
function refreshPRs(w, ei) {
  const card = document.getElementById(`entry-${ei}`);
  if (!card) return;
  const pr = entryPRs(w.entries[ei], w);
  card.querySelectorAll('.set-row .n[data-si]').forEach((n) => { n.innerHTML = setNum(+n.dataset.si, pr); });
  const line = card.querySelector('.pr-line');
  if (line) line.textContent = prLine(pr);
  const rec = card.querySelector('.records');
  if (rec) rec.textContent = recordsLine(w.entries[ei], w);
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
}

/* ---------- view state ---------- */

const view = { tab: 'log', detailId: null, statsEx: null, newEx: null, sub: null, editEx: null, exDraft: null, summaryId: null, ranges: {}, pickOpen: false, pickGroup: null, openEn: null, menuEn: null, swapEn: null, swapGroup: null };

function editing() {
  if (view.tab === 'history' && view.detailId) return state.workouts.find((w) => w.id === view.detailId) || null;
  return state.active;
}

function render() {
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.view === view.tab));
  let body, path = view.tab;
  const summaryW = view.summaryId && state.workouts.find((w) => w.id === view.summaryId);
  if (summaryW) { body = renderSummary(summaryW); path = `${view.tab}/summary`; }
  else if (view.tab === 'log') { body = state.active ? renderEditor(state.active, true) : renderHome(); if (state.active) path = 'log/active'; }
  else if (view.tab === 'history') {
    const w = view.detailId && editing();
    body = w ? renderEditor(w, false) : renderHistory();
    if (w) path = `history/${dateInputValue(w.start)}`;
  }
  else if (view.tab === 'stats') body = renderStats();
  else if (view.sub === 'library') { body = view.editEx ? renderExerciseEdit() : renderLibrary(); path = 'settings/library'; }
  else body = renderSettings();
  $('#app').innerHTML = `
    <header class="top">
      <span class="brand">✻ lift-log</span>
      <span class="path">~/${esc(path)}</span>
      <button class="theme-btn" data-act="theme" aria-label="Theme: ${state.theme || 'auto'}. Tap to change">◐ ${state.theme || 'auto'}</button>
    </header>` + body;
}

/* ---------- Log: home ---------- */

function renderHome() {
  const now = new Date();
  const ws = weekStart(now);
  const thisWeek = state.workouts.filter((w) => new Date(w.start) >= ws);
  const vol = thisWeek.reduce((t, w) => t + workoutVolume(w), 0);
  const recent = state.workouts.slice(0, 3);
  const needsBackup = state.workouts.length > 0 &&
    (!state.lastBackup || now - new Date(state.lastBackup) > 14 * DAY);

  const hour = now.getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const streak = weekStreak();
  return `
    <section class="welcome">
      <div class="welcome-title"><span class="brand">✻</span> Welcome back</div>
      <div class="welcome-sub">${greeting} · ${now.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
      <div class="welcome-lines">
        <div><span class="k">this week</span> <b>${thisWeek.length}</b> workout${thisWeek.length === 1 ? '' : 's'} · <b>${fmtAxis(Math.round(vol))}</b> kg</div>
        <div><span class="k">streak</span> <b>${streak}</b> week${streak === 1 ? '' : 's'}</div>
        ${cardioTotals(thisWeek).sec ? `<div><span class="k">cardio</span> <b>${fmtMins(cardioTotals(thisWeek).sec)}</b> this week</div>` : ''}
      </div>
      <div class="welcome-cal">${heatmap(20)}</div>
    </section>
    ${needsBackup ? `<div class="banner">Your data only lives on this phone. <button class="link" data-act="nav" data-view="settings" style="padding:0">Export a backup</button></div>` : ''}
    <button class="btn primary big" data-act="start">&gt; start workout</button>
    ${recent.length ? `<h2>Recent</h2>${recent.map(historyItem).join('')}` : `<p class="empty">No workouts yet. Hit Start and add your first exercise.</p>`}
  `;
}

/* ---------- Workout editor (active or past) ---------- */

function renderEditor(w, isActive) {
  const entries = w.entries.map((en, ei) => {
    const ex = exById(en.exerciseId);
    const last = lastTime(en.exerciseId, w);
    if (en.cardio) return cardioCard(en, ei, ex, last);
    const pr = entryPRs(en, w);
    const rows = en.sets.map((s, si) => {
      const hint = last && last.sets[si];
      return `
        <div class="set-row">
          <span class="n" data-si="${si}">${setNum(si, pr)}</span>
          <input data-f="kg" data-ei="${ei}" data-si="${si}" inputmode="decimal" enterkeyhint="next" aria-label="Set ${si + 1} kg"
            value="${s.kg ?? ''}" placeholder="${hint ? esc(hint.kg) : 'kg'}">
          <input data-f="reps" data-ei="${ei}" data-si="${si}" inputmode="numeric" pattern="[0-9]*" enterkeyhint="done" aria-label="Set ${si + 1} reps"
            value="${s.reps ?? ''}" placeholder="${hint ? esc(hint.reps) : 'reps'}">
          <button class="icon-btn" data-act="del-set" data-ei="${ei}" data-si="${si}" aria-label="Delete set ${si + 1}">×</button>
        </div>`;
    }).join('');
    return `
      <div class="card ${en === view.openEn ? 'open' : 'collapsed'}" id="entry-${ei}" data-ei="${ei}">
        <div class="entry-head" data-act="toggle-entry" data-ei="${ei}" aria-expanded="${en === view.openEn}">
          <h3>${esc(ex.name)}</h3>
          ${en === view.openEn ? `<button class="icon-btn" data-act="entry-menu" data-ei="${ei}" aria-label="Change or remove ${esc(ex.name)}" aria-expanded="${view.menuEn === en}">⋯</button>` : `<span class="entry-sum">${entrySummary(en)}</span>`}
        </div>
        ${entryMenu(en, ei, ex, w)}
        <div class="last">${last ? `Last time (${fmtDay(new Date(last.date))}): ${last.sets.map(fmtSet).join(' · ')}` : 'First time logging this'}</div>
        <div class="last records">${recordsLine(en, w)}</div>
        <div class="pr-line">${prLine(pr)}</div>
        ${en.sets.length ? `<div class="set-row head"><span>Set</span><span style="text-align:center">kg</span><span style="text-align:center">Reps</span><span></span></div>` : ''}
        ${rows}
        <button class="btn add-set" data-act="add-set" data-ei="${ei}">+ add set</button>
      </div>`;
  }).join('');

  const groups = w.groups || [];
  const groupButtons = ALL_GROUPS.map((g) => `<button class="chip ${groups.includes(g) ? 'on' : ''}" data-act="toggle-group" data-group="${g}" aria-pressed="${groups.includes(g)}">${g}</button>`).join('');

  return `
    <div class="wk-head">
      ${isActive ? '<h1>Workout</h1>' : '<span><button class="link" data-act="close-detail">‹ done</button> <button class="link" data-act="view-summary" style="margin-left:12px">summary</button></span>'}
      <input type="date" data-act-change="set-date" value="${dateInputValue(w.start)}" aria-label="Workout date">
    </div>
    <div class="groups-box">
      <div class="label">muscle groups today${groups.length ? '' : ' · tap to filter exercises'}</div>
      <div class="chips">${groupButtons}</div>
    </div>
    ${entries ? `${w.entries.length > 1 ? '<div class="label">tap an exercise to open it · hold to drag it</div>' : '<div class="label">tap an exercise to open it</div>'}<div class="entries">${entries}</div>` : '<p class="muted">Pick an exercise from the picker below.</p>'}
    ${view.newEx ? renderNewExercise() : exerciseDropdown(groups)}
    <h2>Notes</h2>
    <textarea data-notes placeholder="How did it feel? Anything to remember next time?">${esc(w.notes || '')}</textarea>
    <div style="margin-top:20px">
      ${isActive
        ? `<button class="btn primary big" data-act="finish">Finish workout</button>
           <button class="btn danger" data-act="discard">Discard workout</button>`
        : `<button class="btn danger" data-act="delete-workout">Delete this workout</button>`}
    </div>
  `;
}

// Cardio entry: time (min + sec) and one total — distance (km) or calories (kcal).
function cardioCard(en, ei, ex, last) {
  const c = en.cardio;
  const lc = last && last.cardio && last.cardio.metric === c.metric ? last.cardio : null;
  const lm = last && last.cardio ? Math.floor(last.cardio.sec / 60) : null;
  const ls = last && last.cardio ? last.cardio.sec % 60 : null;
  const curM = c.sec != null ? Math.floor(c.sec / 60) : '';
  const curS = c.sec != null && c.sec % 60 ? c.sec % 60 : '';
  return `
    <div class="card ${en === view.openEn ? 'open' : 'collapsed'}" id="entry-${ei}" data-ei="${ei}">
      <div class="entry-head" data-act="toggle-entry" data-ei="${ei}" aria-expanded="${en === view.openEn}">
        <h3>${esc(ex.name)}</h3>
        ${en === view.openEn ? `<button class="icon-btn" data-act="entry-menu" data-ei="${ei}" aria-label="Change or remove ${esc(ex.name)}" aria-expanded="${view.menuEn === en}">⋯</button>` : `<span class="entry-sum">${entrySummary(en)}</span>`}
      </div>
      ${entryMenu(en, ei, ex, w)}
      <div class="last">${last && last.cardio ? `Last time (${fmtDay(new Date(last.date))}): ${fmtCardio(last.cardio)}` : 'First time logging this'}</div>
      <div class="cardio-row head"><span>min</span><span>sec</span><span>${c.metric === 'km' ? 'distance' : 'calories'}</span><span></span></div>
      <div class="cardio-row">
        <input data-c="min" data-ei="${ei}" inputmode="numeric" pattern="[0-9]*" aria-label="Minutes" value="${curM}" placeholder="${lm ?? 'min'}">
        <input data-c="sec" data-ei="${ei}" inputmode="numeric" pattern="[0-9]*" aria-label="Seconds" value="${curS}" placeholder="${ls ?? 'sec'}">
        <input data-c="value" data-ei="${ei}" inputmode="decimal" aria-label="${c.metric === 'km' ? 'Distance in km' : 'Calories'}" value="${c.value ?? ''}" placeholder="${lc ? lc.value : c.metric}">
        <button class="unit-btn" data-act="cardio-metric" data-ei="${ei}" aria-label="Switch between km and kcal">
          <span class="${c.metric === 'km' ? 'on' : ''}">km</span><span class="${c.metric === 'kcal' ? 'on' : ''}">kcal</span>
        </button>
      </div>
      <div class="cardio-derived">${cardioDerived(en)}</div>
    </div>`;
}

// Exercise picker, limited to the muscle groups switched on (all groups if none are).
// Each group folds open on tap; opening one closes the others so the list stays short.
// The folding group rows used by both pickers (add and change).
function pickerSections(groups, openG, groupAct, exAct, currentId) {
  return groups.map(({ g, list }) => {
    const open = g === openG;
    return `
      <button class="pick-group ${open ? 'on' : ''}" data-act="${groupAct}" data-group="${g}" aria-expanded="${open}">
        <span>${g}</span><span class="pick-n">${list.length}</span>
      </button>
      ${open ? `<div class="pick-list">${list.map((e) => `<button class="pick-ex ${e.id === currentId ? 'current' : ''}" data-act="${exAct}" data-id="${e.id}">${esc(e.name)}</button>`).join('')}</div>` : ''}`;
  }).join('');
}

const groupLists = (gs) => gs
  .map((g) => ({ g, list: state.exercises.filter((e) => e.group === g && !e.archived).sort((a, b) => a.name.localeCompare(b.name)) }))
  .filter((x) => x.list.length);

// Under ⋯ on an open exercise: change it to a different exercise (sets are kept), or remove it.
function entryMenu(en, ei, ex, w) {
  if (view.menuEn !== en) return '';
  if (view.swapEn !== en) return `
    <div class="entry-menu">
      <button class="btn" data-act="swap-start" data-ei="${ei}">change exercise</button>
      <button class="btn danger" data-act="remove-entry" data-ei="${ei}">remove</button>
    </div>`;
  // Same kind only (lifts ↔ lifts, cardio ↔ cardio): the groups switched on for today, plus this exercise's own group.
  const sel = w.groups || [];
  const gs = en.cardio ? [CARDIO] : GROUPS.filter((g) => !sel.length || sel.includes(g) || g === ex.group || !sel.some((x) => GROUPS.includes(x)));
  return `
    <div class="picker swap">
      <div class="label">change ${esc(ex.name)} to…</div>
      ${pickerSections(groupLists(gs), gs.length === 1 ? gs[0] : view.swapGroup, 'swap-group', 'swap-ex', ex.id)}
      <button class="btn" data-act="swap-cancel">cancel</button>
    </div>`;
}

function exerciseDropdown(selected) {
  const groups = (selected.length ? ALL_GROUPS.filter((g) => selected.includes(g)) : ALL_GROUPS)
    .map((g) => ({ g, list: state.exercises.filter((e) => e.group === g && !e.archived).sort((a, b) => a.name.localeCompare(b.name)) }))
    .filter((x) => x.list.length);
  if (!view.pickOpen) return `<button class="btn ex-select" data-act="pick-toggle">+ add exercise ▾</button>`;
  const sections = pickerSections(groups, groups.length === 1 ? groups[0].g : view.pickGroup, 'pick-group', 'pick-ex');
  return `
    <div class="card picker">
      <button class="btn ex-select" data-act="pick-toggle">+ add exercise ▴</button>
      ${sections}
      <button class="pick-group pick-new" data-act="pick-ex" data-id="__new"><span>+ New exercise…</span></button>
    </div>`;
}

function renderNewExercise() {
  const n = view.newEx;
  return `
    <div class="card new-ex">
      <div class="label">new exercise</div>
      <input data-newex value="${esc(n.name)}" placeholder="Exercise name" autocomplete="off" enterkeyhint="done">
      <div class="chips">${ALL_GROUPS.map((g) => `<button class="chip ${n.group === g ? 'on' : ''}" data-act="newex-group" data-group="${g}">${g}</button>`).join('')}</div>
      <div class="row">
        <button class="btn" data-act="newex-cancel">cancel</button>
        <button class="btn primary" data-act="newex-save">add</button>
      </div>
    </div>`;
}

// Shown on a closed exercise: how much is logged so far.
function entrySummary(en) {
  if (en.cardio) return en.cardio.sec ? fmtCardio(en.cardio) : '';
  const n = doneSets(en).length;
  return n ? `${n} set${n === 1 ? '' : 's'}` : '';
}

function addEntry(exerciseId) {
  const w = editing();
  if (!w) return;
  if (isCardioEx(exerciseId)) {
    // Start with whichever measure (km or kcal) was used last time on this machine.
    const last = lastTime(exerciseId, w);
    w.entries.push({ exerciseId, sets: [], cardio: { sec: null, metric: last && last.cardio ? last.cardio.metric : 'km', value: null } });
  } else {
    w.entries.push({ exerciseId, sets: [{ kg: null, reps: null }] });
  }
  view.openEn = w.entries[w.entries.length - 1];
  save(); render();
  const el = document.getElementById(`entry-${w.entries.length - 1}`);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

/* ---------- History ---------- */

// Groups the user tapped, or (for older workouts) the groups of the exercises done.
function workoutGroups(w) {
  if (w.groups && w.groups.length) return w.groups;
  return ALL_GROUPS.filter((g) => w.entries.some((en) => exById(en.exerciseId).group === g));
}

function historyItem(w) {
  const names = w.entries.map((en) => exById(en.exerciseId).name);
  const mins = w.end ? Math.round((new Date(w.end) - new Date(w.start)) / 60000) : null;
  const meta = [];
  if (workoutSets(w)) meta.push(`${workoutSets(w)} set${workoutSets(w) === 1 ? '' : 's'}`, fmtKg(workoutVolume(w)));
  const ct = cardioTotals([w]);
  if (ct.sec) meta.push(`cardio ${fmtDur(ct.sec)}${ct.km ? ` · ${fmtNum(ct.km)} km` : ''}${ct.kcal ? ` · ${fmtNum(ct.kcal)} kcal` : ''}`);
  if (mins && mins > 0 && mins < 600) meta.push(`${mins} min`);
  const prs = workoutPRCount(w);
  if (prs) meta.push(`<span class="accent">★ ${prs} PR${prs === 1 ? '' : 's'}</span>`);
  return `
    <button class="list-item" data-act="open-workout" data-id="${w.id}">
      <div class="t">${fmtDate(w.start)}${workoutGroups(w).length ? ` <span class="muted small">· ${workoutGroups(w).join(' / ')}</span>` : ''}</div>
      <div class="s">${esc(names.join(', '))}</div>
      <div class="s">${meta.join(' · ')}</div>
    </button>`;
}

/* ---------- Workout summary (shown after Finish) ---------- */

const pctChange = (now, before) => {
  if (!before) return '';
  const p = Math.round(((now - before) / before) * 100);
  return p === 0 ? '<span class="muted">= same</span>' : `<span class="${p > 0 ? 'up' : 'down'}">${p > 0 ? '▲' : '▼'} ${Math.abs(p)}%</span>`;
};

function renderSummary(w) {
  const mins = w.end ? Math.round((new Date(w.end) - new Date(w.start)) / 60000) : 0;
  const groups = workoutGroups(w);
  const before = new Date(w.start);
  // Compare against the last earlier session that hit at least one of the same muscle groups.
  const prev = state.workouts.find((p) => p.id !== w.id && new Date(p.start) < before && workoutGroups(p).some((g) => groups.includes(g)));
  const vol = workoutVolume(w);
  const prs = w.entries.map((en) => ({ en, pr: entryPRs(en, w) })).filter((x) => x.pr.list.length);
  const prTotal = prs.reduce((t, x) => t + x.pr.list.length, 0);

  const prRows = prs.map(({ en, pr }) => pr.list.map((p) => `
    <div class="sum-row"><span>★ ${esc(exById(en.exerciseId).name)} <span class="muted">· ${p.type}</span></span><span><b>${p.value}</b> <span class="muted small">was ${p.prev}</span></span></div>`).join('')).join('');

  const ct = cardioTotals([w]);
  const exCards = w.entries.map((en) => {
    const last = lastTime(en.exerciseId, w);
    if (en.cardio) {
      const lc = last && last.cardio;
      const same = lc && lc.metric === en.cardio.metric && lc.value > 0 && en.cardio.value > 0;
      const cmp = lc
        ? `last ${fmtDay(new Date(last.date))}: ${fmtCardio(lc)}<br>time ${pctChange(en.cardio.sec, lc.sec)}${same ? ` · ${en.cardio.metric} ${pctChange(en.cardio.value, lc.value)}` : ''}`
        : 'first time logging this';
      return `
      <div class="card">
        <h3>${esc(exById(en.exerciseId).name)}</h3>
        <div class="sum-sets">${fmtCardio(en.cardio)}${cardioDerived(en) ? ` <span class="muted">· ${cardioDerived(en)}</span>` : ''}</div>
        <div class="last">${cmp}</div>
      </div>`;
    }
    const v = setsVolume(en.sets);
    const cmp = last
      ? `last ${fmtDay(new Date(last.date))}: ${last.sets.map(fmtSet).join(' · ')}<br>volume ${fmtKg(v)} vs ${fmtKg(setsVolume(last.sets))} ${pctChange(v, setsVolume(last.sets))}`
      : 'first time logging this';
    return `
      <div class="card">
        <h3>${esc(exById(en.exerciseId).name)}</h3>
        <div class="sum-sets">${en.sets.map(fmtSet).join(' · ')}</div>
        <div class="last">${cmp}</div>
      </div>`;
  }).join('');

  return `
    <section class="welcome">
      <div class="welcome-title"><span class="brand">✻</span> Workout complete</div>
      <div class="welcome-sub">${fmtDate(w.start)}${groups.length ? ` · ${groups.join(' / ')}` : ''}</div>
      <div class="welcome-lines">
        ${mins > 0 && mins < 600 ? `<div><span class="k">duration</span> <b>${mins}</b> min</div>` : ''}
        ${workoutSets(w) ? `
        <div><span class="k">volume</span> <b>${fmtKg(vol)}</b> ${prev && workoutVolume(prev) ? `${pctChange(vol, workoutVolume(prev))} <span class="muted small">vs ${fmtDay(new Date(prev.start))}</span>` : ''}</div>
        <div><span class="k">sets</span> <b>${workoutSets(w)}</b> · ${w.entries.length - cardioEntries(w).length} exercise${w.entries.length - cardioEntries(w).length === 1 ? '' : 's'}</div>
        <div><span class="k">PRs</span> <b class="${prTotal ? 'accent' : ''}">${prTotal ? `★ ${prTotal}` : '0'}</b></div>` : ''}
        ${ct.sec ? `<div><span class="k">cardio</span> <b>${fmtDur(ct.sec)}</b>${ct.km ? ` · <b>${fmtNum(ct.km)}</b> km` : ''}${ct.kcal ? ` · <b>${fmtNum(ct.kcal)}</b> kcal` : ''}</div>` : ''}
      </div>
    </section>
    ${prTotal ? `<h2>personal records</h2><div class="card">${prRows}</div>` : ''}
    <h2>vs last time</h2>
    ${exCards}
    <button class="btn primary big" data-act="summary-done">done</button>`;
}

function renderHistory() {
  if (!state.workouts.length) return `<h1>History</h1><p class="empty">Finished workouts show up here.</p>`;
  let html = '<h1>History</h1>';
  let month = '';
  for (const w of state.workouts) {
    const m = new Date(w.start).toLocaleDateString('en-AU', { month: 'long', year: 'numeric' });
    if (m !== month) { html += `<h2>${m}</h2>`; month = m; }
    html += historyItem(w);
  }
  return html;
}

/* ---------- Stats ---------- */

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

function barPath(x, y, w, h, r) {
  r = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

// Single-series vertical bar chart (SVG) with tap/hover tooltips and a table view.
function barChart(items, { title, fmt = fmtNum, axisFmt = fmtAxis, integer = false }) {
  const W = 340, H = 170, pl = 34, pr = 6, pt = 18, pb = 22;
  const iw = W - pl - pr, ih = H - pt - pb;
  const rawMax = Math.max(0, ...items.map((d) => d.value));
  const max = integer ? Math.max(2, Math.ceil(rawMax / 2) * 2) : niceMax(rawMax);
  const n = items.length, slot = iw / n, bw = Math.max(4, slot * 0.64);
  const y = (v) => pt + ih - (v / max) * ih;

  let svg = '';
  for (const t of [0, max / 2, max]) {
    svg += `<line class="grid" x1="${pl}" x2="${W - pr}" y1="${y(t)}" y2="${y(t)}"/>`;
    svg += `<text class="axis-t" x="${pl - 6}" y="${y(t) + 3}" text-anchor="end">${axisFmt(t)}</text>`;
  }
  const every = Math.ceil(n / 4);
  items.forEach((d, i) => {
    const x = pl + i * slot + (slot - bw) / 2;
    const h = (d.value / max) * ih;
    svg += `<rect class="hit" x="${pl + i * slot}" y="${pt}" width="${slot}" height="${ih + pb}" data-tip="${esc(`${d.label}: ${fmt(d.value)}`)}" data-x="${pl + i * slot + slot / 2}" data-y="${y(d.value)}"/>`;
    if (d.value > 0) svg += `<path class="bar" d="${barPath(x, y(d.value), bw, h, 4)}" pointer-events="none"/>`;
    if ((n - 1 - i) % every === 0) svg += `<text class="axis-t" x="${pl + i * slot + slot / 2}" y="${H - 6}" text-anchor="middle">${esc(d.short)}</text>`;
  });
  const last = items[n - 1];
  if (last && last.value > 0) svg += `<text class="val-t" x="${pl + (n - 1) * slot + slot / 2}" y="${y(last.value) - 5}" text-anchor="middle">${axisFmt(last.value)}</text>`;

  const rows = items.slice().reverse().map((d) => `<tr><td>${esc(d.label)}</td><td>${fmt(d.value)}</td></tr>`).join('');
  return `
    <div class="chart" data-w="${W}" data-h="${H}">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">${svg}</svg>
      <div class="tip" hidden></div>
    </div>
    <details class="table"><summary>Show as table</summary><table>${rows}</table></details>`;
}

function weeklyBuckets(nWeeks) {
  const cur = weekStart(new Date());
  const weeks = [];
  for (let i = nWeeks - 1; i >= 0; i--) {
    const start = addDays(cur, -7 * i);
    weeks.push({ start, end: addDays(start, 7), count: 0, volume: 0, sets: 0 });
  }
  for (const w of state.workouts) {
    const d = new Date(w.start);
    const b = weeks.find((k) => d >= k.start && d < k.end);
    if (!b) continue;
    b.count++; b.volume += workoutVolume(w); b.sets += workoutSets(w);
  }
  return weeks;
}

function weekStreak() {
  const weeks = new Set(state.workouts.map((w) => weekStart(new Date(w.start)).getTime()));
  let wk = weekStart(new Date());
  if (!weeks.has(wk.getTime())) wk = addDays(wk, -7); // current week isn't over yet
  let n = 0;
  while (weeks.has(wk.getTime())) { n++; wk = addDays(wk, -7); }
  return n;
}

// GitHub-style training calendar: one column per week (Mon at top), newest week on the right.
// Shade = how much you did that day: sets, plus 1 per 5 min of cardio.
function heatmap(nWeeks) {
  const today = startOfDay(new Date());
  const first = addDays(weekStart(today), -7 * (nWeeks - 1));
  const byDay = new Map();
  for (const w of state.workouts) { // newest first, so the id kept per day is that day's latest workout
    const k = startOfDay(new Date(w.start)).getTime();
    const cur = byDay.get(k) || { score: 0, sets: 0, sec: 0, groups: new Set(), id: w.id };
    cur.sets += workoutSets(w);
    cur.sec += cardioTotals([w]).sec;
    cur.score = cur.sets + cur.sec / 300;
    workoutGroups(w).forEach((g) => cur.groups.add(g));
    byDay.set(k, cur);
  }
  let max = 0;
  for (let i = 0; i < nWeeks * 7; i++) max = Math.max(max, (byDay.get(addDays(first, i).getTime()) || { score: 0 }).score);

  let cells = '', months = '', lastMonth = -1, activeDays = 0;
  for (let wk = 0; wk < nWeeks; wk++) {
    const mon = addDays(first, wk * 7);
    const sun = addDays(mon, 6);
    // Label a column when a new month starts in it (not the first column, so labels don't clip).
    if (sun.getMonth() !== lastMonth) {
      if (wk > 0) months += `<span style="grid-column:${wk + 1}">${sun.toLocaleDateString('en-AU', { month: 'short' })}</span>`;
      lastMonth = sun.getMonth();
    }
    for (let dow = 0; dow < 7; dow++) {
      const d = addDays(mon, dow);
      const v = byDay.get(d.getTime());
      if (v && d <= today) activeDays++;
      const lv = v ? Math.max(1, Math.ceil((v.score / (max || 1)) * 4)) : 0;
      const bits = v
        ? [[...v.groups].join(' / '), v.sets ? `${v.sets} set${v.sets === 1 ? '' : 's'}` : '', v.sec ? `${fmtMins(v.sec)} cardio` : ''].filter(Boolean).join(' · ')
        : 'rest';
      const tip = `${d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' })}: ${bits}`;
      const cls = ['c', `l${lv}`, d > today ? 'future' : '', d.getTime() === today.getTime() ? 'today' : ''].join(' ');
      cells += v
        ? `<button class="${cls}" data-act="open-workout" data-id="${v.id}" data-tip="${esc(tip)}" aria-label="${esc(tip)}"></button>`
        : `<div class="${cls}" data-tip="${esc(tip)}"></div>`;
    }
  }
  return `
    <div class="chart heatbox">
      <div class="heat-months" style="grid-template-columns:repeat(${nWeeks},1fr)">${months}</div>
      <div class="heat-wrap">
        <div class="heat-days"><span>M</span><span></span><span>W</span><span></span><span>F</span><span></span><span>S</span></div>
        <div class="heat" role="group" aria-label="Training calendar, last ${nWeeks} weeks">${cells}</div>
      </div>
      <div class="heat-foot">
        <span>${activeDays} training day${activeDays === 1 ? '' : 's'} in ${nWeeks} weeks</span>
        <span class="heat-legend">less <i style="background:var(--heat-0)"></i><i style="background:var(--heat-1)"></i><i style="background:var(--heat-2)"></i><i style="background:var(--heat-3)"></i><i style="background:var(--heat-4)"></i> more</span>
      </div>
      <div class="tip" hidden></div>
    </div>`;
}

/* ---------- time ranges: 1W · 1M · 3M · 6M · 1Y ---------- */

const RANGES = ['1W', '1M', '3M', '6M', '1Y'];
const RANGE_UNIT = { '1W': 'day', '1M': 'day', '3M': 'week', '6M': 'week', '1Y': 'month' };
const getRange = (key) => view.ranges[key] || '3M';

function rangeBuckets(r) {
  const today = startOfDay(new Date());
  const out = [];
  if (r === '1W' || r === '1M') {
    const n = r === '1W' ? 7 : 30;
    for (let i = n - 1; i >= 0; i--) {
      const s = addDays(today, -i);
      out.push({ start: s, end: addDays(s, 1), label: fmtDate(s.toISOString()),
        short: r === '1W' ? s.toLocaleDateString('en-AU', { weekday: 'narrow' }) : String(s.getDate()) });
    }
  } else if (r === '3M' || r === '6M') {
    const n = r === '3M' ? 13 : 26;
    const cur = weekStart(today);
    for (let i = n - 1; i >= 0; i--) {
      const s = addDays(cur, -7 * i);
      out.push({ start: s, end: addDays(s, 7), label: `Week of ${fmtDay(s)}`, short: fmtDay(s) });
    }
  } else {
    for (let i = 11; i >= 0; i--) {
      const s = new Date(today.getFullYear(), today.getMonth() - i, 1);
      out.push({ start: s, end: new Date(s.getFullYear(), s.getMonth() + 1, 1),
        label: s.toLocaleDateString('en-AU', { month: 'long', year: 'numeric' }), short: s.toLocaleDateString('en-AU', { month: 'short' }) });
    }
  }
  return out;
}

// Sum valueOf(workout) into the range's buckets.
function bucketize(r, valueOf) {
  const b = rangeBuckets(r).map((x) => ({ ...x, value: 0 }));
  for (const w of state.workouts) {
    const d = new Date(w.start);
    const k = b.find((x) => d >= x.start && d < x.end);
    if (k) k.value += valueOf(w);
  }
  return b;
}

function rangeButtons(key) {
  const cur = getRange(key);
  return `<div class="range" role="group" aria-label="Time range">${RANGES.map((r) =>
    `<button class="rbtn ${r === cur ? 'on' : ''}" data-act="range" data-key="${key}" data-r="${r}" aria-pressed="${r === cur}">${r}</button>`).join('')}</div>`;
}
const chartHead = (title, key) => `<div class="chart-head"><div class="small muted">${title}</div>${rangeButtons(key)}</div>`;

// Line chart for values over time (e1RM). points: [{t: Date, value, label}] ascending.
function lineChart(points, { title, start, end, ticks, fmt = (v) => `${fmtNum(v)} kg` }) {
  if (!points.length) return '<p class="muted small" style="margin:24px 0;text-align:center">No sessions in this range.</p>';
  const W = 340, H = 170, pl = 34, pr = 10, pt = 18, pb = 22;
  const iw = W - pl - pr, ih = H - pt - pb;
  const vals = points.map((p) => p.value);
  const mn = Math.min(...vals), mx = Math.max(...vals);
  const span = mx - mn || Math.max(mx * 0.1, 5);
  const lo = Math.max(0, Math.floor(mn - span * 0.3)), hi = Math.ceil(mx + span * 0.3);
  const x = (t) => pl + ((t - start) / (end - start || 1)) * iw;
  const y = (v) => pt + ih - ((v - lo) / (hi - lo || 1)) * ih;

  let svg = '';
  for (const t of [lo, (lo + hi) / 2, hi]) {
    svg += `<line class="grid" x1="${pl}" x2="${W - pr}" y1="${y(t)}" y2="${y(t)}"/>`;
    svg += `<text class="axis-t" x="${pl - 6}" y="${y(t) + 3}" text-anchor="end">${Math.round(t)}</text>`;
  }
  const every = Math.ceil(ticks.length / 4);
  ticks.forEach((b, i) => {
    if ((ticks.length - 1 - i) % every) return;
    svg += `<text class="axis-t" x="${x(b.start.getTime())}" y="${H - 6}" text-anchor="middle">${esc(b.short)}</text>`;
  });
  const xy = points.map((p) => [x(p.t.getTime()), y(p.value)]);
  if (xy.length > 1) svg += `<polyline class="line" points="${xy.map((c) => c.join(',')).join(' ')}"/>`;
  points.forEach((p, i) => {
    const left = i === 0 ? pl : (xy[i - 1][0] + xy[i][0]) / 2;
    const right = i === xy.length - 1 ? W - pr : (xy[i][0] + xy[i + 1][0]) / 2;
    svg += `<rect class="hit" x="${left}" y="${pt}" width="${Math.max(1, right - left)}" height="${ih + pb}" data-tip="${esc(`${p.label}: ${fmt(p.value)}`)}" data-x="${xy[i][0]}" data-y="${xy[i][1]}"/>`;
    svg += `<circle class="dot" cx="${xy[i][0]}" cy="${xy[i][1]}" r="4" pointer-events="none"/>`;
  });
  // Direct-label the best and the latest point.
  const bestI = vals.indexOf(mx), lastI = vals.length - 1;
  for (const i of new Set([bestI, lastI])) {
    svg += `<text class="val-t" x="${Math.min(Math.max(xy[i][0], pl + 12), W - pr - 12)}" y="${xy[i][1] - 9}" text-anchor="middle">${fmtNum(vals[i])}</text>`;
  }
  const rows = points.slice().reverse().map((p) => `<tr><td>${esc(p.label)}</td><td>${fmt(p.value)}</td></tr>`).join('');
  return `
    <div class="chart" data-w="${W}" data-h="${H}">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">${svg}</svg>
      <div class="tip" hidden></div>
    </div>
    <details class="table"><summary>Show as table</summary><table>${rows}</table></details>`;
}

function muscleBars(r) {
  const since = rangeBuckets(r)[0].start;
  const counts = Object.fromEntries(GROUPS.map((g) => [g, 0]));
  for (const w of state.workouts) {
    if (new Date(w.start) < since) continue;
    for (const en of w.entries) {
      const g = exById(en.exerciseId).group;
      if (g in counts) counts[g] += doneSets(en).length;
    }
  }
  const rows = Object.entries(counts).map(([g, v]) => ({ g, v })).sort((a, b) => b.v - a.v);
  const max = Math.max(1, ...rows.map((x) => x.v));
  return rows.map((x) => `
    <div class="hbar">
      <span>${esc(x.g)}</span>
      <div class="track"><div class="fill" style="width:${(x.v / max) * 100}%"></div></div>
      <span class="num">${x.v}</span>
    </div>`).join('');
}

function exerciseSection() {
  const counts = new Map();
  for (const w of state.workouts) for (const en of w.entries) if (!en.cardio) counts.set(en.exerciseId, (counts.get(en.exerciseId) || 0) + 1);
  if (!counts.size) return '';
  if (!view.statsEx || !counts.has(view.statsEx)) view.statsEx = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const exId = view.statsEx;
  const name = exById(exId).name;
  const opts = [...counts.keys()].map((id) => exById(id)).sort((a, b) => a.name.localeCompare(b.name))
    .map((e) => `<option value="${e.id}" ${e.id === exId ? 'selected' : ''}>${esc(e.name)}</option>`).join('');

  // Walk sessions oldest → newest: all-time bests, PR events, and per-session e1RM.
  let heaviest = null, best1rm = null, bestSession = null;
  const repsAt = {};
  const sessions = [], prEvents = [];
  for (const w of state.workouts.slice().reverse()) {
    for (const en of w.entries) {
      if (en.exerciseId !== exId) continue;
      const sets = doneSets(en);
      if (!sets.length) continue;
      const d = new Date(w.start);
      const vol = setsVolume(sets);
      const top1 = sets.reduce((a, s) => (e1rm(s) > e1rm(a) ? s : a));
      const topKg = sets.reduce((a, s) => (s.kg > a.kg || (s.kg === a.kg && s.reps > a.reps) ? s : a));
      const first = !heaviest;
      if (!first && topKg.kg > heaviest.kg) prEvents.push({ d, type: 'Weight', value: fmtSet(topKg) });
      if (!first && e1rm(top1) > best1rm.v) prEvents.push({ d, type: 'Est. 1RM', value: `${fmtNum(e1rm(top1))} kg` });
      if (!first && vol > bestSession.vol) prEvents.push({ d, type: 'Volume', value: fmtKg(vol) });
      const repHit = sets.filter((s) => repsAt[s.kg] && s.reps > repsAt[s.kg]).sort((a, b) => b.kg - a.kg || b.reps - a.reps)[0];
      if (repHit) prEvents.push({ d, type: 'Reps', value: `${repHit.reps} × ${fmtNum(repHit.kg)} kg` });
      for (const s of sets) if (s.kg > 0) repsAt[s.kg] = Math.max(repsAt[s.kg] || 0, s.reps);
      if (first || topKg.kg > heaviest.kg || (topKg.kg === heaviest.kg && topKg.reps > heaviest.reps)) heaviest = { ...topKg, d };
      if (first || e1rm(top1) > best1rm.v) best1rm = { v: e1rm(top1), d };
      if (first || vol > bestSession.vol) bestSession = { vol, d };
      if (e1rm(top1) > 0) sessions.push({ t: d, value: e1rm(top1), label: `${fmtDate(w.start)} (${fmtSet(top1)})` });
    }
  }

  const r1 = getRange('e1rm');
  const ticks = rangeBuckets(r1);
  const from = ticks[0].start, to = ticks[ticks.length - 1].end;
  const inRange = sessions.filter((p) => p.t >= from && p.t < to);

  const r2 = getRange('exvol');
  const volItems = bucketize(r2, (w) => w.entries.filter((en) => en.exerciseId === exId).reduce((t, en) => t + setsVolume(doneSets(en)), 0))
    .map((b) => ({ ...b, value: Math.round(b.value) }));

  const prList = prEvents.slice(-6).reverse().map((p) =>
    `<div class="sum-row"><span>★ ${p.type}</span><span><b>${p.value}</b> <span class="muted small">${fmtDay(p.d)}</span></span></div>`).join('');

  return `
    <h2>By exercise</h2>
    <select data-act-change="stats-ex" aria-label="Choose exercise">${opts}</select>
    <div class="tiles" style="margin-top:10px">
      <div class="tile"><div class="k">Heaviest set</div><div class="v">${heaviest ? fmtSet(heaviest) : '–'}</div><div class="d">${heaviest ? fmtDay(heaviest.d) : ''}</div></div>
      <div class="tile"><div class="k">Best est. 1RM</div><div class="v">${best1rm && best1rm.v ? fmtNum(best1rm.v) : '–'}</div><div class="d">${best1rm && best1rm.v ? `kg · ${fmtDay(best1rm.d)}` : ''}</div></div>
      <div class="tile"><div class="k">Best session</div><div class="v">${bestSession ? fmtAxis(Math.round(bestSession.vol)) : '–'}</div><div class="d">${bestSession ? `kg · ${fmtDay(bestSession.d)}` : ''}</div></div>
      <div class="tile"><div class="k">Sessions</div><div class="v">${sessions.length}</div><div class="d">logged</div></div>
    </div>
    <div class="card" style="margin-top:10px">
      ${chartHead('Estimated 1-rep max, kg', 'e1rm')}
      ${lineChart(inRange, { title: `${name} estimated one-rep max`, start: from.getTime(), end: to.getTime(), ticks })}
      <p class="muted small" style="margin:6px 0 0">Best set each session, via the Epley formula: kg × (1 + reps ÷ 30).</p>
    </div>
    <div class="card">
      ${chartHead(`Volume per ${RANGE_UNIT[r2]}, kg`, 'exvol')}
      ${barChart(volItems, { title: `${name} volume per ${RANGE_UNIT[r2]}`, fmt: fmtKg })}
    </div>
    <div class="card">
      <div class="small muted" style="margin-bottom:6px">Recent PRs</div>
      ${prList || '<p class="muted small" style="margin:0">No PRs yet. They start counting from your second session.</p>'}
    </div>`;
}

function cardioSection() {
  if (!state.workouts.some((w) => cardioEntries(w).length)) return '';
  const ws = weekStart(new Date());
  const wk = cardioTotals(state.workouts.filter((w) => new Date(w.start) >= ws));
  const r = getRange('cardio');
  const from = rangeBuckets(r)[0].start;
  const items = bucketize(r, (w) => cardioTotals([w]).sec / 60).map((b) => ({ ...b, value: Math.round(b.value) }));
  const inRange = state.workouts.filter((w) => new Date(w.start) >= from);
  const tot = cardioTotals(inRange);
  // Minutes per machine within the selected range.
  const byMachine = new Map();
  for (const w of inRange) for (const en of cardioEntries(w)) byMachine.set(en.exerciseId, (byMachine.get(en.exerciseId) || 0) + en.cardio.sec);
  const rows = [...byMachine.entries()].sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...rows.map((x) => x[1]));
  const machineBars = rows.map(([id, sec]) => `
    <div class="hbar wide">
      <span>${esc(exById(id).name)}</span>
      <div class="track"><div class="fill" style="width:${(sec / max) * 100}%"></div></div>
      <span class="num">${Math.round(sec / 60)}m</span>
    </div>`).join('');
  return `
    <h2>Cardio</h2>
    <div class="tiles">
      <div class="tile"><div class="k">This week</div><div class="v">${Math.round(wk.sec / 60)}</div><div class="d">minutes</div></div>
      <div class="tile"><div class="k">This week</div><div class="v">${wk.km ? fmtNum(wk.km) : wk.kcal ? fmtNum(wk.kcal) : '–'}</div><div class="d">${wk.km ? `km${wk.kcal ? ` · ${fmtNum(wk.kcal)} kcal` : ''}` : wk.kcal ? 'kcal' : 'distance / calories'}</div></div>
    </div>
    <div class="card" style="margin-top:10px">
      ${chartHead(`Cardio minutes per ${RANGE_UNIT[r]}`, 'cardio')}
      ${barChart(items, { title: `Cardio minutes per ${RANGE_UNIT[r]}`, fmt: (v) => `${v} min`, axisFmt: (v) => String(Math.round(v)) })}
      <div class="small muted" style="margin:10px 0 2px">In this range: <b>${fmtMins(tot.sec)}</b>${tot.km ? ` · <b>${fmtNum(tot.km)}</b> km` : ''}${tot.kcal ? ` · <b>${fmtNum(tot.kcal)}</b> kcal` : ''}</div>
      ${machineBars}
    </div>`;
}

function renderStats() {
  if (!state.workouts.length) return `<h1>Stats</h1><p class="empty">Log your first workout to see stats.</p>`;
  const weeks = weeklyBuckets(12);
  const cur = weeks[11], prev = weeks[10];
  const avg = weeks.reduce((t, w) => t + w.count, 0) / 12;
  const streak = weekStreak();
  const delta = prev.volume ? Math.round(((cur.volume - prev.volume) / prev.volume) * 100) : null;

  const rW = getRange('workouts'), rV = getRange('volume'), rM = getRange('muscles');
  const countItems = bucketize(rW, () => 1);
  const volItems = bucketize(rV, workoutVolume).map((b) => ({ ...b, value: Math.round(b.value) }));

  return `
    <h1>Stats</h1>
    <div class="tiles">
      <div class="tile"><div class="k">This week</div><div class="v">${cur.count}</div><div class="d">workouts · avg ${fmtNum(avg)}/wk</div></div>
      <div class="tile"><div class="k">Week streak</div><div class="v">${streak}</div><div class="d">weeks in a row with a workout</div></div>
      <div class="tile"><div class="k">Volume this week</div><div class="v">${fmtAxis(Math.round(cur.volume))}</div><div class="d">kg${delta !== null ? ` · ${delta >= 0 ? '+' : ''}${delta}% vs last week` : ''}</div></div>
      <div class="tile"><div class="k">Sets this week</div><div class="v">${cur.sets}</div><div class="d">last week ${prev.sets}</div></div>
    </div>

    <h2>Consistency</h2>
    <div class="card">
      ${chartHead(`Workouts per ${RANGE_UNIT[rW]}`, 'workouts')}
      ${barChart(countItems, { title: `Workouts per ${RANGE_UNIT[rW]}`, integer: true, axisFmt: (v) => String(v) })}
    </div>

    <h2>Volume</h2>
    <div class="card">
      ${chartHead(`Volume per ${RANGE_UNIT[rV]}, kg`, 'volume')}
      ${barChart(volItems, { title: `Volume per ${RANGE_UNIT[rV]} in kg`, fmt: fmtKg })}
    </div>
    <div class="card">
      ${chartHead('Sets by muscle group', 'muscles')}
      ${muscleBars(rM)}
    </div>
    ${cardioSection()}
    ${exerciseSection()}
  `;
}

/* ---------- Settings ---------- */

function renderSettings() {
  return `
    <h1>Settings</h1>
    <div class="card">
      <h3>Appearance</h3>
      <p class="muted small">Auto follows your iPhone's light/dark setting.</p>
      <div class="seg">${THEMES.map((t) => `<button class="chip ${(state.theme || 'auto') === t ? 'on' : ''}" data-act="theme" data-theme="${t}">${t}</button>`).join('')}</div>
    </div>
    <div class="card">
      <h3>Backup</h3>
      <p class="muted small">Your workouts are stored only on this phone. Export a backup now and then and save it to iCloud Drive (Files). If you lose or reset your phone, import that file to get everything back.</p>
      <p class="small">Last backup: <b>${state.lastBackup ? fmtDate(state.lastBackup) : 'never'}</b></p>
      <button class="btn primary" data-act="export">Export backup</button>
      <button class="btn" data-act="import">Import backup…</button>
    </div>
    <div class="card">
      <h3>Exercise library</h3>
      <p class="muted small">${state.exercises.filter((e) => !e.archived).length} exercises. Add, rename, change the muscle group, or delete.</p>
      <button class="btn" data-act="lib-open">open library ›</button>
    </div>
    <div class="card small muted">
      ${state.workouts.length} workouts logged
    </div>
    <p class="muted small" style="text-align:center">lift-log ${APP_VERSION}</p>
  `;
}

/* ---------- Exercise library ---------- */

function usageCount(exId) {
  return state.workouts.filter((w) => w.entries.some((en) => en.exerciseId === exId)).length;
}

function libraryList(q) {
  const ql = (q || '').trim().toLowerCase();
  const row = (e) => {
    const n = usageCount(e.id);
    return `<button class="lib-row" data-act="lib-edit" data-id="${e.id}"><span>${esc(e.name)}</span><span class="u">${n ? `${n}× logged` : ''} ›</span></button>`;
  };
  const visible = state.exercises.filter((e) => !ql || e.name.toLowerCase().includes(ql));
  let html = '';
  for (const g of ALL_GROUPS) {
    const list = visible.filter((e) => e.group === g && !e.archived).sort((a, b) => a.name.localeCompare(b.name));
    if (list.length) html += `<h2>${g} (${list.length})</h2><div class="lib-group">${list.map(row).join('')}</div>`;
  }
  const archived = visible.filter((e) => e.archived).sort((a, b) => a.name.localeCompare(b.name));
  if (archived.length) html += `<h2>archived · hidden from dropdown</h2><div class="lib-group">${archived.map(row).join('')}</div>`;
  return html || '<p class="empty">No exercises match.</p>';
}

function renderLibrary() {
  return `
    <button class="link" data-act="lib-back">‹ settings</button>
    <h1>Exercise library</h1>
    <input type="search" data-libsearch placeholder="search exercises" autocomplete="off">
    <button class="btn add-set" data-act="lib-new" style="margin-top:10px">+ new exercise</button>
    <div id="lib-list">${libraryList('')}</div>`;
}

function renderExerciseEdit() {
  const d = view.exDraft;
  const isNew = view.editEx === 'new';
  const ex = isNew ? null : exById(view.editEx);
  const n = isNew ? 0 : usageCount(ex.id);
  return `
    <button class="link" data-act="lib-cancel">‹ library</button>
    <h1>${isNew ? 'New exercise' : 'Edit exercise'}</h1>
    <div class="card edit-ex">
      <div class="label">name</div>
      <input data-libname value="${esc(d.name)}" placeholder="Exercise name" autocomplete="off">
      <div class="label" style="margin-top:12px">muscle group</div>
      <div class="chips">${ALL_GROUPS.map((g) => `<button class="chip ${d.group === g ? 'on' : ''}" data-act="libedit-group" data-group="${g}">${g}</button>`).join('')}</div>
      <button class="btn primary" data-act="lib-save">save</button>
    </div>
    ${isNew ? '' : `
      <p class="muted small">${n ? `Logged in ${n} workout${n === 1 ? '' : 's'}. Renaming updates your history too.` : 'Not used in any workouts yet.'}</p>
      ${ex.archived
        ? '<button class="btn" data-act="lib-restore">restore to dropdown</button>'
        : `<button class="btn danger" data-act="lib-delete">${n ? 'archive (hide from dropdown)' : 'delete exercise'}</button>`}`}
  `;
}

/* ---------- backup ---------- */

async function exportBackup() {
  const stamp = dateInputValue(new Date().toISOString());
  const name = `liftlog-backup-${stamp}.json`;
  const data = JSON.stringify({ ...state, exportedAt: new Date().toISOString() });
  const file = new File([data], name, { type: 'application/json' });
  const done = () => { state.lastBackup = new Date().toISOString(); save(); render(); toast('Backup exported'); };
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); done(); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  done();
}

function importBackup(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const s = JSON.parse(reader.result);
      if (!s || !(s.version === 1 || s.version === 2) || !Array.isArray(s.workouts) || !Array.isArray(s.exercises)) throw new Error('bad');
      migrate(s);
      if (!confirm(`Replace everything on this phone with this backup (${s.workouts.length} workouts)?`)) return;
      delete s.exportedAt;
      state = s; sortWorkouts(); save();
      view.detailId = null; render(); toast('Backup restored');
    } catch (e) { alert('That file isn’t a Lift Log backup.'); }
  };
  reader.readAsText(file);
}

/* ---------- actions ---------- */

const actions = {
  nav(t) {
    const w = view.tab === 'history' && view.detailId ? editing() : null;
    if (w) closeDetail(w);
    view.tab = t.dataset.view; view.detailId = null; view.newEx = null; view.sub = null; view.editEx = null; view.summaryId = null; render(); window.scrollTo(0, 0);
  },
  start() {
    state.active = { id: uid(), start: new Date().toISOString(), end: null, groups: [], entries: [], notes: '' };
    save(); render();
  },
  'toggle-group'(t) {
    const w = editing(); if (!w) return;
    const g = t.dataset.group;
    w.groups = w.groups || [];
    w.groups = w.groups.includes(g) ? w.groups.filter((x) => x !== g) : ALL_GROUPS.filter((x) => x === g || w.groups.includes(x));
    save(); render();
  },
  'pick-toggle'() { view.pickOpen = !view.pickOpen; view.pickGroup = null; render(); },
  'pick-group'(t) { view.pickGroup = view.pickGroup === t.dataset.group ? null : t.dataset.group; render(); },
  'pick-ex'(t) {
    view.pickOpen = false; view.pickGroup = null;
    if (t.dataset.id === '__new') {
      const w = editing();
      view.newEx = { name: '', group: w && w.groups && w.groups.length === 1 ? w.groups[0] : null };
      render();
      const inp = document.querySelector('[data-newex]'); if (inp) inp.focus();
    } else addEntry(t.dataset.id);
  },
  'newex-group'(t) { view.newEx.group = t.dataset.group; render(); },
  'newex-cancel'() { view.newEx = null; render(); },
  'newex-save'() {
    const name = view.newEx.name.trim();
    const group = view.newEx.group;
    if (!name) { toast('Type a name first'); return; }
    if (!group) { toast('Pick a muscle group'); return; }
    let ex = state.exercises.find((e) => e.name.toLowerCase() === name.toLowerCase());
    if (!ex) { ex = { id: uid(), name, group }; state.exercises.push(ex); }
    const w = editing();
    if (w && w.groups && w.groups.length && !w.groups.includes(ex.group)) w.groups = ALL_GROUPS.filter((x) => x === ex.group || w.groups.includes(x));
    view.newEx = null;
    addEntry(ex.id);
  },
  'lib-open'() { view.sub = 'library'; view.editEx = null; render(); window.scrollTo(0, 0); },
  'lib-back'() { view.sub = null; render(); window.scrollTo(0, 0); },
  'lib-new'() { view.editEx = 'new'; view.exDraft = { name: '', group: null }; render(); window.scrollTo(0, 0); },
  'lib-edit'(t) {
    const ex = exById(t.dataset.id);
    view.editEx = ex.id; view.exDraft = { name: ex.name, group: ex.group }; render(); window.scrollTo(0, 0);
  },
  'lib-cancel'() { view.editEx = null; render(); },
  'libedit-group'(t) { view.exDraft.group = t.dataset.group; render(); },
  'lib-save'() {
    const name = view.exDraft.name.trim(), group = view.exDraft.group;
    if (!name) { toast('Type a name first'); return; }
    if (!group) { toast('Pick a muscle group'); return; }
    const clash = state.exercises.find((e) => e.name.toLowerCase() === name.toLowerCase() && e.id !== view.editEx);
    if (clash) { toast(`"${clash.name}" already exists`); return; }
    if (view.editEx !== 'new' && usageCount(view.editEx) && (exById(view.editEx).group === CARDIO) !== (group === CARDIO)) {
      toast('Logged exercises can’t switch between cardio and weights'); return;
    }
    if (view.editEx === 'new') state.exercises.push({ id: uid(), name, group });
    else Object.assign(exById(view.editEx), { name, group });
    save(); view.editEx = null; render(); toast('Saved');
  },
  'lib-delete'() {
    const ex = exById(view.editEx);
    const n = usageCount(ex.id);
    if (n) {
      if (!confirm(`${ex.name} is in ${n} past workout${n === 1 ? '' : 's'}, so it'll be archived: hidden from the dropdown, history kept. OK?`)) return;
      ex.archived = true; toast('Archived');
    } else {
      if (!confirm(`Delete ${ex.name}?`)) return;
      state.exercises = state.exercises.filter((e) => e.id !== ex.id); toast('Deleted');
    }
    save(); view.editEx = null; render();
  },
  'lib-restore'() { exById(view.editEx).archived = false; save(); view.editEx = null; render(); toast('Restored'); },
  theme(t) {
    state.theme = t.dataset.theme || THEMES[(THEMES.indexOf(state.theme || 'auto') + 1) % THEMES.length];
    save(); applyTheme(); render();
  },
  'cardio-metric'(t) {
    const en = editing().entries[+t.dataset.ei];
    en.cardio.metric = en.cardio.metric === 'km' ? 'kcal' : 'km';
    en.cardio.value = null; // a distance isn't a calorie count, so clear it
    save(); render();
  },
  'add-set'(t) {
    const w = editing(); const en = w.entries[+t.dataset.ei];
    const prev = en.sets[en.sets.length - 1];
    en.sets.push(prev && prev.reps ? { kg: prev.kg, reps: prev.reps } : { kg: null, reps: null });
    save(); render();
  },
  'del-set'(t) {
    const w = editing(); w.entries[+t.dataset.ei].sets.splice(+t.dataset.si, 1);
    save(); render();
  },
  'toggle-entry'(t) {
    if (Date.now() - drag.endedAt < 400) return; // letting go after a drag isn't a tap
    const en = editing().entries[+t.dataset.ei];
    view.openEn = view.openEn === en ? null : en;
    view.menuEn = view.swapEn = null;
    render();
    const el = document.getElementById(`entry-${t.dataset.ei}`);
    if (view.openEn && el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' });
  },
  'entry-menu'(t) {
    const en = editing().entries[+t.dataset.ei];
    view.menuEn = view.menuEn === en ? null : en; view.swapEn = null;
    render();
  },
  'swap-start'(t) {
    const en = editing().entries[+t.dataset.ei];
    view.swapEn = en; view.swapGroup = exById(en.exerciseId).group;
    render();
  },
  'swap-group'(t) { view.swapGroup = view.swapGroup === t.dataset.group ? null : t.dataset.group; render(); },
  'swap-cancel'() { view.menuEn = view.swapEn = null; render(); },
  'swap-ex'(t) {
    const w = editing(); const en = view.swapEn;
    if (!w || !en) return;
    en.exerciseId = t.dataset.id;
    const g = exById(en.exerciseId).group;
    if (w.groups && w.groups.length && !w.groups.includes(g)) w.groups = ALL_GROUPS.filter((x) => x === g || w.groups.includes(x));
    view.menuEn = view.swapEn = null;
    save(); render();
    toast(`Changed to ${exById(en.exerciseId).name}`);
  },
  'remove-entry'(t) {
    const w = editing(); const en = w.entries[+t.dataset.ei];
    if (!confirm(`Remove ${exById(en.exerciseId).name} from this workout?`)) return;
    w.entries.splice(+t.dataset.ei, 1); save(); render();
  },
  finish() {
    const w = state.active;
    if (!cleanWorkout(w)) {
      if (confirm('No sets with reps entered. Discard this workout?')) { state.active = null; save(); render(); }
      return;
    }
    w.end = new Date().toISOString();
    state.workouts.push(w); sortWorkouts(); state.active = null; save();
    view.summaryId = w.id; render(); window.scrollTo(0, 0);
  },
  'summary-done'() { view.summaryId = null; render(); window.scrollTo(0, 0); },
  'view-summary'() { const w = editing(); if (w) { closeDetail(w); view.summaryId = w.id; render(); window.scrollTo(0, 0); } },
  range(t) { view.ranges[t.dataset.key] = t.dataset.r; render(); },
  discard() {
    if (!confirm('Discard this workout? Nothing will be saved.')) return;
    state.active = null; save(); render();
  },
  'open-workout'(t) { view.tab = 'history'; view.detailId = t.dataset.id; render(); window.scrollTo(0, 0); },
  'close-detail'() { closeDetail(editing()); view.detailId = null; render(); },
  'delete-workout'() {
    if (!confirm('Delete this workout permanently?')) return;
    state.workouts = state.workouts.filter((w) => w.id !== view.detailId);
    view.detailId = null; save(); render(); toast('Workout deleted');
  },
  export() { exportBackup(); },
  import() { $('#import-file').click(); },
};

function closeDetail(w) {
  if (!w) return;
  if (!cleanWorkout(w)) {
    state.workouts = state.workouts.filter((x) => x.id !== w.id);
    toast('Empty workout removed');
  }
  sortWorkouts(); save();
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-act]');
  if (t && actions[t.dataset.act]) actions[t.dataset.act](t, e);
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.matches('[data-f]')) {
    const w = editing(); if (!w) return;
    const s = w.entries[+t.dataset.ei].sets[+t.dataset.si];
    const raw = t.value.replace(',', '.').trim();
    if (t.dataset.f === 'kg') { const v = parseFloat(raw); s.kg = Number.isFinite(v) ? v : null; }
    else { const v = parseInt(raw, 10); s.reps = Number.isFinite(v) ? v : null; }
    save();
    refreshPRs(w, +t.dataset.ei);
  } else if (t.matches('[data-c]')) {
    const w = editing(); if (!w) return;
    const ei = +t.dataset.ei;
    const en = w.entries[ei];
    const card = document.getElementById(`entry-${ei}`);
    const num = (f, parse) => { const v = parse(card.querySelector(`[data-c="${f}"]`).value.replace(',', '.').trim()); return Number.isFinite(v) ? v : null; };
    const m = num('min', (x) => parseInt(x, 10)), sec = num('sec', (x) => parseInt(x, 10));
    en.cardio.sec = m == null && sec == null ? null : (m || 0) * 60 + (sec || 0);
    en.cardio.value = num('value', parseFloat);
    save();
    card.querySelector('.cardio-derived').textContent = cardioDerived(en);
  } else if (t.matches('[data-notes]')) {
    const w = editing(); if (w) { w.notes = t.value; save(); }
  } else if (t.matches('[data-newex]') && view.newEx) {
    view.newEx.name = t.value;
  } else if (t.matches('[data-libname]') && view.exDraft) {
    view.exDraft.name = t.value;
  } else if (t.matches('[data-libsearch]')) {
    $('#lib-list').innerHTML = libraryList(t.value);
  }
});

// Tapping an empty kg/reps box fills in last time's number, selected so you can type over it.
document.addEventListener('focusin', (e) => {
  const t = e.target;
  if (!t.matches('[data-f], [data-c]') || t.value !== '' || !/^[0-9.]+$/.test(t.placeholder)) return;
  t.value = t.placeholder;
  t.dispatchEvent(new Event('input', { bubbles: true }));
  setTimeout(() => t.select(), 0);
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.actChange === 'set-date' && t.value) {
    const w = editing(); if (!w) return;
    const old = new Date(w.start);
    const [y, m, d] = t.value.split('-').map(Number);
    const dur = w.end ? new Date(w.end) - old : 0;
    old.setFullYear(y, m - 1, d);
    w.start = old.toISOString();
    if (w.end) w.end = new Date(old.getTime() + dur).toISOString();
    sortWorkouts(); save(); render();
  } else if (t.dataset.actChange === 'stats-ex') {
    view.statsEx = t.value; render();
  } else if (t.id === 'import-file' && t.files[0]) {
    importBackup(t.files[0]); t.value = '';
  }
});

// Chart tooltips: tap or hover a bar / calendar cell.
function showTip(target) {
  const chart = target.closest('.chart'); if (!chart) return;
  const tip = chart.querySelector('.tip');
  chart.querySelectorAll('.on').forEach((el) => el.classList.remove('on'));
  target.classList.add('on');
  tip.textContent = target.dataset.tip;
  tip.hidden = false;
  const cr = chart.getBoundingClientRect();
  let x, y;
  if (target.dataset.x) {
    const scale = cr.width / +chart.dataset.w;
    x = +target.dataset.x * scale; y = +target.dataset.y * scale - 6;
  } else {
    const r = target.getBoundingClientRect();
    x = r.left - cr.left + r.width / 2; y = r.top - cr.top - 4;
  }
  const half = tip.offsetWidth / 2;
  tip.style.left = `${Math.min(Math.max(x, half), cr.width - half)}px`;
  tip.style.top = `${Math.max(y, tip.offsetHeight)}px`;
}
function hideTips() { document.querySelectorAll('.chart .tip').forEach((t) => { t.hidden = true; }); document.querySelectorAll('.chart .on').forEach((el) => el.classList.remove('on')); }
document.addEventListener('pointerover', (e) => { const t = e.target.closest('.chart [data-tip]'); if (t) showTip(t); });
document.addEventListener('pointerdown', (e) => { const t = e.target.closest('.chart [data-tip]'); if (t) showTip(t); else hideTips(); });
document.addEventListener('pointerout', (e) => { if (e.pointerType === 'mouse' && e.target.closest('.chart') && !e.relatedTarget?.closest?.('.chart')) hideTips(); });

/* ---------- boot ---------- */

sortWorkouts();
applyTheme();
render();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

/* ---------- Reorder: hold an exercise, then drag it ---------- */
// While dragging, every card shrinks to its title row so the list is short enough to move around in.
const drag = { endedAt: 0, timer: null, card: null, startX: 0, startY: 0, grabY: 0, y: 0, scrollRaf: 0 };

function dragPoint(e) { const p = e.touches ? e.touches[0] : e; return { x: p.clientX, y: p.clientY }; }

function dragPrepare(e) {
  if (e.button > 0 || drag.card) return;
  const card = e.target.closest('.entries > .card');
  if (!card || e.target.closest('input, button, select, textarea')) return;
  if (document.querySelectorAll('.entries > .card').length < 2) return;
  const p = dragPoint(e);
  drag.startX = p.x; drag.startY = p.y; drag.y = p.y;
  clearTimeout(drag.timer);
  drag.timer = setTimeout(() => dragStart(card), 380);
}

function dragStart(card) {
  drag.timer = null;
  const list = card.parentElement;
  const before = card.getBoundingClientRect();
  list.classList.add('reordering');
  card.classList.add('dragging');
  // Shrinking the cards moves everything: scroll so the held card stays under the finger.
  const after = card.getBoundingClientRect();
  window.scrollBy(0, after.top - before.top - Math.min(drag.y - before.top, after.height / 2));
  const now = card.getBoundingClientRect();
  drag.grabY = Math.min(Math.max(drag.y - now.top, 0), now.height);
  drag.card = card;
  if (navigator.vibrate) navigator.vibrate(15);
  dragAutoScroll();
}

function dragPlace() {
  const card = drag.card;
  card.style.transform = '';
  const list = card.parentElement;
  const mid = drag.y - drag.grabY + card.offsetHeight / 2;
  const others = [...list.children].filter((c) => c !== card);
  const next = others.find((c) => { const r = c.getBoundingClientRect(); return mid < r.top + r.height / 2; });
  if (next) { if (card.nextElementSibling !== next) list.insertBefore(card, next); }
  else if (list.lastElementChild !== card) list.appendChild(card);
  card.style.transform = `translateY(${drag.y - drag.grabY - card.getBoundingClientRect().top}px)`;
}

// Near the top or bottom of the screen, keep scrolling so you can drag past what's visible.
function dragAutoScroll() {
  if (!drag.card) return;
  const edge = 80, h = window.innerHeight - 70; // 70 ≈ tab bar
  const dy = drag.y < edge ? -(edge - drag.y) / 6 : drag.y > h - edge ? (drag.y - (h - edge)) / 6 : 0;
  if (dy) { window.scrollBy(0, dy); dragPlace(); }
  drag.scrollRaf = requestAnimationFrame(dragAutoScroll);
}

function dragMove(e) {
  const p = dragPoint(e);
  if (drag.timer && Math.hypot(p.x - drag.startX, p.y - drag.startY) > 8) { clearTimeout(drag.timer); drag.timer = null; }
  if (!drag.card) return;
  if (e.cancelable) e.preventDefault(); // stop the page scrolling while dragging
  drag.y = p.y;
  dragPlace();
}

function dragEnd() {
  clearTimeout(drag.timer); drag.timer = null;
  const card = drag.card;
  if (!card) return;
  drag.card = null; drag.endedAt = Date.now();
  cancelAnimationFrame(drag.scrollRaf);
  const order = [...card.parentElement.children].map((c) => +c.dataset.ei);
  const w = editing();
  const moved = order.some((ei, i) => ei !== i);
  if (w && moved) { w.entries = order.map((ei) => w.entries[ei]); save(); }
  render();
  const el = document.getElementById(`entry-${order.indexOf(+card.dataset.ei)}`);
  if (el) el.scrollIntoView({ block: 'center' });
}

document.addEventListener('touchstart', dragPrepare, { passive: true });
document.addEventListener('touchmove', dragMove, { passive: false });
document.addEventListener('touchend', dragEnd);
document.addEventListener('touchcancel', dragEnd);
document.addEventListener('mousedown', dragPrepare);
document.addEventListener('mousemove', dragMove);
document.addEventListener('mouseup', dragEnd);
document.addEventListener('contextmenu', (e) => { if (drag.card || drag.timer) e.preventDefault(); });
