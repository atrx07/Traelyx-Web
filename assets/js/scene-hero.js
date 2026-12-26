/* Traelyx — hero scene.
 *
 * The fold is one full-bleed WebGL stage that sits BEHIND the copy.
 * Everything in it is procedural: no textures, no model files.
 *
 *   1. TELEMETRY STRANDS — 13k points braided into a receding tunnel of
 *      strands. A travelling wave runs along each strand, a slow curl
 *      keeps the bundle alive, and the pointer pushes a soft bulge through
 *      the field. Colour is the same speed ramp the replay uses
 *      (blue → green → amber), so the fold and the drive tell one story.
 *
 *   2. DRIVE DNA — the app's five arc rings (exact start angles, sweeps
 *      and palette from drive_dna_signature.dart) drawn as hairline
 *      emissive strokes around a centre badge, with a bead at each arc
 *      head, a slow halo ring, and a soft glow behind the whole thing.
 *
 * A sparse stardust field adds depth, bloom makes the strokes read as
 * light, and scroll dollies the camera forward out of the fold.
 *
 * If WebGL is unavailable createHeroStage throws; main.js hides the stage
 * and the copy stays readable on the page background.
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const START_ANGLES = [-2.72, -2.35, -2.92, -2.5, -2.18];
const TRACK_SWEEPS = [5.0, 4.62, 5.18, 4.82, 5.08];
const RING_COLORS = [0x87a5ff, 0x68d3a4, 0x75b7ff, 0xf1b75a, 0xf4f6f8];
const ARC_VALUES = [0.86, 0.79, 0.84, 0.72, 0.88];

/* deterministic hash: the fold is identical on every load */
function rnd(i) {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export function createHeroStage(canvas, opts = {}) {
  const reduced = !!opts.reduced;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  // Transparent clear: the page's own #0b0e12 shows through. Clearing to a
  // colour here gets sRGB-encoded a second time on the output pass (11 → 60)
  // and lifts the whole fold by ~45 luma. No tone mapping either: the neon
  // strokes should clip at 1.0, and ACES would desaturate them.
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const FOV = 42;
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 400);
  camera.position.set(0, 0, 14);

  /* ══════════════════════════════════════════════════════════════
     1. TELEMETRY STRANDS — driven by the same sample stream the replay
        plays, so the fold's colour ramp literally is the lap.
     ══════════════════════════════════════════════════════════════ */

  const STRANDS = 6;
  const PER = 1900;

  // the drive's normalised speed per station (0..1), if a drive was passed in
  const driveSpeed = opts.driveSpeed || null;

  const strandR = [];
  const strandPhase = [];
  for (let s = 0; s < STRANDS; s++) {
    strandR.push(2.0 + rnd(s * 3.1) * 3.6);
    strandPhase.push(rnd(s * 7.7 + 1) * Math.PI * 2);
  }

  const N = STRANDS * PER;
  const pos = new Float32Array(N * 3);
  const aT = new Float32Array(N);
  const aR = new Float32Array(N);
  const aSpeed = new Float32Array(N);
  const aStrand = new Float32Array(N);

  let k = 0;
  for (let s = 0; s < STRANDS; s++) {
    const R = strandR[s];
    const ph = strandPhase[s];
    for (let i = 0; i < PER; i++) {
      const t = i / (PER - 1);
      // helix around the z axis, radius breathing, sweeping through depth
      const ang = ph + t * Math.PI * 2.0 * 2.4;
      const rr = R * (0.5 + 0.5 * Math.sin(t * Math.PI * 2.0 + ph));
      const x = Math.cos(ang) * rr;
      const y = Math.sin(ang) * rr * (0.7 + 0.3 * Math.cos(t * 3.1 + s));
      const z = -30 + t * 30; // recedes from just in front of the camera

      pos[k * 3] = x;
      pos[k * 3 + 1] = y;
      pos[k * 3 + 2] = z;

      aT[k] = t;
      aR[k] = rnd(s * 1000 + i * 0.37);
      // speed ramp: real lap speed when we have it, so the fold and the replay
      // share one colour story; the phase offset keeps the six strands from
      // reading as one flat band.
      if (driveSpeed) {
        const si = Math.min(driveSpeed.length - 1, Math.floor(t * (driveSpeed.length - 1)));
        aSpeed[k] = Math.min(1, Math.max(0, driveSpeed[si] * (0.82 + 0.18 * Math.sin(ph + s))));
      } else {
        aSpeed[k] = 0.5 + 0.5 * Math.sin(t * 9.0 + ph * 2.0);
      }
      aStrand[k] = s;
      k++;
    }
  }

  const fieldGeo = new THREE.BufferGeometry();
  fieldGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  fieldGeo.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
  fieldGeo.setAttribute('aR', new THREE.BufferAttribute(aR, 1));
  fieldGeo.setAttribute('aSpeed', new THREE.BufferAttribute(aSpeed, 1));
  fieldGeo.setAttribute('aStrand', new THREE.BufferAttribute(aStrand, 1));

  const fieldUniforms = {
    uTime: { value: 0 },
    uPointer: { value: new THREE.Vector2(0, 0) },   // world coords at z=0
    uPointerStr: { value: 0 },
    uPixelRatio: { value: 1 },
    uIntro: { value: 0 },
    uColBlue: { value: new THREE.Color(0x87a5ff) },
    uColGreen: { value: new THREE.Color(0x68d3a4) },
    uColAmber: { value: new THREE.Color(0xf1b75a) },
  };

  const fieldMat = new THREE.ShaderMaterial({
    uniforms: fieldUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntro;
      uniform float uPixelRatio;
      uniform vec2 uPointer;
      uniform float uPointerStr;
      attribute float aT;
      attribute float aR;
      attribute float aSpeed;
      attribute float aStrand;
      varying float vGlow;
      varying float vSpeed;
      varying float vFade;

      void main() {
        vec3 p = position;

        // travelling wave along the strand
        float w = aT * 9.0 - uTime * 0.85 + aStrand * 1.7;
        p.y += sin(w) * 0.6;
        p.x += cos(w * 0.7 + 1.3) * 0.5;

        // slow curl so the bundle never reads static
        p.x += sin(aT * 3.0 + uTime * 0.20 + aStrand) * 0.55;
        p.y += cos(aT * 2.4 - uTime * 0.16 + aStrand * 0.6) * 0.55;

        // intro: the strands unfurl out of the vanishing point
        float grow = smoothstep(0.0, 1.0, uIntro);
        p.z = mix(-34.0, p.z, grow);
        p.xy *= mix(0.12, 1.0, grow);

        // pointer: a soft bulge pushed through the field
        vec2 d = p.xy - uPointer;
        float dist = length(d);
        float bulge = uPointerStr * exp(-dist * dist * 0.09);
        p.z += bulge * 4.0;
        p.xy += d * bulge * 0.35;

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;

        float size = 0.62 + aR * 0.7 + bulge * 0.55;
        gl_PointSize = max(1.0, size * uPixelRatio * (16.0 / max(1.0, -mv.z)));

        // tail fade at both ends of the strand, distance fade
        vFade = smoothstep(0.0, 0.05, aT) * (1.0 - smoothstep(0.9, 1.0, aT));
        vFade *= 1.0 - smoothstep(16.0, 60.0, -mv.z);

        vGlow = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(w * 1.3), 3.0);
        vSpeed = aSpeed;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uColBlue;
      uniform vec3 uColGreen;
      uniform vec3 uColAmber;
      varying float vGlow;
      varying float vSpeed;
      varying float vFade;

      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = dot(c, c);
        if (d > 0.25) discard;
        float soft = smoothstep(0.25, 0.0, d);

        // the replay's speed ramp: blue → green → amber
        vec3 col = mix(uColBlue, uColGreen, smoothstep(0.2, 0.7, vSpeed));
        col = mix(col, uColAmber, smoothstep(0.75, 1.0, vSpeed));

        float alpha = (0.16 + vGlow * 0.75) * soft * vFade;
        col += vec3(0.7, 0.8, 1.0) * vGlow * 0.35;

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const field = new THREE.Points(fieldGeo, fieldMat);
  field.frustumCulled = false;
  scene.add(field);

  /* ══════════════════════════════════════════════════════════════
     2. DRIVE DNA — the app's five arc rings, drawn as light
     ══════════════════════════════════════════════════════════════ */

  const dnaRoot = new THREE.Group();
  scene.add(dnaRoot);

  // soft glow behind the rings
  const glowMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0x5f7fd8) },
      uStrength: { value: 0.055 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uStrength;
      varying vec2 vUv;
      void main() {
        vec2 c = vUv - 0.5;
        float d = length(c) * 2.0;
        // Falloff must reach zero INSIDE the quad: the old -0.05 floor cut
        // the gradient at d ~ 0.98, leaving a visible rectilinear edge at the
        // plane border. Edge-fade the quad so alpha is 0 before the border.
        float g = exp(-d * d * 3.2);
        g *= smoothstep(1.0, 0.72, d);
        gl_FragColor = vec4(uColor * g * uStrength, g * uStrength);
      }
    `,
  });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), glowMat);
  glow.position.z = -3.0;
  dnaRoot.add(glow);

  const dna = new THREE.Group();
  dnaRoot.add(dna);

  const ringMats = [];
  const ringHeads = [];
  const RING_R = [2.85, 2.36, 1.88, 1.41, 0.96];
  const TUBE = 0.020; // hairline strokes

  for (let i = 0; i < 5; i++) {
    const radius = RING_R[i];
    const sweep = TRACK_SWEEPS[i];
    const geo = new THREE.TorusGeometry(radius, TUBE, 6, 240, sweep);
    geo.rotateZ(START_ANGLES[i]);

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uProgress: { value: 0 },
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(RING_COLORS[i]) },
        uValue: { value: ARC_VALUES[i] },
        uIndex: { value: i },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uProgress;
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uValue;
        uniform float uIndex;
        varying vec2 vUv;

        void main() {
          float track = 0.05;

          float reach = uValue * uProgress;
          float lit = step(vUv.x, reach) * 0.85;

          // bright head at the tip of the arc
          float head = (1.0 - smoothstep(0.0, 0.02, abs(vUv.x - reach))) * 1.7;

          // slow travelling shimmer
          float shimmer = 0.5 + 0.5 * sin(vUv.x * 20.0 - uTime * 1.1 + uIndex * 1.4);
          float a = track + lit + head;

          vec3 col = uColor * (0.55 + lit + shimmer * 0.25 * lit) + vec3(0.9, 0.95, 1.0) * head;
          gl_FragColor = vec4(col, min(1.0, a));
        }
      `,
    });

    ringMats.push(mat);
    dna.add(new THREE.Mesh(geo, mat));

    // bead at the arc head
    const bead = new THREE.Mesh(
      new THREE.SphereGeometry(0.05, 10, 8),
      new THREE.MeshBasicMaterial({ color: RING_COLORS[i] })
    );
    bead.userData = { r: radius, sweep, start: START_ANGLES[i], value: ARC_VALUES[i] };
    dna.add(bead);
    ringHeads.push(bead);
  }

  // centre badge: dark disc + thin rim → the rings read as a fingerprint
  const badge = new THREE.Mesh(
    new THREE.CircleGeometry(0.78, 48),
    new THREE.MeshBasicMaterial({ color: 0x0b0e12, transparent: true, opacity: 0.95 })
  );
  badge.position.z = -0.02;
  dna.add(badge);

  const rim = new THREE.Mesh(
    new THREE.RingGeometry(0.78, 0.795, 64),
    new THREE.MeshBasicMaterial({ color: 0x465467, transparent: true, opacity: 0.95, side: THREE.DoubleSide })
  );
  rim.position.z = -0.01;
  dna.add(rim);

  // a faint halo ring outside the signature, slowly turning
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(3.15, 0.008, 4, 200),
    new THREE.MeshBasicMaterial({
      color: 0x87a5ff, transparent: true, opacity: 0.32,
      blending: THREE.AdditiveBlending, depthWrite: false,
    })
  );
  halo.rotation.x = 1.05;
  dnaRoot.add(halo);

  /* ══════════════════════════════════════════════════════════════
     3. STARDUST — a sparse field for depth
     ══════════════════════════════════════════════════════════════ */

  const DUST = 1200;
  const dpos = new Float32Array(DUST * 3);
  const dRnd = new Float32Array(DUST);
  for (let i = 0; i < DUST; i++) {
    dpos[i * 3] = (rnd(i * 1.7) - 0.5) * 46;
    dpos[i * 3 + 1] = (rnd(i * 2.3 + 5) - 0.5) * 30;
    dpos[i * 3 + 2] = -34 + rnd(i * 3.9 + 2) * 56;
    dRnd[i] = rnd(i * 6.1 + 9);
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
  dustGeo.setAttribute('aR', new THREE.BufferAttribute(dRnd, 1));

  const dustMat = new THREE.ShaderMaterial({
    uniforms: { uTime: fieldUniforms.uTime, uPixelRatio: fieldUniforms.uPixelRatio },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uPixelRatio;
      attribute float aR;
      varying float vA;
      void main() {
        vec3 p = position;
        p.y += sin(uTime * 0.12 + aR * 20.0) * 0.6;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = max(1.0, (0.8 + aR) * uPixelRatio * (12.0 / max(1.0, -mv.z)));
        vA = (1.0 - smoothstep(20.0, 64.0, -mv.z)) * (0.3 + 0.5 * aR);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying float vA;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = dot(c, c);
        if (d > 0.25) discard;
        gl_FragColor = vec4(0.62, 0.72, 1.0, smoothstep(0.25, 0.0, d) * vA * 0.42);
      }
    `,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  scene.add(dust);

  /* ══════════════════════════════════════════════════════════════
     Post: bloom so strokes + hot points read as light
     ══════════════════════════════════════════════════════════════ */

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.42, 0.5, 0.52);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  /* ══════════════════════════════════════════════════════════════
     Layout: where the DNA sits depends on the viewport
     ══════════════════════════════════════════════════════════════ */

  let halfH = 5.37; // world half-height at z = 0 (set in resize)
  let aspect = 1;
  const coarse = window.matchMedia('(pointer: coarse)').matches;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    // phones pay for every fragment: cap harder there
    const dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.25 : 1.5);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloom.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();

    aspect = w / h;
    halfH = Math.tan((FOV * Math.PI) / 360) * camera.position.z;

    if (aspect < 0.95) {
      // portrait: the rings sit in the upper third, behind the headline,
      // at a small scale — the copy stays the subject on a phone
      dnaRoot.position.set(0, halfH * 0.52, 0);
      dnaRoot.scale.setScalar(0.34);
    } else {
      // landscape: the rings sit in the right-hand third
      const halfW = halfH * aspect;
      dnaRoot.position.set(halfW * 0.40, halfH * 0.08, 0);
      dnaRoot.scale.setScalar(0.60);
    }

    fieldUniforms.uPixelRatio.value = dpr;
    drewOnce = false; // a resize must repaint even under reduced motion
  }

  /* ══════════════════════════════════════════════════════════════
     Pointer (world coords on the z = 0 plane)
     ══════════════════════════════════════════════════════════════ */

  let ndcX = 0, ndcY = 0;       // target, normalised device coords
  let smX = 0, smY = 0;         // smoothed
  let pointerBound = false;

  function onPointerMove(e) {
    ndcX = (e.clientX / window.innerWidth) * 2 - 1;
    ndcY = -((e.clientY / window.innerHeight) * 2 - 1);
  }
  function onPointerLeave() { ndcX = 0; ndcY = 0; }

  if (!reduced) {
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave, { passive: true });
    pointerBound = true;
  }

  /* visibility: stop rendering when the hero is scrolled away */
  let visible = true;
  const io = new IntersectionObserver((e) => { visible = e[0].isIntersecting; }, { threshold: 0.01 });
  io.observe(canvas);

  // also stop on tab hide — a backgrounded tab was burning GPU on the strands
  let pageVisible = !document.hidden;
  document.addEventListener('visibilitychange', () => {
    pageVisible = !document.hidden;
    if (pageVisible) last = performance.now();
  });

  /* ══════════════════════════════════════════════════════════════
     Loop
     ══════════════════════════════════════════════════════════════ */

  let raf = 0;
  let last = performance.now();
  let time = 0;
  let intro = 0;
  let scrollN = 0;
  let scrollTarget = 0;
  let drewOnce = false;

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!visible || !pageVisible) return;

    // reduced motion: no animation, but still draw one settled frame so the
    // fold isn't an empty canvas (previously the loop ran anyway at 60 fps)
    if (reduced && drewOnce) return;

    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    if (!reduced) {
      time += dt;
      intro = Math.min(1, intro + dt / 2.6);
    } else {
      intro = 1;
    }

    smX += (ndcX - smX) * Math.min(1, dt * 3.5);
    smY += (ndcY - smY) * Math.min(1, dt * 3.5);
    scrollN += (scrollTarget - scrollN) * Math.min(1, dt * 2.5);

    // pointer in world units on the z=0 plane
    fieldUniforms.uPointer.value.set(smX * halfH * aspect, smY * halfH);
    fieldUniforms.uPointerStr.value = reduced ? 0 : 1.0;
    fieldUniforms.uTime.value = time;
    fieldUniforms.uIntro.value = intro;

    // the strand field leans with the pointer, gently
    field.rotation.y = smX * 0.16;
    field.rotation.x = -smY * 0.10;

    // the signature tilts toward the pointer and breathes
    dna.rotation.y = smX * 0.45 + (reduced ? 0 : Math.sin(time * 0.2) * 0.16);
    dna.rotation.x = smY * 0.3;
    dna.rotation.z = reduced ? 0 : Math.sin(time * 0.14) * 0.05;
    dnaRoot.position.y += (reduced ? 0 : Math.sin(time * 0.4) * 0.002);
    halo.rotation.z = time * 0.12;

    // arc heads + growth
    for (let i = 0; i < ringHeads.length; i++) {
      const hd = ringHeads[i];
      const { r, sweep, start, value } = hd.userData;
      const a = start + sweep * value * intro;
      hd.position.set(Math.cos(a) * r, Math.sin(a) * r, 0);
      hd.scale.setScalar(0.7 + 0.6 * intro);
    }
    for (let i = 0; i < ringMats.length; i++) {
      ringMats[i].uniforms.uProgress.value = intro;
      ringMats[i].uniforms.uTime.value = time;
    }

    // scroll dollies the camera forward and slightly up, out of the fold
    camera.position.z = 14 + scrollN * 8;
    camera.position.y = -scrollN * 1.4;
    camera.lookAt(0, -scrollN * 0.6, 0);

    composer.render();
    drewOnce = true;
  }

  resize();
  raf = requestAnimationFrame(frame);

  return {
    resize,
    setScroll(p) { scrollTarget = p; },
    dispose() {
      cancelAnimationFrame(raf);
      io.disconnect();
      if (pointerBound) {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerleave', onPointerLeave);
      }
      fieldGeo.dispose(); fieldMat.dispose();
      dustGeo.dispose(); dustMat.dispose();
      composer.dispose?.();
      renderer.dispose();
    },
  };
}
