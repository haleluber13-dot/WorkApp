/* Drift Garage — optional sync.
   On its own website the app keeps everything on the device and this file does
   nothing. Opened as a Claude artifact, the page is given a private per-person
   store; then the garage is also kept there so it survives a cleared browser
   and shows up on the person's other devices.

   One document per car, so two devices editing different cars never collide.
   The newer copy of a car wins. A deleted car leaves its own small dated
   marker document, so it cannot come back from a device that had not heard,
   and no device can wipe another's markers by saving its settings. Untouched
   example cars are never uploaded. Nothing is written before the store has
   answered. */
(function () {
  "use strict";
  const DG = window.DG;
  let mode = "device", message = "";
  let col = null, started = false, live = false, busy = false, timer = 0;
  const dirty = new Set();
  const tries = {};
  const okId = (id) => /^[A-Za-z0-9_\-.~:@+]{1,150}$/.test(id);

  function setMode(m, msg) {
    if (mode === m && message === (msg || "")) return;
    mode = m; message = msg || ""; DG.emit("status");
  }
  function schedule(ms) { clearTimeout(timer); timer = setTimeout(flush, ms || 1500); }

  function merge(snap) {
    const s = DG.state;
    const remote = { cars: {}, photos: {}, tombs: {}, meta: null };
    snap.docs.forEach((d) => {
      const data = d.data(); if (!data) return;
      if (d.id === "meta") remote.meta = data;
      else if (d.id.indexOf("car_") === 0 && data.car) remote.cars[d.id.slice(4)] = data.car;
      else if (d.id.indexOf("photo_") === 0 && typeof data.data === "string") remote.photos[d.id.slice(6)] = data;
      else if (d.id.indexOf("tomb_") === 0 && +data.at) remote.tombs[d.id.slice(5)] = +data.at;
    });
    let changed = false;

    // a device that has never been used, meeting a garage that has: drop the samples
    if ((remote.meta || Object.keys(remote.cars).length || Object.keys(remote.tombs).length) && !s.metaUpdated && s.cars.every((c) => c.example && c.updated <= 1)) {
      if (s.cars.length) { s.cars = []; changed = true; }
    }

    const rt = remote.tombs;
    Object.keys(rt).forEach((id) => { if (!(s.tombs[id] >= rt[id])) { s.tombs[id] = rt[id]; changed = true; } });
    Object.keys(s.tombs).forEach((id) => { if (!(rt[id] >= s.tombs[id])) dirty.add("tomb:" + id); });

    const ids = new Set(s.cars.map((c) => c.id).concat(Object.keys(remote.cars)));
    ids.forEach((id) => {
      const L = DG.car(id), R = remote.cars[id], T = +s.tombs[id] || 0;
      const lu = L ? +L.updated || 0 : -1, ru = R ? +R.updated || 0 : -1;
      if (T && T >= Math.max(lu, ru)) {
        if (L) { s.cars.splice(s.cars.indexOf(L), 1); DG.ls.del(DG.PHOTO + id); changed = true; }
        if (R) dirty.add("del:" + id);
        else if (remote.photos[id]) dirty.add("photodel:" + id);
        return;
      }
      if (R && ru > lu) {
        const car = DG.normalizeCar(DG.clone(R));
        if (L) s.cars[s.cars.indexOf(L)] = car; else s.cars.push(car);
        changed = true;
      } else if (L && lu > ru && lu > 1) dirty.add("car:" + id);

      const W = DG.car(id); if (!W) return;
      const want = +W.photoAt || 0, lp = DG.photo.get(id), rp = remote.photos[id];
      if (!want) {
        if (lp) { DG.ls.del(DG.PHOTO + id); changed = true; }
        if (rp && lu >= ru) dirty.add("photodel:" + id);
      } else if (rp && +rp.at === want && (!lp || +lp.at !== want)) {
        DG.ls.set(DG.PHOTO + id, JSON.stringify({ at: want, data: rp.data })); changed = true;
      } else if (lp && +lp.at === want && (!rp || +rp.at !== want)) dirty.add("photo:" + id);
    });

    const rm = remote.meta, rmu = (rm && +rm.metaUpdated) || 0;
    if (rm && rmu > s.metaUpdated && Array.isArray(rm.template) && rm.template.length) {
      s.settings = Object.assign({ currency: "CR" }, DG.clone(rm.settings || {}));
      s.template = DG.clone(rm.template);
      s.template.forEach((sec) => { sec.fields = Array.isArray(sec.fields) ? sec.fields : []; });
      if (Array.isArray(rm.slots)) s.slots = DG.clone(rm.slots);
      if (Array.isArray(rm.folders)) s.folders = DG.clone(rm.folders);
      s.metaUpdated = rmu; changed = true;
    } else if (s.metaUpdated > rmu) dirty.add("meta");

    if (changed) { DG.persist(); DG.emit("sync"); }
    live = true; setMode("account");
    if (dirty.size) schedule(400);
  }

  async function write(kind, id) {
    const s = DG.state;
    if (kind === "meta") {
      return col.doc("meta").set(DG.clone({ type: "meta", metaUpdated: s.metaUpdated, settings: s.settings, template: s.template, slots: s.slots, folders: s.folders }));
    }
    if (!okId(id)) return;
    if (kind === "car") {
      const c = DG.car(id); if (!c) return;
      const body = DG.clone({ type: "car", updated: c.updated, car: c });
      if (JSON.stringify(body).length > 240000) throw { code: "too_big" };
      return col.doc("car_" + id).set(body);
    }
    if (kind === "photo") {
      const p = DG.photo.get(id); if (!p) return;
      return col.doc("photo_" + id).set({ type: "photo", at: p.at, data: p.data });
    }
    if (kind === "photodel") return col.doc("photo_" + id).delete();
    if (kind === "tomb") { if (s.tombs[id]) return col.doc("tomb_" + id).set({ type: "tomb", at: s.tombs[id] }); return; }
    if (kind === "del") {
      await col.doc("car_" + id).delete(); await col.doc("photo_" + id).delete();
      if (s.tombs[id]) return col.doc("tomb_" + id).set({ type: "tomb", at: s.tombs[id] });
    }
  }

  async function flush() {
    if (busy || !col || !live) return;
    busy = true;
    try {
      while (dirty.size && live) {
        const key = dirty.values().next().value; dirty.delete(key);
        const i = key.indexOf(":"), kind = i < 0 ? key : key.slice(0, i), id = i < 0 ? "" : key.slice(i + 1);
        try { await write(kind, id); delete tries[key]; if (mode === "error") setMode("account"); }
        catch (e) {
          const code = (e && e.code) || "unavailable";
          if (code === "too_big") setMode("error", "One car has grown too large to keep in your Claude account. It is still saved on this device. A shorter log will fix it.");
          else if (code === "quota_exceeded") setMode("error", "The space for this app in your Claude account is full. Everything is still saved on this device.");
          else if (code === "resource_exhausted" || code === "unavailable") {
            tries[key] = (tries[key] || 0) + 1;
            if (tries[key] <= 3) { dirty.add(key); schedule(6000 * tries[key]); }
            else setMode("error", "Your Claude account could not be reached. Changes are saved on this device and will be sent next time.");
            break;
          } else { live = false; setMode("device"); break; }   // no permission, or the store went away
        }
      }
    } finally { busy = false; }
  }

  DG.cloud = {
    status: () => ({ mode, message }),
    /* called by the store whenever something changes: "meta", "car:<id>", "del:<id>", "photo:<id>", "photodel:<id>" */
    mark(key) { if (!started || !live) return; dirty.add(key); schedule(); },
    start(claude) {
      if (!claude || started) return;
      started = true; setMode("connecting");
      const giveUp = setTimeout(() => { if (mode === "connecting") setMode("device"); }, 12000);
      Promise.all([claude.use("db"), claude.use("user")]).then(async (r) => {
        const db = r[0], user = r[1];
        if (!db || !user) { clearTimeout(giveUp); setMode("device"); return; }
        const id = await user.id();
        if (!id) { clearTimeout(giveUp); setMode("device"); return; }
        col = db.collection("data/users/" + id);
        col.onSnapshot((snap) => {
          if (snap.metadata && snap.metadata.fromCache) return;   // not confirmed by the store yet
          clearTimeout(giveUp);
          try { merge(snap); } catch (e) { setMode("device"); }
        }, () => { live = false; clearTimeout(giveUp); setMode("device"); });
      }).catch(() => { clearTimeout(giveUp); setMode("device"); });
    }
  };
})();
