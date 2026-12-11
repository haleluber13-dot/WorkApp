# 🧮 MoneyCalc — calculator with live currency exchange

A calculator and a currency exchanger sharing one keypad. Type any sum — `12 × 49.90 + 15`,
`200 + 17%` — and see the answer in every currency on your list at once, at live rates.

Open it at `/calc/` (installable as an app; works offline once loaded).

## What's inside

- **Exchange** — a list of currencies, each showing the amount on the display converted
  into it, plus the unit rate (`1 USD = 3.2947 ILS`). Tap a row's amount to type in that
  currency instead; tap its flag to change or remove it; add up to ten. The first list is
  a guess from your time zone (US dollar, your home currency, euro).
- **Calculator** — `+ − × ÷`, brackets, and the percent rule of a pocket calculator
  (`200 + 10% = 220`, `200 × 10% = 20`). The answer previews as you type. Finished sums
  go on a history tape; tap one to reuse its answer.
- **One keypad for both** — on a phone the two are tabs, and the Calculator tab still
  shows the conversion in one line. From 900px wide they sit side by side.
- **A real keyboard works too** — digits, operators, `Enter` for `=`, `Backspace`,
  `Esc` to clear, `x` for ×, and `,` or `.` for the decimal point.
- Numbers use the reader's own separators (`1,234.5`, `1.234,5`, `1 234,5`). Light and
  dark follow the device. Tap the big number to copy it.

## Where the rates come from

No key and no server: the browser reads public endpoints that send CORS headers.

| Source | Kind | Role |
|---|---|---|
| Coinbase `v2/exchange-rates` | moves through the day | first choice, asked every minute |
| FXRatesAPI `latest` | moves through the day | used if Coinbase doesn't answer, asked every 3 minutes (it allows about 60 keyless calls per address) |
| ExchangeRate-API `open.er-api.com` | once a day | fallback, and a cross-check on the live quotes |
| Frankfurter (European Central Bank) | once a day | last resort, about 30 currencies |

The daily table is fetched at most every six hours and used as a second opinion: a live
quote more than 20% away from it is not believed and the daily figure is shown instead,
marked `daily rate`. That matters for a handful of thinly traded currencies — on the day
this was written the live source quoted the Eritrean nakfa at 26 times its official rate.
Currencies the live source doesn't carry are filled in the same way.

The pill at the top says what you are looking at: **Live** with the time of the quote,
**Daily rate**, **Not updating**, or **Offline** with the time of the rates the device
last saved. These are mid-market rates — the midpoint between buying and selling — so a
bank, card or exchange counter will give a little less.

## Files

```
index.html          the page
styles.css          phone-first layout, light and dark
js/engine.js        typing rules, expression parser (no eval), number formatting
js/rates.js         the rate sources, cross-check, offline copy
js/currencies.js    names, flags, decimals, home-currency guess
js/app.js           the screen
sw.js               offline app shell — bump CACHE when app files change
tools/test.mjs      checks for the engine and the rate cross-check
```

```bash
node calc/tools/test.mjs     # run the checks
python3 -m http.server 8099  # from the repo root, then open http://localhost:8099/calc/
```
