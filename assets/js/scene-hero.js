/* Traelyx — hero scene.
 *
 * The fold shows THE DRIVE: the sample route from drive.js, huge, floating in
 * the dark as a glowing ribbon. It is the same lap the replay section plays —
 * same samples, same speed ramp, same confidence dip — so the hero is the
 * product, not decoration next to it.
 *
 * What is in the scene:
 *   1. ROUTE RIBBON — a tube through the drive's own (x, y, z) samples,
 *      elevation exaggerated so the lap undulates. Colour is speed
 *      (blue → green → amber), desaturated where GNSS confidence dips.
 *   2. THE CAR — a bright bead that laps the ribbon forever, leaving a comet
 *      tail burned into the shader behind it. It is the replay clock.
 *   3. Floor — a faint radial glow under the loop so it reads as an object in
 *      space rather than a sticker.
 *
 * Scroll dollies the camera in toward the loop; the pointer orbits it a little.
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const ELEV = 5.5;      // elevation exaggeration (metres are tiny on the map)
const ROUTE_R = 0.020; // tube radius, in normalised route units

/* same speed ramp the replay ribbon uses */
const SPEED_RAMP = /* glsl */ `
  vec3 speedRamp(float t) {
    vec3 c0 = vec3(0.22, 0.30, 0.52);
    vec3 c1 = vec3(0.53, 0.65, 1.00);
    vec3 c2 = vec3(0.41, 0.83, 0.64);
    vec3 c3 = vec3(0.95, 0.72, 0.35);
    vec3 c = mix(c0, c1, smoothstep(0.0, 0.40, t));
    c = mix(c, c2, smoothstep(0.40, 0.74, t));
    c = mix(c, c3, smoothstep(0.78, 1.0, t));
    return c;
  }
`;

export function createHeroStage(canvas, drive, opts = {}) {
  const reduced = !!opts.reduced;
  const S = drive.samples;
  const N = S.length;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  // transparent clear: the page's #0b0e12 shows through untouched. Clearing
  // to a colour here gets sRGB-encoded twice on the output pass and lifts
  // the whole fold by ~45 luma. No tone mapping: neon should clip, not roll.
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.NoToneMapping;

  const scene = new THREE.Scene();
  const FOV = 38;
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 200);
  camera.position.set(0, 1.05, 3.4);

  /* ── normalise the route into a ~1.0 box, centred ───────────────────── */

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, cY = 0;
  for (const s of S) {
    if (s.x < minX) minX = s.x;
    if (s.x > maxX) maxX = s.x;
    if (s.z < minZ) minZ = s.z;
    if (s.z > maxZ) maxZ = s.z;
    cY += s.y;
  }
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  cY /= N;
  const span = Math.max(maxX - minX, maxZ - minZ) || 1;

  const pts = S.map((s) => new THREE.Vector3(
    (s.x - cx) / span,
    ((s.y - cY) / span) * ELEV - 0.06,
    (s.z - cz) / span
  ));

  const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.5);

  /* ── tube geometry, with telemetry baked per vertex ─────────────────── */

  const TUBULAR = 1600;
  const RADIAL = 8;
  const tubeGeo = new THREE.TubeGeometry(curve, TUBULAR, ROUTE_R, RADIAL, true);

  // uv.x is arc-length fraction; the samples are evenly spaced by distance, so
  // uv.x * (N-1) indexes the drive. Bake speed / confidence / time fraction.
  const minV = Math.min(...S.map((q) => q.v));
  const maxV = Math.max(...S.map((q) => q.v));
  const uv = tubeGeo.attributes.uv;
  const count = uv.count;
  const aSpeed = new Float32Array(count);
  const aConf = new Float32Array(count);
  const aTn = new Float32Array(count);
  for (let k = 0; k < count; k++) {
    const fi = uv.getX(k) * (N - 1);
    const i = Math.min(N - 2, Math.floor(fi));
    const f = fi - i;
    const p0 = S[i], p1 = S[i + 1];
    const v = p0.v + (p1.v - p0.v) * f;
    aSpeed[k] = (v - minV) / Math.max(1e-6, maxV - minV);
    aConf[k] = p0.confidence + (p1.confidence - p0.confidence) * f;
    aTn[k] = p0.tn + (p1.tn - p0.tn) * f;
  }
  tubeGeo.setAttribute('aSpeed', new THREE.BufferAttribute(aSpeed, 1));
  tubeGeo.setAttribute('aConf', new THREE.BufferAttribute(aConf, 1));
  tubeGeo.setAttribute('aTn', new THREE.BufferAttribute(aTn, 1));

  const ribbonUniforms = {
    uPulse: { value: 0 },
    uTime: { value: 0 },
    uGain: { value: 1 },
    uColBlue: { value: new THREE.Color(0x87a5ff) },
    uColGreen: { value: new THREE.Color(0x68d3a4) },
    uColAmber: { value: new THREE.Color(0xf1b75a) },
  };

  const ribbonMat = new THREE.ShaderMaterial({
    uniforms: ribbonUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aSpeed;
      attribute float aConf;
      attribute float aTn;
      varying float vSpeed;
      varying float vConf;
      varying float vTn;
      varying float vRim;
      void main() {
        vSpeed = aSpeed;
        vConf = aConf;
        vTn = aTn;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        vRim = pow(max(0.0, 1.0 - abs(dot(normalize(-mv.xyz), n))), 1.6);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uPulse;
      uniform float uTime;
      uniform float uGain;
      uniform vec3 uColBlue;
      uniform vec3 uColGreen;
      uniform vec3 uColAmber;
      varying float vSpeed;
      varying float vConf;
      varying float vTn;
      varying float vRim;
      ${SPEED_RAMP}
      void main() {
        vec3 sc = speedRamp(vSpeed);
        // low GNSS confidence → the ribbon goes grey, the maths gets humble
        float conf = smoothstep(0.30, 0.95, vConf);
        sc = mix(vec3(0.30, 0.33, 0.38), sc, conf);

        // the car: a comet head at uPulse with a tail burned behind it
        float rel = fract(uPulse - vTn);
        float tail = exp(-rel * 9.0);
        float head = smoothstep(0.010, 0.0, rel);

        vec3 col = sc * (0.30 + 0.80 * vRim);
        col += sc * tail * 1.7;
        col += vec3(0.85, 0.92, 1.0) * head * 1.4;

        float a = 0.55 + tail * 0.4 + head;
        gl_FragColor = vec4(col * uGain, min(1.0, a));
      }
    `,
  });

  const ribbon = new THREE.Mesh(tubeGeo, ribbonMat);
  ribbon.frustumCulled = false;

  const route = new THREE.Group();
  route.add(ribbon);
  scene.add(route);

  /* ── telemetry waypoints ────────────────────────────────────────────── */

  const waypointGeo = new THREE.OctahedronGeometry(0.02, 0);
  const brakeMat = new THREE.MeshBasicMaterial({ color: 0xf1b75a, wireframe: true });
  const cornerMat = new THREE.MeshBasicMaterial({ color: 0x68d3a4, wireframe: true });
  const accelMat = new THREE.MeshBasicMaterial({ color: 0x87a5ff, wireframe: true });
  
  const lineMat = new THREE.LineBasicMaterial({ color: 0x4a5d85, transparent: true, opacity: 0.3 });

  for (const ev of drive.events) {
    const s = S[ev.i];
    const u = ev.i / (N - 1);
    const px = (s.x - cx) / span;
    const py = ((s.y - cY) / span) * ELEV - 0.06;
    const pz = (s.z - cz) / span;
    
    // hovering diamond
    const mat = ev.kind === 'brake' ? brakeMat : ev.kind === 'corner' ? cornerMat : accelMat;
    const wp = new THREE.Mesh(waypointGeo, mat);
    wp.position.set(px, py + 0.08, pz);
    
    // stem line connecting to track
    const points = [new THREE.Vector3(px, py + 0.08, pz), new THREE.Vector3(px, py, pz)];
    const lineGeo = new THREE.BufferGeometry().setFromPoints(points);
    const stem = new THREE.Line(lineGeo, lineMat);
    
    route.add(wp);
    route.add(stem);
  }

  /* ── lidar point cloud ──────────────────────────────────────────────── */

  const PC_COUNT = 3000;
  const pcGeo = new THREE.BufferGeometry();
  const pcPos = new Float32Array(PC_COUNT * 3);
  const pcCol = new Float32Array(PC_COUNT * 3);
  const pcMat = new THREE.PointsMaterial({ 
    size: 0.006, 
    vertexColors: true, 
    transparent: true, 
    opacity: 0.75, 
    blending: THREE.AdditiveBlending, 
    depthWrite: false 
  });

  const tempVec = new THREE.Vector3();
  for (let i = 0; i < PC_COUNT; i++) {
    const u = Math.random();
    curve.getPointAt(u, tempVec);
    // distance from center of tube
    const r = (Math.random() * 0.12) + 0.02; 
    const theta = Math.random() * Math.PI * 2;
    
    pcPos[i * 3] = tempVec.x + Math.cos(theta) * r;
    pcPos[i * 3 + 1] = tempVec.y + (Math.random() - 0.5) * 0.08;
    pcPos[i * 3 + 2] = tempVec.z + Math.sin(theta) * r;
    
    // Cyan/Blue mix
    const mix = Math.random();
    pcCol[i * 3] = 0.3 * mix; 
    pcCol[i * 3 + 1] = 0.5 + 0.3 * mix; 
    pcCol[i * 3 + 2] = 0.7 + 0.3 * mix;
  }
  pcGeo.setAttribute('position', new THREE.BufferAttribute(pcPos, 3));
  pcGeo.setAttribute('color', new THREE.BufferAttribute(pcCol, 3));
  const pc = new THREE.Points(pcGeo, pcMat);
  route.add(pc);


  /* ── the car ────────────────────────────────────────────────────────── */

  const car = new THREE.Mesh(
    new THREE.SphereGeometry(0.016, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xffffff })
  );
  scene.add(car);

  const carHalo = new THREE.Mesh(
    new THREE.SphereGeometry(0.05, 16, 12),
    new THREE.MeshBasicMaterial({
      color: 0x9db9ff, transparent: true, opacity: 0.28,
      blending: THREE.AdditiveBlending, depthWrite: false,
    })
  );
  scene.add(carHalo);

  /* ── floor glow under the loop ──────────────────────────────────────── */

  const floorMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(0x3d4c78) } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform vec3 uColor; varying vec2 vUv;
      void main(){
        vec2 c = vUv - 0.5;
        float d = length(c) * 2.0;
        float g = max(exp(-d*d*4.0) - 0.04, 0.0);
        gl_FragColor = vec4(uColor * g * 0.55, g * 0.55);
      }`,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.62;
  scene.add(floor);

  const grid = new THREE.GridHelper(3.6, 24, 0x1d2a45, 0x0f172a);
  grid.position.y = -0.62;
  grid.material.transparent = true;
  grid.material.opacity = 0.6;
  scene.add(grid);


  /* ── post ───────────────────────────────────────────────────────────── */

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.38, 0.45, 0.42);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  /* ── layout ─────────────────────────────────────────────────────────── */

  let halfW = 4, halfH = 4;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.8);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloom.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();

    halfH = Math.tan((FOV * Math.PI) / 360) * camera.position.length();
    halfW = halfH * camera.aspect;

    if (camera.aspect < 0.95) {
      // Portrait. The canvas is the whole hero (aspect ~0.31), so work in
      // fractions of the canvas height: the copy + HUD end at ~0.70, and the
      // free band runs from there to the bottom. Centre the loop at 0.84.
      const frac = 0.55;                    // center it vertically in the mobile view
      route.scale.setScalar(halfH * 0.9);
      route.position.set(0, -halfH * (frac * 2 - 1), 0);
      route.rotation.set(0.34, 0.5, 0.06);
    } else {
      // landscape: the loop owns the right two-thirds and bleeds off the edge
      route.scale.setScalar(halfW * 1.0);
      route.position.set(halfW * 0.70, 0.18, 0);
      route.rotation.set(0.1, 0.62, 0.05);
    }
  }

  /* ── pointer ────────────────────────────────────────────────────────── */

  let ndcX = 0, ndcY = 0, smX = 0, smY = 0;
  let pointerBound = false;
  function onMove(e) {
    ndcX = (e.clientX / window.innerWidth) * 2 - 1;
    ndcY = -((e.clientY / window.innerHeight) * 2 - 1);
  }
  function onLeave() { ndcX = 0; ndcY = 0; }
  if (!reduced) {
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerleave', onLeave, { passive: true });
    pointerBound = true;
  }

  /* ── visibility ─────────────────────────────────────────────────────── */

  let visible = true;
  const io = new IntersectionObserver((e) => { visible = e[0].isIntersecting; }, { threshold: 0.01 });
  io.observe(canvas);

  /* ── loop ───────────────────────────────────────────────────────────── */

  let raf = 0;
  let last = performance.now();
  let time = 0;
  let pulse = 0.15;
  let scrollN = 0;
  let scrollTarget = 0;
  let intro = 0;

  const tmp = new THREE.Vector3();
  const LOOK = new THREE.Vector3(0, -0.05, 0);

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!visible) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    if (!reduced) {
      time += dt;
      intro = Math.min(1, intro + dt / 1.6);
      // a lap every ~17 s
      pulse = (pulse + dt * 0.058) % 1;
    } else {
      intro = 1;
    }

    smX += (ndcX - smX) * Math.min(1, dt * 3.2);
    smY += (ndcY - smY) * Math.min(1, dt * 3.2);
    scrollN += (scrollTarget - scrollN) * Math.min(1, dt * 2.4);

    ribbonUniforms.uPulse.value = pulse;
    ribbonUniforms.uTime.value = time;
    ribbonUniforms.uGain.value = 0.25 + 0.75 * intro;

    // the car rides the route at the pulse position
    
    curve.getPointAt(pulse, tmp);
    // align the car with the curve tangent
    const tangent = curve.getTangentAt(pulse);
    car.position.copy(tmp).applyMatrix4(route.matrixWorld);
    
    // LookAt needs a target in world space
    const target = tmp.clone().add(tangent).applyMatrix4(route.matrixWorld);
    car.lookAt(target);

    carHalo.position.copy(car.position);

    // pointer nudges the camera round the loop; scroll dollies in
    const az = Math.sin(time * 0.11) * 0.16 + smX * 0.35;
    const camDist = 3.4 - scrollN * 1.0;
    camera.position.set(
      Math.sin(az) * camDist,
      1.05 + smY * 0.45 + scrollN * 0.4,
      Math.cos(az) * camDist
    );
    camera.lookAt(LOOK);

    // slow turn of the whole sculpture, plus a little pointer tilt
    route.rotation.y += (reduced ? 0 : dt * 0.045);
    route.rotation.x = 0.1 + smY * 0.05;

    composer.render();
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
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerleave', onLeave);
      }
      tubeGeo.dispose(); ribbonMat.dispose();
      floorMat.dispose();
      composer.dispose?.();
      renderer.dispose();
    },
  };
}
