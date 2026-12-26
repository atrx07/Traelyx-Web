/* Traelyx landing — main controller.
 * Wires the derived drive into the 3D scenes, the charts, the Drive DNA
 * radar and the small interactive controls. Everything visual reads from
 * one source of truth: the drive object built by drive.js.
 */

import { buildDrive, commentaryFor, TONES } from './drive.js';
import { createBackground } from './scene-bg.js';
import { createReplayScene } from './scene-replay.js';
import { createHeroStage } from './scene-hero.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ────────────────────────── drive ────────────────────────── */

const drive = buildDrive({ samples: 1200 });
const S = drive.samples;
const N = S.length;
const EVENTS = drive.events;

function sampleAtTime(u) {
  let lo = 0, hi = N - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (S[mid].tn <= u) lo = mid; else hi = mid;
  }
  const a = S[lo], b = S[Math.min(N - 1, lo + 1)];
  const span = b.tn - a.tn || 1e-6;
  const f = clamp((u - a.tn) / span, 0, 1);
  return {
    i: lo,
    v: lerp(a.v, b.v, f),
    ax: lerp(a.ax, b.ax, f),
    ay: lerp(a.ay, b.ay, f),
    confidence: lerp(a.confidence, b.confidence, f),
    y: lerp(a.y, b.y, f),
  };
}

const fmtClock = (s) => {
  const m = Math.floor(s / 60), ss = Math.floor(s % 60);
  return `${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
};
const kmh = (v) => Math.round(v * 3.6);

/* ────────────────────────── reveal on scroll ──────────────────────────
 * One IntersectionObserver, four entrance variants. Variants are chosen by
 * what the element is (headline → clip, card → rise, copy → plain), and any
 * .reveal inside a [data-stagger] group gets a --i index so siblings cascade
 * instead of all arriving at once.
 */

const revealEls = $$('.reveal');

// 1. stagger indices inside groups
$$('[data-stagger]').forEach((group) => {
  let i = 0;
  Array.from(group.children).forEach((child) => {
    if (child.classList.contains('reveal') || child.querySelector?.('.reveal')) {
      if (child.classList.contains('reveal')) {
        child.style.setProperty('--i', String(i));
        i++;
      }
      child.querySelectorAll?.('.reveal').forEach((el) => {
        el.style.setProperty('--i', String(i));
        i++;
      });
    }
  });
});

// 2. pick an entrance per element type (unless one is already specified)
function pickVariant(el) {
  if (/reveal--/.test(el.className)) return;
  // the hero title lines animate their own transform — leave them alone
  if (el.matches('.hero__title .line')) return;
  if (el.matches('.h2, .kicker')) { el.classList.add('reveal--clip'); return; }
  if (el.matches('.card, .repo, .guardian__card, .contract__panel, .stack, .status, .dna__viz, .replay')) {
    el.classList.add('reveal--rise');
    return;
  }
  if (el.matches('.lead, .dna__note, .hero__facts, .hero__lead')) { el.classList.add('reveal--fade'); return; }
  if (el.matches('.dna__controls, .dna__legend, .verdicts')) { el.classList.add('reveal--scale'); }
}
revealEls.forEach(pickVariant);

/* Reveal trigger.
 *
 * Not an IntersectionObserver: `.reveal--clip` starts at clip-path
 * inset(0 0 100% 0), and a clipped element reports intersectionRatio 0
 * forever — the observer could never fire, so the clip never lifted and
 * every section heading stayed invisible. A rect check doesn't care about
 * the clip, so it can't deadlock. rAF-throttled, runs on scroll, resize
 * and once at boot.
 */
const revealVh = () => window.innerHeight;
function revealCheck() {
  const trigger = revealVh() * 0.92;
  for (const el of revealEls) {
    if (el.classList.contains('is-in')) continue;
    if (el.getBoundingClientRect().top < trigger) el.classList.add('is-in');
  }
}
let revealRaf = 0;
function queueReveal() {
  if (revealRaf) return;
  revealRaf = requestAnimationFrame(() => { revealRaf = 0; revealCheck(); });
}
window.addEventListener('scroll', queueReveal, { passive: true });
window.addEventListener('resize', queueReveal, { passive: true });
revealCheck();

// the module graph booted: cancel the inline no-js fallback in index.html
window.__traelyxReady = true;
document.documentElement.classList.remove('no-boot');

/* ────────────────────────── nav, progress, burger ────────────────────────── */

const nav = $('#nav');
const bar = $('#scrollbar');

function onScroll() {
  const y = window.scrollY;
  nav.classList.toggle('is-stuck', y > 24);
  const max = document.documentElement.scrollHeight - window.innerHeight;
  bar.style.width = `${(max > 0 ? y / max : 0) * 100}%`;
  background?.setScroll(max > 0 ? y / max : 0);
  // the hero stage scrolls out over the hero's own height
  const heroH = document.querySelector('.hero')?.offsetHeight || window.innerHeight;
  heroScroll = Math.min(1, Math.max(0, y / Math.max(1, heroH)));
  heroStage?.setScroll(heroScroll);
  updatePipeline();
}
window.addEventListener('scroll', onScroll, { passive: true });

const burger = $('#burger');
const scrim = $('#nav-scrim');
const navLinks = $('.nav__links');

function syncNavHeight() {
  if (!nav) return;
  document.documentElement.style.setProperty('--nav-h', `${nav.offsetHeight}px`);
}
function setNavOpen(open) {
  nav.classList.toggle('is-open', open);
  burger?.setAttribute('aria-expanded', String(open));
  burger?.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  scrim?.classList.toggle('is-on', open);
  syncNavHeight();
}
burger?.addEventListener('click', () => setNavOpen(!nav.classList.contains('is-open')));
scrim?.addEventListener('click', () => setNavOpen(false));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && nav?.classList.contains('is-open')) {
    setNavOpen(false);
    burger?.focus();
  }
});
$$('.nav__links a').forEach((a) => a.addEventListener('click', () => setNavOpen(false)));
window.addEventListener('resize', syncNavHeight, { passive: true });
syncNavHeight();

/* ────────────────────────── background 3D field ────────────────────────── */

/* ────────────────────────── pointer layer ──────────────────────────
 * A single delegated pointermove drives the card spotlight and the magnetic
 * CTAs. Throttled to one rAF per move; skipped under reduced motion. */

(function pointerLayer() {
  if (reduced) return;

  // -- card spotlight: expose cursor position as CSS custom properties
  const SPOT_SEL = '.card, .repo, .guardian__card, .contract__panel, .stack, .status';
  let spotRaf = 0, spotEvent = null;
  function applySpot() {
    spotRaf = 0;
    if (!spotEvent) return;
    const el = spotEvent.target.closest?.(SPOT_SEL);
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${spotEvent.clientX - r.left}px`);
    el.style.setProperty('--my', `${spotEvent.clientY - r.top}px`);
  }
  window.addEventListener('pointermove', (e) => {
    spotEvent = e;
    if (!spotRaf) spotRaf = requestAnimationFrame(applySpot);
  }, { passive: true });

  // -- pointer tilt: cards lean toward the cursor (deg from card centre)
  const TILT_SEL = '.card, .repo, .guardian__card';
  const tiltEls = $$(TILT_SEL);
  tiltEls.forEach((el) => el.classList.add('tilt'));

  let tiltEl = null, tiltRaf = 0, tiltEv = null;
  function applyTilt() {
    tiltRaf = 0;
    if (!tiltEl || !tiltEv) return;
    const r = tiltEl.getBoundingClientRect();
    const nx = (tiltEv.clientX - (r.left + r.width / 2)) / (r.width / 2);
    const ny = (tiltEv.clientY - (r.top + r.height / 2)) / (r.height / 2);
    // 0.6deg max: 6deg on a 600px card was a 60px shear — it read as broken
    // perspective rather than depth. Inverted Y so the top edge tips away.
    tiltEl.style.setProperty('--ry', `${(nx * 0.6).toFixed(2)}deg`);
    tiltEl.style.setProperty('--rx', `${(-ny * 0.6).toFixed(2)}deg`);
  }
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const el = e.target.closest?.(TILT_SEL);
    if (el !== tiltEl) {
      if (tiltEl) { tiltEl.style.removeProperty('--rx'); tiltEl.style.removeProperty('--ry'); }
      tiltEl = el;
    }
    if (!tiltEl) return;
    tiltEv = e;
    if (!tiltRaf) tiltRaf = requestAnimationFrame(applyTilt);
  }, { passive: true });

  // -- magnetic buttons: pull toward the cursor within a small radius
  const MAG_SEL = '.btn--primary, .btn--ghost, .iconbtn';
  const mags = [];
  $$(MAG_SEL).forEach((el) => {
    mags.push({ el, tx: 0, ty: 0, cx: 0, cy: 0 });
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const m = mags.find((x) => x.el === el);
      // 0.08/0.10: 0.18/0.22 was ~10px on a 60px button — jelly, not weight
      if (m) { m.tx = dx * 0.08; m.ty = dy * 0.10; }
    });
    el.addEventListener('pointerleave', () => {
      const m = mags.find((x) => x.el === el);
      if (m) { m.tx = 0; m.ty = 0; }
    });
  });

  function magTick() {
    requestAnimationFrame(magTick);
    for (const m of mags) {
      m.cx += (m.tx - m.cx) * 0.18;
      m.cy += (m.ty - m.cy) * 0.18;
      if (Math.abs(m.tx - m.cx) < 0.05 && Math.abs(m.ty - m.cy) < 0.05) continue;
      m.el.style.transform = `translate(${m.cx.toFixed(2)}px, ${m.cy.toFixed(2)}px)`;
    }
  }
  if (mags.length) requestAnimationFrame(magTick);
})();

let background = null;
try {
  background = createBackground($('#gl-bg'), { reduced });
} catch (err) {
  console.warn('background scene unavailable:', err);
}

/* ────────────────────────── hero object (drive DNA, in 3D) ────────────────────────── */

let heroStage = null;
try {
  // pass the lap's normalised speed so the fold's colour ramp is the drive
  const vMin = Math.min(...S.map((s) => s.v));
  const vMax = Math.max(...S.map((s) => s.v));
  const driveSpeed = S.map((s) => (vMax > vMin ? (s.v - vMin) / (vMax - vMin) : 0));
  heroStage = createHeroStage($('#gl-hero'), { reduced, driveSpeed });
} catch (err) {
  console.warn('hero stage unavailable:', err);
  const host = $('.hero__stage');
  if (host) host.style.display = 'none';
  document.documentElement.classList.add('no-hero-gl');
}

/* ────────────────────────── hero HUD (ambient loop) ────────────────────────── */

// scroll progress through the hero (0..1): drives both the stage dolly and the HUD scrub
let heroScroll = 0;

(function heroHud() {
  const speedEl = $('#hud-speed');
  const axEl = $('#hud-ax');
  const ayEl = $('#hud-ay');
  const confEl = $('#hud-conf');
  const spark = $('#hud-spark');
  if (!speedEl || !spark) return;

  const ctx = spark.getContext('2d');
  let u = 0.18;
  let last = 0;
  let acc = 0;
  const trail = new Array(90).fill(0);

  function drawSpark() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = spark.clientWidth, h = spark.clientHeight;
    if (spark.width !== Math.floor(w * dpr)) {
      spark.width = Math.floor(w * dpr);
      spark.height = Math.floor(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.beginPath();
    const max = Math.max(1, ...trail);
    trail.forEach((v, i) => {
      const x = (i / (trail.length - 1)) * w;
      const y = h - 3 - (v / max) * (h - 8);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgba(135,165,255,0)');
    g.addColorStop(0.35, 'rgba(135,165,255,.8)');
    g.addColorStop(1, 'rgba(104,211,164,.9)');
    ctx.strokeStyle = g;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  function paint(s) {
    speedEl.textContent = kmh(s.v);
    axEl.textContent = (s.ax >= 0 ? '+' : '') + s.ax.toFixed(1);
    ayEl.textContent = s.ay.toFixed(1);
    confEl.textContent = Math.round(s.confidence * 100);
    confEl.style.color = s.confidence < 0.7 ? 'var(--amber)' : '';
  }

  function tick(now) {
    requestAnimationFrame(tick);
    if (document.hidden) { last = 0; return; }
    if (!last) last = now;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (reduced) return;
    // the HUD reads the same sample stream as the hero stage: scrolling the
    // fold dollies the camera forward, so it scrubs the lap forward too
    u = clamp(0.18 + heroScroll * 0.62 + dt * 0.02, 0, 1);
    if (u > 1) u -= 1;

    acc += dt;
    if (acc < 0.08) return;
    acc = 0;

    const s = sampleAtTime(u);
    paint(s);
    trail.push(s.v);
    trail.shift();
    drawSpark();
  }
  // paint once immediately so the HUD is never left showing em-dashes,
  // including when reduced motion stops the loop above
  paint(sampleAtTime(u));
  drawSpark();
  requestAnimationFrame(tick);
  window.addEventListener('resize', drawSpark);
})();

/* ────────────────────────── principles: offline switch ────────────────────────── */

(function offline() {
  const panel = $('#offline-demo');
  const btn = $('#net-toggle');
  const label = $('#net-label');
  const note = $('#net-note');
  if (!btn) return;

  let online = true;
  function apply() {
    btn.setAttribute('aria-checked', String(online));
    label.textContent = online ? 'Network on' : 'Airplane mode';
    panel.classList.toggle('is-offline', !online);
    $$('[data-cloud]', panel).forEach((chip) => {
      chip.textContent = online ? 'available' : 'needs network';
      chip.className = 'chip' + (online ? '' : ' chip--off');
    });
    note.textContent = online
      ? 'Optional layer online. Nothing above is required for the column on the left.'
      : 'Network gone. Everything on the left keeps working — the trip in your pocket was never waiting on a server.';
  }
  btn.addEventListener('click', () => {
    online = !online;
    apply();
  });
  apply();
})();

/* ────────────────────────── count-up numbers ──────────────────────────
 * Any [data-count] element counts from 0 to its target the first time it
 * scrolls into view. Short, cubic-eased, skipped under reduced motion.
 */

(function counters() {
  const els = $$('[data-count]');
  if (!els.length) return;

  function run(el) {
    const target = parseFloat(el.dataset.count);
    if (!isFinite(target)) return;
    if (reduced) { el.textContent = String(target); return; }
    const t0 = performance.now();
    const dur = 1100;
    function step(now) {
      const p = Math.min(1, (now - t0) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = String(Math.round(target * eased));
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  // The markup ships with the true value, so a page whose JS never runs (or
  // a crawler) still reads "4 jobs". Only zero it when we know we'll animate.
  if (!reduced) els.forEach((el) => { el.textContent = '0'; });

  // reduced motion: show the final value immediately, never a 0 placeholder
  if (reduced) {
    els.forEach((el) => { el.textContent = String(parseFloat(el.dataset.count)); });
    return;
  }

  if (!('IntersectionObserver' in window)) { els.forEach(run); return; }
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) { run(e.target); io.unobserve(e.target); }
    }
  }, { threshold: 0.6 });
  els.forEach((el) => io.observe(el));
})();

/* ────────────────────────── scroll-spy + section rail ──────────────────────────
 * One pass over the sections per scroll frame. Drives the nav's active link
 * and the fixed dot rail on the right. Throttled to rAF.
 */

// mood: 0 calm/blue · 1 energetic/amber · 2 cold/sky ; amp scales field relief
const spySections = [
  { id: 'top', label: 'Hero', mood: 0, amp: 1.0 },
  { id: 'principles', label: 'Local-first', mood: 2, amp: 0.7 },
  { id: 'pipeline', label: 'Pipeline', mood: 0, amp: 1.15 },
  { id: 'replay', label: 'Replay', mood: 1, amp: 1.35 },
  { id: 'dna', label: 'Drive DNA', mood: 0, amp: 0.85 },
  { id: 'integrity', label: 'Integrity', mood: 2, amp: 0.65 },
  { id: 'guardian', label: 'Guardian', mood: 0, amp: 0.8 },
  { id: 'source', label: 'Source', mood: 0, amp: 0.7 },
  { id: 'closing', label: 'Close', mood: 2, amp: 0.6, sel: '.closing' },
];

const railEl = $('#section-rail');
if (railEl) {
  // The rail is a vertical mini-map of the demo route: the same 4.4 km loop
  // the replay draws, rotated to run top-to-bottom, with a marker that slides
  // along it as the page scrolls. Sections map to points on the lap.
  const routePts = [];
  const STEP = Math.max(1, Math.floor(S.length / 90));
  for (let i = 0; i < S.length; i += STEP) routePts.push({ x: S[i].x, z: S[i].z });
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of routePts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const RW = 28, RH = 196;
  const spanX = Math.max(1, maxX - minX), spanZ = Math.max(1, maxZ - minZ);
  const sx = RW / spanX, sz = RH / spanZ;
  const s = Math.min(sx, sz);
  const ox = (RW - spanX * s) / 2, oz = (RH - spanZ * s) / 2;
  const proj = (p) => [ox + (p.x - minX) * s, RH - (oz + (p.z - minZ) * s)];
  const pathD = routePts
    .map((p, i) => { const [x, y] = proj(p); return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`; })
    .join(' ') + ' Z';

  railEl.innerHTML = `
    <svg class="railmap" viewBox="0 0 ${RW} ${RH}" aria-hidden="true">
      <path class="railmap__track" d="${pathD}"/>
      <path class="railmap__done" d="${pathD}"/>
      <circle class="railmap__dot" id="rail-dot" cx="${ox}" cy="${RH - oz}" r="2.6"/>
    </svg>
    <div class="railmap__stops">
      ${spySections.map((s) => `<a href="#${s.id}" data-spy="${s.id}"><span>${s.label}</span></a>`).join('')}
    </div>`;
}
const railDot = $('#rail-dot');
const railTrack = $('.railmap__track');
const railDone = $('.railmap__done');
if (railTrack && railDone) {
  const len = railTrack.getTotalLength();
  railDone.style.strokeDasharray = String(len);
  railDone.style.strokeDashoffset = String(len);
}

const navLinkFor = {};
$$('.nav__links a').forEach((a) => {
  const id = (a.getAttribute('href') || '').replace('#', '');
  if (id) navLinkFor[id] = a;
});

let spyRaf = 0;
let lastSpy = '';
function runSpy() {
  spyRaf = 0;
  const anchorY = window.innerHeight * 0.38;
  let current = 'top';
  for (const s of spySections) {
    const el = document.querySelector(`#${s.id}`) || document.querySelector(s.sel);
    if (!el) continue;
    if (el.getBoundingClientRect().top <= anchorY) current = s.id;
  }
  if (current === lastSpy) return;
  lastSpy = current;
  const sec = spySections.find((x) => x.id === current);
  if (sec) background?.setMood?.(sec.mood, sec.amp);
  $$('.section-rail a').forEach((a) => a.classList.toggle('is-active', a.dataset.spy === current));
  Object.entries(navLinkFor).forEach(([id, a]) => a.classList.toggle('is-active', id === current));

  // slide the route mini-map marker along the lap in step with the page
  if (railDone && railDot) {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const t = max > 0 ? clamp(window.scrollY / max, 0, 1) : 0;
    const total = railDone.style.strokeDasharray ? parseFloat(railDone.style.strokeDasharray) : 0;
    if (total) {
      railDone.style.strokeDashoffset = String(total * (1 - t));
      const p = railDone.getPointAtLength(total * t);
      railDot.setAttribute('cx', p.x.toFixed(1));
      railDot.setAttribute('cy', p.y.toFixed(1));
    }
  }
}

window.addEventListener('scroll', () => {
  if (!spyRaf) spyRaf = requestAnimationFrame(runSpy);
}, { passive: true });
runSpy();

/* ────────────────────────── pipeline scroll sync ────────────────────────── */

const pipeSteps = $$('.pipe__step');
const pipeIndex = $('#pipe-index');
const pipeTitle = $('#pipe-title');
const pipeSub = $('#pipe-sub');
const pipeLine = $('#pipe-line');
const pipeNodes = $('#pipe-nodes');

if (pipeSteps.length) {
  pipeNodes.innerHTML = pipeSteps.map(() => '<span></span>').join('');
}
const pipeDotEls = $$('#pipe-nodes span');
let pipeActive = -1;

function updatePipeline() {
  if (!pipeSteps.length) return;
  const vh = window.innerHeight;
  const anchor = vh * 0.42;
  let idx = 0;
  for (let i = 0; i < pipeSteps.length; i++) {
    const r = pipeSteps[i].getBoundingClientRect();
    if (r.top - anchor < 0) idx = i;
  }
  // progress through the active step, for the line
  const r = pipeSteps[idx].getBoundingClientRect();
  const local = clamp(1 - (r.top - anchor) / Math.max(1, r.height), 0, 1);
  if (idx !== pipeActive) {
    pipeActive = idx;
    const el = pipeSteps[idx];
    pipeIndex.textContent = String(idx + 1).padStart(2, '0');
    pipeTitle.textContent = el.dataset.title;
    pipeSub.textContent = el.dataset.sub;
    pipeSteps.forEach((s, i) => s.classList.toggle('is-active', i === idx));
    pipeDotEls.forEach((d, i) => d.classList.toggle('on', i <= idx));
  }
  pipeLine.style.width = `${((idx + local) / pipeSteps.length) * 100}%`;
}

/* ────────────────────────── replay scene ────────────────────────── */

const replayCanvas = $('#gl-replay');
let replay = null;

const rSpeed = $('#r-speed');
const rClock = $('#r-clock');
const rTotal = $('#r-total');
const barAx = $('#bar-ax');
const barAy = $('#bar-ay');
const barConf = $('#bar-conf');
const valAx = $('#val-ax');
const valAy = $('#val-ay');
const valConf = $('#val-conf');
const bubble = $('#bubble');
const bubbleText = $('#bubble-text');
const eventPop = $('#event-pop');
const eventTitle = $('#event-title');
const eventDetail = $('#event-detail');
const scrub = $('#scrub');
const scrubEvents = $('#scrub-events');
const btnPlay = $('#btn-play');
const btnReset = $('#btn-reset');
const replayStage = $('#replay-stage');
const speedSeg = $('#speed-seg');
const toneSeg = $('#tone-seg');

let tone = 'dry';
let rate = 1;
let scrubActive = false;

if (rTotal) rTotal.textContent = fmtClock(drive.duration);

/* scrub ticks for each event */
if (scrubEvents) {
  scrubEvents.innerHTML = EVENTS.map(
    (e) =>
      `<i data-kind="${e.kind}" data-tn="${e.tn.toFixed(4)}" style="left:${(e.tn * 100).toFixed(2)}%" title="${e.title}"></i>`
  ).join('');
  var scrubTicks = $$('#scrub-events i');
} else {
  var scrubTicks = [];
}

/* tapping a tick seeks there — the 3D beacons have fat hit spheres, the
   timeline ticks were title-only and invisible on touch */
scrubEvents?.addEventListener('click', (e) => {
  const tick = e.target.closest('i[data-tn]');
  if (!tick) return;
  const tn = parseFloat(tick.dataset.tn);
  if (!isFinite(tn)) return;
  replay?.pause();
  btnPlay?.classList.remove('is-playing');
  replay?.setProgress(tn, true);
  if (scrub) scrub.value = String(tn);
  lastProgress = -1;
  updateReplayUi(tn);
  replayStage?.classList.add('has-interacted');
});

/* chart setup */
function setupCanvas(canvas) {
  const ctx = canvas.getContext('2d');
  // Resizing a canvas clears it, so only touch width/height when it actually
  // changed. Calling this every frame was re-allocating the bitmap at 60 fps.
  let lastW = 0, lastH = 0, lastDpr = 0;
  function size() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 300;
    const h = canvas.clientHeight || 90;
    if (w !== lastW || h !== lastH || dpr !== lastDpr) {
      lastW = w; lastH = h; lastDpr = dpr;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w, h };
  }
  return { ctx, size };
}

const speedChart = { el: $('#chart-speed'), ...setupCanvas($('#chart-speed')) };
const gChart = { el: $('#chart-g'), ...setupCanvas($('#chart-g')) };

const maxSpeed = Math.max(...S.map((s) => s.v));
const maxG = Math.max(3.4, ...S.map((s) => Math.max(Math.abs(s.ax), s.ay)));

function drawSpeedChart(progress) {
  const { ctx, el } = speedChart;
  const { w, h } = speedChart.size();
  ctx.clearRect(0, 0, w, h);
  const pad = 4;
  const y0 = h - pad;
  const yFor = (v) => y0 - (v / (maxSpeed * 1.06)) * (h - pad * 2);
  const xFor = (tn) => tn * w;

  // baseline grid
  ctx.strokeStyle = 'rgba(165,175,186,.09)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 3; i++) {
    const y = pad + (i / 3) * (h - pad * 2);
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }

  // full trace, dim
  ctx.beginPath();
  for (let i = 0; i < N; i++) {
    const x = xFor(S[i].tn), y = yFor(S[i].v);
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.strokeStyle = 'rgba(165,175,186,.28)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // completed trace: fill + stroke
  const upto = Math.max(2, Math.round(progress * (N - 1)));
  const grad = ctx.createLinearGradient(0, pad, 0, h);
  grad.addColorStop(0, 'rgba(135,165,255,.34)');
  grad.addColorStop(1, 'rgba(135,165,255,0)');
  ctx.beginPath();
  ctx.moveTo(0, y0);
  for (let i = 0; i <= upto; i++) ctx.lineTo(xFor(S[i].tn), yFor(S[i].v));
  ctx.lineTo(xFor(S[upto].tn), y0);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.beginPath();
  for (let i = 0; i <= upto; i++) {
    const x = xFor(S[i].tn), y = yFor(S[i].v);
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.strokeStyle = '#87a5ff';
  ctx.lineWidth = 1.8;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // head
  const hx = xFor(S[upto].tn), hy = yFor(S[upto].v);
  ctx.beginPath(); ctx.arc(hx, hy, 3.2, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
  ctx.beginPath(); ctx.arc(hx, hy, 7, 0, Math.PI * 2); ctx.fillStyle = 'rgba(135,165,255,.25)'; ctx.fill();
}

function drawGChart(progress) {
  const { ctx } = gChart;
  const { w, h } = gChart.size();
  ctx.clearRect(0, 0, w, h);
  const pad = 4;
  const mid = h / 2;
  const yFor = (v) => mid - (clamp(v, -maxG, maxG) / maxG) * (h / 2 - pad);
  const xFor = (tn) => tn * w;

  ctx.strokeStyle = 'rgba(165,175,186,.13)';
  ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(w, mid); ctx.stroke();

  const upto = Math.max(2, Math.round(progress * (N - 1)));

  function line(key, color, alpha) {
    // full, dim
    ctx.beginPath();
    for (let i = 0; i < N; i++) {
      const x = xFor(S[i].tn), y = yFor(S[i][key]);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.strokeStyle = `rgba(255,255,255,${alpha * 0.28})`;
    ctx.lineWidth = 1;
    ctx.stroke();

    // done, bright
    ctx.beginPath();
    for (let i = 0; i <= upto; i++) {
      const x = xFor(S[i].tn), y = yFor(S[i][key]);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const hx = xFor(S[upto].tn), hy = yFor(S[upto][key]);
    ctx.beginPath(); ctx.arc(hx, hy, 2.6, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
  }
  line('ax', '#87a5ff', 1);
  line('ay', '#68d3a4', 1);
}

function drawCharts(progress) {
  drawSpeedChart(progress);
  drawGChart(progress);
}

/* HUD + commentary update */
let lastProgress = -1;
let lastEventId = -99;

function updateReplayUi(progress) {
  if (progress === lastProgress) return;
  lastProgress = progress;

  const s = sampleAtTime(progress);
  rSpeed.textContent = kmh(s.v);
  rClock.textContent = fmtClock(progress * drive.duration);

  // ax bar (bidirectional)
  const axN = clamp(s.ax / 4.2, -1, 1);
  barAx.style.left = axN >= 0 ? '50%' : `${50 + axN * 50}%`;
  barAx.style.width = `${Math.abs(axN) * 50}%`;
  barAx.style.background = s.ax < 0 ? 'var(--amber)' : 'var(--blue)';
  valAx.textContent = (s.ax >= 0 ? '+' : '') + s.ax.toFixed(1);

  const ayN = clamp(s.ay / 4.2, 0, 1);
  barAy.style.left = '50%';
  barAy.style.width = `${ayN * 50}%`;
  barAy.style.background = 'var(--green)';
  valAy.textContent = s.ay.toFixed(1);

  barConf.style.width = `${s.confidence * 100}%`;
  barConf.style.background = s.confidence < 0.7 ? 'var(--amber)' : 'var(--green)';
  valConf.textContent = `${Math.round(s.confidence * 100)}%`;

  // active event near this time (window ~ ±1.4% of lap time)
  let active = null;
  for (const e of EVENTS) {
    const d = Math.abs(e.tn - progress);
    const dd = Math.min(d, 1 - d);
    if (dd < 0.012) { active = e; break; }
  }

  // event popup
  if (active) {
    if (lastEventId !== active.id) {
      lastEventId = active.id;
      eventTitle.textContent = active.title;
      eventDetail.textContent = active.detail;
      eventPop.hidden = false;
    }
  } else {
    eventPop.hidden = true;
    if (lastEventId !== -99) lastEventId = -99;
  }

  // scrub ticks past-state
  for (const t of scrubTicks) t.classList.toggle('past', parseFloat(t.style.left) / 100 < progress);

  // commentary
  if (tone === 'silent') {
    bubble.classList.remove('on');
  } else {
    const line = commentaryFor(tone, s, active);
    if (line) {
      bubbleText.textContent = line;
      bubble.classList.add('on');
    } else {
      bubble.classList.remove('on');
    }
  }

  drawCharts(progress);
}

/* ── build scene ── */

if (replayCanvas) {
  try {
    replay = createReplayScene(replayCanvas, drive, {
      onProgress: (p) => {
        if (!scrubActive) scrub.value = String(p);
        updateReplayUi(p);
      },
      onEnded: () => {
        btnPlay.classList.remove('is-playing');
        btnPlay.setAttribute('aria-label', 'Play replay');
      },
      onInteract: () => replayStage.classList.add('has-interacted'),
      onVisible: () => {},
      onSeek: (tn, ev) => {
        // clicking a beacon jumps the replay to that event
        replay?.pause();
        btnPlay?.classList.remove('is-playing');
        replay?.setProgress(tn, true);
        if (scrub) scrub.value = String(tn);
        lastProgress = -1;
        updateReplayUi(tn);
        replayStage?.classList.add('has-interacted');
      },
    });
  } catch (err) {
    console.warn('replay scene unavailable:', err);
    replayCanvas.parentElement.innerHTML =
      '<div style="display:grid;place-items:center;height:100%;color:var(--text-3);font-size:.8rem">WebGL unavailable — the charts below still replay the same data.</div>';
  }
}

window.__traelyx = { drive, replay, get background() { return background; }, get heroStage() { return heroStage; } };

/* controls */
btnPlay?.addEventListener('click', () => {
  if (!replay) return;
  const playing = replay.toggle();
  btnPlay.classList.toggle('is-playing', playing);
  btnPlay.setAttribute('aria-label', playing ? 'Pause replay' : 'Play replay');
});

btnReset?.addEventListener('click', () => {
  if (!replay) return;
  replay.reset();
  btnPlay.classList.remove('is-playing');
  scrub.value = '0';
  lastProgress = -1;
  updateReplayUi(0);
});

scrub?.addEventListener('input', () => {
  if (!replay) return;
  scrubActive = true;
  replay.pause();
  btnPlay.classList.remove('is-playing');
  replay.setProgress(parseFloat(scrub.value), true);
  lastProgress = -1;
  updateReplayUi(parseFloat(scrub.value));
});

scrub?.addEventListener('change', () => {
  scrubActive = false;
});

speedSeg?.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-rate]');
  if (!b) return;
  rate = parseFloat(b.dataset.rate);
  replay?.setRate(rate);
  $$('button', speedSeg).forEach((x) => {
    const on = x === b;
    x.classList.toggle('on', on);
    x.setAttribute('aria-pressed', String(on));
  });
});

toneSeg?.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tone]');
  if (!b) return;
  tone = b.dataset.tone;
  $$('button', toneSeg).forEach((x) => {
    const on = x === b;
    x.classList.toggle('on', on);
    x.setAttribute('aria-pressed', String(on));
  });
  lastProgress = -1;
  updateReplayUi(parseFloat(scrub?.value || '0'));
});

/* initial paint */
updateReplayUi(0);
drawCharts(0);

/* pause the scene when it scrolls out of view (saves battery) */
if (replayCanvas && 'IntersectionObserver' in window) {
  let wasPlaying = false;
  const io = new IntersectionObserver(
    (entries) => {
      const vis = entries[0].isIntersecting;
      if (!replay) return;
      if (!vis) {
        wasPlaying = replay.playing;
        replay.pause();
      } else if (wasPlaying) {
        replay.play();
        btnPlay?.classList.add('is-playing');
      }
    },
    { threshold: 0.05 }
  );
  io.observe(replayCanvas);
}

/* ────────────────────────── drive DNA signature ──────────────────────────
 * Port of the app's own signature widget
 * (lib/features/drive_dna/presentation/drive_dna_signature.dart).
 * Five concentric arc rings, each a dimension: same start angles, sweeps,
 * palette, missing-evidence tick marks, endpoint dot and prior-value marker.
 * The radar chart this replaces was a stock cliché; this is the fingerprint
 * the product actually draws.
 */

const DNA_DIMS = [
  { key: 'smoothness', label: 'Smoothness', sub: 'jerk / transition behaviour', value: 86, delta: 12, need: 5 },
  { key: 'braking', label: 'Braking control', sub: 'progressiveness · recovery', value: 79, delta: -8, need: 6 },
  { key: 'acceleration', label: 'Acceleration control', sub: 'positive longitudinal', value: 84, delta: 5, need: 7 },
  { key: 'cornering', label: 'Cornering control', sub: 'lateral build-up / release', value: 72, delta: -14, need: 9 },
  { key: 'consistency', label: 'Consistency', sub: 'variance vs your baseline', value: 88, delta: 9, need: 12 },
];

// geometry from the Flutter painter — radians, ring 0 outermost
const START_ANGLES = [-2.72, -2.35, -2.92, -2.5, -2.18];
const TRACK_SWEEPS = [5.0, 4.62, 5.18, 4.82, 5.08];
const RING_PALETTE = ['#87a5ff', '#68d3a4', '#75b7ff', '#f1b75a', '#f4f6f8'];

const ringsSvg = $('#dna-rings');
const dnaLegend = $('#dna-legend');
const dnaState = $('#dna-state');
const dnaTrips = $('#dna-tripslabel');
const dnaCenterValue = $('#dna-center-value');
const dnaCenterLabel = $('#dna-center-label');
const dimsList = $('#dims');
const tripSlider = $('#trip-slider');

const SR = 420;
const SC = SR / 2;
const OUTER = SC - 14;            // painter: min(w,h)/2 - 10
const SPACING = Math.max(15, OUTER * 0.105);
const STROKE = Math.max(7, OUTER * 0.052);

// arc path for a ring: start angle -> sweep (radians, clockwise-positive in SVG)
function arcPath(radius, start, sweep) {
  const x0 = SC + Math.cos(start) * radius;
  const y0 = SC + Math.sin(start) * radius;
  const x1 = SC + Math.cos(start + sweep) * radius;
  const y1 = SC + Math.sin(start + sweep) * radius;
  const large = sweep > Math.PI ? 1 : 0;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${radius.toFixed(2)} ${radius.toFixed(2)} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

const NS = 'http://www.w3.org/2000/svg';
function mkEl(tag, attrs = {}) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function buildSignature() {
  if (!ringsSvg) return;
  ringsSvg.innerHTML = '';

  // faint concentric guide rings behind the tracks, for depth
  for (let r = 0; r < DNA_DIMS.length; r++) {
    const radius = OUTER - r * SPACING;
    if (radius <= 58) break;
    ringsSvg.appendChild(mkEl('circle', {
      cx: SC, cy: SC, r: radius.toFixed(2),
      fill: 'none', stroke: 'rgba(165,175,186,.035)', 'stroke-width': 1, "stroke-dasharray": '2 6',
    }));
  }

  for (let i = 0; i < DNA_DIMS.length; i++) {
    const radius = OUTER - i * SPACING;
    if (radius <= 58) break;

    // track (full sweep, dim)
    ringsSvg.appendChild(mkEl('path', {
      d: arcPath(radius, START_ANGLES[i], TRACK_SWEEPS[i]),
      fill: 'none', stroke: 'rgba(71,84,103,.72)',
      'stroke-width': STROKE.toFixed(2), 'stroke-linecap': 'round',
    }));

    // active sweep (value), animated in via stroke-dasharray
    const active = mkEl('path', {
      d: arcPath(radius, START_ANGLES[i], TRACK_SWEEPS[i]),
      fill: 'none', stroke: RING_PALETTE[i],
      'stroke-width': STROKE.toFixed(2), 'stroke-linecap': 'round',
      'data-ring': i,
    });
    ringsSvg.appendChild(active);

    // three short tick marks on the track when evidence is missing
    const ticks = mkEl('g', { 'data-ticks': i, opacity: '0' });
    for (let tick = 1; tick <= 3; tick++) {
      const angle = START_ANGLES[i] + TRACK_SWEEPS[i] * (0.18 + tick * 0.16);
      ticks.appendChild(mkEl('line', {
        x1: (SC + Math.cos(angle) * (radius - STROKE)).toFixed(2),
        y1: (SC + Math.sin(angle) * (radius - STROKE)).toFixed(2),
        x2: (SC + Math.cos(angle) * (radius + STROKE)).toFixed(2),
        y2: (SC + Math.sin(angle) * (radius + STROKE)).toFixed(2),
        stroke: '#8b97a6', 'stroke-width': 2, 'stroke-linecap': 'round',
      }));
    }
    ringsSvg.appendChild(ticks);

    // endpoint dot + prior-value marker (drawn at the end of the arc)
    ringsSvg.appendChild(mkEl('circle', { 'data-end-dot': i, r: (STROKE * 0.42).toFixed(2), fill: RING_PALETTE[i], opacity: '0' }));
    ringsSvg.appendChild(mkEl('circle', { 'data-marker': i, r: (STROKE * 0.54).toFixed(2), fill: '#0b0e12', stroke: '#f4f6f8', 'stroke-width': 2, opacity: '0' }));
  }
}

let dnaTripCount = 48;
let dnaRaf = 0;

function dnaCompute(trips) {
  return DNA_DIMS.map((d) => {
    const eligible = trips >= d.need;
    if (!eligible) return { ...d, eligible: false, shown: 0 };
    const settle = 0.86 + 0.14 * Math.min(1, (trips - d.need + 2) / 26);
    return { ...d, eligible: true, shown: Math.round(d.value * settle) };
  });
}

function dnaRender(trips) {
  const vals = dnaCompute(trips);
  const avail = vals.filter((v) => v.eligible).length;

  const lifecycle = trips < 5 ? 'uncalibrated' : avail < DNA_DIMS.length ? 'emerging' : 'established';
  const profile = avail === DNA_DIMS.length ? 'Complete' : avail > 0 ? 'Partial' : 'Unavailable';

  if (dnaState) dnaState.textContent = lifecycle;
  if (dnaTrips) dnaTrips.textContent = `${trips} valid trip${trips === 1 ? '' : 's'}`;
  if (dnaCenterValue) dnaCenterValue.textContent = String(trips);
  if (dnaCenterLabel) dnaCenterLabel.textContent = profile;

  cancelAnimationFrame(dnaRaf);
  const t0 = performance.now();
  const DUR = 900;

  function step(now) {
    const p = Math.min(1, (now - t0) / DUR);
    const eased = 1 - Math.pow(1 - p, 3);

    vals.forEach((v, i) => {
      const radius = OUTER - i * SPACING;
      if (radius <= 58) return;
      const active = ringsSvg.querySelector(`[data-ring="${i}"]`);
      const ticks = ringsSvg.querySelector(`[data-ticks="${i}"]`);
      const dot = ringsSvg.querySelector(`[data-end-dot="${i}"]`);
      const marker = ringsSvg.querySelector(`[data-marker="${i}"]`);

      if (!v.eligible) {
        active.setAttribute('opacity', '0');
        ticks.setAttribute('opacity', '1');
        dot.setAttribute('opacity', '0');
        marker.setAttribute('opacity', '0');
        return;
      }
      ticks.setAttribute('opacity', '0');
      const norm = Math.min(1, v.shown / 100) * eased;
      const sweep = TRACK_SWEEPS[i] * norm;
      active.setAttribute('d', arcPath(radius, START_ANGLES[i], sweep));
      active.setAttribute('opacity', '1');

      if (p > 0.98) {
        const endA = START_ANGLES[i] + TRACK_SWEEPS[i] * Math.min(1, v.shown / 100);
        dot.setAttribute('cx', (SC + Math.cos(endA) * radius).toFixed(2));
        dot.setAttribute('cy', (SC + Math.sin(endA) * radius).toFixed(2));
        dot.setAttribute('opacity', '1');

        const prev = Math.min(1, Math.max(0, (v.shown - v.delta) / 100));
        const prevA = START_ANGLES[i] + TRACK_SWEEPS[i] * prev;
        marker.setAttribute('cx', (SC + Math.cos(prevA) * radius).toFixed(2));
        marker.setAttribute('cy', (SC + Math.sin(prevA) * radius).toFixed(2));
        marker.setAttribute('opacity', '1');
      } else {
        dot.setAttribute('opacity', '0');
        marker.setAttribute('opacity', '0');
      }
    });

    if (p < 1) dnaRaf = requestAnimationFrame(step);
  }
  dnaRaf = requestAnimationFrame(step);

  // legend: colour swatch per dimension, matching the rings
  if (dnaLegend) {
    dnaLegend.innerHTML = vals
      .map((v, i) => `<span class="dna__legenditem"><i style="background:${RING_PALETTE[i]};opacity:${v.eligible ? 1 : 0.25}"></i>${v.label}</span>`)
      .join('');
  }

  if (!dimsList) return;
  dimsList.innerHTML = vals
    .map((v, i) => {
      const sign = v.delta > 0 ? '+' : '';
      return `<li class="${v.eligible ? '' : 'is-missing'}">
        <div>
          <div class="dims__name"><i class="dims__dot" style="background:${RING_PALETTE[i]};opacity:${v.eligible ? 1 : 0.25}"></i>${v.label}</div>
          <div class="dims__sub">${v.eligible ? `recent delta ${sign}${v.delta} · ${trips} eligible trips` : `needs ${v.need} eligible trips`}</div>
        </div>
        <div class="dims__val ${v.eligible ? '' : 'is-missing'}">${v.eligible ? `${v.shown}<small>/100</small>` : 'insufficient data'}</div>
        <div class="dims__bar"><i style="width:${v.eligible ? v.shown : 0}%;background:${RING_PALETTE[i]}"></i></div>
      </li>`;
    })
    .join('');
}

buildSignature();
dnaRender(dnaTripCount);

tripSlider?.addEventListener('input', () => {
  dnaTripCount = parseInt(tripSlider.value, 10);
  dnaRender(dnaTripCount);
});

/* ────────────────────────── integrity: verdict picker ────────────────────────── */

(function verdicts() {
  const wrap = $('#verdicts');
  const note = $('#verdict-note');
  if (!wrap) return;
  const notes = {
    verified: 'state: verified — evidence checks passed; eligible for scoring and baselines',
    questionable: 'state: questionable — shown and explained, but excluded from ranking',
    unranked: 'state: unranked — kept in the local record, outside every comparison',
  };
  const def = 'verified';
  function set(v) {
    $$('.verdict', wrap).forEach((el) => {
      const on = el.dataset.v === v;
      el.classList.toggle('is-on', on);
      el.setAttribute('aria-pressed', String(on));
    });
    note.textContent = notes[v];
  }
  wrap.addEventListener('click', (e) => {
    const v = e.target.closest('.verdict');
    if (v) set(v.dataset.v);
  });
  set(def);
})();

/* ────────────────────────── integrity: confidence mini chart ────────────────────────── */

(function confChart() {
  const svg = $('#conf-chart');
  if (!svg) return;
  const w = 300, h = 90;
  const stride = Math.ceil(N / 150);
  let d = '';
  let dFill = '';
  let minI = 0;
  for (let i = 0; i < N; i += stride) {
    const x = (S[i].tn) * w;
    const y = 8 + (1 - S[i].confidence) * (h - 20);
    d += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)} `;
    if (S[i].confidence < S[minI].confidence) minI = i;
  }
  dFill = `${d} L${w},${h} L0,${h} Z`;

  const mx = S[minI].tn * w;
  const my = 8 + (1 - S[minI].confidence) * (h - 20);

  svg.innerHTML = `
    <defs>
      <linearGradient id="cg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#68d3a4" stop-opacity=".22"/>
        <stop offset="1" stop-color="#68d3a4" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <path d="${dFill}" fill="url(#cg)"/>
    <path d="${d}" fill="none" stroke="#68d3a4" stroke-width="1.5" stroke-linejoin="round"/>
    <line x1="${mx}" y1="0" x2="${mx}" y2="${h}" stroke="#f1b75a" stroke-width="1" stroke-dasharray="2 4" opacity=".7"/>
    <circle cx="${mx}" cy="${my}" r="3" fill="#f1b75a"/>
    <text x="${Math.min(mx + 6, w - 70)}" y="${Math.max(my - 6, 12)}" fill="#f1b75a" font-size="10.5" font-family="JetBrains Mono, monospace">min ${(S[minI].confidence * 100).toFixed(0)}%</text>
  `;
})();

/* ────────────────────────── guardian card ────────────────────────── */

(function guardian() {
  const card = $('.guardian__card');
  const toggle = $('#gc-toggle');
  const chip = $('#gc-chip');
  const journal = $('#gc-journal');
  if (!toggle) return;
  const perms = $$('[data-perm]', card);
  let on = true;

  function apply() {
    toggle.setAttribute('aria-checked', String(on));
    card.classList.toggle('is-off', !on);
    chip.textContent = on ? 'paired' : 'revoked';
    chip.className = 'chip ' + (on ? 'chip--ok' : 'chip--off');
    perms.forEach((p) => {
      const stateOn = on && p.dataset.state !== 'off';
      p.textContent = stateOn ? 'on' : 'off';
      p.className = 'chip' + (stateOn ? ' chip--ok' : ' chip--off');
    });
  }
  // remember the initial per-permission states from markup
  perms.forEach((p) => (p.dataset.state = p.classList.contains('chip--off') ? 'off' : 'on'));

  toggle.addEventListener('click', () => {
    on = !on;
    apply();
    const now = new Date();
    const t = [now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
    const row = document.createElement('div');
    row.style.display = 'contents';
    row.innerHTML = `<span>${t}</span><span>${on ? 'permissions restored · journal recorded' : 'pairing revoked · both sides notified'}</span>`;
    journal.appendChild(row);
    if (journal.children.length > 12) journal.removeChild(journal.children[0]), journal.removeChild(journal.children[0]);
  });
  apply();
})();

/* ────────────────────────── resize ────────────────────────── */

let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    background?.resize();
    heroStage?.resize();
    replay?.resize();
    lastProgress = -1;
    updateReplayUi(parseFloat(scrub?.value || '0'));
    drawCharts(parseFloat(scrub?.value || '0'));
  }, 120);
});

/* first paint */
onScroll();
updateReplayUi(0);
