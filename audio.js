/* Game Night sound engine, shared by every game (window.GameAudio).

   Why this exists: phones (iPhones especially) stop web audio in lots of small ways: the page
   starts before anyone has tapped, the screen locks, a call or Siri cuts in, or the read-aloud
   voice takes over the speaker for a moment. Each of those leaves the audio "suspended" or
   "interrupted" and the next sound silently does nothing. This file keeps one audio channel for
   the whole page and keeps bringing it back:

   - Every tap/click/key re-wakes audio (iPhones only allow that during a tap).
   - A sound asked for while audio is asleep waits (up to ~1.5 s) and plays once it wakes,
     instead of being thrown away.
   - A small watchdog and the page-visible/page-shown events retry the wake-up between taps.
   - Read-aloud is spoken one line at a time, retried once if the phone ignores it, and audio is
     re-woken after each line (the voice can knock effects offline on iPhones).
   - Effects and the voice don't talk over each other: say() waits for effects that are still
     playing, so neither cuts the other off.
   - Older iPhones (no audioSession API) mute web audio with the silent switch; a silent looping
     <audio> keeps the page in "media playback" mode so the game is still heard. */
(function () {
  'use strict';
  var AC = window.AudioContext || window.webkitAudioContext;
  var IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
  var OLD_IOS = IOS && !navigator.audioSession;

  var ctx = null, out = null, muted = false, pending = [], keepAlive = null, busyUntil = 0;
  /* While the voice is talking, leave audio alone. On iPhones the voice borrows the speaker and the
     effects channel goes "interrupted"; waking it back up right then takes the speaker away again and
     the voice is cut off after a syllable. Effects asked for meanwhile wait and play when it's done. */
  var talkingUntil = 0;
  function talking() { return now() < talkingUntil; }
  var now = function () { return (window.performance && performance.now) ? performance.now() : Date.now(); };

  function getCtx() {
    if (ctx || !AC) return ctx;
    try { ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { try { ctx = new AC(); } catch (e2) { ctx = null; } }
    if (!ctx) return null;
    out = ctx.createGain();
    try { // gentle limiter so effects that overlap don't crackle
      var comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -8; comp.knee.value = 6; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.2;
      out.connect(comp); comp.connect(ctx.destination);
    } catch (e) { out.connect(ctx.destination); }
    try { ctx.addEventListener('statechange', onState); } catch (e) { ctx.onstatechange = onState; }
    return ctx;
  }
  function onState() { if (!ctx) return; if (ctx.state === 'running') flush(); else wake(); }
  function wake() {
    if (!ctx || ctx.state === 'running' || ctx.state === 'closed' || document.hidden || talking()) return;
    try { var p = ctx.resume(); if (p && p.then) p.then(flush, function () {}); } catch (e) {}
  }
  function flush() {
    if (!ctx || ctx.state !== 'running' || !pending.length) return;
    var list = pending, t = now(); pending = [];
    for (var i = 0; i < list.length; i++) if (t - list[i].at < 1500) run(list[i].fn, list[i].len);
  }
  function run(fn, len) {
    try { fn(ctx, ctx.currentTime + 0.03, out); } catch (e) {}
    busyUntil = Math.max(busyUntil, now() + (len || 0) * 1000);
  }
  /* play(fn, seconds): fn(ctx, startTime, destination) schedules the sound. `seconds` is how long it
     lasts, so read-aloud can wait for it to finish. */
  function play(fn, len) {
    if (muted) return;
    var c = getCtx(); if (!c) return;
    if (c.state === 'running') run(fn, len);
    else { pending.push({ fn: fn, len: len, at: now() }); if (pending.length > 8) pending.shift(); wake(); }
  }

  /* ---- building blocks for effects ---- */
  // tone({f, f2, at, dur, type, vol, lp}) — one note; f2 = glide to, lp = low-pass filter cutoff
  function note(c, t0, dest, s) {
    var o = c.createOscillator(), g = c.createGain(), t = t0 + (s.at || 0), d = s.dur || 0.2, node = o;
    o.type = s.type || 'sine'; o.frequency.setValueAtTime(s.f, t);
    if (s.f2) o.frequency.exponentialRampToValueAtTime(s.f2, t + d);
    if (s.lp) { var f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = s.lp; o.connect(f); node = f; }
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(s.vol || 0.2, t + Math.min(0.015, d / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    node.connect(g); g.connect(dest); o.start(t); o.stop(t + d + 0.05);
    return { osc: o, gain: g };
  }
  var noiseBuf = null;
  // hiss({at, dur, vol, lp, hp}) — a burst of noise (stomps, swishes, drum hits)
  function hiss(c, t0, dest, s) {
    if (!noiseBuf) {
      noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
      var d = noiseBuf.getChannelData(0); for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    var src = c.createBufferSource(), g = c.createGain(), t = t0 + (s.at || 0), dur = s.dur || 0.15, node = src;
    src.buffer = noiseBuf;
    if (s.lp) { var f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = s.lp; node.connect(f); node = f; }
    if (s.hp) { var h = c.createBiquadFilter(); h.type = 'highpass'; h.frequency.value = s.hp; node.connect(h); node = h; }
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(s.vol || 0.2, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    node.connect(g); g.connect(dest); src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
  }
  // effect([{f..}, {noise:true..}]) — play a list of notes/noise bursts together as one sound
  function effect(parts) {
    var len = 0;
    for (var i = 0; i < parts.length; i++) len = Math.max(len, (parts[i].at || 0) + (parts[i].dur || 0.2));
    play(function (c, t, dest) {
      for (var i = 0; i < parts.length; i++) { if (parts[i].noise) hiss(c, t, dest, parts[i]); else note(c, t, dest, parts[i]); }
    }, len);
  }

  /* ---- taps wake audio up ---- */
  function silentWav() {
    var n = 4000, b = new ArrayBuffer(44 + n), v = new DataView(b);
    var w = function (o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
    for (var i = 0; i < n; i++) v.setUint8(44 + i, 128);
    return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
  }
  function onGesture() {
    primeSpeech();
    if (talking()) return; // a tap mid-sentence mustn't grab the speaker back from the voice
    var c = getCtx();
    if (c) {
      if (c.state !== 'running') { try { var p = c.resume(); if (p && p.then) p.then(flush, function () {}); } catch (e) {} }
      // a one-sample silent sound inside the tap is what fully unlocks audio on iPhones
      try { var s = c.createBufferSource(); s.buffer = c.createBuffer(1, 1, 22050); s.connect(c.destination); s.start(0); } catch (e) {}
    }
    if (OLD_IOS && !document.hidden && !muted) {
      try {
        if (!keepAlive) { keepAlive = new Audio(silentWav()); keepAlive.loop = true; keepAlive.playsInline = true; }
        if (keepAlive.paused) { var q = keepAlive.play(); if (q && q.catch) q.catch(function () {}); }
      } catch (e) {}
    }
  }
  ['touchend', 'pointerup', 'click', 'keydown'].forEach(function (t) { document.addEventListener(t, onGesture, true); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (ctx && ctx.state === 'running') { try { var p = ctx.suspend(); if (p && p.catch) p.catch(function () {}); } catch (e) {} }
      if (keepAlive) try { keepAlive.pause(); } catch (e) {}
    } else {
      wake(); try { if (TTS) TTS.resume(); } catch (e) {}
    }
  });
  window.addEventListener('pageshow', function () { wake(); });
  window.addEventListener('focus', function () { wake(); });
  setInterval(function () { if (ctx && !document.hidden && ctx.state !== 'running') wake(); }, 2000);

  /* ---- read-aloud ---- */
  var TTS = window.speechSynthesis, voice = null, lastU = null, sayTok = 0, primed = false;
  // Skip Apple's novelty/robot voices ("Bad News", "Bells", "Zarvox"...) that can be first in the list.
  var ODD = /albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|good news|hysterical|jester|junior|organ|superstar|trinoids|whisper|wobble|zarvox|fred|ralph|kathy|grandma|grandpa|eddy|flo|reed|rocko|sandy|shelley/i;
  var NICE = /samantha|ava|allison|susan|nicky|google us english|aria|jenny|zira/i;
  function pickVoice() {
    try {
      var v = TTS.getVoices().filter(function (x) { return /^en[-_]US/i.test(x.lang) && !ODD.test(x.name); });
      voice = v.find(function (x) { return x.default; }) || v.find(function (x) { return NICE.test(x.name) && x.localService; }) ||
              v.find(function (x) { return NICE.test(x.name); }) || null;
    } catch (e) {}
  }
  if (TTS) { pickVoice(); try { TTS.addEventListener('voiceschanged', pickVoice); } catch (e) { TTS.onvoiceschanged = pickVoice; } }
  // iPhones only let a page talk after it has spoken once during a tap: speak a silent line on the first tap.
  function primeSpeech() {
    if (primed || !TTS) return; primed = true;
    try { var u = new SpeechSynthesisUtterance(' '); u.volume = 0; lastU = u; TTS.speak(u); } catch (e) {}
  }
  /* say(text, {rate, pitch, delay}) — a newer line replaces an older one that hasn't finished.
     Waits for effects still playing (plus `delay` ms) so the voice doesn't knock them out. */
  function say(text, o) {
    o = o || {};
    if (muted || !TTS || !text) return;
    var tok = ++sayTok;
    var wait = Math.max(o.delay || 0, busyUntil - now());
    if (wait > 0) setTimeout(function () { if (tok === sayTok) speak(text, o, tok); }, Math.min(wait, 2500));
    else speak(text, o, tok);
  }
  function speak(text, o, tok) {
    var busy = false;
    try { busy = TTS.speaking || TTS.pending; if (busy) TTS.cancel(); } catch (e) {}
    var rate = o.rate || 1;
    // A rough upper bound on how long the line takes, in case the phone never says it has finished.
    var guess = Math.min(20000, 1500 + text.length * 95 / rate);
    var go = function (tries) {
      if (tok !== sayTok || muted) return;
      try {
        TTS.resume();
        var u = new SpeechSynthesisUtterance(text), started = false, done = false;
        u.lang = 'en-US'; u.rate = rate; u.pitch = o.pitch || 1; u.volume = 1; if (voice) u.voice = voice;
        var finish = function () {
          if (done || u !== lastU) return; done = true;
          talkingUntil = 0; setTimeout(wake, 80);
        };
        u.onstart = function () { started = true; talkingUntil = now() + guess; };
        u.onend = finish;
        u.onerror = function (ev) {
          var why = ev && ev.error;
          // Cut off by something other than us (the phone's audio was taken over): say it once more.
          // (Our own cancels come from a newer line or stopSpeech, which change sayTok, so they don't match.)
          if (tries > 0 && tok === sayTok && u === lastU && why !== 'canceled') {
            done = true; setTimeout(function () { go(tries - 1); }, 250); return;
          }
          finish();
        };
        talkingUntil = now() + 2000; // stretched to the full line once it actually starts
        lastU = u; // keep a reference: some browsers drop the line (and never call onend) if it's garbage-collected
        TTS.speak(u);
        // Chrome drops a speak() that comes right after cancel(); iPhones sometimes ignore one. Try once more.
        if (tries > 0) setTimeout(function () {
          if (tok === sayTok && u === lastU && !started && !done && !TTS.speaking) {
            done = true; try { TTS.cancel(); } catch (e) {} setTimeout(function () { go(tries - 1); }, 250);
          }
        }, 1600);
      } catch (e) { talkingUntil = 0; }
    };
    // iPhones also drop a line spoken right after cancel(), so leave a longer gap there.
    if (busy) setTimeout(function () { go(1); }, IOS ? 300 : 150); else go(1);
  }
  function stopSpeech() { sayTok++; talkingUntil = 0; try { if (TTS) TTS.cancel(); } catch (e) {} }

  window.GameAudio = {
    ctx: getCtx,          // the shared AudioContext (created on first use)
    out: function () { getCtx(); return out; }, // where effects should connect
    play: play,           // play(fn(ctx, startTime, dest), seconds)
    effect: effect,       // effect([{f, f2, at, dur, type, vol, lp} | {noise:true, at, dur, vol, lp, hp}])
    wake: wake,
    isTalking: talking,   // true while read-aloud is speaking (don't wake audio then)
    say: say,
    stopSpeech: stopSpeech,
    setMuted: function (m) {
      muted = !!m;
      if (muted) { stopSpeech(); pending = []; if (keepAlive) try { keepAlive.pause(); } catch (e) {} }
      else onGesture();
    },
    isMuted: function () { return muted; }
  };
})();
