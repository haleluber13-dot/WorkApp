/* Drift Garage — the drag strip.
   Hold the button to stage, let go on green, then tap it to change gear when
   the needle is in the green. Reaction and shift timing are yours; the rest is
   the car. Drawn in 3D from behind the car, or from the side with the garage
   drawings when the top-down view is chosen or 3D cannot run. */
(function () {
  "use strict";
  const DG = window.DG, SIM = DG.sim, esc = DG.esc;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const DT = 1 / 120, LEN = 400, TAU = Math.PI * 2, LANE = 2.5;
  const RIVAL = { easy: { mul: 0.9, rt: 0.5, shift: 0.86 }, med: { mul: 0.97, rt: 0.36, shift: 0.9 }, hard: { mul: 1.03, rt: 0.24, shift: 0.95 } };
  const RLOOK = { body: "sedan", color: "#1d6fd6", accent: "#f3f3ef", wing: "gt", graphic: "stripe", wheel: "#e9e9e4" };
  let D = null;

  function carImage(look) {
    const img = new Image();
    const svg = DG.art.side(look, {}).replace('<svg class="carart"', '<svg width="840" height="316"');
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    return img;
  }
  const wheelsOf = (look) => {
    const A = DG.art, L = Object.assign({}, A.DEFAULT_LOOK, look || {}), st = A.STYLES[L.body] || A.STYLES.coupe;
    const size = clamp(+L.wheelSize || 17, 15, 20);
    return { xf: st.xf, xr: st.xr, cy: 140 - (24.2 + (size - 15) * 0.75), rim: 13 + (size - 15) * 1.75 };
  };

  function mount(el, route, hooks) {
    stop();
    const car = DG.car(route.car), tune = car ? DG.tune(car, route.tune) : null;
    if (!car) { el.innerHTML = `<div class="gover"><div class="gover__card"><h2>That car is gone</h2><button class="btn btn--primary" data-g="quit">Back</button></div></div>`; el.addEventListener("click", () => hooks && hooks.onQuit && hooks.onQuit()); return; }
    const Snd = DG.game.Snd; Snd.on = DG.game.prefs().sound;
    el.innerHTML = `
      <canvas class="play__cv" aria-label="Drag race, 400 metres"></canvas>
      <canvas class="play__gl" aria-label="Drag race, 400 metres" hidden></canvas>
      <div class="hud">
        <button type="button" class="hud__pause" data-g="pause" aria-label="Pause">❚❚</button>
        <div class="hud__top" id="hud-top"></div>
        <div class="tree" id="tree" aria-hidden="true"><i></i><i></i><i></i><i class="tree__go"></i></div>
        <div class="hud__msg" id="hud-msg" role="status" aria-live="polite"></div>
      </div>
      <div class="dragpad">
        <div class="strip" aria-hidden="true"><i class="strip__them" id="strip-them"></i><i class="strip__me" id="strip-me"></i></div>
        <div class="tach" aria-hidden="true"><div class="tach__good"></div><div class="tach__perfect"></div><i id="tach-n"></i></div>
        <div class="tach__lab"><span><b id="tach-rpm" class="num">1,000</b> rpm</span><span>Gear <b id="tach-gear" class="num">1</b></span></div>
        <button type="button" class="pad__b dragpad__go" id="drag-go">Hold to stage</button>
      </div>
      <div class="gover" id="over" hidden></div>`;
    const cv = el.querySelector(".play__cv");
    D = {
      el, cv, gl: el.querySelector(".play__gl"), view: DG.game.prefs().view, stage: null, lit: [0, false, false], ax: 0, rax: 0, pv: 0, rpv: 0,
      ctx: cv.getContext("2d"), route, car, tune, hooks: hooks || {}, Snd,
      S: SIM.setup(car, tune), diff: RIVAL[route.diff] ? route.diff : "med",
      img: carImage(car.look), rimg: carImage(RLOOK), wh: wheelsOf(car.look), rwh: wheelsOf(RLOOK),
      $: (id) => el.querySelector("#" + id), off: [], alive: true, raf: 0, last: 0, acc: 0, frame: 0, held: false
    };
    D.RS = SIM.setup({ power: D.S.hp0, weight: D.S.mass, drive: D.S.drive }, tune);
    reset(); listen(); fit(); showReady();
    if (D.view === "3d") start3d();
    D.raf = requestAnimationFrame(loop);
  }

  /* ---------- the 3D view, with the side view as the fallback ---------- */
  function start3d() {
    const me = D, V = DG.v3;
    if (!V) return no3d(false);
    if (me.stage) { show3d(true); return; }
    if (me.loading3d) return;
    me.loading3d = true;
    V.load().then(() => {
      me.loading3d = false;
      if (D !== me || !me.alive || me.view !== "3d") return;
      const st = V.create(me.gl);
      st.strip(LEN);
      me.cars3 = { me: st.car(me.car.look), them: st.car(RLOOK) };
      me.stage = st; st.lights.apply(st, me.lit); show3d(true);
    }).catch(() => { me.loading3d = false; if (D === me) no3d(false); });
  }
  function show3d(on) { D.gl.hidden = !on; D.cv.hidden = on; fit(); }
  function no3d(slow) {
    if (D.stage) { try { D.stage.dispose(); } catch (e) { /* fine */ } D.stage = null; }
    D.view = "top"; D.failed3d = true; show3d(false);
    if (slow) DG.game.setPref("view", "top");
    const text = slow ? "3D is too slow on this device, so this is the side view" : "The 3D view cannot run here, so this is the side view";
    D.note3d = text + ".";
    if (D.phase === "ready") showReady(); else say(text, 3.5);   // the start card would cover a message on the strip
  }
  function setView(v) {
    if (D.failed3d) return;
    D.view = v; DG.game.setPref("view", v);
    if (v === "3d") start3d(); else show3d(false);
  }
  const viewLabel = () => "View: " + (D.view === "3d" ? "3D chase" : "side-on");
  function draw3d() {
    const st = D.stage, me = D.me, them = D.them, dt = D.fdt || 0, C = D.cars3;
    if (dt > 0) {
      D.ax += (clamp((me.v - D.pv) / dt, -12, 14) - D.ax) * 0.2; D.pv = me.v;
      D.rax += (clamp((them.v - D.rpv) / dt, -12, 14) - D.rax) * 0.2; D.rpv = them.v;
    }
    // the nose sits on the line, so the car itself is a little behind it
    C.me.set({ x: me.x - 2.3, y: LANE, th: 0, steer: 0, u: me.v, wheel: me.v * (1 + me.spin * 1.5), om: 0, ax: D.ax }, D.meDone != null && me.v > 2, dt);
    C.them.set({ x: them.x - 2.3, y: -LANE, th: 0, steer: 0, u: them.v, wheel: them.v, om: 0, ax: D.rax }, D.themDone != null && them.v > 2, dt);
    st.smokeStart();
    D.smoke.forEach((p, i) => st.puff(p.x + 0.1, 0.3 - p.y, LANE + (i % 2 ? 0.76 : -0.76), p.r * 2.4, 0.5 * (1 - p.life / p.max)));
    st.smokeEnd();
    // the pad covers the bottom of the screen, or the right of it on a phone held sideways
    const port = st.portrait(), beside = !port && D.H < 500, k = clamp(me.v / 60, 0, 1);
    st.lift(beside ? 0.05 : 0.3);
    if (beside) st.look(me.x - 9.6 - 1.2 * k, 2.6, LANE * 1.1, me.x + 16, 0.9, LANE * 2.5, 56 + 9 * k);
    else st.look(me.x - 2.3 - (port ? 11.5 : 8.2) - 1.2 * k, port ? 4 : 2.8, LANE * 0.3, me.x + 16, 0.9, 0, (port ? 70 : 54) + 9 * k);
    st.render();
  }

  function reset() {
    D.phase = "ready"; D.paused = false; D.t = 0; D.wait = 0; D.lights = 0; D.green = null; D.rt = null; D.foul = false;
    D.me = SIM.dragCar(D.S, 1); D.them = SIM.dragCar(D.RS, RIVAL[D.diff].mul);
    D.themRt = RIVAL[D.diff].rt + (Math.random() - 0.5) * 0.12; D.themGo = false;
    D.meDone = null; D.themDone = null; D.endT = 0; D.shifts = []; D.smoke = []; D.spinA = 0; D.rspinA = 0; D.msgT = 0; D.result = null; D.logged = false; D.limT = 0;
    lights(0); label();
  }
  function label() {
    const b = D.$("drag-go"); if (!b) return;
    b.textContent = D.phase === "run" ? (D.me.gear >= D.S.gears.length - 1 ? "Top gear" : "Shift") : D.held ? "Let go on green" : "Hold to stage";
    b.classList.toggle("is-shift", D.phase === "run");
  }
  function lights(n, green, red) {
    D.lit = [n, !!green, !!red]; if (D.stage) D.stage.lights(n, !!green, !!red);
    const t = D.$("tree"); if (!t) return;
    Array.prototype.forEach.call(t.children, (c, i) => { c.className = (i === 3 ? "tree__go " : "") + (i < 3 && i < n && !green ? "is-on" : "") + (i === 3 && green ? " is-on" : "") + (i === 3 && red ? " is-red" : ""); });
  }
  function say(text, secs, tone) { const m = D.$("hud-msg"); m.textContent = text; m.className = "hud__msg is-on " + (tone || ""); D.msgT = secs || 1.2; }

  function press() {
    if (!D || D.paused) return;
    if (D.phase === "stage") { D.held = true; D.phase = "armed"; D.wait = 0.9 + Math.random() * 1.1; D.lights = 0; label(); }
    else if (D.phase === "run") {
      const q = SIM.dragShift(D.me, D.S);
      if (q) { D.shifts.push(q); say(q === "perfect" ? "Perfect shift" : q === "good" ? "Good shift" : "Too early", 0.8, q === "early" ? "warn" : "good"); label(); }
    }
  }
  function release() {
    if (!D || !D.held) return;
    D.held = false;
    if (D.phase !== "armed") { label(); return; }
    if (D.green == null) {
      if (D.lights === 0) { D.phase = "stage"; label(); return; }   // let go before the lights began: just stage again
      D.foul = true; D.phase = "done"; D.endT = 1.1; lights(0, false, true); say("Jumped the start", 1.6, "warn"); D.Snd.thud(0.5);
      return;
    }
    D.rt = D.t - D.green; D.phase = "run"; label();
    if (D.rt < 0.12) say("Great start", 0.9, "good");
  }

  function listen() {
    const on = (target, type, fn, opt) => { target.addEventListener(type, fn, opt); D.off.push(() => target.removeEventListener(type, fn, opt)); };
    const b = D.$("drag-go"); let pid = null;
    on(b, "pointerdown", (e) => { e.preventDefault(); pid = e.pointerId; try { b.setPointerCapture(pid); } catch (err) { /* fine */ } b.classList.add("is-down"); press(); });
    const up = (e) => { if (pid !== null && e.pointerId === pid) { pid = null; b.classList.remove("is-down"); release(); } };
    on(b, "pointerup", up); on(b, "pointercancel", up); on(b, "lostpointercapture", up);
    on(b, "contextmenu", (e) => e.preventDefault());
    let keyDown = false;
    on(window, "keydown", (e) => {
      if (!D || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape" || e.key === "p" || e.key === "P") { if (D.phase !== "ready" && D.phase !== "done") { e.preventDefault(); D.paused ? resume() : pause(); } return; }
      if (e.key === "Enter" && D.phase === "ready") { e.preventDefault(); begin(); return; }
      if (e.key === " " || e.key === "ArrowUp" || e.key === "w" || e.key === "W") { e.preventDefault(); if (!keyDown && !e.repeat) { keyDown = true; press(); } }
    });
    on(window, "keyup", (e) => { if (e.key === " " || e.key === "ArrowUp" || e.key === "w" || e.key === "W") { e.preventDefault(); keyDown = false; release(); } });
    on(window, "resize", fit);
    on(document, "visibilitychange", () => { if (D && document.hidden && D.phase !== "ready" && D.phase !== "done") pause(); });
    on(D.el, "click", (e) => {
      const x = e.target.closest("[data-g]"); if (!x || !D) return;
      const a = x.dataset.g;
      if (a === "pause") pause(); else if (a === "resume") resume(); else if (a === "start") begin();
      else if (a === "again" || a === "restart") { hideOver(); reset(); begin(); }
      else if (a === "sound") { D.Snd.on = !D.Snd.on; DG.game.setPref("sound", D.Snd.on); if (D.Snd.on) D.Snd.init(); else D.Snd.quiet(); x.textContent = "Sound: " + (D.Snd.on ? "on" : "off"); x.setAttribute("aria-pressed", D.Snd.on); }
      else if (a === "view") { setView(D.view === "3d" ? "top" : "3d"); x.textContent = viewLabel(); }
      else if (a === "log") addToLog(x);
      else if (a === "quit") { if (D.hooks.onQuit) D.hooks.onQuit(); }
    });
  }

  function fit() {
    if (!D) return;
    const r = D.el.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    D.W = Math.max(200, r.width); D.H = Math.max(200, r.height); D.dpr = dpr;
    D.cv.width = Math.round(D.W * dpr); D.cv.height = Math.round(D.H * dpr);
    if (D.stage) D.stage.size(D.W, D.H);
  }
  function over(html) { const o = D.$("over"); o.innerHTML = `<div class="gover__card" role="dialog" aria-modal="true" tabindex="-1">${html}</div>`; o.hidden = false; const f = o.querySelector("[data-focus]"); if (f) { try { f.focus({ preventScroll: true }); } catch (e) { /* fine */ } } }
  function hideOver() { const o = D.$("over"); o.hidden = true; o.innerHTML = ""; }
  const soundBtn = () => `<button type="button" class="btn btn--quiet" data-g="sound" aria-pressed="${D.Snd.on}">Sound: ${D.Snd.on ? "on" : "off"}</button>`;
  function showReady() {
    const best = (D.car.best || {}).drag;
    over(`<p class="gover__eyebrow">The Strip · 400 m</p><h2 class="display">Drag race</h2>
      <p>Hold the big button to stage. Let go the moment the light turns green, then tap it to change gear while the needle is in the green band.</p>
      <p class="gover__meta">${esc(D.car.name)}${D.tune ? " · " + esc(D.tune.name) : ""} · ${esc(DG.game.DIFF[D.diff].name)} rival</p>
      ${best ? `<p class="gover__meta">Your best: <b class="num">${best.v.toFixed(2)} s</b></p>` : ""}
      ${D.note3d ? `<p class="gover__meta" data-note3d>${esc(D.note3d)}</p>` : ""}
      <p class="hint">On a keyboard, hold and release Space, then press it to shift.</p>
      <div class="gover__row"><button type="button" class="btn btn--primary btn--big" data-g="start" data-focus>Start</button></div>
      <div class="gover__row">${soundBtn()}<button type="button" class="btn btn--quiet" data-g="quit">Back</button></div>`);
  }
  function begin() {
    hideOver(); D.Snd.on = DG.game.prefs().sound; D.Snd.init();
    if (D.Snd.ctx && D.Snd.ctx.state === "suspended") { try { D.Snd.ctx.resume(); } catch (e) { /* fine */ } }
    D.phase = "stage"; D.paused = false; D.last = 0; D.held = false; label(); unfocus();
  }
  function unfocus() { const a = document.activeElement; if (a && a !== document.body && D.el.contains(a)) { try { a.blur(); } catch (e) { /* fine */ } } }
  function pause() {
    if (!D || D.paused) return;
    D.paused = true; D.Snd.quiet(); if (D.held) { D.held = false; if (D.phase === "armed") { D.phase = "stage"; D.green = null; D.lights = 0; lights(0); } label(); }
    over(`<h2 class="display">Paused</h2><div class="gover__col"><button type="button" class="btn btn--primary btn--big" data-g="resume" data-focus>Carry on</button>
      <button type="button" class="btn" data-g="restart">Start over</button>${D.failed3d ? "" : `<button type="button" class="btn" data-g="view">${viewLabel()}</button>`}${soundBtn()}<button type="button" class="btn btn--quiet" data-g="quit">Leave</button></div>`);
  }
  function resume() { if (!D || !D.paused) return; D.paused = false; D.last = 0; hideOver(); unfocus(); }

  function loop(now) {
    if (!D || !D.alive) return;
    D.raf = requestAnimationFrame(loop);
    if (!D.last) D.last = now;
    const dt = Math.min(0.1, (now - D.last) / 1000); D.last = now;
    D.fdt = D.paused ? 0 : dt;
    if (D.paused) { draw(); return; }
    D.acc += dt; let n = 0;
    while (D.acc >= DT && n < 14) { tick(); D.acc -= DT; n++; }
    if (n === 14) D.acc = 0;
    if (D.msgT > 0) { D.msgT -= dt; if (D.msgT <= 0) D.$("hud-msg").className = "hud__msg"; }
    if (D.phase === "done") { D.endT -= dt; if (D.endT <= 0 && D.$("over").hidden) showResult(); }
    particles(dt);
    draw();
    const me = D.me, revving = D.phase === "armed" || D.phase === "run";
    D.Snd.set(me.rpm / D.S.rev, revving ? 1 : 0.1, D.phase === "run" ? me.spin : 0);
    if (++D.frame % 4 === 0) hud();
  }

  function tick() {
    const me = D.me, them = D.them, S = D.S;
    if (D.phase === "ready" || D.phase === "stage") { me.rpm += (S.idle - me.rpm) * 0.05; return; }
    D.t += DT;
    if (D.phase === "armed") {
      me.rpm += (0.62 * S.rev - me.rpm) * 0.04;
      if (D.green == null) {
        D.wait -= DT;
        if (D.wait <= 0) {
          D.lights++;
          if (D.lights > 3) { D.green = D.t; lights(3, true); D.Snd.beep(true); }
          else { lights(D.lights); D.Snd.beep(false); D.wait = 0.42; }
        }
      }
    }
    if (D.green != null && !D.themGo && D.t - D.green >= D.themRt && !D.foul) D.themGo = true;
    if (D.phase === "run" && D.meDone == null) {
      SIM.dragStep(me, S, true, DT);
      D.limT = me.limiter ? D.limT + DT : 0;
      if (D.limT > 0.35 && D.msgT <= 0 && me.gear < S.gears.length - 1) say("Shift", 0.5, "warn");
      if (me.x >= LEN) { D.meDone = { et: D.t - D.green - D.rt, v: me.v }; say("Finish", 1); }
    } else if (D.meDone != null) { me.v *= 0.992; me.x += me.v * DT; me.rpm += (S.idle - me.rpm) * 0.02; }
    if (D.themGo && D.themDone == null) {
      SIM.dragStep(them, D.RS, true, DT);
      if (them.rpm >= D.RS.rev * RIVAL[D.diff].shift) SIM.dragShift(them, D.RS);
      if (them.x >= LEN) D.themDone = { et: D.t - D.green - D.themRt, v: them.v };
    } else if (D.themDone != null) { them.v *= 0.992; them.x += them.v * DT; }
    if (D.phase === "run" && D.meDone && (D.themDone || D.t - D.green - D.rt - D.meDone.et > 2.5)) { D.phase = "done"; D.endT = 0.9; }
  }

  function showResult() {
    D.Snd.quiet();
    const me = D.meDone, th = D.themDone, car = DG.car(D.route.car);
    let html;
    if (D.foul) {
      D.result = { text: "Drag race, jumped the start" };
      html = `<p class="gover__eyebrow">The Strip · ${esc(D.car.name)}</p><h2 class="display">Red light</h2><p>You let go before the green. Hold it until the last light.</p>`;
    } else {
      const total = D.rt + me.et, themTotal = th ? D.themRt + th.et : Infinity, won = total <= themTotal;
      let best = false;
      if (car) {
        car.best = car.best && typeof car.best === "object" ? car.best : {};
        if (!car.best.drag || me.et < car.best.drag.v) { car.best.drag = { v: +me.et.toFixed(3), kmh: Math.round(me.v * 3.6), rt: +D.rt.toFixed(3), at: Date.now(), tune: D.tune ? D.tune.name : "" }; DG.saveCar(car); best = true; }
      }
      const good = D.shifts.filter((s) => s === "perfect").length;
      D.result = { text: `Drag race, ${me.et.toFixed(2)} s at ${Math.round(me.v * 3.6)} km/h, ${won ? "won" : "lost"} (${DG.game.DIFF[D.diff].name})` };
      const row = (name, rt, d, cls) => `<tr class="${cls}"><th>${name}</th><td class="num">${rt.toFixed(3)}</td><td class="num">${d ? d.et.toFixed(2) : "–"}</td><td class="num">${d ? Math.round(d.v * 3.6) : "–"}</td></tr>`;
      html = `<p class="gover__eyebrow">The Strip · ${esc(D.car.name)}</p><h2 class="display">${won ? "You win" : "Beaten"}</h2>
        ${best ? `<p><span class="pill pill--on">New best for this car</span></p>` : ""}
        <p class="gover__big num">${me.et.toFixed(2)}<small> s</small></p><p class="gover__meta">400 m from when you moved</p>
        <table class="gover__table"><thead><tr><th></th><th>Reaction</th><th>Run</th><th>km/h</th></tr></thead><tbody>${row("You", D.rt, me, "is-me")}${row("Rival", D.themRt, th, "")}</tbody></table>
        <p class="gover__meta">${D.shifts.length ? good + " of " + D.shifts.length + " shifts perfect" : "No shifts made"}</p>`;
    }
    over(`${html}<div class="gover__row"><button type="button" class="btn btn--primary btn--big" data-g="again" data-focus>Go again</button></div>
      <div class="gover__row">${D.foul ? "" : `<button type="button" class="btn" data-g="log">Add to this car's log</button>`}<button type="button" class="btn btn--quiet" data-g="quit">Done</button></div>`);
  }
  function addToLog(btn) {
    const car = DG.car(D.route.car); if (!car || !D.result || D.logged) return;
    const d = new Date(), pad = (n) => (n < 10 ? "0" : "") + n;
    car.log.push({ id: DG.uid(), date: d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()), track: "The Strip (Drive)", result: D.result.text, tune: D.tune ? D.tune.name : "", note: "" });
    DG.saveCar(car); D.logged = true; btn.disabled = true; btn.textContent = "Added to the log";
  }

  function particles(dt) {
    const me = D.me;
    D.spinA += Math.min(me.v / 0.31 * (1 + me.spin * 1.5), 40) * dt; D.rspinA += Math.min(D.them.v / 0.31, 40) * dt;
    if (D.phase === "run" && me.spin > 0.15 && D.smoke.length < 70 && Math.random() < me.spin * dt * 60) D.smoke.push({ x: me.x - 3.7, y: 0, vx: -2 - Math.random() * 3, vy: -0.6 - Math.random() * 0.8, r: 0.3, life: 0, max: 0.9 });
    for (let i = D.smoke.length - 1; i >= 0; i--) { const p = D.smoke[i]; p.life += dt; if (p.life > p.max) { D.smoke.splice(i, 1); continue; } p.x += p.vx * dt; p.y += p.vy * dt; p.r += dt * 1.6; }
  }

  function draw() {
    if (D.stage && D.view === "3d") { if (D.stage.lost || D.stage.hopeless) no3d(D.stage.hopeless); else return draw3d(); }
    const ctx = D.ctx, W = D.W, H = D.H, me = D.me, them = D.them;
    ctx.setTransform(D.dpr, 0, 0, D.dpr, 0, 0);
    const carW = Math.min(W * 0.5, H * 0.45), ppm = carW / 5, carH = carW * 158 / 420;
    const horizon = H * 0.3, farY = H * 0.43, nearY = H * 0.43 + carH * 0.62;
    // the garage drawings face left, so the strip runs right to left
    const nose = W * (0.24 + 0.12 * clamp(me.v / 50, 0, 1));
    const X = (x) => nose - (x - me.x) * ppm;
    const lo = me.x - (W - nose) / ppm - 12, hi = me.x + nose / ppm + 12;
    // dusk sky
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, "#161a26"); sky.addColorStop(0.7, "#3b3550"); sky.addColorStop(1, "#c8643a");
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, horizon);
    // far skyline, drifting by slowly
    ctx.fillStyle = "#1a1d28";
    const sh = (me.x * ppm * 0.06) % 46, k0 = Math.floor(me.x * ppm * 0.06 / 46);
    for (let i = -2; i < W / 46 + 2; i++) { const k = i - k0, h = 14 + ((k * 73) % 37 + 37) % 37; ctx.fillRect(i * 46 + sh, horizon - h, 40, h); }
    // ground
    ctx.fillStyle = "#2a2d33"; ctx.fillRect(0, horizon, W, H - horizon);
    const top = farY - carH * 0.2, hgt = nearY - farY + carH * 0.75;
    ctx.fillStyle = "#3d4047"; ctx.fillRect(0, top, W, hgt);
    // barrier with posts
    ctx.fillStyle = "#565a63"; ctx.fillRect(0, horizon + 4, W, 9);
    ctx.fillStyle = "#c9321c"; for (let x = Math.floor(lo / 10) * 10; x < hi; x += 10) ctx.fillRect(X(x), horizon + 4, 3 * ppm / 8, 9);
    // distance boards, start and finish
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = "700 13px 'Barlow Condensed', sans-serif";
    for (let m = 100; m <= 300; m += 100) { const x = X(m); if (x > -40 && x < W + 40) { ctx.fillStyle = "#f3f3ef"; ctx.fillRect(x - 20, horizon - 22, 40, 18); ctx.fillStyle = "#14161b"; ctx.fillText(m + " m", x, horizon - 12.5); } }
    { const x = X(0); if (x > -10 && x < W + 10) { ctx.fillStyle = "#f3f3ef"; ctx.fillRect(x - 3, top, 6, hgt); } }
    { const x = X(LEN); if (x > -20 && x < W + 20) { const n = 8, c = hgt / n; for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) { ctx.fillStyle = (i + j) % 2 ? "#f3f3ef" : "#14161b"; ctx.fillRect(x - 8 + j * 8, top + i * c, 8, c); } } }
    // lane line
    ctx.fillStyle = "rgba(255,255,255,.3)";
    const mid = (farY + nearY) / 2 + carH * 0.06;
    for (let x = Math.floor(lo / 6) * 6; x < hi; x += 6) ctx.fillRect(X(x) - 3 * ppm, mid, 3 * ppm, 3);
    car(ctx, D.rimg, D.rwh, X(them.x), farY, carW * 0.9, -D.rspinA, 0);
    car(ctx, D.img, D.wh, X(me.x), nearY, carW, -D.spinA, me.limiter && D.phase === "run" ? (Math.random() - 0.5) * 1.5 : 0);
    for (const p of D.smoke) { ctx.fillStyle = `rgba(236,236,232,${(0.34 * (1 - p.life / p.max)).toFixed(3)})`; ctx.beginPath(); ctx.arc(X(p.x), nearY + p.y * ppm - 8, p.r * ppm, 0, TAU); ctx.fill(); }
  }
  /* x is where the nose is on screen, groundY where the tires meet the road */
  function car(ctx, img, wh, noseX, groundY, w, spin, jig) {
    if (!img.complete || !img.naturalWidth) return;
    const h = w * 158 / 420, k = w / 420, left = noseX - 24 * k, top = groundY - 140 * k + jig;
    ctx.drawImage(img, left, top, w, h);
    [wh.xf, wh.xr].forEach((wx) => {
      const cx = left + wx * k, cy = top + wh.cy * k, r = wh.rim * k;
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(spin); ctx.strokeStyle = "rgba(0,0,0,.42)"; ctx.lineWidth = Math.max(1.5, r * 0.16);
      ctx.beginPath(); for (let i = 0; i < 3; i++) { const a = i * TAU / 3; ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.stroke(); ctx.restore();
    });
  }

  function hud() {
    const me = D.me, S = D.S, $ = D.$;
    const cell = (k, v) => `<div><span>${k}</span><b class="num">${v}</b></div>`;
    const t = D.green != null && D.rt != null ? (D.meDone ? D.meDone.et : D.t - D.green - D.rt) : 0;
    const top = cell("Speed", Math.round(me.v * 3.6)) + cell("Metres", Math.min(LEN, Math.round(me.x))) + cell("Time", t.toFixed(2));
    if (top !== D.topHtml) { $("hud-top").innerHTML = top; D.topHtml = top; }
    const f = clamp(me.rpm / S.rev, 0, 1);
    $("tach-n").style.left = (f * 100).toFixed(1) + "%";
    $("tach-rpm").textContent = (Math.round(me.rpm / 50) * 50).toLocaleString("en-US");
    $("tach-gear").textContent = me.gear + 1;
    $("strip-me").style.left = clamp(me.x / LEN, 0, 1) * 100 + "%";
    $("strip-them").style.left = clamp(D.them.x / LEN, 0, 1) * 100 + "%";
  }

  function stop() {
    if (!D) return;
    D.alive = false; cancelAnimationFrame(D.raf);
    D.off.forEach((f) => { try { f(); } catch (e) { /* fine */ } });
    if (D.stage) { try { D.stage.dispose(); } catch (e) { /* fine */ } }
    D.Snd.close(); D = null;
  }

  DG.drag = { mount, stop, running: () => !!D, state: () => D };
})();
