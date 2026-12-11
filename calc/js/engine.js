/* MoneyCalc engine: typing rules, expression evaluation and number formatting.
   Pure functions with no DOM and no eval, so tools/test.mjs can run them in Node.

   An expression is a plain ASCII string — digits, ".", "+", "-", "*", "/",
   "(", ")", "%" — and press() only ever produces well-formed prefixes of one. */

const MAX_LEN = 64;
const MAX_DIGITS = 15;
const SIGNIFICANT = 12;

const isDigit = (c) => c >= "0" && c <= "9";
const isOp = (c) => c === "+" || c === "-" || c === "*" || c === "/";
const endsValue = (c) => isDigit(c) || c === ")" || c === "%";
const lastNumber = (s) => /[\d.]*$/.exec(s)[0];
const depth = (s) => {
  let n = 0;
  for (const c of s) n += c === "(" ? 1 : c === ")" ? -1 : 0;
  return n;
};

/* Apply one key to { expr, fresh }. `fresh` means expr holds a finished result:
   a digit then starts over, while an operator carries on from it.
   Keys: "0"–"9", ".", "+", "-", "*", "/", "%", "(", ")", "paren", "back", "clear". */
export function press(state, key) {
  let { expr, fresh } = state;
  const same = { expr, fresh };
  const done = (next) => (next.length > MAX_LEN ? same : { expr: next, fresh: false });

  if (key === "clear") return { expr: "", fresh: false };
  if (key === "back") return { expr: fresh ? "" : expr.slice(0, -1), fresh: false };

  if (isDigit(key) || key === ".") {
    if (fresh) expr = "";
    const num = lastNumber(expr);
    if (key === ".") {
      if (num.includes(".")) return done(expr);
      if (num === "") expr += (endsValue(expr.slice(-1)) ? "*" : "") + "0";
      return done(expr + ".");
    }
    if (num === "" && endsValue(expr.slice(-1))) expr += "*";
    if (num === "0") expr = expr.slice(0, -1);
    else if (num.replace(".", "").length >= MAX_DIGITS) return done(expr);
    return done(expr + key);
  }

  if (isOp(key)) {
    expr = expr.replace(/\.$/, "");
    if (expr === "") return done(key === "-" ? "-" : "0" + key);
    const body = expr.replace(/[+\-*/]+$/, "");
    if (body !== expr) {
      /* An operator is already waiting: replace it, except that "×−" and "÷−"
         are kept so a negative operand can be typed. */
      const tail = expr.slice(body.length);
      if (body === "" || body.endsWith("(")) return done(body + (key === "-" ? "-" : tail));
      if (key === "-" && (tail === "*" || tail === "/")) return done(expr + "-");
      return done(body + key);
    }
    if (expr.endsWith("(")) return key === "-" ? done(expr + "-") : same;
    return done(expr + key);
  }

  if (key === "%") {
    const t = expr.replace(/\.$/, "");
    const last = t.slice(-1);
    return isDigit(last) || last === ")" ? done(t + "%") : same;
  }

  if (key === "paren" || key === "(" || key === ")") {
    const t = expr.replace(/\.$/, "");
    const last = t.slice(-1);
    if (key !== "(" && depth(t) > 0 && endsValue(last)) return done(t + ")");
    if (key === ")") return same;
    return done(t + (endsValue(last) ? "*" : "") + "(");
  }

  return same;
}

/* Make a half-typed expression evaluable: drop a dangling operator, "(" or "."
   and close whatever parentheses are still open. */
export function repair(expr) {
  const s = expr.replace(/[+\-*/(.]+$/, "");
  return s + ")".repeat(Math.max(0, depth(s)));
}

/* True when there is something to work out, not just a (possibly negative) number. */
export const hasMath = (expr) => /[+*/%(]|.-/.test(expr);

/* Evaluate with the percent rule people expect from a pocket calculator:
   200 + 10% = 220, 200 − 10% = 180, 200 × 10% = 20, 50% = 0.5.
   Returns { ok: true, value } or { ok: false, empty | error }. */
export function evaluate(expr) {
  const src = repair(expr);
  if (src === "") return { ok: false, empty: true };
  const tokens = src.match(/\d+\.?\d*|[+\-*/()%]/g) || [];
  if (tokens.join("") !== src) return { ok: false, error: "syntax" };
  let i = 0;

  const fail = (code) => { throw new Error(code); };

  function primary() {
    const t = tokens[i++];
    if (t === "(") {
      const v = sum();
      if (tokens[i++] !== ")") fail("syntax");
      return v;
    }
    if (t === undefined || !isDigit(t[0])) fail("syntax");
    return Number(t);
  }

  /* raw keeps the number in front of "%" so sum() can take it as a share of
     its left-hand side. */
  function unary() {
    if (tokens[i] === "-") {
      i++;
      const u = unary();
      return { v: -u.v, pct: u.pct, raw: -u.raw };
    }
    let v = primary();
    let pct = false;
    const raw = v;
    while (tokens[i] === "%") { i++; pct = true; v /= 100; }
    return { v, pct, raw };
  }

  function product() {
    let { v, pct, raw } = unary();
    while (tokens[i] === "*" || tokens[i] === "/") {
      const op = tokens[i++];
      const r = unary().v;
      if (op === "/" && r === 0) fail("div0");
      v = op === "*" ? v * r : v / r;
      pct = false;
    }
    return { v, pct, raw };
  }

  function sum() {
    let v = product().v;
    while (tokens[i] === "+" || tokens[i] === "-") {
      const op = tokens[i++];
      const r = product();
      const add = r.pct ? (v * r.raw) / 100 : r.v;
      v = op === "+" ? v + add : v - add;
    }
    return v;
  }

  try {
    const v = sum();
    if (i < tokens.length) fail("syntax");
    if (!Number.isFinite(v)) fail("range");
    return { ok: true, value: Number(v.toPrecision(SIGNIFICANT)) + 0 };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/* A number as a plain decimal string the expression can hold: no exponent,
   no binary noise (0.1 + 0.2 gives "0.3"). */
export function toPlain(n) {
  if (!Number.isFinite(n)) return "";
  if (n === 0) return "0";
  const [mantissa, exponent] = Math.abs(n).toExponential(SIGNIFICANT - 1).split("e");
  const digits = mantissa.replace(".", "").replace(/0+$/, "") || "0";
  const point = Number(exponent) + 1;
  let s;
  if (point <= 0) s = "0." + "0".repeat(-point) + digits;
  else if (point >= digits.length) s = digits + "0".repeat(point - digits.length);
  else s = digits.slice(0, point) + "." + digits.slice(point);
  return (n < 0 ? "-" : "") + s;
}

const SYMBOL = { "+": "+", "-": "−", "*": "×", "/": "÷" };

/* Formatting in the reader's own separators (1,234.5 or 1.234,5 or 1 234,5),
   always with Latin digits so the display matches the keypad. */
export function createFormat(locale) {
  const base = { numberingSystem: "latn" };
  let loc = locale;
  try { new Intl.NumberFormat(loc, base); } catch { loc = "en-US"; }

  const cache = new Map();
  const nf = (min, max) => {
    const k = min + ":" + max;
    if (!cache.has(k)) {
      cache.set(k, new Intl.NumberFormat(loc, { ...base, minimumFractionDigits: min, maximumFractionDigits: max }));
    }
    return cache.get(k);
  };
  const decimal = (nf(1, 1).formatToParts(1.5).find((p) => p.type === "decimal") || {}).value || ".";
  const sign = (s) => s.replace(/^[-−]/, "−");

  function fixed(n, min, max) {
    if (Number(n.toFixed(max)) === 0) n = 0;
    return sign(nf(min, max).format(n));
  }

  /* A number exactly as typed — "12." and "12.50" keep their dot and zeros. */
  function typed(raw) {
    const dot = raw.indexOf(".");
    const whole = dot < 0 ? raw : raw.slice(0, dot);
    let out;
    try { out = nf(0, 0).format(BigInt(whole || "0")); } catch { out = whole; }
    return dot < 0 ? out : out + decimal + raw.slice(dot + 1);
  }

  function expression(expr) {
    const tokens = expr.match(/\d+\.?\d*|[+\-*/()%]/g) || [];
    let out = "";
    let prev = "";
    for (const t of tokens) {
      if (isDigit(t[0])) out += typed(t);
      else if (t === "-" && (prev === "" || prev === "(" || isOp(prev))) out += "−";
      else if (isOp(t)) out += " " + SYMBOL[t] + " ";
      else out += t;
      prev = t;
    }
    return out;
  }

  /* A calculation result: up to 12 significant digits, exponent form beyond that. */
  function result(n) {
    const a = Math.abs(n);
    if (a !== 0 && (a >= 1e15 || a < 1e-9)) {
      return sign(n.toExponential(6).replace(/\.?0+e/, "e").replace("e+", "e").replace(".", decimal));
    }
    const whole = a < 1 ? 1 : Math.floor(Math.log10(a)) + 1;
    return fixed(n, 0, Math.max(0, Math.min(10, SIGNIFICANT - whole)));
  }

  /* An amount of money: the currency's own decimals (2 for USD, 0 for JPY),
     plus enough extra to keep two meaningful digits of a tiny amount. */
  function money(n, digits) {
    const a = Math.abs(n);
    let max = digits;
    if (a > 0 && a < 1) max = Math.max(digits, Math.min(8, Math.ceil(-Math.log10(a)) + 1));
    return fixed(n, digits, max);
  }

  /* An exchange rate: about five meaningful digits whatever its size. */
  function rate(n) {
    const a = Math.abs(n);
    if (a >= 1000) return fixed(n, 2, 2);
    if (a >= 100) return fixed(n, 2, 3);
    if (a >= 1) return fixed(n, 2, 4);
    if (a === 0) return fixed(0, 2, 2);
    return fixed(n, 2, Math.min(10, Math.ceil(-Math.log10(a)) + 4));
  }

  return { decimal, typed, expression, result, money, rate };
}
