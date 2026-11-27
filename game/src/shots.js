// Screenshot presets: ?shot=start|cruise|ring|landed puts the game in a
// fixed, deterministic pose so the screenshots are real renders of the game
// itself, taken headless. Each preset hides the big overlays, lights the HUD
// and raises window.__shotReady once the scene has settled.
import { COURSE, RUNWAY } from './terrain.js';
import { resetFlight } from './plane.js';
import { resetRings } from './rings.js';

export const SHOT_NAMES = ['start', 'cruise', 'ring', 'landed'];

export function applyShot(name, game) {
  const { flight, rings } = game;
  resetRings(rings);
  game.score = 0;
  game.time = 0;
  game.nextRing = 0;

  if (name === 'start') {
    // On the runway, engines idling, strip and dawn peaks ahead.
    resetFlight(flight, {
      x: 0, z: 1100, y: RUNWAY.y + 1.6, heading: 0, speed: 0, throttle: 0.35,
    });
    game.phase = 'ready';
    game.phaseLabel = 'READY — HOLD SHIFT TO SPOOL UP';
    game.cameraMode = 'chase';
  } else if (name === 'cruise') {
    // Mid-course over the valley, banking toward ring 1 with the village below.
    resetFlight(flight, {
      x: -140, z: 640, y: 150, heading: 0.44, speed: 62, throttle: 0.78,
    });
    flight.pitch = 0.02;
    flight.bank = 0.25;
    flight.grounded = false;
    game.phase = 'flying';
    game.phaseLabel = 'CRUISE';
    game.cameraMode = 'chase';
  } else if (name === 'ring') {
    // Cockpit view, the lake ring dead ahead, instruments lit.
    resetFlight(flight, {
      x: -640, z: -180, y: 148, heading: 0.35, speed: 66, throttle: 0.85,
    });
    flight.pitch = 0.02;
    flight.grounded = false;
    game.phase = 'flying';
    game.phaseLabel = 'RING 2 AHEAD';
    game.cameraMode = 'cockpit';
    rings[0].passed = true; // ring 1 done; the lake ring is next
    game.nextRing = 1;
    game.score = 100;
  } else if (name === 'landed') {
    // Mission complete: back on the runway, rings all green behind us.
    for (const ring of rings) ring.passed = true;
    game.nextRing = rings.length;
    game.score = 1300;
    game.time = 214;
    resetFlight(flight, {
      x: 0, z: 1000, y: RUNWAY.y + 1.6, heading: 0, speed: 0, throttle: 0,
    });
    game.phase = 'done';
    game.phaseLabel = 'MISSION COMPLETE';
    game.cameraMode = 'chase';
    game.hud.setDoneStats({ score: 1300, time: 214, rings: 8, best: 214 });
    game.hud.showOverlay('overlay-done');
    // Drop the card toward the bottom so the parked plane shows above it.
    const card = document.querySelector('#overlay-done .card');
    if (card) card.style.marginTop = '24vh';
  }

  if (name !== 'landed') game.hud.hideOverlays();
  game.shotMode = true;
  game.shotFrozen = true; // freeze clouds so the frame is deterministic
  window.__shotReady = false;
  // Let the renderer settle a few frames, then signal the shooter.
  let frames = 0;
  const tick = () => {
    frames += 1;
    if (frames >= 45) {
      window.__shotReady = true;
      return;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

export function shotFromUrl() {
  const q = new URLSearchParams(window.location.search);
  const name = q.get('shot');
  return SHOT_NAMES.includes(name) ? name : null;
}
