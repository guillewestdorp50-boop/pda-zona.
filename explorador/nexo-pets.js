// Publicación PETS Chispa NEXO 1.0.235: renderizador autónomo aislado.
import * as THREE from 'three';
import { GLTFLoader } from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/loaders/GLTFLoader.js';

(() => {
  const hero=document.querySelector('.hero');
  const headerActions=document.querySelector('header>div:last-child');
  if(!hero||!headerActions||window.NexoPet)return;

  const style=document.createElement('style');
  style.textContent=`
    #nexoPetsBtn{border:1px solid #e8bd7b99;border-radius:9px;background:#332719;color:#ffe0ad;padding:7px 9px;font:700 9px ui-monospace,monospace;letter-spacing:.7px}
    #nexoPetsPanel{position:fixed;z-index:90;inset:0;display:none;align-items:center;justify-content:center;padding:20px;background:#020711ed}
    #nexoPetsPanel.open{display:flex}
    #nexoPetsCard{width:min(100%,390px);border:1px solid #d6a96c99;border-radius:18px;padding:18px;background:linear-gradient(145deg,#30251a,#091a2a 75%);box-shadow:0 0 35px #d89a4433}
    #nexoPetsCard h2{margin:0 0 5px;color:#ffe0ad;font:700 14px ui-monospace,monospace;letter-spacing:2px}
    #nexoPetsCard p{margin:7px 0 14px;color:#a9c4d2;font:12px system-ui;line-height:1.5}
    .nexo-pet-option{display:flex;align-items:center;gap:13px;padding:12px;border:1px solid #c99a5a88;border-radius:13px;background:#101f2b}
    .nexo-pet-icon{display:grid;place-items:center;width:58px;height:58px;border-radius:14px;background:linear-gradient(145deg,#62472b,#263b4a);font-size:34px}
    .nexo-pet-option strong{display:block;color:#fff0d4;font:700 12px ui-monospace,monospace}
    .nexo-pet-option small{display:block;color:#9db8c8;font:10px system-ui;margin-top:4px}
    .nexo-pet-actions{display:flex;gap:8px;margin-top:14px}
    .nexo-pet-actions button{flex:1;border:1px solid #c99a5a;border-radius:9px;padding:10px;background:#4a3521;color:#ffe3b8;font:700 10px ui-monospace,monospace}
    .nexo-pet-actions button.secondary{border-color:#4a7890;background:#10283a;color:#bcecff}
    #nexoPetCanvas{position:absolute;inset:0;width:100%;height:100%;z-index:4;pointer-events:none}
    #nexoPetFallback{position:absolute;z-index:8;left:50%;bottom:14px;transform:translateX(-50%);display:none;align-items:center;gap:10px;padding:8px 14px;border:1px solid #d6a96caa;border-radius:18px;background:#101f2bef;box-shadow:0 0 24px #d89a4444;color:#ffe3b8;font:700 10px ui-monospace,monospace;white-space:nowrap;pointer-events:none}
    #nexoPetFallback.visible{display:flex}
    #nexoPetFallback .dog{font-size:clamp(56px,17vw,82px);line-height:1;filter:drop-shadow(0 0 10px #d89a4477)}
    #nexoPetFallback small{display:block;margin-top:4px;color:#a9c4d2;font:10px system-ui}
    .hero.pet-active .orbit{opacity:.34}
    @media(max-width:390px){#nexoPetsBtn{padding:7px 6px;font-size:8px}}
  `;
  document.head.appendChild(style);

  const button=document.createElement('button');
  button.id='nexoPetsBtn';button.type='button';button.textContent='🐾 PETS';
  const updateButton=document.getElementById('updateBtn');
  headerActions.insertBefore(button,updateButton||null);

  const panel=document.createElement('div');
  panel.id='nexoPetsPanel';
  panel.innerHTML=`<div id="nexoPetsCard" role="dialog" aria-modal="true" aria-label="Mascotas de NEXO">
    <h2>COMPAÑEROS · PETS</h2>
    <p>Elegí un compañero para que comparta el espacio con NEXO. Sus movimientos y reacciones suceden en la misma escena.</p>
    <div class="nexo-pet-option"><div class="nexo-pet-icon">🐶</div><div><strong>CHISPA · BEAGLE</strong><small>Beagle · compañero de NEXO</small><small id="nexoPetStatus" aria-live="polite">Preparando sus animaciones originales…</small></div></div>
    <div class="nexo-pet-actions"><button id="nexoPetAdopt" type="button">SUMAR A CHISPA</button><button id="nexoPetClose" class="secondary" type="button">CERRAR</button></div>
    <button id="nexoPetHide" class="secondary" type="button" style="width:100%;margin-top:8px;display:none">OCULTAR MASCOTA</button>
  </div>`;
  document.body.appendChild(panel);

  const petFallback=document.createElement('div');
  petFallback.id='nexoPetFallback';
  petFallback.innerHTML='<span class="dog" aria-hidden="true">🐶</span><span>CHISPA<small>BEAGLE · COMPAÑERA</small></span>';
  hero.appendChild(petFallback);

  const adopt=panel.querySelector('#nexoPetAdopt');
  const hide=panel.querySelector('#nexoPetHide');
  const status=panel.querySelector('#nexoPetStatus');
  const close=()=>panel.classList.remove('open');
  button.addEventListener('click',()=>{syncPanel();panel.classList.add('open');});
  panel.querySelector('#nexoPetClose').addEventListener('click',close);
  panel.addEventListener('click',e=>{if(e.target===panel)close();});
  let active=false;
  let pet=null;
  try{active=localStorage.getItem('nexo.pet.chispa')==='1';}catch(_){}
  function syncPanel(){adopt.textContent=active?'✓ CHISPA ESTÁ CON NEXO':'SUMAR A CHISPA';hide.style.display=active?'block':'none';}
  adopt.addEventListener('click',()=>{
    active=true;try{localStorage.setItem('nexo.pet.chispa','1');}catch(_){}
    if(pet)pet.visible=true;petFallback.classList.add('visible');hero.classList.add('pet-active');syncPanel();close();
    startRenderLoop();
    if(window.NexoMotion)window.NexoMotion.setGaze('front');
  });
  hide.addEventListener('click',()=>{
    active=false;try{localStorage.removeItem('nexo.pet.chispa');}catch(_){}
    if(pet)pet.visible=false;petFallback.classList.remove('visible');hero.classList.remove('pet-active');stopRenderLoop();syncPanel();close();
  });

  // Chispa comparte escena, cámara, renderer y depth buffer con el NEXO original.
  const sharedScene=window.NexoScene;
  let scene,camera,registerPetFrame;
  let standaloneRenderer=null,standaloneFrame=0,standaloneUpdatePet=null;
  const standaloneClock=new THREE.Clock();
  if(sharedScene){
    ({scene,camera,registerPetFrame}=sharedScene);
  }else{
    // Fallback aislado de PETS: no depende de que NEXO exponga una escena compartida.
    // Mantiene intactos el avatar, el chat y el renderizado original de NEXO.
    try{
      scene=new THREE.Scene();
      camera=new THREE.PerspectiveCamera(34,1,.01,100);
      camera.position.set(0,1.12,5.25);
      standaloneRenderer=new THREE.WebGLRenderer({
        alpha:true,
        antialias:false,
        powerPreference:'low-power',
        failIfMajorPerformanceCaveat:false
      });
      standaloneRenderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));
      standaloneRenderer.setClearColor(0x000000,0);
      standaloneRenderer.domElement.id='nexoPetCanvas';
      hero.insertBefore(standaloneRenderer.domElement,hero.querySelector('.hud'));
      scene.add(new THREE.HemisphereLight(0xffffff,0x55402d,2.1));
      const key=new THREE.DirectionalLight(0xffedda,2.2);
      key.position.set(3,5,5);
      scene.add(key);
      const fill=new THREE.DirectionalLight(0x8bdcff,1.1);
      fill.position.set(-4,2,2);
      scene.add(fill);
      const resizePetScene=()=>{
        const rect=hero.getBoundingClientRect();
        const width=Math.max(1,rect.width),height=Math.max(1,rect.height);
        standaloneRenderer.setSize(width,height,false);
        camera.aspect=width/height;
        camera.updateProjectionMatrix();
      };
      resizePetScene();
      if('ResizeObserver' in window){
        const petResizeObserver=new ResizeObserver(resizePetScene);
        petResizeObserver.observe(hero);
      }else{
        window.addEventListener('resize',resizePetScene,{passive:true});
      }
      registerPetFrame=fn=>{standaloneUpdatePet=fn;};
    }catch(error){
      status.textContent='Chispa visible en modo seguro · 3D no disponible.';
      if(active)petFallback.classList.add('visible');
      console.error('NEXO PET: no se pudo iniciar el renderizador aislado; se muestra el respaldo visual.',error);
      return;
    }
  }

  // Chispa usa su GLB Beagle original: armature, pesos y clips del propio archivo.
  // No se crean huesos, no se resegmentan mallas y no se modifican vértices.
  // Modelo gratuito de Vinish.dev; licencia CC BY 4.0 (atribución al autor).
  pet=new THREE.Group();pet.position.set(-1.05,0,.28);pet.scale.setScalar(.66);scene.add(pet);
  pet.visible=active;
  if(active){hero.classList.add('pet-active');petFallback.classList.add('visible');}
  // URL versionada: fuerza la descarga del Beagle nuevo y evita reutilizar respuestas HTTP del cuerpo anterior.
  const petModelUrl='https://nexo-api-core.guillewestdorp50.workers.dev/api/pet-model?v=1.0.157';
  const petLoader=new GLTFLoader();
  let mixer=null,actions={},currentAction=null,modelReady=false;
  // Ladrido breve CC0, sincronizado exclusivamente con el clip Bark.
  const barkAudio=new Audio('https://sfxmint.com/dl/animal-dog-bark-04.mp3');
  barkAudio.preload='auto';
  barkAudio.volume=0.58;
  let barkMuted=false;
  try{barkMuted=localStorage.getItem('nexo.pet.chispa.barkMuted')==='1';}catch(_){}
  function setBarkMuted(muted){
    barkMuted=!!muted;
    try{if(barkMuted)localStorage.setItem('nexo.pet.chispa.barkMuted','1');else localStorage.removeItem('nexo.pet.chispa.barkMuted');}catch(_){}
    if(barkMuted){try{barkAudio.pause();barkAudio.currentTime=0;}catch(_){}}
  }
  function playBarkSound(){
    if(!active||!modelReady||barkMuted)return;
    try{
      barkAudio.currentTime=0;
      const playback=barkAudio.play();
      if(playback&&typeof playback.catch==='function')playback.catch(error=>console.warn('NEXO PET: el audio de ladrido fue bloqueado por el entorno.',error));
    }catch(error){console.warn('NEXO PET: no se pudo iniciar el ladrido.',error);}
  }
  const clock=new THREE.Clock();
  const clipsByName={};
  function playClip(name,fade=.22){
    if(!mixer||!clipsByName[name])return;
    const next=clipsByName[name];
    if(currentAction===next&&next.isRunning())return;
    next.reset().fadeIn(fade).play();
    if(currentAction&&currentAction!==next)currentAction.fadeOut(fade);
    currentAction=next;
  }
  function findClip(name){
    const key=name.toLowerCase();
    return Object.keys(clipsByName).find(k=>k.toLowerCase()===key);
  }
  function playNamed(name,fade){
    const key=findClip(name);
    if(key)playClip(key,fade);
  }

  petLoader.load(petModelUrl,gltf=>{
    const model=gltf.scene;
    const bounds=new THREE.Box3().setFromObject(model);
    const center=bounds.getCenter(new THREE.Vector3());
    const height=bounds.max.y-bounds.min.y;
    const modelScale=height>0?0.58/height:1;
    model.scale.setScalar(modelScale);
    model.position.set(-center.x*modelScale,-bounds.min.y*modelScale-0.012,-center.z*modelScale);
    model.rotation.set(0,0,0);
    model.traverse(node=>{
      if(node.isMesh){node.frustumCulled=false;node.castShadow=false;node.receiveShadow=false;}
    });
    pet.add(model);
    mixer=new THREE.AnimationMixer(model);
    for(const clip of gltf.animations){
      clipsByName[clip.name]=mixer.clipAction(clip);
    }
    const required=['Idle','Walk','Trot','Run','Sit','Bark'];
    const missing=required.filter(name=>!findClip(name));
    if(missing.length){
      status.textContent='Chispa cargó, pero faltan clips: '+missing.join(', ');
      console.error('NEXO PET: faltan animaciones esperadas',missing,Object.keys(clipsByName));
    }else{
      status.textContent='Chispa listo · 6 animaciones originales y esqueleto activo';
      console.info('NEXO PET: Beagle GLB cargado con armature y clips originales',Object.keys(clipsByName));
    }
    modelReady=true;
    petFallback.classList.remove('visible');
    playNamed('Idle',0);
    if(active)startRenderLoop();
  },progress=>{
    if(progress&&progress.total>0){
      const percent=Math.round(progress.loaded/progress.total*100);
      status.textContent='Descargando modelo original… '+percent+'%';
    }else if(progress&&progress.loaded>0){
      status.textContent='Recibiendo modelo original… '+Math.round(progress.loaded/1024)+' KB';
    }
  },error=>{
    const target=error&&error.target?error.target:null;
    const details=[];
    if(target&&Number.isFinite(target.status)&&target.status)details.push('HTTP '+target.status);
    if(target&&target.responseURL)details.push('URL '+target.responseURL.split('?')[0]);
    if(error&&error.name&&error.name!=='ProgressEvent')details.push(error.name);
    if(error&&error.message)details.push(error.message);
    if(!details.length&&error&&error.type)details.push('Evento '+error.type);
    details.push(navigator.onLine?'red: conectada':'red: sin conexión');
    const diagnostic=details.join(' · ').slice(0,220);
    console.error('NEXO PET: fallo real al cargar GLB de Chispa.',{
      diagnostic,error,
      userAgent:navigator.userAgent,
      pageOrigin:location.origin,
      modelUrl:petModelUrl
    });
    pet.visible=false;
    if(active)petFallback.classList.add('visible');
    status.textContent='Chispa visible en modo seguro · modelo 3D no disponible ('+diagnostic+')';
  });

  let nextInteraction=8+Math.random()*5;
  let routeIndex=0,routePhase='walk',routePauseUntil=0;
  let routeTargetYaw=0,heroVisible=true;
  // Ruta alrededor de NEXO: z positivo pasa delante y z negativo por detrás.
  const route=[
    {x:-1.00,z:.28,pause:1.4,action:'Idle'},
    {x:-.72,z:1.02,pause:1.1,action:'Bark'},
    {x:-.22,z:1.10,pause:1.0,action:'Idle'},
    {x:.55,z:1.02,pause:1.2,action:'Idle'},
    {x:1.02,z:.25,pause:1.4,action:'Idle'},
    {x:.78,z:-.42,pause:1.2,action:'Sit'},
    {x:.22,z:-.58,pause:1.0,action:'Idle'},
    {x:-.55,z:-.48,pause:1.3,action:'Idle'}
  ];
  function startRenderLoop(){
    if(active&&modelReady)pet.visible=true;
    if(!standaloneRenderer||standaloneFrame||!active||!modelReady||document.hidden)return;
    standaloneClock.start();
    const frame=()=>{
      standaloneFrame=0;
      if(!active||!modelReady||document.hidden)return;
      const dt=Math.min(.05,standaloneClock.getDelta());
      const t=standaloneClock.elapsedTime;
      if(standaloneUpdatePet)standaloneUpdatePet(dt,t);
      standaloneRenderer.render(scene,camera);
      standaloneFrame=requestAnimationFrame(frame);
    };
    standaloneFrame=requestAnimationFrame(frame);
  }
  function stopRenderLoop(){
    if(standaloneRenderer&&standaloneFrame){
      cancelAnimationFrame(standaloneFrame);
      standaloneFrame=0;
    }
    pet.visible=false;
  }
  function updatePet(dt,t){
    if(!active||!heroVisible||document.hidden||!modelReady)return;
    const waypoint=route[routeIndex];
    if(routePhase==='walk'){
      const dx=waypoint.x-pet.position.x,dz=waypoint.z-pet.position.z;
      const distance=Math.hypot(dx,dz);
      if(distance<.045){
        routePhase='pause';routePauseUntil=t+waypoint.pause;
        routeTargetYaw=Math.atan2(-pet.position.x,-pet.position.z);
        playNamed(waypoint.action,.25);
        if(waypoint.action==='Bark')playBarkSound();
      }else{
        const speed=waypoint.action==='Run'?.34:.20;
        const step=Math.min(distance,speed*dt);
        pet.position.x+=(dx/distance)*step;
        pet.position.z+=(dz/distance)*step;
        routeTargetYaw=Math.atan2(dx,dz);
        playNamed('Walk',.18);
      }
    }else if(t>=routePauseUntil){
      routeIndex=(routeIndex+1)%route.length;
      routePhase='walk';
    }
    const yawDelta=Math.atan2(Math.sin(routeTargetYaw-pet.rotation.y),Math.cos(routeTargetYaw-pet.rotation.y));
    pet.rotation.y+=yawDelta*(1-Math.exp(-dt*4.5));
    if(mixer)mixer.update(dt);
    if(t>=nextInteraction){
      if(routePhase==='walk'&&Math.random()<.35)playNamed(Math.random()<.5?'Trot':'Run',.2);
      nextInteraction=t+10+Math.random()*8;
    }
  }
  registerPetFrame(updatePet);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopRenderLoop();else startRenderLoop();});
  if('IntersectionObserver' in window){
    const visibilityObserver=new IntersectionObserver(entries=>{
      heroVisible=!!entries[0]?.isIntersecting;
      if(heroVisible)startRenderLoop();else stopRenderLoop();
    });
    visibilityObserver.observe(hero);
  }
  window.NexoPet={
    show:()=>{active=true;if(pet)pet.visible=true;petFallback.classList.add('visible');try{localStorage.setItem('nexo.pet.chispa','1');}catch(_){}hero.classList.add('pet-active');syncPanel();startRenderLoop();},
    hide:()=>{active=false;if(pet)pet.visible=false;petFallback.classList.remove('visible');try{localStorage.removeItem('nexo.pet.chispa');}catch(_){}hero.classList.remove('pet-active');syncPanel();stopRenderLoop();},
    muteBarking:()=>setBarkMuted(true),
    enableBarking:()=>setBarkMuted(false),
    isBarkingMuted:()=>barkMuted
  };
  if(active)startRenderLoop();
})();
