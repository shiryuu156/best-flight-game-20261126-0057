// Ridge Runner sound: everything is synthesised with WebAudio — no audio
// files, no network. Engine drone follows throttle, wind follows speed,
// a chime marks each ring and a thud marks a crash.
export function makeSound() {
  const api = {
    enabled: false,
    muted: false,
    ctx: null,
    engineOsc: null,
    engineOsc2: null,
    engineGain: null,
    windGain: null,
    windFilter: null,
  };

  function ensure() {
    if (api.ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      api.ctx = new AC();
      // Engine: two detuned saws through a low-pass, quiet by design.
      api.engineOsc = api.ctx.createOscillator();
      api.engineOsc.type = 'sawtooth';
      api.engineOsc.frequency.value = 55;
      api.engineOsc2 = api.ctx.createOscillator();
      api.engineOsc2.type = 'sawtooth';
      api.engineOsc2.frequency.value = 55.7;
      api.engineGain = api.ctx.createGain();
      api.engineGain.gain.value = 0;
      const lp = api.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 420;
      api.engineOsc.connect(lp);
      api.engineOsc2.connect(lp);
      lp.connect(api.engineGain);
      api.engineGain.connect(api.ctx.destination);
      api.engineOsc.start();
      api.engineOsc2.start();
      // Wind: looped noise through a band-pass.
      const len = api.ctx.sampleRate * 2;
      const buf = api.ctx.createBuffer(1, len, api.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const noise = api.ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;
      api.windFilter = api.ctx.createBiquadFilter();
      api.windFilter.type = 'bandpass';
      api.windFilter.frequency.value = 600;
      api.windGain = api.ctx.createGain();
      api.windGain.gain.value = 0;
      noise.connect(api.windFilter);
      api.windFilter.connect(api.windGain);
      api.windGain.connect(api.ctx.destination);
      noise.start();
      api.enabled = true;
      return true;
    } catch {
      return false;
    }
  }

  api.unlock = () => {
    if (ensure() && api.ctx.state === 'suspended') api.ctx.resume().catch(() => {});
  };

  // Called every frame with the live flight state.
  api.update = (throttle, speed, running) => {
    if (!api.enabled || api.muted || !api.ctx) return;
    const t = api.ctx.currentTime;
    const target = running ? 0.045 + throttle * 0.075 : 0;
    api.engineGain.gain.setTargetAtTime(target, t, 0.1);
    const f = 42 + throttle * 58 + speed * 0.35;
    api.engineOsc.frequency.setTargetAtTime(f, t, 0.1);
    api.engineOsc2.frequency.setTargetAtTime(f * 1.012 + 0.6, t, 0.1);
    api.windGain.gain.setTargetAtTime(Math.max(0, speed - 25) * 0.0012, t, 0.2);
    api.windFilter.frequency.setTargetAtTime(400 + speed * 9, t, 0.2);
  };

  function blip(freq, dur, type, gain, when = 0) {
    if (!api.enabled || api.muted || !api.ctx) return;
    const t = api.ctx.currentTime + when;
    const o = api.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = api.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(api.ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  api.ring = () => {
    api.unlock();
    blip(660, 0.35, 'sine', 0.22);
    blip(990, 0.4, 'sine', 0.18, 0.08);
    blip(1320, 0.5, 'sine', 0.12, 0.16);
  };

  api.crash = () => {
    if (!api.enabled || api.muted || !api.ctx) return;
    const t = api.ctx.currentTime;
    const len = api.ctx.sampleRate * 0.5;
    const buf = api.ctx.createBuffer(1, len, api.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = api.ctx.createBufferSource();
    src.buffer = buf;
    const g = api.ctx.createGain();
    g.gain.value = 0.5;
    src.connect(g);
    g.connect(api.ctx.destination);
    src.start(t);
    blip(70, 0.6, 'sine', 0.4);
  };

  api.win = () => {
    api.unlock();
    [523, 659, 784, 1047].forEach((f, i) => blip(f, 0.5, 'triangle', 0.16, i * 0.12));
  };

  api.toggleMute = () => {
    api.muted = !api.muted;
    if (api.ctx && api.engineGain) {
      api.engineGain.gain.value = api.muted ? 0 : 0.05;
      api.windGain.gain.value = api.muted ? 0 : 0.01;
    }
    return api.muted;
  };

  return api;
}
