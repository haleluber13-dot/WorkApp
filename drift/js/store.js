/* Drift Garage — data: the garage itself, what a tune sheet and a parts list
   contain by default, saving on this device, backups and share codes. */
(function () {
  "use strict";
  const DG = (window.DG = window.DG || {});
  const KEY = "driftgarage.v1";
  const PHOTO = "driftgarage.photo.";
  const APP = "drift-garage";

  const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const now = () => Date.now();

  /* ---------- what a tune sheet holds ----------
     axle: true means one value for the front and one for the rear.
     Every field can be renamed, re-ranged, hidden or removed in Settings, so the
     sheet can be made to match whatever the game's tuning screen shows. */
  const F = (id, name, unit, min, max, step, def, axle, defR) => {
    const o = { id, name, unit, min, max, step, def, on: true };
    if (axle) { o.axle = true; o.defR = defR == null ? def : defR; }
    return o;
  };
  const DEFAULT_TEMPLATE = [
    { id: "tires", name: "Tires", fields: [F("pressure", "Tire pressure", "psi", 10, 50, 0.5, 30, true, 26)] },
    { id: "align", name: "Alignment", fields: [
      F("camber", "Camber", "°", -10, 3, 0.1, -3.5, true, -1),
      F("toe", "Toe", "°", -3, 3, 0.05, 0.1, true, 0.2),
      F("caster", "Caster", "°", 0, 14, 0.1, 7.5)
    ] },
    { id: "susp", name: "Suspension", fields: [
      F("height", "Ride height", "mm", 40, 200, 1, 95, true, 100),
      F("spring", "Spring rate", "kg/mm", 2, 20, 0.5, 8, true, 6),
      F("damper", "Damping", "clicks", 1, 20, 1, 12, true, 9),
      F("arb", "Anti-roll bar", "", 1, 20, 1, 12, true, 6)
    ] },
    { id: "steer", name: "Steering", fields: [
      F("lock", "Steering angle", "°", 30, 75, 1, 58),
      F("ackermann", "Ackermann", "%", 0, 100, 5, 30)
    ] },
    { id: "brakes", name: "Brakes", fields: [
      F("bias", "Brake balance, front", "%", 30, 90, 1, 65),
      F("brakeforce", "Brake force", "%", 50, 150, 5, 100)
    ] },
    { id: "drive", name: "Drivetrain", fields: [
      F("diff", "Differential lock", "%", 0, 100, 5, 100),
      F("final", "Final drive", "", 2, 6.5, 0.01, 4.1),
      F("gear1", "1st gear", "", 0.5, 5, 0.01, 3.32),
      F("gear2", "2nd gear", "", 0.5, 5, 0.01, 1.9),
      F("gear3", "3rd gear", "", 0.5, 5, 0.01, 1.31),
      F("gear4", "4th gear", "", 0.5, 5, 0.01, 1),
      F("gear5", "5th gear", "", 0.5, 5, 0.01, 0.84),
      F("gear6", "6th gear", "", 0.5, 5, 0.01, 0.72)
    ] },
    { id: "engine", name: "Engine", fields: [
      F("boost", "Boost", "psi", 0, 45, 0.5, 18),
      F("revlimit", "Rev limit", "rpm", 5000, 11000, 100, 7800)
    ] }
  ];

  const DEFAULT_SLOTS = [
    { group: "Engine", items: ["Engine / swap", "Turbo / supercharger", "Intercooler", "Intake", "Exhaust", "ECU", "Cooling"] },
    { group: "Drivetrain", items: ["Transmission", "Clutch", "Differential"] },
    { group: "Chassis", items: ["Suspension", "Angle kit", "Brakes", "Handbrake", "Roll cage"] },
    { group: "Wheels and tires", items: ["Front wheels", "Rear wheels", "Front tires", "Rear tires"] },
    { group: "Body", items: ["Front bumper", "Side skirts", "Rear bumper", "Fenders", "Hood", "Wing", "Paint / wrap"] },
    { group: "Interior", items: ["Seat", "Steering wheel"] }
  ];

  function exampleCars() {
    const t = (name, track, inUse, rating, v, notes) => ({ id: uid(), name, track, inUse, rating, values: v, notes: notes || "", updated: 1 });
    const p = (group, slot, name, stage, cost, owned) => ({ id: uid(), group, slot, name, stage, cost, owned, note: "" });
    return [
      {
        id: "ex-sunday", example: true, name: "Sunday Skid", base: "Rear-drive coupe", number: "86", drive: "RWD",
        power: 420, torque: 510, weight: 1180, folder: "", fav: true, notes: "", created: 1, updated: 1,
        look: { body: "coupe", color: "#e4572e", accent: "#f4f2ea", wheel: "#f1f0ea", wheelStyle: "five", wheelSize: 17, stance: 70, wing: "gt", kit: "lip", graphic: "stripe", tint: 1, number: "86", showNumber: true },
        parts: [
          p("Engine", "Turbo / supercharger", "Single turbo", "Stage 2", 18500, true),
          p("Engine", "Exhaust", "Straight pipe", "Stage 1", 4200, true),
          p("Chassis", "Suspension", "Coilovers", "Stage 3", 9800, true),
          p("Chassis", "Angle kit", "Wide-angle knuckles", "Stage 2", 12000, false),
          p("Wheels and tires", "Rear tires", "Semi-slick 265", "", 3600, false)
        ],
        tunes: [
          t("Tight and snappy", "Short track", true, 4, {
            pressure: { f: 32, r: 24 }, camber: { f: -4.5, r: -0.5 }, toe: { f: 0.15, r: 0.2 }, caster: 8,
            height: { f: 85, r: 90 }, spring: { f: 8, r: 6 }, damper: { f: 12, r: 8 }, arb: { f: 14, r: 5 },
            lock: 62, ackermann: 20, bias: 68, brakeforce: 100, diff: 100, final: 4.3,
            gear1: 3.32, gear2: 1.9, gear3: 1.31, gear4: 1, gear5: 0.84, gear6: 0.72, boost: 18, revlimit: 7800
          }, "Example numbers to show how a sheet looks. Stays in 3rd for the whole lap."),
          t("Long sweepers", "Fast track", false, 3, {
            pressure: { f: 30, r: 28 }, camber: { f: -3.5, r: -1 }, toe: { f: 0.1, r: 0.25 }, caster: 7.5,
            height: { f: 90, r: 95 }, spring: { f: 9, r: 7 }, damper: { f: 13, r: 10 }, arb: { f: 14, r: 7 },
            lock: 58, ackermann: 30, bias: 65, brakeforce: 100, diff: 100, final: 3.9,
            gear1: 3.32, gear2: 1.9, gear3: 1.31, gear4: 1, gear5: 0.84, gear6: 0.72, boost: 20, revlimit: 7800
          }, "Taller final drive so 4th carries the big corner.")
        ],
        log: [{ id: uid(), date: "", track: "Short track", result: "Best run so far", tune: "Tight and snappy", note: "More rear pressure made it too loose. Went back to 24." }]
      },
      {
        id: "ex-smoke", example: true, name: "Big Smoke", base: "V8 pickup", number: "214", drive: "RWD",
        power: 610, torque: 790, weight: 1540, folder: "", fav: false, notes: "", created: 1, updated: 1,
        look: { body: "pickup", color: "#1f2a44", accent: "#f2c230", wheel: "#f2c230", wheelStyle: "steel", wheelSize: 16, stance: 55, wing: "none", kit: "stock", graphic: "two", tint: 2, number: "214", showNumber: true },
        parts: [p("Engine", "Engine / swap", "V8 swap", "Stage 1", 32000, true), p("Drivetrain", "Differential", "Welded diff", "", 2500, true)],
        tunes: [
          t("Parking lot", "Open lot", true, 3, {
            pressure: { f: 34, r: 30 }, camber: { f: -3, r: 0 }, toe: { f: 0, r: 0.1 }, caster: 7,
            height: { f: 110, r: 120 }, spring: { f: 7, r: 5 }, damper: { f: 10, r: 8 }, arb: { f: 10, r: 4 },
            lock: 55, ackermann: 40, bias: 62, brakeforce: 110, diff: 100, final: 3.7,
            gear1: 3.0, gear2: 1.8, gear3: 1.25, gear4: 1, gear5: 0.8, gear6: 0.68, boost: 0, revlimit: 6800
          }, "Example numbers.")
        ],
        log: []
      }
    ];
  }

  function freshState() {
    return {
      v: 1, metaUpdated: 0, settings: { currency: "CR" },
      template: clone(DEFAULT_TEMPLATE), slots: clone(DEFAULT_SLOTS),
      folders: [], tombs: {}, cars: exampleCars()
    };
  }

  /* ---------- storage that never throws ---------- */
  const mem = {};
  const ls = {
    get(k) { try { const v = localStorage.getItem(k); return v == null ? (k in mem ? mem[k] : null) : v; } catch (e) { return k in mem ? mem[k] : null; } },
    set(k, v) { try { localStorage.setItem(k, v); delete mem[k]; return true; } catch (e) { mem[k] = v; return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* nothing stored */ } delete mem[k]; }
  };

  function normalizeCar(c) {
    if (!c || typeof c !== "object") return null;
    c.id = String(c.id || uid());
    c.name = String(c.name || "Unnamed car").slice(0, 60);
    c.base = String(c.base || ""); c.number = String(c.number || "").slice(0, 3);
    c.drive = String(c.drive || ""); c.folder = String(c.folder || ""); c.notes = String(c.notes || "");
    c.fav = !!c.fav;
    c.look = Object.assign({}, DG.art.DEFAULT_LOOK, c.look && typeof c.look === "object" ? c.look : {});
    c.parts = Array.isArray(c.parts) ? c.parts.filter((p) => p && typeof p === "object") : [];
    c.parts.forEach((p) => { p.id = String(p.id || uid()); p.cost = +p.cost || 0; p.owned = !!p.owned; });
    c.tunes = Array.isArray(c.tunes) ? c.tunes.filter((t) => t && typeof t === "object") : [];
    c.tunes.forEach((t) => { t.id = String(t.id || uid()); t.name = String(t.name || "Tune"); t.values = t.values && typeof t.values === "object" ? t.values : {}; });
    c.log = Array.isArray(c.log) ? c.log.filter((l) => l && typeof l === "object") : [];
    c.log.forEach((l) => { l.id = String(l.id || uid()); });
    c.best = c.best && typeof c.best === "object" && !Array.isArray(c.best) ? c.best : {};   // records from the Drive screen
    c.created = +c.created || now(); c.updated = +c.updated || now();
    return c;
  }
  function normalize(s) {
    const base = freshState();
    if (!s || typeof s !== "object") return base;
    s.v = 1; s.metaUpdated = +s.metaUpdated || 0;
    s.settings = Object.assign({ currency: "CR" }, s.settings || {});
    if (!Array.isArray(s.template) || !s.template.length) s.template = base.template;
    s.template.forEach((sec) => { sec.id = String(sec.id || uid()); sec.fields = Array.isArray(sec.fields) ? sec.fields : []; });
    if (!Array.isArray(s.slots)) s.slots = base.slots;
    s.folders = Array.isArray(s.folders) ? s.folders : [];
    s.tombs = s.tombs && typeof s.tombs === "object" ? s.tombs : {};
    s.cars = (Array.isArray(s.cars) ? s.cars : []).map(normalizeCar).filter(Boolean);
    return s;
  }

  let state;
  let diskOk = true;
  function load() {
    let raw = ls.get(KEY), parsed = null;
    if (raw) { try { parsed = JSON.parse(raw); } catch (e) { parsed = null; } }
    state = parsed ? normalize(parsed) : freshState();
    DG.state = state;
    return state;
  }
  function persist() {
    diskOk = ls.set(KEY, JSON.stringify(state));
    return diskOk;
  }
  const listeners = [];
  const emit = (what) => listeners.forEach((fn) => { try { fn(what); } catch (e) { /* a view error must not block saving */ } });
  function mark(key) { if (DG.cloud && DG.cloud.mark) DG.cloud.mark(key); }

  /* ---------- changing things ---------- */
  function saveCar(car) { car.updated = now(); persist(); mark("car:" + car.id); }
  function saveMeta() { state.metaUpdated = now(); persist(); mark("meta"); }
  function car(id) { return state.cars.find((c) => c.id === id) || null; }
  function addCar(data) {
    const c = normalizeCar(Object.assign({ id: uid(), parts: [], tunes: [], log: [], created: now() }, data || {}));
    state.cars.unshift(c); saveCar(c); return c;
  }
  function deleteCar(id) {
    const i = state.cars.findIndex((c) => c.id === id);
    if (i < 0) return;
    state.cars.splice(i, 1); state.tombs[id] = now(); photo.remove(id, true);
    state.metaUpdated = now(); persist(); mark("del:" + id); mark("meta");
  }
  function duplicateCar(id) {
    const src = car(id); if (!src) return null;
    const c = clone(src);
    c.id = uid(); c.name = (src.name + " copy").slice(0, 60); c.fav = false; delete c.example; delete c.photoAt;
    c.created = now();
    c.parts.forEach((p) => (p.id = uid())); c.tunes.forEach((t) => (t.id = uid())); c.log.forEach((l) => (l.id = uid()));
    state.cars.splice(state.cars.indexOf(src) + 1, 0, c); saveCar(c); return c;
  }

  /* ---------- tune fields ---------- */
  function fields(all) {
    const out = [];
    state.template.forEach((sec) => sec.fields.forEach((fd) => { if (all || fd.on !== false) out.push(Object.assign({ section: sec.id, sectionName: sec.name }, fd)); }));
    return out;
  }
  function field(id) { return fields(true).find((x) => x.id === id) || null; }
  function decimals(step) { const s = String(step || 1); return s.indexOf(".") < 0 ? 0 : Math.min(3, s.split(".")[1].length); }
  function snap(fd, v) {
    v = +v; if (!Number.isFinite(v)) v = +fd.def || 0;
    const step = +fd.step > 0 ? +fd.step : 1;
    v = Math.round(v / step) * step;
    if (Number.isFinite(+fd.min)) v = Math.max(+fd.min, v);
    if (Number.isFinite(+fd.max)) v = Math.min(+fd.max, v);
    return +v.toFixed(decimals(step));
  }
  function fmt(fd, v) {
    if (v == null || v === "" || !Number.isFinite(+v)) return "–";
    const d = decimals(fd.step);
    const n = (+v).toFixed(d);
    return d === 0 && Math.abs(+v) >= 1000 ? (+v).toLocaleString("en-US") : n.replace("-", "−");
  }
  /* value of a field in a tune; side is "f" or "r" for axle fields */
  function val(tune, fd, side) {
    const v = tune.values ? tune.values[fd.id] : undefined;
    if (fd.axle) {
      if (v && typeof v === "object") return side === "r" ? v.r : v.f;
      return typeof v === "number" ? v : undefined;
    }
    return v && typeof v === "object" ? v.f : v;
  }
  function setVal(tune, fd, side, v) {
    if (!tune.values) tune.values = {};
    if (fd.axle) {
      const cur = tune.values[fd.id];
      const o = cur && typeof cur === "object" ? cur : { f: typeof cur === "number" ? cur : fd.def, r: typeof cur === "number" ? cur : fd.defR == null ? fd.def : fd.defR };
      o[side === "r" ? "r" : "f"] = v; tune.values[fd.id] = o;
    } else tune.values[fd.id] = v;
  }
  function newTune(c, name, from) {
    const t = { id: uid(), name: name || "New tune", track: "", inUse: !c.tunes.length, rating: 0, notes: "", values: {}, updated: now() };
    if (from) { t.values = clone(from.values || {}); t.track = from.track || ""; t.notes = from.notes || ""; }
    else fields(true).forEach((fd) => { t.values[fd.id] = fd.axle ? { f: fd.def, r: fd.defR == null ? fd.def : fd.defR } : fd.def; });
    c.tunes.push(t); saveCar(c); return t;
  }
  function tune(c, id) { return c ? c.tunes.find((t) => t.id === id) || null : null; }

  /* ---------- parts money ---------- */
  function totals(c) {
    let owned = 0, planned = 0, nOwned = 0, nPlanned = 0;
    c.parts.forEach((p) => { if (p.owned) { owned += +p.cost || 0; nOwned++; } else { planned += +p.cost || 0; nPlanned++; } });
    return { owned, planned, nOwned, nPlanned };
  }
  function money(n) { return (Math.round(+n || 0)).toLocaleString("en-US") + (state.settings.currency ? " " + state.settings.currency : ""); }

  /* ---------- one screenshot per car, kept apart from the garage so a full
     disk can only ever cost a picture, never the numbers ---------- */
  const photo = {
    get(id) { const raw = ls.get(PHOTO + id); if (!raw) return null; try { return JSON.parse(raw); } catch (e) { return null; } },
    set(id, data, at) {
      const c = car(id); if (!c) return false;
      const ok = ls.set(PHOTO + id, JSON.stringify({ at: at || now(), data }));
      c.photoAt = at || now();
      if (!at) { saveCar(c); mark("photo:" + id); } else persist();
      return ok;
    },
    remove(id, silent) {
      ls.del(PHOTO + id);
      const c = car(id);
      if (c && !silent) { c.photoAt = 0; saveCar(c); mark("photodel:" + id); }
    }
  };

  /* ---------- backup and sharing ---------- */
  function exportText() {
    const photos = {};
    state.cars.forEach((c) => { const p = photo.get(c.id); if (p) photos[c.id] = p; });
    return JSON.stringify({ app: APP, v: 1, exported: new Date().toISOString(), state, photos });
  }
  /* mode "add": bring in cars (newer copy wins when the same car is on both sides).
     mode "replace": the backup becomes the garage. Returns how many cars arrived. */
  function importText(text, mode) {
    let data;
    try { data = JSON.parse(String(text).trim()); } catch (e) { throw new Error("That is not a Drift Garage backup. Paste the whole backup text, from the first { to the last }."); }
    if (!data || data.app !== APP || !data.state) throw new Error("That file is not a Drift Garage backup.");
    const incoming = normalize(clone(data.state));
    let count = 0;
    if (mode === "replace") {
      state.cars.slice().forEach((c) => { if (!incoming.cars.some((x) => x.id === c.id)) deleteCar(c.id); });
      state.cars = []; state.settings = incoming.settings; state.template = incoming.template; state.slots = incoming.slots; state.folders = incoming.folders;
    } else {
      incoming.folders.forEach((fo) => { if (!state.folders.some((x) => x.id === fo.id)) state.folders.push(fo); });
    }
    incoming.cars.forEach((c) => {
      const i = state.cars.findIndex((x) => x.id === c.id);
      delete state.tombs[c.id];
      c.updated = now();
      if (i >= 0) state.cars[i] = c; else state.cars.push(c);
      const p = data.photos && data.photos[c.id];
      if (p && typeof p.data === "string" && p.data.indexOf("data:image/") === 0) { ls.set(PHOTO + c.id, JSON.stringify({ at: c.updated, data: p.data })); c.photoAt = c.updated; mark("photo:" + c.id); }
      else if (c.photoAt && !photo.get(c.id)) c.photoAt = 0;
      mark("car:" + c.id); count++;
    });
    saveMeta();
    return count;
  }
  const b64 = {
    enc(s) { const bytes = new TextEncoder().encode(s); let bin = ""; bytes.forEach((b) => (bin += String.fromCharCode(b))); return btoa(bin); },
    dec(s) { const bin = atob(s); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new TextDecoder().decode(bytes); }
  };
  /* A car as one line of text that a friend can paste into their own garage. */
  function carCode(c) {
    const o = clone(c); delete o.photoAt; delete o.example; delete o.folder; o.fav = false;
    return "DGCAR1." + b64.enc(JSON.stringify(o));
  }
  function importCarCode(text) {
    const m = String(text).replace(/\s+/g, "").match(/DGCAR1\.([A-Za-z0-9+/=]+)/);
    if (!m) throw new Error("That is not a car code. A car code starts with DGCAR1.");
    let o;
    try { o = JSON.parse(b64.dec(m[1])); } catch (e) { throw new Error("That car code is cut off or damaged. Copy the whole code again."); }
    o.id = uid(); o.created = now(); o.folder = ""; delete o.photoAt;
    const c = normalizeCar(o);
    c.parts.forEach((p) => (p.id = uid())); c.tunes.forEach((t) => (t.id = uid())); c.log.forEach((l) => (l.id = uid()));
    state.cars.unshift(c); saveCar(c); return c;
  }

  Object.assign(DG, {
    uid, clone, load, persist, emit, on: (fn) => listeners.push(fn), diskOk: () => diskOk,
    saveCar, saveMeta, car, addCar, deleteCar, duplicateCar,
    fields, field, decimals, snap, fmt, val, setVal, newTune, tune,
    totals, money, photo, exportText, importText, carCode, importCarCode,
    DEFAULT_TEMPLATE, DEFAULT_SLOTS, normalizeCar, ls, PHOTO
  });
})();
