/* Engine checks: node calc/tools/test.mjs */
import assert from "node:assert/strict";
import { press, evaluate, repair, toPlain, hasMath, createFormat } from "../js/engine.js";
import { merge } from "../js/rates.js";
import { guessHomeCurrency } from "../js/currencies.js";

const type = (keys, start = { expr: "", fresh: false }) =>
  keys.reduce((s, k) => press(s, k), start);
const keysOf = (text) => text.split(" ");
const typed = (text, start) => type(keysOf(text), start).expr;
const value = (expr) => {
  const r = evaluate(expr);
  return r.ok ? r.value : r.empty ? "empty" : r.error;
};

/* --- typing ------------------------------------------------------------- */
assert.equal(typed("1 2 + 3"), "12+3");
assert.equal(typed("0 0 7"), "7", "no leading zeros");
assert.equal(typed("0 . 0 5"), "0.05");
assert.equal(typed("."), "0.", "a lone dot starts 0.");
assert.equal(typed("1 . 2 . 3"), "1.23", "one dot per number");
assert.equal(typed("5 + * 3"), "5*3", "a new operator replaces the waiting one");
assert.equal(typed("5 * - 3"), "5*-3", "times minus is a negative operand");
assert.equal(typed("5 * - + 3"), "5+3");
assert.equal(typed("- 5"), "-5", "leading minus is a sign");
assert.equal(typed("+ 5"), "0+5");
assert.equal(typed("- +"), "-");
assert.equal(typed("5 . + 2"), "5+2", "trailing dot dropped before an operator");
assert.equal(typed("2 paren 3 + 4 paren"), "2*(3+4)", "smart parenthesis key");
assert.equal(typed("paren paren 1 paren paren"), "((1))");
assert.equal(typed("paren * 5"), "(5", "no binary operator straight after (");
assert.equal(typed("paren - 5"), "(-5");
assert.equal(typed("5 )"), "5", "nothing to close");
assert.equal(typed("5 0 % 2"), "50%*2");
assert.equal(typed("% 5 % %"), "5%");
assert.equal(typed("1 2 3 back back"), "1");
assert.equal(typed("1 2 3 clear"), "");
assert.equal(typed("1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7"), "123456789012345", "15 digits at most");

const result = { expr: "42", fresh: true };
assert.equal(typed("7", result), "7", "a digit after = starts over");
assert.equal(typed("+ 1", result), "42+1", "an operator after = carries on");
assert.equal(typed("back", result), "", "backspace after = clears");
assert.equal(typed("%", result), "42%");
assert.equal(typed("paren 2", result), "42*(2");
assert.equal(type(["+"], result).fresh, false);

/* --- evaluating --------------------------------------------------------- */
assert.equal(value("12*49.90+15"), 613.8);
assert.equal(value("2+3*4"), 14);
assert.equal(value("(2+3)*4"), 20);
assert.equal(value("0.1+0.2"), 0.3, "no binary noise");
assert.equal(value("1.005*100"), 100.5);
assert.equal(value("10/4"), 2.5);
assert.equal(value("5*-3"), -15);
assert.equal(value("-(2+3)"), -5);
assert.equal(value("2-3-4"), -5, "left to right");
assert.equal(value("100/10/2"), 5);
assert.equal(value("1/3"), 0.333333333333);
assert.equal(value("5/0"), "div0");
assert.equal(value(""), "empty");
assert.equal(value("-"), "empty");
assert.ok(Object.is(value("0*-1"), 0), "no negative zero");

assert.equal(value("200+10%"), 220, "percent of the left side when adding");
assert.equal(value("200-10%"), 180);
assert.equal(value("200*10%"), 20);
assert.equal(value("50%"), 0.5);
assert.equal(value("200+(10+5)%"), 230);
assert.equal(value("100+10%+10%"), 121, "compounds left to right");
assert.equal(value("100-10%*2"), 99.8, "a percent inside a product is a plain fraction");

assert.equal(repair("5+"), "5");
assert.equal(repair("5*(3+"), "5*(3)");
assert.equal(repair("5*("), "5");
assert.equal(repair("2*(3+4"), "2*(3+4)");
assert.equal(value("5+"), 5, "half-typed expressions still preview");
assert.equal(value("2*(3+4"), 14);

assert.equal(hasMath("12.5"), false);
assert.equal(hasMath("-12.5"), false);
assert.equal(hasMath("12-5"), true);
assert.equal(hasMath("50%"), true);

/* --- plain strings ------------------------------------------------------ */
assert.equal(toPlain(613.8), "613.8");
assert.equal(toPlain(-0.5), "-0.5");
assert.equal(toPlain(0), "0");
assert.equal(toPlain(1e-7), "0.0000001");
assert.equal(toPlain(1.5e15), "1500000000000000");
assert.equal(toPlain(0.1 + 0.2), "0.3");
assert.equal(toPlain(1 / 3), "0.333333333333");
assert.equal(value(toPlain(123456.789)), 123456.789, "round-trips through the parser");

/* --- formatting --------------------------------------------------------- */
const en = createFormat("en-US");
assert.equal(en.decimal, ".");
assert.equal(en.expression("1234567.50*-3+(2"), "1,234,567.50 × −3 + (2");
assert.equal(en.expression("12."), "12.");
assert.equal(en.expression("-5"), "−5");
assert.equal(en.expression("50%*2"), "50% × 2");
assert.equal(en.result(613.8), "613.8");
assert.equal(en.result(1234567.891), "1,234,567.891");
assert.equal(en.result(1 / 3), "0.3333333333");
assert.equal(en.result(-2.5), "−2.5");
assert.equal(en.result(1.5e21), "1.5e21");
assert.equal(en.money(2015.018, 2), "2,015.02");
assert.equal(en.money(98965.4, 0), "98,965");
assert.equal(en.money(0.5, 2), "0.50");
assert.equal(en.money(0.05, 2), "0.05");
assert.equal(en.money(0.0000618, 2), "0.000062");
assert.equal(en.money(0.5, 0), "0.5");
assert.equal(en.money(0, 2), "0.00");
assert.equal(en.money(-0.001, 2), "−0.001");
assert.equal(en.rate(3.32770064), "3.3277");
assert.equal(en.rate(161.67349), "161.673");
assert.equal(en.rate(1627.5303), "1,627.53");
assert.equal(en.rate(0.00618554), "0.0061855");

const de = createFormat("de-DE");
assert.equal(de.decimal, ",");
assert.equal(de.expression("1234567.50+2"), "1.234.567,50 + 2");
assert.equal(de.money(2015.018, 2), "2.015,02");

const ar = createFormat("ar-EG");
assert.match(ar.money(1234.5, 2), /^[0-9.,٫٬\s]+$/, "Latin digits whatever the locale");

assert.equal(createFormat("not a locale").money(1234.5, 2), "1,234.50", "bad locale falls back");

/* --- live quotes checked against the daily table ---------------------------- */
const live = { source: "coinbase", ts: 2, fetchedAt: 2, rates: { USD: 1, EUR: 0.93, ILS: 3.33, ERN: 393, SVC: 8.75 } };
const daily = { source: "er-api", ts: 1, fetchedAt: 1, rates: { USD: 1, EUR: 0.92, ILS: 3.28, ERN: 15, CNH: 6.67 } };
const merged = merge(live, daily);
assert.equal(merged.rates.EUR, 0.93, "a live quote near the daily one is used");
assert.equal(merged.rates.ILS, 3.33);
assert.equal(merged.rates.ERN, 15, "a live quote far from the daily one is not believed");
assert.equal(merged.rates.CNH, 6.67, "a currency the live source lacks comes from the daily table");
assert.equal(merged.rates.SVC, 8.75, "a currency only the live source has is kept");
assert.deepEqual(merged.daily.sort(), ["CNH", "ERN"]);
assert.equal(merged.dailySource, "er-api");
assert.equal(merged.source, "coinbase");
assert.equal(merged.rates.USD, 1);
assert.deepEqual(merge(live, null).daily, [], "no daily table: live quotes as they are");
assert.equal(merge(live, null).rates.ERN, 393);

/* --- first guess at the home currency --------------------------------------- */
assert.equal(guessHomeCurrency("Asia/Jerusalem", ["en-US"]), "ILS", "where you are beats how you read");
assert.equal(guessHomeCurrency("Europe/Paris", ["en-US"]), "EUR");
assert.equal(guessHomeCurrency("Australia/Sydney", ["en"]), "AUD");
assert.equal(guessHomeCurrency("America/Chicago", ["en-GB"]), "USD");
assert.equal(guessHomeCurrency("Atlantic/Reykjavik", ["he-IL"]), "ILS", "unknown zone: the language's region");
assert.equal(guessHomeCurrency("Etc/UTC", ["ja"]), "JPY");
assert.equal(guessHomeCurrency("", []), "USD");

console.log("all checks passed");
