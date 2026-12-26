# Colombo City Stories

A third-person, open-world walking simulator set in Colombo, Sri Lanka, built from real map data. See [PRD.md](PRD.md) for the full product plan.

**Status: v0.2 "Ride" (tuk-tuk, traffic, pedestrians and the coastal line train).** Map: the whole Colombo Municipal Council area, Colombo 1 to 15, from Mattakkuliya and the Kelani river in the north to Wellawatte in the south, plus the port and Port City (about 8 × 14 km, 88,000 buildings).

## What works

- Real street layout, coastline, Beira Lake, rail lines, parks and trees from OpenStreetMap
- ~5,400 real building footprints, with heights from OSM where tagged (e.g. Altair 240 m, One Galle Face 194 m)
- ~9,200 generated "filler" buildings along streets where OSM has no footprints, so blocks aren't empty
- Lotus Tower modelled from photographs on its real site by Beira Lake: 80 m round glass podium with a lamp-lit deck, tapering green shaft, a bud of 40 glass petals with LED ribs that light up at night, and a golden mast. Mostly green, with a turn in pink and blue every few minutes
- ITC Ratnadipa and Sapphire Residences modelled from photos and published heights: two balconied towers (about 140 m and 224 m), the sky bridge, glass podium, slanted crowns, and diagonal ribs that glow gold at night ([src/world/itc.ts](src/world/itc.ts))
- Altair (the tower leaning 13.8° against the straight one, diagrid front, planted terraces), Cinnamon Life at City of Dreams (the broken-outline hotel slab with its white maze lines, hanging glass boxes, patchwork podium and pool, plus the two apartment towers) and One Galle Face (both residential towers, the office tower, the Shangri-La and the mall) modelled the same way ([src/world/towers.ts](src/world/towers.ts)). Overall heights and storeys are published figures; smaller sizes are judged from photos
- Third-person character: jog, sprint, walk, jump, climb low ledges, collides with buildings and trees, can't walk into the sea or lake. A rigged, skinned 3D body (one smooth mesh with a face, hands and hair; CC0 model by Quaternius) played with real animation clips: idle, walk, jog and sprint blended by speed with the feet matched to your pace, jump take-off and mid-air, jab and cross punches on the upper body only (so you can punch while walking), and a seated driving pose. If `public/models/player.glb` is missing, the game falls back to the older built-from-shapes figure with the player's own face
- Five outfits (O to switch, remembered in the browser): palm shirt and cargos (default), office shirt and trousers, sarong and white shirt, t-shirt and jeans, batik shirt. On the rigged body the clothes are painted on by which bones each part of the skin follows (torso and upper arms = short-sleeved shirt, hips and legs = trousers, feet = shoes), so outfits change colour and print but not shape
- Over-the-shoulder camera that pulls in when a wall is in the way
- Real sun position for Colombo, a full day every 20 real minutes (T for 10x faster), lit windows and shop signboards at night
- Colombo street fronts: low commercial blocks are split into narrow shophouse plots facing the street, each with its own paint colour, a false-front parapet of its own height and often a corrugated sheet or tarp awning over the pavement (deep ones on thin posts). Apartment blocks get balconies with solid or steel-railing fronts on their street sides. Colonial buildings in Fort and Pettah get a columned verandah with a balustrade along the pavement. Buildings over 40 m are modern towers with curtain walls or ribbon windows and a plant-room crown. Flat roofs carry the stairwell head-room box, and split AC units hang under some windows
- Sri Lankan street look: faded pastel and colonial plaster walls with weather stains, clay tile hip roofs on houses and low buildings, roof parapets, floor ledges, blue and black rooftop water tanks, green shutters on colonial buildings, painted shop signboards and window grilles
- Ground detail: patched asphalt, concrete pavement slabs, raised kerbs, white edge lines on main roads, sunburnt grass and red laterite soil
- Lighting: about 4,500 orange sodium street lamps along the roads, lighting the road, pavement, walls, cars and people beneath them through a city-wide light map (light in the world, not glare on the screen); tuk-tuk headlight and glowing head and tail lights on traffic at night; a starry night sky with city glow; a lifted dusk so the street stays readable; soft bloom and a warm colour grade
- Modelled trees and vehicles: leafy shade trees, coconut palms, tuk-tuks, cars, vans, buses and two-wheelers made in Blender. The trees near you are detailed and dissolve into a light version further off; soft contact shadows ground every vehicle and person, day and night
- Photo textures with bumps on roads, pavements, lawns, bare ground, plaster walls and clay roofs, tinted by each surface's own colour
- Buildings with depth: windows set back into the walls with frames, grilles and curtains, stocked shop interiors, roller shutters, trilingual signboards, sills, copings and air conditioners. Walls stay behind the kerb, so no building stands in a street
- Loading screen with five illustrated Colombo posters (Lotus Tower, kiribath, metro bus in Fort, Red Mosque, cricket at Galle Face) that drift while the city loads
- Rotating minimap with street names, full-screen map with click-to-fast-travel
- Drive anything: tuk-tuks are parked beside the spawn point and near most landmarks, and you can take any vehicle in traffic (saloon, hatchback, SUV, van, bus, metro bus, motorbike, bicycle, e-scooter). The driver climbs out and runs off; vehicles you leave stay where you left them. Each type has its own speed, acceleration, braking, turning circle and weight: a car does about 110 km/h, a bus is slow to start and wide in the turns, two-wheelers lean into corners, the bicycle has no engine noise, and you stand on the e-scooter. On open vehicles the character sits on the seat with hands on the grips and feet on the pegs, pedals or floor, and puts a foot down when stopped. Taking vehicles is off near places of worship
- Traffic on the real road network: tuk-tuks, saloons, Wagon R-style hatchbacks, SUVs, vans, red route buses and white-and-red metro buses (main roads only), motorbikes, bicycles and electric scooters, with riders on the two-wheelers. Every type has a detailed model for when you drive it and a light one for traffic, with curved bodies, recessed windows and lamps, wheel arches, spoked or steel wheels, door gaps, mirrors and number plates. Drives on the left and follows one-way streets, steers round bends with the back wheels following the front, slows for corners, and brakes smoothly behind whatever is ahead. Side roads give way to main roads, entries give way on roundabouts, vehicles take turns at busy junctions and don't enter one they can't leave. They stop at red lights, overtake slow or stopped vehicles (and you) when the other side is clear, brake for people crossing, and honk if you block them. Two-wheelers keep left and lean into bends. Brake lights and indicators work. Buses pull in at bus stops
- Street furniture from OpenStreetMap: about 170 bus shelters (and signs where there's no room for one), canopies at bus stations, traffic lights at about 75 signalled junctions and crossings (green, amber, red cycles), and raised platforms with canopies, benches and name boards at the railway stations
- Pedestrians on the pavements, modelled in Blender with proper faces, hands and clothes (shirts, pleated sarees, sarongs, skirts that swing as they walk) and slightly different faces; they look about when they stand still: office workers, men in sarongs, women in sarees, dresses or hijabs, Gen Z groups in hoodies and caps, tourists with sun hats, cameras and backpacks, older people walking slower with a stoop, and school children in white uniforms. Some carry umbrellas, phones or shopping bags. Families, tourist couples, friends and school kids walk together, and scatter together if one of them is hit. They follow the pavement round corners, wait at the kerb until the road is clear before crossing, cross big roads on the zebra crossings when the cars have a red light, stop and stand by the road, step around you, and jump out of the way of your tuk-tuk. Traffic stops for them. Fewer people are out late at night
- Coastal line trains between Maradana and the south edge of the map, through Colombo Fort, Secretariat Halt, Kompannavidiya, Kollupitiya and Bambalapitiya. Two trains, one each way, on the left-hand track. They stop at every station for 25 seconds, sound the horn when leaving, and stop and sound the horn if you or a car are on the line. Board at any stopped train's door (E), ride standing in the doorway, and get off at any stop
- Fighting and crashes: punch with F or the left mouse button and people are knocked down, lie there, then get up and run off. Hit people with the tuk-tuk at speed and they go down too. Ramming traffic shares momentum by mass: a bicycle or scooter is thrown aside and falls over, a car is shoved and spun, a bus barely moves and stops you dead. Crashed vehicles slide to a halt and then rejoin traffic. None of this works within 120 m of the Red Mosque, Gangaramaya Temple or Seema Malaka (places of worship are exploration only)
- Aircraft overhead: airliners crossing high on the Bandaranaike approach and departure routes, and a lower turboprop, with navigation lights and strobes at night
- Tuk-tuk taxi jobs: while you drive a tuk-tuk, someone nearby steps to the kerb and waves you down (yellow marker, also on the minimap). Stop beside them to pick them up (they sit on the back bench), then drive to the landmark they ask for (a tall yellow beam marks the drop-off) and stop there. You're paid a metered fare (Rs 100 for the first km, then Rs 85 a km) plus a tip of up to 30% for beating the tip time without bumps. Money is saved in the browser. Tap J to skip a fare (a passenger on board gets out unpaid); hold J to turn jobs on or off
- Roads, bridges and causeways are walkable everywhere, so you can walk from Galle Face to the Lotus Tower
- Helicopters, light planes and jets to fly (`src/player/aircraft.ts`). Helicopters wait on eight helipads: Galle Face Green, the Lotus Tower grounds, the roofs of One Galle Face, Shangri-La, Altair, Cinnamon Life and ITC Ratnadipa, and the airstrip. Planes and jets start from a made-up airstrip on Port City's empty land
- Boats to sail (`src/player/boat.ts`): speedboats, fishing boats, a sailing yacht, motor yachts and a cargo ship. They lie at a made-up pier at Galle Face, at Port City, in the harbour, at Kollupitiya beach and on Beira Lake (green boats on the map). Other ships, yachts and fishing boats sail by themselves offshore. Come alongside land to get off
- A living sea (`src/world/water.ts`): swells rise towards the open shore, break into foam and wash up the beach, over paler shallows; the harbour, lakes and river stay calm
- Swimming: walk into the sea, a lake or the river, or step off a boat, and you swim (front crawl, or treading water when still) and ride the waves (`src/player/controller.ts`)
- Jobs that pay (K lists them, and a yellow beam leads to each one):
  - Fishing (`src/game/fishing.ts`): get a permit at the Department of Fisheries (DFAR) in Maligawatta, paid from your first catch if you have no money, then fish from the shore, a lake or a boat. Ten local fish; the big ones bite only out at sea. Sell the catch at supermarkets, meat shops or the fish market, each with its own prices
  - Bus driver (`src/game/busJob.ts`): Metro CM01 and CM06, SLTB 101, 103 and 138, as far as they lie on the map. Pull in at each stop for the fares, with extra for being on time and a careful shift
  - Train driver (`src/game/trainJob.ts`): get in the front car of a stopped train and stop at each station on the mark
- Cargills Food City, Keells, Arpico, LAUGFS, SPAR, meat shops and the Kollupitiya fish market where OpenStreetMap has them (`src/game/places.ts`), also on the full map
- A sea breeze: trees lean in gusts, boughs swing and leaves flutter, and their shadows move with them
- The crowd follows the clock: busiest by day, almost empty from 1 to 5 am, school children only from 6:30 am to 5 pm
- Walk into One Galle Face, Altair, the Lotus Tower, ITC Ratnadipa and ten hotels (Shangri-La, Cinnamon Life, Hilton, Taj Samudra, Cinnamon Grand, Cinnamon Lakeside, Galadari, Mövenpick, Grand Oriental, Galle Face Hotel), with working lifts and escalators, sky lounges, the Lotus Tower's observation deck and most roofs
- Hard crashes (above about 20 km/h) throw riders off two-wheelers, yours included, and knock people down; everyone gets up again. Gentle bumps do nothing
- Synthesised sound: engines, a different horn or bell for each kind of vehicle, train horn, bumps, water along the hull (N to mute)
- Road and district readout, district banner, landmark cards and a 40-landmark checklist (saved in the browser): Fort and Pettah, Independence Square, the Racecourse, Nelum Pokuna, BMICH, Kotahena's churches and kovils, Wolvendaal Church, the stadiums, the malls on Galle Road, Port City and the Kelani bridge

## Setup

Requires Node.js 20+ and npm.

```powershell
npm install
npm run dev
```

Open the URL Vite prints (usually http://localhost:5173) and click to play.

The generated map file `public/data/city.json` is committed, so you don't need to download map data to run the game.

### Rebuilding the map data

```powershell
npm run data
```

This runs three steps:

1. `npm run data:fetch` downloads the map area (about 40 MB) from the OpenStreetMap Overpass API into `data/raw/` (ignored by git).
2. `npm run data:extras` downloads the bus stops and traffic signals (small) into `data/raw/`.
3. `npm run data:build` converts it to local metres, generates filler buildings and trees, keeps buildings off the streets, and writes `public/data/city.json`. (`npm run data:fit` does only that fitting step on an existing file.)

Map area, origin and landmark list are in [scripts/config.ts](scripts/config.ts).

### Player model

`public/models/player.glb` (about 1.1 MB) is committed: one rigged body, a hairstyle and the 11 animation clips the game uses. It is built by [scripts/build-player.ts](scripts/build-player.ts) from two free CC0 packs by Quaternius, which aren't in the repo: [Universal Base Characters](https://quaternius.itch.io/universal-base-characters) and [Universal Animation Library](https://quaternius.itch.io/universal-animation-library) (the free "Standard" downloads).

```powershell
npm run model -- --anims "<path>\AnimationLibrary_Godot_Standard.glb" --body "<path>\Superhero_Male_FullBody.gltf" --part "<path>\Hair_SimpleParted.gltf"
```

The script keeps only the needed clips, maps the animation bones (Rigify `DEF-` names) onto the body's Unreal-style names (`pelvis`, `upperarm_l`, ...), merges the hair onto the body's skeleton, and shrinks textures to 1K WebP. To use your own character, rig it to either bone naming scheme and pass it as `--body`. Clip names the game looks for are listed in [src/player/riggedCharacter.ts](src/player/riggedCharacter.ts). Credits are in [public/models/CREDITS.txt](public/models/CREDITS.txt).

### Trees, vehicles and people

`trees.glb`, `foliage.webp` and the vehicles (`<name>.glb` to drive, `<name>-traffic.glb` for traffic) in `public/models` are committed (about 7 MB together; the 4.9 MB of detailed cars, buses and bikes loads in the background after the start), so you only need Blender 5 to change them. They are original work, made entirely by the scripts in [scripts/blender](scripts/blender):

```powershell
npm run scenery
```

`people.bin` (1.2 MB) holds every outfit, hairstyle and accessory for the pedestrians in three levels of detail; `people.py` makes it around the CC0 body in `player.glb`, and [src/people/models.ts](src/people/models.ts) explains its layout. Who wears what is in [src/people/looks.ts](src/people/looks.ts).

Add `atlas` (leaf and bark texture), `trees`, `people`, `tuktuk`, `vehicles` or one vehicle (`car`, `hatch`, `suv`, `van`, `bus`, `metrobus`, `moto`, `bicycle`, `escooter`) after `--` to rebuild one part. If a model file is missing, the game falls back to a simple shape built in code. Set the `BLENDER` environment variable if Blender isn't in its usual place. Vehicle colours and finishes are set by material name in `FINISH` in [src/traffic/models.ts](src/traffic/models.ts).

### Surface textures

The 12 images in `public/textures` for roads, ground, walls and roofs (about 1.7 MB) are committed. They come from six CC0 textures by [Poly Haven](https://polyhaven.com), listed in [public/textures/CREDITS.txt](public/textures/CREDITS.txt). To rebuild them, or after changing the list in [scripts/build-textures.ts](scripts/build-textures.ts):

```powershell
npm run textures
```

How many metres each one covers is set by `TILE` in [src/world/surfaceTextures.ts](src/world/surfaceTextures.ts).

The shop signs (`public/textures/signs.webp`) are drawn by [scripts/build-signs.ts](scripts/build-signs.ts), where the names can be changed; the shop names are invented. Rebuild with:

```powershell
npm run signs
```

### Loading-screen posters

The artwork in `public/loading` is original: scenes modelled in [scripts/blender/posters.py](scripts/blender/posters.py) from the game's own models, then inked by [scripts/build-posters.ts](scripts/build-posters.ts). It is committed; to rebuild it (needs Blender 5, takes a few minutes):

```powershell
npm run posters
```

Add names (`npm run posters -- lotus metro`) to redo only some. The captions are in the small script in [index.html](index.html); the pictures show no real people.

## Controls

| Key | Action |
|---|---|
| WASD | Move |
| Z | Auto-run or cruise: keep moving forward without holding W, so a laptop touchpad keeps working for looking around. S stops it |
| Mouse or arrow keys | Look (arrows let you turn the camera while moving on a touchpad) |
| F or left mouse | Punch |
| Shift | Sprint |
| C or Ctrl | Walk |
| Space | Jump (hold into a low wall to climb it) |
| Mouse wheel | Camera distance |
| M | Map (drag, zoom, click to fast travel) |
| T | Toggle fast time |
| [ / ] | Back / forward one hour |
| Enter (or E) | Get in or out of a vehicle (when nearly stopped), take one from traffic; board or leave a train when it is stopped |
| W / S | Throttle / brake and reverse (driving) |
| A / D | Steer (driving) |
| Space | Brake (driving) |
| Q | Horn |
| Enter | Get in or out of an aircraft (when it has landed), or call a lift |
| Space / C | Flying: up / down. Planes need speed first: hold W, then Space |
| W / S, A / D | Flying: speed (throttle in planes), turn |
| W / S, A / D, Space | Boats: ahead and astern, steer, stop. Enter to board, and to go ashore when alongside land |
| Shift | Afterburner (jet) |
| 1 to 9 | In a lift: go to that floor |
| J | Tap: skip the current taxi fare. Hold: taxi jobs on or off. In a bus: choose a route or end the shift |
| K | List of jobs |
| B | Start fishing or pack up. Space strikes when the float dips; hold it to reel, let go when the line is about to snap |
| N | Mute sound |
| R | Back to Galle Face Green |
| O | Change outfit |
| G | Graphics quality: High or Low (Low is picked automatically on integrated graphics) |
| H | Show controls |
| Esc | Pause and resume. Any key starts the game; no clicking needed |

### Phones and tablets

Left thumb moves and steers, dragging anywhere else looks round, two fingers zoom. The buttons on the right change with what you are doing, the yellow button gets in and out, the small map opens the big one, and ☰ has the rest (`src/ui/touch.ts`). Phones start on Low graphics and draw fewer pixels when they can't keep up.

## Project layout

```
scripts/            map data pipeline (Node, run with tsx)
  config.ts         map area, origin, landmark list
  fetch-osm.ts      Overpass download
  build-city.ts     OSM -> city.json, filler buildings, trees, landmarks
  build-player.ts   rigged body + hair + animation clips -> public/models/player.glb
  build-scenery.ts  Blender scripts in scripts/blender -> trees, vehicles and people in public/models
  build-textures.ts Poly Haven photo textures -> public/textures
  build-signs.ts    shop signs in English, Sinhala and Tamil -> public/textures
  build-posters.ts  loading-screen posters -> public/loading (needs Blender)
src/
  types.ts          city.json format (shared by scripts and game)
  main.ts           game setup and main loop
  world/            ground, water, roads, buildings, trees, Lotus Tower, ITC Ratnadipa, other hand-made towers, interiors, airstrip and helipads, sky/sun, collision, land mask
  player/           aircraft, boats and falls, input, rigged character (riggedCharacter.ts) and the fallback shape figure, movement, camera
  game/             jobs: taxi, fishing, bus and train; shops, money and menus
  traffic/          road graph, vehicle models, traffic simulation
  people/           pedestrian models (shader-animated) and simulation
  trains/           coastal line trains: timetable, station stops, boarding
  audio.ts          synthesised engine, horn and bump sounds
  ui/               minimap, full map, HUD
public/data/city.json   generated map (about 9.6 MB)
public/models/player.glb  rigged player body, hair and animations (about 1.1 MB, CC0)
```

## Coordinates

1 unit = 1 metre. Origin (0, 0, 0) is the Old Colombo Lighthouse clock tower on Chatham Street, Fort. +x is east, +z is south (north is -z).

A debug handle is available in the browser console: `seeColombo.travel(x, z)`, `seeColombo.setTime(hour)`, `seeColombo.player.pos`, `seeColombo.traffic.agents`, `seeColombo.peds.peds`, `seeColombo.trains.trains`, `seeColombo.furniture.stats`.

## Known limitations

- Jobs: the permit fee, most fish prices and the fares are game estimates. The Department of Fisheries isn't in OpenStreetMap, so it sits on a building at about the right place in Maligawatta. Shops use the brands' names and colours, not their logos. Bus lines run only as far as the map, and stops missing from OpenStreetMap are filled in.
- Interiors are imagined; only the buildings around them follow the map. Kingsbury has no entrance because it isn't named in the map data. The Galle Face Hotel has only its lobby.
- Flying is arcade style: aircraft level themselves, turn back past the edge of the map, and a wrecked one returns to its pad after 14 seconds.
- The player model is a placeholder: the free Quaternius "Superhero" base body (athletic build, stylised face), not a likeness of the player. Clothes are painted onto the skin, so a sarong has the same shape as trousers and shirts are skin-tight. A model of your own can replace it (see "Player model" above).
- The rigged body has no facial animation (no blinking or talking) and no separate pose for handlebars or a car seat; every vehicle uses the same driving pose.
- OpenStreetMap has no real road widths, so walls that stuck out into a street are pulled back behind its kerb (about 10,000 buildings, mostly by a metre or two), and a street that ran through a building divides or trims it. Service lanes under a building are left as mapped.
- Filler buildings are guesses. They follow streets but won't match real buildings.
- Building heights without OSM tags are estimated from footprint size and area.
- Ground is flat (Colombo is mostly 0 to 10 m). Elevation data is planned for v0.3.
- Train routes come from OSM. Where OSM maps the double track as one line, the build step draws a second track 3.8 m away so trains in each direction have their own. Trains leave the map at the south edge and come back about a minute later.
- Only the coastal line runs. The Main Line and Kelani Valley Line tracks are drawn but have no trains.
- Crashes are arcade physics: no damage, no injuries shown, and traffic vehicles don't crash into each other on their own. The no-fighting zone covers the places of worship in the landmark list (mosques, temples, churches and kovils); smaller ones elsewhere in the city are not covered yet.
- Pedestrians are built from simple shapes in code (no downloaded models). Zebra crossings are only drawn at signalled junctions. People walk through trees and lamp posts.
- Traffic lights are placed from OSM signal nodes; junctions OSM doesn't tag have none. Heavy queues still build up at busy roundabouts. Vehicles stuck for 30 seconds (not at a red light) pass through each other to clear it; ones you can't see are moved elsewhere after 12.
- The metro bus copies the colours of the Lanka Metro Transit buses but not their logo.
- Traffic only exists within about 300 m of you; it spawns out of view and despawns behind you.
- There are no doors opening or exit animations, and handlebars and pedals don't move with the rider.
- On integrated graphics (e.g. Intel Iris Xe) the game starts on Low quality: 1x resolution, FXAA instead of multisampling, smaller shadow map. Distant people, trees and street furniture are drawn simpler and without shadows, which keeps a typical frame around 300 draw calls and 2.2M triangles. Expect 30 to 60 fps there; press G for High on a stronger GPU.
- The map file (public/data/city.json, 9 MB, about 3 MB compressed) is loaded in one go at start; it is not streamed yet.
- Lamp light is painted at about 2.5 m per pixel, so pools are soft rather than sharp-edged.
- Vehicle windows are dark glass with nothing modelled behind them (the player is hidden while inside a closed vehicle), wheels don't turn, and the train is still a simple shape built in code. Pedestrians have no facial animation, and their clothes are one plain colour each (no prints or checks). Window recesses and shop interiors are an effect in the wall shader, so you can look in but not walk in, and distant building stand-ins are plain boxes.
- Buildings are still built from OSM footprints, so a whole block mapped as one footprint is split into shop plots only along its street side. Awnings, verandah columns and balconies are visual only (you walk through the posts). Building shapes come from OSM alone; better footprints and heights (Overture, Google Open Buildings) would need a data download.
- Dewatagaha Mosque and Kayman's Gate are not mapped in OSM by name, so their landmark points are placed by hand and are approximate. Port City is mostly unbuilt in OSM.
- Independence Memorial Hall and the other new landmarks are OSM footprints with the usual procedural styling, not hand-made models.
- Buildings are built in full detail within about 500 m of you; further away each one is a plain box with a window pattern, so detail pops in as you move. Fast travel builds the nearest blocks first.

## Deployment

Every push to `main` is built and published to https://nadeemhalal.github.io/Colombo-City-Stories/ by [.github/workflows/pages.yml](.github/workflows/pages.yml).

The game is a static site (`npm run build` outputs `dist/`). Any static host works (Vercel, Netlify, GitHub Pages, Cloudflare Pages). It uses no user data and needs no environment variables; see [.env.example](.env.example).

## Attribution

Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, available under the Open Database License (ODbL). The attribution is shown in-game and must stay visible.
