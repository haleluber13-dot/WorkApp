# Drift Garage

A free notebook for planning cars and tunes for a drifting game, with a small
driving game of its own for the cars you build. It runs in the browser, installs
to a phone's home screen, and works with no signal.

It is a planner, not a mod. It does not read or change any game, and nothing in
it unlocks cars, parts or currency. You copy your numbers into the game yourself.
It is not made by, or connected to, any game or its publisher.

## What it does

- **Garage** — every car as a card with its drawing, door number, power, weight
  and the tune it is running. Favorites, your own groups, search and sort.
- **Tunes** — as many setups per car as you like. Each is a sheet of settings
  with big numbers that are quick to read back while you type them into the game.
  *Adjust* gives every setting a slider, a stepper and a box to type in. The
  camber drawing leans the wheels as you change it; the gear chart shows how the
  ratios are spaced.
- **Parts** — a slot for each part of the car, with the price and whether it is
  fitted or still to buy. The totals show what a build has cost and what is left.
- **Look** — a paint booth: six body styles, paint, graphics, wheels, ride height,
  wings, body kits, glass tint and a door number. One screenshot of the real car
  can be kept beside it.
- **Log** — what you changed and how the run went.
- **Compare** — any two tunes side by side with the difference in each setting.
- **Drive** — take any car out on the tune you pick. Seen from above, with thumb
  controls on a phone and the arrow keys or WASD on a keyboard.
  - *Free drift*: 90 seconds in an open lot; link slides for a multiplier, pass
    close to a pillar for double.
  - *Drift run*: two scored laps of a circuit; the orange zones count double.
  - *Circuit race*: three laps against three rivals matched to your car, at
    three levels.
  - *Time attack*: three laps alone, with your best lap as a ghost.
  - *Drag race*: 400 m from the side; reaction to the green and shift timing.

  Three circuits (Kettle Loop, Sawtooth, Long Haul), The Lot and The Strip.
  Best results are kept per car and a result can be added to the car's log.
- **Settings** — rename, re-range, hide or add tune settings so the sheet matches
  the game's own tuning screen. Edit the parts slots and the currency name.
- **Backup and sharing** — save or paste a backup of the whole garage; copy one
  car as a code that a friend can paste into their own Drift Garage.

## Where the data lives

On the device, in the browser's local storage (`driftgarage.v1`, plus one
`driftgarage.photo.<car>` entry per screenshot, `driftgarage.drive` for the Drive
screen's choices and `driftgarage.ghost.<circuit>` for each ghost lap). Nothing is sent anywhere.
Clearing the browser's site data erases it, so keep a backup file.

The same files also run as a Claude artifact. There, `js/cloud.js` additionally
keeps the garage in the viewer's private store so it follows them between
devices: one document per car, the newer copy wins, and a deleted car leaves a
dated marker so an out-of-date device cannot bring it back. On the plain website
that file does nothing.

## Run it

Static files, no build step:

```bash
python3 -m http.server 8099      # from the repo root
# open http://localhost:8099/drift/
```

## Layout

```
index.html             page shell
styles.css             theme (light and dark) and every component
js/carart.js           car drawings, generated from the look settings
js/store.js            data model, default tune sheet and part slots, saving, backup, share codes
js/cloud.js            optional sync when opened as a Claude artifact
js/tracks.js           the circuits, the lot and the strip
js/sim.js              how a car drives: tires, engine, gearbox, steering
js/game.js             the driving game: drawing, controls, scoring, laps, rivals, sound
js/drag.js             the drag strip
js/ui.js               each screen as HTML
js/app.js              navigation, pop-up sheets, every tap and typed value
fonts/                 Barlow and Barlow Condensed (SIL Open Font License, see OFL.txt)
sw.js                  offline app shell; bump CACHE when app files change
```

## How the driving works

`js/sim.js` is a two-axle car on tires that give up grip smoothly. The rear
axle shares one circle of grip between pushing and cornering, so more power
than the tires can hold leaves less to keep the tail in line: that is the
drift. The steering pad asks for a slide angle rather than a wheel angle, and
the front wheels countersteer on their own, so the angle follows the thumb.

Power, weight and drive type come from the car. From the tune it reads tire
pressure, camber, toe, ride height, springs, dampers, anti-roll bars, steering
lock, Ackermann, caster, brake bias and force, diff lock, final drive, gears,
boost and rev limit. A setting that is hidden or missing counts as a
middle-of-the-road value.

This is the app's own model, written for this game. It is not any other game's
physics, and a tune that feels right here is not a prediction of how it will
behave anywhere else.

The default tune settings in `js/store.js` are common drift-tuning terms, not a
copy of any one game's screen; people are expected to adjust them in Settings.
