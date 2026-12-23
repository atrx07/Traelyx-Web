/* Traelyx — hero object.
 *
 * The app's Drive DNA signature, given depth: five concentric arc rings
 * (same start angles / sweeps / palette as drive_dna_signature.dart) that
 * live in 3D, slowly precess, and lean toward the pointer. It gives the
 * fold's empty right half a real subject instead of a few background points.
 *
 * Uses its own small WebGL context so the hero composes with the shared
 * background field instead of competing with it.
 */

import * as THREE from 'three';

const START_ANGLES = [-2.72, -2.35, -2.92, -2.5, -2.18];
const TRACK_SWEEPS = [5.0, 4.62, 5.18, 4.82, 5.08];
const RING_COLORS = [0x87a5ff, 0x68d3a4, 0x75b7ff, 0xf1b75a, 0xf4f6f8];
const ARC_VALUES = [0.86, 0.79, 0.84, 0.72, 0.88];

export function createHeroObject(canvas, opts = {}) {
  const reduced = !!opts.reduced;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
  camera.position.set(0, 0, 11.2);

  const root = new THREE.Group();
  scene.add(root);

  /* ---------- rings ---------- */

  // TorusGeometry uv.x is the angle fraction; we build each ring by extruding
  // an arc along its own sweep so the mask math stays simple.
  const RINGS = 5;
  const radii = [];
  for (let i = 0; i < RINGS; i++) radii.push(3.6 - i * 0.56);
  const tube = 0.19;

  const ringMats = [];
  const ringGroups = [];

  radii.forEach((radius, i) => {
    const sweep = TRACK_SWEEPS[i];
    const geo = new THREE.TorusGeometry(radius, tube, 10, 160, sweep);
    // centre the arc on its start angle: TorusGeometry starts at +X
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
          // dim full track
          float track = 0.30;

          // lit arc grows to uValue as the intro progresses
          float reach = uValue * uProgress;
          float lit = step(vUv.x, reach) * 1.05;

          // soft head glow at the end of the lit arc
          float head = smoothstep(0.02, 0.0, abs(vUv.x - reach)) * 1.2;

          // slow travelling highlight
          float shimmer = 0.5 + 0.5 * sin(vUv.x * 22.0 - uTime * 1.4 + uIndex);
          vec3 col = uColor * (track + lit + shimmer * 0.14 * lit) + vec3(0.8, 0.9, 1.0) * head;

          float alpha = min(1.0, track + lit + head);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    const mesh = new THREE.Mesh(geo, mat);
    ringMats.push(mat);
    root.add(mesh);

    // endpoint dot that sits at the head of the lit arc
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(tube * 1.25, 12, 10),
      new THREE.MeshBasicMaterial({ color: RING_COLORS[i] })
    );
    dot.userData = { radius, sweep, start: START_ANGLES[i], value: ARC_VALUES[i] };
    root.add(dot);
    ringGroups.push(dot);
  });

  // centre badge (a dark disc with a rim) so the rings read as a fingerprint
  const badge = new THREE.Mesh(
    new THREE.CircleGeometry(1.22, 48),
    new THREE.MeshBasicMaterial({ color: 0x0b0e12, transparent: true, opacity: 0.92 })
  );
  badge.position.z = -0.02;
  root.add(badge);

  const rim = new THREE.Mesh(
    new THREE.RingGeometry(1.22, 1.25, 64),
    new THREE.MeshBasicMaterial({ color: 0x465467, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
  );
  rim.position.z = -0.01;
  root.add(rim);

  /* ---------- layout ---------- */

  let w = 0, h = 0;
  function resize() {
    const rect = canvas.getBoundingClientRect();
    w = Math.max(1, rect.width);
    h = Math.max(1, rect.height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.9));
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  }

  /* ---------- pointer parallax ---------- */

  let targetX = 0, targetY = 0, curX = 0, curY = 0;
  let pointerBound = false;

  function onPointer(e) {
    // normalised device coords over the viewport
    targetX = (e.clientX / window.innerWidth) * 2 - 1;
    targetY = (e.clientY / window.innerHeight) * 2 - 1;
  }
  if (!reduced) {
    window.addEventListener('pointermove', onPointer, { passive: true });
    pointerBound = true;
  }

  /* ---------- visibility ---------- */

  let visible = true;
  const io = new IntersectionObserver((e) => { visible = e[0].isIntersecting; }, { threshold: 0.01 });
  io.observe(canvas);

  /* ---------- loop ---------- */

  let raf = 0;
  let last = performance.now();
  let intro = 0;   // 0 → 1 over ~2.4 s, drives the arc reveal
  let time = 0;

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!visible) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    if (!reduced) {
      time += dt;
      intro = Math.min(1, intro + dt / 2.4);
    } else {
      intro = 1;
    }

    // ease the pointer, then lean the whole signature toward it
    curX += (targetX - curX) * Math.min(1, dt * 4);
    curY += (targetY - curY) * Math.min(1, dt * 4);
    root.rotation.y = curX * 0.32 + (reduced ? 0 : Math.sin(time * 0.22) * 0.14);
    root.rotation.x = curY * 0.22;
    root.position.y = reduced ? 0 : Math.sin(time * 0.5) * 0.08;

    // rings turn a touch, staggered, so the arcs slide against each other
    for (let i = 0; i < ringGroups.length; i++) {
      const dot = ringGroups[i];
      const { radius, sweep, start, value } = dot.userData;
      const reach = value * intro;
      const a = start + sweep * reach;
      dot.position.set(Math.cos(a) * radius, Math.sin(a) * radius, 0);
      dot.scale.setScalar(0.85 + 0.25 * intro);
    }

    for (let i = 0; i < ringMats.length; i++) {
      ringMats[i].uniforms.uProgress.value = intro;
      ringMats[i].uniforms.uTime.value = time;
    }

    renderer.render(scene, camera);
  }

  resize();
  raf = requestAnimationFrame(frame);

  return {
    resize,
    dispose() {
      cancelAnimationFrame(raf);
      io.disconnect();
      if (pointerBound) window.removeEventListener('pointermove', onPointer);
      renderer.dispose();
    },
  };
}
