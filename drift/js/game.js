/* Drift Garage — driving the cars you built.
   One canvas seen from above, a camera that turns with the car, thumbs or a
   keyboard to drive. Four events live here: free drift in The Lot, a judged
   drift run, a race against three rivals, and a time attack with a ghost.
   The drag strip has its own file. */
(function () {
  "use strict";
  const DG = window.DG, SIM = DG.sim, TR = DG.tracks, esc = DG.esc;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const TAU = Math.PI * 2, DT = 1 / 120;
  const wrap = (a) => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
  const fmtInt = (n) => Math.round(n).toLocaleString("en-US");
  const fmtTime = (s) => {
    if (!Number.isFinite(s)) return "–";
    const m = Math.floor(s / 60), r = s - m * 60;
    return m + ":" + (r < 10 ? "0" : "") + r.toFixed(2);
  };

  const MODES = {
    free: { name: "Free drift", arena: true, secs: 90, drift: true, blurb: "90 seconds in The Lot. Link slides to build the multiplier." },
    drift: { name: "Drift run", laps: 2, drift: true, blurb: "Two laps, every slide scored. Orange zones count double." },
    race: { name: "Circuit race", laps: 3, rivals: 3, blurb: "Three laps against three rivals. You start at the back." },
    time: { name: "Time attack", laps: 3, ghost: true, blurb: "Three laps alone. Your best lap comes back as a ghost." }
  };
  const DIFF = { easy: { name: "Easy", pace: 0.74 }, med: { name: "Medium", pace: 0.83 }, hard: { name: "Hard", pace: 0.92 } };
  const RIVALS = [
    { name: "Vega", look: { body: "sedan", color: "#1d6fd6", accent: "#f3f3ef", wing: "duck", graphic: "stripe" }, pace: 0.01, power: 1.02 },
    { name: "Ito", look: { body: "hatch", color: "#f2c230", accent: "#14161b", wing: "gt", graphic: "none" }, pace: -0.012, power: 0.97 },
    { name: "Brandt", look: { body: "fastback", color: "#2e8b6f", accent: "#f3f3ef", wing: "none", graphic: "two" }, pace: -0.03, power: 1 }
  ];
  const COL = { out: "#1d2a22", grass: "#365238", wall: "#14161a", road: "#454950", line: "rgba(255,255,255,.22)", kerbA: "#d8d8d2", kerbB: "#c9321c", zone: "rgba(255,112,48,.2)" };

  /* ---------- sound: an engine note and tire noise, made on the spot ---------- */
  const Snd = {
    ctx: null, on: true, eng: null,
    init() {
      if (this.ctx || !this.on) return;
      try {
        const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
        const ctx = new AC(), out = ctx.createGain(); out.gain.value = 0; out.connect(ctx.destination);
        const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 900; lp.connect(out);
        const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), g1 = ctx.createGain(), g2 = ctx.createGain();
        o1.type = "sawtooth"; o2.type = "square"; g1.gain.value = 0.5; g2.gain.value = 0.28;
        o1.connect(g1); g1.connect(lp); o2.connect(g2); g2.connect(lp); o1.start(); o2.start();
        const len = ctx.sampleRate, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        const noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true;
        const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 1500; bp.Q.value = 1.4;
        const ng = ctx.createGain(); ng.gain.value = 0; noise.connect(bp); bp.connect(ng); ng.connect(ctx.destination); noise.start();
        this.ctx = ctx; this.eng = { out, lp, o1, o2, ng, bp };
      } catch (e) { this.ctx = null; }
    },
    set(rev, load, skid) {
      if (!this.ctx || !this.eng) return;
      try {
        const t = this.ctx.currentTime, e = this.eng, f = 48 + 150 * clamp(rev, 0.1, 1);
        e.o1.frequency.setTargetAtTime(f, t, 0.03); e.o2.frequency.setTargetAtTime(f / 2, t, 0.03);
        e.lp.frequency.setTargetAtTime(500 + 1700 * load + 900 * rev, t, 0.05);
        e.out.gain.setTargetAtTime(this.on ? 0.045 + 0.05 * load : 0, t, 0.05);
        e.ng.gain.setTargetAtTime(this.on ? 0.07 * clamp(skid, 0, 1) : 0, t, 0.06);
      } catch (err) { /* sound is optional */ }
    },
    quiet() { if (this.ctx && this.eng) { try { const t = this.ctx.currentTime; this.eng.out.gain.setTargetAtTime(0, t, 0.04); this.eng.ng.gain.setTargetAtTime(0, t, 0.04); } catch (e) { /* fine */ } } },
    thud(power) {
      if (!this.ctx || !this.on) return;
      try {
        const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
        o.type = "sine"; o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.18);
        g.gain.setValueAtTime(0.25 * clamp(power, 0.2, 1), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
        o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.25);
      } catch (e) { /* fine */ }
    },
    beep(high) {
      if (!this.ctx || !this.on) return;
      try {
        const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
        o.type = "square"; o.frequency.value = high ? 880 : 440;
        g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.001, t + (high ? 0.5 : 0.16));
        o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + (high ? 0.55 : 0.2));
      } catch (e) { /* fine */ }
    },
    close() { if (this.ctx) { try { this.ctx.close(); } catch (e) { /* fine */ } } this.ctx = null; this.eng = null; }
  };

  /* ---------- device-only choices for the Drive screen ---------- */
  const PREF = "driftgarage.drive";
  function prefs() {
    let p = {};
    try { p = JSON.parse(DG.ls.get(PREF) || "{}") || {}; } catch (e) { p = {}; }
    if (!TR.CIRCUITS.includes(p.track)) p.track = TR.CIRCUITS[0];
    if (!DIFF[p.diff]) p.diff = "med";
    p.sound = p.sound !== false; p.tunes = p.tunes && typeof p.tunes === "object" ? p.tunes : {};
    p.view = p.view === "top" ? "top" : "3d";
    return p;
  }
  function setPref(k, v) { const p = prefs(); p[k] = v; DG.ls.set(PREF, JSON.stringify(p)); return p; }
  const ghostKey = (track) => "driftgarage.ghost." + track;
  function loadGhost(track) {
    try { const g = JSON.parse(DG.ls.get(ghostKey(track)) || "null"); return g && Array.isArray(g.p) && g.p.length > 6 && g.t > 0 ? g : null; } catch (e) { return null; }
  }

  /* ---------- drawing a car from above ---------- */
  const ROOF = {
    coupe: [0.8, 0.25, -0.75, -1.4], fastback: [0.75, 0.2, -0.45, -1.75], sedan: [0.85, 0.3, -0.7, -1.3],
    hatch: [0.95, 0.4, -1.25, -1.8], wagon: [0.95, 0.4, -1.6, -2], pickup: [0.95, 0.45, -0.2, -0.5]
  };
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function drawCar(ctx, c, look, o) {
    o = o || {};
    const A = DG.art, L = Object.assign({}, A.DEFAULT_LOOK, look || {});
    const body = A.safeColor(L.color, A.DEFAULT_LOOK.color), accent = A.safeColor(L.accent, A.DEFAULT_LOOK.accent);
    const wide = L.kit === "wide" ? 0.08 : 0, hw = 0.9 + wide, roof = ROOF[L.body] || ROOF.coupe;
    ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.th);
    if (o.alpha != null) ctx.globalAlpha = o.alpha;
    if (!o.ghost) { ctx.fillStyle = "rgba(0,0,0,.28)"; rr(ctx, -2.2 + 0.18, -hw + 0.22, 4.4, hw * 2, 0.5); ctx.fill(); }
    // wheels
    ctx.fillStyle = "#101114";
    const poke = hw - 0.1 + (L.stance > 60 ? 0.04 : 0);
    [[1.32, -poke, 1], [1.32, poke, 1], [-1.3, -poke, 0], [-1.3, poke, 0]].forEach((w) => {
      ctx.save(); ctx.translate(w[0], w[1]); if (w[2]) ctx.rotate(c.steer || 0);
      rr(ctx, -0.36, -0.15, 0.72, 0.3, 0.08); ctx.fill(); ctx.restore();
    });
    // body
    ctx.fillStyle = body; rr(ctx, -2.2, -hw, 4.4, hw * 2, 0.5); ctx.fill();
    if (L.kit !== "stock") { ctx.fillStyle = A.mix ? A.mix(body, "#000000", 0.35) : "#222"; rr(ctx, 2.02, -hw + 0.12, 0.2, hw * 2 - 0.24, 0.08); ctx.fill(); }
    // paint
    if (L.graphic === "stripe") { ctx.fillStyle = accent; ctx.fillRect(-2.2, -0.28, 4.4, 0.2); ctx.fillRect(-2.2, 0.08, 4.4, 0.2); }
    else if (L.graphic === "two") { ctx.fillStyle = accent; ctx.save(); rr(ctx, -2.2, -hw, 4.4, hw * 2, 0.5); ctx.clip(); ctx.fillRect(-2.2, -hw, 1.7, hw * 2); ctx.restore(); }
    else if (L.graphic === "slash") { ctx.fillStyle = accent; ctx.save(); rr(ctx, -2.2, -hw, 4.4, hw * 2, 0.5); ctx.clip(); for (let i = 0; i < 3; i++) { ctx.beginPath(); const x = -1.9 + i * 0.5; ctx.moveTo(x, -hw); ctx.lineTo(x + 0.26, -hw); ctx.lineTo(x - 0.5, hw); ctx.lineTo(x - 0.76, hw); ctx.fill(); } ctx.restore(); }
    else if (L.graphic === "check") { ctx.fillStyle = accent; ctx.save(); rr(ctx, -2.2, -hw, 4.4, hw * 2, 0.5); ctx.clip(); for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) if ((i + j) % 2 === 0) ctx.fillRect(-2.2 + i * 0.3, -hw + j * 0.3, 0.3, 0.3); ctx.restore(); }
    // glass and roof
    ctx.fillStyle = L.tint ? "#14181d" : "#5d7180";
    rr(ctx, roof[3], -hw + 0.18, roof[0] - roof[3], hw * 2 - 0.36, 0.3); ctx.fill();
    ctx.fillStyle = A.mix ? A.mix(body, "#ffffff", 0.12) : body;
    rr(ctx, roof[2], -hw + 0.24, roof[1] - roof[2], hw * 2 - 0.48, 0.22); ctx.fill();
    if (L.body === "pickup") { ctx.fillStyle = "rgba(0,0,0,.42)"; rr(ctx, -2.02, -hw + 0.16, 1.45, hw * 2 - 0.32, 0.12); ctx.fill(); }
    // lights
    ctx.fillStyle = "#fff6d0"; ctx.fillRect(2.02, -hw + 0.14, 0.14, 0.36); ctx.fillRect(2.02, hw - 0.5, 0.14, 0.36);
    ctx.fillStyle = o.brake ? "#ff3a2a" : "#8a1c14"; ctx.fillRect(-2.2, -hw + 0.12, 0.12, 0.42); ctx.fillRect(-2.2, hw - 0.54, 0.12, 0.42);
    // wing
    if (L.wing && L.wing !== "none") {
      const d = L.wing === "duck" ? 0.16 : L.wing === "gt" ? 0.3 : 0.4, span = L.wing === "duck" ? hw * 2 - 0.3 : hw * 2 + (L.wing === "big" ? 0.1 : -0.06);
      ctx.fillStyle = L.wing === "duck" ? (A.mix ? A.mix(body, "#000000", 0.3) : "#222") : "#16181c";
      rr(ctx, -2.24 - (L.wing === "duck" ? 0 : 0.06), -span / 2, d, span, 0.06); ctx.fill();
    }
    // roof number
    const no = String(L.number || "").slice(0, 3);
    if (no && L.showNumber !== false && !o.ghost && L.body !== "pickup") {
      ctx.save(); ctx.translate((roof[1] + roof[2]) / 2, 0); ctx.rotate(Math.PI / 2); ctx.scale(0.05, 0.05);
      ctx.font = "800 15px 'Barlow Condensed', sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillStyle = A.lum && A.lum(body) > 0.55 ? "#14161b" : "#ffffff"; ctx.fillText(no, 0, 1); ctx.restore();
    }
    ctx.restore();
  }

  /* ---------- the running game ---------- */
  let G = null;

  function mount(el, route, hooks) {
    stop();
    const mode = MODES[route.mode] ? route.mode : "free", M = MODES[mode];
    const car = DG.car(route.car), tune = car ? DG.tune(car, route.tune) : null;
    if (!car) { el.innerHTML = `<div class="gover"><div class="gover__card"><h2>That car is gone</h2><button class="btn btn--primary" data-g="quit">Back</button></div></div>`; el.addEventListener("click", () => hooks && hooks.onQuit && hooks.onQuit()); return; }
    const T = TR.build(M.arena ? "lot" : TR.CIRCUITS.includes(route.track) ? route.track : TR.CIRCUITS[0]);
    const p = prefs(); Snd.on = p.sound;
    el.innerHTML = `
      <canvas class="play__cv" aria-label="${esc(M.name)} on ${esc(T.name)}"></canvas>
      <canvas class="play__gl" aria-label="${esc(M.name)} on ${esc(T.name)}" hidden></canvas>
      <div class="hud">
        <button type="button" class="hud__pause" data-g="pause" aria-label="Pause">❚❚</button>
        <div class="hud__top" id="hud-top"></div>
        <canvas class="hud__map" id="hud-map" width="184" height="184" aria-hidden="true"></canvas>
        <div class="hud__pot" id="hud-pot" hidden><b id="hud-pot-v">0</b><span id="hud-pot-x">×1</span><i id="hud-pot-a"></i><div class="hud__grace"><i id="hud-grace"></i></div></div>
        <div class="hud__msg" id="hud-msg" role="status" aria-live="polite"></div>
        <div class="hud__speed"><b id="hud-kmh" class="num">0</b><span>km/h</span><em id="hud-gear" class="num">1</em><div class="hud__rpm"><i id="hud-rpm"></i></div></div>
      </div>
      <div class="pad" id="pad">
        <div class="pad__steer" id="pad-steer" role="slider" aria-label="Steering" aria-valuemin="-1" aria-valuemax="1" aria-valuenow="0"><span>◀</span><i id="pad-knob"></i><span>▶</span></div>
        <div class="pad__right">
          <button type="button" class="pad__b pad__hand" id="pad-hand">E-brake</button>
          <div class="pad__row"><button type="button" class="pad__b pad__brake" id="pad-brake">Brake</button><button type="button" class="pad__b pad__gas" id="pad-gas">Gas</button></div>
        </div>
      </div>
      <div class="gover" id="over" hidden></div>`;
    const cv = el.querySelector(".play__cv");
    G = {
      el, cv, gl: el.querySelector(".play__gl"), view: p.view, stage: null, ctx: cv.getContext("2d"), route, mode, M, T, car, tune, hooks: hooks || {},
      S: SIM.setup(car, tune), look: car.look, diff: DIFF[route.diff] ? route.diff : "med",
      keys: {}, touch: { steer: 0, gas: 0, brake: 0, hand: 0, used: false }, kSteer: 0,
      $: (id) => el.querySelector("#" + id), frame: 0, raf: 0, last: 0, acc: 0, alive: true, off: [],
      calm: !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)   // no screen shake
    };
    buildWorld();
    reset();
    listen();
    fit();
    showReady();
    if (G.view === "3d") start3d();
    G.raf = requestAnimationFrame(loop);
  }

  /* ---------- the 3D view: fetched when first wanted, and the top view carries on if it cannot run ---------- */
  function start3d() {
    const me = G, V = DG.v3;
    if (!V) return no3d(false);
    if (me.stage) { show3d(true); return; }
    if (me.loading3d) return;
    me.loading3d = true;
    V.load().then(() => {
      me.loading3d = false;
      if (G !== me || !me.alive || me.view !== "3d") return;
      const st = V.create(me.gl);
      if (me.T.arena) st.lot(me.T); else st.circuit(me.T, { zones: !!me.M.drift });
      me.cars3 = { me: st.car(me.look), rivals: me.rivals.map((r) => st.car(r.look)), ghost: null, ghostKey: "" };
      me.stage = st; show3d(true);
    }).catch(() => { me.loading3d = false; if (G === me) no3d(false); });
  }
  function show3d(on) { G.gl.hidden = !on; G.cv.hidden = on; fit(); }
  function no3d(slow) {
    if (G.stage) { try { G.stage.dispose(); } catch (e) { /* fine */ } G.stage = null; }
    G.view = "top"; G.failed3d = true; show3d(false);
    if (slow) setPref("view", "top");                 // do not put this phone through it again; the Drive screen can switch back
    const text = slow ? "3D is too slow on this device, so the view is now top-down" : "The 3D view cannot run here, so this is the top view";
    G.note3d = text + ".";
    if (G.phase === "ready") showReady(); else say(text, 3.5);   // the start card would cover a message on the track
  }
  function setView(v) {
    if (G.failed3d) return;
    G.view = v; setPref("view", v);
    if (v === "3d") start3d(); else show3d(false);
  }
  const using3d = () => !!(G.stage && G.view === "3d");
  const touchUi = () => G.el.classList.contains("has-touch") || !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);

  function buildWorld() {
    const T = G.T;
    if (T.arena) {
      G.bounds = { x0: -T.hw, x1: T.hw, y0: -T.hh, y1: T.hh };
    } else {
      const p = new Path2D();
      for (let i = 0; i < T.n; i++) { if (i) p.lineTo(T.x[i], T.y[i]); else p.moveTo(T.x[i], T.y[i]); }
      p.closePath(); G.path = p;
      G.zonePaths = T.zones.map((z) => { const q = new Path2D(); for (let i = z.from; i <= z.to; i++) { if (i === z.from) q.moveTo(T.x[i], T.y[i]); else q.lineTo(T.x[i], T.y[i]); } return q; });
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (let i = 0; i < T.n; i++) { x0 = Math.min(x0, T.x[i]); x1 = Math.max(x1, T.x[i]); y0 = Math.min(y0, T.y[i]); y1 = Math.max(y1, T.y[i]); }
      const pad = T.half + T.runoff + 4;
      G.bounds = { x0: x0 - pad, x1: x1 + pad, y0: y0 - pad, y1: y1 + pad };
    }
  }

  function gridSlot(j, centre) {
    const T = G.T, s = -(7 + 7 * j), d = centre ? 0 : (j % 2 ? 2.6 : -2.6), p = T.at(s, d);
    return { x: p.x, y: p.y, th: p.th, s };
  }

  function reset() {
    const T = G.T, M = G.M;
    G.phase = "ready"; G.paused = false; G.t = 0; G.count = 0; G.endT = 0;
    G.score = 0; G.pot = 0; G.mult = 1; G.links = 0; G.driftT = 0; G.grace = 0; G.lastSign = 0; G.bestDrift = 0; G.maxAngle = 0; G.offT = 0; G.wrongT = 0;
    G.lap = 0; G.laps = []; G.lapStart = 0; G.prog = 0; G.hint = -1; G.lastS = 0;
    G.marks = []; G.smoke = []; G.shake = 0; G.msg = null; G.rec = []; G.recT = 0; G.newBest = null; G.logged = false; G.result = null;
    G.rivals = [];
    if (T.arena) { G.c = SIM.spawn(-24, 0, 0); }                      // the middle, with room to turn either way
    else {
      const slot = gridSlot(M.rivals ? M.rivals : 0, !M.rivals);
      G.c = SIM.spawn(slot.x, slot.y, slot.th);
      G.hint = T.nearest(G.c.x, G.c.y); G.lastS = T.along(G.c.x, G.c.y, G.hint); G.prog = slot.s;
      if (M.rivals) {
        const base = DIFF[G.diff].pace;
        for (let j = 0; j < M.rivals; j++) {
          const R = RIVALS[j], g = gridSlot(j, false);
          const S = SIM.setup({ power: G.S.hp0 * R.power, weight: G.S.mass, drive: G.S.drive }, G.tune);
          const r = { name: R.name, look: R.look, S, c: SIM.spawn(g.x, g.y, g.th), pace: base + R.pace, lane: [-2.2, 2.2, 0][j], hint: -1, lastS: 0, prog: g.s, stuck: 0, done: null, inp: { steer: 0, gas: 0, brake: 0, hand: false } };
          r.prof = T.profile(0.86 * S.muLat * SIM.G, 7.5, S.accelAt, S.vTop);
          r.hint = T.nearest(r.c.x, r.c.y); r.lastS = T.along(r.c.x, r.c.y, r.hint);
          G.rivals.push(r);
        }
      }
      G.ghost = M.ghost ? loadGhost(T.id) : null;
    }
    G.cam = { x: G.c.x, y: G.c.y, ang: G.c.th, zoom: 1 };
    G.wheelPrev = null;
    hud(true);
  }

  /* ---------- input ---------- */
  function listen() {
    const on = (target, type, fn, opt) => { target.addEventListener(type, fn, opt); G.off.push(() => target.removeEventListener(type, fn, opt)); };
    const KEY = { ArrowLeft: "l", a: "l", A: "l", ArrowRight: "r", d: "r", D: "r", ArrowUp: "g", w: "g", W: "g", ArrowDown: "b", s: "b", S: "b", " ": "h" };
    on(window, "keydown", (e) => {
      if (!G || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape" || e.key === "p" || e.key === "P") { if (G.phase === "run" || G.phase === "count") { e.preventDefault(); G.paused ? resume() : pause(); } return; }
      if (e.key === "Enter" && G.phase === "ready" && !G.paused) { e.preventDefault(); begin(); return; }
      if ((e.key === "r" || e.key === "R") && G.phase === "run" && !G.paused && !G.T.arena) { rescue(); return; }
      const k = KEY[e.key]; if (!k) return;
      e.preventDefault(); G.keys[k] = true;
    });
    on(window, "keyup", (e) => { if (!G) return; const k = KEY[e.key]; if (k) { e.preventDefault(); G.keys[k] = false; } });
    on(window, "blur", () => { if (G) G.keys = {}; });
    on(window, "resize", fit);
    on(document, "visibilitychange", () => { if (G && document.hidden && (G.phase === "run" || G.phase === "count")) pause(); });

    // thumbs
    const hold = (id, key) => {
      const b = G.$(id); let pid = null;
      const set = (v) => { G.touch[key] = v; b.classList.toggle("is-down", !!v); };
      on(b, "pointerdown", (e) => { e.preventDefault(); pid = e.pointerId; try { b.setPointerCapture(pid); } catch (err) { /* fine */ } G.touch.used = true; set(1); });
      const up = (e) => { if (pid !== null && e.pointerId === pid) { pid = null; set(0); } };
      on(b, "pointerup", up); on(b, "pointercancel", up); on(b, "lostpointercapture", up);
      on(b, "contextmenu", (e) => e.preventDefault());
    };
    hold("pad-gas", "gas"); hold("pad-brake", "brake"); hold("pad-hand", "hand");
    const st = G.$("pad-steer"), knob = G.$("pad-knob"); let sp = null;
    const steerAt = (e) => {
      const r = st.getBoundingClientRect();
      let v = clamp(((e.clientX - r.left) / r.width - 0.5) * 2.4, -1, 1);
      v = Math.sign(v) * Math.pow(Math.abs(v), 1.2);
      G.touch.steer = v; knob.style.transform = `translateX(${(v * (r.width / 2 - 26)).toFixed(1)}px)`; st.setAttribute("aria-valuenow", v.toFixed(2));
    };
    on(st, "pointerdown", (e) => { e.preventDefault(); sp = e.pointerId; try { st.setPointerCapture(sp); } catch (err) { /* fine */ } G.touch.used = true; st.classList.add("is-down"); steerAt(e); });
    on(st, "pointermove", (e) => { if (e.pointerId === sp) steerAt(e); });
    const sup = (e) => { if (sp !== null && e.pointerId === sp) { sp = null; G.touch.steer = 0; knob.style.transform = ""; st.classList.remove("is-down"); st.setAttribute("aria-valuenow", "0"); } };
    on(st, "pointerup", sup); on(st, "pointercancel", sup); on(st, "lostpointercapture", sup);
    on(G.el, "pointerdown", (e) => { if (e.pointerType === "touch") G.el.classList.add("has-touch"); });
    on(G.el, "click", (e) => {
      const b = e.target.closest("[data-g]"); if (!b || !G) return;
      const a = b.dataset.g;
      if (a === "pause") pause(); else if (a === "resume") resume(); else if (a === "start") begin();
      else if (a === "again") { hideOver(); reset(); begin(); }
      else if (a === "restart") { hideOver(); reset(); begin(); }
      else if (a === "rescue") { resume(); rescue(); }
      else if (a === "sound") { Snd.on = !Snd.on; setPref("sound", Snd.on); if (Snd.on) Snd.init(); else Snd.quiet(); b.textContent = "Sound: " + (Snd.on ? "on" : "off"); b.setAttribute("aria-pressed", Snd.on); }
      else if (a === "view") { setView(G.view === "3d" ? "top" : "3d"); b.textContent = viewLabel(); }
      else if (a === "log") addToLog(b);
      else if (a === "quit") { const h = G.hooks; if (h.onQuit) h.onQuit(); }
    });
  }

  function readInput() {
    const k = G.keys, t = G.touch, dt = 1 / 60;
    const want = (k.r ? 1 : 0) - (k.l ? 1 : 0);
    G.kSteer += clamp(want - G.kSteer, -dt * (want === 0 ? 9 : 5.5), dt * (want === 0 ? 9 : 5.5));
    const steer = Math.abs(t.steer) > 0.02 ? t.steer : G.kSteer;
    return { steer, gas: k.g || t.gas ? 1 : 0, brake: k.b || t.brake ? 1 : 0, hand: !!(k.h || t.hand) };
  }

  /* ---------- size and overlays ---------- */
  function fit() {
    if (!G) return;
    const r = G.el.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    G.W = Math.max(200, r.width); G.H = Math.max(200, r.height); G.dpr = dpr;
    G.cv.width = Math.round(G.W * dpr); G.cv.height = Math.round(G.H * dpr);
    G.base = Math.max(6.5, Math.min(G.W / 36, G.H / 78));
    if (G.stage) G.stage.size(G.W, G.H);
    drawMapBase();
  }
  function over(html) { const o = G.$("over"); o.innerHTML = `<div class="gover__card" role="dialog" aria-modal="true" tabindex="-1">${html}</div>`; o.hidden = false; const f = o.querySelector("[data-focus]"); if (f) { try { f.focus({ preventScroll: true }); } catch (e) { /* fine */ } } }
  function hideOver() { const o = G.$("over"); o.hidden = true; o.innerHTML = ""; }
  const soundBtn = () => `<button type="button" class="btn btn--quiet" data-g="sound" aria-pressed="${Snd.on}">Sound: ${Snd.on ? "on" : "off"}</button>`;
  const viewLabel = () => "View: " + (G.view === "3d" ? "3D chase" : "top-down");
  const viewBtn = () => (G.failed3d ? "" : `<button type="button" class="btn" data-g="view">${viewLabel()}</button>`);
  function showReady() {
    const M = G.M, T = G.T, touch = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    const best = bestLine();
    over(`<p class="gover__eyebrow">${esc(T.name)}</p><h2 class="display">${esc(M.name)}</h2>
      <p>${esc(M.blurb)}</p>
      <p class="gover__meta">${esc(G.car.name)}${G.tune ? " · " + esc(G.tune.name) : ""}${M.rivals ? " · " + DIFF[G.diff].name + " rivals" : ""}</p>
      ${best ? `<p class="gover__meta">Your best: <b>${best}</b></p>` : ""}
      ${G.note3d ? `<p class="gover__meta" data-note3d>${esc(G.note3d)}</p>` : ""}
      <p class="hint">${touch ? "Left thumb slides to steer. Right thumb has gas, brake and the e-brake." : "Arrow keys or WASD to drive. Space is the e-brake, P pauses" + (T.arena ? "." : ", R puts you back on the track.")} Keep the gas in and steer into a corner to slide; ease the steering to hold it.</p>
      <div class="gover__row"><button type="button" class="btn btn--primary btn--big" data-g="start" data-focus>Start</button></div>
      <div class="gover__row">${soundBtn()}<button type="button" class="btn btn--quiet" data-g="quit">Back</button></div>`);
  }
  function begin() {
    hideOver(); Snd.on = prefs().sound; Snd.init();
    if (Snd.ctx && Snd.ctx.state === "suspended") { try { Snd.ctx.resume(); } catch (e) { /* fine */ } }
    G.phase = "count"; G.count = 3.2; G.lastBeep = 4; G.paused = false; G.last = 0;
    unfocus();
  }
  /* a focused button would take the space bar, which is the e-brake */
  function unfocus() { const a = document.activeElement; if (a && a !== document.body && G.el.contains(a)) { try { a.blur(); } catch (e) { /* fine */ } } }
  function pause() {
    if (!G || G.paused || G.phase === "done" || G.phase === "ready") return;
    G.paused = true; Snd.quiet(); G.keys = {};
    over(`<h2 class="display">Paused</h2>
      <div class="gover__col"><button type="button" class="btn btn--primary btn--big" data-g="resume" data-focus>Carry on</button>
      ${G.T.arena ? "" : `<button type="button" class="btn" data-g="rescue">Put me back on the track</button>`}
      <button type="button" class="btn" data-g="restart">Start over</button>${viewBtn()}${soundBtn()}
      <button type="button" class="btn btn--quiet" data-g="quit">Leave</button></div>`);
  }
  function resume() { if (!G || !G.paused) return; G.paused = false; G.last = 0; hideOver(); unfocus(); }
  function say(text, secs, tone) { G.msg = { text, until: G.t + (secs || 1.4), tone: tone || "" }; const m = G.$("hud-msg"); m.textContent = text; m.className = "hud__msg is-on " + (tone || ""); }

  /* ---------- the loop ---------- */
  function loop(now) {
    if (!G || !G.alive) return;
    G.raf = requestAnimationFrame(loop);
    if (!G.last) G.last = now;
    let dt = Math.min(0.1, (now - G.last) / 1000); G.last = now;
    G.fdt = G.paused ? 0 : dt;
    if (G.paused) { draw(); return; }
    const inp = readInput();
    if (G.phase === "count") {
      G.count -= dt;
      const n = Math.ceil(G.count);
      if (n !== G.lastBeep && n >= 1 && n <= 3) { G.lastBeep = n; say(String(n), 0.9, "big"); Snd.beep(false); }
      G.c.rpm += ((inp.gas ? 0.7 * G.S.rev : G.S.idle) - G.c.rpm) * Math.min(1, dt * 8);
      if (G.count <= 0) { G.phase = "run"; G.t = 0; G.lapStart = 0; say("Go", 0.9, "big go"); Snd.beep(true); }
    }
    if (G.phase === "run" || G.phase === "done") {
      G.acc += dt * (G.warp || 1);
      let n = 0;
      while (G.acc >= DT && n < 14) { tick(G.phase === "done" ? { steer: 0, gas: 0, brake: 0.45, hand: false } : inp); G.acc -= DT; n++; }
      if (n === 14) G.acc = 0;
      if (G.phase === "done") { G.endT -= dt; if (G.endT <= 0 && G.$("over").hidden) showResult(); }
    }
    effects(dt);
    camera(dt);
    draw();
    const c = G.c;
    Snd.set(c.rpm / G.S.rev, G.phase === "done" ? 0 : inp.gas ? 1 : 0.15, G.phase === "run" ? Math.max(c.slipR, clamp((Math.abs(c.beta) - 8) / 30, 0, 1) * clamp(c.speed / 10, 0, 1)) : 0);
    if (G.msg && G.t > G.msg.until && G.phase !== "count") { G.msg = null; G.$("hud-msg").className = "hud__msg"; }
    if (++G.frame % 5 === 0) hud();
    if (G.frame % 6 === 0) drawMap();
  }

  /* one step of the world */
  function tick(inp) {
    const T = G.T, c = G.c, M = G.M;
    if (G.pilot && G.phase === "run" && !T.arena) inp = aiDrive(G.pilot);
    if (G.phase === "run") G.t += DT;
    let grip = 1, off = 0;
    if (!T.arena) {
      G.hint = T.nearest(c.x, c.y, G.hint); off = T.offset(c.x, c.y, G.hint);
      if (Math.abs(off) > T.half + 0.4) grip = 0.55;
    }
    SIM.step(c, G.S, inp, DT, grip);
    let hit = walls(c, G.hint);
    for (const r of G.rivals) {
      r.inp = aiDrive(r);
      const ro = T.offset(r.c.x, r.c.y, r.hint);
      SIM.step(r.c, r.S, r.inp, DT, Math.abs(ro) > T.half + 0.4 ? 0.55 : 1);
      walls(r.c, r.hint);
    }
    if (G.rivals.length) {
      const all = [c].concat(G.rivals.map((r) => r.c));
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) { const h = bump(all[i], all[j]); if (i === 0) hit = Math.max(hit, h); }
    }
    if (hit > 2.5) { G.shake = G.calm ? 0 : Math.min(1, hit / 12); Snd.thud(hit / 14); if (G.pot > 0) losePot("Hit the wall"); }
    if (G.phase !== "run") return;

    // laps
    if (!T.arena) {
      const s = T.along(c.x, c.y, G.hint); let d = s - G.lastS;
      if (d < -T.len / 2) d += T.len; else if (d > T.len / 2) d -= T.len;
      G.prog += d; G.lastS = s;
      const done = Math.floor(G.prog / T.len);
      if (done > G.lap) {
        const lapT = G.t - G.lapStart; G.laps.push(lapT); G.lap = done; G.lapStart = G.t;
        if (M.ghost) lapDone(lapT);
        if (G.lap >= M.laps) return finish();
        say(G.lap === M.laps - 1 ? "Final lap" : "Lap " + (G.lap + 1), 1.4);
      }
      const along = c.vx * T.tx[G.hint] + c.vy * T.ty[G.hint];
      G.wrongT = along < -3 ? G.wrongT + DT : 0;
      if (G.wrongT > 1.2 && (!G.msg || G.msg.text !== "Wrong way")) say("Wrong way", 1.2, "warn");
      for (const r of G.rivals) {
        const rs = T.along(r.c.x, r.c.y, r.hint); let rd = rs - r.lastS;
        if (rd < -T.len / 2) rd += T.len; else if (rd > T.len / 2) rd -= T.len;
        r.prog += rd; r.lastS = rs;
        if (r.done == null && r.prog >= M.laps * T.len) r.done = G.t;
      }
      if (M.ghost) { G.recT += DT; if (G.recT >= 0.1) { G.recT -= 0.1; G.rec.push(Math.round(c.x * 10), Math.round(c.y * 10), Math.round(c.th * 100)); } }
    } else if (G.t >= M.secs) return finish();

    if (M.drift) scoring(off);
  }

  function scoring(off) {
    const c = G.c, T = G.T;
    const onRoad = T.arena || Math.abs(off) <= T.half + 0.4;
    const a = Math.abs(c.beta);
    if (!onRoad) { G.offT += DT; if (G.offT > 0.35 && G.pot > 0) losePot("Off the track"); } else G.offT = 0;
    if (a > 115 && c.speed > 5 && G.pot > 0) losePot("Spun it");
    const sliding = onRoad && c.speed > 8 && a > 12 && a < 100 && c.u > 0;
    if (sliding) {
      let rate = c.speed * 3.6 * 2.5 * clamp(a / 35, 0.35, 1.4);
      let bonus = 1;
      if (!T.arena && T.inZone[G.hint]) bonus = 2;
      if (T.arena) for (const p of T.pillars) { if (Math.hypot(c.x - p[0], c.y - p[1]) < p[2] + 4.2) bonus = 2; }
      G.bonus = bonus > 1;
      const sign = Math.sign(c.beta);
      if (G.lastSign && sign !== G.lastSign && G.pot > 0) { G.links++; say("Linked", 0.8); }
      G.lastSign = sign;
      G.driftT += DT; G.grace = 0;
      G.mult = Math.min(5, 1 + G.links + Math.floor(G.driftT / 4));
      G.pot += rate * bonus * DT;
      G.maxAngle = Math.max(G.maxAngle, a);
    } else if (G.pot > 0) {
      G.bonus = false; G.grace += DT;
      if (G.grace > 1.3) bank();
    }
  }
  function bank() {
    const got = Math.round(G.pot * G.mult);
    if (got > 0) { G.score += got; G.bestDrift = Math.max(G.bestDrift, got); if (got >= 500) say("+" + fmtInt(got), 1.1, "good"); }
    G.pot = 0; G.mult = 1; G.links = 0; G.driftT = 0; G.grace = 0; G.lastSign = 0;
  }
  function losePot(why) { G.pot = 0; G.mult = 1; G.links = 0; G.driftT = 0; G.grace = 0; G.lastSign = 0; say(why, 1.2, "warn"); }

  /* keep a car inside the fences; returns how hard it hit */
  function walls(c, hint) {
    const T = G.T; let hit = 0;
    const bounce = (nx, ny, depth) => {
      c.x -= nx * depth; c.y -= ny * depth;
      const vn = c.vx * nx + c.vy * ny;
      if (vn > 0) { c.vx -= 1.3 * vn * nx; c.vy -= 1.3 * vn * ny; c.vx *= 0.94; c.vy *= 0.94; c.om *= 0.7; hit = Math.max(hit, vn); }
    };
    const cs = Math.abs(Math.cos(c.th)), sn = Math.abs(Math.sin(c.th));
    if (T.arena) {
      const mx = 0.8 + 1.35 * cs, my = 0.8 + 1.35 * sn;                  // nose-on it stops sooner than side-on
      if (c.x > T.hw - mx) bounce(1, 0, c.x - (T.hw - mx)); else if (c.x < -T.hw + mx) bounce(-1, 0, -T.hw + mx - c.x);
      if (c.y > T.hh - my) bounce(0, 1, c.y - (T.hh - my)); else if (c.y < -T.hh + my) bounce(0, -1, -T.hh + my - c.y);
      for (const p of T.pillars) {
        const dx = c.x - p[0], dy = c.y - p[1], d = Math.hypot(dx, dy), min = p[2] + 1.15;
        if (d < min && d > 1e-3) bounce(-dx / d, -dy / d, min - d);
      }
    } else {
      const i = T.nearest(c.x, c.y, hint), off = T.offset(c.x, c.y, i);
      const lim = T.half + T.runoff - 0.95 - 1.3 * Math.abs(-Math.cos(c.th) * T.ty[i] + Math.sin(c.th) * T.tx[i]);
      if (Math.abs(off) > lim) { const s = Math.sign(off); bounce(-T.ty[i] * s, T.tx[i] * s, Math.abs(off) - lim); }
    }
    return hit;
  }
  /* two cars touching: push them apart and trade some speed */
  function bump(a, b) {
    if (Math.abs(a.x - b.x) > 6 || Math.abs(a.y - b.y) > 6) return 0;
    let hit = 0;
    for (const fa of [1.15, -1.15]) for (const fb of [1.15, -1.15]) {
      const rax = Math.cos(a.th) * fa, ray = Math.sin(a.th) * fa, rbx = Math.cos(b.th) * fb, rby = Math.sin(b.th) * fb;
      const dx = b.x + rbx - a.x - rax, dy = b.y + rby - a.y - ray, d = Math.hypot(dx, dy), min = 1.9;
      if (d >= min || d < 1e-3) continue;
      const nx = dx / d, ny = dy / d, pen = (min - d) / 2;
      a.x -= nx * pen; a.y -= ny * pen; b.x += nx * pen; b.y += ny * pen;
      const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rv < 0) {
        const j = -1.25 * rv / 2;
        a.vx -= j * nx; a.vy -= j * ny; b.vx += j * nx; b.vy += j * ny;
        a.om -= j * (rax * ny - ray * nx) / 4; b.om += j * (rbx * ny - rby * nx) / 4;
        hit = Math.max(hit, -rv);
      }
    }
    return hit;
  }

  /* a rival's hands and feet: aim at a point up the road, keep to the speed the corner allows */
  function aiDrive(r) {
    const T = G.T, c = r.c;
    r.hint = T.nearest(c.x, c.y, r.hint);
    const s = T.along(c.x, c.y, r.hint), off = T.offset(c.x, c.y, r.hint);
    const tp = T.at(s + 7 + c.speed * 0.42, r.lane);
    const vdir = c.speed > 3 ? Math.atan2(c.vy, c.vx) : c.th;
    const e = wrap(Math.atan2(tp.y - c.y, tp.x - c.x) - vdir);
    let vt = r.prof[(r.hint + 2) % T.n] * r.pace * (r.done != null ? 0.7 : 1);
    // do not drive through the car in front
    const all = [G.c].concat(G.rivals.map((x) => x.c));
    for (const o of all) {
      if (o === c) continue;
      const dx = o.x - c.x, dy = o.y - c.y, ahead = dx * Math.cos(c.th) + dy * Math.sin(c.th), side = -dx * Math.sin(c.th) + dy * Math.cos(c.th);
      if (ahead > 0 && ahead < 9 + c.speed * 0.25 && Math.abs(side) < 1.9) vt = Math.min(vt, Math.max(o.speed - 0.5, 4));
    }
    let gas = 0, brake = 0;
    if (c.speed < vt - 0.5) gas = Math.min(1, (vt - c.speed) / 3 + 0.25); else if (c.speed > vt + 0.8) brake = Math.min(1, (c.speed - vt) / 4);
    // stuck, backwards or pinned on a fence: start again from the middle of the road
    const along = Math.cos(c.th) * T.tx[r.hint] + Math.sin(c.th) * T.ty[r.hint];
    r.stuck = (c.speed < 1.5 || along < 0 || Math.abs(off) > T.half + T.runoff - 1.4) && G.phase === "run" ? r.stuck + DT : 0;
    if (r.stuck > 2.2) { const p = T.at(s, 0); Object.assign(c, SIM.spawn(p.x, p.y, p.th)); c.vx = Math.cos(p.th) * 6; c.vy = Math.sin(p.th) * 6; r.stuck = 0; }
    return { steer: clamp(e * 3.2, -1, 1), gas, brake, hand: false };
  }

  function rescue() {
    const T = G.T; if (T.arena) return;
    const p = T.at(T.along(G.c.x, G.c.y, G.hint), 0), keep = { gear: 0 };
    Object.assign(G.c, SIM.spawn(p.x, p.y, p.th), keep);
    if (G.pot > 0) losePot("Back on track"); else say("Back on track", 1);
  }

  /* ---------- finishing ---------- */
  function standings() {
    const rows = [{ me: true, name: "You", prog: G.prog, done: G.phase === "done" ? G.result && G.result.time : null }].concat(G.rivals.map((r) => ({ name: r.name, prog: r.prog, done: r.done })));
    rows.sort((a, b) => (a.done != null && b.done != null ? a.done - b.done : a.done != null ? -1 : b.done != null ? 1 : b.prog - a.prog));
    return rows;
  }
  function saveBest(key, rec, lowerIsBetter) {
    const car = DG.car(G.route.car); if (!car) return false;
    car.best = car.best && typeof car.best === "object" ? car.best : {};
    const old = car.best[key];
    if (old && Number.isFinite(old.v) && (lowerIsBetter ? rec.v >= old.v : rec.v <= old.v)) return false;
    car.best[key] = Object.assign({ at: Date.now(), tune: G.tune ? G.tune.name : "" }, rec);
    DG.saveCar(car);
    return true;
  }
  function bestLine() {
    const b = (G.car.best || {})[bestKey()]; if (!b) return "";
    return G.mode === "race" ? ordinal(b.pos) + " in " + fmtTime(b.t) : G.mode === "time" ? fmtTime(b.v) + " lap" : fmtInt(b.v) + " pts";
  }
  const bestKey = () => G.mode === "free" ? "free" : G.mode === "race" ? "race:" + G.T.id + ":" + G.diff : G.mode + ":" + G.T.id;
  const ordinal = (n) => n + (n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th");

  function lapDone(lapT) {
    const old = G.ghost;
    if (!old || lapT < old.t) {
      const g = { t: +lapT.toFixed(3), car: G.car.name, look: { body: G.look.body, color: G.look.color }, p: G.rec.slice() };
      DG.ls.set(ghostKey(G.T.id), JSON.stringify(g)); G.ghost = g;
      if (old) say("Best lap " + fmtTime(lapT), 1.6, "good");
    }
    G.rec = [];
  }
  function finish() {
    const M = G.M;
    if (M.drift && G.pot > 0) bank();
    G.phase = "done"; G.endT = 1.3;
    const res = { time: G.t };
    if (G.mode === "race") {
      res.time = G.t; G.result = res;
      const order = standings(); res.order = order; res.pos = order.findIndex((r) => r.me) + 1;
      res.best = saveBest(bestKey(), { v: res.pos * 100000 + G.t, pos: res.pos, t: +G.t.toFixed(2) }, true);
      res.text = `Circuit race, ${ordinal(res.pos)} of ${order.length} (${DIFF[G.diff].name}), ${fmtTime(G.t)}`;
      say(res.pos === 1 ? "You win" : "Finished " + ordinal(res.pos), 2, res.pos === 1 ? "good big" : "big");
    } else if (G.mode === "time") {
      res.lap = Math.min.apply(null, G.laps);
      res.best = saveBest(bestKey(), { v: +res.lap.toFixed(3) }, true);
      res.text = `Time attack, best lap ${fmtTime(res.lap)}`;
      say("Finished", 1.6, "big");
    } else {
      res.score = G.score;
      res.best = G.score > 0 && saveBest(bestKey(), { v: G.score }, false);
      res.text = `${M.name}, ${fmtInt(G.score)} pts`;
      say(G.mode === "free" ? "Time" : "Finished", 1.6, "big");
    }
    G.result = res;
  }
  function showResult() {
    const r = G.result, M = G.M; let body = "";
    Snd.quiet();
    if (G.mode === "race") {
      body = `<ol class="gover__order">${r.order.map((o, i) => `<li class="${o.me ? "is-me" : ""}"><span>${i + 1}</span><b>${esc(o.name)}</b><i class="num">${o.me ? fmtTime(r.time) : o.done != null ? fmtTime(o.done) : "still racing"}</i></li>`).join("")}</ol>
        <p class="gover__meta">Best lap <b class="num">${fmtTime(Math.min.apply(null, G.laps))}</b></p>`;
    } else if (G.mode === "time") {
      body = `<p class="gover__big num">${fmtTime(r.lap)}</p><p class="gover__meta">best lap</p>
        <ol class="gover__order">${G.laps.map((t, i) => `<li class="${t === r.lap ? "is-me" : ""}"><span>${i + 1}</span><b>Lap ${i + 1}</b><i class="num">${fmtTime(t)}</i></li>`).join("")}</ol>`;
    } else {
      body = `<p class="gover__big num">${fmtInt(r.score)}</p><p class="gover__meta">points</p>
        <dl class="gover__stats"><div><dt>Best single drift</dt><dd class="num">${fmtInt(G.bestDrift)}</dd></div><div><dt>Biggest angle</dt><dd class="num">${Math.round(G.maxAngle)}°</dd></div>${G.T.arena ? "" : `<div><dt>Time</dt><dd class="num">${fmtTime(r.time)}</dd></div>`}</dl>`;
    }
    over(`<p class="gover__eyebrow">${esc(G.T.name)} · ${esc(G.car.name)}</p><h2 class="display">${esc(G.mode === "race" ? (r.pos === 1 ? "You win" : "Finished " + ordinal(r.pos)) : M.name)}</h2>
      ${r.best ? `<p><span class="pill pill--on">New best for this car</span></p>` : ""}${body}
      <div class="gover__row"><button type="button" class="btn btn--primary btn--big" data-g="again" data-focus>Go again</button></div>
      <div class="gover__row"><button type="button" class="btn" data-g="log">Add to this car's log</button><button type="button" class="btn btn--quiet" data-g="quit">Done</button></div>`);
  }
  function addToLog(btn) {
    const car = DG.car(G.route.car); if (!car || !G.result || G.logged) return;
    const d = new Date(), pad = (n) => (n < 10 ? "0" : "") + n;
    car.log.push({ id: DG.uid(), date: d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()), track: G.T.name + " (Drive)", result: G.result.text, tune: G.tune ? G.tune.name : "", note: "" });
    DG.saveCar(car); G.logged = true;
    btn.disabled = true; btn.textContent = "Added to the log";
  }

  /* ---------- smoke, tire marks, camera ---------- */
  function effects(dt) {
    const cars = [G.c].concat(G.rivals.map((r) => r.c));
    if (!G.wheelPrev || G.wheelPrev.length !== cars.length) G.wheelPrev = cars.map(() => null);
    cars.forEach((c, n) => {
      const cs = Math.cos(c.th), sn = Math.sin(c.th);
      const rl = [c.x - 1.3 * cs + 0.8 * sn, c.y - 1.3 * sn - 0.8 * cs], rrw = [c.x - 1.3 * cs - 0.8 * sn, c.y - 1.3 * sn + 0.8 * cs];
      const slip = G.phase === "run" || G.phase === "done" ? Math.max(c.slipR, clamp((Math.abs(c.beta) - 10) / 25, 0, 1)) * clamp(c.speed / 6, 0, 1) : 0;
      const prev = G.wheelPrev[n];
      if (slip > 0.3 && prev && Math.hypot(prev[0] - rl[0], prev[1] - rl[1]) < 3) {
        G.marks.push(prev[0], prev[1], rl[0], rl[1], prev[2], prev[3], rrw[0], rrw[1]);
        if (G.marks.length > 8 * 520) G.marks.splice(0, 8 * 40);
      }
      G.wheelPrev[n] = [rl[0], rl[1], rrw[0], rrw[1]];
      if (slip > 0.35 && G.smoke.length < 150 && Math.random() < slip * dt * 50) {
        const w = Math.random() < 0.5 ? rl : rrw;
        G.smoke.push({ x: w[0], y: w[1], vx: c.vx * 0.25 + (Math.random() - 0.5) * 2, vy: c.vy * 0.25 + (Math.random() - 0.5) * 2, r: 0.5 + Math.random() * 0.4, life: 0, max: 0.7 + Math.random() * 0.6 });
      }
    });
    for (let i = G.smoke.length - 1; i >= 0; i--) {
      const p = G.smoke[i]; p.life += dt; if (p.life >= p.max) { G.smoke.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 1 - 2 * dt; p.vy *= 1 - 2 * dt; p.r += dt * 2.4;
    }
    G.shake = Math.max(0, G.shake - dt * 3);
  }
  function camera(dt) {
    const c = G.c, cam = G.cam;
    const want = c.speed > 4 && Math.abs(c.beta) < 100 && c.u > 0 ? Math.atan2(c.vy, c.vx) : c.th;
    cam.ang += wrap(want - cam.ang) * Math.min(1, dt * 3.2);
    const ahead = 3 + c.speed * 0.22;
    cam.x += (c.x + Math.cos(cam.ang) * ahead - cam.x) * Math.min(1, dt * 7);
    cam.y += (c.y + Math.sin(cam.ang) * ahead - cam.y) * Math.min(1, dt * 7);
    cam.zoom += ((1 - 0.34 * clamp(c.speed / 45, 0, 1)) - cam.zoom) * Math.min(1, dt * 2);
  }

  /* where the best lap's car is right now */
  function ghostAt() {
    if (!G.ghost || G.phase === "ready" || !G.M.ghost) return null;
    const g = G.ghost, f = (G.phase === "run" ? G.t - G.lapStart : 0) * 10, i = Math.floor(f), u = f - i, a = i * 3;
    if (a + 5 >= g.p.length) return null;
    return { x: (g.p[a] + (g.p[a + 3] - g.p[a]) * u) / 10, y: (g.p[a + 1] + (g.p[a + 4] - g.p[a + 1]) * u) / 10, th: g.p[a + 2] / 100 + wrap(g.p[a + 5] / 100 - g.p[a + 2] / 100) * u, steer: 0 };
  }

  function draw3d() {
    const st = G.stage, V = G.cars3, c = G.c, dt = G.fdt || 0;
    V.me.set(c, c.braking, dt);
    for (let i = 0; i < G.rivals.length; i++) { const r = G.rivals[i]; if (V.rivals[i]) V.rivals[i].set(r.c, r.inp.brake > 0.1, dt); }
    const gp = ghostAt();
    if (gp) {
      const key = String(G.ghost.look && G.ghost.look.body) + (G.ghost.look && G.ghost.look.color);
      if (!V.ghost || V.ghostKey !== key) { if (V.ghost) V.ghost.remove(); V.ghost = st.car(G.ghost.look, { ghost: true }); V.ghostKey = key; }
      V.ghost.set(gp, false, 0);
    }
    if (V.ghost) V.ghost.show(!!gp);
    st.marks(G.marks);
    st.smokeStart();
    for (const p of G.smoke) st.puff(p.x, 0.3 + p.life * 1.5, p.y, p.r * 2.5, 0.5 * (1 - p.life / p.max));
    st.smokeEnd();
    st.lift(touchUi() ? (st.portrait() ? 0.2 : 0.1) : 0.04);
    if (G.phase === "ready") st.orbit(c.x, c.y, c.th, performance.now() / 1000);
    else st.chase(c.x, c.y, G.cam.ang, c.speed, G.shake);
    st.render();
  }

  function draw() {
    if (using3d()) { if (G.stage.lost || G.stage.hopeless) no3d(G.stage.hopeless); else return draw3d(); }
    const ctx = G.ctx, T = G.T, W = G.W, H = G.H, cam = G.cam, z = G.base * cam.zoom;
    ctx.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
    ctx.fillStyle = COL.out; ctx.fillRect(0, 0, W, H);
    const sx = (Math.random() - 0.5) * G.shake * 10, sy = (Math.random() - 0.5) * G.shake * 10;
    ctx.translate(W / 2 + sx, H * (touchUi() ? 0.56 : 0.62) + sy); ctx.scale(z, z); ctx.rotate(-cam.ang - Math.PI / 2); ctx.translate(-cam.x, -cam.y);
    ctx.lineJoin = "round"; ctx.lineCap = "butt";
    if (T.arena) {
      ctx.fillStyle = COL.wall; ctx.fillRect(-T.hw - 2.4, -T.hh - 2.4, T.hw * 2 + 4.8, T.hh * 2 + 4.8);
      ctx.fillStyle = COL.road; ctx.fillRect(-T.hw, -T.hh, T.hw * 2, T.hh * 2);
      ctx.strokeStyle = "rgba(255,255,255,.1)"; ctx.lineWidth = 0.16; ctx.beginPath();
      for (let x = -T.hw + 10; x < T.hw - 9; x += 5) { ctx.moveTo(x, -T.hh + 2); ctx.lineTo(x, -T.hh + 8); ctx.moveTo(x, T.hh - 2); ctx.lineTo(x, T.hh - 8); }
      ctx.stroke();
      ctx.strokeStyle = "rgba(242,194,48,.55)"; ctx.lineWidth = 0.6; ctx.strokeRect(-T.hw + 0.3, -T.hh + 0.3, T.hw * 2 - 0.6, T.hh * 2 - 0.6);
      for (const p of T.pillars) {
        ctx.strokeStyle = "rgba(255,112,48,.3)"; ctx.lineWidth = 0.3; ctx.setLineDash([1.6, 1.6]); ctx.beginPath(); ctx.arc(p[0], p[1], p[2] + 4.2, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = "rgba(0,0,0,.3)"; ctx.beginPath(); ctx.arc(p[0] + 0.5, p[1] + 0.6, p[2], 0, TAU); ctx.fill();
        ctx.fillStyle = "#f2c230"; ctx.beginPath(); ctx.arc(p[0], p[1], p[2], 0, TAU); ctx.fill();
        ctx.fillStyle = "#14161b"; ctx.beginPath(); ctx.arc(p[0], p[1], p[2] * 0.55, 0, TAU); ctx.fill();
      }
    } else {
      const w = T.width, full = w + 2 * T.runoff;
      ctx.strokeStyle = COL.wall; ctx.lineWidth = full + 1.6; ctx.stroke(G.path);
      ctx.strokeStyle = COL.grass; ctx.lineWidth = full; ctx.stroke(G.path);
      ctx.strokeStyle = COL.kerbA; ctx.lineWidth = w + 1.5; ctx.stroke(G.path);
      ctx.strokeStyle = COL.kerbB; ctx.setLineDash([2.5, 2.5]); ctx.stroke(G.path); ctx.setLineDash([]);
      ctx.strokeStyle = COL.road; ctx.lineWidth = w; ctx.stroke(G.path);
      if (G.M.drift) { ctx.strokeStyle = COL.zone; ctx.lineWidth = w; for (const q of G.zonePaths) ctx.stroke(q); }
      ctx.strokeStyle = COL.line; ctx.lineWidth = 0.22; ctx.setLineDash([3, 5]); ctx.stroke(G.path); ctx.setLineDash([]);
      // start line
      const s0 = T.at(0, 0);
      ctx.save(); ctx.translate(s0.x, s0.y); ctx.rotate(s0.th);
      const n = Math.round(w / 1.2), cell = w / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) { ctx.fillStyle = (i + j) % 2 ? "#f3f3ef" : "#15171b"; ctx.fillRect(-1.2 + j * 1.2, -w / 2 + i * cell, 1.2, cell); }
      ctx.restore();
    }
    // tire marks
    if (G.marks.length) {
      ctx.strokeStyle = "rgba(12,12,14,.42)"; ctx.lineWidth = 0.28; ctx.lineCap = "round"; ctx.beginPath();
      const m = G.marks; for (let i = 0; i < m.length; i += 4) { ctx.moveTo(m[i], m[i + 1]); ctx.lineTo(m[i + 2], m[i + 3]); }
      ctx.stroke();
    }
    const gp = ghostAt();
    if (gp) drawCar(ctx, gp, Object.assign({}, G.ghost.look, { graphic: "none", wing: "none" }), { alpha: 0.38, ghost: true });
    for (const r of G.rivals) drawCar(ctx, r.c, r.look, { brake: r.inp.brake > 0.1 });
    drawCar(ctx, G.c, G.look, { brake: G.c.braking });
    for (const p of G.smoke) { const a = 0.3 * (1 - p.life / p.max); ctx.fillStyle = `rgba(236,236,232,${a.toFixed(3)})`; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill(); }
  }

  /* ---------- the read-outs ---------- */
  function hud(full) {
    const c = G.c, M = G.M, T = G.T, $ = G.$;
    $("hud-kmh").textContent = Math.round(c.speed * 3.6);
    $("hud-gear").textContent = c.rev ? "R" : c.gear + 1;
    const rf = clamp(c.rpm / G.S.rev, 0, 1), bar = $("hud-rpm");
    bar.style.transform = `scaleX(${rf.toFixed(3)})`; bar.classList.toggle("is-red", rf > 0.93);
    const cell = (k, v) => `<div><span>${k}</span><b class="num">${v}</b></div>`;
    let top = "";
    if (G.mode === "free") top = cell("Time", fmtTime(Math.max(0, M.secs - G.t)).slice(0, -3)) + cell("Score", fmtInt(G.score));
    else if (G.mode === "drift") top = cell("Lap", Math.min(G.lap + 1, M.laps) + "/" + M.laps) + cell("Score", fmtInt(G.score));
    else if (G.mode === "race") { const pos = standings().findIndex((r) => r.me) + 1; top = cell("Lap", Math.min(G.lap + 1, M.laps) + "/" + M.laps) + cell("Place", pos + "/" + (G.rivals.length + 1)) + cell("Time", fmtTime(G.t).slice(0, -1)); }
    else top = cell("Lap", Math.min(G.lap + 1, M.laps) + "/" + M.laps) + cell("This lap", fmtTime(G.phase === "run" ? G.t - G.lapStart : 0).slice(0, -1)) + cell("Best", G.ghost ? fmtTime(G.ghost.t) : "–");
    if (full || G.topHtml !== top) { $("hud-top").innerHTML = top; G.topHtml = top; }
    const pot = $("hud-pot");
    if (M.drift && G.pot > 0.5) {
      pot.hidden = false; $("hud-pot-v").textContent = "+" + fmtInt(G.pot); $("hud-pot-x").textContent = "×" + G.mult;
      $("hud-pot-a").textContent = G.grace > 0 ? "" : Math.round(Math.abs(c.beta)) + "°" + (G.bonus ? (T.arena ? " close" : " zone") + " ×2" : "");
      $("hud-grace").style.transform = `scaleX(${clamp(1 - G.grace / 1.3, 0, 1).toFixed(2)})`;
      pot.classList.toggle("is-bonus", !!G.bonus);
    } else pot.hidden = true;
  }
  function mapXY(x, y) { const b = G.bounds, m = G.map; return [m.ox + (x - b.x0) * m.k, m.oy + (y - b.y0) * m.k]; }
  function drawMapBase() {
    const b = G.bounds, size = 184, pad = 10, k = Math.min((size - 2 * pad) / (b.x1 - b.x0), (size - 2 * pad) / (b.y1 - b.y0));
    G.map = { k, ox: (size - (b.x1 - b.x0) * k) / 2, oy: (size - (b.y1 - b.y0) * k) / 2 };
    drawMap();
  }
  function drawMap() {
    const cv = G.$("hud-map"); if (!cv || !G.map) return;
    const ctx = cv.getContext("2d"), T = G.T;
    ctx.clearRect(0, 0, 184, 184);
    ctx.lineJoin = "round";
    if (T.arena) {
      const a = mapXY(-T.hw, -T.hh), b = mapXY(T.hw, T.hh);
      ctx.fillStyle = "rgba(255,255,255,.16)"; ctx.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
      ctx.fillStyle = "#f2c230"; for (const p of T.pillars) { const q = mapXY(p[0], p[1]); ctx.beginPath(); ctx.arc(q[0], q[1], 4, 0, TAU); ctx.fill(); }
    } else {
      ctx.strokeStyle = "rgba(255,255,255,.75)"; ctx.lineWidth = 5; ctx.beginPath();
      for (let i = 0; i <= T.n; i += 2) { const q = mapXY(T.x[i % T.n], T.y[i % T.n]); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }
      ctx.closePath(); ctx.stroke();
      const s = mapXY(T.x[0], T.y[0]); ctx.fillStyle = "#14161b"; ctx.fillRect(s[0] - 2, s[1] - 6, 4, 12);
    }
    for (const r of G.rivals) { const q = mapXY(r.c.x, r.c.y); ctx.fillStyle = r.look.color; ctx.strokeStyle = "#000"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(q[0], q[1], 6, 0, TAU); ctx.fill(); ctx.stroke(); }
    const q = mapXY(G.c.x, G.c.y); ctx.fillStyle = "#ff5b2e"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(q[0], q[1], 7, 0, TAU); ctx.fill(); ctx.stroke();
  }

  function stop() {
    if (!G) return;
    G.alive = false; cancelAnimationFrame(G.raf);
    G.off.forEach((f) => { try { f(); } catch (e) { /* fine */ } });
    if (G.stage) { try { G.stage.dispose(); } catch (e) { /* fine */ } }
    Snd.close();
    G = null;
  }

  /* Hand the wheel to the driver the rivals use. The tests lap the circuits this way. */
  function autopilot(pace, warp) {
    if (!G || G.T.arena) return false;
    G.pilot = { c: G.c, S: G.S, prof: G.T.profile(0.86 * G.S.muLat * SIM.G, 7.5, G.S.accelAt, G.S.vTop), pace: pace || 0.9, lane: 0, hint: -1, stuck: 0, done: null };
    G.warp = warp || 1;
    return true;
  }

  DG.game = { mount, stop, autopilot, MODES, DIFF, prefs, setPref, drawCar, fmtTime, fmtInt, ordinal, Snd, running: () => !!G, state: () => G };
})();
