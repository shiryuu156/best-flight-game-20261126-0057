// Ridge Runner HUD: glowing instrument readouts (altitude, speed, heading,
// throttle, vertical speed), a live artificial horizon, score and ring count,
// a guide arrow to the next ring, and the title / crash / finish overlays.
// All DOM — crisp at any resolution and readable in a screenshot.
import { clamp } from './rng.js';

function el(id) {
  return document.getElementById(id);
}

function fmtTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function compassLetter(deg) {
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return names[Math.round(deg / 45) % 8];
}

export function makeHud() {
  const horizon = el('horizon');
  const hctx = horizon.getContext('2d');
  let messageTimer = null;

  function drawHorizon(pitch, bank) {
    const W = horizon.width;
    const H = horizon.height;
    const cx = W / 2;
    const cy = H / 2;
    const r = W / 2 - 4;
    hctx.clearRect(0, 0, W, H);
    hctx.save();
    hctx.beginPath();
    hctx.arc(cx, cy, r, 0, Math.PI * 2);
    hctx.clip();
    hctx.translate(cx, cy);
    hctx.rotate(-bank);
    const py = clamp(pitch * 60, -r, r);
    hctx.fillStyle = '#2f7fc9';
    hctx.fillRect(-r - 4, -r - 4 + py, r * 2 + 8, r + 4 - py);
    hctx.fillStyle = '#8a6a42';
    hctx.fillRect(-r - 4, py, r * 2 + 8, r + 8);
    hctx.strokeStyle = 'rgba(255,255,255,0.9)';
    hctx.lineWidth = 2;
    hctx.beginPath();
    hctx.moveTo(-r, py);
    hctx.lineTo(r, py);
    hctx.stroke();
    // Pitch ladder lines.
    hctx.strokeStyle = 'rgba(255,255,255,0.45)';
    hctx.lineWidth = 1;
    for (const off of [-30, -15, 15, 30]) {
      hctx.beginPath();
      hctx.moveTo(-18, py + off);
      hctx.lineTo(18, py + off);
      hctx.stroke();
    }
    hctx.restore();
    // Fixed aircraft symbol + bezel.
    hctx.strokeStyle = '#ffb340';
    hctx.lineWidth = 3;
    hctx.beginPath();
    hctx.moveTo(cx - 22, cy);
    hctx.lineTo(cx + 22, cy);
    hctx.moveTo(cx, cy - 4);
    hctx.lineTo(cx, cy + 6);
    hctx.stroke();
    hctx.strokeStyle = '#4dd7ff';
    hctx.lineWidth = 2;
    hctx.beginPath();
    hctx.arc(cx, cy, r, 0, Math.PI * 2);
    hctx.stroke();
    // Bank pointer at the top.
    hctx.save();
    hctx.translate(cx, cy);
    hctx.rotate(-bank);
    hctx.fillStyle = '#ffffff';
    hctx.beginPath();
    hctx.moveTo(0, -r + 2);
    hctx.lineTo(-5, -r + 12);
    hctx.lineTo(5, -r + 12);
    hctx.closePath();
    hctx.fill();
    hctx.restore();
  }

  return {
    update(game) {
      const s = game.flight;
      const kt = Math.round(s.speed * 1.944);
      const altFt = Math.round(s.pos.y * 3.281);
      const hdg = Math.round(((s.heading * 180) / Math.PI + 360) % 360);
      const vsFpm = Math.round(s.verticalSpeed * 196.85);
      el('hud-alt').textContent = `${altFt.toLocaleString('en-US')} FT`;
      el('hud-spd').textContent = `${kt} KT`;
      el('hud-hdg').textContent = `${String(hdg).padStart(3, '0')}° ${compassLetter(hdg)}`;
      el('hud-vs').textContent = `${vsFpm >= 0 ? '+' : ''}${vsFpm.toLocaleString('en-US')} FPM`;
      el('hud-thr').textContent = `${Math.round(s.throttle * 100)}%`;
      el('thr-fill').style.width = `${Math.round(s.throttle * 100)}%`;
      el('hud-fuel').textContent = `${Math.round(s.fuel)}%`;
      const fuelFill = el('fuel-fill');
      fuelFill.style.width = `${Math.round(s.fuel)}%`;
      fuelFill.classList.toggle('low', s.fuel < 20);
      el('hud-score').textContent = String(game.score);
      el('hud-rings').textContent = `${game.nextRing} / ${game.rings.length}`;
      el('hud-time').textContent = fmtTime(game.time);
      el('hud-state').textContent = game.phaseLabel;
      drawHorizon(s.pitch, s.bank);

      // Stall warning: flashes when the wing is about to quit.
      const stall = !s.grounded && s.speed < 34;
      el('stall').classList.toggle('on', stall);

      // Guide arrow: bearing + distance to the next ring, or to the runway.
      const target = game.guideTarget;
      if (target) {
        const dx = target.x - s.pos.x;
        const dz = target.z - s.pos.z;
        const dist = Math.hypot(dx, dz, target.y - s.pos.y);
        const bearing = (Math.atan2(-dx, -dz) * 180) / Math.PI;
        let rel = ((bearing - (hdg + 360)) % 360 + 540) % 360 - 180;
        const arrow = el('guide-arrow');
        arrow.style.transform = `rotate(${rel}deg)`;
        el('guide-dist').textContent =
          dist >= 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`;
        el('guide-label').textContent = game.guideLabel;
        el('guide').classList.remove('hidden');
      } else {
        el('guide').classList.add('hidden');
      }
    },

    message(text, ms = 2200) {
      const m = el('message');
      m.textContent = text;
      m.classList.add('show');
      clearTimeout(messageTimer);
      messageTimer = setTimeout(() => m.classList.remove('show'), ms);
    },

    showOverlay(name) {
      for (const id of ['overlay-title', 'overlay-crash', 'overlay-done']) {
        el(id).classList.toggle('hidden', id !== name);
      }
    },

    hideOverlays() {
      for (const id of ['overlay-title', 'overlay-crash', 'overlay-done']) {
        el(id).classList.add('hidden');
      }
    },

    setDoneStats({ score, time, rings, best }) {
      el('done-score').textContent = String(score);
      el('done-time').textContent = fmtTime(time);
      el('done-rings').textContent = `${rings} / 8`;
      el('done-best').textContent = best ? fmtTime(best) : '—';
    },

    setCrashStats({ score, rings }) {
      el('crash-score').textContent = String(score);
      el('crash-rings').textContent = `${rings} / 8`;
    },
  };
}
