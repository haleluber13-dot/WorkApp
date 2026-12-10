/* Drift Garage — car drawings.
   Every car is drawn from numbers (a profile of points per body style plus the
   owner's paint, wheels, stance and aero), so a new look never needs new art.
   Shapes are generic body styles, not copies of real models. */
(function () {
  "use strict";
  const DG = (window.DG = window.DG || {});
  let seq = 0;

  const G = 140;            // ground line
  const SILL = 126;         // body bottom at stock height
  const BUMP = 122;         // bumper bottoms

  /* Upper profile, nose (left) to tail. Each point: [x, y, corner radius].
     win: side glass outline. doors: x of each shut line. wing: where a wing bolts on. */
  const STYLES = {
    coupe: {
      label: "Coupe", xf: 99, xr: 308,
      top: [[24, 99, 9], [35, 86, 10], [150, 73, 16], [200, 36, 20], [262, 34, 30], [336, 64, 14], [388, 67, 8], [395, 93, 9]],
      win: [[166, 72], [204, 42], [258, 40], [318, 65]], pillar: [236],
      doors: [162, 246], wing: [372, 66], mirror: [172, 70]
    },
    fastback: {
      label: "Fastback", xf: 99, xr: 308,
      top: [[24, 99, 9], [35, 86, 10], [146, 73, 16], [196, 37, 20], [248, 34, 34], [366, 66, 10], [390, 70, 7], [395, 94, 9]],
      win: [[162, 72], [200, 43], [246, 40], [330, 62]], pillar: [232],
      doors: [158, 244], wing: [378, 68], mirror: [168, 70]
    },
    sedan: {
      label: "Sedan", xf: 97, xr: 312,
      top: [[24, 99, 9], [35, 85, 10], [138, 73, 16], [184, 33, 20], [288, 32, 26], [338, 65, 14], [388, 67, 8], [395, 93, 9]],
      win: [[154, 72], [188, 39], [284, 38], [322, 66]], pillar: [226, 276],
      doors: [150, 226, 292], wing: [372, 66], mirror: [160, 70]
    },
    hatch: {
      label: "Hatch", xf: 98, xr: 300,
      top: [[30, 99, 9], [40, 86, 10], [132, 75, 16], [176, 35, 20], [318, 35, 18], [366, 74, 12], [374, 96, 9]],
      win: [[148, 74], [180, 41], [314, 41], [344, 73]], pillar: [226, 300],
      doors: [144, 228], wing: [322, 35], mirror: [154, 72], roofWing: true, tail: 374
    },
    wagon: {
      label: "Wagon", xf: 97, xr: 312,
      top: [[24, 99, 9], [35, 85, 10], [138, 73, 16], [184, 33, 20], [356, 34, 16], [390, 70, 12], [395, 94, 9]],
      win: [[154, 72], [188, 39], [352, 40], [372, 70]], pillar: [226, 290, 336],
      doors: [150, 226, 292], wing: [360, 34], mirror: [160, 70], roofWing: true
    },
    pickup: {
      label: "Pickup", xf: 98, xr: 316,
      top: [[24, 98, 9], [33, 82, 10], [140, 71, 16], [178, 30, 18], [236, 30, 12], [248, 69, 6], [390, 69, 6], [395, 94, 9]],
      win: [[156, 70], [182, 36], [232, 36], [238, 68]], pillar: [],
      doors: [152, 242], wing: [376, 68], mirror: [162, 68]
    }
  };

  const WHEELS = { five: "5-spoke", six: "6-spoke", mesh: "Mesh", split: "Split", dish: "Deep dish", steel: "Steelie" };
  const WINGS = { none: "None", duck: "Ducktail", gt: "GT wing", big: "Big wing" };
  const KITS = { stock: "Stock", lip: "Lip kit", wide: "Wide-body" };
  const GRAPHICS = { none: "Clean", stripe: "Stripe", two: "Two-tone", slash: "Slashes", check: "Checker" };

  const DEFAULT_LOOK = {
    body: "coupe", color: "#e4572e", accent: "#f2f2ee", wheel: "#e9e9e4", wheelStyle: "five",
    wheelSize: 17, stance: 45, wing: "none", kit: "stock", graphic: "none", tint: 1, number: "", showNumber: true
  };

  const num = (v, d) => (Number.isFinite(+v) ? +v : d);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const f = (n) => (Math.round(n * 10) / 10).toString();

  function safeColor(c, fallback) {
    return typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c) ? c.toLowerCase() : fallback;
  }
  function rgb(hex) {
    return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  }
  function lum(hex) {
    const [r, g, b] = rgb(hex).map((v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function mix(hex, toward, t) {
    const a = rgb(hex), b = rgb(toward);
    return "#" + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, "0")).join("");
  }

  /* Closed polygon with each corner eased by its own radius. */
  function rounded(pts) {
    const n = pts.length;
    let d = "";
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i + n - 1) % n], p1 = pts[i], p2 = pts[(i + 1) % n];
      const l1 = Math.hypot(p0[0] - p1[0], p0[1] - p1[1]) || 1;
      const l2 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) || 1;
      const r = Math.min(p1[2] || 0, l1 / 2, l2 / 2);
      const a = [p1[0] + ((p0[0] - p1[0]) / l1) * r, p1[1] + ((p0[1] - p1[1]) / l1) * r];
      const b = [p1[0] + ((p2[0] - p1[0]) / l2) * r, p1[1] + ((p2[1] - p1[1]) / l2) * r];
      d += (i ? "L" : "M") + f(a[0]) + " " + f(a[1]) + "Q" + f(p1[0]) + " " + f(p1[1]) + " " + f(b[0]) + " " + f(b[1]);
    }
    return d + "Z";
  }

  function wheel(cx, cy, R, rimR, style, color) {
    const dark = "#0d0e11";
    const edge = lum(color) > 0.5 ? mix(color, "#000000", 0.28) : mix(color, "#ffffff", 0.3);
    let s = `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(R)}" fill="#15161a"/>` +
      `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(R - 2.2)}" fill="none" stroke="#2b2d33" stroke-width="1"/>` +
      `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(rimR)}" fill="${color}"/>`;
    const spokes = (count, width, from, to, twin) => {
      let o = "";
      for (let i = 0; i < count; i++) {
        const base = (i / count) * Math.PI * 2 - Math.PI / 2;
        (twin ? [-twin, twin] : [0]).forEach((off) => {
          const a = base + off;
          o += `<line x1="${f(cx + Math.cos(a) * from)}" y1="${f(cy + Math.sin(a) * from)}" x2="${f(cx + Math.cos(a) * to)}" y2="${f(cy + Math.sin(a) * to)}" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>`;
        });
      }
      return o;
    };
    if (style === "steel") {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        s += `<circle cx="${f(cx + Math.cos(a) * rimR * 0.62)}" cy="${f(cy + Math.sin(a) * rimR * 0.62)}" r="${f(rimR * 0.11)}" fill="${dark}"/>`;
      }
      s += `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(rimR * 0.3)}" fill="${edge}"/>`;
    } else {
      const inner = style === "dish" ? rimR * 0.62 : rimR - 2.2;
      s += `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(inner)}" fill="${dark}"/>`;
      if (style === "five") s += spokes(5, f(rimR * 0.24), 0, inner);
      else if (style === "six") s += spokes(6, f(rimR * 0.17), 0, inner);
      else if (style === "mesh") s += spokes(12, 1.5, 0, inner) + `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(inner * 0.55)}" fill="none" stroke="${color}" stroke-width="1.2"/>`;
      else if (style === "split") s += spokes(5, 1.9, 2, inner, 0.2);
      else if (style === "dish") s += spokes(5, f(rimR * 0.2), 0, inner);
      s += `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(Math.max(2.6, rimR * 0.2))}" fill="${color}"/>` +
        `<circle cx="${f(cx)}" cy="${f(cy)}" r="1.1" fill="${dark}"/>`;
    }
    s += `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(rimR)}" fill="none" stroke="${edge}" stroke-width="1.3"/>`;
    return s;
  }

  /* Side view. look: see DEFAULT_LOOK. Returns an SVG string. */
  function side(look, opts) {
    opts = opts || {};
    const L = Object.assign({}, DEFAULT_LOOK, look || {});
    const st = STYLES[L.body] || STYLES.coupe;
    const id = "dg" + (++seq);
    const body = safeColor(L.color, DEFAULT_LOOK.color);
    const accent = safeColor(L.accent, DEFAULT_LOOK.accent);
    const wcol = safeColor(L.wheel, DEFAULT_LOOK.wheel);
    const size = clamp(num(L.wheelSize, 17), 15, 20);
    const R = 24.2 + (size - 15) * 0.75;
    const rimR = 13 + (size - 15) * 1.75;
    const drop = clamp(num(L.stance, 45), 0, 100) * 0.115;   // px the body sits lower
    const cy = G - R;
    const wide = L.kit === "wide";
    const arch = R + (wide ? 5.5 : 4);
    const archY = G - 26.5 - 0.5;                              // arch centre rides with the body
    const tail = st.tail || 395;
    const nose = st.top[0][0];
    const darkBody = lum(body) < 0.2;
    const line = darkBody ? "rgba(255,255,255,.32)" : "rgba(0,0,0,.38)";
    const seam = darkBody ? "rgba(255,255,255,.2)" : "rgba(0,0,0,.26)";

    const outline = [[nose + 3, BUMP, 5]].concat(st.top, [[tail - 6, BUMP, 5], [tail - 30, SILL, 3], [nose + 34, SILL, 3]]);
    const bodyD = rounded(outline);
    const winD = rounded(st.win.map((p, i) => [p[0], p[1], i === 0 || i === 3 ? 4 : 7]));
    const glass = ["#9db2c6", "#465566", "#161c25"][clamp(num(L.tint, 1), 0, 2)];
    const belt = st.win[0][1];

    let g = "";
    // paint graphics, kept inside the body
    if (L.graphic === "stripe") {
      g += `<rect x="0" y="97" width="420" height="7.5" fill="${accent}"/><rect x="0" y="107" width="420" height="2.2" fill="${accent}"/>`;
    } else if (L.graphic === "two") {
      g += `<rect x="0" y="99" width="420" height="40" fill="${accent}"/>`;
    } else if (L.graphic === "slash") {
      [0, 20, 40].forEach((o, i) => {
        const x = st.doors[0] + 22 + o, w = 13 - i * 3;
        g += `<polygon points="${x + 26},60 ${x + 26 + w},60 ${x + w - 14},130 ${x - 14},130" fill="${accent}"/>`;
      });
    } else if (L.graphic === "check") {
      for (let r = 0; r < 3; r++) for (let c = 0; c < 9; c++) {
        if ((r + c) % 2 === 0) g += `<rect x="${tail - 96 + c * 9}" y="${96 + r * 9}" width="9" height="9" fill="${accent}"/>`;
      }
    }

    let s = `<svg class="carart" viewBox="0 0 420 ${opts.tight ? 150 : 158}" role="img" aria-label="${esc(opts.label || "Car drawing")}" xmlns="http://www.w3.org/2000/svg">` +
      `<defs><clipPath id="${id}b"><path d="${bodyD}"/></clipPath><clipPath id="${id}w"><path d="${winD}"/></clipPath></defs>` +
      `<ellipse cx="${f((nose + tail) / 2)}" cy="${G + 2.5}" rx="${f((tail - nose) / 2 + 2)}" ry="5" fill="rgba(0,0,0,.2)"/>`;

    s += `<g transform="translate(0 ${f(drop)})">`;
    // wing sits behind the body edge
    const [wx, wy] = st.wing;
    if (L.wing === "duck") {
      s += st.roofWing
        ? `<path d="M${wx - 18} ${wy + 1}L${wx + 13} ${wy - 3}L${wx + 14} ${wy + 1}L${wx + 2} ${wy + 5}Z" fill="${body}" stroke="${line}" stroke-width="1"/>`
        : `<path d="M${wx - 16} ${wy + 2}L${wx + 17} ${wy - 6}L${wx + 19} ${wy - 2}L${wx + 14} ${wy + 4}Z" fill="${body}" stroke="${line}" stroke-width="1"/>`;
    } else if (L.wing === "gt" || L.wing === "big") {
      const h = L.wing === "big" ? 25 : 16, w = L.wing === "big" ? 42 : 32;
      const bx = st.roofWing ? wx + 4 : wx;
      s += `<path d="M${bx - 9} ${wy + 3}L${bx - 5} ${wy - h + 2}M${bx + 7} ${wy + 3}L${bx + 9} ${wy - h + 2}" stroke="#1b1d22" stroke-width="2.6" stroke-linecap="round" fill="none"/>` +
        `<path d="M${bx - w / 2 - 2} ${wy - h}L${bx + w / 2 + 6} ${wy - h - 3.5}L${bx + w / 2 + 8} ${wy - h + 0.5}L${bx - w / 2} ${wy - h + 4}Z" fill="#1b1d22" stroke="${darkBody ? "rgba(255,255,255,.3)" : "rgba(0,0,0,.2)"}" stroke-width=".8"/>` +
        `<rect x="${bx + w / 2 + 4}" y="${wy - h - 7}" width="3.4" height="13" rx="1" fill="${body}" stroke="${line}" stroke-width=".7"/>`;
    }
    s += `<path d="${bodyD}" fill="${body}"/>` +
      `<g clip-path="url(#${id}b)">${g}` +
      `<rect x="0" y="78" width="420" height="4" fill="rgba(255,255,255,.16)"/>` +
      `<rect x="0" y="112" width="420" height="30" fill="rgba(0,0,0,.16)"/>` +
      `<circle cx="${st.xf}" cy="${archY}" r="${f(arch)}" fill="#0b0c0f"/><circle cx="${st.xr}" cy="${archY}" r="${f(arch)}" fill="#0b0c0f"/>` +
      `</g>`;
    // glass, pillars
    s += `<path d="${winD}" fill="${glass}"/><g clip-path="url(#${id}w)">` +
      `<polygon points="${st.win[1][0] + 10},20 ${st.win[1][0] + 22},20 ${st.win[1][0] - 8},90 ${st.win[1][0] - 20},90" fill="rgba(255,255,255,.14)"/>` +
      st.pillar.map((x) => `<rect x="${x - 2.5}" y="20" width="5" height="70" fill="${body}"/>`).join("") + `</g>` +
      `<path d="${winD}" fill="none" stroke="${line}" stroke-width="1"/>`;
    // shut lines, handle, mirror, lights
    st.doors.forEach((x, i) => {
      s += `<path d="M${x} ${belt + 1}L${x + (i === 0 ? -3 : 2)} ${SILL - 3}" stroke="${seam}" stroke-width="1" fill="none"/>`;
      if (i < st.doors.length - 1) s += `<rect x="${st.doors[i + 1] - 20}" y="${belt + 9}" width="10" height="2.6" rx="1.3" fill="${seam}"/>`;
    });
    s += `<ellipse cx="${st.mirror[0]}" cy="${st.mirror[1]}" rx="6.5" ry="3.6" fill="${body}" stroke="${line}" stroke-width="1"/>`;
    const n1 = st.top[1];
    s += `<path d="M${n1[0] - 2} ${n1[1] + 5}l20 -2.6l2 5.2l-22 3.6z" fill="#f6f2dc" stroke="${line}" stroke-width=".8"/>`;
    const t1 = st.top[st.top.length - 1], t0 = st.top[st.top.length - 2];
    s += `<path d="M${t1[0] - 1.5} ${t0[1] + 8}l-17 -1.2l-1 6.4l18 2z" fill="#d7261b" stroke="${line}" stroke-width=".8"/>`;
    // door number
    const no = String(L.number || "").slice(0, 3);
    if (no && L.showNumber !== false) {
      const dx = (st.doors[0] + st.doors[1]) / 2 + 2;
      s += `<rect x="${f(dx - 15)}" y="${belt + 16}" width="30" height="22" rx="3" fill="#f7f6f1" stroke="rgba(0,0,0,.45)" stroke-width="1"/>` +
        `<text x="${f(dx)}" y="${belt + 33}" text-anchor="middle" font-family="'Barlow Condensed','Arial Narrow',sans-serif" font-weight="800" font-style="italic" font-size="18" fill="#14161b">${esc(no)}</text>`;
    }
    // kit: lip, skirts, flares
    if (L.kit === "lip" || wide) {
      s += `<path d="M${nose - 5} ${BUMP + 1.5}L${st.xf - arch - 2} ${BUMP + 1.5}L${st.xf - arch - 2} ${BUMP + 5}L${nose - 3} ${BUMP + 5}Z" fill="#17181c"/>` +
        `<rect x="${f(st.xf + arch + 1)}" y="${SILL - 1}" width="${f(st.xr - st.xf - 2 * arch - 2)}" height="4.4" rx="1.2" fill="#17181c"/>` +
        `<path d="M${f(st.xr + arch + 2)} ${BUMP + 1.5}L${tail - 3} ${BUMP + 1.5}L${tail - 5} ${BUMP + 5}L${f(st.xr + arch + 2)} ${BUMP + 5}Z" fill="#17181c"/>`;
    }
    if (wide) {
      [st.xf, st.xr].forEach((x) => {
        const a = arch + 2.2, y = archY + 12, dxk = Math.sqrt(a * a - 144);
        const arc = `M${f(x - dxk)} ${f(y)}A${f(a)} ${f(a)} 0 1 1 ${f(x + dxk)} ${f(y)}`;
        s += `<path d="${arc}" fill="none" stroke="${line}" stroke-width="7"/><path d="${arc}" fill="none" stroke="${body}" stroke-width="5"/>`;
      });
    }
    s += `<path d="${bodyD}" fill="none" stroke="${line}" stroke-width="1.2"/></g>`;
    s += wheel(st.xf, cy, R, rimR, L.wheelStyle, wcol) + wheel(st.xr, cy, R, rimR, L.wheelStyle, wcol);
    return s + "</svg>";
  }

  /* One axle seen from behind: the wheels lean by the camber angle (drawn double
     so a degree is visible on a phone) and the body sits at the ride height. */
  function axle(camber, heightT, label) {
    const c = clamp(num(camber, 0), -12, 6) * 2;
    const t = clamp(num(heightT, 0.5), 0, 1);
    const top = 30 + (1 - t) * 9;
    const tyre = (x, rot) =>
      `<g transform="rotate(${f(rot)} ${x} 76)"><rect x="${x - 9}" y="32" width="18" height="44" rx="5" fill="var(--ink)"/>` +
      `<rect x="${x - 5.5}" y="38" width="2.2" height="32" rx="1" fill="var(--panel)" opacity=".35"/><rect x="${x + 3.3}" y="38" width="2.2" height="32" rx="1" fill="var(--panel)" opacity=".35"/></g>`;
    return `<svg class="axle" viewBox="0 0 200 84" role="img" aria-label="${esc(label || "Axle")}" xmlns="http://www.w3.org/2000/svg">` +
      `<line x1="6" y1="77" x2="194" y2="77" stroke="var(--line-strong)" stroke-width="1.5"/>` +
      `<path d="M46 ${f(top + 26)}Q46 ${f(top + 14)} 58 ${f(top + 13)}L66 ${f(top + 2)}Q68 ${f(top)} 72 ${f(top)}L128 ${f(top)}Q132 ${f(top)} 134 ${f(top + 2)}L142 ${f(top + 13)}Q154 ${f(top + 14)} 154 ${f(top + 26)}L154 ${f(top + 34)}L46 ${f(top + 34)}Z" fill="var(--panel-2)" stroke="var(--line-strong)" stroke-width="1.4"/>` +
      `<line x1="40" y1="${f(top + 30)}" x2="160" y2="${f(top + 30)}" stroke="var(--line-strong)" stroke-width="2"/>` +
      tyre(36, -c) + tyre(164, c) + "</svg>";
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  DG.art = { side, axle, STYLES, WHEELS, WINGS, KITS, GRAPHICS, DEFAULT_LOOK, safeColor, lum, mix };
  DG.esc = esc;
})();
