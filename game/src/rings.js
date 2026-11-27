// The ring course: eight glowing gates strung along the valley loop. Fly
// through each in order; the next one pulses amber and throws a light pillar
// into the sky so it reads from kilometres away. Passed rings turn green.
import * as THREE from 'three';
import { COURSE } from './terrain.js';

export const RING_RADIUS = 17;

export function buildRings(scene) {
  const rings = [];
  const geo = new THREE.TorusGeometry(RING_RADIUS, 1.1, 12, 40);
  // Rings 1..8 are COURSE[1..8]; COURSE[0] is the runway start.
  for (let i = 1; i < COURSE.length; i++) {
    const wp = COURSE[i];
    const mat = new THREE.MeshBasicMaterial({ color: 0xffb340 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(wp.x, wp.y, wp.z);
    // Face along the course: look at the previous waypoint.
    const prev = COURSE[i - 1];
    mesh.lookAt(prev.x, prev.y, prev.z);
    scene.add(mesh);

    // Light pillar so the next ring is visible from anywhere.
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(2.2, 2.2, 500, 8, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xffb340,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    pillar.position.set(wp.x, wp.y + 250, wp.z);
    scene.add(pillar);

    // A small floating beacon diamond above the ring.
    const beacon = new THREE.Mesh(
      new THREE.OctahedronGeometry(3),
      new THREE.MeshBasicMaterial({ color: 0xffd98a }),
    );
    beacon.position.set(wp.x, wp.y + RING_RADIUS + 12, wp.z);
    scene.add(beacon);

    rings.push({
      index: i - 1,
      center: new THREE.Vector3(wp.x, wp.y, wp.z),
      mesh,
      pillar,
      beacon,
      passed: false,
    });
  }
  return rings;
}

export function updateRings(rings, nextIndex, time) {
  rings.forEach((ring, i) => {
    const isNext = i === nextIndex;
    if (ring.passed) {
      ring.mesh.material.color.setHex(0x37d67a);
      ring.pillar.visible = false;
      ring.beacon.visible = false;
    } else if (isNext) {
      // Pulse the next ring so the eye finds it.
      const pulse = 0.75 + 0.25 * Math.sin(time * 4);
      ring.mesh.material.color.setHex(0xffb340);
      ring.mesh.scale.setScalar(pulse);
      ring.pillar.visible = true;
      ring.pillar.material.opacity = 0.1 + 0.08 * Math.sin(time * 4);
      ring.beacon.visible = true;
      ring.beacon.rotation.y = time * 2;
      ring.beacon.position.y = ring.center.y + RING_RADIUS + 12 + Math.sin(time * 2) * 2;
    } else {
      ring.mesh.material.color.setHex(0x9aa7b0);
      ring.mesh.scale.setScalar(1);
      ring.pillar.visible = false;
      ring.beacon.visible = false;
    }
  });
}

// Returns the ring just passed, or null. A pass is flying within the hoop.
export function checkRingPass(rings, nextIndex, pos) {
  if (nextIndex >= rings.length) return null;
  const ring = rings[nextIndex];
  if (ring.passed) return null;
  if (pos.distanceTo(ring.center) < RING_RADIUS * 0.9) {
    ring.passed = true;
    return ring;
  }
  return null;
}

export function resetRings(rings) {
  for (const ring of rings) {
    ring.passed = false;
    ring.mesh.scale.setScalar(1);
  }
}
