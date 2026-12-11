/* MoneyCalc — one keypad, one display, two things to look at above it:
   your currencies (whatever you type, in each of them, at live rates) and the
   history tape. On a wide screen both are visible at once. */

import { press, evaluate, repair, toPlain, hasMath, createFormat } from "./engine.js";
import { nameOf, digitsOf, badgeOf, listCurrencies, isPopular, guessHomeCurrency } from "./currencies.js";
import { createRates, sourceOf } from "./rates.js";

const STORE = "moneycalc.v1";
const MIN_ROWS = 2;
const MAX_ROWS = 10;
const HISTORY = 50;
const LIVE_WINDOW = 10 * 60e3;   // "Live" only while the data is this fresh
const RETRY = 30e3;              // how soon to ask again after no source answered

const $ = (id) => document.getElementById(id);
const el = {
  app: $("app"), status: $("status"), statusText: $("statusText"),
  rows: $("rows"), add: $("add"), note: $("note"),
  tapeList: $("tapeList"), tapeEmpty: $("tapeEmpty"), tapeClear: $("tapeClear"),
  displayCur: $("displayCur"), main: $("main"), sub: $("sub"), quick: $("quick"),
  keys: $("keys"), keyDot: $("keyDot"), toast: $("toast"),
  picker: $("picker"), pickerTitle: $("pickerTitle"), pickerClose: $("pickerClose"),
  pickerSearch: $("pickerSearch"), pickerList: $("pickerList"),
  pickerEmpty: $("pickerEmpty"), pickerRemove: $("pickerRemove"),
};

const fmt = createFormat(navigator.language);
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const isCode = (c) => typeof c === "string" && /^[A-Z]{3}$/.test(c);

/* --- state ------------------------------------------------------------------ */

function defaultRows() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const home = guessHomeCurrency(zone, navigator.languages || [navigator.language]);
  return [...new Set(["USD", home, "EUR", "GBP"])].slice(0, 3);
}

function loadState() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { /* first run */ }
  const rows = Array.isArray(s.rows) ? [...new Set(s.rows.filter(isCode))].slice(0, MAX_ROWS) : [];
  const good = rows.length >= MIN_ROWS ? rows : defaultRows();
  const expr = typeof s.expr === "string" && /^[\d.+\-*/()%]{0,64}$/.test(s.expr) ? s.expr : "";
  return {
    mode: s.mode === "calc" ? "calc" : "fx",
    rows: good,
    active: good.includes(s.active) ? s.active : good[0],
    expr,
    fresh: !!s.fresh && expr !== "",
    history: Array.isArray(s.history)
      ? s.history.filter((h) => h && typeof h.e === "string" && typeof h.r === "string").slice(0, HISTORY)
      : [],
  };
}

const state = loadState();
let lastExpr = "";       // the sum just finished with "=", shown above its answer
let error = "";          // why "=" could not produce an answer
let nextRefresh = 0;
let toastTimer = 0;

function save() {
  const { mode, rows, active, expr, fresh, history } = state;
  try { localStorage.setItem(STORE, JSON.stringify({ mode, rows, active, expr, fresh, history })); } catch { /* private mode */ }
}

const rates = createRates(onRates);

/* The number on the display right now: a value, 0 for an empty display, or
   null when the expression can't be worked out (5 ÷ 0). */
function currentValue() {
  const r = evaluate(state.expr);
  return r.ok ? r.value : r.empty ? 0 : null;
}

/* --- display ---------------------------------------------------------------- */

const ERRORS = { div0: "Can't divide by zero", range: "That number is too large", syntax: "That sum isn't complete" };

function renderDisplay() {
  const text = state.expr === "" ? "0" : fmt.expression(state.expr);
  el.main.textContent = text;
  el.main.dataset.size = text.length <= 9 ? "xl" : text.length <= 14 ? "l" : text.length <= 22 ? "m" : "s";
  el.main.scrollLeft = el.main.scrollWidth;
  el.displayCur.textContent = state.active;

  const r = evaluate(state.expr);
  let sub = "";
  el.sub.classList.toggle("is-error", !!error);
  if (error) sub = ERRORS[error] || ERRORS.syntax;
  else if (state.fresh && lastExpr) sub = lastExpr + " =";
  else if (!state.fresh && r.ok && hasMath(state.expr)) sub = "= " + fmt.result(r.value);
  el.sub.textContent = sub;

  /* On a phone the Calculator tab has no room for the currency list, so one
     line carries the conversion and leads to the rest. */
  const to = state.rows.find((c) => c !== state.active);
  const v = currentValue();
  const out = v === null || !to ? null : rates.convert(v, state.active, to);
  el.quick.hidden = out === null;
  if (out !== null) {
    el.quick.innerHTML =
      `<span>${fmt.money(v, digitsOf(state.active))} ${state.active}</span>` +
      `<span class="display__eq">=</span>` +
      `<b>${fmt.money(out, digitsOf(to))} ${to}</b>` +
      `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    el.quick.setAttribute("aria-label",
      `${fmt.money(v, digitsOf(state.active))} ${state.active} is ${fmt.money(out, digitsOf(to))} ${to}. Show all currencies`);
  }
}

/* --- currency rows ---------------------------------------------------------- */

function badgeHtml(code) {
  const b = badgeOf(code);
  return `<span class="badge${b.flag ? " badge--flag" : ""}" aria-hidden="true">${escapeHtml(b.text)}</span>`;
}

function renderRows() {
  el.rows.innerHTML = state.rows.map((code) => `
    <li class="row${code === state.active ? " is-active" : ""}" data-code="${code}">
      <button type="button" class="row__cur" data-act="change" aria-label="Change currency: ${escapeHtml(nameOf(code))}">
        ${badgeHtml(code)}
        <span class="row__id"><b>${code}</b><small>${escapeHtml(nameOf(code))}</small></span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
      <button type="button" class="row__val" data-act="activate" aria-label="Type an amount in ${escapeHtml(nameOf(code))}"${code === state.active ? ' aria-current="true"' : ""}>
        <span class="row__amount"></span>
        <span class="row__sub"></span>
      </button>
    </li>`).join("");
  el.add.hidden = state.rows.length >= MAX_ROWS;
  renderAmounts(false);
  renderStatus();   // the note names any listed currency that is on a daily rate
}

/* tick: flash amounts that moved because the market did, not because a key was pressed. */
function renderAmounts(tick) {
  const v = currentValue();
  for (const row of el.rows.children) {
    const code = row.dataset.code;
    const amount = row.querySelector(".row__amount");
    const sub = row.querySelector(".row__sub");
    let text = "—";
    let hint = "";
    if (code === state.active) {
      if (v !== null) text = fmt.money(v, digitsOf(code));
    } else {
      const unit = rates.convert(1, state.active, code);
      if (unit === null) hint = rates.snapshot ? "No rate from this source" : rates.loading ? "Getting the rate…" : "No rate yet";
      else {
        if (v !== null) text = fmt.money(v * unit, digitsOf(code));
        hint = `1 ${state.active} = ${fmt.rate(unit)} ${code}` +
          (rates.isDaily(code) || rates.isDaily(state.active) ? " · daily rate" : "");
      }
    }
    const before = amount.textContent;
    if (tick && before !== text && before !== "" && before !== "—" && text !== "—") {
      amount.classList.remove("is-tick");
      void amount.offsetWidth;
      amount.classList.add("is-tick");
    }
    amount.textContent = text;
    amount.classList.toggle("is-long", text.length > 12);
    sub.textContent = hint;
  }
}

/* --- rate status ------------------------------------------------------------ */

function clock(ts, dayOnly) {
  const d = new Date(ts);
  const day = d.toLocaleDateString([], { day: "numeric", month: "short" });
  if (dayOnly) return day;
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? time : day + ", " + time;
}

function renderStatus() {
  const s = rates.snapshot;
  const source = s && sourceOf(s.source);
  const when = s ? clock(s.ts, source.dayOnly) : "";
  const offline = navigator.onLine === false;
  let tone, text;
  if (!s) [tone, text] = rates.loading ? ["load", "Loading rates…"] : ["bad", "No rates · tap to retry"];
  else if (offline) [tone, text] = ["off", "Offline · " + when];
  else if (rates.failed) [tone, text] = ["off", "Not updating · " + when];
  else if (source.live && Date.now() - s.ts < LIVE_WINDOW) [tone, text] = ["live", "Live · " + when];
  else [tone, text] = ["day", (source.live ? "Updated " : "Daily rate · ") + when];
  el.status.dataset.tone = tone;
  el.status.classList.toggle("is-busy", rates.loading);
  el.statusText.textContent = text;

  if (!s) {
    el.note.textContent = rates.loading
      ? "Getting today's exchange rates…"
      : "Couldn't reach any exchange-rate source. The calculator still works — check your connection and tap the status above to try again.";
    return;
  }
  const link = `<a href="${source.site}" target="_blank" rel="noopener">${escapeHtml(source.label)}</a>`;
  let lead;
  if (tone === "off") {
    lead = (offline ? "You're offline" : "The live rate sources aren't answering right now") +
      `, so these are the last rates this device saved: from ${link}, ${escapeHtml(when)}.`;
  } else if (tone === "live") {
    lead = `Mid-market rates from ${link}, refreshed ${source.every > 60e3 ? "every few minutes" : "every minute"} while this is open.`;
  } else if (source.live) lead = `Mid-market rates from ${link}, last updated ${escapeHtml(when)}.`;
  else lead = `Mid-market rates from ${link}, which updates once a day.`;

  /* Say so when a currency on the list is on the once-a-day figure instead. */
  const slow = state.rows.filter((c) => rates.isDaily(c));
  const other = slow.length && sourceOf(s.dailySource);
  if (other) {
    lead += ` ${slow.join(", ")} ${slow.length > 1 ? "use" : "uses"} the once-a-day rate from ` +
      `<a href="${other.site}" target="_blank" rel="noopener">${escapeHtml(other.label)}</a>.`;
  }
  el.note.innerHTML = lead + " Banks, cards and exchange counters add their own margin, so expect to get a little less.";
}

function onRates() {
  renderStatus();
  renderAmounts(true);
  renderDisplay();
  if (rates.loading) return;
  const s = rates.snapshot;
  nextRefresh = Date.now() + (rates.failed || !s ? RETRY : sourceOf(s.source).every);
}

function refreshIfDue(force) {
  if (document.hidden || navigator.onLine === false) return;
  if (force || Date.now() >= nextRefresh) rates.refresh();
}

/* --- history tape ----------------------------------------------------------- */

function renderTape() {
  el.tapeList.innerHTML = state.history.map((h, i) => `
    <li><button type="button" data-i="${i}" aria-label="Use ${escapeHtml(fmt.result(Number(h.r)))}">
      <span class="tape__expr">${escapeHtml(fmt.expression(h.e))} =</span>
      <span class="tape__result">${escapeHtml(fmt.result(Number(h.r)))}</span>
    </button></li>`).join("");
  el.tapeEmpty.hidden = state.history.length > 0;
  el.tapeList.hidden = state.history.length === 0;
  el.tapeClear.hidden = state.history.length === 0;
}

/* --- actions ---------------------------------------------------------------- */

function update() {
  renderDisplay();
  renderAmounts(false);
  save();
}

function handleKey(key) {
  if (key === "=") return equals();
  error = "";
  const next = press(state, key);
  if (next.expr !== state.expr || next.fresh !== state.fresh) lastExpr = "";
  state.expr = next.expr;
  state.fresh = next.fresh;
  update();
}

function equals() {
  const r = evaluate(state.expr);
  if (r.empty) return;
  if (!r.ok) {
    error = r.error;
    renderDisplay();
    return;
  }
  error = "";
  const answer = toPlain(r.value);
  if (hasMath(state.expr) && !state.fresh) {
    const done = repair(state.expr);
    lastExpr = fmt.expression(done);
    state.history.unshift({ e: done, r: answer });
    state.history.length = Math.min(state.history.length, HISTORY);
    renderTape();
  }
  state.expr = answer;
  state.fresh = true;
  update();
}

function setMode(mode) {
  state.mode = mode;
  el.app.dataset.mode = mode;
  for (const tab of document.querySelectorAll(".tabs [role=tab]")) {
    tab.setAttribute("aria-selected", String(tab.dataset.mode === mode));
  }
  save();
}

/* Typing moves to another currency; the amount on screen comes along, already
   converted, ready to be replaced by the first digit typed. */
function activate(code) {
  if (code === state.active) return;
  const v = currentValue();
  const moved = v === null ? null : rates.convert(v, state.active, code);
  state.active = code;
  error = "";
  lastExpr = "";
  if (moved === null || moved === 0) {
    state.expr = "";
    state.fresh = false;
  } else {
    const d = Math.max(digitsOf(code), 2);
    const rounded = Number(moved.toFixed(d));
    state.expr = toPlain(rounded !== 0 ? rounded : moved);
    state.fresh = true;
  }
  renderRows();
  update();
}

function toast(message) {
  el.toast.textContent = message;
  el.toast.classList.add("is-on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove("is-on"), 1800);
}

async function copyResult() {
  const v = currentValue();
  if (v === null) return;
  const text = toPlain(v);
  try {
    await navigator.clipboard.writeText(text);
    toast("Copied " + fmt.result(v));
  } catch {
    toast("Couldn't copy on this device");
  }
}

/* --- currency picker -------------------------------------------------------- */

let pick = null;   // { replace: code } to change a row, or {} to add one; byPointer if opened by tap or click

function openPicker(target) {
  pick = target;
  const replacing = target.replace;
  el.pickerTitle.textContent = replacing ? "Change " + replacing + " to…" : "Add a currency";
  el.pickerRemove.hidden = !replacing || state.rows.length <= MIN_ROWS;
  el.pickerRemove.textContent = replacing ? "Remove " + replacing + " from my list" : "";
  el.pickerSearch.value = "";

  const all = listCurrencies(rates.snapshot && rates.snapshot.rates, state.rows);
  const item = (c) => `
    <li data-search="${escapeHtml(c.search)}">
      <button type="button" data-code="${c.code}"${c.code === replacing ? ' aria-current="true"' : ""}>
        ${badgeHtml(c.code)}
        <span class="picker__id"><b>${c.code}</b><small>${escapeHtml(c.name)}</small></span>
        ${state.rows.includes(c.code) ? '<span class="picker__on">On your list</span>' : ""}
      </button>
    </li>`;
  const popular = all.filter((c) => isPopular(c.code));
  const rest = all.filter((c) => !isPopular(c.code));
  el.pickerList.innerHTML =
    `<li class="picker__label" role="presentation">Popular</li>` + popular.map(item).join("") +
    (rest.length ? `<li class="picker__label" role="presentation">All currencies</li>` + rest.map(item).join("") : "");
  filterPicker();
  el.picker.showModal();
  el.pickerList.scrollTop = 0;
  /* On a touch screen, focusing the search box would cover half the list with the keyboard. */
  if (matchMedia("(pointer: fine)").matches) el.pickerSearch.focus();
  else el.pickerClose.focus();
}

function filterPicker() {
  const q = el.pickerSearch.value.trim().toLowerCase();
  let shown = 0;
  for (const li of el.pickerList.children) {
    if (li.classList.contains("picker__label")) { li.hidden = q !== ""; continue; }
    const hit = q === "" || li.dataset.search.includes(q);
    li.hidden = !hit;
    if (hit) shown++;
  }
  el.pickerEmpty.hidden = shown > 0;
  el.pickerList.hidden = shown === 0;
}

function choose(code) {
  const { replace } = pick;
  const at = state.rows.indexOf(code);
  if (replace) {
    const from = state.rows.indexOf(replace);
    /* Picking one that is already listed swaps the two rows rather than doubling it. */
    if (at >= 0) state.rows[at] = replace;
    state.rows[from] = code;
    if (state.active === replace) state.active = code;
    else if (state.active === code) state.active = replace;
  } else if (at < 0) {
    state.rows.push(code);
  }
  el.picker.close();
  renderRows();
  update();
  if (!replace) el.rows.querySelector(`[data-code="${code}"]`).scrollIntoView({ block: "nearest" });
}

function removeRow(code) {
  if (state.rows.length <= MIN_ROWS) return;
  state.rows = state.rows.filter((c) => c !== code);
  if (state.active === code) state.active = state.rows[0];
  el.picker.close();
  renderRows();
  update();
}

/* --- wiring ----------------------------------------------------------------- */

el.keys.addEventListener("click", (e) => {
  const key = e.target.closest("[data-key]");
  if (key) handleKey(key.dataset.key);
});

/* Enter is "=", except right after moving to a button with Tab or a click,
   when it should press that button. Once a sum is being typed, Enter is "="
   again — wherever the focus was left (a row just tapped, or "Add currency"
   after the picker closed). */
let typedSinceFocus = false;
document.addEventListener("focusin", () => { typedSinceFocus = false; });

document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || el.picker.open) return;
  const focus = document.activeElement;
  const onControl = !typedSinceFocus && focus && focus !== document.body &&
    !el.keys.contains(focus) && focus.matches("button, a, input");
  let key = null;
  if (/^[0-9+\-*/%()]$/.test(e.key)) key = e.key;
  else if (e.key === "." || e.key === ",") key = ".";
  else if (e.key === "x" || e.key === "X" || e.key === "×") key = "*";
  else if (e.key === "÷" || e.key === ":") key = "/";
  else if (e.key === "=") key = "=";
  else if (e.key === "Enter" && !onControl) key = "=";
  else if (e.key === "Backspace") key = "back";
  else if (e.key === "Escape" || e.key === "Delete") key = "clear";
  if (!key) return;
  e.preventDefault();
  typedSinceFocus = key !== "=";
  handleKey(key);
});

document.querySelector(".tabs").addEventListener("click", (e) => {
  const tab = e.target.closest("[data-mode]");
  if (tab) setMode(tab.dataset.mode);
});

el.rows.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const code = btn.closest(".row").dataset.code;
  if (btn.dataset.act === "change") openPicker({ replace: code, byPointer: e.detail > 0 });
  else activate(code);
});

el.add.addEventListener("click", (e) => openPicker({ byPointer: e.detail > 0 }));

/* A button pressed with a finger or the mouse gives the focus back, so that
   typing a sum afterwards doesn't light a focus ring on it. Buttons reached
   with Tab keep the focus, as keyboard users expect. */
const dropFocus = () => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); };
document.addEventListener("click", (e) => { if (e.detail > 0 && !el.picker.open) dropFocus(); });
el.picker.addEventListener("close", () => { if (pick && pick.byPointer) dropFocus(); });
el.status.addEventListener("click", () => {
  if (navigator.onLine === false) toast("You're offline — showing saved rates");
  rates.refresh().then((ok) => { if (!ok) toast("Couldn't reach a rate source"); });
});
el.main.addEventListener("click", copyResult);
el.quick.addEventListener("click", () => setMode("fx"));

el.tapeList.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-i]");
  if (!btn) return;
  const h = state.history[Number(btn.dataset.i)];
  state.expr = h.r;
  state.fresh = true;
  error = "";
  lastExpr = fmt.expression(h.e);
  update();
});
el.tapeClear.addEventListener("click", () => {
  state.history = [];
  renderTape();
  save();
});

el.pickerSearch.addEventListener("input", filterPicker);
el.pickerSearch.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  const first = el.pickerList.querySelector("li:not([hidden]) [data-code]");
  if (first) choose(first.dataset.code);
});
el.pickerList.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-code]");
  if (btn) choose(btn.dataset.code);
});
el.pickerClose.addEventListener("click", () => el.picker.close());
el.pickerRemove.addEventListener("click", () => removeRow(pick.replace));
el.picker.addEventListener("click", (e) => { if (e.target === el.picker) el.picker.close(); });

document.addEventListener("visibilitychange", () => refreshIfDue(false));
window.addEventListener("online", () => refreshIfDue(true));
window.addEventListener("offline", renderStatus);
setInterval(() => { renderStatus(); refreshIfDue(false); }, 15e3);

/* --- start ------------------------------------------------------------------ */

el.keyDot.textContent = fmt.decimal;
setMode(state.mode);
renderRows();
renderTape();
renderDisplay();
renderStatus();
rates.refresh();

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
