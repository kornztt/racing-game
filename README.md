[![make.fun](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/kornztt/racing-game/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/kornztt/racing-game/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)

# Sunset Coast Grand Prix

A complete, original top-down racing game in plain HTML5 canvas — no images,
no libraries, no network, every pixel drawn in code. Five cars, one coastal
circuit, three laps.

**The circuit:** a loop with a shape you remember — a long beach straight
along the ocean on the east, a tight hairpin at the north-east, an S through
the west hills, and a hook back to the checkered start/finish line by the
grandstand. Red/white curbs mark the bends; the grass beside the road eats
your speed.

**The race:** you are EMBER #1 (red), starting at the back of a five-car
grid against AZURE, SOLAR, JADE and VIOLET. Each rival drives its own racing
line at its own pace, brakes for the bend it sees coming, and rubber-bands
just enough to keep the field close for all three laps. A lap only counts
when you pass every checkpoint gate in order and then cross the line —
cutting the track wins nothing.

**The fight:** three glowing boost pads sit on the road — beach straight,
start line, hairpin exit — and crossing one on the asphalt gives 1.2 s at
+35% top speed. Tuck right behind a rival and you ride their slipstream:
an amber wake worth +25% top speed until you pull out to pass. The pack
is always nose-to-tail, trading the wake for the pads.

**The feel:** countdown lights, drift smoke and tyre marks, sparks and a
wobble when cars touch, dust and a speed cut off the road, a live speedometer,
lap/position/time HUD, a minimap, and a synthesised engine note that climbs
with speed (WebAudio, no files).

**Controls:** WASD or arrow keys to drive, SPACE handbrake, P pause,
M mute, R restart. Mouse works on the menu: pick ROOKIE / PRO / ACE, then
START RACE.

**Play it:** serve `game/` with any static server (`node serve.ts`, then
open http://localhost:8080) and drive. No build step, no network requests.

**Hand-in:** `main.ts` (Node 22) copies `game/` and `screenshots/` to
`MAKEFUN_OUTPUT_DIR` (or `/output`) and writes `dossier.json` with the
vendored make.fun library.
