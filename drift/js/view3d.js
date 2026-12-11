/* Drift Garage — the 3D view.
   The driving itself lives in sim.js and game.js; this file only draws it:
   a chase camera, cars modelled from the same numbers as the garage drawings,
   and the circuits, the Lot and the Strip built from the track data. The 3D
   library (vendor/three.min.js) is fetched the first time a drive starts, and
   the game falls back to the top-down view if it cannot run here. */
(function () {
  "use strict";
  const DG = window.DG;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const TAU = Math.PI * 2;
  const K = 0.0124;                 // metres per unit of the garage drawings
  const FONT = "'Barlow Condensed','Arial Narrow',sans-serif";
  let loading = null;

  function load() {
    if (window.THREE) return Promise.resolve(window.THREE);
    if (loading) return loading;
    loading = new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = "vendor/three.min.js"; s.async = true;
      s.onload = () => (window.THREE ? res(window.THREE) : rej(new Error("3D library did not start")));
      s.onerror = () => { loading = null; rej(new Error("3D library did not load")); };
      document.head.appendChild(s);
    });
    return loading;
  }

  /* the same scenery every visit */
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function seedOf(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }
  function rrect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function paint(w, h, fn) { const c = document.createElement("canvas"); c.width = w; c.height = h; fn(c.getContext("2d"), w, h); return c; }

  /* a corner eased by its radius: five points from one side to the other */
  function ease(p0, p1, p2) {
    const l1 = Math.hypot(p0[0] - p1[0], p0[1] - p1[1]) || 1, l2 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) || 1;
    const r = Math.min(p1[2] || 0, l1 / 2, l2 / 2);
    if (r < 0.5) return [[p1[0], p1[1]]];
    const a = [p1[0] + ((p0[0] - p1[0]) / l1) * r, p1[1] + ((p0[1] - p1[1]) / l1) * r];
    const b = [p1[0] + ((p2[0] - p1[0]) / l2) * r, p1[1] + ((p2[1] - p1[1]) / l2) * r];
    const out = [];
    for (let k = 0; k <= 4; k++) { const t = k / 4, u = 1 - t; out.push([u * u * a[0] + 2 * u * t * p1[0] + t * t * b[0], u * u * a[1] + 2 * u * t * p1[1] + t * t * b[1]]); }
    return out;
  }
  /* corners [x, y, radius] to a closed run of points; extra[i] is spliced in after corner i */
  function outline(corners, extra) {
    const n = corners.length, pts = [];
    for (let i = 0; i < n; i++) {
      ease(corners[(i + n - 1) % n], corners[i], corners[(i + 1) % n]).forEach((p) => pts.push(p));
      if (extra && extra[i]) extra[i].forEach((p) => pts.push(p));
    }
    const out = [];                                   // no long flats: bending the sides needs points to work with
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], d = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.ceil(d / 22));
      if (d < 0.05) continue;
      out.push(a);
      for (let k = 1; k < m; k++) out.push([a[0] + ((b[0] - a[0]) * k) / m, a[1] + ((b[1] - a[1]) * k) / m]);
    }
    return out;
  }

  function create(cv) {
    const THREE = window.THREE;
    const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: "high-performance" });
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
    const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(58, 1, 0.5, 2600);
    const junk = [];                                   // everything that holds GPU memory
    const keep = (o) => { junk.push(o); return o; };
    const tex = (canvas, repeat) => {
      const t = keep(new THREE.CanvasTexture(canvas)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
      if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      return t;
    };
    const lam = (o) => keep(new THREE.MeshLambertMaterial(o)), std = (o) => keep(new THREE.MeshStandardMaterial(o)), flat = (o) => keep(new THREE.MeshBasicMaterial(o));
    const mesh = (g, m, parent) => { const x = new THREE.Mesh(keep(g), m); (parent || scene).add(x); return x; };
    const S = { W: 300, H: 300, lift: 0, pr: 1, fov: 58, slow: 0, last: 0, ema: 16 };
    const stage = { lost: false, hopeless: false };
    cv.addEventListener("webglcontextlost", (e) => { e.preventDefault(); stage.lost = true; });

    /* ---------- a bag of loose shapes that becomes one mesh ---------- */
    function Bag() { this.p = []; }
    Bag.prototype.geo = function (g, x, y, z, rx, ry, rz) {
      const src = g.index ? g.toNonIndexed() : g, a = src.getAttribute("position");
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x || 0, y || 0, z || 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)), new THREE.Vector3(1, 1, 1));
      const t = new THREE.Vector3();
      for (let i = 0; i < a.count; i++) { t.fromBufferAttribute(a, i).applyMatrix4(m); this.p.push(t.x, t.y, t.z); }
      return this;
    };
    Bag.prototype.box = function (w, h, d, x, y, z, rx, ry, rz) { return this.geo(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz); };
    Bag.prototype.quad = function (a, b, c, d) { this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]); return this; };
    Bag.prototype.mesh = function (mat, parent) {
      if (!this.p.length) return null;
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3)); g.computeVertexNormals();
      return mesh(g, mat, parent);
    };
    /* an outline pushed sideways into a slab with eased edges; warp(x, y) scales its width from place to place */
    function slab(pts, half, bevel, warp) {
      const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1])));
      let raw = new THREE.ExtrudeGeometry(shape, { depth: 2 * (half - bevel), steps: 1, curveSegments: 1, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelOffset: -bevel * 0.8, bevelSegments: 2 });
      if (raw.index) raw = raw.toNonIndexed();
      const src = raw.getAttribute("position"), map = new Map(), pos = [], idx = [];
      for (let i = 0; i < src.count; i++) {
        const x = src.getX(i), y = src.getY(i), z = src.getZ(i) - (half - bevel);
        const key = Math.round(x * 4000) + "_" + Math.round(y * 4000) + "_" + Math.round(z * 4000);
        let j = map.get(key);
        if (j === undefined) { j = pos.length / 3; map.set(key, j); pos.push(x, y, warp ? z * warp(x, y) : z); }
        idx.push(j);
      }
      raw.dispose();
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      return g;
    }

    /* ---------- sky, light, air ---------- */
    const SUN = new THREE.Vector3(-0.56, 0.4, -0.72).normalize();
    const skyMat = keep(new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { top: { value: new THREE.Color("#27467f") }, mid: { value: new THREE.Color("#6d8fc6") }, hor: { value: new THREE.Color("#f3c9a2") }, gnd: { value: new THREE.Color("#6a5f55") }, glow: { value: new THREE.Color("#ffd9a6") }, sun: { value: SUN } },
      vertexShader: "varying vec3 vDir;\nvoid main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "uniform vec3 top; uniform vec3 mid; uniform vec3 hor; uniform vec3 gnd; uniform vec3 glow; uniform vec3 sun; varying vec3 vDir;\nvoid main(){\n vec3 d = normalize(vDir); float h = d.y;\n vec3 c = h > 0.0 ? mix(hor, mix(mid, top, smoothstep(0.22, 0.85, h)), smoothstep(0.0, 0.32, h)) : mix(hor, gnd, smoothstep(0.0, -0.1, h));\n float s = max(dot(d, sun), 0.0);\n c += glow * (pow(s, 5.0) * 0.32 + pow(s, 60.0) * 0.5 + pow(s, 900.0) * 6.0);\n gl_FragColor = vec4(c, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}"
    }));
    const sky = new THREE.Mesh(keep(new THREE.SphereGeometry(2000, 24, 14)), skyMat); sky.frustumCulled = false; sky.renderOrder = -10;
    {
      const pm = new THREE.PMREMGenerator(renderer), es = new THREE.Scene(); es.add(sky);
      const rt = pm.fromScene(es, 0.03, 0.5, 4000); keep(rt); scene.environment = rt.texture; pm.dispose();
    }
    scene.add(sky);
    scene.fog = new THREE.Fog(0xdcc0a6, 90, 1000);
    scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x8a7a66, 2.1));
    const sunL = new THREE.DirectionalLight(0xffe3c0, 3.4); sunL.position.copy(SUN).multiplyScalar(100); scene.add(sunL);
    let world = null, backdrop = null;

    /* ---------- shared looks ---------- */
    const M = {
      tire: std({ color: 0x17181b, roughness: 0.92, metalness: 0 }),
      dark: std({ color: 0x15161a, roughness: 0.9, metalness: 0 }),
      glass: ["#9db2c6", "#465566", "#161c25"].map((c) => std({ color: c, roughness: 0.1, metalness: 0.7 })),
      head: flat({ color: 0xfff4d2 }),
      plate: std({ color: 0xf3f2ec, roughness: 0.6 }),
      ghost: flat({ color: 0xbfd8ff, transparent: true, opacity: 0.26, depthWrite: false }),
      shadow: flat({ map: tex(paint(128, 64, (g) => { g.fillStyle = "rgba(0,0,0,.13)"; for (let i = 0; i < 12; i++) { rrect(g, 5 + i * 1.7, 3 + i * 1.25, 118 - i * 3.4, 58 - i * 2.5, 20 - i * 0.7); g.fill(); } })), transparent: true, depthWrite: false, opacity: 0.62, color: 0x000000 })
    };
    const asphalt = (lines) => tex(paint(256, 1024, (g, w, h) => {
      g.fillStyle = "#565960"; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 5200; i++) { const v = 62 + Math.floor(Math.random() * 54); g.fillStyle = "rgba(" + v + "," + v + "," + (v + 5) + ",.5)"; g.fillRect(Math.random() * w, Math.random() * h, 1.3, lines ? 9 : 1.3); }
      if (lines) {
        const lane = g.createLinearGradient(0, 0, w, 0);     // the line the cars wear in
        lane.addColorStop(0, "rgba(0,0,0,0)"); lane.addColorStop(0.5, "rgba(0,0,0,.16)"); lane.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = lane; g.fillRect(0, 0, w, h);
        g.fillStyle = "rgba(240,240,232,.9)"; g.fillRect(w * 0.03, 0, w * 0.014, h); g.fillRect(w * 0.956, 0, w * 0.014, h);
        g.fillStyle = "rgba(240,240,232,.55)"; g.fillRect(w / 2 - 2, 0, 4, (h * 3) / 8);
      }
    }), true);
    const speck = (base, lo, hi, n) => tex(paint(256, 256, (g, w, h) => {
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      for (let i = 0; i < n; i++) { g.fillStyle = Math.random() < 0.5 ? lo : hi; g.globalAlpha = 0.35 + Math.random() * 0.5; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 1.6, 1 + Math.random() * 1.6); }
    }), true);
    const wallTex = () => tex(paint(128, 64, (g, w, h) => {
      g.fillStyle = "#b4b2ab"; g.fillRect(0, 0, w, h);
      g.fillStyle = "#c93a25"; g.fillRect(0, 6, w / 2, 20); g.fillStyle = "#efeee8"; g.fillRect(w / 2, 6, w / 2, 20);
      g.fillStyle = "rgba(0,0,0,.2)"; g.fillRect(0, h - 12, w, 12); g.fillRect(0, 0, 2, h); g.fillRect(w / 2, 0, 2, h);
    }), true);
    const sign = (text, w, h, bg, fg, checks) => tex(paint(w, h, (g) => {
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      if (checks) { const c = h / 4; for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) { g.fillStyle = (i + j) % 2 ? "#f3f3ef" : "#15171b"; g.fillRect(j * c, i * c, c, c); g.fillRect(w - (j + 1) * c, i * c, c, c); } }
      g.fillStyle = fg; g.font = "800 italic " + Math.round(h * 0.68) + "px " + FONT; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, w / 2, h * 0.54);
    }));

    function clearWorld() {
      if (world) scene.remove(world);
      world = new THREE.Group(); scene.add(world);
      if (backdrop) { scene.remove(backdrop); backdrop = null; }
      S.pen = null;
    }
    function ground(cx, cz, kind) {
      const t = kind === "yard" ? speck("#8f8676", "#7c7465", "#9d9483", 5000) : speck("#64803f", "#56733a", "#72904a", 6000);
      t.repeat.set(900, 900);
      const g = mesh(new THREE.PlaneGeometry(6400, 6400, 40, 40), lam({ map: t }), world); g.rotation.x = -Math.PI / 2; g.position.set(cx, -0.15, cz);
    }
    /* the far edge of the world: hills round a circuit, a skyline round the yard */
    function horizon(kind, seed) {
      const rnd = rng(seed);
      const t = tex(paint(2048, 256, (g, w, h) => {
        if (kind === "hills") {
          [[0.62, "#8f93b4", 0.9], [0.78, "#7d8468", 1]].forEach((L, li) => {
            const ph = [rnd() * 9, rnd() * 9, rnd() * 9], amp = li ? 16 : 44;
            g.fillStyle = L[1]; g.globalAlpha = L[2]; g.beginPath(); g.moveTo(0, h);
            for (let x = 0; x <= w; x += 4) { const a = (x / w) * TAU; g.lineTo(x, h * L[0] - amp * (0.55 * Math.sin(a * 3 + ph[0]) + 0.3 * Math.sin(a * 7 + ph[1]) + 0.15 * Math.sin(a * 17 + ph[2]) + 0.6)); }
            g.lineTo(w, h); g.fill();
          });
        } else {
          g.fillStyle = "#70738c";
          for (let x = 0; x < w;) { const bw = 18 + Math.floor(rnd() * 46), bh = 26 + rnd() * rnd() * 150; g.fillRect(x, h - 40 - bh, bw - 3, bh + 40); x += bw; }
          g.fillStyle = "#5b5e75";
          for (let x = 0; x < w;) {
            const bw = 22 + Math.floor(rnd() * 40), bh = 14 + rnd() * 80; g.fillRect(x, h - 40 - bh, bw - 2, bh + 40);
            g.fillStyle = "rgba(255,221,160,.75)"; for (let k = 0; k < 5; k++) if (rnd() < 0.5) g.fillRect(x + 3 + Math.floor(rnd() * (bw - 8)), h - 44 - rnd() * bh, 2, 2);
            g.fillStyle = "#5b5e75"; x += bw;
          }
        }
        g.globalAlpha = 1; const haze = g.createLinearGradient(0, h * 0.45, 0, h); haze.addColorStop(0, "rgba(226,196,168,0)"); haze.addColorStop(1, "rgba(226,196,168,.85)");
        g.globalCompositeOperation = "source-atop"; g.fillStyle = haze; g.fillRect(0, 0, w, h);
      }), true);
      backdrop = new THREE.Mesh(keep(new THREE.CylinderGeometry(1700, 1700, 330, 48, 1, true)), flat({ map: t, side: THREE.BackSide, transparent: true, depthWrite: false, fog: false }));
      backdrop.position.y = 150; backdrop.renderOrder = -9; backdrop.frustumCulled = false; scene.add(backdrop);
    }
    const crowd = () => tex(paint(256, 64, (g, w, h) => {
      g.fillStyle = "#2b2e38"; g.fillRect(0, 0, w, h);
      const cols = ["#e8e2d4", "#d9573b", "#3f78c4", "#e3b33c", "#58a06a", "#c9c9cf", "#8d5fb0"];
      for (let r = 0; r < 7; r++) for (let x = 2; x < w; x += 5) if (Math.random() < 0.8) { g.fillStyle = cols[Math.floor(Math.random() * cols.length)]; g.fillRect(x + Math.random() * 2, 4 + r * 9, 3, 5); }
    }), true);
    /* a stand: its front edge runs along local x and looks toward -z */
    function stand(len, x, z, rot) {
      const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot; world.add(g);
      const con = lam({ color: 0xa9a7a0 }), t = crowd(); t.repeat.set(len / 16, 1);
      const b = new Bag(); b.box(len, 1.3, 9.4, 0, 0.65, 4.7).box(len, 8.6, 0.5, 0, 4.3, 9.2).box(0.4, 8.6, 9.4, -len / 2, 4.3, 4.7).box(0.4, 8.6, 9.4, len / 2, 4.3, 4.7); b.mesh(con, g);
      const seats = mesh(new THREE.PlaneGeometry(len - 0.8, 10.2), lam({ map: t }), g); seats.position.set(0, 3.95, 4.6); seats.rotation.x = -Math.PI / 2 + 0.55;
      const roof = new Bag(); roof.box(len + 1.6, 0.3, 11, 0, 9.3, 4.2, 0.08, 0, 0); roof.mesh(lam({ color: 0x8d2f22 }), g);
    }
    /* a banner over the road: the road runs along local x */
    function gantry(span, text, x, z, rot) {
      const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot; world.add(g);
      const b = new Bag(); b.box(0.5, 7, 0.5, 0, 3.5, -span / 2).box(0.5, 7, 0.5, 0, 3.5, span / 2).box(0.5, 1.7, span + 0.5, 0, 6.4, 0); b.mesh(lam({ color: 0x23252b }), g);
      const m = flat({ map: sign(text, 1024, 96, "#1a1c22", "#f4f4f0", true) });
      const f = mesh(new THREE.PlaneGeometry(span - 0.6, 1.4), m, g); f.position.set(-0.27, 6.4, 0); f.rotation.y = -Math.PI / 2;
      const r = mesh(new THREE.PlaneGeometry(span - 0.6, 1.4), m, g); r.position.set(0.27, 6.4, 0); r.rotation.y = Math.PI / 2;
    }
    /* many copies of one shape */
    function many(geo, mat, list, tint) {
      if (!list.length) return null;
      const im = new THREE.InstancedMesh(keep(geo), mat, list.length), o = new THREE.Object3D(), c = new THREE.Color();
      list.forEach((it, i) => {
        o.position.set(it.x, it.y || 0, it.z); o.rotation.set(0, it.r || 0, 0); o.scale.set(it.sx || it.s || 1, it.sy || it.s || 1, it.sz || it.s || 1); o.updateMatrix(); im.setMatrixAt(i, o.matrix);
        if (tint) im.setColorAt(i, c.set(it.c || 0xffffff));
      });
      im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
      world.add(im); return im;
    }
    function lamps(list) {
      const pole = new THREE.CylinderGeometry(0.11, 0.16, 9, 6); pole.translate(0, 4.5, 0);
      many(pole, lam({ color: 0x3a3d44 }), list);
      const head = new THREE.BoxGeometry(1.7, 0.22, 0.6); head.translate(0.6, 9.05, 0);
      many(head, flat({ color: 0xfff0cc }), list);
    }

    /* ---------- a circuit ---------- */
    function circuit(T, opt) {
      clearWorld();
      const n = T.n, half = T.half, edge = half + T.runoff, rnd = rng(seedOf(T.id));
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (let i = 0; i < n; i++) { x0 = Math.min(x0, T.x[i]); x1 = Math.max(x1, T.x[i]); y0 = Math.min(y0, T.y[i]); y1 = Math.max(y1, T.y[i]); }
      ground((x0 + x1) / 2, (y0 + y1) / 2, "grass"); horizon("hills", seedOf(T.id));
      const band = (d0, d1, h0, h1, tiles, mat, sel, order, upright) => {
        const pos = [], uv = [], idx = [];
        for (let i = 0; i <= n; i++) {
          const j = i % n, x = T.x[j], y = T.y[j], tx = T.tx[j], ty = T.ty[j], v = (i / n) * tiles;
          pos.push(x - ty * d0, h0, y + tx * d0, x - ty * d1, h1, y + tx * d1);
          if (upright) uv.push(v, 0, v, 1); else uv.push(0, v, 1, v);
          if (i < n && (!sel || sel(j))) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
        }
        if (!idx.length) return null;
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
        const m = mesh(g, mat, world); if (order) m.renderOrder = order; return m;
      };
      band(-half, half, 0, 0, Math.max(1, Math.round(T.len / 8)), lam({ map: asphalt(true) }));
      const mown = lam({ map: tex(paint(8, 64, (g) => { g.fillStyle = "#6f8f45"; g.fillRect(0, 0, 8, 32); g.fillStyle = "#5f7d3c"; g.fillRect(0, 32, 8, 32); }), true) });
      band(-edge - 1.6, -half + 0.15, -0.012, -0.012, Math.round(T.len / 12), mown); band(half - 0.15, edge + 1.6, -0.012, -0.012, Math.round(T.len / 12), mown);
      const hot = new Uint8Array(n);
      for (let i = 0; i < n; i++) if (Math.abs(T.k[i]) > 1 / 150) for (let q = -3; q <= 3; q++) hot[(i + q + n) % n] = 1;
      const kerb = lam({ map: tex(paint(8, 64, (g) => { g.fillStyle = "#cf3b24"; g.fillRect(0, 0, 8, 32); g.fillStyle = "#f0efe9"; g.fillRect(0, 32, 8, 32); }), true) });
      band(-half - 0.95, -half + 0.05, 0.07, 0.02, Math.round(T.len / 5), kerb, (j) => hot[j]); band(half - 0.05, half + 0.95, 0.02, 0.07, Math.round(T.len / 5), kerb, (j) => hot[j]);
      if (opt && opt.zones) band(-half + 0.35, half - 0.35, 0.016, 0.016, 1, flat({ color: 0xff7030, transparent: true, opacity: 0.2, depthWrite: false }), (j) => T.inZone[j], 1);
      const wt = wallTex(), wall = lam({ map: wt, side: THREE.DoubleSide }), cap = lam({ color: 0xc4c2bb });
      [-1, 1].forEach((s) => { band(s * (edge + 0.1), s * (edge + 0.1), 0, 1, Math.round(T.len / 8), wall, null, 0, true); band(s * (edge + 0.1) - 0.2, s * (edge + 0.1) + 0.2, 1, 1, 1, cap); });

      // start line, grid marks, banner
      const s0 = T.at(0, 0), turn = -s0.th;
      const line = new THREE.Group(); line.position.set(s0.x, 0, s0.y); line.rotation.y = turn; world.add(line);
      const rows = Math.round(T.width / 1.2);
      const chk = mesh(new THREE.PlaneGeometry(2.4, T.width), flat({ map: tex(paint(32, 16 * rows, (g) => { for (let i = 0; i < rows; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? "#f3f3ef" : "#15171b"; g.fillRect(j * 16, i * 16, 16, 16); } })), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), line);
      chk.rotation.x = -Math.PI / 2; chk.position.y = 0.012;
      const grid = new Bag();
      for (let j = 0; j < 4; j++) {
        const p = T.at(-(7 + 7 * j) + 2.5, j % 2 ? 2.6 : -2.6), c = Math.cos(p.th), s = Math.sin(p.th);
        const at = (a, d) => [p.x + c * a - s * d, 0.014, p.y + s * a + c * d];
        grid.quad(at(0, -1.3), at(0, 1.3), at(0.16, 1.3), at(0.16, -1.3)).quad(at(-1.4, -1.3), at(-1.4, -1.16), at(0, -1.16), at(0, -1.3)).quad(at(-1.4, 1.16), at(-1.4, 1.3), at(0, 1.3), at(0, 1.16));
      }
      grid.mesh(flat({ color: 0xe9e8e2, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), world);
      gantry(T.width + 2 * T.runoff + 1.4, "DRIFT GARAGE", s0.x, s0.y, turn);

      // how far a point is from the road, to keep scenery off it
      const clear = (px, pz) => { let b = 1e9; for (let i = 0; i < n; i += 2) { const d = (T.x[i] - px) * (T.x[i] - px) + (T.y[i] - pz) * (T.y[i] - pz); if (d < b) b = d; } return Math.sqrt(b); };
      for (const side of [1, -1]) {
        const p = T.at(26, side * (edge + 3.2));
        const back = T.at(26, side * (edge + 13));
        if (clear(back.x, back.y) > edge + 11 && clear(p.x, p.y) > edge + 2) { stand(46, p.x, p.y, side > 0 ? -p.th : -p.th + Math.PI); break; }
      }
      const trees = [], greens = [0x2f5d3a, 0x376a3e, 0x2a5234, 0x3f7443];
      const tryTree = (px, pz) => { if (clear(px, pz) > edge + 5) trees.push({ x: px, z: pz, s: 0.8 + rnd() * 0.9, r: rnd() * TAU, c: greens[Math.floor(rnd() * greens.length)] }); };
      for (let k = 0; k < 260; k++) { const i = Math.floor(rnd() * n), d = (rnd() < 0.5 ? -1 : 1) * (edge + 6 + rnd() * rnd() * 70); tryTree(T.x[i] - T.ty[i] * d, T.y[i] + T.tx[i] * d); }
      for (let k = 0; k < 160; k++) tryTree(x0 - 180 + rnd() * (x1 - x0 + 360), y0 - 180 + rnd() * (y1 - y0 + 360));
      const c1 = new THREE.ConeGeometry(2.5, 5.6, 7); c1.translate(0, 4.3, 0); const c2 = new THREE.ConeGeometry(1.8, 4.4, 7); c2.translate(0, 7.3, 0);
      const trunk = new THREE.CylinderGeometry(0.26, 0.36, 2, 5); trunk.translate(0, 1, 0);
      const leaf = lam({ color: 0xffffff });
      many(c1, leaf, trees, true); many(c2, leaf, trees, true); many(trunk, lam({ color: 0x4a3a2c }), trees);
      const poles = [];
      for (let i = 0, k = 0; i < n; i += 15, k++) {
        const s = k % 2 ? 1 : -1, d = s * (edge + 1.5), px = T.x[i] - T.ty[i] * d, pz = T.y[i] + T.tx[i] * d;
        if (clear(px, pz) > edge + 1) poles.push({ x: px, z: pz, r: Math.atan2(s * T.tx[i], s * T.ty[i]) });
      }
      lamps(poles);
    }

    /* ---------- the Lot ---------- */
    function lot(T) {
      clearWorld(); ground(0, 0, "yard"); horizon("city", 77);
      const hw = T.hw, hh = T.hh, rnd = rng(4242);
      S.pen = { x: hw + 4.2, z: hh + 4.2 };
      const at = speck("#565960", "#474a51", "#676a72", 7000); at.repeat.set((2 * hw + 2) / 4, (2 * hh + 2) / 4);
      const floor = mesh(new THREE.PlaneGeometry(2 * hw + 2, 2 * hh + 2, 10, 8), lam({ map: at }), world); floor.rotation.x = -Math.PI / 2;
      const off = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide };
      const lines = new Bag(), y = 0.012, q = (ax, az, bx, bz) => lines.quad([ax, y, az], [ax, y, bz], [bx, y, bz], [bx, y, az]);
      for (let x = -hw + 10; x < hw - 9; x += 5) { q(x - 0.08, -hh + 2, x + 0.08, -hh + 8); q(x - 0.08, hh - 8, x + 0.08, hh - 2); }
      lines.mesh(flat(Object.assign({ color: 0xe9e8e2, transparent: true, opacity: 0.55 }, off)), world);
      const edgeL = new Bag(), e = (ax, az, bx, bz) => edgeL.quad([ax, y, az], [ax, y, bz], [bx, y, bz], [bx, y, az]);
      for (let x = -hw; x < hw; x += 20) { e(x, -hh, x + 20, -hh + 0.6); e(x, hh - 0.6, x + 20, hh); }
      for (let z = -hh; z < hh; z += 18) { e(-hw, z, -hw + 0.6, z + 18); e(hw - 0.6, z, hw, z + 18); }
      edgeL.mesh(flat(Object.assign({ color: 0xf2c230 }, off)), world);
      const wt = wallTex(), wall = lam({ map: wt });
      [[2 * hw + 1.8, 0, -hh - 0.55, 0], [2 * hw + 1.8, 0, hh + 0.55, 0], [2 * hh + 1.8, -hw - 0.55, 0, Math.PI / 2], [2 * hh + 1.8, hw + 0.55, 0, Math.PI / 2]].forEach((w) => {
        const g = new THREE.BoxGeometry(w[0], 1.1, 0.7, 10, 1, 1), uv = g.getAttribute("uv");
        for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (w[0] / 8));
        const m = mesh(g, wall, world); m.position.set(w[1], 0.55, w[2]); m.rotation.y = w[3];
      });
      const haz = tex(paint(128, 256, (g, w, h) => {
        g.fillStyle = "#bdbab2"; g.fillRect(0, 0, w, h); g.fillStyle = "#f2c230"; g.fillRect(0, h * 0.72, w, h * 0.28);
        g.fillStyle = "#17181c"; for (let x = -h; x < w + h; x += 32) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 16, h); g.lineTo(x + 16 + h * 0.28, h * 0.72); g.lineTo(x + h * 0.28, h * 0.72); g.fill(); }
        g.fillStyle = "rgba(0,0,0,.25)"; g.fillRect(0, h * 0.7, w, 4);
      }), true);
      haz.repeat.set(8, 1);
      const pm = lam({ map: haz }), ring = flat(Object.assign({ color: 0xff7030, transparent: true, opacity: 0.5 }, off));
      T.pillars.forEach((p) => {
        const c = mesh(new THREE.CylinderGeometry(p[2], p[2], 5.6, 30), pm, world); c.position.set(p[0], 2.8, p[1]);
        const top = mesh(new THREE.CylinderGeometry(p[2] + 0.25, p[2] + 0.25, 0.35, 30), lam({ color: 0x2a2c32 }), world); top.position.set(p[0], 5.75, p[1]);
        const r = mesh(new THREE.RingGeometry(p[2] + 4.05, p[2] + 4.35, 56), ring, world); r.rotation.x = -Math.PI / 2; r.position.set(p[0], 0.014, p[1]);
      });
      // the yard around it: stacked boxes, sheds, lights
      const cols = [0xa3482f, 0x2f5f8a, 0x3f7a58, 0xc79a2c, 0x7b8088, 0xd8d6cf, 0x8a3d52], boxes = [];
      const stack = (x, z, r) => { const hgt = 1 + Math.floor(rnd() * 3); for (let k = 0; k < hgt; k++) boxes.push({ x: x + (rnd() - 0.5) * 0.5, y: 1.3 + k * 2.6, z: z + (rnd() - 0.5) * 0.5, r, sx: 12.2, sy: 2.6, sz: 2.45, c: cols[Math.floor(rnd() * cols.length)] }); };
      for (let x = -hw - 8; x <= hw + 8; x += 13) for (let row = 0; row < 2; row++) { if (rnd() < 0.78) stack(x, -hh - 7 - row * 2.9, 0); if (rnd() < 0.78) stack(x, hh + 7 + row * 2.9, 0); }
      for (let z = -hh + 4; z <= hh - 4; z += 13) for (let row = 0; row < 2; row++) { if (rnd() < 0.78) stack(-hw - 7 - row * 2.9, z, Math.PI / 2); if (rnd() < 0.78) stack(hw + 7 + row * 2.9, z, Math.PI / 2); }
      many(new THREE.BoxGeometry(1, 1, 1), lam({ color: 0xffffff }), boxes, true);
      const sheds = [[-60, -hh - 44, 70, 13, 30], [48, -hh - 50, 90, 17, 36], [-hw - 52, -10, 34, 12, 80], [hw + 50, 20, 30, 15, 70], [10, hh + 48, 110, 14, 32]].map((s) => ({ x: s[0], y: s[3] / 2, z: s[1], sx: s[2], sy: s[3], sz: s[4], c: 0x8e9199 }));
      many(new THREE.BoxGeometry(1, 1, 1), lam({ color: 0xffffff }), sheds, true);
      many(new THREE.BoxGeometry(1, 1, 1), lam({ color: 0x5a3b33 }), sheds.map((s) => ({ x: s.x, y: s.sy + 0.4, z: s.z, sx: s.sx + 1.5, sy: 0.8, sz: s.sz + 1.5 })));
      const poles = [];
      for (let x = -hw; x <= hw; x += 50) { poles.push({ x, z: -hh - 3.2, r: -Math.PI / 2 }); poles.push({ x, z: hh + 3.2, r: Math.PI / 2 }); }
      lamps(poles);
    }

    /* ---------- the Strip ---------- */
    function strip(len) {
      clearWorld(); ground(len / 2, 0, "yard"); horizon("city", 311);
      const X0 = -70, X1 = len + 210, wid = 11, V = (X1 - X0) / 8;
      const g = new THREE.BufferGeometry(), rp = [], ru = [], ri = [], cuts = Math.round((X1 - X0) / 20);
      for (let i = 0; i <= cuts; i++) {                 // in short pieces: one giant triangle is asking for trouble
        const x = X0 + ((X1 - X0) * i) / cuts; rp.push(x, 0, -wid / 2, x, 0, wid / 2); ru.push(0, (V * i) / cuts, 1, (V * i) / cuts);
        if (i < cuts) { const a = i * 2; ri.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
      g.setAttribute("position", new THREE.Float32BufferAttribute(rp, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(ru, 2)); g.setIndex(ri); g.computeVertexNormals();
      mesh(g, lam({ map: asphalt(true) }), world);
      const off = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide }, y = 0.012;
      const paintB = new Bag(); paintB.quad([-0.15, y, -wid / 2], [-0.15, y, wid / 2], [0.15, y, wid / 2], [0.15, y, -wid / 2]); paintB.mesh(flat(Object.assign({ color: 0xf0efe9 }, off)), world);
      const rub = new Bag(); [-2.5, 2.5].forEach((z) => { rub.quad([-26, y, z - 1.3], [-26, y, z + 1.3], [34, y, z + 1.3], [34, y, z - 1.3]); }); rub.mesh(flat(Object.assign({ color: 0x0c0c0e, transparent: true, opacity: 0.3, depthWrite: false }, off)), world);
      const fin = mesh(new THREE.PlaneGeometry(2.4, wid), flat(Object.assign({ map: tex(paint(32, 160, (c) => { for (let i = 0; i < 10; i++) for (let j = 0; j < 2; j++) { c.fillStyle = (i + j) % 2 ? "#f3f3ef" : "#15171b"; c.fillRect(j * 16, i * 16, 16, 16); } })) }, off)), world);
      fin.rotation.x = -Math.PI / 2; fin.position.set(len, y, 0);
      const wt = wallTex(), wall = lam({ map: wt });
      [-1, 1].forEach((s) => {
        const b = new THREE.BoxGeometry(X1 - X0, 1.1, 0.6, 34, 1, 1), uv = b.getAttribute("uv");
        for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * ((X1 - X0) / 8));
        const m = mesh(b, wall, world); m.position.set((X0 + X1) / 2, 0.55, s * (wid / 2 + 1.5));
      });
      stand(90, 40, wid / 2 + 7, 0); stand(90, 40, -wid / 2 - 7, Math.PI);
      gantry(wid + 4.4, "FINISH", len, 0, 0);
      for (let m = 100; m < len; m += 100) [-1, 1].forEach((s) => {
        const post = new Bag(); post.box(0.14, 2.2, 0.14, m, 1.1, s * (wid / 2 + 2.4)); post.mesh(M.dark, world);
        const b = mesh(new THREE.PlaneGeometry(2.6, 1.2), flat({ map: sign(m + " m", 256, 118, "#f3f3ef", "#14161b") }), world); b.position.set(m - 0.08, 2.6, s * (wid / 2 + 2.4)); b.rotation.y = -Math.PI / 2;
      });
      const poles = [];
      for (let x = X0 + 20; x < X1; x += 60) { poles.push({ x, z: -wid / 2 - 3.4, r: -Math.PI / 2 }); poles.push({ x: x + 30, z: wid / 2 + 3.4, r: Math.PI / 2 }); }
      lamps(poles);
      // the start lights, standing between the lanes
      const tree = new Bag(); tree.box(0.26, 3.6, 0.26, 6, 1.8, 0).box(0.22, 2.3, 1.25, 5.95, 2.75, 0); tree.mesh(M.dark, world);
      const bulbs = [];
      [3.55, 3.1, 2.65, 2.05].forEach((h, row) => [-0.32, 0.32].forEach((z) => {
        const m = flat({ color: 0x000000 }), b = mesh(new THREE.CircleGeometry(0.19, 18), m, world);
        b.position.set(5.83, h, z); b.rotation.y = -Math.PI / 2; bulbs.push({ m, row });
      }));
      stage.lights = (n, green, red) => bulbs.forEach((b) => {
        if (b.row < 3) b.m.color.set(b.row < n && !green && !red ? 0xffc02e : 0x4a3a14);
        else b.m.color.set(red ? 0xff3b2b : green ? 0x39ff7a : 0x173d22);
      });
      stage.lights(0);
    }

    /* ---------- a car, from the garage's own numbers ---------- */
    function rim(style, color, spun) {
      const A = DG.art, R = 62, c = 64, dark = "#0d0e11";
      const edge = A.lum(color) > 0.5 ? A.mix(color, "#000000", 0.28) : A.mix(color, "#ffffff", 0.3);
      const disc = (g, r, fill) => { g.fillStyle = fill; g.beginPath(); g.arc(c, c, r, 0, TAU); g.fill(); };
      const still = paint(128, 128, (g) => {
        disc(g, R, color);
        const spokes = (count, width, from, to, twin) => {
          g.strokeStyle = color; g.lineWidth = width; g.lineCap = "round";
          for (let i = 0; i < count; i++) (twin ? [-twin, twin] : [0]).forEach((o) => { const a = (i / count) * TAU - Math.PI / 2 + o; g.beginPath(); g.moveTo(c + Math.cos(a) * from, c + Math.sin(a) * from); g.lineTo(c + Math.cos(a) * to, c + Math.sin(a) * to); g.stroke(); });
        };
        if (style === "steel") {
          for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; g.fillStyle = dark; g.beginPath(); g.arc(c + Math.cos(a) * R * 0.62, c + Math.sin(a) * R * 0.62, R * 0.11, 0, TAU); g.fill(); }
          disc(g, R * 0.3, edge);
        } else {
          const inner = style === "dish" ? R * 0.62 : R * 0.86;
          disc(g, inner, dark);
          if (style === "six") spokes(6, R * 0.17, 0, inner);
          else if (style === "mesh") { spokes(12, R * 0.09, 0, inner); g.strokeStyle = color; g.lineWidth = R * 0.07; g.beginPath(); g.arc(c, c, inner * 0.55, 0, TAU); g.stroke(); }
          else if (style === "split") spokes(5, R * 0.115, R * 0.12, inner, 0.2);
          else if (style === "dish") spokes(5, R * 0.2, 0, inner);
          else spokes(5, R * 0.24, 0, inner);
          disc(g, R * 0.2, color); disc(g, R * 0.06, dark);
        }
        g.strokeStyle = edge; g.lineWidth = 5; g.beginPath(); g.arc(c, c, R - 2.5, 0, TAU); g.stroke();
      });
      if (!spun) return still;
      return paint(128, 128, (g) => { for (let i = 0; i < 30; i++) { g.save(); g.globalAlpha = 1 / (i + 1); g.translate(c, c); g.rotate((i / 30) * TAU); g.drawImage(still, -c, -c); g.restore(); } });
    }

    function car(look, o) {
      o = o || {};
      const A = DG.art, L = Object.assign({}, A.DEFAULT_LOOK, look || {}), st = A.STYLES[L.body] || A.STYLES.coupe;
      const col = A.safeColor(L.color, A.DEFAULT_LOOK.color), acc = A.safeColor(L.accent, A.DEFAULT_LOOK.accent), wcol = A.safeColor(L.wheel, A.DEFAULT_LOOK.wheel);
      const wide = L.kit === "wide", kit = wide || L.kit === "lip", ghost = !!o.ghost;
      const size = clamp(+L.wheelSize || 17, 15, 20), Rp = 24.2 + (size - 15) * 0.75, R = Rp * K, rimR = (13 + (size - 15) * 1.75) * K;
      const drop = clamp(Number.isFinite(+L.stance) ? +L.stance : 45, 0, 100) * 0.115 * K;
      const archR = Rp + (wide ? 5.5 : 4), archY = 113, hw = 0.9;
      const top = st.top, nose = top[0][0], tail = st.tail || 395, mid = (st.xf + st.xr) / 2;
      const X = (px) => (mid - px) * K - 0.08, Y = (py) => (140 - py) * K;
      const P = (p) => [X(p[0]), Y(p[1])];
      const noseX = X(nose), tailX = X(tail);
      const sideAt = (x) => { const tn = clamp((x - (noseX - 0.6)) / 0.6, 0, 1), tt = clamp((tailX + 0.5 - x) / 0.5, 0, 1); return 1 - 0.13 * tn * tn - 0.08 * tt * tt; };
      const root = new THREE.Group(), body = new THREE.Group(); root.add(body); body.position.y = -drop; scene.add(root);
      const plain = ghost ? M.ghost : std({ color: col, roughness: 0.36, metalness: 0.3 });
      const darkM = ghost ? M.ghost : M.dark;
      let paintM = M.ghost;
      if (!ghost) {
        const belt = st.win[0][1];
        paintM = std({ roughness: 0.34, metalness: 0.3, map: tex(paint(512, 256, (g) => {
          g.scale(512 / 420, 256 / 158); g.fillStyle = col; g.fillRect(0, 0, 420, 158); g.fillStyle = acc;
          if (L.graphic === "stripe") { g.fillRect(0, 97, 420, 7.5); g.fillRect(0, 107, 420, 2.2); }
          else if (L.graphic === "two") g.fillRect(0, 99, 420, 59);
          else if (L.graphic === "slash") [0, 20, 40].forEach((d, i) => { const x = st.doors[0] + 22 + d, w = 13 - i * 3; g.beginPath(); g.moveTo(x + 26, 60); g.lineTo(x + 26 + w, 60); g.lineTo(x + w - 14, 130); g.lineTo(x - 14, 130); g.fill(); });
          else if (L.graphic === "check") for (let r = 0; r < 3; r++) for (let c = 0; c < 9; c++) if ((r + c) % 2 === 0) g.fillRect(tail - 96 + c * 9, 96 + r * 9, 9, 9);
          g.fillStyle = "rgba(0,0,0,.13)"; g.fillRect(0, 114, 420, 44);
          const seam = A.lum(col) < 0.2 ? "rgba(255,255,255,.22)" : "rgba(0,0,0,.3)"; g.strokeStyle = seam; g.lineWidth = 1.1;
          st.doors.forEach((x, i) => { g.beginPath(); g.moveTo(x, belt + 2); g.lineTo(x + (i === 0 ? -3 : 2), 123); g.stroke(); if (i < st.doors.length - 1) { g.fillStyle = seam; g.fillRect(st.doors[i + 1] - 20, belt + 9, 10, 2.6); } });
        })) });
      }
      const wrap = (g) => {                           // paint goes on from the side, like the drawing
        const p = g.getAttribute("position"), uv = new Float32Array(p.count * 2);
        for (let i = 0; i < p.count; i++) { uv[i * 2] = (mid - (p.getX(i) + 0.08) / K) / 420; uv[i * 2 + 1] = 1 - (140 - p.getY(i) / K) / 158; }
        g.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); return g;
      };

      // lower body, with the arches cut out of it
      const lowC = [[nose + 3, 122, 5], top[0], top[1], [top[2][0], top[2][1], 8], [top[5][0], top[5][1], 8]].concat(top.slice(6), [[tail - 6, 122, 5], [tail - 30, 126, 3], [nose + 34, 126, 3]]);
      const archPts = (cx) => { const out = [], a0 = Math.asin(13 / archR); for (let k = 0; k <= 12; k++) { const a = a0 - ((Math.PI + 2 * a0) * k) / 12; out.push([cx + archR * Math.cos(a), archY + archR * Math.sin(a)]); } return out; };
      const extra = {}; extra[lowC.length - 2] = archPts(st.xr).concat(archPts(st.xf));
      mesh(wrap(slab(outline(lowC, extra).map(P), hw, 0.05, (x) => sideAt(x))), paintM, body);
      // cabin, leaning in toward the roof
      const cowl = top[2], rf = top[3], rr = top[4], deck = top[5];
      const yb = Math.min(Y(cowl[1]), Y(deck[1])), yr = Y(Math.min(rf[1], rr[1])), ghw = hw - 0.045;
      const lean = (y) => 1 - (0.2 * (y - yb)) / (yr - yb), zg = (y) => ghw * lean(y);
      mesh(wrap(slab(outline([[cowl[0], cowl[1], 0], rf, rr, [deck[0], deck[1], 0], [deck[0] - 2, deck[1] + 5, 0], [cowl[0] + 2, cowl[1] + 5, 0]]).map(P), ghw, 0.03, (x, y) => lean(y))), paintM, body);

      const glass = new Bag(), trim = new Bag(), paintB = new Bag(), accent = new Bag();
      const run = (pts, inset, lift, bag) => {         // a strip laid over the skin along these points
        const q = pts.map(P);
        for (let i = 0; i < q.length - 1; i++) {
          const a = q[i], b = q[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = (dy / l) * lift, ny = (-dx / l) * lift;
          inset.forEach((w) => {
            const za0 = w[0](a[1]), za1 = w[1](a[1]), zb0 = w[0](b[1]), zb1 = w[1](b[1]);
            bag.quad([a[0] + nx, a[1] + ny, za0], [b[0] + nx, b[1] + ny, zb0], [b[0] + nx, b[1] + ny, zb1], [a[0] + nx, a[1] + ny, za1]);
          });
        }
      };
      const mixP = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const arcF = ease(cowl, rf, rr), arcR = ease(rf, rr, deck);
      const across = [[(y) => -(zg(y) - 0.1), (y) => zg(y) - 0.1]];
      run([mixP(cowl, arcF[0], 0.1)].concat(arcF.slice(0, 3)), across, 0.008, glass);
      run(arcR.slice(2).concat([mixP(arcR[arcR.length - 1], deck, L.body === "pickup" ? 0.75 : 0.88)]), across, 0.008, glass);
      const w = st.win.map((p) => { const q = P(p); return [q[0], q[1], zg(q[1]) + 0.006]; });
      const flip = (p) => [p[0], p[1], -p[2]];
      glass.quad(w[0], w[1], w[2], w[3]).quad(flip(w[3]), flip(w[2]), flip(w[1]), flip(w[0]));
      st.pillar.forEach((px) => {
        const t1 = (px - st.win[1][0]) / (st.win[2][0] - st.win[1][0]), t0 = (px - st.win[0][0]) / (st.win[3][0] - st.win[0][0]);
        const yt = st.win[1][1] + (st.win[2][1] - st.win[1][1]) * t1, yl = st.win[0][1] + (st.win[3][1] - st.win[0][1]) * t0;
        const c = [[px - 2.5, yl], [px - 2.5, yt], [px + 2.5, yt], [px + 2.5, yl]].map((p) => { const q = P(p); return [q[0], q[1], zg(q[1]) + 0.011]; });
        paintB.quad(c[0], c[1], c[2], c[3]).quad(flip(c[3]), flip(c[2]), flip(c[1]), flip(c[0]));
      });
      if (L.graphic === "stripe" && !ghost) {          // the stripes carry on over the top
        const over = outline([[nose + 3, 122, 5]].concat(top.map((p, i) => (i === 2 || i === 5 ? [p[0], p[1], 0] : p)), [[tail - 6, 122, 5]])), from = over.findIndex((p) => p[1] <= top[0][1]);
        const upper = over.slice(Math.max(0, from)).filter((p) => p[1] <= top[top.length - 1][1] + 1);
        run(upper, [[() => 0.08, () => 0.28], [() => -0.28, () => -0.08]], 0.005, accent);
      }
      if (L.body === "pickup") { const yb2 = Y(deck[1]) + 0.006, xa = X(deck[0] + 8), xb = X(tail - 12); trim.quad([xa, yb2, -hw + 0.16], [xb, yb2, -hw + 0.16], [xb, yb2, hw - 0.16], [xa, yb2, hw - 0.16]); }

      // lights
      const n0 = top[0], n1 = top[1], t0 = top[top.length - 2], t1 = top[top.length - 1];
      const hy = n1[1] + 7, hx = n1[0] + ((n0[0] - n1[0]) * (hy - n1[1])) / (n0[1] - n1[1]);
      const ty = t0[1] + 11, txp = t0[0] + ((t1[0] - t0[0]) * clamp((ty - t0[1]) / (t1[1] - t0[1]), 0, 1));
      const zn = hw * sideAt(X(hx)) - 0.06, zt = hw * sideAt(X(txp)) - 0.07;
      const head = new Bag(), tailB = new Bag();
      [-1, 1].forEach((s) => {
        head.box(0.1, 0.09, 0.34, X(hx) - 0.035, Y(hy), s * (zn - 0.17));
        tailB.box(0.1, 0.1, 0.48, X(txp) + 0.035, Y(ty), s * (zt - 0.24));
        trim.geo(new THREE.CylinderGeometry(0.045, 0.045, 0.12, 8), tailX + 0.06, Y(124), s * 0.42, 0, 0, Math.PI / 2);
        paintB.box(0.17, 0.09, 0.13, X(st.mirror[0]), Y(st.mirror[1]), s * (zg(Y(st.mirror[1])) + 0.075));
      });
      trim.box(0.05, 0.13, 1.0, X(nose + 2) - 0.012, Y(111), 0).box(0.05, 0.1, 1.2, tailX + 0.072, Y(116), 0);
      const tailM = ghost ? M.ghost : std({ color: 0x5a0d09, emissive: 0xff2a1a, emissiveIntensity: 0.5, roughness: 0.4 });
      head.mesh(ghost ? M.ghost : M.head, body); tailB.mesh(tailM, body);
      if (!ghost) { const pl = new Bag(); pl.box(0.02, 0.11, 0.38, tailX + 0.012, Y(ty + 14), 0); pl.mesh(M.plate, body); }

      // kit and wing
      if (kit) {
        const y1 = Y(123.5), y2 = Y(127), h = y1 - y2, zf = hw * sideAt(X(nose + 10)) + 0.01, zr = hw * sideAt(X(tail - 10)) + 0.01;
        const fx0 = X(nose - 5), fx1 = X(st.xf - archR - 2), rx0 = X(st.xr + archR + 2), rx1 = X(tail - 3), sx0 = X(st.xf + archR + 1), sx1 = X(st.xr - archR - 1);
        trim.box(fx0 - fx1, h, 2 * zf, (fx0 + fx1) / 2, (y1 + y2) / 2, 0).box(rx0 - rx1, h, 2 * zr, (rx0 + rx1) / 2, (y1 + y2) / 2, 0);
        [-1, 1].forEach((s) => trim.box(sx0 - sx1, 0.055, 0.07, (sx0 + sx1) / 2, Y(127.2), s * (hw - 0.01)));
      }
      if (wide) {
        [st.xf, st.xr].forEach((cx) => {
          const ro = archR + 5.7, ri = archR - 0.6, a0 = Math.asin(12 / ro), pts = [];
          for (let k = 0; k <= 14; k++) { const a = a0 - ((Math.PI + 2 * a0) * k) / 14; pts.push(new THREE.Vector2(X(cx + ro * Math.cos(a)), Y(archY + ro * Math.sin(a)))); }
          for (let k = 14; k >= 0; k--) { const a = a0 - ((Math.PI + 2 * a0) * k) / 14; pts.push(new THREE.Vector2(X(cx + ri * Math.cos(a)), Y(archY + ri * Math.sin(a)))); }
          const fl = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: 0.085, steps: 1, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.016, bevelOffset: -0.016, bevelSegments: 1 });
          paintB.geo(fl, 0, 0, hw - 0.035); paintB.geo(fl, 0, 0, -hw - 0.07);
        });
      }
      const wg = st.wing, bx = st.roofWing ? wg[0] + 4 : wg[0];
      if (L.wing === "duck") {
        if (st.roofWing) paintB.box(0.34, 0.03, 2 * zg(yr) - 0.04, X(wg[0] + 3), Y(wg[1] - 1.5), 0, 0, 0, -0.1);
        else paintB.box(0.4, 0.035, 2 * hw * sideAt(X(wg[0])) - 0.16, X(wg[0] + 2), Y(wg[1] - 3), 0, 0, 0, -0.24);
      }
      else if (L.wing === "gt" || L.wing === "big") {
        const h = (L.wing === "big" ? 25 : 16) * K, wl = (L.wing === "big" ? 42 : 32) * K, span = L.wing === "big" ? 1.86 : 1.7;
        [-0.42, 0.42].forEach((z) => trim.box(0.07, h + 0.02, 0.03, X(bx), Y(wg[1]) + h / 2, z, 0, 0, 0.12));
        trim.box(wl, 0.035, span, X(bx + 3), Y(wg[1]) + h + 0.01, 0, 0, 0, -0.09);
        [-1, 1].forEach((s) => paintB.box(wl * 0.92, 13 * K, 0.025, X(bx + 4), Y(wg[1]) + h + 0.02, (s * span) / 2));
      }
      // the dark floor that shows through the arches
      trim.box(X(st.xf - archR) - X(st.xr + archR), Y(archY - archR + 1) - Y(131), 2 * (hw - 0.27), (X(st.xf - archR) + X(st.xr + archR)) / 2, (Y(archY - archR + 1) + Y(131)) / 2, 0);
      glass.mesh(ghost ? M.ghost : M.glass[clamp(Math.round(+L.tint || 0), 0, 2)], body); trim.mesh(darkM, body); paintB.mesh(plain, body);
      accent.mesh(ghost ? M.ghost : std({ color: acc, roughness: 0.36, metalness: 0.3, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), body);

      // number, on the doors and the roof
      const no = String(L.number || "").slice(0, 3);
      if (no && L.showNumber !== false && !ghost) {
        const nm = flat({ transparent: true, map: tex(paint(128, 96, (g) => {
          g.fillStyle = "#f7f6f1"; g.strokeStyle = "rgba(0,0,0,.5)"; g.lineWidth = 4; rrect(g, 4, 4, 120, 88, 12); g.fill(); g.stroke();
          g.fillStyle = "#14161b"; g.font = "800 italic 74px " + FONT; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(no, 62, 52);
        })) });
        const dx = X((st.doors[0] + st.doors[1]) / 2 + 2), dy = Y(st.win[0][1] + 27), pg = keep(new THREE.PlaneGeometry(0.4, 0.3));
        const a = new THREE.Mesh(pg, nm); a.position.set(dx, dy, hw + 0.006); body.add(a);
        const b = new THREE.Mesh(pg, nm); b.position.set(dx, dy, -hw - 0.006); b.rotation.y = Math.PI; body.add(b);
        if (L.body !== "pickup") { const r = new THREE.Mesh(pg, nm); r.scale.set(1.25, 1.25, 1); r.position.set(X((rf[0] + rr[0]) / 2), yr + 0.007, 0); r.rotation.set(-Math.PI / 2, 0, -Math.PI / 2); body.add(r); }
      }

      // wheels
      const tw = 0.25, poke = hw - 0.14 + (wide ? 0.075 : 0), wheels = [];
      const tireG = keep(new THREE.CylinderGeometry(R, R, tw, 22)); tireG.rotateX(Math.PI / 2);
      const faceG = keep(new THREE.CircleGeometry(rimR, 24));
      const rimS = ghost ? M.ghost : flat({ map: tex(rim(L.wheelStyle, wcol, false)) }), rimB = ghost ? M.ghost : flat({ map: tex(rim(L.wheelStyle, wcol, true)) });
      [[X(st.xf), 1], [X(st.xr), 0]].forEach((ax) => [-1, 1].forEach((s) => {
        const pivot = new THREE.Group(), spin = new THREE.Group(); pivot.position.set(ax[0], R, s * poke); pivot.add(spin); root.add(pivot);
        spin.add(new THREE.Mesh(tireG, ghost ? M.ghost : M.tire));
        const f = new THREE.Mesh(faceG, rimS); f.position.z = s * (tw / 2 + 0.004); if (s < 0) f.rotation.y = Math.PI; spin.add(f);
        wheels.push({ pivot, spin, face: f, front: !!ax[1] });
      }));
      // a soft shadow, pushed away from the sun
      let shadow = null;
      if (!ghost) { shadow = new THREE.Group(); const sp = new THREE.Mesh(keep(new THREE.PlaneGeometry(5.5, 2.9)), M.shadow); sp.rotation.x = -Math.PI / 2; sp.renderOrder = 3; shadow.add(sp); scene.add(shadow); }

      let aF = 0, aR = 0, roll = 0, pitch = 0;
      return {
        /* c is the car from sim.js: x, y, th, steer, u, wheel, om, ax */
        set(c, brake, dt) {
          root.position.set(c.x, 0, c.y); root.rotation.y = -c.th;
          if (shadow) { shadow.position.set(c.x + 0.3, 0.03, c.y + 0.38); shadow.rotation.y = -c.th; }
          const u = c.u || 0, wr = c.wheel != null && u > -0.5 ? c.wheel : u, vf = u / R, vr = wr / R;
          aF += vf * dt; aR += vr * dt;
          for (const wl of wheels) {
            if (wl.front) wl.pivot.rotation.y = -(c.steer || 0);
            wl.spin.rotation.z = -(wl.front ? aF : aR);
            if (!ghost) wl.face.material = Math.abs(wl.front ? vf : vr) > 26 ? rimB : rimS;
          }
          const k = Math.min(1, dt * 8);
          roll += (clamp(-0.0042 * (c.om || 0) * u, -0.065, 0.065) - roll) * k; pitch += (clamp(0.0055 * (c.ax || 0), -0.045, 0.04) - pitch) * k;
          body.rotation.x = roll; body.rotation.z = pitch;
          if (!ghost) tailM.emissiveIntensity = brake ? 3.2 : 0.5;
        },
        show(v) { root.visible = v; if (shadow) shadow.visible = v; },
        remove() { scene.remove(root); if (shadow) scene.remove(shadow); }
      };
    }

    /* ---------- tire smoke and the marks left behind ---------- */
    const SN = 280, sPos = new Float32Array(SN * 3), sDat = new Float32Array(SN * 2);
    const smokeG = keep(new THREE.BufferGeometry());
    smokeG.setAttribute("position", new THREE.BufferAttribute(sPos, 3).setUsage(THREE.DynamicDrawUsage));
    smokeG.setAttribute("dat", new THREE.BufferAttribute(sDat, 2).setUsage(THREE.DynamicDrawUsage));
    const smokeM = keep(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { scale: { value: 500 }, tint: { value: new THREE.Color("#efe6da") } },
      vertexShader: "attribute vec2 dat; uniform float scale; varying float vA;\nvoid main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vA = dat.y; gl_PointSize = min(dat.x * scale / max(0.6, -mv.z), 1000.0); gl_Position = projectionMatrix * mv; }",
      fragmentShader: "uniform vec3 tint; varying float vA;\nvoid main(){\n float d = length(gl_PointCoord - 0.5) * 2.0; float a = vA * smoothstep(1.0, 0.2, d);\n if (a < 0.004) discard;\n gl_FragColor = vec4(tint, a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}"
    }));
    const smoke = new THREE.Points(smokeG, smokeM); smoke.frustumCulled = false; smoke.renderOrder = 20; scene.add(smoke);
    let sn = 0;
    const MN = 1100, mPos = new Float32Array(MN * 12), mIdx = new Uint16Array(MN * 6);
    for (let i = 0; i < MN; i++) mIdx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    const markG = keep(new THREE.BufferGeometry());
    markG.setAttribute("position", new THREE.BufferAttribute(mPos, 3).setUsage(THREE.DynamicDrawUsage)); markG.setIndex(new THREE.BufferAttribute(mIdx, 1)); markG.setDrawRange(0, 0);
    const marksMesh = new THREE.Mesh(markG, flat({ color: 0x0b0b0d, transparent: true, opacity: 0.46, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    marksMesh.frustumCulled = false; marksMesh.renderOrder = 2; scene.add(marksMesh);
    const mk = { len: -1, a: 0, b: 0 };

    function pen() { const p = S.pen; if (p) { camera.position.x = clamp(camera.position.x, -p.x, p.x); camera.position.z = clamp(camera.position.z, -p.z, p.z); } }
    function fov(deg) {
      if (Math.abs(deg - S.fov) < 0.05 && !S.dirty) return;
      S.fov = deg; S.dirty = false;
      const t = Math.tan((deg * Math.PI) / 360);
      camera.fov = (Math.atan((1 + S.lift) * t) * 360) / Math.PI; camera.updateProjectionMatrix();
      smokeM.uniforms.scale.value = (S.H * S.pr) / (2 * t);
    }
    function resize() {
      renderer.setPixelRatio(S.pr); renderer.setSize(S.W, S.H, false);
      camera.setViewOffset(S.W, S.H * (1 + S.lift), 0, S.H * S.lift, S.W, S.H);
      S.dirty = true; fov(S.fov);
    }

    Object.assign(stage, {
      circuit, lot, strip, car,
      size(W, H) {
        S.W = W; S.H = H;
        S.pr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2.6e6 / (W * H)));
        if (S.cap) S.pr = Math.min(S.pr, S.cap);
        resize();
      },
      /* how far the picture is pushed up to clear the thumb pads, as a share of the height */
      lift(v) { if (Math.abs(v - S.lift) > 0.001) { S.lift = v; resize(); } },
      marks(m) {
        const len = m.length;
        if (len === mk.len && (len === 0 || (m[0] === mk.a && m[len - 1] === mk.b))) return;
        mk.len = len; mk.a = m[0]; mk.b = m[len - 1];
        const n = Math.min(MN, len >> 2), from = (len >> 2) - n;
        for (let i = 0; i < n; i++) {
          const a = (from + i) * 4, x1 = m[a], y1 = m[a + 1], x2 = m[a + 2], y2 = m[a + 3], dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy) || 1, nx = (-dy / l) * 0.13, ny = (dx / l) * 0.13, p = i * 12;
          mPos[p] = x1 + nx; mPos[p + 1] = 0.02; mPos[p + 2] = y1 + ny; mPos[p + 3] = x1 - nx; mPos[p + 4] = 0.02; mPos[p + 5] = y1 - ny;
          mPos[p + 6] = x2 - nx; mPos[p + 7] = 0.02; mPos[p + 8] = y2 - ny; mPos[p + 9] = x2 + nx; mPos[p + 10] = 0.02; mPos[p + 11] = y2 + ny;
        }
        markG.getAttribute("position").needsUpdate = true; markG.setDrawRange(0, n * 6);
      },
      smokeStart() { sn = 0; },
      puff(x, h, z, size, alpha) { if (sn >= SN) return; sPos[sn * 3] = x; sPos[sn * 3 + 1] = h; sPos[sn * 3 + 2] = z; sDat[sn * 2] = size; sDat[sn * 2 + 1] = alpha; sn++; },
      smokeEnd() { smokeG.getAttribute("position").needsUpdate = true; smokeG.getAttribute("dat").needsUpdate = true; smokeG.setDrawRange(0, sn); },
      /* behind the car, looking the way it is travelling, so a slide shows as a slide */
      chase(x, z, ang, speed, shake) {
        const k = clamp(speed / 55, 0, 1), port = S.W < S.H, dist = (port ? 8.8 : 6.7) + 1.3 * k, h = (port ? 3.5 : 2.5) + 0.3 * k;
        const cx = Math.cos(ang), cz = Math.sin(ang), j = shake ? shake * 0.3 : 0;
        camera.position.set(x - cx * dist + (Math.random() - 0.5) * j, h + (Math.random() - 0.5) * j, z - cz * dist + (Math.random() - 0.5) * j);
        pen(); camera.lookAt(x + cx * 2.5, 0.95, z + cz * 2.5);
        fov((port ? 72 : 55) + 9 * k);
      },
      /* a slow walk round the car while it waits */
      orbit(x, z, th, t) {
        const a = th + Math.PI * 0.82 + Math.sin(t * 0.22) * 0.7, port = S.W < S.H, d = port ? 8.4 : 6.6;
        camera.position.set(x + Math.cos(a) * d, port ? 2.6 : 2.1, z + Math.sin(a) * d); pen(); camera.lookAt(x, 0.75, z);
        fov(port ? 68 : 50);
      },
      look(px, py, pz, tx, ty, tz, deg) { camera.position.set(px, py, pz); camera.lookAt(tx, ty, tz); fov(deg); },
      portrait() { return S.W < S.H; },
      render() {
        sky.position.copy(camera.position);
        if (backdrop) { backdrop.position.x = camera.position.x; backdrop.position.z = camera.position.z; }
        renderer.render(scene, camera);
        // a phone that cannot keep up gets a softer picture instead of a slower game
        const now = performance.now();
        if (S.last && !api.steady) {
          const ft = Math.min(250, now - S.last);
          S.ema += (ft - S.ema) * 0.1;
          S.slow = S.ema > 27 ? S.slow + ft : 0;
          if (S.slow > 1300 && S.pr > 0.76) { S.cap = Math.max(0.75, S.ema > 50 ? S.pr * 0.6 : S.pr - 0.5); S.pr = S.cap; S.slow = 0; S.ema = 20; resize(); }
          else if (S.slow > 4000 && S.ema > 80) stage.hopeless = true;      // even the softest picture is a slideshow
        }
        S.last = now;
      },
      info() { return { pr: S.pr, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, ms: S.ema }; },
      dispose() {
        scene.remove(smoke); scene.remove(marksMesh);
        junk.forEach((o) => { try { o.dispose(); } catch (e) { /* fine */ } });
        try { renderer.dispose(); renderer.forceContextLoss(); } catch (e) { /* fine */ }
      }
    });
    return stage;
  }

  const api = { load, create, steady: false };
  DG.v3 = api;
})();
