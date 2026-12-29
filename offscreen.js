// Offscreen audio player for Behance Job Alert Pro
// Bypasses Chrome Autoplay restrictions & background tab throttling in Manifest V3

let audioCtx = null;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "PLAY_OFFSCREEN_AUDIO") {
    const vol = typeof message.volume === "number" ? message.volume : 0.85;
    const tone = message.tone || "crystal";
    playTone(vol, tone);
    sendResponse({ status: "playing" });
  }
  return false;
});

function playTone(vol, tone) {
  const safeVol = Math.max(0.05, Math.min(1.0, vol));

  if (tone === "crystal" && typeof LOUD_CHIME_URI !== "undefined" && LOUD_CHIME_URI) {
    try {
      const audio = new Audio(LOUD_CHIME_URI);
      audio.volume = safeVol;
      audio.play().catch(() => playSyntheticChime(safeVol, "crystal"));
      return;
    } catch {
      playSyntheticChime(safeVol, "crystal");
      return;
    }
  }

  playSyntheticChime(safeVol, tone);
}

function playSyntheticChime(vol, tone = "crystal") {
  try {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }

    const now = audioCtx.currentTime;

    if (tone === "paun") {
      const hornFilter = audioCtx.createBiquadFilter();
      hornFilter.type = "lowpass";
      hornFilter.frequency.setValueAtTime(2200, now);
      hornFilter.connect(audioCtx.destination);

      [0, 0.15, 0.30, 0.45].forEach((offset) => {
        const osc1 = audioCtx.createOscillator();
        const osc2 = audioCtx.createOscillator();
        const gain = audioCtx.createGain();

        osc1.type = "sawtooth";
        osc1.frequency.setValueAtTime(435, now + offset);

        osc2.type = "sawtooth";
        osc2.frequency.setValueAtTime(580, now + offset);

        gain.gain.setValueAtTime(0.001, now + offset);
        gain.gain.linearRampToValueAtTime(vol * 0.75, now + offset + 0.015);
        gain.gain.setValueAtTime(vol * 0.75, now + offset + 0.085);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.125);

        osc1.connect(gain);
        osc2.connect(gain);
        gain.connect(hornFilter);

        osc1.start(now + offset);
        osc2.start(now + offset);
        osc1.stop(now + offset + 0.125);
        osc2.stop(now + offset + 0.125);
      });
    } else if (tone === "cyber") {
      const osc1 = audioCtx.createOscillator();
      const osc2 = audioCtx.createOscillator();
      const gain = audioCtx.createGain();

      osc1.type = "sawtooth";
      osc1.frequency.setValueAtTime(523.25, now);
      osc1.frequency.exponentialRampToValueAtTime(1046.5, now + 0.25);

      osc2.type = "sine";
      osc2.frequency.setValueAtTime(659.25, now);
      osc2.frequency.exponentialRampToValueAtTime(1318.5, now + 0.3);

      gain.gain.setValueAtTime(vol * 0.45, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(audioCtx.destination);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.45);
      osc2.stop(now + 0.45);
    } else if (tone === "urgent") {
      [0, 0.1, 0.2].forEach((offset, idx) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(987.77 + idx * 220, now + offset);
        gain.gain.setValueAtTime(vol * 0.7, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.08);

        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.08);
      });
    } else if (tone === "radar") {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.05);
      osc.frequency.exponentialRampToValueAtTime(440, now + 0.5);

      gain.gain.setValueAtTime(vol * 0.8, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.65);
    } else {
      // Bell 1: High crisp tone
      const osc1 = audioCtx.createOscillator();
      const gain1 = audioCtx.createGain();
      osc1.type = "sine";
      osc1.frequency.setValueAtTime(987.77, now);
      gain1.gain.setValueAtTime(vol * 0.9, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
      osc1.connect(gain1);
      gain1.connect(audioCtx.destination);
      osc1.start(now);
      osc1.stop(now + 0.4);

      // Bell 2: Higher chime tone
      const osc2 = audioCtx.createOscillator();
      const gain2 = audioCtx.createGain();
      osc2.type = "triangle";
      osc2.frequency.setValueAtTime(1318.51, now + 0.08);
      gain2.gain.setValueAtTime(vol * 0.95, now + 0.08);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
      osc2.connect(gain2);
      gain2.connect(audioCtx.destination);
      osc2.start(now + 0.08);
      osc2.stop(now + 0.65);
    }
  } catch (err) {
    console.warn("[Offscreen Audio] Synthesis error:", err);
  }
}
