// NEXO 1.0.244: decodificadores Meshopt + BasisU para el GLB original del árbol; escena PETS independiente.
import * as THREE from 'three';
import { GLTFLoader } from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/libs/meshopt_decoder.module.js';

(() => {
  const hero = document.querySelector('.hero');
  const petsPanel = document.getElementById('nexoPetsPanel');
  const petsCard = document.getElementById('nexoPetsCard');
  if (!hero || !petsPanel || !petsCard || window.NexoChristmas) return;
  window.NexoChristmas = true;

  // La opción se incorpora al panel PETS existente. No modifica el módulo de Chispa.
  const option = document.createElement('div');
  option.className = 'nexo-pet-option';
  option.innerHTML = '<div class="nexo-pet-icon">🎄</div><div><strong>ARBOLITO · NAVIDAD</strong><small>Árbol 3D original de WEST</small><small id="nexoChristmasStatus" aria-live="polite">Listo para mostrar</small></div>';
  const actions = document.createElement('div');
  actions.className = 'nexo-pet-actions';
  actions.innerHTML = '<button id="nexoChristmasShow" type="button">MOSTRAR ARBOLITO</button><button id="nexoChristmasHide" class="secondary" type="button" style="display:none">OCULTAR</button>';
  const chispaActions = petsCard.querySelector('.nexo-pet-actions');
  if (chispaActions) {
    petsCard.insertBefore(option, chispaActions);
    petsCard.insertBefore(actions, chispaActions);
  } else {
    petsCard.appendChild(option);
    petsCard.appendChild(actions);
  }

  const status = option.querySelector('#nexoChristmasStatus');
  const showButton = actions.querySelector('#nexoChristmasShow');
  const hideButton = actions.querySelector('#nexoChristmasHide');
  let active = false;
  let initialized = false;
  let loading = false;
  let renderer = null;
  let camera = null;
  let scene = null;
  const sharedScene = window.NexoScene && window.NexoScene.scene && window.NexoScene.camera && window.NexoScene.renderer ? window.NexoScene : null;
  const usesSharedScene = !!sharedScene;
  let contentRoot = null;
  let frame = 0;
  let mixer = null;
  let lastTime = 0;
  const twinkles = [];
  let TREE_OFFSET_X = -1.12; // Se calcula al cargar para acercarlo al borde izquierdo sin recortarlo.
  const clock = new THREE.Clock();
  const loader = new GLTFLoader();
  const ktx2Loader = new KTX2Loader();

  function resize() {
    if (!renderer || !camera) return;
    const rect = hero.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    if (!usesSharedScene) renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function addTwinkleLights(baseY, baseZ, treeHeight) {
    const colors = [0xffff9a, 0xffffff, 0xffc66b, 0xfff3b0];
    const geometry = new THREE.SphereGeometry(treeHeight * 0.016, 10, 8);
    for (let i = 0; i < 22; i++) {
      const fraction = (i + 0.5) / 22;
      const y = baseY + treeHeight * (0.08 + fraction * 0.82);
      const radius = treeHeight * 0.26 * (1 - fraction * 0.72);
      const angle = i * 2.399963;
      const material = new THREE.MeshBasicMaterial({
        color: colors[i % colors.length],
        transparent: true,
        opacity: 1,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const bulb = new THREE.Mesh(geometry, material);
      bulb.position.set(TREE_OFFSET_X + Math.cos(angle) * radius, y, (baseZ || 0) + 0.12 + Math.sin(angle) * radius);
      bulb.userData.phase = i * 0.71;
      bulb.userData.speed = 1.1 + (i % 5) * 0.27;
      bulb.userData.base = 0.72 + (i % 3) * 0.09;
      contentRoot.add(bulb);
      if (i % 4 === 0) {
        const glow = new THREE.PointLight(colors[i % colors.length], 1.15, 0.9, 2);
        glow.position.copy(bulb.position);
        contentRoot.add(glow);
      }
      twinkles.push(bulb);
    }
  }

  function renderOnce() {
    if (!usesSharedScene && renderer && active && !document.hidden) renderer.render(scene, camera);
  }

  function stopLoop() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    lastTime = 0;
  }

  function startLoop() {
    if (!active || !renderer || frame || document.hidden) return;
    clock.start();
    lastTime = 0;
    const tick = timestamp => {
      frame = 0;
      if (!active || document.hidden || !renderer) return;
      const dt = lastTime ? Math.min(0.05, Math.max(0, (timestamp - lastTime) / 1000)) : 0;
      lastTime = timestamp;
      const time = clock.getElapsedTime();
      if (mixer && dt > 0) mixer.update(dt);
      twinkles.forEach(bulb => {
        const pulse = 0.5 + 0.5 * Math.sin(time * bulb.userData.speed + bulb.userData.phase);
        bulb.material.opacity = 0.28 + pulse * 0.72;
        bulb.scale.setScalar(0.72 + pulse * 0.48);
      });
      if (!usesSharedScene) renderer.render(scene, camera);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  }

  function setActive(value) {
    active = !!value;
    if (contentRoot) contentRoot.visible = active;
    if (!usesSharedScene && renderer) renderer.domElement.style.display = active ? 'block' : 'none';
    showButton.textContent = active ? '✓ ARBOLITO ACTIVO' : 'MOSTRAR ARBOLITO';
    hideButton.style.display = active ? 'block' : 'none';
    if (active) {
      if (!initialized) initializeScene();
      else { resize(); renderOnce(); startLoop(); }
      petsPanel.classList.remove('open');
    } else {
      stopLoop();
      renderOnce();
    }
  }

  function initializeScene() {
    if (initialized || loading) return;
    loading = true;
    status.textContent = 'Preparando escena 3D…';
    try {
      if (usesSharedScene) {
        scene = sharedScene.scene;
        camera = sharedScene.camera;
        renderer = sharedScene.renderer;
      } else {
        scene = new THREE.Scene();
        camera = new THREE.PerspectiveCamera(34, 1, 0.01, 100);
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
      }
      // El GLB original de WEST exige Meshopt y BasisU; GLTFLoader no los decodifica sin estos módulos.
      loader.setMeshoptDecoder(MeshoptDecoder);
      ktx2Loader.setTranscoderPath('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/libs/basis/');
      ktx2Loader.detectSupport(renderer);
      loader.setKTX2Loader(ktx2Loader);
      if (!usesSharedScene) {
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.0;
        renderer.domElement.id = 'nexoChristmasCanvas';
        renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:3;pointer-events:none;display:block;';
        hero.insertBefore(renderer.domElement, hero.querySelector('.hud'));
      }
      contentRoot = new THREE.Group();
      contentRoot.name = 'NEXO_CHRISTMAS_BACKGROUND';
      contentRoot.visible = active;
      scene.add(contentRoot);
      resize();
      if ('ResizeObserver' in window && !usesSharedScene) {
        const observer = new ResizeObserver(resize);
        observer.observe(hero);
      } else {
        window.addEventListener('resize', resize, { passive: true });
      }
      scene.add(new THREE.HemisphereLight(0xfff1d7, 0x293b50, 1.8));
      const key = new THREE.DirectionalLight(0xffe4bd, 2.0);
      key.position.set(2.5, 4, 4);
      scene.add(key);
      const cool = new THREE.DirectionalLight(0x8bdcff, 0.75);
      cool.position.set(-3, 2, 3);
      scene.add(cool);

      // En la escena compartida, el árbol usa el mismo suelo que Chispa y queda en el plano profundo.
      // Conserva la posición profunda y recupera la escala original de referencia (1.52 unidades).
      const floorY = usesSharedScene ? 0 : -0.78;
      const desiredTreeHeight = 2.20; // Aumento visible y generoso; la escala final se limita al marco del teléfono.
      const treePlaneZ = usesSharedScene ? -0.72 : -0.22;
      loader.load('./models/christmas-tree.glb', gltf => {
        const tree = gltf.scene;
        tree.updateMatrixWorld(true);
        const bounds = new THREE.Box3().setFromObject(tree);
        const size = bounds.getSize(new THREE.Vector3());
        // Ajustar al encuadre real de la cámara sin cambiar el lugar del árbol ni recortar copa/base.
        const viewDistance = Math.max(0.1, camera.position.z - treePlaneZ);
        const halfViewWidth = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * viewDistance * camera.aspect;
        const halfViewHeight = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * viewDistance;
        const safeMargin = 0.16;
        const availableWidth = Math.max(0.1, halfViewWidth * 2 - safeMargin * 2);
        const availableHeight = Math.max(0.1, camera.position.y + halfViewHeight - 0.18);
        const scale = Math.min(
          desiredTreeHeight / Math.max(0.01, size.y),
          availableWidth / Math.max(0.01, size.x),
          availableHeight / Math.max(0.01, size.y)
        );
        const treeHeight = size.y * scale;
        tree.scale.setScalar(scale);
        // Conserva el mismo margen izquierdo: el árbol crece hacia dentro del encuadre, sin desplazarse de sitio.
        TREE_OFFSET_X = -halfViewWidth + safeMargin - bounds.min.x * scale;
        tree.position.set(TREE_OFFSET_X, floorY - bounds.min.y * scale, treePlaneZ);
        // Sombra de contacto suave: asienta visualmente el árbol sobre el suelo.
        const treeShadow = new THREE.Mesh(
          new THREE.CircleGeometry(0.5, 40),
          new THREE.MeshBasicMaterial({ color: 0x080d13, transparent: true, opacity: 0.24, depthWrite: false })
        );
        treeShadow.rotation.x = -Math.PI / 2;
        treeShadow.scale.set(Math.max(0.7, size.x * scale * 0.58), 0.34, 1);
        treeShadow.position.set(
          TREE_OFFSET_X + ((bounds.min.x + bounds.max.x) * 0.5 * scale),
          floorY + 0.008,
          treePlaneZ
        );
        contentRoot.add(treeShadow);
        // Realzar únicamente materiales verdes del GLB original: misma geometría y mismo árbol.
        tree.traverse(node => {
          if (!node.isMesh || !node.material) return;
          const materials = Array.isArray(node.material) ? node.material : [node.material];
          materials.forEach(material => {
            if (!material.color || !material.color.isColor) return;
            const hsl = {};
            material.color.getHSL(hsl);
            if (hsl.h >= 0.20 && hsl.h <= 0.46 && hsl.s >= 0.12) {
              material.color.setHSL(hsl.h, Math.min(1, hsl.s * 1.28), Math.min(0.72, hsl.l * 1.48 + 0.045));
              if (material.emissive && material.emissive.isColor) {
                material.emissive.set(0x0b7f25);
                material.emissiveIntensity = Math.max(material.emissiveIntensity || 0, 0.28);
              }
              material.needsUpdate = true;
            }
          });
        });
        contentRoot.add(tree);

        // Conserva y reproduce los clips que vengan dentro del GLB original.
        if (gltf.animations && gltf.animations.length) {
          mixer = new THREE.AnimationMixer(tree);
          gltf.animations.forEach(clip => mixer.clipAction(clip).play());
        }
        addTwinkleLights(floorY, treePlaneZ, treeHeight);

        loader.load('./models/christmas-gift.glb', giftGltf => {
            const original = giftGltf.scene;
          original.updateMatrixWorld(true);
          const giftBounds = new THREE.Box3().setFromObject(original);
          const giftSize = giftBounds.getSize(new THREE.Vector3());
          const targetHeight = usesSharedScene ? 0.12 : 0.31;
          const giftScale = targetHeight / Math.max(0.01, giftSize.y);
          const placementScale = usesSharedScene ? treeHeight / 1.52 : 1;
          const placements = [
            { x: -0.36, z: 0.08, s: 1.0, r: -0.12 },
            { x: 0.02, z: 0.13, s: 0.88, r: 0.18 },
            { x: 0.37, z: 0.02, s: 0.76, r: -0.22 }
          ];
          placements.forEach(place => {
            const gift = original.clone(true);
            gift.scale.setScalar(giftScale * place.s);
            gift.position.set(TREE_OFFSET_X + place.x * placementScale, floorY - giftBounds.min.y * giftScale * place.s, usesSharedScene ? treePlaneZ + 0.12 + place.z * placementScale : place.z - 0.22);
            gift.rotation.y = place.r;
            contentRoot.add(gift);
          });
          status.textContent = usesSharedScene ? 'Árbol anclado al suelo · detrás de Chispa' : 'Árbol original cargado · luces animadas activas';
          initialized = true;
          loading = false;
          renderOnce();
          startLoop();
        }, undefined, () => {
          status.textContent = usesSharedScene ? 'Árbol anclado al suelo · detrás de Chispa' : 'Árbol cargado · regalos no disponibles';
          initialized = true;
          loading = false;
          renderOnce();
          startLoop();
        });
      }, undefined, error => {
        loading = false;
        const detail = error && error.message ? error.message : String(error || 'Error de carga desconocido');
        status.textContent = 'No se pudo decodificar el GLB: ' + detail.slice(0, 110);
        console.error('NEXO Navidad: falló la carga/decodificación del GLB original.', { error, url: './models/christmas-tree.glb', meshopt: !!MeshoptDecoder, ktx2: !!ktx2Loader });
      });
    } catch (error) {
      loading = false;
      status.textContent = 'No se pudo iniciar la escena 3D';
      if (renderer) renderer.dispose();
      renderer = null;
      console.error('NEXO Navidad: escena aislada no disponible.', error);
    }
  }

  showButton.addEventListener('click', () => setActive(true));
  hideButton.addEventListener('click', () => setActive(false));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopLoop();
    else if (active) { renderOnce(); startLoop(); }
  });

  window.NexoChristmas = {
    show: () => setActive(true),
    hide: () => setActive(false),
    isVisible: () => active,
    getChispaSeat: () => ({
      x: TREE_OFFSET_X + 0.92,
      z: 1.34,
      facingX: TREE_OFFSET_X + 0.02,
      facingZ: 0.12
    })
  };
})();