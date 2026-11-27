// Ridge Runner aircraft: a low-poly orange stunt prop plane built from
// primitives, plus the arcade flight model. The model is one THREE.Group the
// physics drives; the camera and the cockpit dashboard read the same state.
import * as THREE from 'three';
import { clamp, lerp } from './rng.js';
import { terrainHeight, isOverWater, isOverRunway, RUNWAY, WATER_Y } from './terrain.js';

export const STALL_SPEED = 30; // m/s — below this the wing stops flying
export const MAX_SPEED = 88; // m/s at full throttle, level flight
export const CRUISE_SPEED = 58;

const ORANGE = 0xff7a1a;
const CREAM = 0xf5ead2;
const DARK = 0x2b2f36;

export function buildPlane() {
  const plane = new THREE.Group();
  const paint = new THREE.MeshLambertMaterial({ color: ORANGE });
  const cream = new THREE.MeshLambertMaterial({ color: CREAM });
  const dark = new THREE.MeshLambertMaterial({ color: DARK });
  const glass = new THREE.MeshPhongMaterial({
    color: 0x18242e,
    shininess: 140,
    specular: 0xbbddff,
  });

  // Fuselage: a tapered cylinder pointing -Z (forward is -Z).
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.95, 5.6, 12), paint);
  body.rotation.x = Math.PI / 2;
  body.castShadow = true;
  plane.add(body);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.4, 12), cream);
  nose.rotation.x = -Math.PI / 2;
  nose.position.z = -3.5;
  plane.add(nose);

  // Main wing and tailplane.
  const wing = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.16, 2.1), cream);
  wing.position.set(0, -0.15, -0.4);
  wing.castShadow = true;
  plane.add(wing);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.14, 1.3), paint);
  tail.position.set(0, 0.25, 2.5);
  plane.add(tail);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.7, 1.4), paint);
  fin.position.set(0, 0.9, 2.5);
  plane.add(fin);

  // Canopy: a dark glass bubble the pilot sits under. Named so the cockpit
  // camera can hide it: the lens sits just above the dome and the glass
  // would fill the lower half of the view.
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.72, 14, 10), glass);
  canopy.name = 'canopy';
  canopy.scale.set(0.9, 0.75, 1.7);
  canopy.position.set(0, 0.62, -0.9);
  plane.add(canopy);

  // Propeller: two blades + spinner, spins with throttle. The blades are
  // semi-transparent so the spinning disc reads as a blur, not a solid bar
  // parked across the view in a still frame.
  const prop = new THREE.Group();
  const bladeMat = new THREE.MeshLambertMaterial({
    color: 0x1c1c1c,
    transparent: true,
    opacity: 0.45,
  });
  for (const s of [1, -1]) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.28, 3.4, 0.1), bladeMat);
    blade.position.y = s * 1.7;
    prop.add(blade);
  }
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.9, 10), paint);
  spinner.rotation.x = -Math.PI / 2;
  spinner.position.z = -0.5;
  prop.add(spinner);
  prop.position.z = -4.25;
  plane.add(prop);

  // Fixed landing gear.
  for (const sx of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.1, 6), dark);
    leg.position.set(sx * 0.85, -0.95, -0.9);
    plane.add(leg);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 10), dark);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(sx * 0.85, -1.45, -0.9);
    plane.add(wheel);
  }

  // Navigation lights: red left, green right, white tail strobe.
  const lamp = (color, x, y, z) => {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 8, 8),
      new THREE.MeshBasicMaterial({ color }),
    );
    m.position.set(x, y, z);
    plane.add(m);
    return m;
  };
  lamp(0xff2222, -5.3, -0.1, -0.4);
  lamp(0x22ff66, 5.3, -0.1, -0.4);
  const strobe = lamp(0xffffff, 0, 0.4, 2.9);

  // Stripe along the fuselage so the bank reads at a glance.
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.1, 5.2), cream);
  stripe.position.set(0, 0.32, 0.1);
  plane.add(stripe);

  plane.userData.prop = prop;
  plane.userData.strobe = strobe;
  return plane;
}

// The cockpit dashboard: a curved panel with a canvas texture carrying four
// glowing dials (airspeed, altimeter, compass, attitude). Redrawn ~10 Hz.
export function buildDashboard() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 170;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  // The panel sits ahead of the pilot (forward is -Z), perched on top of
  // the fuselage like a coaming: the fuselage top at this station is y=0.66,
  // so the panel centre at y=0.95 clears it. It is a lone plane — an earlier
  // backing box was wider than the panel and, seen from the pilot's steep
  // angle, its top face read as a black slab across the dials. The mesh sits
  // at the group's origin; main.js places the group at (0, 0.95, -1.85).
  const panel = new THREE.Mesh(
    new THREE.PlaneGeometry(2.1, 0.7),
    new THREE.MeshBasicMaterial({ map: texture }),
  );
  panel.rotation.x = -0.35;
  const group = new THREE.Group();
  group.add(panel);
  group.userData.canvas = canvas;
  group.userData.texture = texture;
  return group;
}

export function drawDashboard(dash, state) {
  const ctx = dash.userData.canvas.getContext('2d');
  const W = 512;
  const H = 170;
  ctx.fillStyle = '#10151a';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#2a343d';
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, W - 4, H - 4);

  const dial = (cx, cy, r, label, valueText, needleAngle, ticks) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#05080a';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#4dd7ff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = '#8fa8b8';
    ctx.lineWidth = 1;
    for (let i = 0; i <= ticks; i++) {
      const a = (-210 + (i / ticks) * 240) * (Math.PI / 180);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (r - 4), Math.sin(a) * (r - 4));
      ctx.lineTo(Math.cos(a) * (r - 10), Math.sin(a) * (r - 10));
      ctx.stroke();
    }
    if (needleAngle !== null) {
      ctx.strokeStyle = '#ffb340';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(needleAngle) * (r - 12), Math.sin(needleAngle) * (r - 12));
      ctx.stroke();
    }
    ctx.fillStyle = '#bff0ff';
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(valueText, 0, r * 0.45);
    ctx.fillStyle = '#7fa8c0';
    ctx.font = '11px monospace';
    ctx.fillText(label, 0, -r + 16);
    ctx.restore();
  };

  const kt = Math.round(state.speed * 1.944);
  dial(72, 88, 56, 'KNOTS', String(kt), (-210 + clamp(kt / 200, 0, 1) * 240) * (Math.PI / 180), 8);
  const altFt = Math.round(state.pos.y * 3.281);
  dial(196, 88, 56, 'ALT FT', String(altFt), (-210 + clamp(altFt / 3000, 0, 1) * 240) * (Math.PI / 180), 8);
  const hdg = Math.round(((state.heading * 180) / Math.PI + 360) % 360);
  dial(320, 88, 56, 'HDG', String(hdg).padStart(3, '0'), (-210 + (hdg / 360) * 240) * (Math.PI / 180), 12);

  // Attitude ball: sky/ground split rotated by bank, shifted by pitch.
  ctx.save();
  ctx.translate(444, 88);
  ctx.beginPath();
  ctx.arc(0, 0, 56, 0, Math.PI * 2);
  ctx.clip();
  ctx.rotate(-state.bank);
  const py = clamp(state.pitch * 90, -50, 50);
  ctx.fillStyle = '#2f7fc9';
  ctx.fillRect(-60, -60 + py, 120, 60 - py + 60);
  ctx.fillStyle = '#8a6a42';
  ctx.fillRect(-60, py, 120, 120);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-60, py);
  ctx.lineTo(60, py);
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = '#4dd7ff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(444, 88, 56, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffb340';
  ctx.beginPath();
  ctx.moveTo(444 - 16, 88);
  ctx.lineTo(444 + 16, 88);
  ctx.lineTo(444, 88 + 8);
  ctx.closePath();
  ctx.fill();

  dash.userData.texture.needsUpdate = true;
}

// ---- Flight model --------------------------------------------------------

// Mutable flight state, in metres / radians / m/s. Heading 0 = -Z (north).
export function makeFlightState() {
  return {
    pos: new THREE.Vector3(0, RUNWAY.y + 1.6, 1080),
    heading: 0,
    pitch: 0,
    bank: 0,
    speed: 0,
    throttle: 0,
    fuel: 100, // percent; burns with throttle, refuels on the runway
    grounded: true,
    verticalSpeed: 0,
    propAngle: 0,
    strobeT: 0,
  };
}

export function resetFlight(state, start = {}) {
  // `start` is the spawn pose itself: { x, z, y, heading, speed, throttle }.
  const s = {
    x: 0, z: 1080, y: RUNWAY.y + 1.6, heading: 0, speed: 0, throttle: 0, fuel: 100,
    ...start,
  };
  state.pos.set(s.x, s.y, s.z);
  state.heading = s.heading;
  state.pitch = 0;
  state.bank = 0;
  state.speed = s.speed;
  state.throttle = s.throttle;
  state.fuel = s.fuel;
  state.grounded = s.speed < 5;
  state.verticalSpeed = 0;
}

// input: { pitch: -1..1 (pull up positive), roll: -1..1, throttle: -1..1 }
// Returns 'flying' | 'crashed' | 'landed' for the frame.
export function updateFlight(state, input, dt) {
  const s = state;
  s.throttle = clamp(s.throttle + input.throttle * dt * 0.55, 0, 1);

  // Fuel burns with throttle; an empty tank cuts the engine to idle glide.
  // Parked on the runway the crew refuels, so a landing is also a top-up.
  if (s.fuel <= 0) {
    s.fuel = 0;
    s.throttle = 0;
  } else {
    s.fuel = Math.max(0, s.fuel - s.throttle * 0.22 * dt);
  }

  if (s.grounded) {
    if (isOverRunway(s.pos.x, s.pos.z)) {
      s.fuel = Math.min(100, s.fuel + 30 * dt);
    }
    // Rolling on the runway: throttle builds speed, steering is gentle.
    const target = s.throttle * MAX_SPEED;
    s.speed = lerp(s.speed, target, clamp(dt * 0.5, 0, 1));
    s.heading += -input.roll * 0.25 * dt * clamp(s.speed / 30, 0, 1);
    const fwd = new THREE.Vector3(-Math.sin(s.heading), 0, -Math.cos(s.heading));
    s.pos.addScaledVector(fwd, s.speed * dt);
    s.pos.y = terrainHeight(s.pos.x, s.pos.z) + 1.6;
    if (s.speed > 34 && s.throttle > 0.55) {
      s.grounded = false; // rotate!
      s.pitch = 0.08;
    }
    if (s.speed < 0.5 && s.throttle < 0.05) return 'flying';
    return 'flying';
  }

  // Airborne: bank turns, pitch climbs and dives, speed chases the throttle.
  const authority = clamp(s.speed / 45, 0.25, 1);
  s.bank = lerp(s.bank, input.roll * 0.85, clamp(dt * 2.2, 0, 1));
  s.pitch = lerp(s.pitch, input.pitch * 0.42, clamp(dt * 2.0, 0, 1));
  s.heading += -Math.tan(s.bank) * 0.55 * authority * dt;

  const targetSpeed = 24 + s.throttle * (MAX_SPEED - 24);
  s.speed = lerp(s.speed, targetSpeed, clamp(dt * 0.35, 0, 1));

  // Stall: below stall speed the wing quits and the nose drops.
  let sink = 0;
  if (s.speed < STALL_SPEED) {
    sink = (STALL_SPEED - s.speed) * 0.55;
    s.pitch = lerp(s.pitch, -0.25, clamp(dt * 1.5, 0, 1));
  }
  const climb = Math.sin(s.pitch) * s.speed - sink;
  s.verticalSpeed = climb;

  const fwd = new THREE.Vector3(
    -Math.sin(s.heading) * Math.cos(s.pitch),
    Math.sin(s.pitch),
    -Math.cos(s.heading) * Math.cos(s.pitch),
  );
  s.pos.addScaledVector(fwd, s.speed * dt);
  s.pos.y += -sink * dt;

  // Keep the plane inside the world; the rim mountains turn you back.
  const r = Math.hypot(s.pos.x, s.pos.z);
  if (r > 1950) {
    const k = 1950 / r;
    s.pos.x *= k;
    s.pos.z *= k;
    s.heading += Math.PI;
  }
  if (s.pos.y > 900) s.pos.y = 900;

  // Ground / water contact.
  const ground = terrainHeight(s.pos.x, s.pos.z);
  const overWater = isOverWater(s.pos.x, s.pos.z) && s.pos.y < WATER_Y + 1;
  if (overWater) return 'crashed';
  if (s.pos.y <= ground + 1.5) {
    const gentle =
      isOverRunway(s.pos.x, s.pos.z) &&
      s.verticalSpeed > -4.5 &&
      s.speed < 46 &&
      Math.abs(s.bank) < 0.25 &&
      s.pitch > -0.12;
    if (gentle) {
      s.grounded = true;
      s.pitch = 0;
      s.bank = 0;
      s.pos.y = ground + 1.6;
      return 'landed';
    }
    return 'crashed';
  }
  return 'flying';
}

// Apply the flight state to the visible model (prop spin, strobe blink).
export function posePlane(plane, state, dt, time) {
  plane.position.copy(state.pos);
  plane.rotation.set(0, 0, 0);
  plane.rotateY(state.heading);
  plane.rotateX(-state.pitch);
  plane.rotateZ(state.bank);
  plane.userData.prop.rotation.z += dt * (4 + state.throttle * 55);
  const strobe = plane.userData.strobe;
  if (strobe) strobe.visible = time % 1.2 < 0.08;
}
