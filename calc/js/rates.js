/* Live exchange rates, with no key and no server of our own.

   Every source is a public endpoint that sends CORS headers, so the browser can
   read it directly. Two kinds are used together:

   LIVE   quotes that move through the day. The first one that answers is used.
   DAILY  one table a day. It is the fallback when no live source answers, and
          otherwise a second opinion on the live quotes: a live quote more than
          20% away from the daily table is not believed (some live sources
          publish nonsense for a few thinly traded currencies), and currencies
          the live source lacks are filled in from it.

   The last good answer is kept in localStorage, so the converter still works
   offline and can say how old its numbers are.

   Everything is normalised to "units of the currency per 1 US dollar". */

const STORE = "moneycalc.rates.v2";
const REF_STORE = "moneycalc.reference.v1";
const TIMEOUT_MS = 9000;
const REF_MAX_AGE = 6 * 3600e3;
const TOLERANCE = 0.2;

/* `every` is how often to ask again while the app is open. FXRatesAPI allows
   about 60 keyless calls per address before it refuses, so it is asked less often. */
const LIVE = [
  {
    id: "coinbase", label: "Coinbase", site: "https://www.coinbase.com/converter", live: true, every: 60e3,
    url: "https://api.coinbase.com/v2/exchange-rates?currency=USD",
    read: (j) => ({ rates: j.data.rates, ts: Date.now() }),
  },
  {
    id: "fxratesapi", label: "FXRatesAPI", site: "https://fxratesapi.com", live: true, every: 180e3,
    url: "https://api.fxratesapi.com/latest?base=USD",
    read: (j) => {
      if (j.success === false) throw new Error("refused");
      return { rates: j.rates, ts: Number(j.timestamp) * 1000 };
    },
  },
];

const DAILY = [
  {
    id: "er-api", label: "ExchangeRate-API", site: "https://www.exchangerate-api.com", live: false, every: 600e3,
    url: "https://open.er-api.com/v6/latest/USD",
    read: (j) => {
      if (j.result !== "success") throw new Error("refused");
      return { rates: j.rates, ts: Number(j.time_last_update_unix) * 1000 };
    },
  },
  {
    /* Publishes a date, not a time: noon UTC stands in, and only the day is shown. */
    id: "frankfurter", label: "Frankfurter (European Central Bank)", site: "https://frankfurter.dev", live: false, every: 600e3, dayOnly: true,
    url: "https://api.frankfurter.dev/v1/latest?base=USD",
    read: (j) => ({ rates: j.rates, ts: Date.parse(j.date + "T12:00:00Z") }),
  },
];

export const sourceOf = (id) => LIVE.concat(DAILY).find((s) => s.id === id) || null;

/* Keep three-letter codes with a usable positive number, and refuse an answer
   that is too thin or whose euro rate is absurd — a broken source must not
   quietly turn into wrong conversions. */
function clean(raw) {
  const rates = {};
  for (const code in raw || {}) {
    const v = Number(raw[code]);
    if (/^[A-Z]{3}$/.test(code) && Number.isFinite(v) && v > 0) rates[code] = v;
  }
  rates.USD = 1;
  if (Object.keys(rates).length < 20 || !(rates.EUR > 0.4 && rates.EUR < 2.5)) throw new Error("implausible");
  return rates;
}

async function fetchJson(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctl.signal, cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/* The first of `sources` that gives a believable table, or null. */
async function firstOf(sources) {
  for (const source of sources) {
    try {
      const { rates, ts } = source.read(await fetchJson(source.url));
      const now = Date.now();
      /* A source that stamps the future must not show as "in 3 minutes". */
      return { rates: clean(rates), ts: ts > 0 ? Math.min(ts, now) : now, fetchedAt: now, source: source.id };
    } catch { /* try the next one */ }
  }
  return null;
}

function read(key) {
  try {
    const s = JSON.parse(localStorage.getItem(key));
    if (s && s.rates && s.rates.USD === 1 && sourceOf(s.source) && s.ts > 0 && s.fetchedAt > 0) return s;
  } catch { /* nothing saved, or storage is off */ }
  return null;
}

function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
}

/* Live quotes checked against, and completed from, the daily table.
   `daily` lists the currencies that ended up with the daily figure. */
export function merge(live, reference) {
  if (!reference) return { ...live, daily: [], dailySource: null };
  const rates = { ...reference.rates };
  const daily = [];
  for (const code in rates) {
    const quote = live.rates[code];
    if (quote > 0 && Math.abs(quote / rates[code] - 1) <= TOLERANCE) rates[code] = quote;
    else daily.push(code);
  }
  for (const code in live.rates) if (!(code in rates)) rates[code] = live.rates[code];
  rates.USD = 1;
  return { ...live, rates, daily: daily.filter((c) => c !== "USD"), dailySource: reference.source };
}

/* onChange runs whenever the snapshot or the loading/failed state changes. */
export function createRates(onChange) {
  let snapshot = read(STORE);
  let reference = read(REF_STORE);
  let loading = false;
  let failed = false;
  let inflight = null;

  async function freshReference() {
    if (reference && Date.now() - reference.fetchedAt < REF_MAX_AGE) return reference;
    const got = await firstOf(DAILY);
    if (!got) return null;
    reference = got;
    write(REF_STORE, reference);
    return reference;
  }

  async function load() {
    const [live, ref] = await Promise.all([firstOf(LIVE), freshReference()]);
    let next = null;
    /* An old saved reference is still a fair sanity check, but not a fair fallback. */
    if (live) next = merge(live, ref || reference);
    else if (ref && (!snapshot || ref.ts > snapshot.ts)) next = { ...ref, daily: [], dailySource: null };
    if (!next) return false;
    snapshot = next;
    write(STORE, snapshot);
    return true;
  }

  function refresh() {
    if (inflight) return inflight;
    loading = true;
    onChange();
    inflight = load().catch(() => false).then((ok) => {
      failed = !ok;
      loading = false;
      inflight = null;
      onChange();
      return ok;
    });
    return inflight;
  }

  return {
    get snapshot() { return snapshot; },
    get loading() { return loading; },
    get failed() { return failed; },
    refresh,
    /* amount in `from` → amount in `to`, or null when either rate is missing. */
    convert(amount, from, to) {
      const r = snapshot && snapshot.rates;
      if (!r || !(r[from] > 0) || !(r[to] > 0)) return null;
      return from === to ? amount : (amount / r[from]) * r[to];
    },
    /* True when this currency is on the daily figure while the rest is live. */
    isDaily(code) {
      return !!snapshot && Array.isArray(snapshot.daily) && snapshot.daily.includes(code);
    },
  };
}
