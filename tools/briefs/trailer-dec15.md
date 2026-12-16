# Trailer redo, Dec 15 2026

Owner: "Redo the trailer to not have glitches and errors and look nicer." Render budget they picked: a MIX, about one day of
laptop time: Cycles for fog, water, night and fireworks shots, EEVEE for the plain daytime street shots.

Read tools/briefs/common.md, then tools/trailer/PLAN.md (the whole pipeline: export.mjs -> run.mjs build -> run.mjs render/batch
-> cut.mjs -> encode.mjs), then tools/trailer/shots.json. The shipped trailer is public/promo/promo_{1080,720}.{mp4,webm}
(edition 2, Nov 25). Its exports, blends and frames were deleted, so every shot is exported again from TODAY's game (newer cars,
people, windows, fire). Big files live in C:/Users/User/trailer/ (not the repo). Review pictures of the old cut are in
C:/Users/User/trailer/review/ (sheet_now.png = 2 frames a second of the whole minute).

## What is wrong with the shipped cut (fix every one; the lead found these)

1. S01_dawn, about t = 2.0 s: ONE frame has a flat grey-blue box over the whole sky (a broken render, probably a frame cut
   off mid-write or a denoiser fault), and the next frame has a thin vertical line at the left edge. Shipping a broken frame
   must become impossible: see the frame check below.
2. S07_ramp and S17_drop: a PERSON dangles under the flying car (the driver or a ped exported as a separate actor whose
   matrices do not follow the car, or the seated driver mesh posed outside the body). No loose people under/around cars.
3. S07_ramp and S17_drop: the stunt ramps render as flat black/dark grey boxes with no detail; S17 opens on a black wall
   filling half the frame. Give the ramps a real material (painted steel or wood deck, edge trim, scuffs) and frame the shots
   so the car and the jump read, not a wall.
4. S07_ramp: the car is in the air for the whole shot; we never see it hit the ramp. Start before the take-off.
5. S06_boat: the speedboat is a blocky grey box and we never see "flat out at the giant duck, spray over the lens".
6. S12_mainst, S14_line, S15_search: headlights are blown-out white discs that wash half the frame. Real headlamp size,
   bloom kept modest.
7. S16_shells / S18_finale: several fireworks are thin perfect rings that look like UI circles. Make the bursts read as
   real shells (peony/chrysanthemum, trails, falling sparks, smoke lit from inside).
8. S19_end (the hero plate, 54.75-60 s, under the game's logo card): every window on every tower is pure white, so the city is
   a white noise pattern; the stars smear; the hills are flat black cut-outs. Want: a believable night city, most windows dark
   or dim warm, some lit, varied colour temperature, readable building forms, the tower and its green stink lines the brightest
   thing, soft hills against a deep-blue sky with sharp small stars.
9. S03_moose: the moose is stiff and frozen in the road with a car parked in front; make it read as a moment (moose walking or
   lifting its head, the car's headlights coming round the bend as planned in PLAN.md).
10. General "look nicer": the daytime shots read like the game (flat colours, plastic). Push them toward the photoreal look
    of the proof shots: contact shadows, roughness variety, AO, haze, a consistent grade across Cycles and EEVEE shots so the
    cut does not jump between looks.

Also watch for anything else broken in a shot (floating objects, z-fighting, missing textures, pink materials, cars in walls,
people in T-pose) and fix it.

## Engine per shot (owner's mix)

Cycles: S01_dawn, S02_train, S03_moose, S04_falls, S06_boat, S12_mainst, S13_tornado, S14_line, S15_search, S16_shells,
S17_drop, S18_finale, S19_end. EEVEE (raytraced): S05_tower, S07_ramp, S08_cannon, S09_derby, S10_chase, S11_aerial.
If an EEVEE shot cannot be made to match the Cycles grade, say so and propose moving it.

## Frame check (new tool, required)

tools/trailer/framecheck.mjs (or .py): for a shot's frames folder, flag any frame that is empty, the wrong size, or differs
from BOTH neighbours far more than the neighbours differ from each other (a one-frame flash, box or line), plus any frame
whose mean or a large region is flat. Prints the bad frame numbers; `--fix` deletes them so a resumed batch re-renders them.
Run it after every batch; cut.mjs refuses to cut a shot with flagged frames.

## Units (ONE worker at a time; heavy GPU renders one at a time; Blender always visible, never -b)

- T1 Export and build: export all 19 shots from today's game, build every blend, fix the export/build-side bugs (2, 4, 5, 9,
  any new breakage). Proof: three stills per shot (first, middle, last frame) at 50% and low samples in
  C:/Users/User/trailer/redo/stills/, plus one contact sheet.
- T2 Look: fix 3, 6, 7, 8, 10 in look.py / build_shot.py / fx.py; full-res stills of every shot at final settings; time a
  frame of each shot with its engine and write the render-time estimate.
- T3 Render: framecheck.mjs, then batch every shot with its engine, sequentially, resumable, framecheck after each shot.
- T4 Cut and ship: cut.mjs (letterbox, grade, music as now), encode.mjs, a 2-per-second contact sheet and a frame-by-frame
  check of the cut, then copy the four files into public/promo/ (same names; promo.ts unchanged).

## T1 result (done 15:10)

All 19 exported and built (C:/Users/User/trailer/export, blend), stills in C:/Users/User/trailer/redo/stills/<id>/ and
sheet_T1.png; helpers redo/stills.py, stills.mjs, sheet.py (one visible Blender, first/middle/last, quits). Fixed: 2 (drivers
carried with their car in build_shot.py), 4, 9 (moose skinned per frame). shots.json now has `engine` per shot.
T2 is split in two:

- T2a (day, S01-S11): the S01 grey box (in the SCENE: frames 1-2, a large flat thing just ahead of the drone start, seen
  through fog; find the object and drop it or start the path later); S06 boat (the game's hull is blocky: a look-side hero
  rebuild of the speedboat is fine, like the tower; the spray volumes render as grey haze: make them bright white water,
  plus a real bow wave and wake on the water); item 10 for the day shots (S10/S11 roads and ground wash out near-white;
  everything reads flat); one grade so the EEVEE shots (S05, S07-S11) sit with the Cycles ones. Make render.py quit on any
  Python error (a failed run leaves Blender open forever).
- T2b (night, S12-S19): items 6, 7, 8; S17's deck blown white (likely the hero car's headlight spots into the lens plus
  exposure); S12 black blob shapes bottom-left at frame 1 and a black ellipse under the teal car (a contact-shadow decal not
  dropped?); S13's last frame goes white with the tornado gone (check lightning/weather); S15 storefronts blown white.

Each T2 unit: full-res (1920x1080, `--w 1920 --h 1080`; look.py defaults to 1280x720) stills at final settings of first,
middle and last frame of its shots, a sheet, and the timed seconds per frame for each shot with its engine.

## T2a result (done 16:20)

Day shots S01-S11 fixed and proven at 1080p final settings (redo/stills_T2a/, sheet.png). The S01 box was the haze grade
(mist-pass noise + a hard sky threshold), now a depth-based sky mask. render.py exits 1 on any error. Hero speedboat in
fx.py. `paint=0` in the query makes the game paint its compressed ground/facade textures so they export (S12-S19 need it too).
Cycles had a double sun (the sky's sun disc): now camera-only. A day grade (night < 0.5) matches EEVEE to Cycles.
Day render estimate 7.3-7.5 h (S01 2.8 h, S02 2.4 h from the ground mist).

Day leftovers for T2c (after T2b): S06 spray/white water barely reads from the shot camera (move the follow camera out and
up, re-export); S01 a flat red block on the water in the last frame, lit-window speckle on the tower, dotted lamp band on
the far shore; S04 angular far-hill edges; S09 dark blotch decals on the dirt and a car panel floating mid-air; S07 dim, last
frame mostly ramp wall; S10/S11 grass flat colour (no blades on the golden look); S03 moose a dark flat silhouette.

## T2b result (done 17:20)

Night shots S12-S19 fixed and proven (redo/stills_T2b/, sheet.png): headlamp-sized lenses, peony/chrysanthemum/willow/palm
shells, mostly-dark warm windows, deep-blue night sky, S17 deck (blue paint no longer read as window), S12 leaf winding and
puddle decals, S13 lightning kept out of the last 10 frames. Cycles bug: a shot's LAST frame rendered after others in one
session loses volumes (persistent data + motion blur); render.py renders the last frame in a second pass. Night estimate
about 5.5 h (S12 72 s/frame from the lamp-lit haze volume, kept for the look; S18 65-90 s).
Night leftovers: S12 near teal car greyish; S16 a burst's first instant a white ball; firework smoke faint/grainy; S19 two
unidentified small glowing squares far left.

## T2c (day leftovers, short) then T3

T2c fixes the "Day leftovers" list above plus the S12/S19 night leftovers if cheap, re-proves only the shots it touches
(1080p final-settings stills into redo/stills_T2c/<id>/ and a sheet), and keeps render times within ~10% of the estimates.

Game-side bug found by T1 (lead's job, not the trailer's): ent/occupants.ts seats the driver using only v.pitch, so when
stuntRide's carHooks.pose rolls the car in the air, the driver's legs hang out under the floor in the game too.

Laptop: on its charger (battery rule retired), no sound, Blender windows visible and closed when done.
Each unit ends with a short report: what changed, numbers, picture paths, what is still wrong.
