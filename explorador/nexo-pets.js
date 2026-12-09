import * as THREE from 'three';
import { GLTFLoader } from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/utils/SkeletonUtils.js';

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

  const adopt=panel.querySelector('#nexoPetAdopt');
  const hide=panel.querySelector('#nexoPetHide');
  const status=panel.querySelector('#nexoPetStatus');
  const close=()=>panel.classList.remove('open');
  button.addEventListener('click',()=>{syncPanel();panel.classList.add('open');});
  panel.querySelector('#nexoPetClose').addEventListener('click',close);
  panel.addEventListener('click',e=>{if(e.target===panel)close();});
  let active=false;
  try{active=localStorage.getItem('nexo.pet.chispa')==='1';}catch(_){}
  function syncPanel(){adopt.textContent=active?'✓ CHISPA ESTÁ CON NEXO':'SUMAR A CHISPA';hide.style.display=active?'block':'none';}
  adopt.addEventListener('click',()=>{
    active=true;try{localStorage.setItem('nexo.pet.chispa','1');}catch(_){}
    pet.visible=true;hero.classList.add('pet-active');syncPanel();close();
    startRenderLoop();
    if(window.NexoMotion)window.NexoMotion.setGaze('front');
  });
  hide.addEventListener('click',()=>{
    active=false;try{localStorage.removeItem('nexo.pet.chispa');}catch(_){}
    pet.visible=false;hero.classList.remove('pet-active');stopRenderLoop();syncPanel();close();
  });

  // Chispa comparte escena, cámara, renderer y depth buffer con el NEXO original.
  const sharedScene=window.NexoScene;
  if(!sharedScene){status.textContent='No se pudo inicializar la escena 3D compartida.';return;}
  const {scene,camera,registerPetFrame}=sharedScene;

  // Chispa usa su GLB Beagle original: armature, pesos y clips del propio archivo.
  // No se crean huesos, no se resegmentan mallas y no se modifican vértices.
  // Modelo gratuito de Vinish.dev; licencia CC BY 4.0 (atribución al autor).
  const pet=new THREE.Group();pet.position.set(-1.05,0,.28);pet.scale.setScalar(.52);scene.add(pet);
  pet.visible=active;
  if(active)hero.classList.add('pet-active');
  // URL versionada: fuerza la descarga del Beagle nuevo y evita reutilizar respuestas HTTP del cuerpo anterior.
  const petModelUrl='https://nexo-api-core.chazoncba.workers.dev/api/pet-model?v=1.0.157';
  const petLoader=new GLTFLoader();
  let mixer=null,actions={},currentAction=null,modelReady=false;
  let retargetMixer=null,currentExtraAction=null,extraActions={},extraRigReady=false;
  let restMode='standing',restUntil=0,nextRest=42+Math.random()*24,nextPlay=27+Math.random()*18,petClockTime=0;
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
  // Capas procedurales aditivas: no sustituyen ni editan los seis clips originales.
  // Solo se activan si el GLB expone huesos con nombres reconocibles.
  let petHeadBone=null,petTailBones=[],petEarBones=[];
  const petRestQuaternions=new Map();
  const petAnimatedBoneNames=new Set();
  const petExtraAnimatedBoneNames=new Set();
  let nextHeadTilt=14,nextSniff=22,headTiltUntil=0,sniffUntil=0;
  function discoverPetBones(root){
    root.traverse(node=>{
      if(!node.isBone)return;
      petRestQuaternions.set(node,node.quaternion.clone());
      const key=String(node.name||'').toLowerCase().replace(/[^a-z0-9]/g,'');
      if(!petHeadBone&&/(head|skull)/.test(key))petHeadBone=node;
      if(/tail/.test(key))petTailBones.push(node);
      if(/ear/.test(key))petEarBones.push(node);
    });
    console.info('NEXO PET: capas procedurales disponibles',{
      head:petHeadBone?.name||null,
      tail:petTailBones.map(b=>b.name),
      ears:petEarBones.map(b=>b.name)
    });
  }
  const petAxisX=new THREE.Vector3(1,0,0);
  const petAxisY=new THREE.Vector3(0,1,0);
  const petAxisZ=new THREE.Vector3(0,0,1);
  function collectAnimatedBoneTracks(clips){
    petAnimatedBoneNames.clear();
    for(const clip of clips||[])for(const track of clip.tracks||[]){
      const match=String(track.name||'').match(/\.bones\[([^\]]+)\]\.(?:quaternion|position|scale)$/);
      if(match)petAnimatedBoneNames.add(match[1]);
    }
  }
  function applyBoneOffset(bone,offset){
    const rest=petRestQuaternions.get(bone);
    if(!rest)return;
    const animatedByExtra=!!currentExtraAction&&petExtraAnimatedBoneNames.has(bone.name);
    const baseline=(animatedByExtra||petAnimatedBoneNames.has(bone.name))?bone.quaternion.clone():rest;
    bone.quaternion.copy(baseline).multiply(offset);
  }
  function applyPetProceduralPose(t){
    if(!mixer)return;
    if(t>=nextHeadTilt){headTiltUntil=t+1.25;nextHeadTilt=t+17+Math.random()*13;}
    if(t>=nextSniff){sniffUntil=t+1.65;nextSniff=t+24+Math.random()*18;}
    const tilt= t<headTiltUntil ? Math.sin(((headTiltUntil-t)/1.25)*Math.PI)*.16 : 0;
    const sniff= t<sniffUntil ? Math.sin(((sniffUntil-t)/1.65)*Math.PI*3)*.105 : 0;
    if(petHeadBone&&(tilt||sniff)){
      const q=new THREE.Quaternion().setFromAxisAngle(petAxisZ,tilt)
        .multiply(new THREE.Quaternion().setFromAxisAngle(petAxisX,sniff));
      applyBoneOffset(petHeadBone,q);
    }
    const wag=(routePhase==='walk'?.23:.105)*Math.sin(t*6.4);
    for(const bone of petTailBones){
      applyBoneOffset(bone,new THREE.Quaternion().setFromAxisAngle(petAxisZ,wag));
    }
    const earSwing=.035*Math.sin(t*3.1);
    for(const bone of petEarBones){
      applyBoneOffset(bone,new THREE.Quaternion().setFromAxisAngle(petAxisX,earSwing));
    }
  }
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

  function boneGroup(name){
    const raw=String(name||'').toLowerCase();
    const compact=raw.replace(/[^a-z0-9]/g,'');
    const tokens=raw.split(/[^a-z0-9]+/).filter(Boolean);
    const has=(v)=>tokens.includes(v)||compact.includes(v);
    if(/hip|pelvis/.test(compact))return 'hips';
    if(/spine/.test(compact))return 'spine';
    if(/chest|thorax/.test(compact))return 'chest';
    if(/neck/.test(compact))return 'neck';
    if(/head|skull/.test(compact))return 'head';
    if(/jaw|mandible/.test(compact))return 'jaw';
    if(/ear/.test(compact))return /left|earl|_l/.test(raw)?'ear_left':/right|earr|_r/.test(raw)?'ear_right':'ear';
    if(/tail/.test(compact))return 'tail';
    const leftCode=tokens.includes('fl')||tokens.includes('bl')||compact.includes('frontleft')||compact.includes('hindleft');
    const rightCode=tokens.includes('fr')||tokens.includes('br')||compact.includes('frontright')||compact.includes('hindright');
    const side=tokens.includes('left')||compact.includes('left')||tokens.includes('l')||leftCode||/(^|[^a-z])l([^a-z]|$)/.test(raw)?'left':tokens.includes('right')||compact.includes('right')||tokens.includes('r')||rightCode||/(^|[^a-z])r([^a-z]|$)/.test(raw)?'right':'';
    const front=tokens.includes('front')||tokens.includes('fore')||compact.includes('front')||tokens.includes('fl')||tokens.includes('fr')?'front':tokens.includes('hind')||tokens.includes('rear')||tokens.includes('back')||tokens.includes('hl')||tokens.includes('hr')?'hind':'';
    const segment=/upper|thigh|shoulder/.test(compact)?'upper':/lower|shin|forearm/.test(compact)?'lower':/pastern|ankle|hock/.test(compact)?'pastern':/paw|foot|toe/.test(compact)?'paw':'';
    if(front&&side&&segment)return `leg_${front}_${side}_${segment}`;
    return '';
  }
  function findSkinnedMesh(root){let found=null;root.traverse(node=>{if(!found&&node.isSkinnedMesh)found=node;});return found;}
  function buildRetargetNames(targetSkeleton,sourceSkeleton){
    const sourceGroups=new Map(),targetGroups=new Map();
    for(const bone of sourceSkeleton.bones){const key=boneGroup(bone.name);if(key){if(!sourceGroups.has(key))sourceGroups.set(key,[]);sourceGroups.get(key).push(bone);}}
    for(const bone of targetSkeleton.bones){const key=boneGroup(bone.name);if(key){if(!targetGroups.has(key))targetGroups.set(key,[]);targetGroups.get(key).push(bone);}}
    const names={};
    for(const [key,targetBones] of targetGroups){
      const sourceBones=sourceGroups.get(key)||[];
      targetBones.forEach((targetBone,index)=>{
        const exact=sourceSkeleton.bones.find(b=>b.name===targetBone.name);
        const sourceBone=exact||sourceBones[index];
        if(sourceBone)names[targetBone.name]=sourceBone.name;
      });
    }
    return names;
  }
  function playExtraClip(name,fade=.24){
    const next=extraActions[name];
    if(!retargetMixer||!next)return false;
    if(currentAction)currentAction.fadeOut(fade);
    if(currentExtraAction&&currentExtraAction!==next)currentExtraAction.fadeOut(fade);
    next.reset();
    if(name==='LieIdle')next.setLoop(THREE.LoopRepeat,Infinity);
    else next.setLoop(THREE.LoopOnce,1);
    next.clampWhenFinished=name!=='LieIdle';
    next.fadeIn(fade).play();
    currentExtraAction=next;
    return true;
  }
  function loadRetargetedPetClips(targetModel){
    const sourceUrl='https://lowpolycrate.com/api/v1/models/animated-dog-01.glb';
    petLoader.load(sourceUrl,sourceGltf=>{
      try{
        const sourceSkin=findSkinnedMesh(sourceGltf.scene);
        const targetSkin=findSkinnedMesh(targetModel);
        if(!sourceSkin||!targetSkin)throw new Error('No se encontró el esqueleto de origen o destino.');
        const names=buildRetargetNames(targetSkin.skeleton,sourceSkin.skeleton);
        const sourceHip=sourceSkin.skeleton.bones.find(b=>boneGroup(b.name)==='hips')||sourceSkin.skeleton.bones.find(b=>/root|pelvis|hip/i.test(b.name))||sourceSkin.skeleton.bones[0];
        const targetHip=targetSkin.skeleton.bones.find(b=>boneGroup(b.name)==='hips')||targetSkin.skeleton.bones.find(b=>/root|pelvis|hip/i.test(b.name))||targetSkin.skeleton.bones[0];
        if(!sourceHip||!targetHip||Object.keys(names).length<12)throw new Error('Los esqueletos no tienen suficientes articulaciones compatibles ('+Object.keys(names).length+').');
        const targetHipRest=targetHip.position.clone();
        retargetMixer=new THREE.AnimationMixer(targetSkin);
        const wanted={liedown:'LieDown',lieidle:'LieIdle',getup:'GetUp',jump:'Jump',eat:'Eat'};
        const loaded=[];
        for(const sourceClip of sourceGltf.animations){
          const key=String(sourceClip.name||'').toLowerCase().replace(/[^a-z0-9]/g,'');
          const outputName=wanted[key];
          if(!outputName)continue;
          const converted=SkeletonUtils.retargetClip(targetSkin,sourceSkin.skeleton,sourceClip,{
            names,hip:sourceHip.name,fps:30,useFirstFramePosition:true,
            preserveBoneMatrix:true,preserveBonePositions:true
          });
          if(!converted.tracks.length)continue;
          converted.name=outputName;
          for(const track of converted.tracks){
            const boneMatch=String(track.name||'').match(/\.bones\[([^\]]+)\]\.(?:quaternion|position|scale)$/);
            if(boneMatch)petExtraAnimatedBoneNames.add(boneMatch[1]);
          }
          const hipTrack=converted.tracks.find(track=>track.name===`.bones[${targetHip.name}].position`);
          if(hipTrack&&hipTrack.values){
            const ratio=.51/.76;
            for(let i=0;i<hipTrack.values.length;i+=3){
              hipTrack.values[i]=targetHipRest.x+hipTrack.values[i]*ratio;
              hipTrack.values[i+1]=targetHipRest.y+hipTrack.values[i+1]*ratio;
              hipTrack.values[i+2]=targetHipRest.z+hipTrack.values[i+2]*ratio;
            }
          }
          extraActions[outputName]=retargetMixer.clipAction(converted);
          loaded.push(outputName);
        }
        if(!loaded.includes('LieDown')||!loaded.includes('LieIdle')||!loaded.includes('GetUp'))throw new Error('El paquete no devolvió LieDown, LieIdle y GetUp. Detectadas: '+loaded.join(', '));
        extraRigReady=true;
        status.textContent='Chispa listo · 6 originales + '+loaded.join(', ');
        console.info('NEXO PET: clips externos adaptados al esqueleto original de Chispa',{
          targetBones:targetSkin.skeleton.bones.map(b=>b.name),
          sourceBones:sourceSkin.skeleton.bones.map(b=>b.name),
          mappedBones:Object.keys(names).length,clips:loaded
        });
        retargetMixer.addEventListener('finished',event=>{
          if(event.action!==currentExtraAction)return;
          const finishedName=event.action.getClip().name;
          currentExtraAction=null;
          if(finishedName==='LieDown'&&extraActions.LieIdle){
            restMode='lying';playExtraClip('LieIdle',.3);restUntil=petClockTime+15+Math.random()*18;
          }else if(finishedName==='GetUp'){
            restMode='standing';playNamed('Idle',.3);nextRest=petClockTime+45+Math.random()*35;
          }else playNamed('Idle',.25);
        });
      }catch(error){
        extraRigReady=false;
        console.warn('NEXO PET: no se pudieron adaptar clips adicionales; se conservan los seis originales.',error);
        status.textContent='Chispa listo · 6 originales (adaptación extra pendiente)';
      }
    },undefined,error=>{
      console.warn('NEXO PET: no se pudo descargar el paquete adicional de animaciones.',error);
      status.textContent='Chispa listo · 6 originales (sin clips extra por conexión)';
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
    discoverPetBones(model);
    mixer=new THREE.AnimationMixer(model);
    collectAnimatedBoneTracks(gltf.animations);
    for(const clip of gltf.animations){
      clipsByName[clip.name]=mixer.clipAction(clip);
    }
    const required=['Idle','Walk','Trot','Run','Sit','Bark'];
    const missing=required.filter(name=>!findClip(name));
    if(missing.length){
      status.textContent='Chispa cargó, pero faltan clips: '+missing.join(', ');
      console.error('NEXO PET: faltan animaciones esperadas',missing,Object.keys(clipsByName));
    }else{
      const extraGestures=[];
      if(petTailBones.length)extraGestures.push('cola');
      if(petHeadBone)extraGestures.push('cabeza');
      if(petEarBones.length)extraGestures.push('orejas');
      status.textContent='Chispa listo · 6 animaciones originales'+(extraGestures.length?' + gestos automáticos: '+extraGestures.join(', '):'');
      console.info('NEXO PET: Beagle GLB cargado con clips originales y gestos compatibles',{
        clips:Object.keys(clipsByName),extraGestures
      });
    }
    modelReady=true;
    playNamed('Idle',0);
    loadRetargetedPetClips(model);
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
  function startRenderLoop(){if(active&&modelReady)pet.visible=true;}
  function stopRenderLoop(){pet.visible=false;}
  function updatePet(dt,t){
    if(!active||!heroVisible||document.hidden||!modelReady)return;
    petClockTime=t;
    if(restMode==='lying'&&t>=restUntil){
      if(playExtraClip('GetUp'))restMode='getting_up';
      else{restMode='standing';playNamed('Idle',.25);}
    }
    if(restMode!=='standing'||(currentExtraAction&&currentExtraAction.getClip().name!=='LieIdle')){
      if(mixer)mixer.update(dt);
      if(retargetMixer)retargetMixer.update(dt);
      applyPetProceduralPose(t);
      return;
    }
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
    if(routePhase==='pause'&&extraRigReady&&t>=nextRest){
      if(playExtraClip('LieDown'))restMode='lying_down';
      nextRest=t+75+Math.random()*45;
    }else if(routePhase==='pause'&&extraRigReady&&t>=nextPlay){
      const choice=Math.random()<.5?'Jump':'Eat';
      if(playExtraClip(choice))nextPlay=t+55+Math.random()*35;
    }
    if(mixer)mixer.update(dt);
    if(retargetMixer)retargetMixer.update(dt);
    // Gestos aditivos parten de la pose del clip o de la pose base: no acumulan giros.
    applyPetProceduralPose(t);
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
    show:()=>{active=true;pet.visible=true;try{localStorage.setItem('nexo.pet.chispa','1');}catch(_){}hero.classList.add('pet-active');syncPanel();startRenderLoop();},
    hide:()=>{active=false;pet.visible=false;try{localStorage.removeItem('nexo.pet.chispa');}catch(_){}hero.classList.remove('pet-active');syncPanel();stopRenderLoop();},
    muteBarking:()=>setBarkMuted(true),
    enableBarking:()=>setBarkMuted(false),
    isBarkingMuted:()=>barkMuted
  };
  if(active)startRenderLoop();
})();
