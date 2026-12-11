/* Drift Garage — how a car drives.
   setup() turns a garage car and one of its tunes into numbers; step() moves
   the car by a fraction of a second. The model is a two-axle car on tires that
   give up grip smoothly: push the rear tires with more power than they can
   hold and they have less left for cornering, which is what a drift is.
   This is the app's own model. It is not any game's physics, so a tune that
   works here is not a prediction of how it behaves anywhere else. */
(function () {
  "use strict";
  const DG = (window.DG = window.DG || {});
  const G = 9.81;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* what a setting counts as when the tune does not have it */
  const DEF = {
    pressure: [30, 26], camber: [-3.5, -1], toe: [0.1, 0.2], caster: 7.5, height: [95, 100], spring: [8, 6],
    damper: [12, 9], arb: [12, 6], lock: 58, ackermann: 30, bias: 65, brakeforce: 100, diff: 100, final: 4.1,
    gear1: 3.32, gear2: 1.9, gear3: 1.31, gear4: 1, gear5: 0.84, gear6: 0.72, boost: 18, revlimit: 7800
  };
  function tv(tune, id, side) {
    const d = DEF[id], dv = Array.isArray(d) ? d[side === "r" ? 1 : 0] : d;
    if (DG.field) { const fd = DG.field(id); if (!fd || fd.on === false) return dv; }   // the sheet dropped this setting
    const raw = tune && tune.values ? tune.values[id] : null;
    if (raw == null || raw === "") return dv;
    const v = +(typeof raw === "object" ? (side === "r" ? raw.r : raw.f) : raw);
    return Number.isFinite(v) ? v : dv;
  }

  /* engine: torque rises to a plateau and tails off toward the limiter */
  function shape(x) {
    if (x < 0.15) return 0.55;
    if (x < 0.55) return 0.55 + ((x - 0.15) / 0.4) * 0.45;
    if (x < 0.85) return 1;
    return 1 - ((x - 0.85) / 0.15) * 0.22;
  }

  function setup(car, tune) {
    car = car || {};
    const mass = clamp(+car.weight || 1250, 450, 4000);
    const hp0 = clamp(+car.power || 300, 40, 3000);
    const drive = car.drive === "AWD" || car.drive === "FWD" ? car.drive : "RWD";
    const boostRef = DG.field && DG.field("boost") ? +DG.field("boost").def || 18 : 18;
    const hp = hp0 * clamp(1 + 0.012 * (tv(tune, "boost") - boostRef), 0.7, 1.4);

    const pf = tv(tune, "pressure", "f"), pr = tv(tune, "pressure", "r");
    const cf = tv(tune, "camber", "f"), cr = tv(tune, "camber", "r");
    const hF = tv(tune, "height", "f"), hR = tv(tune, "height", "r");
    const gp = (p) => clamp(1 + 0.008 * (30 - p), 0.86, 1.08);                    // softer tire, more bite
    const gh = (h) => clamp(1 + (100 - h) * 0.0005, 0.95, 1.04);                  // lower car, a little more grip
    const stiffF = tv(tune, "spring", "f") / 8 + tv(tune, "damper", "f") / 12 + tv(tune, "arb", "f") / 12;
    const stiffR = tv(tune, "spring", "r") / 6 + tv(tune, "damper", "r") / 9 + tv(tune, "arb", "r") / 6;
    const gs = (s) => clamp(1 - 0.035 * (s / 3 - 1), 0.9, 1.07);                  // the stiffer end slides first
    const muF = 1.15 * gp(pf) * clamp(1 - 0.006 * Math.pow(cf + 3.5, 2), 0.78, 1) * gh(hF) * gs(stiffF);
    const muR = 1.12 * gp(pr) * clamp(1 - 0.006 * Math.pow(cr + 1.5, 2), 0.78, 1) * gh(hR) * gs(stiffR);
    const tract = clamp(1 - 0.012 * Math.abs(cr), 0.85, 1);                        // leaning rear tires put less power down

    const rev = clamp(tv(tune, "revlimit"), 3000, 14000);
    const final = clamp(tv(tune, "final"), 1.5, 8);
    let gears = [];
    for (let i = 1; i <= 8; i++) {
      const id = "gear" + i;
      if (!(id in DEF) && !(DG.field && DG.field(id))) continue;
      if (DG.field) { const fd = DG.field(id); if (!fd || fd.on === false) continue; }
      const raw = tune && tune.values ? +tune.values[id] : NaN;
      const g = Number.isFinite(raw) && raw > 0 ? raw : DEF[id];
      if (g) gears.push(clamp(g, 0.4, 6));
    }
    if (gears.length < 2) gears = [3.32, 1.9, 1.31, 1, 0.84, 0.72];
    const rw = 0.31, P = hp * 745.7;
    const Tpeak = P / (0.85 * rev * Math.PI / 30);
    const cdA = 0.74;
    const L = 2.6, a = 1.22, b = 1.38;
    const S = {
      mass, hp, hp0, drive, P, rev, idle: 1000, final, gears, rw, Tpeak, cdA,
      L, a, b, h: clamp(0.32 + (hF + hR) / 1200, 0.36, 0.62), Iz: mass * 1.55,
      muF, muR, tract, C: 1.4,
      Bf: 12 * clamp(1 - 0.12 * tv(tune, "toe", "f"), 0.8, 1.25),                  // toe-out in front bites sooner
      Br: 11 * clamp(1 + 0.15 * tv(tune, "toe", "r"), 0.75, 1.3),                  // toe-in at the rear settles it
      lock: clamp(tv(tune, "lock"), 20, 80) * Math.PI / 180,
      assist: clamp(0.78 + 0.02 * tv(tune, "caster"), 0.7, 1),                     // caster swings the wheels into the slide
      bite: 0.2, lead: 0.3, scrub: 0.5,
      steerRate: 5.5 * clamp(1 - 0.12 * tv(tune, "toe", "f"), 0.8, 1.25),
      ack: clamp(tv(tune, "ackermann"), 0, 100) / 100,
      bias: clamp(tv(tune, "bias"), 20, 95) / 100,
      brakeMul: clamp(tv(tune, "brakeforce"), 30, 200) / 100,
      diff: clamp(tv(tune, "diff"), 0, 100) / 100
    };
    S.hold = 0.75 * S.lock;                                                        // the slide a full push of the pad asks for
    S.kp = S.bite / (0.3 * S.hold);
    // what it can do, for the garage read-out and for pacing rivals
    let vTop = 0;
    const topGear = gears[gears.length - 1];
    const vGear = rev / (topGear * final) * Math.PI / 30 * rw;
    for (let v = 5; v < 140; v += 0.5) {
      const f = wheelForce(S, bestGear(S, v), v).f;
      if (f > 0.5 * 1.2 * cdA * v * v + 0.015 * mass * G) vTop = v; else if (v > 30) break;
    }
    S.vTop = Math.min(vTop || vGear, vGear);
    S.muLat = Math.min(muF, muR);
    S.accelAt = (v) => {
      const drv = drive === "AWD" ? 1 : drive === "RWD" ? 0.62 : 0.5;
      const f = Math.min(wheelForce(S, bestGear(S, v), v).f, muR * tract * mass * G * drv);
      return (f - 0.5 * 1.2 * cdA * v * v - 0.015 * mass * G) / mass;
    };
    return S;
  }

  /* drive force at the wheels in a gear at a road speed */
  function wheelForce(S, gear, v, launch) {
    const ratio = S.gears[gear] * S.final;
    let rpm = v / S.rw * ratio * 30 / Math.PI;
    if (rpm >= S.rev) return { f: 0, rpm: S.rev, limiter: true };
    const eff = Math.max(rpm, launch === false ? S.idle : 0.45 * S.rev);          // the clutch slips off the line
    return { f: S.Tpeak * shape(eff / S.rev) * ratio * 0.9 / S.rw, rpm: Math.max(rpm, S.idle), limiter: false };
  }
  function bestGear(S, v) {
    let best = 0, bf = -1;
    for (let g = 0; g < S.gears.length; g++) { const f = wheelForce(S, g, v).f; if (f > bf) { bf = f; best = g; } }
    return best;
  }

  function spawn(x, y, th) {
    return { x, y, th, vx: 0, vy: 0, om: 0, steer: 0, gear: 0, rpm: 1000, shiftT: 0, cut: 0, rev: false, revT: 0,
      ax: 0, latR: 1, slipR: 0, spin: 0, sx: 0, wheel: 0, sl: 0, slD: 0, u: 0, w: 0, speed: 0, beta: 0, limiter: false, braking: false, rearSlip: 0 };
  }

  /* inp: steer -1..1 (right is +), gas 0..1, brake 0..1, hand true/false.
     grip: 1 on tarmac, less on grass. */
  function step(c, S, inp, dt, grip) {
    grip = grip == null ? 1 : grip;
    const m = S.mass, cs = Math.cos(c.th), sn = Math.sin(c.th);
    const u = c.vx * cs + c.vy * sn, w = -c.vx * sn + c.vy * cs;
    const speed = Math.hypot(c.vx, c.vy);

    // forward or reverse
    if (inp.gas > 0.1) { c.rev = false; c.revT = 0; }
    else if (inp.brake > 0.5 && u < 0.8) { c.revT += dt; if (c.revT > 0.3) c.rev = true; }
    else if (inp.brake <= 0.5) { c.revT = 0; if (u > -0.5) c.rev = false; }

    // steering. Above walking pace the pad does not set a wheel angle. The wheels
    // first swing to where the front of the car is actually heading (caster does
    // this on a real car, and it is the countersteer in a slide). On top of that
    // the pad asks for a slide angle, and the wheels turn in or back off by how
    // far the car is from it and how fast it is getting there. So the angle the
    // car holds follows the thumb, and letting go straightens it.
    let want, slide = 0;
    if (c.rev || u < 1.5) { want = inp.steer * S.lock * 0.6; c.sl = 0; c.slD = 0; }
    else {
      slide = Math.atan2(w, u);
      const d = clamp((slide - c.sl) / dt, -8, 8); c.sl = slide;
      c.slD += (d - c.slD) * Math.min(1, dt * 30);
      const follow = Math.atan2(w + c.om * S.a, u);
      const ask = clamp(S.kp * (slide + S.lead * c.slD + inp.steer * S.hold), -S.bite, S.bite);
      const blend = clamp((u - 1.5) / 4, 0, 1);
      want = (1 - blend) * inp.steer * S.lock * 0.6 + blend * (S.assist * follow + ask);
    }
    want = clamp(want, -S.lock, S.lock);
    const sr = S.steerRate * dt;
    c.steer += clamp(want - c.steer, -sr, sr);

    // weight moves back under power and forward under brakes
    const Nf = clamp(m * G * S.b / S.L - m * c.ax * S.h / S.L, 0.18 * m * G, 0.82 * m * G), Nr = m * G - Nf;

    // gearbox. Driving straight it stays in the power. In a slide it picks the gear
    // that can still spin the rear tires at this speed, and holds it.
    c.shiftT -= dt; c.cut -= dt;
    const fwd = Math.max(0, u), k = 30 / Math.PI / S.rw * S.final;
    const frontShare = S.drive === "FWD" ? 1 : S.drive === "AWD" ? 0.4 : 0;
    const capR = S.muR * grip * Nr, capRx = capR * S.tract;
    const wr = w - c.om * S.b, wrA = Math.abs(wr);
    const room = (g) => Math.max(0.98 * S.rev / (k * S.gears[g]) - u, 0.3);       // wheelspin left before the limiter
    if (!c.rev && c.shiftT <= 0) {
      const sliding = Math.abs(slide) > 0.17 && speed > 6, top = S.gears.length - 1;
      if (sliding && frontShare < 1 && inp.gas > 0.5) {
        const pull = (g) => g < 0 || g > top ? -1 : Math.min(wheelForce(S, g, fwd).f * (1 - frontShare) / capRx, 1, room(g) / Math.hypot(room(g), wrA));
        const now = pull(c.gear);
        if (pull(c.gear + 1) > now * 1.08 + 0.02) { c.gear++; c.shiftT = 0.5; c.cut = 0.06; }
        else if (pull(c.gear - 1) > now * 1.08 + 0.02) { c.gear--; c.shiftT = 0.5; }
      }
      else if (c.gear < top && fwd * k * S.gears[c.gear] > 0.95 * S.rev && !sliding) { c.gear++; c.shiftT = 0.3; c.cut = 0.1; }
      else if (c.gear > 0 && fwd * k * S.gears[c.gear - 1] < (sliding ? 0.55 : 0.8) * S.rev) { c.gear--; c.shiftT = 0.3; }
    }
    if (c.rev) c.gear = 0;

    // what the driver asks of each axle, along the car
    let drv = 0; c.limiter = false;
    if (c.rev) drv = -inp.brake * Math.min(S.Tpeak * S.gears[0] * S.final * 0.9 / S.rw, 0.45 * m * G) * (u > -9 ? 1 : 0);
    else if (inp.gas > 0 && c.cut <= 0) { const wf = wheelForce(S, c.gear, Math.max(fwd, c.wheel)); c.limiter = wf.limiter; drv = wf.f * inp.gas; }
    else if (inp.gas <= 0 && u > 1.5) drv = -(0.05 + 0.1 * Math.min(1, fwd * k * S.gears[c.gear] / S.rev)) * m * G;   // engine braking
    let drvF = drv * frontShare, drvR = drv - drvF;
    if (drv > 0 && frontShare > 0) {                     // driven front wheels keep enough grip to steer with
      const keep = 0.72 * S.muF * grip * Nf;
      if (drvF > keep) { if (S.drive === "AWD") drvR += drvF - keep; drvF = keep; }
    }
    const brake = c.rev ? 0 : inp.brake * S.brakeMul * 1.05 * m * G;
    const dir = u > 0.3 ? 1 : u < -0.3 ? -1 : 0;
    c.braking = brake > 0 && dir !== 0;
    let reqF = drvF - dir * brake * S.bias;
    let reqR = drvR - dir * brake * (1 - S.bias);

    // rear axle: one circle of grip shared between pushing and cornering. Push
    // harder and less is left to hold the tail, which is the drift. The push it
    // can make also runs out as the wheels near the limiter in this gear, and
    // then the grip comes back and the car straightens. On the handbrake the
    // wheels lock and the grip just drags against the way the car is going.
    const e = Math.abs(reqR) / capRx;
    let FxR = reqR, fx, sxT = 0;
    if (inp.hand && !c.rev) {
      const h = Math.max(Math.hypot(u, wr), 0.6);
      FxR = -capRx * u / h; fx = Math.min(1, Math.abs(u) / h); sxT = -fwd;
    } else if (reqR > 0 && !c.rev) {
      const rm = room(c.gear), ws = rm / Math.hypot(rm, wr);
      fx = Math.min(e, 1, ws);
      FxR = capRx * fx * (e > 1 ? 0.84 + 0.16 * S.diff : 1);                    // an open diff wastes some on one wheel
      sxT = rm * Math.max(clamp((e - 0.97) / 0.25, 0, 1), e < 1 ? Math.min(1, e * wrA / Math.sqrt(1 - e * e) / rm) : 1) * (0.5 + 0.5 * S.diff);
    } else {
      fx = Math.min(e, 1);
      FxR = Math.sign(reqR) * capRx * fx * (e > 1 ? 0.95 : 1);
      if (e > 1) sxT = -fwd * 0.6;
    }
    const latT = Math.sqrt(1 - 0.9 * fx * fx);
    c.latR += (latT - c.latR) * Math.min(1, dt * 10);
    c.sx += (sxT - c.sx) * Math.min(1, dt * 6);
    c.wheel = Math.max(0, u + c.sx);
    c.spin = clamp(Math.abs(c.sx) / 9, 0, 1);
    c.slipR = Math.max(c.spin, clamp((c.rearSlip - 0.12) / 0.3, 0, 1) * clamp(speed / 8, 0, 1));

    // front axle
    const capF = S.muF * grip * Nf * (1 - 0.1 * S.ack * Math.abs(c.steer) / S.lock);
    let useF = Math.abs(reqF) / capF, FxF = reqF;
    if (useF > 1) { FxF = Math.sign(reqF) * capF * 0.9; useF = 1; }
    const latF = Math.sqrt(Math.max(1 - 0.93 * 0.93 * useF * useF, 0.16));

    // slip angles and the side force they make
    const cd = Math.cos(c.steer), sd = Math.sin(c.steer), UMIN = 4;
    const vfy = w + c.om * S.a;
    const af = Math.atan2(-u * sd + vfy * cd, Math.max(Math.abs(u * cd + vfy * sd), UMIN));
    const ar = Math.atan2(w - c.om * S.b, Math.max(Math.abs(u), UMIN));
    const low = clamp((speed + Math.abs(c.om) * 2) / 3, 0, 1);
    const FyF = -capF * latF * Math.sin(S.C * Math.atan(S.Bf * af)) * low;
    const FyR = -capR * c.latR * Math.sin(S.C * Math.atan(S.Br * ar)) * low;
    c.rearSlip = Math.abs(ar);

    // sum up in the car's frame, then turn into the world
    const FxB = FxR + FxF * cd - FyF * sd;
    const FyB = FyR + FyF * cd + FxF * sd;
    const Mz = S.a * (FyF * cd + FxF * sd) - S.b * FyR - c.om * S.Iz * 0.7;
    // air, rolling, long grass, and the speed a car scrubs off by going sideways
    const scrub = speed > 3 ? S.scrub * m * G * Math.abs(w) / speed / speed : 0;
    const dragK = 0.5 * 1.2 * S.cdA * speed + (speed > 0.3 ? 0.015 * m * G / Math.max(speed, 1) : 0) + (grip < 0.9 ? m * 0.55 : 0) + scrub;
    let ax = (FxB * cs - FyB * sn) / m - dragK * c.vx / m;
    let ay = (FxB * sn + FyB * cs) / m - dragK * c.vy / m;
    c.vx += ax * dt; c.vy += ay * dt; c.om += Mz / S.Iz * dt;
    // brakes stop a car; they never push it backwards
    if (brake > 0 && dir !== 0) { const u2 = c.vx * cs + c.vy * sn; if (u2 * dir < 0) { c.vx -= u2 * cs; c.vy -= u2 * sn; } }
    if (Math.hypot(c.vx, c.vy) < 0.25 && drv === 0) { c.vx = 0; c.vy = 0; c.om *= 0.6; }
    c.x += c.vx * dt; c.y += c.vy * dt; c.th += c.om * dt;
    c.ax += (FxB / m - c.ax) * Math.min(1, dt * 6);

    c.u = u; c.w = w; c.speed = Math.hypot(c.vx, c.vy);
    c.beta = c.speed > 2 ? Math.atan2(w, u) * 180 / Math.PI : 0;
    const road = Math.max(fwd, c.wheel) * k * S.gears[c.gear];
    const shown = c.rev ? S.idle + inp.brake * 1800 : Math.min(S.rev, Math.max(S.idle, road) + (inp.gas > 0 && road < 0.45 * S.rev ? (0.45 * S.rev - road) * 0.8 : 0));
    c.rpm += (shown - c.rpm) * Math.min(1, dt * 10);
    return c;
  }

  /* straight-line figures for the garage read-out */
  function figures(S) {
    const c = spawn(0, 0, 0), inp = { steer: 0, gas: 1, brake: 0, hand: false };
    let t = 0, t100 = 0;
    while (t < 20 && !t100) { step(c, S, inp, 1 / 120, 1); t += 1 / 120; if (c.speed >= 27.78) t100 = t; }
    return { t100: t100 || null, top: S.vTop * 3.6, perTonne: S.hp / (S.mass / 1000) };
  }

  /* ---------- quarter mile: only the straight-line half of the model ---------- */
  function dragCar(S, powerMul) {
    return { x: 0, v: 0, gear: 0, rpm: S.idle, cut: 0, spin: 0, limiterT: 0, mul: powerMul || 1 };
  }
  function dragStep(d, S, gas, dt) {
    const m = S.mass, ratio = S.gears[d.gear] * S.final;
    const road = d.v / S.rw * ratio * 30 / Math.PI;
    const muT = S.muR * S.tract;
    // how hard the driven tires can push, with the weight that leans onto them
    const aMax = S.drive === "AWD" ? muT * G : S.drive === "FWD" ? muT * G * (S.b / S.L) / (1 + muT * S.h / S.L) : muT * G * (S.a / S.L) / (1 - muT * S.h / S.L);
    let f = 0, limiter = false;
    d.cut -= dt;
    if (gas && d.cut <= 0) {
      if (road >= S.rev) limiter = true;
      else f = S.Tpeak * d.mul * shape(Math.max(road, 0.45 * S.rev) / S.rev) * ratio * 0.9 / S.rw;
    }
    const cap = aMax * m;
    let spin = 0;
    if (f > cap) { spin = clamp((f / cap - 1) / 0.6, 0, 1); f = cap * (1 - 0.14 * spin); }
    d.spin += (spin - d.spin) * Math.min(1, dt * 8);
    d.limiterT = limiter ? d.limiterT + dt : 0;
    const drag = 0.5 * 1.2 * S.cdA * d.v * d.v + (d.v > 0.2 ? 0.015 * m * G : 0);
    d.v = Math.max(0, d.v + (f - drag) / m * dt);
    d.x += d.v * dt;
    const shown = gas ? Math.min(S.rev, Math.max(road, 0.45 * S.rev * (d.v < 12 ? 1 : 0)) * (1 + 0.22 * d.spin)) : Math.max(S.idle, road);
    d.rpm += (shown - d.rpm) * Math.min(1, dt * 12);
    d.limiter = limiter || d.rpm >= S.rev * 0.995;
    return d;
  }
  /* returns "perfect", "good" or "early"; the better the shift, the shorter the gap in power */
  function dragShift(d, S) {
    if (d.gear >= S.gears.length - 1) return null;
    const x = d.rpm / S.rev;
    const q = x >= 0.93 ? "perfect" : x >= 0.84 ? "good" : "early";
    d.gear++; d.cut = q === "perfect" ? 0.07 : q === "good" ? 0.15 : 0.22;
    return q;
  }
  /* a run with a set reaction time and every shift made at a chosen point */
  function dragRun(S, powerMul, reaction, shiftAt, dist) {
    const d = dragCar(S, powerMul);
    let t = 0;
    while (d.x < dist && t < 40) { dragStep(d, S, true, 1 / 120); if (d.rpm >= S.rev * shiftAt) dragShift(d, S); t += 1 / 120; }
    return { t: t + reaction, v: d.v };
  }

  DG.sim = { setup, spawn, step, figures, wheelForce, bestGear, shape, dragCar, dragStep, dragShift, dragRun, G };
})();
