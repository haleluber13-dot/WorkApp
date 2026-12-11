/* What MoneyCalc knows about a currency beyond its rate: name, flag, symbol,
   decimals, and a first guess at which one the reader uses at home.
   Names and decimals come from the browser (Intl), so nothing here goes stale. */

export const POPULAR = [
  "USD", "EUR", "GBP", "ILS", "JPY", "CHF", "CAD", "AUD", "CNY", "INR",
  "AED", "TRY", "MXN", "BRL", "SEK", "NOK", "PLN", "THB", "SGD", "HKD",
];

/* Withdrawn currencies some sources still publish. */
const RETIRED = new Set([
  "BYR", "CUC", "ESP", "LTL", "LVL", "MRO", "MTL", "SLL", "STD", "VEF", "ZMK", "ZWL",
]);

/* Extra words people search by that the official English name doesn't contain. */
const ALIASES = {
  USD: "usa america american united states",
  EUR: "europe eurozone germany france italy spain netherlands",
  GBP: "uk england britain sterling quid",
  ILS: "israel shekel sheqel nis",
  JPY: "japan",
  CHF: "switzerland",
  CNY: "china renminbi rmb",
  CNH: "china renminbi rmb",
  INR: "india",
  AED: "dubai emirates uae dirham",
  TRY: "turkey turkiye",
  RUB: "russia",
  KRW: "korea",
  BRL: "brazil",
  MXN: "mexico",
  ZAR: "south africa",
  EGP: "egypt",
  JOD: "jordan",
  THB: "thailand",
  PLN: "poland",
  SEK: "sweden",
  NOK: "norway",
  DKK: "denmark",
  XAU: "gold ounce",
  XAG: "silver ounce",
};

/* Currencies whose code doesn't start with their country's two letters. */
const FLAG_REGION = {
  EUR: "EU", ANG: "CW", XCG: "CW", XPF: "PF",
  XAF: "", XOF: "", XCD: "", XDR: "", XAU: "", XAG: "", XPT: "", XPD: "",
};

const names = safe(() => new Intl.DisplayNames(["en"], { type: "currency", fallback: "none" }));
const cache = new Map();

function safe(fn, fallback = null) {
  try { return fn(); } catch { return fallback; }
}

function describe(code) {
  if (cache.has(code)) return cache.get(code);
  const name = (names && safe(() => names.of(code))) || "";
  const parts = safe(() => new Intl.NumberFormat("en", {
    style: "currency", currency: code, currencyDisplay: "narrowSymbol",
  }), null);
  const symbol = parts
    ? (parts.formatToParts(0).find((p) => p.type === "currency") || {}).value || code
    : code;
  const digits = parts ? parts.resolvedOptions().maximumFractionDigits : 2;
  const region = code in FLAG_REGION ? FLAG_REGION[code] : code.slice(0, 2);
  const flag = region
    ? String.fromCodePoint(...[...region].map((ch) => 0x1f1a5 + ch.charCodeAt(0)))
    : "";
  const info = {
    code,
    name: name || code,
    known: !!name && !/\d{4}/.test(name) && !RETIRED.has(code),
    symbol,
    digits,
    flag,
    search: (code + " " + name + " " + (ALIASES[code] || "")).toLowerCase(),
  };
  cache.set(code, info);
  return info;
}

export const nameOf = (code) => describe(code).name;
export const digitsOf = (code) => describe(code).digits;

/* Text for the round badge beside a currency: its flag where the device can
   draw flags (Windows can't), otherwise its symbol or first letters. */
let canDrawFlags;
export function badgeOf(code) {
  const info = describe(code);
  if (canDrawFlags === undefined) canDrawFlags = detectFlags();
  if (info.flag && canDrawFlags) return { text: info.flag, flag: true };
  const text = info.symbol !== code && info.symbol.length <= 3 ? info.symbol : code.slice(0, 2);
  return { text, flag: false };
}

/* A real flag is drawn in colour; the two-letter fallback is plain black. */
function detectFlags() {
  return safe(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 24;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.font = "18px sans-serif";
    ctx.textBaseline = "top";
    ctx.fillText("\u{1f1eb}\u{1f1f7}", 0, 2);
    const px = ctx.getImageData(0, 0, 24, 24).data;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] > 60 && (Math.abs(px[i] - px[i + 1]) > 24 || Math.abs(px[i + 1] - px[i + 2]) > 24)) return true;
    }
    return false;
  }, false);
}

/* Everything the picker offers: currencies the rate source quotes and the
   browser can name, popular ones first, plus whatever is already on the list. */
export function listCurrencies(rates, keep = []) {
  const codes = new Set(keep);
  for (const code of rates ? Object.keys(rates) : POPULAR) {
    if (/^[A-Z]{3}$/.test(code) && describe(code).known) codes.add(code);
  }
  const rank = (c) => { const i = POPULAR.indexOf(c); return i < 0 ? POPULAR.length : i; };
  return [...codes]
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map(describe);
}

export const isPopular = (code) => POPULAR.includes(code);

/* --- a first guess at the reader's home currency ---------------------------
   The time zone says where someone is; the browser language only says how they
   read. So the zone wins, and the language's region is the fallback. */
const ZONE_CURRENCY = {
  "Asia/Jerusalem": "ILS", "Asia/Tel_Aviv": "ILS",
  "Europe/London": "GBP", "Europe/Zurich": "CHF", "Europe/Stockholm": "SEK",
  "Europe/Oslo": "NOK", "Europe/Copenhagen": "DKK", "Europe/Warsaw": "PLN",
  "Europe/Prague": "CZK", "Europe/Budapest": "HUF", "Europe/Bucharest": "RON",
  "Europe/Istanbul": "TRY", "Europe/Moscow": "RUB", "Europe/Kyiv": "UAH", "Europe/Kiev": "UAH",
  "Asia/Tokyo": "JPY", "Asia/Seoul": "KRW", "Asia/Shanghai": "CNY", "Asia/Hong_Kong": "HKD",
  "Asia/Singapore": "SGD", "Asia/Kolkata": "INR", "Asia/Calcutta": "INR", "Asia/Dubai": "AED",
  "Asia/Riyadh": "SAR", "Asia/Bangkok": "THB", "Asia/Jakarta": "IDR", "Asia/Manila": "PHP",
  "Asia/Amman": "JOD", "Africa/Cairo": "EGP", "Africa/Johannesburg": "ZAR", "Africa/Lagos": "NGN",
  "Pacific/Auckland": "NZD", "America/Toronto": "CAD", "America/Vancouver": "CAD",
  "America/Edmonton": "CAD", "America/Winnipeg": "CAD", "America/Halifax": "CAD",
  "America/Mexico_City": "MXN", "America/Sao_Paulo": "BRL", "America/Bogota": "COP",
  "America/Santiago": "CLP", "America/Lima": "PEN",
  "America/New_York": "USD", "America/Chicago": "USD", "America/Denver": "USD",
  "America/Los_Angeles": "USD", "America/Phoenix": "USD", "America/Anchorage": "USD",
  "Pacific/Honolulu": "USD",
};
const ZONE_PREFIX = { "Australia/": "AUD", "America/Argentina/": "ARS" };
const EURO_ZONES = new Set([
  "Amsterdam", "Athens", "Berlin", "Bratislava", "Brussels", "Dublin", "Helsinki", "Lisbon",
  "Ljubljana", "Luxembourg", "Madrid", "Malta", "Paris", "Riga", "Rome", "Sofia", "Tallinn",
  "Vienna", "Vilnius", "Zagreb",
]);
const REGION_CURRENCY = {
  US: "USD", IL: "ILS", GB: "GBP", CA: "CAD", AU: "AUD", NZ: "NZD", JP: "JPY", CN: "CNY",
  IN: "INR", CH: "CHF", SE: "SEK", NO: "NOK", DK: "DKK", PL: "PLN", CZ: "CZK", HU: "HUF",
  RO: "RON", TR: "TRY", RU: "RUB", UA: "UAH", BR: "BRL", MX: "MXN", AR: "ARS", CL: "CLP",
  CO: "COP", ZA: "ZAR", EG: "EGP", AE: "AED", SA: "SAR", KR: "KRW", SG: "SGD", HK: "HKD",
  TH: "THB", ID: "IDR", PH: "PHP", NG: "NGN", JO: "JOD",
  DE: "EUR", FR: "EUR", IT: "EUR", ES: "EUR", NL: "EUR", BE: "EUR", AT: "EUR", PT: "EUR",
  IE: "EUR", FI: "EUR", GR: "EUR",
};

export function guessHomeCurrency(zone, languages) {
  if (zone) {
    if (ZONE_CURRENCY[zone]) return ZONE_CURRENCY[zone];
    for (const prefix in ZONE_PREFIX) if (zone.startsWith(prefix)) return ZONE_PREFIX[prefix];
    if (zone.startsWith("Europe/") && EURO_ZONES.has(zone.slice(7))) return "EUR";
  }
  for (const tag of languages || []) {
    const region = safe(() => new Intl.Locale(tag).maximize().region);
    if (region && REGION_CURRENCY[region]) return REGION_CURRENCY[region];
  }
  return "USD";
}
