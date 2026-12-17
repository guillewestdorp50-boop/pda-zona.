// NEXO 1.0.239: escena navideña 3D aislada; no interviene en el canal conversacional.
import * as THREE from 'three';
import { GLTFLoader } from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/loaders/GLTFLoader.js';

(() => {
  const hero = document.querySelector('.hero');
  if (!hero || window.NexoChristmas) return;
  window.NexoChristmas = true;

  let renderer;
  try {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.01, 100);
    camera.position.set(0, 1.12, 5.25);
    camera.lookAt(0, 0, 0);

    renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: false,
      powerPreference: 'low-power',
      failIfMajorPerformanceCaveat: false
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.domElement.id = 'nexoChristmasCanvas';
    renderer.domElement.style.cssText =
      'position:absolute;inset:0;width:100%;height:100%;z-index:3;pointer-events:none;';
    hero.insertBefore(renderer.domElement, hero.querySelector('.hud'));

    scene.add(new THREE.HemisphereLight(0xfff1d7, 0x293b50, 1.8));
    const key = new THREE.DirectionalLight(0xffe4bd, 2.0);
    key.position.set(2.5, 4, 4);
    scene.add(key);
    const cool = new THREE.DirectionalLight(0x8bdcff, 0.75);
    cool.position.set(-3, 2, 3);
    scene.add(cool);

    const resize = () => {
      const rect = hero.getBoundingClientRect();
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    resize();
    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(resize);
      observer.observe(hero);
    } else {
      window.addEventListener('resize', resize, { passive: true });
    }

    const loader = new GLTFLoader();
    const floorY = -0.78;
    const treeGroup = new THREE.Group();
    scene.add(treeGroup);

    // El árbol y los regalos se cargan desde los GLB empaquetados en el APK.
    loader.load('./models/christmas-tree-v1-lod0.glb', gltf => {
      const tree = gltf.scene;
      tree.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(tree);
      const size = bounds.getSize(new THREE.Vector3());
      const scale = 1.52 / Math.max(0.01, size.y);
      tree.scale.setScalar(scale);
      tree.position.set(1.12, floorY - bounds.min.y * scale, 0.12);
      treeGroup.add(tree);
      addTwinkleLights(scene, floorY);
      renderOnce();
      startLoop();
    }, undefined, error => {
      console.warn('NEXO Navidad: no se pudo cargar el árbol 3D.', error);
    });

    loader.load('./models/christmas-gift.glb', gltf => {
      const original = gltf.scene;
      original.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(original);
      const size = bounds.getSize(new THREE.Vector3());
      const targetHeight = 0.31;
      const scale = targetHeight / Math.max(0.01, size.y);
      const placements = [
        { x: 0.79, z: 0.48, s: 1.0, r: -0.12 },
        { x: 1.18, z: 0.53, s: 0.88, r: 0.18 },
        { x: 1.52, z: 0.42, s: 0.76, r: -0.22 }
      ];
      placements.forEach(place => {
        const gift = original.clone(true);
        gift.scale.setScalar(scale * place.s);
        gift.position.set(place.x, floorY - bounds.min.y * scale * place.s, place.z);
        gift.rotation.y = place.r;
        scene.add(gift);
      });
      renderOnce();
      startLoop();
    }, undefined, error => {
      console.warn('NEXO Navidad: no se pudieron cargar los regalos 3D.', error);
    });

    const twinkles = [];
    function addTwinkleLights(targetScene, baseY) {
      const colors = [0xffd77a, 0xfff2c4, 0xffb65e, 0xffe6a0];
      const geometry = new THREE.SphereGeometry(0.018, 8, 6);
      for (let i = 0; i < 22; i++) {
        const fraction = (i + 0.5) / 22;
        const y = baseY + 0.16 + fraction * 1.27;
        const radius = 0.39 * (1 - fraction * 0.72);
        const angle = i * 2.399963;
        const material = new THREE.MeshBasicMaterial({
          color: colors[i % colors.length],
          transparent: true,
          opacity: 0.82,
          depthWrite: false
        });
        const bulb = new THREE.Mesh(geometry, material);
        bulb.position.set(1.12 + Math.cos(angle) * radius, y,
          0.12 + Math.sin(angle) * radius);
        bulb.userData.phase = i * 0.71;
        bulb.userData.speed = 1.1 + (i % 5) * 0.27;
        bulb.userData.base = 0.72 + (i % 3) * 0.09;
        targetScene.add(bulb);
        twinkles.push(bulb);
      }
    }

    const clock = new THREE.Clock();
    let frame = 0;
    const reducedMotion = window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function renderOnce() {
      if (!document.hidden) renderer.render(scene, camera);
    }
    function startLoop() {
      if (reducedMotion || frame || document.hidden) return;
      clock.start();
      const tick = () => {
        frame = 0;
        if (document.hidden) return;
        const time = clock.getElapsedTime();
        twinkles.forEach(bulb => {
          const pulse = 0.5 + 0.5 * Math.sin(time * bulb.userData.speed + bulb.userData.phase);
          bulb.material.opacity = 0.28 + pulse * 0.72;
          const scale = 0.72 + pulse * 0.48;
          bulb.scale.setScalar(scale);
        });
        renderer.render(scene, camera);
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    }
    function stopLoop() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopLoop();
      else { renderOnce(); startLoop(); }
    });
    renderOnce();
  } catch (error) {
    if (renderer) renderer.dispose();
    console.warn('NEXO Navidad: escena visual aislada no disponible.', error);
  }
})();
