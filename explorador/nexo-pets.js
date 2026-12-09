import * as THREE from 'three';
import { GLTFLoader } from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/utils/SkeletonUtils.js';

(async () => {
  const hero=document.querySelector('.hero');
  const button=document.getElementById('nexoPetsBtn');
  if(!hero||!button)return;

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
    .nexo-pet-actions button:disabled{opacity:.48;cursor:wait}
    .nexo-pet-actions button{flex:1;border:1px solid #c99a5a;border-radius:9px;padding:10px;background:#4a3521;color:#ffe3b8;font:700 10px ui-monospace,monospace}
    .nexo-pet-actions button.secondary{border-color:#4a7890;background:#10283a;color:#bcecff}
    #nexoPetCanvas{position:absolute;inset:0;width:100%;height:100%;z-index:4;pointer-events:none}
    .hero.pet-active .orbit{opacity:.34}
    @media(max-width:390px){#nexoPetsBtn{padding:7px 6px;font-size:8px}}
  `;
  document.head.appendChild(style);

  let panel=document.getElementById('nexoPetsPanel');
  if(!panel){
    panel=document.createElement('div');
    panel.id='nexoPetsPanel';
    panel.innerHTML=`<div id="nexoPetsCard" role="dialog" aria-modal="true" aria-label="Mascotas de NEXO">
      <h2>COMPAÑEROS · PETS</h2>
      <p>Elegí un compañero para que comparta el espacio con NEXO. Sus movimientos y reacciones suceden en la misma escena.</p>
      <div class="nexo-pet-option"><div class="nexo-pet-icon">🐶</div><div><strong>CHISPA · BEAGLE</strong><small>Beagle · compañero de NEXO</small><small id="nexoPetStatus" aria-live="polite">Preparando sus animaciones originales…</small></div></div>
      <div class="nexo-pet-actions"><button id="nexoPetAdopt" type="button">SUMAR A CHISPA</button><button id="nexoPetClose" class="secondary" type="button">CERRAR</button></div>
      <button id="nexoPetHide" class="secondary" type="button" style="width:100%;margin-top:8px;display:none">OCULTAR MASCOTA</button>
    </div>`;
    document.body.appendChild(panel);
  }

  const adopt=panel.querySelector('#nexoPetAdopt');
  adopt.disabled=true;
  adopt.textContent='CARGANDO ESCENA…';
  const hide=panel.querySelector('#nexoPetHide');
  const status=panel.querySelector('#nexoPetStatus');
  const close=()=>panel.classList.remove('open');
  button.addEventListener('click',()=>{syncPanel();panel.classList.add('open');});
  panel.querySelector('#nexoPetClose').addEventListener('click',close);
  panel.addEventListener('click',e=>{if(e.target===panel)close();});
  let active=true;
  try{active=localStorage.getItem('nexo.pet.chispa')!=='0';}catch(_){}
  function syncPanel(){adopt.textContent=active?'✓ CHISPA ESTÁ CON NEXO':'SUMAR A CHISPA';hide.style.display=active?'block':'none';}
  adopt.addEventListener('click',()=>{
    active=true;try{localStorage.setItem('nexo.pet.chispa','1');}catch(_){}
    pet.visible=true;hero.classList.add('pet-active');syncPanel();close();
    startRenderLoop();
    if(window.NexoMotion)window.NexoMotion.setGaze('front');
  });
  hide.addEventListener('click',()=>{
    active=false;try{localStorage.setItem('nexo.pet.chispa','0');}catch(_){}
    pet.visible=false;hero.classList.remove('pet-active');stopRenderLoop();syncPanel();close();
  });

  // Chispa comparte escena, cámara, renderer y depth buffer con el NEXO original.
  // Los módulos ES se descargan en paralelo: esperar a que NEXO publique su escena.
  let sharedScene=window.NexoScene;
  if(!sharedScene){
    status.textContent='Conectando con la escena de NEXO…';
    const deadline=Date.now()+12000;
    while(!sharedScene&&Date.now()<deadline){
      await new Promise(resolve=>setTimeout(resolve,50));
      sharedScene=window.NexoScene;
    }
  }
  if(!sharedScene){
    status.textContent='La escena 3D de NEXO no respondió. Cerrá y volvé a abrir PETS.';
    adopt.disabled=true;
    return;
  }
  const {scene,camera,renderer,registerPetFrame}=sharedScene;

  // Chispa usa su GLB Beagle original: armature, pesos y clips del propio archivo.
  // No se crean huesos, no se resegmentan mallas y no se modifican vértices.
  // Modelo gratuito de Vinish.dev; licencia CC BY 4.0 (atribución al autor).
  const pet=new THREE.Group();pet.position.set(-1.05,0,.28);pet.scale.setScalar(.66);scene.add(pet);
  pet.visible=active;
  adopt.disabled=false;
  syncPanel();
  if(active)hero.classList.add('pet-active');
  // URL versionada: fuerza la descarga del Beagle nuevo y evita reutilizar respuestas HTTP del cuerpo anterior.
  const petModelUrl='https://nexo-api-core.chazoncba.workers.dev/api/pet-model?v=1.0.157';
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

  // Primera etapa: solo las tres animaciones necesarias para descansar y despertar.
  let restMixer=null,restActions={},currentRestAction=null,restClipsReady=false;
  let petState='loading',routeOrder=[],routeCursor=0;
  const restSourceUrl='https://lowpolycrate.com/api/v1/models/animated-dog-01.glb';
  function boneKey(name){
    return String(name||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  }
  function boneGroup(name){
    const n=boneKey(name);
    const raw=String(name||'').toLowerCase();
    const side=/(left|(^|[_\\-.])l($|[_\\-.]))/.test(raw)?'left':/(right|(^|[_\\-.])r($|[_\\-.]))/.test(raw)?'right':'';
    if(/hip|pelvis/.test(n))return 'hips';
    if(/spine/.test(n))return 'spine';
    if(/chest|thorax/.test(n))return 'chest';
    if(/neck/.test(n))return 'neck';
    if(/head|skull/.test(n))return 'head';
    if(/jaw|mandible/.test(n))return 'jaw';
    if(/ear/.test(n))return side?'ear_'+side:'ear';
    if(/eye/.test(n))return side?'eye_'+side:'eye';
    if(/tail/.test(n))return 'tail';
    const leg=/front|fore/.test(n)?'front':/hind|rear|back/.test(n)?'hind':'';
    const part=/upper|thigh|shoulder/.test(n)?'upper':/lower|shin/.test(n)?'lower':/pastern|foot/.test(n)?'foot':/paw|toe/.test(n)?'toe':'';
    return side&&leg&&part?'leg_'+leg+'_'+side+'_'+part:'';
  }
  function firstSkinnedMesh(root){
    let found=null;
    root.traverse(node=>{if(!found&&node.isSkinnedMesh)found=node;});
    return found;
  }
  function makeBoneMap(targetSkeleton,sourceSkeleton){
    const sourceByGroup=new Map();
    for(const bone of sourceSkeleton.bones){
      const group=boneGroup(bone.name);
      if(group){if(!sourceByGroup.has(group))sourceByGroup.set(group,[]);sourceByGroup.get(group).push(bone);}
    }
    const names={};
    const usedSourceBones=new Set();
    for(const targetBone of targetSkeleton.bones){
      const group=boneGroup(targetBone.name);
      const candidates=sourceByGroup.get(group)||[];
      // Los nombres de cuello difieren entre ambos autores: target Neck1/Neck2
      // corresponde por orden anatómico a source Neck/Neck1, no por igualdad literal.
      const exact=group==='neck'?null:sourceSkeleton.bones.find(b=>b.name===targetBone.name&&!usedSourceBones.has(b.name));
      const sourceBone=exact||candidates.find(b=>!usedSourceBones.has(b.name));
      if(sourceBone){
        names[targetBone.name]=sourceBone.name;
        usedSourceBones.add(sourceBone.name);
      }
    }
    return names;
  }
  function playRestClip(name,fade=.25){
    const next=restActions[name];
    if(!restMixer||!next)return false;
    if(currentAction)currentAction.fadeOut(fade);
    if(currentRestAction&&currentRestAction!==next)currentRestAction.fadeOut(fade);
    next.reset();
    next.setLoop(name==='LieIdle'?THREE.LoopRepeat:THREE.LoopOnce,name==='LieIdle'?Infinity:1);
    next.clampWhenFinished=name!=='LieIdle';
    next.fadeIn(fade).play();
    currentRestAction=next;
    return true;
  }
  function shuffleRoute(){
    routeOrder=route.map((_,index)=>index);
    for(let i=routeOrder.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));
      [routeOrder[i],routeOrder[j]]=[routeOrder[j],routeOrder[i]];
    }
    routeCursor=0;
  }
  function beginRest(){
    petState='lying';
    if(mixer)mixer.stopAllAction();
    currentAction=null;
    if(restMixer)restMixer.stopAllAction();
    currentRestAction=null;
    if(!playRestClip('LieDown')){
      petState='unavailable';
      playNamed('Idle',.2);
      status.textContent='Chispa listo · descanso animado no disponible';
    }
  }
  function beginActivities(){
    petState='active';
    if(restMixer)restMixer.stopAllAction();
    currentRestAction=null;
    shuffleRoute();
    routePhase='walk';
    playNamed('Idle',.15);
    status.textContent='Chispa despierto · explorando';
  }
  function loadRestAnimations(targetModel){
    petLoader.load(restSourceUrl,sourceGltf=>{
      try{
        const sourceSkin=firstSkinnedMesh(sourceGltf.scene);
        const targetSkin=firstSkinnedMesh(targetModel);
        if(!sourceSkin||!targetSkin)throw new Error('No se encontró el esqueleto del Beagle o el de la animación.');
        const names=makeBoneMap(targetSkin.skeleton,sourceSkin.skeleton);
        const sourceHip=sourceSkin.skeleton.bones.find(b=>boneGroup(b.name)==='hips');
        if(!sourceHip||Object.keys(names).length<12)throw new Error('Rig cuadrúpedo incompatible: '+Object.keys(names).length+' huesos vinculados.');
        restMixer=new THREE.AnimationMixer(targetSkin);
        const wanted={liedown:'LieDown',lieidle:'LieIdle',getup:'GetUp'};
        const loaded=[];
        for(const sourceClip of sourceGltf.animations){
          const outputName=wanted[boneKey(sourceClip.name)];
          if(!outputName)continue;
          // retargetClip admite un SkinnedMesh destino y un Skeleton fuente.
          // Se conserva el mapeo explícito de huesos entre los dos rigs cuadrúpedos.
          const clip=SkeletonUtils.retargetClip(targetSkin,sourceSkin.skeleton,sourceClip,{
            names,hip:sourceHip.name,fps:30,useFirstFramePosition:true,
            preserveBoneMatrix:true,preserveBonePositions:true
          });
          if(!clip.tracks.length)continue;
          clip.name=outputName;
          restActions[outputName]=restMixer.clipAction(clip);
          loaded.push(outputName);
        }
        if(!['LieDown','LieIdle','GetUp'].every(name=>loaded.includes(name))){
          throw new Error('Faltan clips requeridos. Detectados: '+loaded.join(', '));
        }
        restClipsReady=true;
        status.textContent='Chispa listo · descanso y despertar preparados';
        console.info('NEXO PET: clips de descanso adaptados', {mappedBones:Object.keys(names).length,clips:loaded});
        restMixer.addEventListener('finished',event=>{
          if(event.action!==currentRestAction)return;
          const finished=event.action.getClip().name;
          currentRestAction=null;
          if(finished==='LieDown'){
            petState='sleeping';
            playRestClip('LieIdle',.25);
            status.textContent='Chispa está descansando · tocá a Chispa para despertarlo';
          }else if(finished==='GetUp'){
            beginActivities();
          }
        });
        beginRest();
      }catch(error){
        petState='unavailable';
        playNamed('Idle',.2);
        status.textContent='Chispa listo · animación de descanso no compatible';
        console.warn('NEXO PET: no se pudo adaptar el primer movimiento de descanso.',error);
      }
    },undefined,error=>{
      petState='unavailable';
      playNamed('Idle',.2);
      status.textContent='Chispa listo · no se pudo cargar la animación de descanso';
      console.warn('NEXO PET: no se pudo descargar el recurso de descanso.',error);
    });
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
    playNamed('Idle',0);
    loadRestAnimations(model);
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
    status.textContent='No se pudo cargar Chispa · '+diagnostic;
  });

  let routePhase='walk',routePauseUntil=0;
  let routeTargetYaw=0,heroVisible=true;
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
  function startRenderLoop(){if(active&&modelReady)pet.visible=true;}
  function stopRenderLoop(){pet.visible=false;}
  function wakeChispa(){
    if(!active||!modelReady||petState!=='sleeping'||!restClipsReady)return;
    petState='waking';
    status.textContent='Chispa se está despertando…';
    playRestClip('GetUp',.25);
  }
  const petRaycaster=new THREE.Raycaster();
  const petPointer=new THREE.Vector2();
  hero.addEventListener('pointerdown',event=>{
    if(!active||!modelReady||petState!=='sleeping')return;
    const rect=renderer.domElement.getBoundingClientRect();
    petPointer.x=((event.clientX-rect.left)/rect.width)*2-1;
    petPointer.y=-((event.clientY-rect.top)/rect.height)*2+1;
    petRaycaster.setFromCamera(petPointer,camera);
    if(modelReady&&pet.children.length&&petRaycaster.intersectObject(pet,true).length){
      event.preventDefault();
      wakeChispa();
    }
  },{passive:false});
  function updatePet(dt,t){
    if(!active||!heroVisible||document.hidden||!modelReady)return;
    if(mixer)mixer.update(dt);
    if(restMixer)restMixer.update(dt);
    if(petState!=='active')return;
    const waypoint=route[routeOrder[routeCursor]];
    if(!waypoint)return;
    if(routePhase==='walk'){
      const dx=waypoint.x-pet.position.x,dz=waypoint.z-pet.position.z;
      const distance=Math.hypot(dx,dz);
      if(distance<.045){
        routePhase='pause';
        routePauseUntil=t+waypoint.pause;
        routeTargetYaw=Math.atan2(-pet.position.x,-pet.position.z);
        playNamed(waypoint.action,.22);
        if(waypoint.action==='Bark')playBarkSound();
      }else{
        const step=Math.min(distance,.20*dt);
        pet.position.x+=(dx/distance)*step;
        pet.position.z+=(dz/distance)*step;
        routeTargetYaw=Math.atan2(dx,dz);
        playNamed('Walk',.18);
      }
    }else if(t>=routePauseUntil){
      routeCursor++;
      if(routeCursor>=routeOrder.length){
        beginRest();
        return;
      }
      routePhase='walk';
    }
    const yawDelta=Math.atan2(Math.sin(routeTargetYaw-pet.rotation.y),Math.cos(routeTargetYaw-pet.rotation.y));
    pet.rotation.y+=yawDelta*(1-Math.exp(-dt*4.5));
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
    wake:wakeChispa,
    getState:()=>petState,
    show:()=>{active=true;pet.visible=true;try{localStorage.setItem('nexo.pet.chispa','1');}catch(_){}hero.classList.add('pet-active');syncPanel();startRenderLoop();},
    hide:()=>{active=false;pet.visible=false;try{localStorage.removeItem('nexo.pet.chispa');}catch(_){}hero.classList.remove('pet-active');syncPanel();stopRenderLoop();},
    muteBarking:()=>setBarkMuted(true),
    enableBarking:()=>setBarkMuted(false),
    isBarkingMuted:()=>barkMuted
  };
  if(active)startRenderLoop();
})();
