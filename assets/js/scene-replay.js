/* Traelyx — replay scene.
 *
 * Renders one derived drive as a 3D ribbon: elevation-exact route, a bright
 * "completed" front that grows with the replay clock, event beacons pinned to
 * the route, and a marker that rides the tangent. OrbitControls lets the
 * visitor drag the whole thing around; while playing, the camera target
 * follows the marker without fighting the orbit.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const COL = {
  blue: 0x87a5ff,
  sky: 0x75b7ff,
  green: 0x68d3a4,
  amber: 0xf1b75a,
  red: 0xff726e,
  ink: 0x0b0e12,
};

export function createReplayScene(canvas, drive, opts = {}) {
  const S = drive.samples;
  const N = S.length;
  const K = drive.scale; // metres -> scene units
  const EV_COLOR = { brake: COL.amber, accel: COL.blue, corner: COL.green, confidence: COL.sky };
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // metres are ~62x larger than scene units, so raw elevation would look flat
  const ELEV = 3.2;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'default' });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const dprCap = Math.min(window.devicePixelRatio || 1, coarse ? 1.25 : 1.5);
  renderer.setPixelRatio(dprCap);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0b0e12, 0.006);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 900);

  /* ---------- route geometry ---------- */

  // centre the route around the origin
  let cx = 0, cz = 0, cy = 0;
  for (const s of S) { cx += s.x; cz += s.z; cy += s.y; }
  cx /= N; cz /= N; cy /= N;

  const toVec = (s) => new THREE.Vector3((s.x - cx) * K, (s.y - cy) * K * ELEV + 1.4, (s.z - cz) * K);

  const pts = S.map(toVec);
  const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.5);

  // --- per-station telemetry baked onto the tube -----------------------------
  // TubeGeometry parameterises uv.x by ARC LENGTH (it uses getPointAt), while
  // the replay clock and the marker are in TIME. The samples are evenly spaced
  // by distance, so arc fraction ≈ sample index — but sample index is NOT time
  // fraction (speed varies). Bake normalised time (plus speed, lateral load and
  // confidence) per vertex so the mask and the marker finally agree.
  const minV = Math.min(...S.map((q) => q.v));
  const maxV = Math.max(...S.map((q) => q.v));
  const maxLat = Math.max(0.5, ...S.map((q) => Math.abs(q.ay)));

  function bakeTelemetry(geo) {
    const uv = geo.attributes.uv;
    const n = uv.count;
    const aTn = new Float32Array(n);
    const aSpeed = new Float32Array(n);
    const aLat = new Float32Array(n);
    const aConf = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const a = uv.getX(k); // 0..1 arc fraction
      const fi = a * (N - 1);
      const i = Math.min(N - 2, Math.floor(fi));
      const f = fi - i;
      const p0 = S[i], p1 = S[i + 1];
      const lerp = (x, y) => x + (y - x) * f;
      aTn[k] = lerp(p0.tn, p1.tn);
      aSpeed[k] = (lerp(p0.v, p1.v) - minV) / Math.max(1e-6, maxV - minV);
      aLat[k] = Math.min(1, Math.abs(lerp(p0.ay, p1.ay)) / maxLat);
      aConf[k] = lerp(p0.confidence, p1.confidence);
    }
    geo.setAttribute('aTn', new THREE.BufferAttribute(aTn, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(aSpeed, 1));
    geo.setAttribute('aLat', new THREE.BufferAttribute(aLat, 1));
    geo.setAttribute('aConf', new THREE.BufferAttribute(aConf, 1));
    return geo;
  }

  // Tube: uv.x runs 0..1 along the length → perfect progress mask
  const TUBULAR = 1100;
  const RADIAL = 8;
  const ROUTE_R = 0.105;
  const tubeGeo = bakeTelemetry(new THREE.TubeGeometry(curve, TUBULAR, ROUTE_R, RADIAL, true));
  tubeGeo.computeBoundingSphere();

  const pathUniforms = {
    uProgress: { value: 0 },
    uTime: { value: 0 },
    uRadius: { value: ROUTE_R },
    uBase: { value: new THREE.Color(0x5a6577) },
    uHead: { value: new THREE.Color(0xcfe0ff) },
    // without bloom the ribbon reads as flat grey — lift the base and head
    // so the speed ramp still carries the visual weight on phones
    uGain: { value: 1.0 },
    uAlpha: { value: 1.0 },
  };

  const pathMat = new THREE.ShaderMaterial({
    uniforms: pathUniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute float aTn;
      attribute float aSpeed;
      attribute float aLat;
      attribute float aConf;
      uniform float uRadius;
      varying vec2 vUv;
      varying float vFresnel;
      varying float vTn;
      varying float vSpeed;
      varying float vLat;
      varying float vConf;

      void main() {
        vUv = uv;
        vTn = aTn; vSpeed = aSpeed; vLat = aLat; vConf = aConf;

        // lateral load widens the ribbon: the tube cross-section radius is
        // scaled along the vertex normal (vertex = centre + R * normal)
        float w = 0.55 + aLat * 1.15;
        vec3 p = position + normal * (w - 1.0) * uRadius;

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        vFresnel = pow(1.0 - abs(dot(normalize(-mv.xyz), n)), 2.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uProgress;
      uniform float uTime;
      uniform vec3 uBase;
      uniform vec3 uHead;
      uniform float uGain;
      uniform float uAlpha;
      varying float vTn;
      varying float vSpeed;
      varying float vLat;
      varying float vConf;
      varying float vFresnel;

      // speed ramp: slow cool grey-blue -> accent blue -> green -> amber fast
      vec3 speedRamp(float t) {
        vec3 c0 = vec3(0.30, 0.39, 0.60);
        vec3 c1 = vec3(0.53, 0.65, 1.00);
        vec3 c2 = vec3(0.41, 0.83, 0.64);
        vec3 c3 = vec3(0.95, 0.72, 0.35);
        vec3 c = mix(c0, c1, smoothstep(0.0, 0.42, t));
        c = mix(c, c2, smoothstep(0.42, 0.78, t));
        c = mix(c, c3, smoothstep(0.80, 1.0, t));
        return c;
      }

      void main() {
        // Ring-relative position in TIME space: 0 at the replay head, growing
        // toward 1 around the lap. Matches the marker exactly.
        float rel = fract(vTn - uProgress);
        float done = step(1.0 - uProgress, rel);
        float head = 1.0 - smoothstep(0.0, 0.012, min(rel, 1.0 - rel));

        vec3 sc = speedRamp(vSpeed);

        // low sensor confidence desaturates toward grey — the maths gets humble
        float conf = smoothstep(0.30, 0.98, vConf);
        vec3 grey = vec3(0.40, 0.44, 0.50);
        sc = mix(grey, sc, conf);

        vec3 col = mix(uBase, sc, done);

        // faint travelling shimmer on the completed part
        float shimmer = 0.5 + 0.5 * sin((vTn * 46.0) - uTime * 2.2);
        col += sc * shimmer * 0.10 * done;

        col = mix(col, uHead, head * 0.95);
        col += uHead * head * 0.8;

        float confAlpha = mix(0.35, 1.0, conf);
        float alpha = mix(0.50, confAlpha, done);
        alpha = max(alpha, head);
        alpha *= 0.70 + 0.30 * vFresnel;
        col *= uGain;
        alpha = min(1.0, alpha * uAlpha);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const path = new THREE.Mesh(tubeGeo, pathMat);
  scene.add(path);

  // soft additive halo under the ribbon; same time-space mask
  const glowGeo = bakeTelemetry(new THREE.TubeGeometry(curve, 420, 0.24, 5, true));
  const glowMat = new THREE.ShaderMaterial({
    uniforms: {
      uProgress: pathUniforms.uProgress,
      uColor: { value: new THREE.Color(COL.blue) },
    },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aTn;
      varying float vTn;
      void main() {
        vTn = aTn;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float uProgress; uniform vec3 uColor; varying float vTn;
      void main() {
        float rel = fract(vTn - uProgress);
        float done = step(1.0 - uProgress, rel);
        gl_FragColor = vec4(uColor, 0.028 * done);
      }`,
  });
  scene.add(new THREE.Mesh(glowGeo, glowMat));

  /* ---------- ground grid ---------- */

  const gridSize = 60;
  const gridGeo = new THREE.PlaneGeometry(gridSize, gridSize, 1, 1);
  const gridMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: {
      uSize: { value: gridSize },
      uColor: { value: new THREE.Color(0x87a5ff) },
      uTime: { value: pathUniforms.uTime },
    },
    vertexShader: `
      varying vec2 vP;
      void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uSize; uniform vec3 uColor; uniform float uTime; varying vec2 vP;
      float grid(vec2 p, float step){
        vec2 g = abs(fract(p / step - 0.5) - 0.5) / fwidth(p / step);
        return 1.0 - min(min(g.x, g.y), 1.0);
      }
      void main(){
        float r = length(vP) / (uSize * 0.5);
        float fade = smoothstep(1.0, 0.25, r);
        float l = grid(vP, 4.0) * 0.35 + grid(vP, 16.0) * 0.6;
        // a wide pulse ring crawling outward
        float ring = smoothstep(0.06, 0.0, abs(r - fract(uTime * 0.06)));
        gl_FragColor = vec4(uColor, (l * 0.075 + ring * 0.03) * fade);
      }`,
  });
  const gridMesh = new THREE.Mesh(gridGeo, gridMat);
  gridMesh.rotation.x = -Math.PI / 2;
  gridMesh.position.y = -3.6;
  scene.add(gridMesh);

  /* ---------- event beacons ---------- */

  const beaconGeo = new THREE.OctahedronGeometry(0.19, 0);
  // invisible fat sphere around each beacon: the visible octahedron is only a
  // few pixels on screen, so clicking it was a game of pin-the-tail. The hit
  // proxy makes a hover/click reliable without changing what is drawn.
  const hitGeo = new THREE.SphereGeometry(0.95, 8, 6);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const stemGeo = new THREE.BufferGeometry();
  const stemPositions = [];
  const beaconGroup = new THREE.Group();
  const beacons = [];      // visible meshes (breathing, hover tint)
  const hitTargets = [];   // invisible proxies used for raycasting

  for (const ev of drive.events) {
    const s = S[ev.i];
    const base = toVec(s);
    const col = new THREE.Color(EV_COLOR[ev.kind] ?? COL.amber);

    const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.95 });
    const mesh = new THREE.Mesh(beaconGeo, mat);
    mesh.position.copy(base).add(new THREE.Vector3(0, 0.55, 0));
    mesh.userData.ev = ev;
    beaconGroup.add(mesh);
    beacons.push(mesh);

    const hit = new THREE.Mesh(hitGeo, hitMat);
    hit.position.copy(mesh.position);
    hit.userData.ev = ev;
    hit.userData.beacon = mesh;
    beaconGroup.add(hit);
    hitTargets.push(hit);

    stemPositions.push(base.x, base.y + 0.05, base.z, base.x, base.y + 0.55, base.z);
  }
  stemGeo.setAttribute('position', new THREE.Float32BufferAttribute(stemPositions, 3));
  const stemMat = new THREE.LineBasicMaterial({ color: COL.amber, transparent: true, opacity: 0.42 });
  beaconGroup.add(new THREE.LineSegments(stemGeo, stemMat));
  scene.add(beaconGroup);

  /* ---------- marker ---------- */

  const marker = new THREE.Group();
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 20, 16),
    new THREE.MeshBasicMaterial({ color: 0xffffff })
  );
  marker.add(core);

  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(0.42, 20, 16),
    new THREE.MeshBasicMaterial({ color: COL.blue, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  marker.add(halo);

  // a cone showing direction of travel
  const nose = new THREE.Mesh(
    new THREE.ConeGeometry(0.13, 0.42, 12),
    new THREE.MeshBasicMaterial({ color: COL.blue })
  );
  nose.rotation.x = Math.PI / 2;
  nose.position.z = 0.4;
  marker.add(nose);

  scene.add(marker);

  // the marker's own moving light
  const light = new THREE.PointLight(COL.blue, 26, 22, 2);
  scene.add(light);

  /* ---------- click a beacon to seek ---------- */

  const raycaster = new THREE.Raycaster();
  raycaster.params.Line.threshold = 0.2;
  const pointer = new THREE.Vector2();
  let raf2 = 0;

  function onCanvasClick(e) {
    if (e.button !== 0) return;
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(hitTargets, false);
    if (!hits.length) return;
    const ev = hits[0].object.userData.ev;
    if (ev) opts.onSeek?.(ev.tn, ev);
  }
  canvas.addEventListener('click', onCanvasClick);

  // double-click the stage to glide back to the hero framing (the idle orbit
  // otherwise leaves the visitor with no way home)
  canvas.addEventListener('dblclick', () => { overview(); });

  /* ---------- post ---------- */

  // Bloom is the single most expensive thing in this scene and it's the one
  // effect phones can't afford at 60 fps. On coarse pointers render straight
  // to the canvas and let the additive materials carry the glow.
  const useBloom = !coarse;
  const composer = useBloom ? new EffectComposer(renderer) : null;
  const bloom = useBloom ? new UnrealBloomPass(new THREE.Vector2(1, 1), 0.42, 0.28, 0.36) : null;
  if (composer) {
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  } else {
    // no bloom: brighten the ribbon and lift its alpha so the speed ramp
    // still reads at arm's length on a phone
    pathUniforms.uGain.value = 1.7;
    pathUniforms.uAlpha.value = 1.35;
    renderer.toneMappingExposure = 1.25;
  }

  /* ---------- controls ---------- */

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  // No wheel zoom: the chart sits mid-page and must never swallow the scroll.
  // Dragging to orbit is the interaction; the framing is already chosen for you.
  controls.enableZoom = false;
  controls.minDistance = 5;
  controls.maxDistance = 46;
  controls.minPolarAngle = 0.2;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.autoRotateSpeed = 0.5;
  controls.enabled = false; // enabled once layout has settled

  // On touch screens, let vertical swipes keep scrolling the page: only a
  // horizontal drag rotates the model.
  canvas.style.touchAction = 'pan-y';

  let follow = true;
  let lastGrab = 0;
  controls.addEventListener('start', () => {
    lastGrab = performance.now();
    opts.onInteract?.();
  });
  controls.addEventListener('end', () => {
    lastGrab = performance.now();
  });
  // in the window the camera glides back to its home framing slowly
  let idleOrbit = true;

  /* ---------- layout ---------- */

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.25 : 1.5));
    renderer.setSize(w, h, false);
    if (composer) { composer.setSize(w, h); bloom.setSize(w, h); }
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  // frame the whole route once: camera on a 3/4 angle
  function overview() {
    const box = new THREE.Box3().setFromObject(path);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(size.x, size.z) * 0.5;
    const dist = (radius / Math.tan((camera.fov * Math.PI) / 360)) * 0.86;

    // aim slightly above the route's centre so it sits clear of the bottom
    // event popup and leaves the top-left HUD room
    controls.target.copy(center).add(new THREE.Vector3(0, size.y * 0.18, 0));
    camera.position.set(center.x - dist * 0.20, center.y + dist * 0.70, center.z + dist * 0.74);
    camera.lookAt(center);
    controls.update();
  }

  resize();
  overview();
  controls.enabled = true;

  /* ---------- per-frame ---------- */

  let raf = 0;
  let last = performance.now();
  let progress = 0;
  let shown = 0; // smoothed progress, so the head glides while scrubbing
  let playing = false;
  let rate = 1;
  let duration = drive.duration;
  // A real 3.6-minute lap is too long to stand still for: 1x plays the lap in
  // ~25 s. The clock on screen still reports true drive time, not playback time.
  const PACE = duration / 25;

  // stop drawing when the tab is hidden
  let pageVisible = !document.hidden;
  document.addEventListener('visibilitychange', () => {
    pageVisible = !document.hidden;
    if (pageVisible) last = performance.now();
  });

  const tmp = new THREE.Vector3();
  const tan = new THREE.Vector3();

  function sampleAt(u) {
    // u is 0..1 of *time*; S[i].tn is normalised time
    let lo = 0, hi = N - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (S[mid].tn <= u) lo = mid; else hi = mid;
    }
    const a = S[lo], b = S[Math.min(N - 1, lo + 1)];
    const span = b.tn - a.tn || 1e-6;
    const f = Math.min(1, Math.max(0, (u - a.tn) / span));
    return { a, b, f, i: lo };
  }

  function lerpY(ay, by, f) {
    return ((ay + (by - ay) * f) - cy) * K * ELEV;
  }

  function placeMarker(u) {
    const { a, b, f } = sampleAt(u);
    tmp.set(
      THREE.MathUtils.lerp(a.x, b.x, f),
      0,
      THREE.MathUtils.lerp(a.z, b.z, f)
    );
    tmp.sub(new THREE.Vector3(cx, 0, cz)).multiplyScalar(K);
    tmp.y = lerpY(a.y, b.y, f) + 1.4;

    marker.position.copy(tmp);
    light.position.copy(tmp);

    // tangent from a slightly later sample, for a stable heading
    const j = (Math.min(N - 1, sampleAt(u).i + 3)) % N;
    tan.set(S[j].x - a.x, (S[j].y - a.y) * ELEV, S[j].z - a.z);
    if (tan.lengthSq() > 1e-6) {
      const look = tan.clone().multiplyScalar(K).add(tmp);
      marker.lookAt(look);
    }
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!pageVisible) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    if (playing) {
      progress += (dt / duration) * rate * PACE;
      if (progress >= 1) {
        progress = 1;
        playing = false;
        opts.onEnded?.();
      }
      opts.onProgress?.(progress, false);
    }

    // ease the shown head toward the true progress (scrub feels physical)
    shown += (progress - shown) * Math.min(1, dt * 9);
    pathUniforms.uProgress.value = shown;
    pathUniforms.uTime.value = now / 1000;

    placeMarker(shown);

    // idle auto-orbit: when idle and not playing, drift the camera slowly
    if (idleOrbit && !playing && now - lastGrab > 3800 && !reduced) {
      controls.autoRotate = true;
      controls.autoRotateSpeed = 0.35;
    } else {
      controls.autoRotate = false;
    }

    // gentle breathing on beacons
    const t = now / 1000;
    for (let i = 0; i < beacons.length; i++) {
      const b = beacons[i];
      const sc = 1 + Math.sin(t * 2.0 + i * 1.7) * 0.14;
      b.scale.setScalar(sc);
      b.rotation.y = t * 0.6 + i;
      const ev = b.userData.ev;
      const near = Math.abs(ev.tn - shown);
      b.material.opacity = 0.55 + 0.45 * Math.max(0, 1 - Math.min(1, near * 26));
    }

    // Follow the marker only while playing. Paused, the camera belongs to the
    // visitor: dragging to orbit must not be undone by a drifting target.
    if (follow && playing) {
      const drift = marker.position.clone().sub(controls.target).multiplyScalar(Math.min(1, dt * 1.1));
      controls.target.add(drift);
      camera.position.add(drift);
    }

    controls.update();
    if (composer) composer.render(); else renderer.render(scene, camera);
  }

  raf = requestAnimationFrame(frame);

  const io = new IntersectionObserver((e) => { opts.onVisible?.(e[0].isIntersecting); }, { threshold: 0.02 });
  io.observe(canvas);

  // pointer cursor when hovering a beacon
  let hoverRaf = 0;
  function onHover(e) {
    if (hoverRaf) return;
    hoverRaf = requestAnimationFrame(() => {
      hoverRaf = 0;
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(hitTargets, false).length > 0;
      canvas.style.cursor = hit ? 'pointer' : '';
    });
  }
  canvas.addEventListener('pointermove', onHover, { passive: true });

  return {
    scene, camera, controls, marker, path,
    resize,
    overview,
    get progress() { return progress; },
    setProgress(u, fromUser = false) {
      progress = Math.min(1, Math.max(0, u));
      if (fromUser) shown = progress;
    },
    play() { if (progress >= 0.999) progress = 0; playing = true; },
    pause() { playing = false; },
    toggle() { playing ? (playing = false) : (progress >= 0.999 ? (progress = 0, playing = true) : (playing = true)); return playing; },
    setRate(r) { rate = r; },
    get playing() { return playing; },
    reset() { progress = 0; shown = 0; playing = false; overview(); },
    setFollow(v) { follow = v; },
    dispose() {
      cancelAnimationFrame(raf);
      io.disconnect();
      controls.dispose();
      canvas.removeEventListener('click', onCanvasClick);
      canvas.removeEventListener('pointermove', onHover);
      tubeGeo.dispose(); pathMat.dispose();
      glowGeo.dispose(); glowMat.dispose();
      gridGeo.dispose(); gridMat.dispose();
      beaconGeo.dispose(); stemGeo.dispose(); stemMat.dispose(); hitGeo.dispose(); hitMat.dispose();
      composer.dispose?.();
      renderer.dispose();
    },
  };
}
