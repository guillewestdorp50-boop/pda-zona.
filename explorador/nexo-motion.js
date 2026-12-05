import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
import { FBXLoader } from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/loaders/FBXLoader.js';

(() => {
  const hero = document.querySelector('.hero');
  const viewer = document.getElementById('nexoModel');
  if (!hero) return;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 100);
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.88;
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.id = 'nexoMotionCanvas';
  renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:3;pointer-events:none;';
  hero.insertBefore(renderer.domElement, hero.querySelector('.hud'));

  scene.add(new THREE.HemisphereLight(0xc9f5ff, 0x10243b, 0.9));
  const key = new THREE.DirectionalLight(0xffffff, 1.25);
  key.position.set(3, 5, 5); scene.add(key);
  const fill = new THREE.DirectionalLight(0x39cfff, 0.65);
  fill.position.set(-4, 2, -3); scene.add(fill);
  const rim = new THREE.PointLight(0x35dfff, 3.5, 8);
  rim.position.set(0, 2.1, 1.8); scene.add(rim);

  const rootGroup = new THREE.Group();
  scene.add(rootGroup);
  const clock = new THREE.Clock();
  const rig = { head: null, shoulders: [], elbows: [], wrists: [], hips: [], knees: [], ankles: [], torso: null, blinkEyes: [] };
  const mode = { value: 'idle', gaze: 'front' };
  const gazeSequence = ['front', 'up', 'front', 'down', 'hands', 'front'];
  let gazeSequenceIndex = 0;
  let nextAutonomousGazeAt = 4.5;
  const look = { current: new THREE.Vector3(0, 1.12, 0), target: new THREE.Vector3(0, 1.12, 0) };
  let loaded = false, modelHeight = 2.2, modelWidth = 1.3;
  // Parpadeo autónomo: intervalos irregulares y algún doble parpadeo natural.
  let blinkStartedAt = -1;
  let blinkDuration = 0.16;
  let nextBlinkAt = 2.8 + Math.random() * 2.4;
  let secondBlinkPending = false;

  function worldBox(object) {
    object.geometry.computeBoundingBox();
    return new THREE.Box3().setFromObject(object);
  }
  function pivotAt(parent, point, name) {
    const p = new THREE.Group();
    p.name = name;
    p.position.copy(point);
    parent.add(p);
    return p;
  }
  function moveMeshInto(mesh, pivot) {
    pivot.attach(mesh);
  }
  function makeArticulatedRig(model) {
    model.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const height = Math.max(size.y, 0.001);
    const scale = 2.15 / height;
    model.scale.setScalar(scale);
    model.updateMatrixWorld(true);
    const scaledBounds = new THREE.Box3().setFromObject(model);
    const min = scaledBounds.min.clone(), max = scaledBounds.max.clone();
    const s = scaledBounds.getSize(new THREE.Vector3());
    modelHeight = s.y; modelWidth = s.x;
    model.position.x -= (min.x + max.x) / 2;
    model.position.y -= min.y;
    model.position.z -= (min.z + max.z) / 2;
    model.updateMatrixWorld(true);

    const cx = 0, zc = 0, w = Math.max(s.x, 0.8), h = modelHeight;
    const point = (x, y, z = zc) => new THREE.Vector3(x, y, z);
    rig.head = pivotAt(rootGroup, point(0, h * .80), 'NEXO_HEAD_PIVOT');
    rig.torso = pivotAt(rootGroup, point(0, h * .52), 'NEXO_TORSO_PIVOT');
    for (const side of [-1, 1]) {
      rig.shoulders.push(pivotAt(rootGroup, point(side * w * .19, h * .70), side < 0 ? 'NEXO_SHOULDER_R' : 'NEXO_SHOULDER_L'));
      rig.elbows.push(pivotAt(rootGroup, point(side * w * .27, h * .49), side < 0 ? 'NEXO_ELBOW_R' : 'NEXO_ELBOW_L'));
      rig.wrists.push(pivotAt(rootGroup, point(side * w * .29, h * .32), side < 0 ? 'NEXO_WRIST_R' : 'NEXO_WRIST_L'));
      rig.hips.push(pivotAt(rootGroup, point(side * w * .105, h * .40), side < 0 ? 'NEXO_HIP_R' : 'NEXO_HIP_L'));
      rig.knees.push(pivotAt(rootGroup, point(side * w * .11, h * .22), side < 0 ? 'NEXO_KNEE_R' : 'NEXO_KNEE_L'));
      rig.ankles.push(pivotAt(rootGroup, point(side * w * .11, h * .075), side < 0 ? 'NEXO_ANKLE_R' : 'NEXO_ANKLE_L'));
    }

    // Encadenar las articulaciones: el hombro debe arrastrar codo y muñeca.
    // Conservar sus transformaciones mundiales al crear la jerarquía.
    for (let i = 0; i < 2; i++) {
      rig.shoulders[i].attach(rig.elbows[i]);
      rig.elbows[i].attach(rig.wrists[i]);
    }

    const meshes = [];
    model.traverse(obj => { if (obj.isMesh && obj.geometry) meshes.push(obj); });
    const parts = { head: 0, torso: 0, arms: 0, hands: 0, legs: 0, other: 0 };
    for (const mesh of meshes) {
      const b = worldBox(mesh);
      const c = b.getCenter(new THREE.Vector3());
      const nx = Math.abs(c.x) / (w * .5);
      const ny = c.y / h;
      const side = c.x < 0 ? 0 : 1;
      if (ny > .79 && nx < .55) {
        const eyeBox = b.getSize(new THREE.Vector3());
        if (Math.abs(c.x) > w * .07 && Math.abs(c.x) < w * .34 && c.y > h * .80 && c.y < h * .91 && eyeBox.x < h * .22 && eyeBox.y < h * .22 && b.max.z > 0.02) {
          rig.blinkEyes.push({ mesh, scaleY: mesh.scale.y, x: c.x });
        }
        moveMeshInto(mesh, rig.head); parts.head++;
      } else if (ny < .40 && nx < .48) {
        const stage = ny < .105 ? 2 : ny < .25 ? 1 : 0;
        moveMeshInto(mesh, rig[['hips','knees','ankles'][stage]][side]); parts.legs++;
      } else if (nx > .22 && ny > .22 && ny < .78) {
        if (ny < .40) { moveMeshInto(mesh, rig.wrists[side]); parts.hands++; }
        else if (ny < .56) { moveMeshInto(mesh, rig.elbows[side]); parts.arms++; }
        else { moveMeshInto(mesh, rig.shoulders[side]); parts.arms++; }
      } else if (nx < .42 && ny >= .34 && ny <= .82) {
        moveMeshInto(mesh, rig.torso); parts.torso++;
      } else {
        parts.other++;
      }
    }
    rig.blinkEyes.sort((a, b) => Math.abs(a.x) - Math.abs(b.x));
    rig.blinkEyes = rig.blinkEyes.slice(0, 2);
    rootGroup.add(model);
    rootGroup.position.set(0, 0, 0);
    rootGroup.updateMatrixWorld(true);
    console.info('[NEXO] Rig geométrico creado', { total: meshes.length, ...parts });
    hero.classList.add('model-ready');
  }

  function resize() {
    const rect = hero.getBoundingClientRect();
    const width = Math.max(1, rect.width), height = Math.max(1, rect.height);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  function setGaze(name) {
    mode.gaze = name;
    const targets = {
      front: [0, modelHeight * .53, 3.9],
      up: [0, modelHeight * .66, 3.9],
      down: [0, modelHeight * .38, 3.7],
      hands: [0, modelHeight * .28, 3.15]
    };
    const v = targets[name] || targets.front;
    look.target.set(v[0], v[1], v[2]);
  }
  function setMode(value) { mode.value = value || 'idle'; }

  const loader = new FBXLoader();
  loader.load('./models/Friendly_Robot.fbx', model => {
    makeArticulatedRig(model);
    if (viewer) viewer.style.display = 'none';
    loaded = true;
    setGaze('front');
  }, undefined, error => {
    console.error('[NEXO] No se pudo cargar el FBX; se conserva el visor GLB.', error);
    renderer.domElement.style.display = 'none';
    if (viewer) viewer.style.display = '';
    hero.classList.add('motion-fallback');
  });

  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), .05);
    const t = clock.elapsedTime;
    if (loaded && t >= nextAutonomousGazeAt) {
      const nextGaze = gazeSequence[gazeSequenceIndex % gazeSequence.length];
      gazeSequenceIndex++;
      setGaze(nextGaze);
      nextAutonomousGazeAt = t + (nextGaze === 'front' ? 2.8 : 1.9 + Math.random() * 1.4);
    }
    look.current.lerp(look.target, 1 - Math.pow(.001, dt));
    camera.position.set(look.current.x, look.current.y, look.current.z);
    camera.lookAt(0, modelHeight * .48, 0);
    if (loaded) {
      const idle = mode.value === 'idle';
      const listening = mode.value === 'listening';
      const speaking = mode.value === 'speaking';
      if (rig.head) {
        const gazePitch = mode.gaze === 'up' ? -.20 : mode.gaze === 'down' || mode.gaze === 'hands' ? .26 : 0;
        rig.head.rotation.x = gazePitch + Math.sin(t * 1.15) * .018;
        rig.head.rotation.y = Math.sin(t * .42) * .025;
        rig.head.rotation.z = Math.sin(t * .63) * .008;
      }
      if (rig.torso) {
        rig.torso.rotation.x = (speaking ? -.025 : 0) + Math.sin(t * 1.7) * (idle ? .009 : .004);
        rig.torso.rotation.z = Math.sin(t * .72) * (idle ? .008 : .004);
      }
      rig.shoulders.forEach((p, i) => {
        const sign = i === 0 ? -1 : 1;
        // El brazo izquierdo del robot es el del lado +X (índice 1).
        // Llevarlo a una posición vertical descendente en reposo.
        const leftArmRest = i === 1 ? -1.25 : 0;
        p.rotation.z = leftArmRest + sign * (idle ? .008 : 0);
        p.rotation.x = listening && i === 1 ? -.02 : 0;
        if (mode.gaze === 'hands' && i === 1) p.rotation.x -= .12;
      });
      rig.elbows.forEach((p, i) => {
        // No volver a levantar el brazo izquierdo con gestos de voz o reposo.
        p.rotation.z = i === 1 ? .10 : (speaking ? .06 : 0) + Math.sin(t * 1.8) * .008;
      });
      rig.wrists.forEach((p, i) => {
        p.rotation.z = i === 1 ? 0 : Math.sin(t * 2.2) * (speaking ? .08 : .015);
      });
      rig.hips.forEach((p, i) => { p.rotation.z = Math.sin(t * .8 + i) * .018; });
      rig.knees.forEach((p, i) => { p.rotation.x = Math.sin(t * .9 + i) * .018; });
      rig.ankles.forEach((p, i) => { p.rotation.x = Math.sin(t * .9 + i) * .012; });
      if (blinkStartedAt < 0 && t >= nextBlinkAt) {
        blinkStartedAt = t;
        blinkDuration = 0.14 + Math.random() * 0.055;
      }
      let blink = 0;
      if (blinkStartedAt >= 0) {
        const phase = (t - blinkStartedAt) / blinkDuration;
        if (phase >= 1) {
          blinkStartedAt = -1;
          if (secondBlinkPending) {
            secondBlinkPending = false;
            nextBlinkAt = t + 0.11;
          } else {
            secondBlinkPending = Math.random() < 0.22;
            nextBlinkAt = t + (secondBlinkPending ? 0.12 : 2.7 + Math.random() * 3.8);
          }
        } else {
          // Cierre y apertura suaves; la malla del ojo se comprime casi por completo.
          blink = Math.sin(Math.PI * Math.max(0, phase));
        }
      }
      rig.blinkEyes.forEach(eye => {
        eye.mesh.scale.y = eye.scaleY * (1 - blink * .96);
      });
    }
    renderer.render(scene, camera);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(hero);
  resize();
  window.NexoMotion = { setGaze, setMode };
  animate();
})();
