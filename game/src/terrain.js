// Ridge Runner world: an alpine valley with a lake, a village, a runway and
// snow-capped rim mountains. One pure function, terrainHeight(x, z), defines
// the ground for both the rendered mesh and the flight physics, so what you
// see is exactly what you can crash into.
import * as THREE from 'three';
import { fbm, clamp, lerp, smoothstep, distToSegment, mulberry32 } from './rng.js';

export const WORLD_SEED = 1337;
export const WORLD_SIZE = 4200; // metres across, centred on (0, 0)
export const WATER_Y = 4.5;
export const LAKE = { x: -720, z: -420, r: 330 };

// The ring course: a sightseeing loop down the valley, over the lake, around
// the far peaks and back to the runway. Rings sit at these waypoints.
export const COURSE = [
  { x: 0, z: 880, y: 60 }, // runway threshold (start)
  { x: -260, z: 380, y: 130 },
  { x: -720, z: -420, y: 150 }, // over the lake
  { x: -350, z: -1050, y: 210 },
  { x: 350, z: -1250, y: 260 }, // high pass between peaks
  { x: 950, z: -750, y: 220 },
  { x: 900, z: 50, y: 170 },
  { x: 420, z: 620, y: 130 },
  { x: 0, z: 880, y: 60 }, // back to the runway
];

// Runway: a 520 m strip along z, centred at x = 0, z = 900.
export const RUNWAY = { x: 0, z0: 640, z1: 1160, halfWidth: 20, y: 9 };

function distToCourse(x, z) {
  let best = Infinity;
  for (let i = 0; i < COURSE.length - 1; i++) {
    const a = COURSE[i];
    const b = COURSE[i + 1];
    best = Math.min(best, distToSegment(x, z, a.x, a.z, b.x, b.z));
  }
  return best;
}

function distToRunway(x, z) {
  return distToSegment(x, z, RUNWAY.x, RUNWAY.z0, RUNWAY.x, RUNWAY.z1);
}

export function terrainHeight(x, z) {
  const dCourse = distToCourse(x, z);
  const r = Math.hypot(x, z);

  // Rolling hills plus a mountain rim that rises toward the world edge.
  const hills =
    fbm(x * 0.0011, z * 0.0011, WORLD_SEED, 4) * 95 +
    fbm(x * 0.0042, z * 0.0042, WORLD_SEED + 7, 3) * 26;
  const rim = smoothstep(1150, 1950, r) * 330;
  const wild = 26 + hills + rim;

  // Gentle valley floor along the course so the rings stay flyable.
  const valley = 16 + fbm(x * 0.002, z * 0.002, WORLD_SEED + 21, 3) * 9;
  let h = lerp(valley, wild, smoothstep(90, 300, dCourse));

  // The lake: a bowl sunk below the waterline.
  const dLake = Math.hypot(x - LAKE.x, z - LAKE.z);
  h -= 34 * smoothstep(360, 130, dLake);
  h = Math.max(h, 1.5);

  // The runway pad: dead flat.
  const dRun = distToRunway(x, z);
  h = lerp(h, RUNWAY.y, smoothstep(150, 55, dRun));

  return h;
}

export function isOverWater(x, z) {
  return Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r - 12;
}

export function isOverRunway(x, z) {
  return Math.abs(x - RUNWAY.x) < RUNWAY.halfWidth && z > RUNWAY.z0 && z < RUNWAY.z1;
}

// ---- World construction -------------------------------------------------

function colourForHeight(h, slope, rand) {
  const c = new THREE.Color();
  if (h > 235) {
    c.setHex(0xeef3f7); // snow
  } else if (h > 165 || slope > 0.55) {
    c.setHex(0x8d8378); // bare rock
  } else if (h < 7.5) {
    c.setHex(0xc9b586); // sandy shore
  } else {
    // Meadow green with a little patchiness.
    const g = 0.42 + rand() * 0.14;
    c.setRGB(0.26 + rand() * 0.06, g, 0.2 + rand() * 0.05);
  }
  // Blend snow down the rock line so peaks are not hard-edged.
  if (h > 200 && h <= 235) {
    const t = (h - 200) / 35;
    c.lerp(new THREE.Color(0xeef3f7), t * 0.8);
  }
  return c;
}

function buildGround(scene) {
  const SEG = 180;
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colours = new Float32Array(pos.count * 3);
  const rand = mulberry32(WORLD_SEED + 5);
  const colour = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const h = terrainHeight(x, z);
    pos.setY(i, h);
    // Slope estimate from neighbours for the rock test.
    const sx = terrainHeight(x + 6, z) - terrainHeight(x - 6, z);
    const sz = terrainHeight(x, z + 6) - terrainHeight(x, z - 6);
    const slope = Math.hypot(sx, sz) / 12;
    colour.copy(colourForHeight(h, slope, rand));
    colours[i * 3] = colour.r;
    colours[i * 3 + 1] = colour.g;
    colours[i * 3 + 2] = colour.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  scene.add(mesh);
}

function buildWater(scene) {
  const geo = new THREE.CircleGeometry(LAKE.r, 48);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshPhongMaterial({
    color: 0x2e6f9e,
    shininess: 120,
    specular: 0x99ccff,
    transparent: true,
    opacity: 0.88,
  });
  const water = new THREE.Mesh(geo, mat);
  water.position.set(LAKE.x, WATER_Y, LAKE.z);
  scene.add(water);
}

function buildRunway(scene) {
  const group = new THREE.Group();
  const y = RUNWAY.y + 0.25;
  const length = RUNWAY.z1 - RUNWAY.z0;
  const asphalt = new THREE.Mesh(
    new THREE.PlaneGeometry(RUNWAY.halfWidth * 2, length),
    new THREE.MeshLambertMaterial({ color: 0x2e3236 }),
  );
  asphalt.rotation.x = -Math.PI / 2;
  asphalt.position.set(RUNWAY.x, y, (RUNWAY.z0 + RUNWAY.z1) / 2);
  asphalt.receiveShadow = true;
  group.add(asphalt);

  // Centreline dashes and threshold bars, painted white.
  const paint = new THREE.MeshLambertMaterial({ color: 0xf2f2e8 });
  for (let z = RUNWAY.z0 + 40; z < RUNWAY.z1 - 20; z += 44) {
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 20), paint);
    dash.rotation.x = -Math.PI / 2;
    dash.position.set(RUNWAY.x, y + 0.05, z);
    group.add(dash);
  }
  for (const zc of [RUNWAY.z0 + 12, RUNWAY.z1 - 12]) {
    for (let k = -3; k <= 3; k++) {
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(3, 14), paint);
      bar.rotation.x = -Math.PI / 2;
      bar.position.set(RUNWAY.x + k * 5, y + 0.05, zc);
      group.add(bar);
    }
  }

  // Edge lights: small amber lamps that glow at dawn.
  const lampGeo = new THREE.SphereGeometry(0.9, 8, 8);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffb340 });
  for (let z = RUNWAY.z0 + 10; z <= RUNWAY.z1 - 10; z += 52) {
    for (const sx of [-RUNWAY.halfWidth - 3, RUNWAY.halfWidth + 3]) {
      const lamp = new THREE.Mesh(lampGeo, lampMat);
      lamp.position.set(sx, y + 1, z);
      group.add(lamp);
    }
  }

  // Windsock near the threshold.
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.25, 0.25, 14, 8),
    new THREE.MeshLambertMaterial({ color: 0xd8d8d8 }),
  );
  pole.position.set(RUNWAY.halfWidth + 12, y + 7, RUNWAY.z0 + 30);
  group.add(pole);
  const sock = new THREE.Mesh(
    new THREE.ConeGeometry(1.6, 7, 10, 1, true),
    new THREE.MeshLambertMaterial({ color: 0xff6a2a, side: THREE.DoubleSide }),
  );
  sock.rotation.z = Math.PI / 2;
  sock.position.set(RUNWAY.halfWidth + 16, y + 13, RUNWAY.z0 + 30);
  group.add(sock);

  scene.add(group);
}

function buildTrees(scene) {
  const rand = mulberry32(WORLD_SEED + 31);
  const spots = [];
  let guard = 0;
  while (spots.length < 650 && guard++ < 20000) {
    const x = (rand() * 2 - 1) * 1750;
    const z = (rand() * 2 - 1) * 1750;
    const h = terrainHeight(x, z);
    if (h < 12 || h > 130) continue;
    if (distToCourse(x, z) < 70) continue;
    if (distToRunway(x, z) < 90) continue;
    if (isOverWater(x, z)) continue;
    spots.push({ x, z, h, s: 0.8 + rand() * 0.9 });
  }
  const trunkGeo = new THREE.CylinderGeometry(0.5, 0.8, 5, 6);
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x5a4128 });
  const coneGeo = new THREE.ConeGeometry(4.2, 13, 8);
  const coneMat = new THREE.MeshLambertMaterial({ color: 0x2e5d2a });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);
  const cones = new THREE.InstancedMesh(coneGeo, coneMat, spots.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const s = new THREE.Vector3();
  spots.forEach((t, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
    s.set(t.s, t.s, t.s);
    v.set(t.x, t.h + 2.2 * t.s, t.z);
    m.compose(v, q, s);
    trunks.setMatrixAt(i, m);
    v.set(t.x, t.h + (5 + 5.5) * t.s, t.z);
    m.compose(v, q, s);
    cones.setMatrixAt(i, m);
  });
  scene.add(trunks);
  scene.add(cones);
}

function buildVillage(scene) {
  const rand = mulberry32(WORLD_SEED + 77);
  const group = new THREE.Group();
  const wallCols = [0xe8dcc0, 0xd9c9a8, 0xcbb59a, 0xe0d4c2];
  const roofCols = [0xa8442e, 0x7a4a30, 0x8c3b2e];
  for (let i = 0; i < 22; i++) {
    const x = 330 + rand() * 260;
    const z = 180 + rand() * 300;
    const h = terrainHeight(x, z);
    if (isOverWater(x, z)) continue;
    const w = 9 + rand() * 7;
    const d = 8 + rand() * 6;
    const ht = 5 + rand() * 3;
    const house = new THREE.Group();
    const walls = new THREE.Mesh(
      new THREE.BoxGeometry(w, ht, d),
      new THREE.MeshLambertMaterial({ color: wallCols[i % wallCols.length] }),
    );
    walls.position.y = ht / 2;
    house.add(walls);
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(Math.hypot(w, d) * 0.62, 4 + rand() * 2, 4),
      new THREE.MeshLambertMaterial({ color: roofCols[i % roofCols.length] }),
    );
    roof.position.y = ht + 2;
    roof.rotation.y = Math.PI / 4;
    house.add(roof);
    // One warm lit window per house.
    const win = new THREE.Mesh(
      new THREE.PlaneGeometry(1.6, 1.6),
      new THREE.MeshBasicMaterial({ color: 0xffd98a }),
    );
    win.position.set(0, ht * 0.55, d / 2 + 0.06);
    house.add(win);
    house.position.set(x, h, z);
    house.rotation.y = rand() * Math.PI;
    group.add(house);
  }
  scene.add(group);
}

const clouds = [];
function buildClouds(scene) {
  const rand = mulberry32(WORLD_SEED + 99);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.92 });
  for (let i = 0; i < 24; i++) {
    const g = new THREE.Group();
    const puffs = 3 + Math.floor(rand() * 3);
    for (let p = 0; p < puffs; p++) {
      const r = 14 + rand() * 22;
      const s = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), mat);
      s.position.set((rand() - 0.5) * 70, (rand() - 0.5) * 8, (rand() - 0.5) * 30);
      s.scale.y = 0.45;
      g.add(s);
    }
    g.position.set(
      (rand() * 2 - 1) * 1700,
      300 + rand() * 160,
      (rand() * 2 - 1) * 1700,
    );
    g.userData.drift = 1.5 + rand() * 2.5;
    clouds.push(g);
    scene.add(g);
  }
}

export function updateClouds(dt, frozen) {
  if (frozen) return;
  for (const c of clouds) {
    c.position.x += c.userData.drift * dt;
    if (c.position.x > 1900) c.position.x = -1900;
  }
}

export function buildWorld(scene) {
  // Dawn light: low warm sun from the east, cool sky fill.
  const sun = new THREE.DirectionalLight(0xffd9a8, 2.4);
  sun.position.set(900, 520, -700);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -260;
  sun.shadow.camera.right = 260;
  sun.shadow.camera.top = 260;
  sun.shadow.camera.bottom = -260;
  sun.shadow.camera.far = 3000;
  scene.add(sun);
  scene.add(new THREE.HemisphereLight(0x9fc4e8, 0x4a5a3a, 0.9));

  scene.background = new THREE.Color(0x9fc8e8);
  scene.fog = new THREE.Fog(0xa8c8e0, 700, 3400);

  buildGround(scene);
  buildWater(scene);
  buildRunway(scene);
  buildTrees(scene);
  buildVillage(scene);
  buildClouds(scene);

  return { sun };
}
