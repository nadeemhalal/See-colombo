import * as THREE from 'three';
import './style.css';
import type { CityData } from './types';
import { buildLandMask, isLand } from './world/landmask';
import { Collision } from './world/collision';
import { buildGround, buildSurfaces } from './world/ground';
import { buildWater } from './world/water';
import { buildBuildings } from './world/buildings';
import { cullByDistance } from './world/geom';
import { Trees } from './world/trees';
import { ContactShadows } from './world/contactShadows';
import { buildLandmarks } from './world/landmarks';
import { buildItc, prepareItcSite } from './world/itc';
import { buildTowers, prepareTowerSites } from './world/towers';
import { Interiors, prepareHotels } from './world/interiors';
import { Airfield, Blast, prepareAirfield } from './world/airfield';
import { Environment } from './world/environment';
import { StreetLights } from './world/streetlights';
import { Planes } from './world/planes';
import { Post } from './world/post';
import { detectQuality, applyQuality, saveQuality, easePhone } from './world/quality';
import { setVehicleNight, VEHICLE_TYPES, loadVehicleModels } from './traffic/models';
import { StreetFurniture } from './world/streetFurniture';
import { Input } from './player/input';
import { Character } from './player/character';
import { PlayerController } from './player/controller';
import { RiggedCharacter, ROD_HAND, type PlayerFigure } from './player/riggedCharacter';
import { FollowCamera } from './player/camera';
import { renderCityMap } from './ui/mapRender';
import { Minimap } from './ui/minimap';
import { BigMap } from './ui/bigmap';
import { Hud } from './ui/hud';
import { TouchControls } from './ui/touch';
import { Taxi } from './game/taxi';
import { Beacon, km, Menu, Wallet } from './game/wallet';
import { Places, preparePlaces, type Place } from './game/places';
import { Fishing, type Spot } from './game/fishing';
import { BusJob, LINES } from './game/busJob';
import { TrainJob } from './game/trainJob';
import { RoadGraph } from './traffic/roadGraph';
import { Traffic, HARD_HIT, type Agent, type Circle } from './traffic/traffic';
import { TukTuk, Vehicle } from './player/vehicle';
import { Boat, Fleet, prepareHarbour, SEA } from './player/boat';
import { Aircraft } from './player/aircraft';
import { Tumble } from './player/tumble';
import { Pedestrians, streetDensity } from './people/pedestrians';
import { loadPeople } from './people/models';
import { Trains, type Door } from './trains/trains';
import { Sound } from './audio';

const $ = (id: string) => document.getElementById(id)!;
const setLoading = (msg: string, done?: number) => {
  $('loading-msg').textContent = msg;
  if (done !== undefined) $('loading-bar').style.transform = `scaleX(${done})`;
};
// yield so the loading text can paint (setTimeout, not rAF, so a hidden tab still loads)
const nextFrame = () => new Promise((r) => setTimeout(r, 16));

const STORAGE_KEY = 'see-colombo:visited';
function loadVisited(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')); } catch { return new Set(); }
}
function saveVisited(v: Set<string>) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify([...v])); } catch { /* storage unavailable */ }
}

async function main() {
  setLoading('Downloading Colombo map data…', 0.05);
  const res = await fetch(`${import.meta.env.BASE_URL}data/city.json`);
  if (!res.ok) throw new Error(`Could not load city data (${res.status}). Run "npm run data" first.`);
  const city = (await res.json()) as CityData;
  prepareItcSite(city);
  prepareTowerSites(city);
  prepareAirfield(city);
  prepareHotels(city);
  prepareHarbour(city);
  const placeList = preparePlaces(city);

  setLoading('Mapping the coastline and Beira Lake…', 0.15);
  await nextFrame();
  // roads are always walkable and drivable: this paints bridges over Beira Lake and the canals back
  // as land (otherwise they are invisible walls) along with piers and breakwaters
  const mask = buildLandMask(city.bounds, 2.5, city.coast, city.water,
    city.piers.concat(city.roads.map((r) => ({ w: r.w + 1, p: r.p }))), city.land);

  const canvas = $('game') as HTMLCanvasElement;
  // reversed depth keeps far-off surfaces from flickering and lets the GPU skip hidden pixels; three.js
  // falls back to the (much slower) logarithmic depth buffer where the browser lacks it
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, reversedDepthBuffer: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(canvas.clientWidth || 1, canvas.clientHeight || 1, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 9000);

  setLoading(`Raising ${city.buildings.length.toLocaleString()} buildings…`, 0.25);
  await nextFrame();
  const collision = new Collision();
  for (const b of city.buildings) if (!b.model) collision.addPolygon(b.p, b.holes, b.h);
  const places = new Places(placeList, collision);
  scene.add(places.group);
  const env = new Environment(scene, renderer);
  const ground = buildGround(city, mask);
  const water = buildWater(city, mask, (ground.material as THREE.MeshStandardMaterial).alphaMap!);
  scene.add(water.mesh, ground, buildSurfaces(city));
  const buildings = buildBuildings(city);
  scene.add(buildings.group);

  setLoading(`Planting ${(city.trees.length / 4).toLocaleString()} trees…`, 0.5);
  await nextFrame();
  const trees = await Trees.load(city, collision, `${import.meta.env.BASE_URL}models/`);
  scene.add(trees.far, trees.near);
  const landmarks = buildLandmarks(city, collision);
  const itc = buildItc(city, collision);
  const towers = buildTowers(collision);
  scene.add(landmarks.group, itc.group, towers.group);
  const lamps = new StreetLights(city, mask, collision);
  scene.add(lamps.group);
  const contact = new ContactShadows();
  scene.add(contact.mesh);
  const planes = new Planes();
  scene.add(planes.group);
  let quality = detectQuality(renderer);
  const post = new Post(renderer, scene, camera, quality === 'low' ? 0 : 4);
  applyQuality(quality, renderer, post, env.sun);
  // the player's tuk-tuk headlight
  const headlight = new THREE.SpotLight(0xfff0d0, 0, 40, 0.5, 0.7, 1.5);
  headlight.position.set(0, 1.05, 1.3);
  headlight.target.position.set(0, 0, 14);
  // always in the scene, dark until you drive: adding a light later makes every material rebuild its shader,
  // which froze the game for seconds on getting in
  scene.add(headlight, headlight.target);

  setLoading('Drawing the map…', 0.65);
  await nextFrame();
  const visited = loadVisited();
  const cityMap = renderCityMap(city, mask);
  const minimap = new Minimap($('minimap') as HTMLCanvasElement, cityMap.canvas, cityMap.labels, city, visited);
  const bigmap = new BigMap($('bigmap-canvas') as HTMLCanvasElement, cityMap.canvas, city, visited);
  const hud = new Hud(city, visited, () => saveVisited(visited));

  // player
  const input = new Input(canvas);
  const touch = new TouchControls(input);
  // the rigged model if public/models/player.glb is there, otherwise the built-in shape figure
  setLoading('Dressing the player…', 0.72);
  const character: PlayerFigure = (await RiggedCharacter.load(`${import.meta.env.BASE_URL}models/player.glb`)) ?? new Character();
  scene.add(character.root);
  try { character.setOutfit(Number(localStorage.getItem('seeColombo.outfit') ?? 0) || 0); } catch { /* storage blocked */ }
  let outfitBannerT = 0;
  const player = new PlayerController(collision, mask);
  player.water = (x, z) => SEA + water.level(x, z);
  player.limit = { minX: city.bounds.minX - 400, maxX: city.bounds.maxX, minZ: city.bounds.minZ - 200, maxZ: city.bounds.maxZ + 200 };
  const follow = new FollowCamera(camera, collision);

  const spawnAt = () => {
    const gf = city.landmarks.find((l) => l.id === 'gallefacegreen');
    const sx = gf ? gf.x : 0, sz = gf ? gf.z : 0;
    player.teleport(sx, sz);
    player.facing = Math.PI; // face north toward Fort
    follow.yaw = 0;
  };

  // traffic and tuk-tuks
  setLoading('Starting the traffic and people…', 0.82);
  await nextFrame();
  await Promise.all([loadVehicleModels(`${import.meta.env.BASE_URL}models/`), loadPeople(`${import.meta.env.BASE_URL}models/`)]);
  const graph = new RoadGraph(city);
  const gf = city.landmarks.find((l) => l.id === 'gallefacegreen');
  const traffic = new Traffic(graph, new THREE.Vector3(gf?.x ?? 0, 0, gf?.z ?? 0));
  scene.add(traffic.group);
  const peds = new Pedestrians(city, collision, new THREE.Vector3(gf?.x ?? 0, 0, gf?.z ?? 0));
  const crowdDetail = () => { peds.closeUp = quality === 'high' ? 14 : 6; };
  crowdDetail();
  scene.add(peds.group);
  setLoading('Opening the lobbies…', 0.88);
  await nextFrame();
  const interiors = new Interiors(city, collision);
  scene.add(interiors.group);
  const trains = new Trains(city);
  scene.add(trains.group);
  const furniture = new StreetFurniture(city, graph, collision);
  scene.add(furniture.group);
  traffic.furniture = furniture;
  peds.furniture = furniture;
  const sound = new Sound();
  // ways to earn: taxi fares, fishing, driving a bus or a train
  const wallet = new Wallet(() => sound.cash()), menu = new Menu();
  const taxi = new Taxi(city, peds, graph, wallet);
  const fishing = new Fishing(wallet, menu, player.water, (n) => sound.splash(n));
  const busJob = new BusJob(city, graph, furniture, peds, wallet, menu, () => sound.ding());
  const trainJob = new TrainJob(trains, wallet, () => sound.ding());
  scene.add(taxi.group, fishing.group, busJob.beacon.mesh);

  const TUK_COLORS = [0xb3201e, 0x1f7a3a, 0x1b4f9c, 0xe0b400, 0x5a1a1a, 0x1c1c1c];
  const parked: Vehicle[] = [];
  const addParked = (x: number, z: number, heading: number) => {
    if (!isLand(mask, x, z) || collision.pointBlocked(x, 0.5, z)) return;
    const tk = new TukTuk(TUK_COLORS[parked.length % TUK_COLORS.length]);
    tk.place(x, z, heading);
    parked.push(tk);
    scene.add(tk.group);
  };
  // one right next to the spawn point on Galle Face Green, pointing somewhere with a clear run
  if (gf) {
    const clearAhead = (x: number, z: number, h: number) => {
      for (let d = 0; d <= 15; d += 1) {
        const p = { x: x + Math.sin(h) * d, z: z + Math.cos(h) * d };
        if (!isLand(mask, p.x, p.z)) return false;
        const p0x = p.x, p0z = p.z;
        collision.resolve(p, 0.9, 0.2);
        if (p.x !== p0x || p.z !== p0z) return false;
      }
      return true;
    };
    let spot: [number, number, number] = [gf.x + 3, gf.z - 1.5, Math.PI];
    search: for (const [ox, oz] of [[3, -1.5], [-3, -1.5], [3, 2], [-3, 2], [5, 0], [-5, 0]])
      for (const h of [Math.PI, 0, Math.PI / 2, -Math.PI / 2])
        if (clearAhead(gf.x + ox, gf.z + oz, h)) { spot = [gf.x + ox, gf.z + oz, h]; break search; }
    addParked(...spot);
  }
  // tuk-tuk stands on the kerb near landmarks
  for (const id of ['gallefacegreen', 'fortstation', 'khanclock', 'redmosque', 'wtc', 'lotus', 'gangaramaya', 'townhall', 'gallefacehotel']) {
    const l = city.landmarks.find((m) => m.id === id);
    if (!l) continue;
    let best = -1, bestD = 200, bestS = 0;
    for (const eid of graph.edgesNear(l.x, l.z, 220)) {
      const e = graph.edges[eid];
      if (e.len < 8) continue;
      const n = graph.nodes[e.a];
      const s = Math.max(3, Math.min(e.len - 3, (l.x - n.x) * e.dx + (l.z - n.z) * e.dz));
      const d = Math.hypot(n.x + e.dx * s - l.x, n.z + e.dz * s - l.z);
      if (d < bestD) { bestD = d; best = eid; bestS = s; }
    }
    if (best < 0) continue;
    const e = graph.edges[best], n = graph.nodes[e.a];
    const off = e.w / 2 + 1.3; // on the kerb, left side
    addParked(n.x + e.dx * bestS + e.dz * off, n.z + e.dz * bestS - e.dx * off, Math.atan2(e.dx, e.dz));
  }
  let driving: Vehicle | null = null;
  // a bus waiting at the start of each line
  const stands: { bus: Vehicle; x: number; z: number; h: number; name: string }[] = [];
  // (posts and trees too, which are too thin to hit by trying single points)
  const clearOf = (x: number, z: number) => { const p = { x, z }; collision.resolve(p, 0.55, 0.2); return p.x === x && p.z === z; };
  for (const line of LINES) {
    const at = busJob.stand(line, (x, z) => isLand(mask, x, z) && !collision.pointBlocked(x, 0.5, z) && clearOf(x, z) && parked.every((v) => Math.hypot(v.pos.x - x, v.pos.z - z) > 9));
    if (!at) { console.warn('No stand for', line.id); continue; }
    const bus = new Vehicle(VEHICLE_TYPES.findIndex((v) => v.name === line.kind), line.kind === 'bus' ? 0xb3201e : 0xffffff);
    bus.place(...at);
    parked.push(bus); scene.add(bus.group);
    stands.push({ bus, x: at[0], z: at[1], h: at[2], name: line.name });
  }
  bigmap.shops = minimap.shops = places.all;
  bigmap.stands = stands;
  let standT = 0;

  // where the player has asked to be led
  const guide = new Beacon(0xffc928);
  scene.add(guide.mesh);
  let goal: { x: number; z: number; label: string } | null = null, goalWay: number[] | null = null, goalT = 0;
  const lead = (x: number, z: number, label: string) => {
    goal = { x, z, label }; guide.put(x, z); goalT = 0;
    goalWay = busJob.guide(player.pos.x, player.pos.z, x, z);
  };
  const arrived = () => { goal = goalWay = null; guide.hide(); };
  const standOf = (kind: string) => stands.filter((s) => s.bus.type.name === kind).sort((a, b) => Math.hypot(a.x - player.pos.x, a.z - player.pos.z) - Math.hypot(b.x - player.pos.x, b.z - player.pos.z))[0];
  const showJobs = () => {
    const p = player.pos, near = (kind: string) => { const s = standOf(kind); return s ? { note: `${s.name}, ${km(Math.hypot(s.x - p.x, s.z - p.z))}`, go: () => lead(s.bus.pos.x, s.bus.pos.z, `${s.name}: your bus`) } : { note: 'none about' }; };
    const shop = places.closest(p.x, p.z, (q) => q.kind !== 'office'), office = places.all.find((q) => q.kind === 'office');
    const go = (q: Place) => () => lead(q.x, q.z, q.name);
    const fish = !fishing.permit && office ? { note: `permit first: Maligawatta, ${km(Math.hypot(office.x - p.x, office.z - p.z))}`, go: go(office) }
      : fishing.holding && shop ? { note: `sell your catch: ${shop.name}`, go: go(shop) } : { note: 'the pier at Galle Face', go: () => lead(150, 1290, 'Fish from the pier') };
    const stop = trains.stops[0]?.map((s) => ({ ...trains.paths[0].at(s.s, { x: 0, z: 0 }), n: s.name })).concat((city.trains?.stations ?? []).filter((s) => /maradana/i.test(s.n))).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
    menu.show('Jobs', 'Pick one and follow the yellow beam.', [
      { label: 'Fishing', ...fish }, { label: 'Metro bus driver', ...near('metrobus') }, { label: 'SLTB bus driver', ...near('bus') },
      { label: 'Train driver', note: stop ? `front car at ${stop.n}` : '', go: stop && (() => lead(stop.x, stop.z, `${stop.n}: wait for a train, use the front car`)) },
      { label: 'Tuk-tuk taxi', note: 'drive any tuk-tuk', go: () => { const t = parked.filter((v) => v.type.name === 'tuktuk').sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p))[0]; if (t) lead(t.pos.x, t.pos.z, 'Tuk-tuk'); } },
    ], { x: p.x, z: p.z });
  };

  // helipads, the airstrip and what stands on them
  const airfield = new Airfield(city, collision, mask);
  const blast = new Blast();
  scene.add(airfield.group, blast.group);
  bigmap.pads = airfield.pads;
  const LIVERY: [number, number][] = [[0xf2f2ef, 0xb3261e], [0xf4f4f2, 0x1d5fa8], [0x1e2a36, 0xd9a441], [0xe9e6dc, 0x2f6d4a]];
  const fleet: Aircraft[] = airfield.pads.map((p, i) => new Aircraft('heli', p.x, p.y, p.z, p.heading, ...LIVERY[i % LIVERY.length]));
  fleet.push(
    new Aircraft('plane', -1050, 0, 482, Math.PI, 0xf4f4f1, 0xb3261e), new Aircraft('plane', -1032, 0, 482, Math.PI, 0xf4f1e6, 0x1d5fa8),
    new Aircraft('jet', -1078, 0, 494, Math.PI, 0x8f999e, 0x5c676d), new Aircraft('jet', -1093, 0, 494, Math.PI, 0xb3a98d, 0x7a6a4c),
  );
  for (const a of fleet) scene.add(a.group);
  let flying: Aircraft | null = null;
  Boat.lift = water.lift;
  const harbour = new Fleet(mask, collision);
  scene.add(harbour.group);
  bigmap.boats = harbour.mine;
  let sailing: Boat | null = null;
  // drawn once behind the loading screen, so that the first take-off or crash doesn't stall
  let warm = 3;
  const warmMeshes: THREE.Object3D[] = [];
  for (const g of [...fleet.map((a) => a.group), airfield.group, blast.group, harbour.group, fishing.group]) g.traverse((o) => { if (o.frustumCulled) warmMeshes.push(o); });
  for (const o of warmMeshes) o.frustumCulled = false;

  // hard knocks
  const tumble = new Tumble(player, collision, mask);
  tumble.onThud = () => sound.bump(6);
  interiors.onArrive = () => sound.ding();
  let blackout = 0;
  /** the nearest dry land to a point */
  const ashore = (x: number, z: number): [number, number] => {
    for (let d = 0; d < 6000; d += d < 60 ? 4 : 25) for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (isLand(mask, px, pz) && !collision.pointBlocked(px, 0.5, pz)) return [px, pz];
    }
    return [gf?.x ?? 0, gf?.z ?? 0];
  };
  let jHeld = 0, jDone = false;
  let riding: Door | null = null;
  const doorV = new THREE.Vector3();

  const leaveTrain = () => {
    if (!riding) return;
    trainJob.end('You left the train.');
    const d = riding;
    // step down on the side we boarded, or the other side if that one is blocked
    let placed = false;
    for (const side of [d.side, -d.side as 1 | -1]) {
      trains.doorPos({ ...d, side }, doorV, 2.2);
      if (isLand(mask, doorV.x, doorV.z) && !collision.pointBlocked(doorV.x, 0.5, doorV.z)) { player.teleport(doorV.x, doorV.z, 0); placed = true; break; }
    }
    if (!placed) { trains.doorPos(d, doorV, 2.2); player.teleport(doorV.x, doorV.z, 0); }
    player.facing = d.train.pose[d.car].h + (Math.PI / 2) * d.side;
    riding = null;
    trains.riding = null;
  };
  const boardTrain = (d: Door) => {
    riding = d;
    trains.riding = d.train;
    player.vel.set(0, 0);
  };

  const getOut = () => {
    if (!driving) return;
    const v = driving;
    const hx = Math.sin(v.heading), hz = Math.cos(v.heading);
    // step out on the left (kerb side), or the right if the left is blocked, else behind
    let placed = false;
    const off = v.h.r + 0.65;
    for (const side of [1, -1]) {
      const x = v.pos.x + hz * off * side, z = v.pos.z - hx * off * side;
      if (isLand(mask, x, z) && !collision.pointBlocked(x, 0.5, z)) { player.teleport(x, z); placed = true; break; }
    }
    if (!placed) player.teleport(v.pos.x - hx * (v.h.half + v.h.r + 0.7), v.pos.z - hz * (v.h.half + v.h.r + 0.7));
    player.facing = v.heading;
    v.speed = 0;
    driving = null;
    character.seated = false;
    character.ride = null;
    character.root.visible = true;
    taxi.leftVehicle();
  };
  const getIn = (v: Vehicle) => {
    if (v.fallen) v.standUp();
    driving = v;
    character.seated = !v.h.stand;
    player.vel.set(0, 0);
    if (LINES.some((l) => l.kind === v.type.name) && !busJob.active) wallet.toast(touch.active ? 'Open ☰ and choose the bus route to start work.' : 'Press J to choose a route and start work.', 6);
  };
  // take a vehicle out of traffic: the driver gets out and runs off, the vehicle is yours.
  // Vehicles you leave behind stay where you left them (the oldest far-away ones are cleared up).
  const MAX_TAKEN = 8;
  const takeFromTraffic = (a: Agent) => {
    const info = traffic.take(a);
    const v = new Vehicle(info.type, info.color);
    v.place(info.x, info.z, info.heading);
    v.taken = true;
    scene.add(v.group);
    parked.push(v);
    // the driver climbs out on the right (right-hand drive), riders hop off to the side
    const side = v.h.leans ? 0.8 : v.h.r + 0.6;
    const rx = -Math.cos(v.heading), rz = Math.sin(v.heading);
    peds.dropAt(v.pos.x + rx * side, v.pos.z + rz * side, player.pos.x, player.pos.z);
    const taken = parked.filter((p) => p.taken && p !== v);
    if (taken.length >= MAX_TAKEN) {
      const far = taken.sort((p, q) => q.pos.distanceTo(player.pos) - p.pos.distanceTo(player.pos))[0];
      scene.remove(far.group);
      (far.body.material as THREE.Material).dispose();
      parked.splice(parked.indexOf(far), 1);
    }
    getIn(v);
  };
  const tidyParked = () => {
    const taken = parked.filter((p) => p.taken && p !== driving);
    if (taken.length <= MAX_TAKEN) return;
    const far = taken.sort((p, q) => q.pos.distanceTo(player.pos) - p.pos.distanceTo(player.pos))[0];
    scene.remove(far.group);
    (far.body.material as THREE.Material).dispose();
    parked.splice(parked.indexOf(far), 1);
  };
  // somebody else's two-wheeler, hit hard: the rider comes off, the bike slides away on its side
  traffic.onThrown = (a, vx, vz, _fx, _fz, closing) => {
    const info = traffic.take(a), v = new Vehicle(info.type, info.color), l = Math.hypot(vx, vz) || 1;
    v.place(info.x, info.z, info.heading);
    v.taken = true;
    scene.add(v.group);
    parked.push(v);
    v.topple(vx * 0.8, vz * 0.8);
    tidyParked();
    peds.throwAt(info.x + (vx / l) * 0.9, info.z + (vz / l) * 0.9, vx * 1.05, vz * 1.05, closing);
  };
  /** the player comes off a two-wheeler */
  const throwOff = (vx: number, vz: number, force: number) => {
    const v = driving;
    if (!v) return;
    const x = v.pos.x, z = v.pos.z;
    getOut();
    player.teleport(x, z, 0.75);
    v.topple(vx * 0.55, vz * 0.55);
    tumble.start(vx * 0.8, vz * 0.8, 2.6 + Math.min(2.6, force * 0.13), force);
    sound.bump(force);
  };
  const takeOff = (a: Aircraft) => { tumble.active = false; blackout = 0; flying = a; player.vel.set(0, 0); follow.yaw = a.heading + Math.PI; };
  const takeHelm = (b: Boat) => { sailing = b; player.vel.set(0, 0); player.facing = b.heading; follow.yaw = b.heading + Math.PI; };
  /** ashore if there is land beside the boat */
  const leaveBoat = () => {
    if (!sailing) return;
    const at = sailing.landing(mask, collision);
    if (at) player.teleport(at[0], at[1], 0);
    else {
      // over the side and into the water
      const b = sailing, w = b.spec.beam + 1.2, hx = Math.sin(b.heading), hz = Math.cos(b.heading);
      const s = isLand(mask, b.pos.x + hz * w, b.pos.z - hx * w) ? -1 : 1;
      player.teleport(b.pos.x + hz * w * s, b.pos.z - hx * w * s, 0.6);
      player.onGround = false;
    }
    sailing.speed = 0;
    sailing = null;
  };
  /** straight off, back to the shore (respawn, fast travel) */
  const abandonBoat = () => { if (sailing) { sailing.reset(); sailing = null; } };
  const leaveAircraft = () => {
    if (!flying) return;
    const a = flying;
    let done = false;
    for (const [x, z] of a.exits()) {
      const g = collision.groundAt(x, z, a.pos.y, 0.5);
      if (Math.abs(g - a.pos.y) > 1.2 || (g < 0.5 && !isLand(mask, x, z)) || collision.pointBlocked(x, g + 0.5, z)) continue;
      player.teleport(x, z, g); done = true; break;
    }
    if (!done) player.teleport(a.pos.x, a.pos.z, a.pos.y);
    player.facing = a.heading;
    a.throttle = 0; a.speed = 0; a.vy = 0;
    flying = null;
    character.root.visible = true;
  };
  const crash = (a: Aircraft, sea: boolean) => {
    blast.fire(a.pos, a.kind === 'jet' ? 9 : 6.5);
    if (sea) a.pos.y = -30;
    a.wreck();
    sound.boom();
    flying = null;
    character.root.visible = true;
    const [x, z] = ashore(a.pos.x, a.pos.z);
    player.teleport(x, z, 0);
    tumble.active = false;
    blackout = 3.2;
    $('crash-text').textContent = sea ? 'You came down in the water' : 'You crashed';
    $('crash').classList.add('show');
  };

  spawnAt();
  // full-detail buildings around the start point before the first frame
  buildings.update(player.pos.x, player.pos.z, 99);

  const travel = (x: number, z: number) => {
    if (!isLand(mask, x, z)) return;
    getOut();
    leaveTrain();
    abandonBoat();
    if (flying) { flying.reset(); flying = null; character.root.visible = true; }
    tumble.active = false;
    fishing.stop(); menu.close();
    player.teleport(x, z, 0);
    collision.resolve(player.pos, 0.4, 0);
    buildings.update(x, z, 99);
    bigmap.hide();
    input.free = input.wantLock = true;
    input.lock();
  };
  bigmap.onTravel = travel;

  // time of day: start late afternoon; a whole game day lasts 20 real minutes (T for 10x faster)
  const today = new Date();
  const dayOfYear = Math.floor((Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) - Date.UTC(today.getFullYear(), 0, 0)) / 864e5);
  let minutes = 16 * 60 + 30;
  const DAY_RATE = 1440 / 1200; // game minutes per real second
  let timeRate = DAY_RATE;

  // overlays
  const start = $('start');
  const loading = $('loading');
  setLoading(touch.active ? 'Tap to play' : 'Press any key to start', 1);
  loading.classList.add('ready');
  // pause: Esc pauses and Esc resumes; any key (or a click) starts the game, so no clicking is needed
  let started = false;
  let paused = true;
  let pausedAt = 0;
  const setPaused = (p: boolean) => {
    paused = p;
    if (p) pausedAt = performance.now();
    start.classList.toggle('show', p);
    if (started) {
      $('start-title').textContent = 'Paused';
      $('start-sub').textContent = touch.active ? 'Tap to continue' : 'Press Esc to continue';
    }
    const playing = !p && !bigmap.open;
    input.free = playing;
    input.wantLock = playing;
    if (playing) { sound.unlock(); input.lock(); }
    else input.unlock();
  };
  let wasLocked = false;
  const resume = () => {
    if (!started) {
      loading.classList.add('hidden');
      setTimeout(() => loading.remove(), 700);
    }
    if (!started && touch.active) {
      // more room to play, where the browser allows it (iPhones don't)
      document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
    }
    started = true;
    setPaused(false);
  };
  touch.onPause = () => setPaused(true);
  $('map-close').addEventListener('click', () => input.tap('KeyM'));
  // switching to another app
  document.addEventListener('visibilitychange', () => { if (document.hidden && touch.active && started && !paused) setPaused(true); });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') {
      if (!started || bigmap.open) return;
      if (paused) { if (performance.now() - pausedAt > 250) setPaused(false); }
      else setPaused(true);
      return;
    }
    if (!started && !e.repeat) resume();
  });
  trains.onHorn = (x, z, long) => sound.trainHorn(Math.max(0, 1 - Math.hypot(x - player.pos.x, z - player.pos.z) / 350), long);
  traffic.onHonk = (d, type) => sound.horn(VEHICLE_TYPES[type].name, Math.max(0, 1 - d / 45) * 0.7, 0.94 + Math.random() * 0.12);
  loading.addEventListener('click', resume);
  start.addEventListener('click', resume);
  // left mouse also punches (F on the keyboard)
  let punchQueued = false;
  // a click while the mouse isn't captured captures it (without the lock, turning stops when the
  // cursor reaches the edge of the screen); otherwise it punches
  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !started || paused || bigmap.open) return;
    if (!input.locked) input.lock();
    else punchQueued = true;
  });
  // places of worship are exploration only (PRD section 9): no fighting in or around them
  const worship = ['redmosque', 'gangaramaya', 'seemamalaka', 'wolvendaal', 'stanthonys', 'stlucias', 'ponnambalavaneswaram', 'kathiresan', 'dewatagaha', 'sambodhi']
    .map((id) => city.landmarks.find((l) => l.id === id)).filter((l): l is NonNullable<typeof l> => !!l);
  const nearWorship = (x: number, z: number) => worship.some((l) => Math.hypot(l.x - x, l.z - z) < 120);
  let punchCd = 0;
  document.addEventListener('pointerlockchange', () => {
    // the browser releases the pointer itself when Esc is pressed: treat that as pausing
    const locked = document.pointerLockElement === canvas;
    if (!locked && started && !paused && !bigmap.open && wasLocked) setPaused(true);
    wasLocked = locked;
  });

  // keep the drawing buffer in sync with the canvas size (also covers a page loaded while hidden)
  const size = new THREE.Vector2();
  const fitCanvas = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.getSize(size);
    if (w > 0 && h > 0 && (size.x !== w || size.y !== h)) {
      renderer.setSize(w, h, false);
      post.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
  };

  const timer = new THREE.Timer();
  timer.connect(document);
  let fpsT = 0, fpsN = 0;
  let windT = 0;
  const skyTint = new THREE.Color();
  const camFwd = new THREE.Vector3(), cabV = new THREE.Vector3(), handV = new THREE.Vector3();
  /** which way the rod points, and how long the player has been trying to walk off */
  let rodH = 0, rodT = 0;

  renderer.setAnimationLoop(() => {
    timer.update();
    // while paused the world stands still: no time passes and key presses are ignored
    if (paused) { input.clearFrame(); punchQueued = false; }
    const dt = paused ? 0 : Math.min(timer.getDelta(), 0.05);
    const t = timer.getElapsed();
    fitCanvas();

    if (input.wasPressed('KeyM')) {
      if (bigmap.open) { bigmap.hide(); input.free = input.wantLock = true; input.lock(); }
      else { bigmap.show(player.pos.x, player.pos.z, player.facing); input.free = input.wantLock = false; input.unlock(); }
    }
    if (input.wasPressed('KeyH')) $('help').classList.toggle('show');
    // J: a tap skips the current fare, holding it turns taxi jobs on or off
    const busy = driving && LINES.some((l) => l.kind === driving!.type.name) ? driving : null;
    if (!paused && input.wasPressed('KeyK')) { if (menu.open) menu.close(); else showJobs(); }
    if (!paused) menu.update((c) => input.wasPressed(c), player.pos.x, player.pos.z);
    if (busy) { if (input.wasPressed('KeyJ')) { if (menu.open) menu.close(); else busJob.choose(busy); } }
    else if (input.isDown('KeyJ')) {
      jHeld += dt;
      if (jHeld >= 0.6 && !jDone) { taxi.toggle(); jDone = true; }
    } else {
      if (jHeld > 0 && !jDone) taxi.skip();
      jHeld = 0; jDone = false;
    }
    if (input.wasPressed('KeyO')) {
      const o = character.setOutfit(character.outfit + 1);
      try { localStorage.setItem('seeColombo.outfit', String(character.outfit)); } catch { /* storage blocked */ }
      $('banner').textContent = o.name;
      $('banner').classList.add('show');
      outfitBannerT = 2;
    }
    if (input.wasPressed('KeyG')) {
      quality = quality === 'high' ? 'low' : 'high';
      saveQuality(quality);
      applyQuality(quality, renderer, post, env.sun);
      crowdDetail();
      $('banner').textContent = `Graphics: ${quality === 'high' ? 'High' : 'Low'}`;
      $('banner').classList.add('show');
      outfitBannerT = 2;
    }
    if (outfitBannerT > 0 && (outfitBannerT -= dt) <= 0) $('banner').classList.remove('show');
    if (input.wasPressed('KeyT')) { timeRate = timeRate === DAY_RATE ? DAY_RATE * 10 : DAY_RATE; $('clock').classList.toggle('fast', timeRate > DAY_RATE); }
    if (input.wasPressed('BracketRight')) minutes += 60;
    if (input.wasPressed('BracketLeft')) minutes -= 60;
    if (input.wasPressed('KeyR')) { getOut(); leaveTrain(); abandonBoat(); if (flying) { flying.reset(); flying = null; character.root.visible = true; } tumble.active = false; fishing.stop(); menu.close(); spawnAt(); }
    if (input.wasPressed('KeyN')) sound.setMuted(!sound.muted);
    minutes = ((minutes + dt * timeRate) % 1440 + 1440) % 1440;

    // get in / out of a tuk-tuk
    let nearTuk: Vehicle | null = null;
    let nearCar: Agent | null = null;
    const free = !driving && !riding && !flying && !sailing && !tumble.active && blackout <= 0 && !fishing.busy;
    let nearAir: Aircraft | null = null;
    if (free) { let bd = 3; for (const a of fleet) { if (a.wreckT > 0) continue; const d = a.distanceTo(player.pos); if (d < bd) { bd = d; nearAir = a; } } }
    if (free && !interiors.inside && player.pos.y < 1) {
      let bd = 1.8;
      for (const tk of parked) {
        const d = tk.distanceTo(player.pos.x, player.pos.z);
        if (d < bd) { bd = d; nearTuk = tk; }
      }
      if (!nearTuk && !nearWorship(player.pos.x, player.pos.z)) nearCar = traffic.nearest(player.pos.x, player.pos.z, 1.6);
    }
    const nearBoat = free && !interiors.inside && player.pos.y < 1.5 ? harbour.nearest(player.pos) : null;
    // looked for only when it could be used
    const slow = !!sailing && Math.abs(sailing.speed) < 2.5 && !fishing.busy, canLand = slow && !!sailing!.landing(mask, collision);
    const nearPlace = free && !interiors.inside && player.pos.y < 1 && !menu.open ? places.near(player.pos.x, player.pos.z) : null;
    // water within a cast: from the shore the way you face, from a boat over the side
    let cast: Spot | null = null, castH = 0;
    if (free && player.onGround && !player.swimming && !interiors.inside && player.pos.y < 1.5) cast = Fishing.spot(mask, player.pos.x, player.pos.z, castH = player.facing);
    else if (sailing && sailing.kind !== 'ship' && !fishing.busy && Math.abs(sailing.speed) < 1.2) {
      castH = sailing.heading + Math.PI / 2;
      if (!(cast = Fishing.spot(mask, sailing.pos.x, sailing.pos.z, castH, sailing.spec.beam + 1))) cast = Fishing.spot(mask, sailing.pos.x, sailing.pos.z, castH += Math.PI, sailing.spec.beam + 1);
    }
    const nearTrain = free && !interiors.inside && player.pos.y < 1 ? trains.nearDoor(player.pos.x, player.pos.z) : null;
    const trainStopped = !!riding && Math.abs(riding.train.speed) < 0.3;
    const enterKey = input.wasPressed('Enter') || input.wasPressed('NumpadEnter') || input.wasPressed('KeyE');
    const canDrive = nearTrain?.car === 0;
    if (enterKey && !paused) {
      if (fishing.busy) { /* strikes, in fishing.update */ }
      else if (menu.open) menu.close();
      else if (riding) { if (trainStopped) leaveTrain(); }
      else if (flying) { if (flying.canLeave) leaveAircraft(); }
      else if (sailing) { if (slow) leaveBoat(); }
      else if (!free) { if (driving && Math.abs(driving.speed) < (driving.h.leans ? 4 : 2.5)) getOut(); }
      else if (interiors.atLift) interiors.call();
      else if (nearAir) takeOff(nearAir);
      else if (nearTrain) { boardTrain(nearTrain); if (canDrive) trainJob.begin(nearTrain.train); }
      else if (nearPlace) fishing.counter(nearPlace);
      else if (nearTuk) getIn(nearTuk);
      else if (nearBoat) takeHelm(nearBoat);
      else if (nearCar) takeFromTraffic(nearCar);
    }
    else if (!paused && cast && input.wasPressed('KeyB')) { rodH = castH; rodT = 0; if (fishing.cast(cast)) player.vel.set(0, 0); }
    const carLabel = nearCar ? VEHICLE_TYPES[nearCar.type].label : '';
    if (interiors.inLift && !paused) for (let i = 0; i < interiors.inLift.stops.length; i++) if (input.wasPressed(`Digit${i + 1}`) || input.wasPressed(`Numpad${i + 1}`)) interiors.press(i);
    const promptText = free && interiors.atLift ? 'Call the lift' : nearAir ? `Fly the ${nearAir.label}` : nearTrain ? (canDrive ? 'Drive the train (job)' : 'Board the train') : nearPlace ? (nearPlace.kind === 'office' ? `${nearPlace.name}: permits` : `${nearPlace.name}: ${fishing.holding ? 'sell your fish' : 'fish counter'}`) : nearTuk ? `Get on the ${nearTuk.type.label}`
      : nearBoat ? `${player.swimming ? 'Climb aboard' : 'Board'} the ${nearBoat.label}` : canLand ? 'Go ashore' : slow ? 'Go for a swim' : nearCar ? `Take the ${carLabel}` : trainStopped ? 'Get off the train' : '';
    const hint = [promptText && `<b>Enter</b> ${promptText}`, cast && '<b>B</b> Fish here'].filter(Boolean).join(' &nbsp; ');
    if (hint && $('prompt').dataset.t !== hint) $('prompt').innerHTML = $('prompt').dataset.t = hint;
    $('prompt').classList.toggle('show', !!hint && !bigmap.open && !menu.open);
    // the buttons in the lift
    const lift = free ? interiors.inLift : null, liftKey = lift ? `${interiors.inside}${lift.moving ? 'm' : lift.at}` : '';
    if (lift && $('lift').dataset.t !== liftKey) {
      $('lift').dataset.t = liftKey;
      $('lift').innerHTML = lift.moving ? '<i>Going…</i>' : lift.stops.map((q, i) => `<span data-floor="${i + 1}" class="${i === lift.at ? 'here' : ''}"><b>${i + 1}</b>${q.name}</span>`).reverse().join('');
    }
    if (!lift) $('lift').dataset.t = '';
    $('lift').classList.toggle('show', !!lift && !bigmap.open);
    $('mousehint').classList.toggle('show', started && !paused && !bigmap.open && !input.locked && !touch.active);
    touch.update({
      mode: flying ? flying.kind : fishing.busy ? 'fish' : driving ? 'drive' : sailing ? 'boat' : riding ? (trainJob.train ? 'cab' : 'train') : player.swimming ? 'swim' : 'foot', prompt: menu.open ? '' : promptText || (cast && !sailing ? 'Fish here' : ''), key: promptText ? 'Enter' : 'KeyB',
      canLeave: flying ? flying.canLeave : sailing ? slow : driving ? Math.abs(driving.speed) < (driving.h.leans ? 4 : 2.5) : false, taxi: driving?.type.name === 'tuktuk' || !!busy,
    }, started && !paused && !bigmap.open);

    const others: Circle[] = trains.circles();
    const trainCount = others.length;
    for (const tk of parked) if (tk !== driving) tk.circles(others);
    const people = peds.circles();
    collision.indoors = !driving;
    interiors.exposure = renderer.toneMappingExposure;
    interiors.update(dt, player, camera);

    if (!bigmap.open && !paused) {
      if (driving) {
        // momentum: hitting traffic shoves it by mass, hitting people knocks them down
        const sp = driving.speed, hx = Math.sin(driving.heading), hz = Math.cos(driving.heading);
        const calm = nearWorship(driving.pos.x, driving.pos.z);
        let hit = 0;
        const knocks = Math.abs(sp) > 4.5; // slower than that, people just stand in the way
        if (Math.abs(sp) > 2 && !calm) {
          const reach = driving.h.half + driving.h.r * 0.5, rr = driving.h.r * 1.1;
          const fx = driving.pos.x + hx * Math.sign(sp) * reach, fz = driving.pos.z + hz * Math.sign(sp) * reach;
          const ram = traffic.ram(fx, fz, rr, hx * sp, hz * sp, driving.mass + 0.08);
          if (ram.impact > 0) { driving.speed *= 1 - ram.loss * 0.8; hit = Math.max(hit, ram.impact); }
          const n = knocks ? peds.hitAt(fx, fz, rr + 0.1, driving.pos.x, driving.pos.z, Math.abs(sp) * 0.9) : 0;
          if (n) { driving.speed *= Math.pow(driving.mass > 1 ? 0.97 : driving.mass < 0.3 ? 0.6 : 0.88, n); hit = Math.max(hit, driving.h.leans ? Math.abs(sp) * 0.7 : 3); }
        }
        // slow or near a place of worship: people and cars are solid as before
        const solid = knocks && !calm ? others.slice() : others.concat(people);
        for (const a of fleet) a.circles(solid, 0);
        const impact = driving.drive(dt, input, collision, mask, traffic.circles(solid));
        const knock = Math.max(impact, hit);
        if (knock > 3) { sound.bump(knock); taxi.bump(knock); busJob.bump(knock); }
        if (input.wasPressed('KeyQ')) sound.horn(driving.type.name);
        player.pos.set(driving.pos.x, 0, driving.pos.z);
        // on two wheels a hard crash throws you off; small bumps only stop you
        if (driving.h.leans) {
          const by = traffic.striking(driving.pos.x, driving.pos.z, 0.4);
          if (by) throwOff(by.vx * 0.9 + hx * sp * 0.3, by.vz * 0.9 + hz * sp * 0.3, by.speed);
          else if (knock > HARD_HIT) throwOff(hx * sp, hz * sp, knock);
        }
      } else if (flying) {
        const hit = flying.fly(dt, input, collision, mask, city.bounds);
        player.pos.copy(flying.pos);
        if (hit > 0) crash(flying, hit === 100);
      } else if (sailing) {
        if (fishing.busy && input.axis().f) fishing.stop('You packed up your rod.');
        const hit = sailing.sail(dt, input, mask, harbour.boats, city.bounds);
        if (hit > 1.5) sound.bump(Math.min(16, hit * 1.2));
        if (input.wasPressed('KeyQ')) sound.horn(sailing.spec.horn);
        player.pos.copy(sailing.pos);
        player.facing = sailing.heading;
      } else if (blackout > 0) {
        if ((blackout -= dt) < 1.4 && !tumble.active && $('crash').classList.contains('show')) { $('crash').classList.remove('show'); tumble.start(0, 0, 0.4, 14); }
      } else if (tumble.active) tumble.update(dt);
      else if (fishing.busy) {
        // stands still; walking off packs the rod away
        const { f, r } = input.axis();
        rodT = f || r ? rodT + dt : 0;
        if (rodT > 0.35) fishing.stop('You packed up your rod.');
        player.facing = rodH;
      } else if (!riding) {
        const solid: Circle[] = player.pos.y < 1.6 && !interiors.inside ? traffic.circles(others.concat(people)) : interiors.circles(player.pos.x, player.pos.y, player.pos.z);
        for (const a of fleet) a.circles(solid, player.pos.y);
        if (player.pos.y < 1.5) for (const b of harbour.boats) if (Math.hypot(b.pos.x - player.pos.x, b.pos.z - player.pos.z) < b.spec.half + 12) b.circles(solid);
        player.update(dt, input, follow.yaw, solid);
        if (player.splash) { sound.splash(player.splash); player.splash = 0; }
        const by = player.pos.y < 1 && !interiors.inside ? traffic.striking(player.pos.x, player.pos.z, 0.35) : null;
        if (by) { sound.bump(by.speed); tumble.start(by.vx * 0.8, by.vz * 0.8, 2 + by.speed * 0.15, by.speed); }
        else if (player.landed > 15) { sound.bump(player.landed); tumble.start(player.vel.x, player.vel.y, 0.6, player.landed); }
        player.landed = 0;
        punchCd = Math.max(0, punchCd - dt);
        if ((input.wasPressed('KeyF') || punchQueued) && punchCd <= 0 && player.onGround && !player.swimming && character.punch()) {
          punchCd = 0.45;
          if (!nearWorship(player.pos.x, player.pos.z)) {
            const fx = Math.sin(player.facing), fz = Math.cos(player.facing);
            const n = peds.hitAt(player.pos.x + fx * 0.9, player.pos.z + fz * 0.9, 0.55, player.pos.x, player.pos.z, 3);
            if (n) sound.bump(2.5);
          }
        }
      }
    }
    if (!paused) {
      for (const tk of parked) if (tk !== driving) tk.coast(dt, collision, mask);
      for (const a of fleet) if (a !== flying) a.idle(dt);
      blast.update(dt);
      harbour.update(dt, sailing, camera.position, env.night, !!warm);
      airfield.update(dt, env.night);
      if (!warm) for (const a of fleet) a.group.visible = a === flying || a.pos.distanceToSquared(camera.position) < 900 * 900;
    }
    if (riding) {
      trains.doorPos(riding, doorV);
      player.pos.set(doorV.x, 0, doorV.z);
    }
    const ridePose = riding?.train.pose[riding.car];
    const fly = flying as Aircraft | null, boat = sailing as Boat | null;
    const drivingState = fly ? { heading: fly.heading, speed: fly.speed, size: fly.size, climb: -fly.pitch * 0.7, still: !fly.onGround } : driving ? { heading: driving.heading, speed: driving.speed, size: Math.max(0, driving.h.half - 0.75) }
      : boat ? { heading: boat.heading, speed: boat.speed, size: boat.size }
      : riding && ridePose ? { heading: ridePose.h, speed: riding.train.speed, size: trainJob.train ? 5 : 0 } : undefined;
    if (!bigmap.open) follow.update(dt, input, driving ? driving.pos : riding && trainJob.train ? cabV.set(ridePose!.x, 1.2, ridePose!.z) : riding ? doorV : player.pos, drivingState);
    if (boat) sound.engine(boat.spec.tone > 0, (Math.abs(boat.speed) / boat.spec.max) * 16, input.axis().f ? 1 : 0, boat.spec.tone);
    else sound.engine(!!driving && driving.h.engine, driving?.speed ?? 0, driving && input.axis().f > 0 ? 1 : 0);

    sound.aircraft(fly?.kind ?? (boat ? 'sea' : null), fly ? fly.spin * (0.55 + 0.45 * fly.throttle) : boat ? 0.15 + Math.min(1, Math.abs(boat.speed) / 14) * 0.85 : 0);
    character.swim = player.swimming && free ? Math.min(1, player.vel.length() / 2.9) : null;
    character.rod = fishing.pose;
    if (!fly && !driving) character.root.visible = !trainJob.train;
    character.fall = tumble.active ? tumble.pose : null;
    if (fly) character.root.visible = false;
    else if (driving) {
      character.root.visible = !driving.h.closed;
      const pose = 'ride' in character ? driving.ridePose : null;
      if (pose) {
        character.ride = pose;
        character.rideSpeed = driving.speed;
        driving.frame(character.root);
      } else {
        character.root.position.copy(driving.seat());
        character.root.rotation.set(0, driving.heading, 0);
      }
    } else if (boat) {
      boat.helm(character.root);
      if (fishing.busy) character.root.rotateY(rodH - boat.heading);
    } else if (riding && ridePose) {
      // standing in the open doorway, looking out
      character.root.position.copy(doorV);
      character.root.rotation.set(0, ridePose.h + (Math.PI / 2) * riding.side, 0);
    } else {
      character.root.position.copy(player.pos);
      character.root.rotation.set(0, player.facing, 0);
    }
    character.root.updateMatrixWorld();
    fishing.update(dt, input, fishing.busy && !fly && !driving && !riding && !tumble.active && blackout <= 0 && !player.swimming ? character.root.localToWorld(handV.copy(ROD_HAND)) : null, rodH, !!warm);
    character.animate(dt, riding || boat || player.swimming || fishing.busy ? 0 : player.vel.length(), riding || boat ? true : player.onGround, player.velY, player.sprinting);
    $('speed').classList.toggle('show', !!driving || !!riding || !!fly || !!boat);
    if (fly) {
      $('speed-val').textContent = String(Math.round(fly.groundSpeed * 3.6));
      const keys = fly.kind === 'heli' ? (fly.onGround ? 'Hold Space to lift off · Enter get out' : 'Space up · C down · W/S forward, back · A/D turn') : fly.onGround ? 'W throttle · S brake · A/D steer · Space take off once fast enough · Enter get out' : `Space climb · C dive · A/D turn · W/S throttle${fly.kind === 'jet' ? ' · Shift afterburner' : ''}`;
      $('drive-keys').textContent = `${Math.round(fly.altitude)} m up · ${fly.kind === 'heli' ? '' : `throttle ${Math.round(fly.throttle * 100)}% · `}${fly.turningBack ? 'edge of the map, turning back · ' : ''}${keys}`;
    }
    if (boat) {
      $('speed-val').textContent = String(Math.round(Math.abs(boat.speed) * 3.6));
      $('drive-keys').textContent = `${boat.atEdge ? 'as far as the map goes · ' : ''}${touch.active ? '' : `W ahead · S astern · A/D steer · Space stop · Q horn${canLand ? ' · Enter go ashore' : slow ? ' · Enter swim' : ''}${cast ? ' · B fish' : ''}`}`;
    }
    if (driving) $('speed-val').textContent = String(Math.round(Math.abs(driving.speed) * 3.6));
    if (riding) {
      $('speed-val').textContent = String(Math.round(Math.abs(riding.train.speed) * 3.6));
      const tr = riding.train;
      const info = tr.state === 'dwell' || tr.stopName === 'End of the map'
        ? `${tr.stopName}${touch.active ? '' : ' · E get off'}` : `Next: ${trains.nextStopName(tr)} · stops at every station`;
      $('drive-keys').textContent = !trainJob.train ? info : touch.active ? '' : `W power · S brake · Space hard brake · Q horn${trainStopped ? ' · Enter get off' : ''}`;
    } else if (driving) $('drive-keys').textContent = 'W/S throttle · A/D steer · Space brake · Q horn · Enter get out' + (driving.type.name === 'tuktuk' ? (taxi.enabled ? ' · J skip fare (hold: jobs off)' : ' · hold J for taxi jobs') : busy ? (busJob.active ? ' · J end the shift' : ' · J choose a route') : '');

    if (touch.active && !riding && !boat) {
      $('drive-keys').textContent = !fly ? '' : `${Math.round(fly.altitude)} m up${fly.kind === 'heli' ? '' : ` · throttle ${Math.round(fly.throttle * 100)}%`}${fly.turningBack ? ' · edge of the map, turning back' : !fly.onGround ? '' : fly.kind === 'heli' ? ' · hold Up to lift off' : ' · stick up for speed, then Up'}`;
    }

    camFwd.set(-Math.sin(follow.yaw), 0, -Math.cos(follow.yaw));
    // the vehicle you're in is solid to traffic and people along its whole length (a bus is 11 m)
    const mine = driving ? driving.circles() : [];
    const myR = driving ? Math.min(driving.reach, 1.6) : 0.45;
    furniture.update(dt, env.night);
    traffic.update(dt, driving ? driving.pos : player.pos, myR, camFwd, others.concat(people, peds.crossers(), mine));
    peds.hour = minutes / 60;
    peds.update(dt, driving ? driving.pos : player.pos, myR, camFwd, driving && { x: driving.pos.x, z: driving.pos.z, heading: driving.heading, speed: driving.speed }, streetDensity(minutes / 60), others.slice(0, trainCount).concat(mine), camera, traffic);
    // the trains watch for the player and cars on the line
    const onLine: Circle[] = riding ? [] : driving ? driving.circles() : [{ x: player.pos.x, z: player.pos.z, r: 0.45 }];
    traffic.circles(onLine);
    for (let i = trainCount; i < others.length; i++) onLine.push(others[i]);
    if (!paused) trainJob.update(dt, input);
    if (trainJob.train && input.wasPressed('KeyQ')) trains.horn(trainJob.train);
    trains.update(dt, onLine);

    contact.begin();
    for (const a of traffic.agents) if (a.edge >= 0) contact.add(a.x, a.z, a.heading, VEHICLE_TYPES[a.type].width / 2, VEHICLE_TYPES[a.type].len / 2);
    for (const tk of parked) contact.add(tk.pos.x, tk.pos.z, tk.heading, tk.type.width / 2, tk.type.len / 2);
    for (const p of people) contact.add(p.x, p.z, 0, 0.3, 0.3, 0.45);
    if (!driving && !riding && !sailing && !player.swimming && player.pos.y < 0.5) contact.add(player.pos.x, player.pos.z, 0, 0.32, 0.32, 0.5 * (1 - player.pos.y * 2));
    contact.end();

    env.update(minutes, dayOfYear, player.pos, camera.position);
    buildings.setNight(env.night);
    buildings.setSun(env.sunDir);
    // stream building detail around you (more per frame when you're moving fast), cull far trees and lamps
    const focus = driving ? driving.pos : player.pos;
    buildings.update(focus.x, focus.z, (driving && Math.abs(driving.speed) > 15) || (fly && fly.groundSpeed > 15) || (boat && boat.speed > 15) ? 2 : 1);
    trees.update(focus.x, focus.z, windT += dt);
    cullByDistance(trees.far, focus.x, focus.z, 650, 180);
    cullByDistance(furniture.group, focus.x, focus.z, 1200, 200);
    // building stand-ins this far out are lost in the haze
    cullByDistance(buildings.group, focus.x, focus.z, 4500);
    cullByDistance(lamps.group, focus.x, focus.z, 700);
    lamps.update(dt, env.night, player.pos);
    planes.update(dt, player.pos, env.night);
    setVehicleNight(THREE.MathUtils.smoothstep(env.night, 0.3, 0.8));
    post.update(env.night);
    if (driving && headlight.parent !== driving.group) {
      const front = driving.h.half + driving.h.r;
      headlight.position.set(0, driving.h.leans ? 0.95 : 0.85, front);
      headlight.target.position.set(0, 0, front + 14);
      driving.group.add(headlight, headlight.target);
    }
    if (!driving && headlight.parent !== scene) scene.add(headlight, headlight.target);
    // a soft beam: enough to see the road ahead without washing out whatever is next to you
    headlight.intensity = driving ? THREE.MathUtils.smoothstep(env.night, 0.3, 0.8) * (driving.h.leans ? 5 : driving.h.half > 2 ? 16 : 12) : 0;
    landmarks.update(t, env.night, camera.position);
    towers.update(env.night);
    places.update(env.night);
    itc.update(env.night, camera.position.x, camera.position.z);
    water.follow(camera.position, harbour.boats.map((b) => ({ x: b.pos.x, z: b.pos.z, r: b.spec.half })));
    water.uniforms.uTime.value = t;
    water.uniforms.uSunDir.value.copy(env.sunDir);
    water.uniforms.uSunColor.value.copy(env.sunColor);
    skyTint.copy(env.horizon).lerp(new THREE.Color(0.55, 0.7, 0.85), 0.4 * (1 - env.night));
    water.uniforms.uSkyColor.value.copy(skyTint);
    water.uniforms.uFogColor.value.copy(env.horizon);
    water.uniforms.uFogDensity.value = env.fog.density;

    const wet = boat || (player.swimming && free) ? player.pos : null;
    hud.water = !wet || isLand(mask, wet.x, wet.z) ? '' : wet.x > 2900 ? 'Kelani River' : wet.x > 100 && wet.z < -450 && wet.z > -3000 ? 'Colombo Harbour' : wet.x > 480 && wet.z > 200 && wet.z < 2200 ? 'Beira Lake' : 'Indian Ocean';
    hud.update(dt, player.pos.x, player.pos.z, minutes);
    taxi.update(dt, {
      tuk: driving && driving.type.name === 'tuktuk' ? { x: driving.pos.x, z: driving.pos.z, heading: driving.heading, speed: driving.speed } : null,
      px: player.pos.x, pz: player.pos.z,
    });
    busJob.update(dt, driving, player.pos.x, player.pos.z);
    // buses go back to their stands once you've left them behind
    if ((standT += dt) > 5) {
      standT = 0;
      for (const s of stands) if (s.bus !== driving && !busJob.active && Math.hypot(s.bus.pos.x - s.x, s.bus.pos.z - s.z) > 20 && Math.hypot(player.pos.x - s.x, player.pos.z - s.z) > 200 && s.bus.pos.distanceTo(player.pos) > 200) s.bus.place(s.x, s.z, s.h);
    }
    if (goal) {
      const d = Math.hypot(goal.x - player.pos.x, goal.z - player.pos.z);
      guide.update(player.pos.x, player.pos.z);
      if (!wallet.busy) wallet.panel(goal.label, `${km(d)} away · follow the yellow beam`);
      if (d < (driving ? 16 : 6) || busJob.active || trainJob.train) arrived();
      else if ((goalT += dt) > 4) {
        goalT = 0;
        let off = Infinity;
        if (goalWay) for (let i = 0; i < goalWay.length; i += 2) off = Math.min(off, Math.hypot(goalWay[i] - player.pos.x, goalWay[i + 1] - player.pos.z));
        if (off > 70) goalWay = busJob.guide(player.pos.x, player.pos.z, goal.x, goal.z);
      }
    }
    wallet.update(dt);
    minimap.route = bigmap.route = busJob.route?.path ?? goalWay;
    bigmap.goal = busJob.active ? busJob.beacon : goal;
    const next = busJob.active ? [{ x: busJob.beacon.x, z: busJob.beacon.z, color: '#35c2ff' }] : goal ? [{ x: goal.x, z: goal.z, color: '#ffc928' }] : [];
    minimap.markers = fly ? airfield.pads.filter((p) => Math.hypot(p.x - player.pos.x, p.z - player.pos.z) < 1500).map((p) => ({ x: p.x, z: p.z, color: '#2f8fe0' })).concat(taxi.markers()) : boat ? harbour.mine.filter((b) => b !== boat).map((b) => ({ x: b.pos.x, z: b.pos.z, color: '#04ecce' })) : taxi.markers();
    minimap.markers = minimap.markers.concat(next);
    minimap.draw(player.pos.x, player.pos.z, follow.yaw, fly ? fly.heading : boat ? boat.heading : driving ? driving.heading : player.facing);

    if (warm > 0 && --warm === 0) for (const o of warmMeshes) o.frustumCulled = true;
    post.render();
    input.endFrame();
    punchQueued = false;

    fpsN++; fpsT += dt;
    if (fpsT > 0.5) { $('fps').textContent = `${Math.round(fpsN / fpsT)} fps`; if (easePhone(quality, fpsN / fpsT, fpsT)) applyQuality(quality, renderer, post, env.sun); fpsN = 0; fpsT = 0; }
  });

  // debug hook for testing in the console
  (window as unknown as Record<string, unknown>).seeColombo = { wallet, menu, places, fishing, busJob, trainJob, stands, showJobs, LINES, water, harbour, takeHelm, leaveBoat, get sailing() { return sailing; }, sound, flyMask: mask, interiors, fleet, airfield, tumble, takeOff, throwOff, leaveAircraft, get flying() { return flying; }, VT: VEHICLE_TYPES, player, follow, input, travel, traffic, peds, trains, furniture, taxi, boardTrain, leaveTrain, get riding() { return riding; }, parked, collision, mask, character, getIn, getOut, takeFromTraffic, get driving() { return driving; }, city, renderer, scene, camera, post, lamps, env, planes, getQuality: () => quality, setTime: (h: number) => (minutes = h * 60) };
}

main().catch((e) => {
  console.error(e);
  $('loading').classList.add('failed');
  setLoading(`Something went wrong: ${e instanceof Error ? e.message : e}`);
});
