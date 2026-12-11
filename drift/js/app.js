/* Drift Garage — moving between screens, the pop-up sheets, and everything a
   tap or a typed value does. */
(function () {
  "use strict";
  const DG = window.DG, esc = DG.esc, V = DG.views, icon = DG.ui.icon;
  const $ = (id) => document.getElementById(id);
  const viewEl = $("view"), barEl = $("appbar"), tabsEl = $("tabs"), sheetEl = $("sheet"), toastEl = $("toast");

  /* Inside another page (a Claude artifact) the back button belongs to the host,
     so the phone's history is only used when the app runs on its own. */
  const framed = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();
  const useHistory = !framed && !!(window.history && history.pushState);
  const claude = window.claude && typeof window.claude.use === "function" ? window.claude : null;
  DG.env = { framed, claude: !!claude, downloads: null };

  /* ---------- screens and sheets stack up as layers ---------- */
  let layers = [];
  let sheetOpts = null;
  let stale = false;
  const routeLayer = () => { for (let i = layers.length - 1; i >= 0; i--) if (layers[i].route) return layers[i]; return layers[0]; };
  const route = () => routeLayer().route;
  const topIsSheet = () => layers.length && !!layers[layers.length - 1].sheet;

  function stopGames() { if (DG.game) DG.game.stop(); if (DG.drag) DG.drag.stop(); }
  function render(opts) {
    const r = route();
    stopGames();
    const scroll = opts && opts.keep ? viewEl.scrollTop : (opts && opts.scroll) || 0;
    barEl.innerHTML = V.appbar(r);
    const t = V.tabs(r);
    tabsEl.innerHTML = t; tabsEl.hidden = !t;
    document.body.classList.toggle("no-tabs", !t);
    viewEl.innerHTML = V[r.view](r);
    viewEl.scrollTop = scroll;
    document.body.dataset.view = r.view;
    stale = false;
    if (r.view === "play") {
      const el = $("play"), hooks = { onQuit: back };
      if (r.mode === "drag") DG.drag.mount(el, r, hooks); else DG.game.mount(el, r, hooks);
    }
  }
  const refresh = () => render({ keep: true });
  /* Redraw after switching a tab inside a page: stay put, but never deeper than the tab strip. */
  function renderAtTabs() {
    const seg = viewEl.querySelector(".seg");
    render({ scroll: seg ? Math.max(0, Math.min(viewEl.scrollTop, seg.offsetTop - 8)) : 0 });
  }

  /* The layers change at once; the browser's history catches up in order. A
     history.back() we asked for lands later as a popstate, so anything that
     has to follow it (a push, a replace) waits in line until it has. */
  let pendingBack = 0, backTimer = 0;
  const queued = [];
  function flushHist() {
    pendingBack = 0; clearTimeout(backTimer);
    while (queued.length) { try { queued.shift()(); } catch (e) { /* stay in-page */ } }
  }
  function hist(op) {
    if (!useHistory) return;
    if (pendingBack) queued.push(op); else { try { op(); } catch (e) { /* stay in-page */ } }
  }
  function histBack() {
    if (!useHistory) return;
    pendingBack++; clearTimeout(backTimer); backTimer = setTimeout(flushHist, 700);
    try { history.back(); } catch (e) { flushHist(); }
  }
  function pushHist() { const d = layers.length - 1; hist(() => history.pushState({ d }, "")); }
  function go(r) {
    flushNotes();
    routeLayer().scroll = viewEl.scrollTop;
    layers.push({ route: r }); pushHist(); render();
  }
  function swap(r) {
    layers = [{ route: r }];
    hist(() => history.replaceState({ d: 0 }, ""));
    render();
  }
  function dropLayer() {
    if (layers.length <= 1) return;
    const gone = layers.pop();
    if (gone.sheet) { closeSheetDom(); if (stale) refresh(); return; }
    render({ scroll: routeLayer().scroll });
  }
  function back() {
    if (layers.length <= 1) return;
    flushNotes(); dropLayer(); histBack();
  }
  window.addEventListener("popstate", (e) => {
    if (pendingBack) { if (--pendingBack === 0) flushHist(); return; }
    const d = e.state && typeof e.state.d === "number" ? e.state.d : 0;
    flushNotes();
    while (layers.length - 1 > d && layers.length > 1) dropLayer();
  });

  /* ---------- sheets ---------- */
  function closeSheetDom() { sheetEl.hidden = true; sheetEl.innerHTML = ""; sheetOpts = null; }
  function closeSheet() {
    if (!topIsSheet()) return;
    layers.pop(); closeSheetDom(); histBack();
  }
  function openSheet(html, opts) {
    if (!topIsSheet()) { layers.push({ sheet: true }); pushHist(); }
    sheetOpts = opts || {};
    sheetEl.innerHTML = `<div class="sheet__back" data-act="sheet-close"></div><div class="sheet__card" role="dialog" aria-modal="true" aria-labelledby="sheet-title" tabindex="-1">${html}</div>`;
    sheetEl.hidden = false;
    const first = sheetEl.querySelector("[data-focus]") || sheetEl.querySelector(".sheet__card");
    try { first.focus({ preventScroll: true }); } catch (e) { /* older browsers */ }
  }
  const head = (title) => `<header class="sheet__head"><h2 id="sheet-title">${esc(title)}</h2><button type="button" class="iconbtn" data-act="sheet-close" aria-label="Close">✕</button></header>`;

  function fieldHtml(f) {
    const id = "f-" + f.name;
    const common = `id="${id}" name="${f.name}"${f.required ? " required" : ""}${f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ""}${f.focus ? " data-focus" : ""}${f.max ? ` maxlength="${f.max}"` : ""}`;
    if (f.type === "checkbox") return `<label class="check field--wide"><input type="checkbox" id="${id}" name="${f.name}" ${f.value ? "checked" : ""}> ${esc(f.label)}</label>`;
    let control;
    if (f.type === "select") control = `<select class="input input--select" ${common}>${f.options.map((o) => `<option value="${esc(o[0])}" ${String(f.value == null ? "" : f.value) === String(o[0]) ? "selected" : ""}>${esc(o[1])}</option>`).join("")}</select>`;
    else if (f.type === "textarea") control = `<textarea class="input input--area" rows="${f.rows || 3}" ${common}>${esc(f.value || "")}</textarea>`;
    else control = `<input class="input" type="${f.type === "date" ? "date" : "text"}"${f.type === "number" ? ` inputmode="${f.signed ? "text" : "decimal"}"` : ""} value="${esc(f.value == null ? "" : f.value)}" autocomplete="off" ${common}>`;
    return `<label class="field ${f.half ? "" : "field--wide"}"><span>${esc(f.label)}</span>${control}${f.hint ? `<small>${esc(f.hint)}</small>` : ""}</label>`;
  }
  /* A form in a sheet. onSubmit gets the values; return a string to show it as an error. */
  function formSheet(o) {
    openSheet(`<form class="sheet__form" novalidate>${head(o.title)}
      <div class="sheet__body">${o.intro ? `<p class="hint">${o.intro}</p>` : ""}<div class="fields">${o.fields.map(fieldHtml).join("")}</div><p class="sheet__err" id="sheet-err" role="alert" hidden></p></div>
      <footer class="sheet__foot">${o.remove ? `<button type="button" class="btn btn--danger" data-act="sheet-remove">${esc(o.remove.label)}</button>` : ""}<span class="grow"></span>
        <button type="button" class="btn btn--quiet" data-act="sheet-close">Cancel</button><button type="submit" class="btn btn--primary">${esc(o.submit || "Save")}</button></footer></form>`, o);
  }
  function confirmSheet(o) {
    openSheet(`<div class="sheet__form">${head(o.title)}<div class="sheet__body"><p>${esc(o.text)}</p></div>
      <footer class="sheet__foot"><span class="grow"></span><button type="button" class="btn btn--quiet" data-act="sheet-close">Cancel</button>
      <button type="button" class="btn ${o.danger ? "btn--danger" : "btn--primary"}" data-act="sheet-yes" data-focus>${esc(o.yes)}</button></footer></div>`, o);
  }
  function menuSheet(title, items) {
    openSheet(`<div class="sheet__form">${head(title)}<div class="sheet__body sheet__body--menu">${items.map((it, i) => `<button type="button" class="menuitem ${it.danger ? "is-danger" : ""}" data-act="sheet-menu" data-i="${i}">${esc(it.label)}${it.hint ? `<small>${esc(it.hint)}</small>` : ""}</button>`).join("")}</div></div>`, { items });
  }
  function textSheet(title, text, hint) {
    openSheet(`<div class="sheet__form">${head(title)}<div class="sheet__body">${hint ? `<p class="hint">${esc(hint)}</p>` : ""}
      <textarea class="input input--area input--code" id="sheet-text" rows="8" readonly data-focus>${esc(text)}</textarea></div>
      <footer class="sheet__foot"><span class="grow"></span><button type="button" class="btn btn--primary" data-act="sheet-copy">Copy</button><button type="button" class="btn btn--quiet" data-act="sheet-close">Done</button></footer></div>`, { text });
    const ta = $("sheet-text"); if (ta) { try { ta.select(); } catch (e) { /* fine */ } }
  }
  function sheetError(msg) { const el = $("sheet-err"); if (el) { el.textContent = msg; el.hidden = false; } }

  let toastT;
  function toast(msg) {
    toastEl.textContent = msg; toastEl.classList.add("is-on");
    clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove("is-on"), 2800);
  }
  async function copyText(text, okMsg, title, hint) {
    try { await navigator.clipboard.writeText(text); toast(okMsg); }
    catch (e) { textSheet(title || "Copy this text", text, hint || "Copying was blocked here. Select the text and copy it yourself."); }
  }
  async function saveFile(name, text) {
    const fallback = () => textSheet("Backup text", text, "A file could not be saved here. Copy this text and keep it somewhere safe. Paste a backup brings it back.");
    if (claude) {
      const dl = DG.env.downloads;
      if (!dl) return fallback();
      try { await dl.save({ filename: name, data: text }); toast("Backup saved"); }
      catch (e) { if (!e || e.code !== "declined") fallback(); }
      return;
    }
    try {
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const a = document.createElement("a"); a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast("Backup file saved to your downloads");
    } catch (e) { fallback(); }
  }
  const numOr = (v, d) => { const n = parseFloat(String(v == null ? "" : v).replace(",", ".").replace("−", "-")); return Number.isFinite(n) ? n : d; };
  const today = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };

  /* ---------- helpers for the screen you are on ---------- */
  const curCar = () => DG.car(route().id);
  const curTune = () => DG.tune(curCar(), route().tune);

  function carForm(car) {
    const s = DG.state;
    formSheet({
      title: car ? "Car details" : "New car", submit: car ? "Save" : "Add to garage",
      fields: [
        { name: "name", label: "Name", value: car ? car.name : "", required: true, placeholder: "What you call it", focus: !car, max: 60 },
        { name: "base", label: "Base car", value: car ? car.base : "", placeholder: "The model it starts from", max: 60 },
        { name: "number", label: "Door number", value: car ? car.number : "", half: true, max: 3, placeholder: "86" },
        { name: "drive", label: "Drive", type: "select", half: true, value: car ? car.drive : "RWD", options: [["", "Not set"], ["RWD", "RWD"], ["AWD", "AWD"], ["FWD", "FWD"]] },
        { name: "power", label: "Power, hp", type: "number", half: true, value: car && car.power ? car.power : "" },
        { name: "torque", label: "Torque, Nm", type: "number", half: true, value: car && car.torque ? car.torque : "" },
        { name: "weight", label: "Weight, kg", type: "number", half: true, value: car && car.weight ? car.weight : "" },
        { name: "folder", label: "Group", type: "select", half: true, value: car ? car.folder : (route().folder && !/^(all|fav)$/.test(route().folder) ? route().folder : ""), options: [["", "None"]].concat(s.folders.map((f) => [f.id, f.name])) },
        { name: "notes", label: "Notes", type: "textarea", value: car ? car.notes : "", placeholder: "Anything worth remembering about this build" }
      ],
      onSubmit(v) {
        const name = v.name.trim();
        if (!name) return "Give the car a name.";
        const data = { name, base: v.base.trim(), number: v.number.trim(), drive: v.drive, power: numOr(v.power, 0), torque: numOr(v.torque, 0), weight: numOr(v.weight, 0), folder: v.folder, notes: v.notes.trim() };
        if (car) {
          Object.assign(car, data); car.look.number = data.number; delete car.example;
          DG.saveCar(car); closeSheet(); refresh();
        } else {
          const c = DG.addCar(Object.assign(data, { look: Object.assign({}, DG.art.DEFAULT_LOOK, { number: data.number, color: DG.ui.PAINTS[Math.floor(Math.random() * DG.ui.PAINTS.length)] }) }));
          closeSheet(); go({ view: "car", id: c.id, tab: "look" });
          toast("Added. Pick its look, then give it a tune.");
        }
      }
    });
  }
  function tuneForm(car, t) {
    const fields = [
      { name: "name", label: "Name", value: t ? t.name : "", required: true, placeholder: "Tight and snappy", focus: !t, max: 60 },
      { name: "track", label: "Track or use", value: t ? t.track : "", placeholder: "Where this one works", max: 60 }
    ];
    if (!t) fields.push({ name: "from", label: "Start from", type: "select", value: "", options: [["", "The starting numbers"]].concat(car.tunes.map((x) => [x.id, "A copy of " + x.name])) });
    formSheet({
      title: t ? "Tune name" : "New tune", submit: t ? "Save" : "Create", fields,
      onSubmit(v) {
        const name = v.name.trim();
        if (!name) return "Give the tune a name.";
        if (t) { t.name = name; t.track = v.track.trim(); DG.saveCar(car); closeSheet(); refresh(); return; }
        const nt = DG.newTune(car, name, DG.tune(car, v.from));
        nt.track = v.track.trim(); DG.saveCar(car);
        closeSheet(); go({ view: "tune", id: car.id, tune: nt.id, mode: "adjust" });
      }
    });
  }
  function partForm(car, p, group, slot) {
    const groups = DG.state.slots.map((g) => [g.group, g.group]).concat([["", "Other"]]);
    formSheet({
      title: p ? "Part" : slot ? slot : "Add a part", submit: "Save",
      fields: [
        { name: "group", label: "Group", type: "select", half: true, value: p ? p.group : group || "", options: groups },
        { name: "slot", label: "Slot", half: true, value: p ? p.slot : slot || "", placeholder: "Turbo", max: 40 },
        { name: "name", label: "Part", value: p ? p.name : "", required: true, placeholder: "Brand and model", focus: !p, max: 60 },
        { name: "stage", label: "Level or stage", half: true, value: p ? p.stage : "", placeholder: "Stage 2", max: 20 },
        { name: "cost", label: "Price" + (DG.state.settings.currency ? ", " + DG.state.settings.currency : ""), type: "number", half: true, value: p && p.cost ? p.cost : "" },
        { name: "owned", label: "Fitted on the car (leave off for parts you still want to buy)", type: "checkbox", value: p ? p.owned : false },
        { name: "note", label: "Note", value: p ? p.note : "", max: 120 }
      ],
      remove: p ? { label: "Back to stock" } : null,
      onRemove() { car.parts = car.parts.filter((x) => x !== p); DG.saveCar(car); closeSheet(); refresh(); },
      onSubmit(v) {
        if (!v.name.trim()) return "Name the part.";
        const data = { group: v.group, slot: v.slot.trim(), name: v.name.trim(), stage: v.stage.trim(), cost: Math.max(0, numOr(v.cost, 0)), owned: !!v.owned, note: v.note.trim() };
        if (p) Object.assign(p, data); else car.parts.push(Object.assign({ id: DG.uid() }, data));
        DG.saveCar(car); closeSheet(); refresh();
      }
    });
  }
  function logForm(car, l) {
    formSheet({
      title: l ? "Log entry" : "New log entry", submit: "Save",
      fields: [
        { name: "date", label: "Date", type: "date", half: true, value: l ? l.date : today() },
        { name: "track", label: "Track", half: true, value: l ? l.track : "", max: 60 },
        { name: "result", label: "How it went", value: l ? l.result : "", required: true, placeholder: "Score, placing or a few words", focus: !l, max: 80 },
        { name: "tune", label: "Tune used", type: "select", value: l ? l.tune : (car.tunes.find((t) => t.inUse) || {}).name || "", options: [["", "Not noted"]].concat(car.tunes.map((t) => [t.name, t.name])).concat(l && l.tune && !car.tunes.some((t) => t.name === l.tune) ? [[l.tune, l.tune]] : []) },
        { name: "note", label: "What you changed or noticed", type: "textarea", value: l ? l.note : "" }
      ],
      remove: l ? { label: "Delete entry" } : null,
      onRemove() { car.log = car.log.filter((x) => x !== l); DG.saveCar(car); closeSheet(); refresh(); },
      onSubmit(v) {
        if (!v.result.trim()) return "Say how it went, even in a word.";
        const data = { date: v.date, track: v.track.trim(), result: v.result.trim(), tune: v.tune, note: v.note.trim() };
        if (l) Object.assign(l, data); else car.log.push(Object.assign({ id: DG.uid() }, data));
        DG.saveCar(car); closeSheet(); refresh();
      }
    });
  }
  function folderForm(f) {
    formSheet({
      title: f ? "Rename group" : "New group", submit: "Save",
      intro: f ? "" : "Groups sort your garage: competition cars, street builds, a wish list.",
      fields: [{ name: "name", label: "Name", value: f ? f.name : "", required: true, focus: true, max: 24, placeholder: "Competition" }],
      remove: f ? { label: "Delete group" } : null,
      onRemove() {
        DG.state.folders = DG.state.folders.filter((x) => x !== f);
        DG.state.cars.forEach((c) => { if (c.folder === f.id) { c.folder = ""; DG.saveCar(c); } });
        DG.saveMeta(); route().folder = "all"; closeSheet(); refresh();
      },
      onSubmit(v) {
        const name = v.name.trim();
        if (!name) return "Give the group a name.";
        if (f) f.name = name; else { const nf = { id: DG.uid(), name }; DG.state.folders.push(nf); route().folder = nf.id; }
        DG.saveMeta(); closeSheet(); refresh();
        if (!f) toast("Group made. Put cars in it from each car's Details.");
      }
    });
  }
  function fieldForm(secId, fid) {
    const sec = DG.state.template.find((s) => s.id === secId); if (!sec) return;
    const f = sec.fields.find((x) => x.id === fid) || null;
    formSheet({
      title: f ? "Setting" : "New setting in " + sec.name, submit: "Save",
      fields: [
        { name: "name", label: "Name, as the game shows it", value: f ? f.name : "", required: true, focus: !f, max: 40 },
        { name: "unit", label: "Unit", half: true, value: f ? f.unit : "", placeholder: "psi, °, %", max: 8 },
        { name: "step", label: "Step", type: "number", half: true, value: f ? f.step : 1 },
        { name: "min", label: "Lowest", type: "number", signed: true, half: true, value: f ? f.min : 0 },
        { name: "max", label: "Highest", type: "number", signed: true, half: true, value: f ? f.max : 100 },
        { name: "def", label: "Starting value", type: "number", signed: true, half: true, value: f ? f.def : 50 },
        { name: "axle", label: "Separate front and rear values", type: "checkbox", value: f ? f.axle : false }
      ],
      remove: f ? { label: "Delete setting" } : null,
      onRemove() { sec.fields = sec.fields.filter((x) => x !== f); DG.saveMeta(); closeSheet(); refresh(); },
      onSubmit(v) {
        const name = v.name.trim();
        if (!name) return "Name the setting.";
        const min = numOr(v.min, 0), max = numOr(v.max, 100), step = Math.abs(numOr(v.step, 1));
        if (!(max > min)) return "Highest has to be more than lowest.";
        if (!(step > 0) || step > max - min) return "Step has to be more than zero and fit inside the range.";
        const def = Math.min(max, Math.max(min, numOr(v.def, min)));
        const data = { name, unit: v.unit.trim(), min, max, step, def, axle: !!v.axle };
        if (data.axle) data.defR = f && f.defR != null ? Math.min(max, Math.max(min, f.defR)) : def;
        if (f) { Object.assign(f, data); if (!data.axle) delete f.defR; }
        else sec.fields.push(Object.assign({ id: "f" + DG.uid(), on: true }, data));
        DG.saveMeta(); closeSheet(); refresh();
      }
    });
  }
  function nameForm(title, value, label, onSave, remove) {
    formSheet({
      title, submit: "Save", fields: [{ name: "name", label: label || "Name", value, required: true, focus: true, max: 40 }],
      remove: remove ? { label: remove.label } : null, onRemove: remove ? remove.run : null,
      onSubmit(v) { const name = v.name.trim(); if (!name) return "Type a name."; onSave(name); DG.saveMeta(); closeSheet(); refresh(); }
    });
  }
  function restore(text) {
    try {
      JSON.parse(String(text).trim());
    } catch (e) { toast("That is not a Drift Garage backup."); return; }
    menuSheet("Restore this backup", [
      { label: "Add its cars to my garage", hint: "Keeps what you have. A car that is in both gets the backup's version.", run() { try { toast(DG.importText(text, "add") + " cars brought in"); } catch (e) { toast(e.message); } refresh(); } },
      { label: "Replace my whole garage", hint: "Everything here now is swapped for the backup, settings included.", danger: true, run() { try { toast("Garage restored: " + DG.importText(text, "replace") + " cars"); } catch (e) { toast(e.message); } swap({ view: "garage" }); } }
    ]);
  }
  async function readPhoto(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("unreadable")); i.src = url; });
      const tries = [[960, 0.8], [800, 0.72], [640, 0.66], [480, 0.6]];
      for (let n = 0; n < tries.length; n++) {
        const k = Math.min(1, tries[n][0] / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        const data = c.toDataURL("image/jpeg", tries[n][1]);
        if (data.length < 180000) return data;
      }
      throw new Error("too big");
    } finally { URL.revokeObjectURL(url); }
  }

  /* live updates while a slider moves: no full redraw, the thumb must not jump */
  function showValue(f, side, v) {
    const key = f.id + "-" + (side || "x");
    const n = $("n-" + key), r = $("r-" + key);
    if (n && document.activeElement !== n) n.value = (+v).toFixed(DG.decimals(f.step));
    if (r && document.activeElement !== r) r.value = v;
    if ((f.id === "camber" || f.id === "height") && (side === "f" || side === "r")) {
      const t = curTune(), cam = DG.field("camber"), h = DG.field("height");
      const box = $("axle-" + side);
      if (box && t && cam) {
        let ht = 0.5;
        if (h && h.on !== false) { const hv = +DG.val(t, h, side); ht = Number.isFinite(hv) ? (hv - +h.min) / ((+h.max - +h.min) || 1) : 0.5; }
        box.innerHTML = DG.art.axle(DG.val(t, cam, side), ht, (side === "f" ? "Front" : "Rear") + " axle");
        const lab = $("axle-" + side + "-v"); if (lab) lab.textContent = DG.fmt(cam, DG.val(t, cam, side)) + "°";
      }
    }
  }
  function setLook(car, k, v) {
    if (k === "showNumber") v = v === "true" || v === true;
    else if (k === "tint" || k === "stance" || k === "wheelSize") v = +v;
    car.look[k] = v;
    if (k === "number") car.number = String(v);
  }
  function redrawHero(car) { const h = $("hero"); if (h) h.innerHTML = DG.ui.plate(car, "plate--hero"); }

  /* ---------- taps ---------- */
  const ACT = {
    nav(el) { swap({ view: el.dataset.view }); },
    back() { back(); },
    "sheet-close"() { closeSheet(); },
    "sheet-yes"() { const o = sheetOpts; closeSheet(); if (o && o.onYes) o.onYes(); },
    "sheet-remove"() { if (sheetOpts && sheetOpts.onRemove) sheetOpts.onRemove(); },
    "sheet-menu"(el) { const it = sheetOpts && sheetOpts.items && sheetOpts.items[+el.dataset.i]; closeSheet(); if (it) it.run(); },
    "sheet-copy"() { const t = sheetOpts && sheetOpts.text; const ta = $("sheet-text"); if (ta) { try { ta.select(); } catch (e) { /* fine */ } } try { navigator.clipboard.writeText(t || "").then(() => toast("Copied"), () => toast("Select the text and copy it yourself")); } catch (e) { toast("Select the text and copy it yourself"); } },

    "drive-car"(el) { DG.game.setPref("car", el.dataset.id); refresh(); },
    "drive-track"(el) { DG.game.setPref("track", el.dataset.id); refresh(); },
    "drive-diff"(el) { DG.game.setPref("diff", el.dataset.id); refresh(); },
    "drive-view"(el) { DG.game.setPref("view", el.dataset.id === "top" ? "top" : "3d"); refresh(); },
    "drive-this"() { const c = curCar(); if (!c) return; DG.game.setPref("car", c.id); go({ view: "drive", pushed: true }); },
    "drive-go"(el) {
      const ch = DG.ui.driveChoice(); if (!ch.car) return;
      go({ view: "play", mode: el.dataset.mode, track: ch.p.track, diff: ch.p.diff, car: ch.car.id, tune: ch.tune ? ch.tune.id : "" });
    },

    "open-car"(el) { go({ view: "car", id: el.dataset.id, tab: "tunes" }); },
    "new-car"() { carForm(null); },
    "edit-car"() { const c = curCar(); if (c) carForm(c); },
    fav(el) { const c = DG.car(el.dataset.id); if (!c) return; c.fav = !c.fav; DG.saveCar(c); refresh(); },
    "car-tab"(el) { route().tab = el.dataset.tab; renderAtTabs(); },
    "car-menu"() {
      const c = curCar(); if (!c) return;
      menuSheet(c.name, [
        { label: "Duplicate this car", hint: "Parts, look and tunes all come along.", run() { const d = DG.duplicateCar(c.id); layers.pop(); layers.push({ route: { view: "car", id: d.id, tab: "tunes" } }); render(); toast("You are now on the copy"); } },
        { label: "Copy a car code to share", hint: "A friend pastes it into their Drift Garage to get this build.", run() { copyText(DG.carCode(c), "Car code copied", "Car code", "Send this whole code to a friend. They add it under Settings, Add a car from a friend's code."); } },
        { label: "Delete this car", danger: true, run() { confirmSheet({ title: "Delete " + c.name + "?", text: "Its parts, tunes, log and screenshot go with it. This cannot be undone.", yes: "Delete car", danger: true, onYes() { DG.deleteCar(c.id); back(); toast("Car deleted"); } }); } }
      ]);
    },
    "remove-examples"() {
      DG.state.cars.filter((c) => c.example).forEach((c) => DG.deleteCar(c.id)); refresh(); toast("Examples removed");
    },
    folder(el) { route().folder = el.dataset.id; refresh(); },
    "folder-new"() { folderForm(null); },
    "folder-edit"(el) { const f = DG.state.folders.find((x) => x.id === el.dataset.id); if (f) folderForm(f); },

    "new-tune"() { const c = curCar(); if (c) tuneForm(c, null); },
    "open-tune"(el) { go({ view: "tune", id: route().id, tune: el.dataset.id, mode: "sheet" }); },
    "tune-mode"(el) { flushNotes(); route().mode = el.dataset.mode; renderAtTabs(); },
    "tune-edit"() { const c = curCar(), t = curTune(); if (c && t) tuneForm(c, t); },
    "tune-use"() { const c = curCar(), t = curTune(); if (!c || !t) return; const on = !t.inUse; c.tunes.forEach((x) => (x.inUse = false)); t.inUse = on; DG.saveCar(c); refresh(); },
    rate(el) { const c = curCar(), t = curTune(); if (!c || !t) return; const n = +el.dataset.n; t.rating = t.rating === n ? 0 : n; DG.saveCar(c); refresh(); },
    step(el) {
      const c = curCar(), t = curTune(), f = DG.field(el.dataset.f); if (!c || !t || !f) return;
      const side = el.dataset.side || "";
      const cur = numOr(DG.val(t, f, side), f.def);
      const v = DG.snap(f, cur + (+el.dataset.d) * (+f.step || 1));
      DG.setVal(t, f, side, v); t.updated = Date.now(); showValue(f, side, v); DG.saveCar(c);
    },
    "tune-menu"() {
      const c = curCar(), t = curTune(); if (!c || !t) return;
      menuSheet(t.name, [
        { label: "Duplicate this tune", hint: "Try a change without losing what works.", run() { const nt = DG.newTune(c, (t.name + " copy").slice(0, 60), t); nt.inUse = false; DG.saveCar(c); layers.pop(); layers.push({ route: { view: "tune", id: c.id, tune: nt.id, mode: "adjust" } }); render(); toast("You are now on the copy"); } },
        { label: "Compare with another tune", run() { go({ view: "compare", a: c.id + "|" + t.id, pushed: true }); } },
        { label: "Copy as text", hint: "Every number, ready to paste into a chat.", run() { copyText(DG.ui.tuneText(c, t), "Tune copied as text", t.name); } },
        { label: "Delete this tune", danger: true, run() { confirmSheet({ title: "Delete " + t.name + "?", text: "Every number in this tune is erased. This cannot be undone.", yes: "Delete tune", danger: true, onYes() { c.tunes = c.tunes.filter((x) => x !== t); DG.saveCar(c); back(); toast("Tune deleted"); } }); } }
      ]);
    },

    "edit-part"(el) { const c = curCar(); if (!c) return; const p = c.parts.find((x) => x.id === el.dataset.id) || null; partForm(c, p, el.dataset.group, el.dataset.slot); },
    look(el) { const c = curCar(); if (!c) return; setLook(c, el.dataset.k, el.dataset.v); DG.saveCar(c); refresh(); },
    "photo-view"() { const c = curCar(), p = c && DG.photo.get(c.id); if (p) openSheet(`<div class="sheet__form">${head(c.name)}<div class="sheet__body"><img class="bigshot" src="${esc(p.data)}" alt="Screenshot of ${esc(c.name)}"></div></div>`); },
    "photo-del"() { const c = curCar(); if (!c) return; DG.photo.remove(c.id); refresh(); },
    "log-edit"(el) { const c = curCar(); if (!c) return; logForm(c, c.log.find((x) => x.id === el.dataset.id) || null); },

    "fld-edit"(el) { fieldForm(el.dataset.sec, el.dataset.f); },
    "fld-move"(el) {
      const sec = DG.state.template.find((s) => s.id === el.dataset.sec); if (!sec) return;
      const i = sec.fields.findIndex((f) => f.id === el.dataset.f), j = i + (+el.dataset.d);
      if (i < 0 || j < 0 || j >= sec.fields.length) return;
      const tmp = sec.fields[i]; sec.fields[i] = sec.fields[j]; sec.fields[j] = tmp; DG.saveMeta(); refresh();
    },
    "sec-edit"(el) {
      const sec = DG.state.template.find((s) => s.id === el.dataset.sec);
      if (sec) nameForm("Rename section", sec.name, "Section name", (n) => (sec.name = n), { label: "Delete section", run() { DG.state.template = DG.state.template.filter((s) => s !== sec); DG.saveMeta(); closeSheet(); refresh(); } });
      else nameForm("New section", "", "Section name", (n) => DG.state.template.push({ id: "s" + DG.uid(), name: n, fields: [] }));
    },
    "tpl-reset"() { confirmSheet({ title: "Go back to the starting sheet?", text: "Your renamed, hidden and added settings are replaced by the original list. Numbers already saved in tunes stay.", yes: "Reset the sheet", danger: true, onYes() { DG.state.template = DG.clone(DG.DEFAULT_TEMPLATE); DG.saveMeta(); refresh(); } }); },
    "slot-del"(el) { const g = DG.state.slots[+el.dataset.i]; if (!g) return; g.items.splice(+el.dataset.j, 1); DG.saveMeta(); refresh(); },
    "slot-add"(el) { const g = DG.state.slots[+el.dataset.i]; if (g) nameForm("New slot in " + g.group, "", "Slot name", (n) => g.items.push(n)); },
    "group-edit"(el) {
      const g = el.dataset.i == null ? null : DG.state.slots[+el.dataset.i];
      if (g) nameForm("Rename group", g.group, "Group name", (n) => { DG.state.cars.forEach((c) => { let hit = false; c.parts.forEach((p) => { if (p.group === g.group) { p.group = n; hit = true; } }); if (hit) DG.saveCar(c); }); g.group = n; }, { label: "Delete group", run() { DG.state.slots = DG.state.slots.filter((x) => x !== g); DG.saveMeta(); closeSheet(); refresh(); } });
      else nameForm("New parts group", "", "Group name", (n) => DG.state.slots.push({ group: n, items: [] }));
    },
    "backup-file"() { saveFile("drift-garage-backup-" + today() + ".json", DG.exportText()); },
    "backup-copy"() { copyText(DG.exportText(), "Backup copied. Paste it somewhere safe.", "Backup text", "Copy all of this text and keep it somewhere safe."); },
    "restore-paste"() {
      formSheet({ title: "Paste a backup", submit: "Continue", fields: [{ name: "text", label: "Backup text", type: "textarea", rows: 6, required: true, focus: true }],
        onSubmit(v) { try { const d = JSON.parse(v.text.trim()); if (!d || d.app !== "drift-garage") throw new Error("x"); } catch (e) { return "That is not a Drift Garage backup. Paste the whole text, from the first { to the last }."; } restore(v.text); } });
    },
    "code-paste"() {
      formSheet({ title: "Add a car from a code", submit: "Add car", intro: "Paste a code that starts with DGCAR1.", fields: [{ name: "code", label: "Car code", type: "textarea", rows: 5, required: true, focus: true }],
        onSubmit(v) { let c; try { c = DG.importCarCode(v.code); } catch (e) { return e.message; } closeSheet(); swap({ view: "garage" }); go({ view: "car", id: c.id, tab: "tunes" }); toast(c.name + " added to your garage"); } });
    }
  };

  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (!el || el.disabled) return;
    const fn = ACT[el.dataset.act];
    if (fn) fn(el, e);
  });

  /* ---------- typing and sliding ---------- */
  let notesT, notesDirty = false;
  function flushNotes() {
    clearTimeout(notesT);
    if (!notesDirty) return;
    notesDirty = false;
    const c = route().view === "tune" ? curCar() : null; if (c) DG.saveCar(c);
  }
  document.addEventListener("input", (e) => {
    const el = e.target, on = el.dataset && el.dataset.on; if (!on) return;
    if (on === "search") { route().q = el.value; const box = $("cars"); if (box) box.innerHTML = V.garageCards(route()); }
    else if (on === "range") {
      const t = curTune(), f = DG.field(el.dataset.f); if (!t || !f) return;
      const v = DG.snap(f, el.value); DG.setVal(t, f, el.dataset.side || "", v); showValue(f, el.dataset.side || "", v);
    }
    else if (on === "look-range") {
      const c = curCar(); if (!c) return; setLook(c, el.dataset.k, el.value); redrawHero(c);
      const lab = $("lk-" + el.dataset.k); if (lab) lab.textContent = el.dataset.k === "stance" ? DG.ui.stanceWord(el.value) : el.value + "″";
    }
    else if (on === "look-number") { const c = curCar(); if (!c) return; setLook(c, "number", el.value.trim().slice(0, 3)); redrawHero(c); }
    else if (on === "look-color") { const c = curCar(); if (!c) return; setLook(c, el.dataset.k, el.value); redrawHero(c); }
    else if (on === "tune-notes") { const t = curTune(); if (!t) return; t.notes = el.value; notesDirty = true; clearTimeout(notesT); notesT = setTimeout(flushNotes, 800); }
  });
  document.addEventListener("change", (e) => {
    const el = e.target, on = el.dataset && el.dataset.on; if (!on) return;
    const c = curCar();
    if (on === "sort") { route().sort = el.value; refresh(); }
    else if (on === "range") { if (c) { const t = curTune(); if (t) t.updated = Date.now(); DG.saveCar(c); } }
    else if (on === "num") {
      const t = curTune(), f = DG.field(el.dataset.f); if (!c || !t || !f) return;
      const v = DG.snap(f, numOr(el.value, numOr(DG.val(t, f, el.dataset.side || ""), f.def)));
      DG.setVal(t, f, el.dataset.side || "", v); t.updated = Date.now();
      el.value = v.toFixed(DG.decimals(f.step)); showValue(f, el.dataset.side || "", v); DG.saveCar(c);
    }
    else if (on === "look-range" || on === "look-number") { if (c) DG.saveCar(c); }
    else if (on === "look-color") { if (c) { DG.saveCar(c); refresh(); } }
    else if (on === "tune-notes") flushNotes();
    else if (on === "drive-tune") { const ch = DG.ui.driveChoice(); if (ch.car) { const t = ch.p.tunes; t[ch.car.id] = el.value; DG.game.setPref("tunes", t); refresh(); } }
    else if (on === "drive-sound") { DG.game.setPref("sound", el.checked); }
    else if (on === "cmp") { route()[el.dataset.k] = el.value; refresh(); }
    else if (on === "cmp-diff") { route().diff = el.checked; refresh(); }
    else if (on === "fld-on") {
      const sec = DG.state.template.find((s) => s.id === el.dataset.sec), f = sec && sec.fields.find((x) => x.id === el.dataset.f);
      if (f) { f.on = el.checked; DG.saveMeta(); refresh(); }
    }
    else if (on === "currency") { DG.state.settings.currency = el.value.trim().slice(0, 8); DG.saveMeta(); toast("Saved"); }
    else if (on === "photo-file") {
      const file = el.files && el.files[0]; if (!file || !c) return;
      readPhoto(file).then((data) => { const ok = DG.photo.set(c.id, data); refresh(); toast(ok ? "Screenshot added" : "Added for now, but this device is out of space to keep it"); },
        (err) => toast(err && err.message === "too big" ? "That picture is too large even after shrinking. Try a smaller one." : "That file could not be read as a picture."));
      el.value = "";
    }
    else if (on === "restore-file") {
      const file = el.files && el.files[0]; if (!file) return;
      const rd = new FileReader();
      rd.onload = () => restore(String(rd.result || "")); rd.onerror = () => toast("That file could not be read.");
      rd.readAsText(file); el.value = "";
    }
  });
  document.addEventListener("submit", (e) => {
    if (!e.target.closest("#sheet")) return;
    e.preventDefault();
    if (!sheetOpts || !sheetOpts.onSubmit) return;
    const vals = {};
    Array.prototype.forEach.call(e.target.elements, (el) => { if (el.name) vals[el.name] = el.type === "checkbox" ? el.checked : el.value; });
    const err = sheetOpts.onSubmit(vals);
    if (typeof err === "string") sheetError(err);
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && topIsSheet()) closeSheet(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) flushNotes(); });
  window.addEventListener("pagehide", flushNotes);

  /* Something arrived from the account (another device). Redraw, unless the
     person is typing: then wait for them to finish. */
  DG.on((what) => {
    if (route().view === "play") { stale = true; return; }                 // never redraw under someone who is driving
    const a = document.activeElement;
    const typing = a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== "range";
    if (what === "status") { if (route().view === "settings" && !typing && !topIsSheet()) refresh(); return; }
    if (typing || topIsSheet()) stale = true; else refresh();
  });

  /* ---------- start ---------- */
  function start(snap) {
    DG.load();
    layers = [{ route: { view: "garage" } }];
    const r = snap && snap.route;
    if (r && V[r.view]) {
      if (r.view === "car" && DG.car(r.id)) layers.push({ route: r });
      else if (r.view === "tune" && DG.tune(DG.car(r.id), r.tune)) layers.push({ route: { view: "car", id: r.id, tab: "tunes" } }, { route: r });
      else if (r.view === "compare" || r.view === "settings") layers = [{ route: r }];
      else if (r.view === "drive" || r.view === "play") layers = [{ route: { view: "drive" } }];
    }
    if (useHistory) {
      try { history.replaceState({ d: 0 }, ""); for (let i = 1; i < layers.length; i++) history.pushState({ d: i }, ""); } catch (e) { /* stay in-page */ }
    }
    render();
    if (DG.cloud) DG.cloud.start(claude);
    if (claude) claude.use("downloads").then((d) => { DG.env.downloads = d; }, () => {});
    if (!framed && "serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
      window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
    }
  }
  const hot = window.claude && window.claude.hot;
  if (hot && typeof hot.snapshot === "function") { try { hot.snapshot(() => ({ route: route() })); } catch (e) { /* optional */ } }
  if (hot && typeof hot.ready === "function") hot.ready(start); else start((hot && hot.data) || {});

  DG.toast = toast;
})();
