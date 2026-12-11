/* Drift Garage — places to drive.
   A circuit is a closed curve through a handful of points; everything else
   (edges, corners, drift zones, the fastest sensible speed at each metre) is
   worked out from that curve. The Lot is an open rectangle with pillars. */
(function () {
  "use strict";
  const DG = (window.DG = window.DG || {});

  const DEFS = {
    kettle: {
      name: "Kettle Loop", blurb: "Short and flowing. The place to learn.", width: 15, runoff: 6,
      pts: [[0, 0], [95, -8], [160, 25], [172, 95], [120, 138], [62, 104], [8, 142], [-58, 118], [-78, 50], [-48, 6]]
    },
    sawtooth: {
      name: "Sawtooth", blurb: "Tight and busy, one hairpin after another.", width: 14, runoff: 6,
      pts: [[0, 0], [120, 0], [178, 34], [166, 92], [100, 82], [58, 128], [112, 172], [182, 160], [224, 206], [180, 262], [84, 250], [20, 206], [-36, 232], [-92, 186], [-66, 104], [-104, 44], [-56, 4]]
    },
    longhaul: {
      name: "Long Haul", blurb: "Big fast sweepers that reward commitment.", width: 16, runoff: 7, zoneK: 1 / 120,
      pts: [[0, 0], [210, -24], [318, 44], [338, 156], [262, 246], [146, 222], [60, 290], [-70, 278], [-156, 196], [-130, 88], [-176, 8], [-96, -36]]
    },
    lot: {
      name: "The Lot", blurb: "Open tarmac and four pillars. Nothing to hit but your own limits.", arena: true, hw: 100, hh: 72,
      pillars: [[-46, -26, 2.6], [46, -26, 2.6], [-46, 26, 2.6], [46, 26, 2.6]]
    },
    strip: { name: "The Strip", blurb: "400 metres, two lanes.", drag: true, length: 400 }
  };
  const CIRCUITS = ["kettle", "sawtooth", "longhaul"];
  const cache = {};

  function buildCircuit(id) {
    const def = DEFS[id], P = def.pts, n0 = P.length;
    // fine Catmull-Rom samples
    const fx = [], fy = [];
    for (let i = 0; i < n0; i++) {
      const p0 = P[(i + n0 - 1) % n0], p1 = P[i], p2 = P[(i + 1) % n0], p3 = P[(i + 2) % n0];
      for (let k = 0; k < 48; k++) {
        const t = k / 48, t2 = t * t, t3 = t2 * t;
        fx.push(0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3));
        fy.push(0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3));
      }
    }
    // walk it at an even pace
    const m = fx.length, cum = [0];
    for (let i = 1; i <= m; i++) cum.push(cum[i - 1] + Math.hypot(fx[i % m] - fx[i - 1], fy[i % m] - fy[i - 1]));
    const len = cum[m], n = Math.round(len / 3), ds = len / n;
    const x = new Float32Array(n), y = new Float32Array(n), tx = new Float32Array(n), ty = new Float32Array(n), k = new Float32Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const s = i * ds;
      while (cum[j + 1] < s) j++;
      const f = (s - cum[j]) / (cum[j + 1] - cum[j] || 1), a = j % m, b = (j + 1) % m;
      x[i] = fx[a] + (fx[b] - fx[a]) * f; y[i] = fy[a] + (fy[b] - fy[a]) * f;
    }
    const ang = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, b = (i + 1) % n, dx = x[b] - x[a], dy = y[b] - y[a], l = Math.hypot(dx, dy) || 1;
      tx[i] = dx / l; ty[i] = dy / l; ang[i] = Math.atan2(dy, dx);
    }
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let d = ang[(i + 1) % n] - ang[(i + n - 1) % n];
      while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      raw[i] = d / (2 * ds);
    }
    for (let i = 0; i < n; i++) { let s = 0; for (let q = -3; q <= 3; q++) s += raw[(i + q + n) % n]; k[i] = s / 7; }

    // the start line goes a little way into the longest straight, so the grid fits behind it
    {
      let bestFrom = 0, bestLen = 0, i = 0;
      while (i < 2 * n) {
        if (Math.abs(k[i % n]) < 1 / 220) { let j2 = i; while (j2 < i + n && Math.abs(k[j2 % n]) < 1 / 220) j2++; if (j2 - i > bestLen) { bestLen = j2 - i; bestFrom = i % n; } i = j2; }
        else i++;
      }
      const shift = (bestFrom + Math.round(Math.min(36, bestLen * ds * 0.35) / ds)) % n;
      if (shift) [x, y, tx, ty, k].forEach((arr) => { const c = Float32Array.from(arr); for (let q = 0; q < n; q++) arr[q] = c[(q + shift) % n]; });
    }

    // drift zones: the longest stretches of real corner, with short gaps joined up
    let runs = [];
    let from = -1;
    for (let i = 0; i <= n; i++) {
      const hot = i < n && Math.abs(k[i]) > (def.zoneK || 1 / 75);
      if (hot && from < 0) from = i;
      if (!hot && from >= 0) { runs.push({ from, to: i - 1 }); from = -1; }
    }
    runs = runs.reduce((out, r) => {
      const last = out[out.length - 1];
      if (last && (r.from - last.to) * ds < 14) last.to = r.to; else out.push(r);
      return out;
    }, []).filter((r) => (r.to - r.from) * ds >= 30);
    runs.sort((a, b) => (b.to - b.from) - (a.to - a.from));
    const zones = runs.slice(0, 5).sort((a, b) => a.from - b.from);
    const inZone = new Uint8Array(n);
    zones.forEach((z) => { for (let i = z.from; i <= z.to; i++) inZone[i] = 1; });

    const T = {
      id, name: def.name, blurb: def.blurb, width: def.width, half: def.width / 2, runoff: def.runoff,
      n, ds, len, x, y, tx, ty, k, zones, inZone,
      /* closest sample to a point; give the last answer as a hint and only the nearby stretch is searched */
      nearest(px, py, hint) {
        let best = 0, bd = Infinity;
        if (hint == null || hint < 0) {
          for (let i = 0; i < n; i++) { const d = (x[i] - px) * (x[i] - px) + (y[i] - py) * (y[i] - py); if (d < bd) { bd = d; best = i; } }
          return best;
        }
        for (let q = -14; q <= 22; q++) {
          const i = (hint + q + n) % n, d = (x[i] - px) * (x[i] - px) + (y[i] - py) * (y[i] - py);
          if (d < bd) { bd = d; best = i; }
        }
        return best;
      },
      /* distance to the right of the centre line (negative is left) */
      offset(px, py, i) { return -(px - x[i]) * ty[i] + (py - y[i]) * tx[i]; },
      /* along-track distance of a point near sample i */
      along(px, py, i) { return i * ds + (px - x[i]) * tx[i] + (py - y[i]) * ty[i]; },
      /* a point s metres round the lap and d metres to the right of centre */
      at(s, d) {
        s = ((s % len) + len) % len;
        const f = s / ds, i = Math.floor(f) % n, b = (i + 1) % n, u = f - Math.floor(f);
        const cx = x[i] + (x[b] - x[i]) * u, cy = y[i] + (y[b] - y[i]) * u;
        const ax = tx[i] + (tx[b] - tx[i]) * u, ay = ty[i] + (ty[b] - ty[i]) * u;
        return { x: cx - ay * (d || 0), y: cy + ax * (d || 0), th: Math.atan2(ay, ax), k: k[i], i };
      },
      /* The fastest speed at every sample for a car that can corner at aLat,
         brake at aBrake and pick up speed at accel(v). Corner speed first,
         then walk backwards for braking and forwards for acceleration. */
      profile(aLat, aBrake, accel, vTop) {
        const v = new Float32Array(n);
        for (let i = 0; i < n; i++) v[i] = Math.min(vTop, Math.sqrt(aLat / Math.max(1e-4, Math.abs(k[i]))));
        for (let pass = 0; pass < 2; pass++) {
          for (let i = n - 1; i >= 0; i--) { const nx = v[(i + 1) % n]; v[i] = Math.min(v[i], Math.sqrt(nx * nx + 2 * aBrake * ds)); }
          for (let i = 0; i < n; i++) { const b = (i + 1) % n; v[b] = Math.min(v[b], Math.sqrt(v[i] * v[i] + 2 * Math.max(0.2, accel(v[i])) * ds)); }
        }
        return v;
      }
    };
    return T;
  }

  function build(id) {
    if (cache[id]) return cache[id];
    const def = DEFS[id];
    if (!def) return null;
    if (def.arena) cache[id] = { id, name: def.name, blurb: def.blurb, arena: true, hw: def.hw, hh: def.hh, pillars: def.pillars };
    else if (def.drag) cache[id] = { id, name: def.name, blurb: def.blurb, drag: true, length: def.length };
    else cache[id] = buildCircuit(id);
    return cache[id];
  }

  DG.tracks = { DEFS, CIRCUITS, build };
})();
