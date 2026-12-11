/* Drift Garage — what each screen looks like. Pure functions: state in, HTML out.
   Everything a person typed goes through esc() before it joins markup. */
(function () {
  "use strict";
  const DG = window.DG, esc = DG.esc, A = DG.art;

  const PATHS = {
    back: '<path d="M15 5l-7 7 7 7"/>',
    more: '<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>',
    star: '<path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    garage: '<path d="M3 10.5L12 4l9 6.5V20H3z"/><path d="M7 20v-6h10v6M7 17h10"/>',
    compare: '<path d="M8 4v16M16 4v16M4 8h4M4 14h4M16 10h4M16 16h4"/>',
    settings: '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/>',
    up: '<path d="M6 14l6-6 6 6"/>', down: '<path d="M6 10l6 6 6-6"/>',
    chev: '<path d="M9 5l7 7-7 7"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    drive: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2"/><path d="M12 14v6.5M10.2 11.2L3.8 9.4M13.8 11.2l6.4-1.8"/>'
  };
  const icon = (n, cls) => `<svg class="ic ${cls || ""}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[n]}</svg>`;

  const PAINTS = ["#f3f3ef", "#b9bec6", "#14161b", "#1f2a44", "#1d6fd6", "#35b6c9", "#2e8b6f", "#9acb3c", "#f2c230", "#f08a1c", "#e4572e", "#c9221c", "#e83e8c", "#7b3fd1"];
  const WHEEL_PAINTS = ["#f1f0ea", "#b9bec6", "#1c1e22", "#8a6a2f", "#f2c230", "#c9221c", "#1d6fd6", "#e83e8c"];

  const plural = (n, one, many) => n + " " + (n === 1 ? one : many || one + "s");
  const stars = (n) => "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n);

  function plate(car, cls) {
    const no = String(car.look.number || car.number || "").slice(0, 3);
    return `<div class="plate ${cls || ""}">${no ? `<span class="plate__no" aria-hidden="true">${esc(no)}</span>` : ""}${A.side(car.look, { label: "Drawing of " + car.name })}</div>`;
  }
  function specList(car, withRatio) {
    const items = [];
    if (car.power) items.push(["Power", Number(car.power).toLocaleString("en-US"), "hp"]);
    if (car.torque) items.push(["Torque", Number(car.torque).toLocaleString("en-US"), "Nm"]);
    if (car.weight) items.push(["Weight", Number(car.weight).toLocaleString("en-US"), "kg"]);
    if (withRatio && car.power && car.weight) items.push(["Per tonne", Math.round(car.power / (car.weight / 1000)).toLocaleString("en-US"), "hp"]);
    if (!items.length) return "";
    return `<dl class="specs">${items.map((i) => `<div><dt>${i[0]}</dt><dd>${i[1]}<i>${i[2]}</i></dd></div>`).join("")}</dl>`;
  }

  /* ---------- top bar and bottom tabs ---------- */
  function appbar(route) {
    if (route.view === "play") return "";
    if (route.view === "car" || route.view === "tune") {
      const car = DG.car(route.id);
      const backTo = route.view === "tune" && car ? car.name : "Garage";
      const fav = route.view === "car" && car
        ? `<button class="iconbtn ${car.fav ? "is-on" : ""}" data-act="fav" data-id="${esc(car.id)}" aria-pressed="${car.fav}" aria-label="Favorite">${icon("star")}</button>` : "";
      return `<button class="backbtn" data-act="back">${icon("back")}<span>${esc(backTo)}</span></button><span class="grow"></span>${fav}` +
        `<button class="iconbtn" data-act="${route.view === "car" ? "car-menu" : "tune-menu"}" aria-label="More actions">${icon("more")}</button>`;
    }
    if (route.pushed) return `<button class="backbtn" data-act="back">${icon("back")}<span>Back</span></button><span class="grow"></span>`;
    return `<span class="brand"><b>Drift</b> Garage</span><span class="grow"></span><claude-share></claude-share>`;
  }
  function tabs(route) {
    if (route.view === "car" || route.view === "tune" || route.view === "play" || route.pushed) return "";
    const t = (v, label, ic) => `<button class="tab ${route.view === v ? "is-on" : ""}" data-act="nav" data-view="${v}" ${route.view === v ? 'aria-current="page"' : ""}>${icon(ic)}<span>${label}</span></button>`;
    return t("garage", "Garage", "garage") + t("drive", "Drive", "drive") + t("compare", "Compare", "compare") + t("settings", "Settings", "settings");
  }

  /* ---------- garage ---------- */
  function visibleCars(route) {
    const q = (route.q || "").trim().toLowerCase();
    const fo = route.folder || "all";
    let cars = DG.state.cars.filter((c) => {
      if (fo === "fav" && !c.fav) return false;
      if (fo !== "all" && fo !== "fav" && c.folder !== fo) return false;
      if (q && (c.name + " " + c.base + " " + c.number + " " + c.drive).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    const sort = route.sort || "recent";
    if (sort === "name") cars.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === "power") cars.sort((a, b) => (+b.power || 0) - (+a.power || 0));
    else cars.sort((a, b) => (b.fav - a.fav) || (b.updated - a.updated));
    return cars;
  }
  function garageCards(route) {
    const cars = visibleCars(route);
    if (!DG.state.cars.length) {
      return `<div class="empty"><h2>Your garage is empty</h2><p>Add your first car, then give it parts, paint and a tune sheet.</p><button class="btn btn--primary" data-act="new-car">${icon("plus")}New car</button></div>`;
    }
    if (!cars.length) return `<div class="empty"><p>No cars match. Clear the search or pick another group.</p></div>`;
    return cars.map((c) => {
      const used = c.tunes.find((t) => t.inUse);
      const tot = DG.totals(c);
      return `<article class="car">
        <button class="car__open" data-act="open-car" data-id="${esc(c.id)}">
          ${plate(c)}
          <span class="car__info">
            <span class="car__name">${esc(c.name)}${c.example ? ' <span class="pill">Example</span>' : ""}</span>
            <span class="car__base">${esc([c.base, c.drive].filter(Boolean).join(" · ") || "No details yet")}</span>
            ${specList(c)}
            <span class="car__foot"><span>${used ? "Running <b>" + esc(used.name) + "</b>" : plural(c.tunes.length, "tune")}</span>${tot.planned ? `<span>${esc(DG.money(tot.planned))} to buy</span>` : ""}</span>
          </span>
        </button>
        <button class="iconbtn car__fav ${c.fav ? "is-on" : ""}" data-act="fav" data-id="${esc(c.id)}" aria-pressed="${c.fav}" aria-label="Favorite ${esc(c.name)}">${icon("star")}</button>
      </article>`;
    }).join("");
  }
  function garage(route) {
    const s = DG.state;
    const tunes = s.cars.reduce((n, c) => n + c.tunes.length, 0);
    const planned = s.cars.reduce((n, c) => n + DG.totals(c).planned, 0);
    const fo = route.folder || "all";
    const chip = (id, label, n) => `<button class="chip ${fo === id ? "is-on" : ""}" data-act="folder" data-id="${esc(id)}" aria-pressed="${fo === id}">${esc(label)}${n == null ? "" : ` <i>${n}</i>`}</button>`;
    const examples = s.cars.filter((c) => c.example);
    return `<div class="page">
      <header class="pagehead">
        <h1 class="display">Garage</h1>
        <p class="sub">${plural(s.cars.length, "car")} · ${plural(tunes, "tune")}${planned ? " · " + esc(DG.money(planned)) + " of parts still to buy" : ""}</p>
      </header>
      ${examples.length ? `<div class="note"><p><b>${esc(examples.map((c) => c.name).join(" and "))}</b> ${examples.length > 1 ? "are examples" : "is an example"} with made-up numbers, here to show how things look.</p><button class="btn btn--small" data-act="remove-examples">Remove examples</button></div>` : ""}
      <div class="chips" role="group" aria-label="Groups">
        ${chip("all", "All", s.cars.length)}${chip("fav", "Favorites", s.cars.filter((c) => c.fav).length)}
        ${s.folders.map((f) => chip(f.id, f.name, s.cars.filter((c) => c.folder === f.id).length)).join("")}
        <button class="chip chip--add" data-act="folder-new">${icon("plus")}Group</button>
        ${fo !== "all" && fo !== "fav" ? `<button class="chip chip--add" data-act="folder-edit" data-id="${esc(fo)}">${icon("edit")}Rename</button>` : ""}
      </div>
      ${s.cars.length > 3 ? `<div class="toolrow">
        <input class="input" type="search" id="garage-search" placeholder="Find a car" value="${esc(route.q || "")}" data-on="search" autocomplete="off" aria-label="Find a car">
        <select class="input input--select" id="garage-sort" data-on="sort" aria-label="Sort cars">
          ${[["recent", "Recent first"], ["name", "Name"], ["power", "Most power"]].map((o) => `<option value="${o[0]}" ${(route.sort || "recent") === o[0] ? "selected" : ""}>${o[1]}</option>`).join("")}
        </select></div>` : ""}
      <div class="cars" id="cars">${garageCards(route)}</div>
      ${s.cars.length ? `<div class="dock"><button class="btn btn--primary btn--big" data-act="new-car">${icon("plus")}New car</button></div>` : ""}
    </div>`;
  }

  /* ---------- one car ---------- */
  function tuneQuick(t) {
    return DG.fields().filter((f) => f.axle).slice(0, 2).map((f) => {
      const a = DG.val(t, f, "f"), b = DG.val(t, f, "r");
      return `<span><i>${esc(f.name)}</i>${esc(DG.fmt(f, a))} / ${esc(DG.fmt(f, b))}${f.unit ? " " + esc(f.unit) : ""}</span>`;
    }).join("");
  }
  function carTunes(car) {
    if (!car.tunes.length) {
      return `<div class="empty"><h2>No tunes yet</h2><p>A tune is one full set of settings: pressures, camber, gearing and the rest. Keep one for every track or mood.</p><button class="btn btn--primary" data-act="new-tune">${icon("plus")}New tune</button></div>`;
    }
    return `<div class="list">${car.tunes.map((t) => `
      <button class="row tune" data-act="open-tune" data-id="${esc(t.id)}">
        <span class="row__main"><span class="row__title">${esc(t.name)}${t.inUse ? ' <span class="pill pill--on">In use</span>' : ""}</span>
          <span class="row__sub">${esc(t.track || "Any track")}${t.rating ? ` · <span class="stars" aria-label="${t.rating} of 5">${stars(t.rating)}</span>` : ""}</span>
          <span class="tune__nums">${tuneQuick(t)}</span></span>
        ${icon("chev", "row__chev")}
      </button>`).join("")}</div>
      <div class="dock"><button class="btn btn--primary btn--big" data-act="new-tune">${icon("plus")}New tune</button></div>`;
  }
  function carParts(car) {
    const tot = DG.totals(car);
    const used = new Set();
    const row = (p, group, slot) => p
      ? `<button class="row part" data-act="edit-part" data-id="${esc(p.id)}">
          <span class="row__main"><span class="row__over">${esc(p.slot || "Part")}</span><span class="row__title">${esc(p.name || "Unnamed part")}${p.stage ? ` <span class="pill">${esc(p.stage)}</span>` : ""}</span>${p.note ? `<span class="row__sub">${esc(p.note)}</span>` : ""}</span>
          <span class="part__end">${p.cost ? `<span class="num">${esc(DG.money(p.cost))}</span>` : ""}<span class="pill ${p.owned ? "pill--on" : "pill--plan"}">${p.owned ? "Fitted" : "To buy"}</span></span>
        </button>`
      : `<button class="row part part--empty" data-act="edit-part" data-group="${esc(group)}" data-slot="${esc(slot)}">
          <span class="row__main"><span class="row__over">${esc(slot)}</span><span class="row__title">Stock</span></span>${icon("plus", "row__chev")}
        </button>`;
    let html = `<div class="money"><div><span>Fitted</span><b class="num">${esc(DG.money(tot.owned))}</b><i>${plural(tot.nOwned, "part")}</i></div><div><span>Still to buy</span><b class="num">${esc(DG.money(tot.planned))}</b><i>${plural(tot.nPlanned, "part")}</i></div></div>`;
    DG.state.slots.forEach((g) => {
      const rows = [];
      g.items.forEach((slot) => {
        const mine = car.parts.filter((p) => p.group === g.group && p.slot === slot);
        mine.forEach((p) => { used.add(p.id); rows.push(row(p)); });
        if (!mine.length) rows.push(row(null, g.group, slot));
      });
      car.parts.filter((p) => p.group === g.group && !used.has(p.id)).forEach((p) => { used.add(p.id); rows.push(row(p)); });
      html += `<section class="group"><h3 class="label">${esc(g.group)}</h3><div class="list">${rows.join("")}</div></section>`;
    });
    const rest = car.parts.filter((p) => !used.has(p.id));
    if (rest.length) html += `<section class="group"><h3 class="label">Other</h3><div class="list">${rest.map((p) => row(p)).join("")}</div></section>`;
    return html + `<div class="dock"><button class="btn btn--primary btn--big" data-act="edit-part" data-group="" data-slot="">${icon("plus")}Add a part</button></div>`;
  }
  function swatches(key, list, current) {
    const cur = A.safeColor(current, "");
    return `<div class="swatches">${list.map((c) => `<button class="swatch ${cur === c ? "is-on" : ""}" style="--c:${c}" data-act="look" data-k="${key}" data-v="${c}" aria-label="Color ${c}" aria-pressed="${cur === c}"></button>`).join("")}
      <label class="swatch swatch--pick ${list.indexOf(cur) < 0 ? "is-on" : ""}" style="--c:${cur || "#888888"}"><input type="color" id="pick-${key}" value="${cur || "#888888"}" data-on="look-color" data-k="${key}" aria-label="Pick any color"><span>Any</span></label></div>`;
  }
  function options(key, map, current) {
    return `<div class="opts">${Object.keys(map).map((k) => `<button class="chip ${String(current) === k ? "is-on" : ""}" data-act="look" data-k="${key}" data-v="${esc(k)}" aria-pressed="${String(current) === k}">${esc(map[k])}</button>`).join("")}</div>`;
  }
  function carLook(car) {
    const L = car.look;
    const photo = DG.photo.get(car.id);
    return `<div class="booth">
      <section class="group"><h3 class="label">Body</h3>
        <div class="bodies">${Object.keys(A.STYLES).map((k) => `<button class="bodybtn ${L.body === k ? "is-on" : ""}" data-act="look" data-k="body" data-v="${k}" aria-pressed="${L.body === k}">${A.side({ body: k, color: "#8e97a6", wheel: "#d9dce1", stance: 40 }, { label: A.STYLES[k].label })}<span>${A.STYLES[k].label}</span></button>`).join("")}</div>
      </section>
      <section class="group"><h3 class="label">Paint</h3>${swatches("color", PAINTS, L.color)}</section>
      <section class="group"><h3 class="label">Graphics</h3>${options("graphic", A.GRAPHICS, L.graphic)}
        ${L.graphic !== "none" ? swatches("accent", PAINTS, L.accent) : ""}</section>
      <section class="group"><h3 class="label">Wheels</h3>${options("wheelStyle", A.WHEELS, L.wheelStyle)}${swatches("wheel", WHEEL_PAINTS, L.wheel)}
        <label class="slider"><span>Size <b id="lk-wheelSize">${esc(L.wheelSize)}″</b></span><input type="range" id="range-wheelSize" min="15" max="20" step="1" value="${esc(L.wheelSize)}" data-on="look-range" data-k="wheelSize"></label></section>
      <section class="group"><h3 class="label">Stance</h3>
        <label class="slider"><span>Ride height <b id="lk-stance">${stanceWord(L.stance)}</b></span><input type="range" id="range-stance" min="0" max="100" step="5" value="${esc(L.stance)}" data-on="look-range" data-k="stance"></label></section>
      <section class="group"><h3 class="label">Aero</h3>${options("wing", A.WINGS, L.wing)}${options("kit", A.KITS, L.kit)}</section>
      <section class="group"><h3 class="label">Glass</h3>${options("tint", { 0: "Clear", 1: "Smoked", 2: "Blacked out" }, L.tint)}</section>
      <section class="group"><h3 class="label">Door number</h3>
        <div class="toolrow"><input class="input input--no" id="look-number" inputmode="numeric" maxlength="3" value="${esc(L.number || "")}" placeholder="86" data-on="look-number" aria-label="Door number">
        ${options("showNumber", { true: "On the door", false: "Hidden" }, String(L.showNumber !== false))}</div></section>
      <section class="group"><h3 class="label">Screenshot from the game</h3>
        ${photo ? `<button class="shot" data-act="photo-view" aria-label="Open screenshot"><img src="${esc(photo.data)}" alt="Screenshot of ${esc(car.name)}"></button>` : `<p class="hint">Keep a picture of the real thing next to your notes.</p>`}
        <div class="btnrow"><label class="btn">${icon("camera")}${photo ? "Replace" : "Add screenshot"}<input type="file" id="photo-file" accept="image/*" data-on="photo-file" hidden></label>
        ${photo ? `<button class="btn btn--quiet" data-act="photo-del">Remove</button>` : ""}</div></section>
    </div>`;
  }
  function stanceWord(v) { v = +v; return v >= 85 ? "Slammed" : v >= 60 ? "Low" : v >= 30 ? "Lowered" : "Stock"; }
  function carLog(car) {
    if (!car.log.length) return `<div class="empty"><h2>Nothing logged</h2><p>Write down what you changed and how the run went. Next time you will know why a number is what it is.</p><button class="btn btn--primary" data-act="log-edit">${icon("plus")}Add an entry</button></div>`;
    return `<div class="list">${car.log.slice().reverse().map((l) => `
      <button class="row" data-act="log-edit" data-id="${esc(l.id)}">
        <span class="row__main"><span class="row__over">${esc([l.date, l.track].filter(Boolean).join(" · ") || "Entry")}</span>
        <span class="row__title">${esc(l.result || "Run")}</span>
        ${l.tune ? `<span class="row__sub">Tune: ${esc(l.tune)}</span>` : ""}${l.note ? `<span class="row__sub">${esc(l.note)}</span>` : ""}</span>${icon("chev", "row__chev")}
      </button>`).join("")}</div>
      <div class="dock"><button class="btn btn--primary btn--big" data-act="log-edit">${icon("plus")}Add an entry</button></div>`;
  }
  function car(route) {
    const c = DG.car(route.id);
    if (!c) return `<div class="page"><div class="empty"><h2>That car is gone</h2><button class="btn" data-act="back">Back to the garage</button></div></div>`;
    const tab = route.tab || "tunes";
    const seg = (id, label, n) => `<button class="seg__b ${tab === id ? "is-on" : ""}" role="tab" aria-selected="${tab === id}" data-act="car-tab" data-tab="${id}">${label}${n ? ` <i>${n}</i>` : ""}</button>`;
    const body = tab === "parts" ? carParts(c) : tab === "look" ? carLook(c) : tab === "log" ? carLog(c) : carTunes(c);
    return `<div class="page page--car ${tab === "look" ? "is-booth" : ""}">
      <div class="hero" id="hero">${plate(c, "plate--hero")}</div>
      <header class="carhead">
        <div><h1 class="display">${esc(c.name)}</h1>
          <p class="sub">${esc([c.base, c.drive].filter(Boolean).join(" · ") || "Add the base car and specs")}${c.example ? ' <span class="pill">Example</span>' : ""}</p></div>
        <span class="carhead__acts"><button class="btn btn--small" data-act="edit-car">${icon("edit")}Details</button><button class="btn btn--small btn--primary" data-act="drive-this">${icon("drive")}Drive</button></span>
      </header>
      ${specList(c, true)}
      ${c.notes ? `<p class="carnotes">${esc(c.notes)}</p>` : ""}
      <div class="seg" role="tablist">${seg("tunes", "Tunes", c.tunes.length)}${seg("parts", "Parts", c.parts.length)}${seg("look", "Look")}${seg("log", "Log", c.log.length)}</div>
      ${body}
    </div>`;
  }

  /* ---------- one tune ---------- */
  function stanceCard(t) {
    const cam = DG.field("camber"), h = DG.field("height");
    if (!cam || cam.on === false || !cam.axle) return "";
    const ht = (side) => {
      if (!h || h.on === false) return 0.5;
      const v = +DG.val(t, h, side), span = (+h.max - +h.min) || 1;
      return Number.isFinite(v) ? (v - +h.min) / span : 0.5;
    };
    const one = (side, label) => `<div class="stance__axle"><div id="axle-${side}">${A.axle(DG.val(t, cam, side), ht(side), label + " axle")}</div><p>${label} <b class="num" id="axle-${side}-v">${esc(DG.fmt(cam, DG.val(t, cam, side)))}°</b></p></div>`;
    return `<div class="stance">${one("f", "Front")}${one("r", "Rear")}<p class="stance__note">Seen from behind. Lean is drawn at twice the real angle.</p></div>`;
  }
  function gearLadder(t) {
    const fin = DG.field("final");
    const gears = DG.fields().filter((f) => /^gear\d$/.test(f.id));
    if (gears.length < 2) return "";
    const fd = fin && fin.on !== false ? +DG.val(t, fin) || 1 : 1;
    const rows = gears.map((g) => ({ g, v: +DG.val(t, g) })).filter((x) => Number.isFinite(x.v) && x.v > 0);
    if (rows.length < 2) return "";
    const max = Math.max.apply(null, rows.map((r) => r.v * fd));
    return `<div class="ladder" aria-label="Overall ratio in each gear"><p class="hint">Overall ratio in each gear${fd !== 1 ? " (gear × final drive)" : ""}. Longer bar, shorter gear.</p>${rows.map((r) => `<div class="ladder__row"><span>${esc(r.g.name.replace(/ gear$/i, ""))}</span><span class="ladder__bar"><i style="width:${((r.v * fd) / max * 100).toFixed(1)}%"></i></span><span class="num">${(r.v * fd).toFixed(2)}</span></div>`).join("")}</div>`;
  }
  function tuneSheet(t) {
    return DG.state.template.map((sec) => {
      const fs = sec.fields.filter((f) => f.on !== false);
      if (!fs.length) return "";
      return `<section class="group"><h3 class="label">${esc(sec.name)}</h3><div class="setup">${fs.map((f) => `
        <div class="srow"><span class="srow__name">${esc(f.name)}${f.unit ? ` <i>${esc(f.unit)}</i>` : ""}</span>
        ${f.axle ? `<span class="srow__v"><i>F</i>${esc(DG.fmt(f, DG.val(t, f, "f")))}</span><span class="srow__v"><i>R</i>${esc(DG.fmt(f, DG.val(t, f, "r")))}</span>`
          : `<span class="srow__v srow__v--one">${esc(DG.fmt(f, DG.val(t, f)))}</span>`}</div>`).join("")}</div>
        ${sec.fields.some((f) => /^gear\d$/.test(f.id)) ? gearLadder(t) : ""}</section>`;
    }).join("");
  }
  function adjLine(f, t, side) {
    const v = DG.val(t, f, side);
    const val = Number.isFinite(+v) && v !== "" && v != null ? +v : (side === "r" && f.defR != null ? f.defR : f.def);
    const key = f.id + "-" + (side || "x");
    const who = (side === "f" ? "front " : side === "r" ? "rear " : "") + f.name.toLowerCase();
    return `<div class="adj__line">${side ? `<span class="adj__side">${side === "f" ? "Front" : "Rear"}</span>` : ""}
      <button class="step" data-act="step" data-f="${esc(f.id)}" data-side="${side || ""}" data-d="-1" aria-label="Lower ${esc(who)}">−</button>
      <input class="adj__num num" id="n-${esc(key)}" inputmode="${+f.min < 0 ? "text" : "decimal"}" autocomplete="off" value="${esc((+val).toFixed(DG.decimals(f.step)))}" data-on="num" data-f="${esc(f.id)}" data-side="${side || ""}" aria-label="${esc(who)}">
      <button class="step" data-act="step" data-f="${esc(f.id)}" data-side="${side || ""}" data-d="1" aria-label="Raise ${esc(who)}">+</button>
      <input class="adj__range" type="range" id="r-${esc(key)}" min="${esc(f.min)}" max="${esc(f.max)}" step="${esc(f.step)}" value="${esc(val)}" data-on="range" data-f="${esc(f.id)}" data-side="${side || ""}" aria-label="${esc(who)} slider" tabindex="-1">
    </div>`;
  }
  function tuneAdjust(t) {
    return DG.state.template.map((sec) => {
      const fs = sec.fields.filter((f) => f.on !== false);
      if (!fs.length) return "";
      return `<section class="group"><h3 class="label">${esc(sec.name)}</h3><div class="setup">${fs.map((f) => `
        <div class="adj"><div class="adj__name">${esc(f.name)}${f.unit ? ` <i>${esc(f.unit)}</i>` : ""}<span class="adj__range-note">${esc(DG.fmt(f, f.min))} to ${esc(DG.fmt(f, f.max))}</span></div>
        ${f.axle ? adjLine(f, t, "f") + adjLine(f, t, "r") : adjLine(f, t, "")}</div>`).join("")}</div></section>`;
    }).join("");
  }
  function tune(route) {
    const c = DG.car(route.id), t = DG.tune(c, route.tune);
    if (!c || !t) return `<div class="page"><div class="empty"><h2>That tune is gone</h2><button class="btn" data-act="back">Back</button></div></div>`;
    const mode = route.mode || "sheet";
    return `<div class="page page--tune">
      <header class="pagehead">
        <p class="over">${esc(c.name)}</p>
        <h1 class="display">${esc(t.name)}</h1>
        <p class="sub">${esc(t.track || "Any track")}</p>
        <div class="tunebar">
          <div class="rate" role="group" aria-label="Rating">${[1, 2, 3, 4, 5].map((n) => `<button class="rate__b ${t.rating >= n ? "is-on" : ""}" data-act="rate" data-n="${n}" aria-label="${n} of 5" aria-pressed="${t.rating === n}">${icon("star")}</button>`).join("")}</div>
          <button class="chip ${t.inUse ? "is-on" : ""}" data-act="tune-use" aria-pressed="${!!t.inUse}">${t.inUse ? "In use on this car" : "Mark as in use"}</button>
          <button class="btn btn--small" data-act="tune-edit">${icon("edit")}Name</button>
        </div>
      </header>
      <div class="seg" role="tablist">
        <button class="seg__b ${mode === "sheet" ? "is-on" : ""}" role="tab" aria-selected="${mode === "sheet"}" data-act="tune-mode" data-mode="sheet">Sheet</button>
        <button class="seg__b ${mode === "adjust" ? "is-on" : ""}" role="tab" aria-selected="${mode === "adjust"}" data-act="tune-mode" data-mode="adjust">Adjust</button>
      </div>
      ${stanceCard(t)}
      ${mode === "adjust" ? tuneAdjust(t) : tuneSheet(t)}
      <section class="group"><h3 class="label">Notes</h3>
        <textarea class="input input--area" id="tune-notes" rows="3" placeholder="How does it drive? What would you change?" data-on="tune-notes">${esc(t.notes || "")}</textarea></section>
      ${mode === "sheet" ? `<div class="dock"><button class="btn btn--primary btn--big" data-act="tune-mode" data-mode="adjust">Adjust this tune</button></div>` : `<div class="dock"><button class="btn btn--primary btn--big" data-act="tune-mode" data-mode="sheet">Done</button></div>`}
    </div>`;
  }

  /* ---------- compare ---------- */
  function allTunes() {
    const out = [];
    DG.state.cars.forEach((c) => c.tunes.forEach((t) => out.push({ key: c.id + "|" + t.id, car: c, tune: t })));
    return out;
  }
  function compare(route) {
    const all = allTunes();
    if (all.length < 2) return `<div class="page"><header class="pagehead"><h1 class="display">Compare</h1></header><div class="empty"><h2>Two tunes needed</h2><p>Once you have two tunes, on one car or on different cars, put them side by side here to see exactly which numbers differ.</p></div></div>`;
    const a = all.find((x) => x.key === route.a) || all[0];
    const b = all.find((x) => x.key === route.b) || all.find((x) => x !== a);
    const select = (k, cur) => `<select class="input input--select" id="cmp-${k}" data-on="cmp" data-k="${k}" aria-label="Tune ${k.toUpperCase()}">${all.map((x) => `<option value="${esc(x.key)}" ${cur.key === x.key ? "selected" : ""}>${esc(x.car.name + " · " + x.tune.name)}</option>`).join("")}</select>`;
    let same = 0, rows = "";
    DG.state.template.forEach((sec) => {
      let secRows = "";
      sec.fields.filter((f) => f.on !== false).forEach((f) => {
        (f.axle ? ["f", "r"] : [""]).forEach((side) => {
          const ra = DG.val(a.tune, f, side), rb = DG.val(b.tune, f, side);
          const va = ra == null || ra === "" ? NaN : +ra, vb = rb == null || rb === "" ? NaN : +rb;
          const both = Number.isFinite(va) && Number.isFinite(vb);
          const d = both ? +(vb - va).toFixed(DG.decimals(f.step)) : null;
          const differs = both ? d !== 0 : Number.isFinite(va) !== Number.isFinite(vb);
          if (!differs) { same++; if (route.diff) return; }
          secRows += `<tr class="${differs ? "is-diff" : ""}"><th scope="row">${esc(f.name)}${side ? ` <i>${side === "f" ? "front" : "rear"}</i>` : ""}</th>
            <td class="num">${esc(DG.fmt(f, va))}</td><td class="num">${esc(DG.fmt(f, vb))}</td>
            <td class="num cmp__d">${d ? (d > 0 ? "+" : "−") + esc(DG.fmt(f, Math.abs(d))) : ""}</td></tr>`;
        });
      });
      if (secRows) rows += `<tr class="cmp__sec"><th colspan="4" scope="colgroup">${esc(sec.name)}</th></tr>` + secRows;
    });
    return `<div class="page">
      <header class="pagehead"><h1 class="display">Compare</h1><p class="sub">Put two tunes side by side. The last column is B minus A.</p></header>
      <div class="pick"><label><span class="tag tag--a">A</span>${select("a", a)}</label><label><span class="tag tag--b">B</span>${select("b", b)}</label></div>
      <label class="check"><input type="checkbox" id="cmp-diff" data-on="cmp-diff" ${route.diff ? "checked" : ""}> Only show what differs <span class="hint">(${plural(same, "setting")} the same)</span></label>
      <div class="tablewrap"><table class="cmp"><thead><tr><th scope="col">Setting</th><th scope="col" class="num">A</th><th scope="col" class="num">B</th><th scope="col" class="num">Change</th></tr></thead><tbody>${rows || `<tr><td colspan="4">These two tunes are identical.</td></tr>`}</tbody></table></div>
    </div>`;
  }

  /* ---------- settings ---------- */
  function fieldLine(f) {
    return `${esc(DG.fmt(f, f.min))} to ${esc(DG.fmt(f, f.max))}${f.unit ? " " + esc(f.unit) : ""}, steps of ${esc(f.step)}${f.axle ? " · front and rear" : ""}`;
  }
  function settings() {
    const s = DG.state, cloud = DG.cloud ? DG.cloud.status() : { mode: "device" };
    const where = cloud.mode === "account" ? "Saved on this device and in your Claude account, so it follows you to other devices."
      : cloud.mode === "connecting" ? "Saved on this device. Checking for your Claude account…"
      : cloud.mode === "error" ? "Saved on this device. " + esc(cloud.message || "Your Claude account could not be reached just now.")
      : DG.diskOk() ? "Saved on this device, in this browser. Clearing the browser's site data erases it, so keep a backup."
      : "This browser is not letting the app save. Your changes last only until you close the page. Save a backup before you leave.";
    return `<div class="page">
      <header class="pagehead"><h1 class="display">Settings</h1></header>

      <section class="panel"><h2 class="panel__h">Tune sheet</h2>
        <p class="hint">Make the sheet match your game's tuning screen: switch off what the game does not have, rename or re-range the rest, and add anything missing. Hidden settings keep their numbers.</p>
        ${s.template.map((sec, si) => `<div class="tpl"><div class="tpl__head"><h3 class="label">${esc(sec.name)}</h3>
            <button class="iconbtn iconbtn--s" data-act="sec-edit" data-sec="${esc(sec.id)}" aria-label="Rename ${esc(sec.name)}">${icon("edit")}</button></div>
          <div class="list">${sec.fields.map((f, i) => `<div class="row row--field ${f.on === false ? "is-off" : ""}">
              <label class="switch"><input type="checkbox" id="on-${esc(f.id)}" ${f.on !== false ? "checked" : ""} data-on="fld-on" data-sec="${esc(sec.id)}" data-f="${esc(f.id)}" aria-label="Show ${esc(f.name)}"><span></span></label>
              <button class="row__main row__main--btn" data-act="fld-edit" data-sec="${esc(sec.id)}" data-f="${esc(f.id)}"><span class="row__title">${esc(f.name)}</span><span class="row__sub">${fieldLine(f)}</span></button>
              <span class="updown"><button class="iconbtn iconbtn--s" data-act="fld-move" data-sec="${esc(sec.id)}" data-f="${esc(f.id)}" data-d="-1" ${i === 0 ? "disabled" : ""} aria-label="Move ${esc(f.name)} up">${icon("up")}</button>
              <button class="iconbtn iconbtn--s" data-act="fld-move" data-sec="${esc(sec.id)}" data-f="${esc(f.id)}" data-d="1" ${i === sec.fields.length - 1 ? "disabled" : ""} aria-label="Move ${esc(f.name)} down">${icon("down")}</button></span>
            </div>`).join("")}</div>
          <button class="btn btn--small btn--quiet" data-act="fld-edit" data-sec="${esc(sec.id)}">${icon("plus")}Add a setting to ${esc(sec.name)}</button></div>`).join("")}
        <div class="btnrow"><button class="btn" data-act="sec-edit">${icon("plus")}New section</button><button class="btn btn--quiet" data-act="tpl-reset">Back to the starting sheet</button></div>
      </section>

      <section class="panel"><h2 class="panel__h">Parts list</h2>
        <p class="hint">The slots every car starts with. Tap a slot to remove it.</p>
        ${s.slots.map((g, gi) => `<div class="tpl"><div class="tpl__head"><h3 class="label">${esc(g.group)}</h3>
            <button class="iconbtn iconbtn--s" data-act="group-edit" data-i="${gi}" aria-label="Rename or remove ${esc(g.group)}">${icon("edit")}</button></div>
          <div class="opts">${g.items.map((it, ii) => `<button class="chip chip--x" data-act="slot-del" data-i="${gi}" data-j="${ii}" aria-label="Remove ${esc(it)}">${esc(it)} <i>×</i></button>`).join("")}
            <button class="chip chip--add" data-act="slot-add" data-i="${gi}">${icon("plus")}Slot</button></div></div>`).join("")}
        <div class="btnrow"><button class="btn" data-act="group-edit">${icon("plus")}New group</button></div>
      </section>

      <section class="panel"><h2 class="panel__h">Money</h2>
        <label class="fieldrow"><span>Name of the game's currency</span><input class="input" id="set-currency" value="${esc(s.settings.currency || "")}" maxlength="8" placeholder="CR" data-on="currency"></label>
      </section>

      <section class="panel"><h2 class="panel__h">Backup and sharing</h2>
        <p class="hint" id="where">${where}</p>
        <div class="btnrow"><button class="btn" data-act="backup-file">Save a backup file</button><button class="btn" data-act="backup-copy">Copy backup as text</button></div>
        <div class="btnrow"><label class="btn">Restore from a file<input type="file" id="restore-file" accept=".json,.txt,application/json,text/plain" data-on="restore-file" hidden></label><button class="btn" data-act="restore-paste">Paste a backup</button></div>
        <div class="btnrow"><button class="btn" data-act="code-paste">Add a car from a friend's code</button></div>
      </section>

      <section class="panel panel--quiet"><h2 class="panel__h">About</h2>
        <p class="hint">Drift Garage is a free notebook for planning cars and tunes. It is not made by, or connected to, any game or its publisher. It cannot read or change a game: nothing here unlocks cars, parts or currency. You copy your numbers into the game yourself.</p>
      </section>
    </div>`;
  }

  /* A tune as plain text, for pasting into a chat. */
  function tuneText(car, t) {
    const lines = [car.name + " — " + t.name + (t.track ? " (" + t.track + ")" : "")];
    DG.state.template.forEach((sec) => {
      const fs = sec.fields.filter((f) => f.on !== false);
      if (!fs.length) return;
      lines.push("", sec.name.toUpperCase());
      fs.forEach((f) => {
        const u = f.unit ? " " + f.unit : "";
        lines.push(f.axle ? `${f.name}: F ${DG.fmt(f, DG.val(t, f, "f"))} / R ${DG.fmt(f, DG.val(t, f, "r"))}${u}` : `${f.name}: ${DG.fmt(f, DG.val(t, f))}${u}`);
      });
    });
    if (t.notes) lines.push("", "Notes: " + t.notes);
    return lines.join("\n");
  }

  /* ---------- drive: pick a car, a place and an event ---------- */
  function driveChoice() {
    const cars = DG.state.cars, p = DG.game.prefs();
    const car = DG.car(p.car) || cars.find((c) => c.fav) || cars[0] || null;
    const tune = car ? (p.tunes[car.id] === "none" ? null : DG.tune(car, p.tunes[car.id]) || car.tunes.find((t) => t.inUse) || car.tunes[0] || null) : null;
    return { p, car, tune };
  }
  function drive(route) {
    const cars = DG.state.cars;
    if (!cars.length) return `<div class="page"><h1 class="display">Drive</h1><div class="empty"><h2>No car to drive yet</h2><p>Build one in the garage, then bring it here.</p><button class="btn btn--primary" data-act="nav" data-view="garage">Go to the garage</button></div></div>`;
    const { p, car, tune } = driveChoice();
    const G = DG.game, S = DG.sim.setup(car, tune), fig = DG.sim.figures(S), best = car.best || {};
    const T = DG.tracks.DEFS, trackName = T[p.track].name, diffName = G.DIFF[p.diff].name;
    const perTonne = S.hp / (S.mass / 1000);
    const feel = S.drive === "RWD"
      ? (perTonne > 260 ? "Enough power to slide on the throttle. Steer in, stay on the gas, and ease the steering to hold the angle." : "Not much power to break the rear tires loose. Flick it in with the e-brake to start a slide.")
      : S.drive === "AWD" ? "All four wheels pull, so it grips hard and fires out of corners. Slides are short and need the e-brake."
      : "The front wheels pull it straight. Quick and tidy, and the e-brake swings the tail round.";
    const guessed = [!car.power && "300 hp", !car.weight && "1,250 kg", !car.drive && "rear-wheel drive"].filter(Boolean);
    const b = (key, kind) => {
      const r = best[key]; if (!r) return "";
      return `<span class="row__best num">${kind === "time" ? G.fmtTime(r.v) : kind === "race" ? G.ordinal(r.pos) + " · " + G.fmtTime(r.t) : kind === "drag" ? r.v.toFixed(2) + " s" : G.fmtInt(r.v)}</span>`;
    };
    const ev = (mode, title, sub, bestHtml) => `<button class="row row--event" data-act="drive-go" data-mode="${mode}"><span class="row__main"><span class="row__title">${title}</span><span class="row__sub">${sub}</span></span>${bestHtml || ""}${icon("chev", "row__chev")}</button>`;
    return `<div class="page page--drive">
      <h1 class="display">Drive</h1>
      <div class="chips" role="group" aria-label="Car to drive">${cars.map((c) => `<button class="chip ${c.id === car.id ? "is-on" : ""}" data-act="drive-car" data-id="${esc(c.id)}" aria-pressed="${c.id === car.id}">${esc(c.name)}</button>`).join("")}</div>
      <div class="hero">${plate(car, "plate--drive")}</div>
      <dl class="specs">
        <div><dt>0–100</dt><dd>${fig.t100 ? fig.t100.toFixed(1) : "–"}<i>s</i></dd></div>
        <div><dt>Top speed</dt><dd>${Math.round(fig.top)}<i>km/h</i></dd></div>
        <div><dt>Per tonne</dt><dd>${Math.round(perTonne)}<i>hp</i></dd></div>
        <div><dt>Drive</dt><dd>${esc(S.drive)}</dd></div>
      </dl>
      <p class="hint">${feel}${guessed.length ? ` This car's details are missing some specs, so it drives as ${guessed.join(", ")}.` : ""}</p>
      <label class="field"><span>Tune to drive on</span>
        <select class="input input--select" data-on="drive-tune" id="drive-tune">${car.tunes.map((t) => `<option value="${esc(t.id)}" ${tune && tune.id === t.id ? "selected" : ""}>${esc(t.name)}${t.track ? " · " + esc(t.track) : ""}</option>`).join("")}<option value="none" ${tune ? "" : "selected"}>No tune (middle-of-the-road settings)</option></select>
        <small>Pressure, camber, toe, ride height, springs, steering lock, caster, brake bias, diff, gearing, boost and rev limit all change how it drives here.</small></label>

      <section class="panel">
        <h2 class="panel__h">Events</h2>
        <div class="pick"><span class="pick__l" id="pick-track">Circuit</span><div class="opts" role="group" aria-labelledby="pick-track">${DG.tracks.CIRCUITS.map((id) => `<button class="chip ${p.track === id ? "is-on" : ""}" data-act="drive-track" data-id="${id}" aria-pressed="${p.track === id}">${esc(T[id].name)}</button>`).join("")}</div></div>
        <p class="hint">${esc(T[p.track].blurb)}</p>
        <div class="pick"><span class="pick__l" id="pick-diff">Rivals</span><div class="opts" role="group" aria-labelledby="pick-diff">${Object.keys(G.DIFF).map((id) => `<button class="chip ${p.diff === id ? "is-on" : ""}" data-act="drive-diff" data-id="${id}" aria-pressed="${p.diff === id}">${G.DIFF[id].name}</button>`).join("")}</div></div>
        <div class="list">
          ${ev("free", "Free drift", "The Lot · 90 seconds, link slides for a multiplier", b("free"))}
          ${ev("drift", "Drift run", esc(trackName) + " · two scored laps, zones count double", b("drift:" + p.track))}
          ${ev("race", "Circuit race", esc(trackName) + " · three laps against three " + diffName.toLowerCase() + " rivals", b("race:" + p.track + ":" + p.diff, "race"))}
          ${ev("time", "Time attack", esc(trackName) + " · three laps against your own ghost", b("time:" + p.track, "time"))}
          ${ev("drag", "Drag race", "The Strip · 400 m, reaction and shift timing, " + diffName.toLowerCase() + " rival", b("drag", "drag"))}
        </div>
        <div class="pick"><span class="pick__l" id="pick-view">View</span><div class="opts" role="group" aria-labelledby="pick-view">${[["3d", "3D chase"], ["top", "Top-down"]].map((v) => `<button class="chip ${p.view === v[0] ? "is-on" : ""}" data-act="drive-view" data-id="${v[0]}" aria-pressed="${p.view === v[0]}">${v[1]}</button>`).join("")}</div></div>
        <p class="hint">${p.view === "3d" ? "From behind the car, in 3D. Turn the phone sideways for a wider view. If 3D cannot run on this device the top-down view is used." : "From above, the lighter option for an older phone. The drag race is seen from the side."}</p>
        <div class="row row--plain"><label class="row__main" for="drive-sound"><span class="row__title">Sound</span><span class="row__sub">Engine and tire noise while you drive</span></label><label class="switch"><input type="checkbox" id="drive-sound" data-on="drive-sound" ${p.sound ? "checked" : ""}><span></span></label></div>
      </section>
      <section class="panel panel--quiet"><p class="hint">Driving here is Drift Garage's own game. The handling comes from this app's model of your car and tune, so a setup that feels right here is not a prediction of how it will behave in the game you play. Records are kept per car.</p></section>
    </div>`;
  }
  function play() { return `<div class="play" id="play"></div>`; }

  DG.views = { appbar, tabs, garage, garageCards, car, tune, compare, settings, drive, play };
  DG.ui = { icon, plate, stanceWord, tuneText, allTunes, PAINTS, driveChoice };
})();
