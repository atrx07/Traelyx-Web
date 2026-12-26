/* Traelyx — background field.
 *
 * A sparse point-cloud terrain seen from above at a shallow angle. Two slow
 * waves give it relief, a scanning plane brushes across it once every ~11 s
 * (the same "sweep" idea as a telemetry scan), and scroll flies the camera
 * forward through the field. It sits behind a veil and must never compete
 * with the copy.
 */

import * as THREE from 'three';

export function createBackground(canvas, opts = {}) {
  const reduced = !!opts.reduced;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: true,
    powerPreference: 'low-power',
  });
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0b0e12, 0.0075);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 600);
  camera.position.set(0, 16, 34);

  const COLS = 160;
  const ROWS = 140;
  const W = 130; // field width (x)
  const D = 210; // field depth (z)

  const geo = new THREE.BufferGeometry();
  const total = COLS * ROWS;
  const pos = new Float32Array(total * 3);
  const aRnd = new Float32Array(total);
  const aEdge = new Float32Array(total);

  let k = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      // jitter keeps the lattice from reading as a grid
      const jx = (Math.sin(c * 91.37 + r * 47.11) * 0.5) * (W / COLS) * 0.9;
      const jz = (Math.sin(c * 13.73 + r * 73.91) * 0.5) * (D / ROWS) * 0.9;
      pos[k * 3] = (c / (COLS - 1) - 0.5) * W + jx;
      pos[k * 3 + 1] = 0;
      pos[k * 3 + 2] = (r / (ROWS - 1) - 0.5) * D + jz;
      const h = Math.sin(c * 127.1 + r * 311.7) * 43758.5453;
      aRnd[k] = h - Math.floor(h);
      // 0 at the field edge -> 1 in the middle, so the border dissolves
      aEdge[k] = Math.min(1, Math.min(c, COLS - 1 - c) / 14, Math.min(r, ROWS - 1 - r) / 18);
      k++;
    }
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aRnd', new THREE.BufferAttribute(aRnd, 1));
  geo.setAttribute('aEdge', new THREE.BufferAttribute(aEdge, 1));

  const uniforms = {
    uTime: { value: 0 },
    uScroll: { value: 0 },
    uSweep: { value: 0 },
    uDepth: { value: D },
    uPixelRatio: { value: 1 },
    uColBlue: { value: new THREE.Color(0x87a5ff) },
    uColGreen: { value: new THREE.Color(0x68d3a4) },
    // section mood: 0 = calm/blue, 1 = energetic/green-amber, 2 = cold/quiet
    uMood: { value: 0 },
    uAmp: { value: 1.0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uScroll;
      uniform float uSweep;
      uniform float uDepth;
      uniform float uPixelRatio;
      uniform float uMood;
      uniform float uAmp;
      attribute float aRnd;
      attribute float aEdge;
      varying float vGlow;
      varying float vFade;
      varying float vHue;
      varying float vEdge;

      void main() {
        vec3 p = position;

        // recycle depth: the field is a conveyor belt the camera flies over
        p.z = mod(p.z + uScroll * 120.0 + uDepth * 0.5, uDepth) - uDepth * 0.5;

        // relief: two crossing waves + fine ripple, scaled by the section mood
        float w1 = sin(p.x * 0.085 + uTime * 0.19) * 3.2;
        float w2 = sin(p.z * 0.055 - uTime * 0.13 + 1.7) * 3.8;
        float w3 = sin((p.x + p.z) * 0.15 + uTime * 0.27) * 1.1;
        p.y = (w1 + w2 + w3) * uAmp + (aRnd - 0.5) * 0.6;

        // scan plane: a narrow ridge of light that travels in depth
        float zs = (uSweep - 0.5) * uDepth;
        float d = abs(p.z - zs);
        float band = exp(-d * d / 26.0);
        vGlow = band * 1.15 + exp(-d * d / 420.0) * 0.22;

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;

        float size = (1.0 + aRnd * 1.5) * uPixelRatio;
        gl_PointSize = max(1.0, size * (150.0 / max(1.0, -mv.z)));

        // fade out far away, right at the lens, and at the field border
        float far = 1.0 - smoothstep(34.0, 120.0, -mv.z);
        float near = smoothstep(5.0, 18.0, -mv.z);
        vFade = far * near;
        vHue = smoothstep(-26.0, 26.0, p.x) * 0.55 + aRnd * 0.35;
        vEdge = aEdge;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uColBlue;
      uniform vec3 uColGreen;
      uniform float uMood;
      varying float vGlow;
      varying float vFade;
      varying float vHue;
      varying float vEdge;

      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = dot(c, c);
        if (d > 0.25) discard;
        float soft = smoothstep(0.25, 0.02, d);

        // mood: 0 = calm blue→green, 1 = energetic (amber-tinged), 2 = cold sky
        vec3 base = mix(uColBlue, uColGreen, vHue);
        vec3 hot  = mix(uColBlue, vec3(0.95, 0.72, 0.36), vHue * 0.6);
        vec3 cold = mix(vec3(0.36, 0.56, 0.95), uColGreen, vHue * 0.35);

        vec3 col = base;
        col = mix(col, hot,  smoothstep(0.15, 0.85, uMood) * (1.0 - smoothstep(1.15, 1.85, uMood)));
        col = mix(col, cold, smoothstep(1.15, 1.85, uMood));
        float alpha = (0.20 + vGlow * 1.15) * soft * vFade * vEdge;
        col += vec3(0.50, 0.62, 1.0) * vGlow * 0.75;

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);

  /* ---------- sizing ---------- */

  let w = 0;
  let h = 0;
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);

  function resize() {
    const rect = canvas.getBoundingClientRect();
    w = Math.max(1, Math.floor(rect.width * dpr));
    h = Math.max(1, Math.floor(rect.height * dpr));
    renderer.setPixelRatio(1);
    renderer.setSize(w, h, false);
    camera.aspect = rect.width / Math.max(1, rect.height);
    camera.updateProjectionMatrix();
    uniforms.uPixelRatio.value = dpr;
  }

  let visible = true;
  const io = new IntersectionObserver(
    (entries) => {
      visible = entries[0].isIntersecting;
    },
    { threshold: 0.01 }
  );
  io.observe(canvas);

  // The field is `position: fixed`, so its IntersectionObserver never goes
  // false: it would keep rendering full-screen points behind the whole page.
  // Pause it on tab hide and once the hero has scrolled well away — by then
  // it's pure wallpaper and the section veil carries the copy on its own.
  let pageVisible = !document.hidden;
  let scrolledAway = false;
  let heroH = 0;
  function measureHero() {
    const hero = document.querySelector('.hero');
    heroH = hero ? hero.offsetHeight : window.innerHeight;
  }
  measureHero();
  window.addEventListener('resize', measureHero, { passive: true });
  document.addEventListener('visibilitychange', () => {
    pageVisible = !document.hidden;
    if (pageVisible) t0 = performance.now();
  });

  let raf = 0;
  let t0 = performance.now();
  let scrollTarget = 0;
  let scrollSmooth = 0;
  let sweep = 0.1;
  let time = 0;
  // pointer parallax: the field leans toward the cursor (very gently)
  let px = 0, py = 0, pxSmooth = 0, pySmooth = 0;
  let moodTarget = 0, moodSmooth = 0;
  let ampTarget = 1, ampSmooth = 1;
  if (!reduced) {
    window.addEventListener('pointermove', (e) => {
      px = (e.clientX / window.innerWidth) * 2 - 1;
      py = (e.clientY / window.innerHeight) * 2 - 1;
    }, { passive: true });
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!visible || !pageVisible || scrolledAway) return;
    const dt = Math.min(0.05, (now - t0) / 1000);
    t0 = now;

    if (!reduced) {
      time += dt;
      sweep += dt / 11;
      if (sweep > 1) sweep -= 1;
    }

    scrollSmooth += (scrollTarget - scrollSmooth) * Math.min(1, dt * 2.4);
    pxSmooth += (px - pxSmooth) * Math.min(1, dt * 2.2);
    pySmooth += (py - pySmooth) * Math.min(1, dt * 2.2);
    moodSmooth += (moodTarget - moodSmooth) * Math.min(1, dt * 1.8);
    ampSmooth += (ampTarget - ampSmooth) * Math.min(1, dt * 1.8);
    uniforms.uMood.value = moodSmooth;
    uniforms.uAmp.value = ampSmooth;

    uniforms.uTime.value = time;
    uniforms.uScroll.value = scrollSmooth;
    uniforms.uSweep.value = sweep;

    // the camera drifts up and over the field with page scroll
    const s = scrollSmooth;
    camera.position.y = 16 + s * 12 - pySmooth * 2.2;
    camera.position.x = Math.sin(s * Math.PI * 2) * 9 + pxSmooth * 5.5;
    camera.position.z = 34 - s * 16;
    camera.lookAt(pxSmooth * 2.5, 1.5 + s * 4, -26);

    renderer.render(scene, camera);
  }

  resize();
  raf = requestAnimationFrame(frame);

  return {
    renderer, scene, camera, points, uniforms,
    get debug() {
      return { visible, calls: renderer.info.render.calls, pts: renderer.info.render.points, sweep, time };
    },
    resize,
    setScroll(p) {
      scrollTarget = p;
      // past ~2 hero heights the field is pure wallpaper: stop drawing it.
      const y = window.scrollY;
      scrolledAway = y > heroH * 2;
    },
    // section-aware personality: mood 0 calm / 1 energetic / 2 cold, amp scales relief
    setMood(m, amp = 1) {
      moodTarget = m;
      ampTarget = amp;
    },
    dispose() {
      cancelAnimationFrame(raf);
      io.disconnect();
      geo.dispose();
      mat.dispose();
      renderer.dispose();
    },
  };
}
