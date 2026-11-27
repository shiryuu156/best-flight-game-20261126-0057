// Ridge Runner — Alpine Ring Run. A complete 3D flight game: take off from a
// mountain runway, thread eight glowing rings through an alpine valley, and
// land back on the strip. Keyboard + mouse, no network, no build step.
//
// Flow: title -> ready (on the runway) -> flying -> crashed | done.
// The state machine lives here; physics in plane.js, the world in terrain.js.
import * as THREE from 'three';
import { buildWorld, updateClouds, terrainHeight, RUNWAY } from './terrain.js';
import {
  buildPlane,
  buildDashboard,
  drawDashboard,
  makeFlightState,
  resetFlight,
  updateFlight,
  posePlane,
} from './plane.js';
import { buildRings, updateRings, checkRingPass, resetRings } from './rings.js';
import { makeSound } from './sound.js';
import { makeInput } from './input.js';
import { makeHud } from './hud.js';
import { applyShot, shotFromUrl } from './shots.js';

const BEST_KEY = 'ridge-runner-best-seconds';

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.getElementById('scene').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.1, 6000);

buildWorld(scene);

const plane = buildPlane();
scene.add(plane);
const dashboard = buildDashboard();
dashboard.visible = false;
scene.add(dashboard);

const rings = buildRings(scene);
const sound = makeSound();
const input = makeInput();
const hud = makeHud();

const game = {
  flight: makeFlightState(),
  rings,
  score: 0,
  time: 0,
  nextRing: 0,
  phase: 'title',
  phaseLabel: 'RIDGE RUNNER',
  cameraMode: 'chase',
  paused: false,
  shotMode: false,
  shotFrozen: false,
  hud,
  guideTarget: null,
  guideLabel: '',
};

function loadBest() {
  try {
    const v = Number(window.localStorage.getItem(BEST_KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

function saveBest(sec) {
  try {
    const prev = loadBest();
    if (prev === null || sec < prev) window.localStorage.setItem(BEST_KEY, String(Math.round(sec)));
  } catch {
    // Storage unavailable (private mode, file://): best time just stays blank.
  }
}

function startRun() {
  resetRings(rings);
  resetFlight(game.flight, {
    x: 0, z: 1080, y: RUNWAY.y + 1.6, heading: 0, speed: 0, throttle: 0,
  });
  game.score = 0;
  game.time = 0;
  game.nextRing = 0;
  game.phase = 'ready';
  game.phaseLabel = 'READY — THROTTLE UP WITH SHIFT';
  game.paused = false;
  hud.hideOverlays();
  hud.message('Take off: hold SHIFT, steer with arrows or mouse drag', 4000);
  sound.unlock();
}

function crash() {
  game.phase = 'crashed';
  game.phaseLabel = 'CRASHED';
  sound.crash();
  hud.setCrashStats({ score: game.score, rings: game.nextRing });
  hud.showOverlay('overlay-crash');
  hud.message('Crashed! Press R to fly again', 3000);
}

function finish() {
  game.phase = 'done';
  game.phaseLabel = 'MISSION COMPLETE';
  const bonus = Math.max(0, 300 - Math.floor(game.time));
  game.score += 500 + bonus;
  saveBest(game.time);
  sound.win();
  hud.setDoneStats({
    score: game.score,
    time: game.time,
    rings: game.nextRing,
    best: loadBest(),
  });
  hud.showOverlay('overlay-done');
}

function updateGuide() {
  if (game.nextRing < rings.length) {
    const r = rings[game.nextRing];
    game.guideTarget = r.center;
    game.guideLabel = `RING ${game.nextRing + 1}`;
  } else if (game.phase === 'flying') {
    game.guideTarget = new THREE.Vector3(RUNWAY.x, 40, (RUNWAY.z0 + RUNWAY.z1) / 2);
    game.guideLabel = 'LAND ON THE RUNWAY';
  } else {
    game.guideTarget = null;
    game.guideLabel = '';
  }
}

// ---- Camera ---------------------------------------------------------------

const chasePos = new THREE.Vector3(0, 60, 1140);
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();

function updateCamera(dt, time) {
  const f = game.flight;
  if (game.cameraMode === 'cockpit') {
    // Pilot's seat: eye high enough to see over the nose, dashboard below
    // the sightline, prop and nose ahead. The canopy glass is hidden here —
    // the lens sits on the dome and the dark glass would fill the lower view.
    const canopy = plane.getObjectByName('canopy');
    if (canopy) canopy.visible = false;
    plane.updateMatrixWorld();
    tmpV.set(0, 1.55, -0.5);
    camera.position.copy(plane.localToWorld(tmpV));
    // Up first: lookAt reads it, and the banked up vector is what makes the
    // horizon tilt with the plane in cockpit view.
    camera.up.set(0, 1, 0).applyQuaternion(plane.quaternion);
    tmpV2.set(0, 0.55, -40);
    camera.lookAt(plane.localToWorld(tmpV2));
    camera.fov = 75;
    camera.updateProjectionMatrix();
    return;
  }
  const canopy = plane.getObjectByName('canopy');
  if (canopy) canopy.visible = true;

  // Chase: behind and above, on heading+pitch only so the bank stays readable.
  tmpE.set(-f.pitch, f.heading, 0, 'YXZ');
  tmpQ.setFromEuler(tmpE);
  tmpV.set(0, 4.6, 14.5).applyQuaternion(tmpQ).add(f.pos);
  const k = 1 - Math.exp(-dt * 3.5);
  chasePos.lerp(tmpV, k);
  // Never let the camera clip the terrain.
  const minY = terrainHeight(chasePos.x, chasePos.z) + 2.5;
  if (chasePos.y < minY) chasePos.y = minY;
  camera.position.copy(chasePos);
  tmpV2.copy(f.pos).add(tmpV.set(0, 1.2, 0));
  camera.lookAt(tmpV2);
  camera.up.set(0, 1, 0);
  const targetFov = 66 + f.speed * 0.14;
  if (Math.abs(camera.fov - targetFov) > 0.3) {
    camera.fov = targetFov;
    camera.updateProjectionMatrix();
  }
}

// ---- Main loop -------------------------------------------------------------

const clock = new THREE.Clock();
let dashTimer = 0;

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05);
  const time = clock.elapsedTime;

  // One-shot keys.
  if (input.wasPressed('enter') || input.wasPressed('space')) {
    if (game.phase === 'title') startRun();
    else if (game.phase === 'crashed' || game.phase === 'done') startRun();
  }
  if (input.wasPressed('r') && game.phase !== 'title') startRun();
  if (input.wasPressed('p') && game.phase === 'flying') {
    game.paused = !game.paused;
    game.phaseLabel = game.paused ? 'PAUSED — P TO RESUME' : 'CRUISE';
    hud.message(game.paused ? 'Paused' : 'Resumed', 1200);
  }
  if (input.wasPressed('c')) {
    game.cameraMode = game.cameraMode === 'chase' ? 'cockpit' : 'chase';
    hud.message(game.cameraMode === 'cockpit' ? 'Cockpit view' : 'Chase view', 1200);
  }
  if (input.wasPressed('m')) {
    const muted = sound.toggleMute();
    hud.message(muted ? 'Sound off' : 'Sound on', 1200);
  }
  input.clearPressed();

  // Physics runs only while the run is live; after a crash or a finish the
  // plane stays where it stopped instead of flying on behind the overlay.
  if (!game.paused && (game.phase === 'ready' || game.phase === 'flying')) {
    const result = updateFlight(game.flight, input.state, dt);
    if (game.phase === 'ready' && !game.flight.grounded) {
      game.phase = 'flying';
      game.phaseLabel = 'AIRBORNE';
      hud.message('Airborne! Follow the amber ring', 2500);
    }
    if (game.phase === 'flying') game.time += dt;

    if (result === 'crashed' && game.phase === 'flying') {
      crash();
    } else if (result === 'landed' && game.phase === 'flying' && game.nextRing >= rings.length) {
      finish();
    } else if (result === 'landed' && game.phase === 'flying') {
      hud.message('Touchdown — but rings remain. Throttle up to go again!', 3000);
    }

    if (game.phase === 'flying') {
      const passed = checkRingPass(rings, game.nextRing, game.flight.pos);
      if (passed) {
        game.nextRing += 1;
        game.score += 100;
        sound.ring();
        if (game.nextRing >= rings.length) {
          hud.message('All rings! Return to the runway and land', 3500);
          game.phaseLabel = 'RETURN TO RUNWAY';
        } else {
          hud.message(`Ring ${game.nextRing} of ${rings.length} — +100`, 1800);
          game.phaseLabel = `RING ${game.nextRing + 1} OF ${rings.length}`;
        }
      }
    }
  }

  // Pose the plane FIRST: the camera and the dashboard both read the plane's
  // matrix, and a camera built from last frame's pose trails the plane — in
  // cockpit view that puts the lens inside the tail fin.
  posePlane(plane, game.flight, dt, time);

  // Title screen: slow orbit around the parked plane on the runway.
  if (game.phase === 'title') {
    const a = time * 0.08;
    camera.position.set(
      Math.sin(a) * 26,
      RUNWAY.y + 9,
      1080 + Math.cos(a) * 26,
    );
    camera.lookAt(0, RUNWAY.y + 4, 1000);
    camera.up.set(0, 1, 0);
  } else {
    updateCamera(dt, time);
  }

  updateRings(rings, game.nextRing, time);
  updateClouds(dt, game.shotFrozen);
  updateGuide();
  hud.update(game);
  sound.update(game.flight.throttle, game.flight.speed, game.phase === 'flying' || game.phase === 'ready');

  // Cockpit dashboard: attach to the plane, redraw the dials at ~10 Hz.
  const cockpit = game.cameraMode === 'cockpit';
  dashboard.visible = cockpit;
  if (cockpit) {
    plane.updateMatrixWorld();
    // The dashboard group already carries its own -0.35 tilt on its meshes,
    // so the group itself just inherits the plane's orientation.
    tmpV.set(0, 0.95, -1.85);
    dashboard.position.copy(plane.localToWorld(tmpV));
    dashboard.quaternion.copy(plane.quaternion);
    dashTimer += dt;
    if (dashTimer > 0.1) {
      dashTimer = 0;
      drawDashboard(dashboard, game.flight);
    }
  }

  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Buttons on the overlays.
document.querySelectorAll('[data-action="start"]').forEach((b) => {
  b.addEventListener('click', () => {
    startRun();
  });
});

// Best time on the title card.
{
  const best = loadBest();
  const span = document.getElementById('title-best');
  if (span && best !== null) {
    span.textContent = `${String(Math.floor(best / 60)).padStart(2, '0')}:${String(Math.floor(best % 60)).padStart(2, '0')}`;
  }
}

// Debug / test hook: the smoke test and shooters read the live state.
window.__game = game;
window.__scene = scene;
window.__camera = camera;
window.__shotReady = false;

// Screenshot presets run before the first frame.
const shot = shotFromUrl();
if (shot) {
  hud.hideOverlays();
  applyShot(shot, game);
  // In shot mode the phase label comes from the preset; keep the HUD live.
  if (shot === 'start') game.phase = 'ready';
} else {
  hud.showOverlay('overlay-title');
}

frame();
