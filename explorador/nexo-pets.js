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
    <div class="nexo-pet-option"><div class="nexo-pet-icon">🐶</div><div><strong>CHISPA · CAVALIER</strong><small>Cavalier King Charles Spaniel · compañero de NEXO</small><small id="nexoPetStatus" aria-live="polite"></small></div></div>
    <div class="nexo-pet-actions"><button id="nexoPetAdopt" type="button">SUMAR A CHISPA</button><button id="nexoPetClose" class="secondary" type="button">CERRAR</button></div>
    <button id="nexoPetHide" class="secondary" type="button" style="width:100%;margin-top:8px;display:none">OCULTAR MASCOTA</button>
  </div>`;
  document.body.appendChild(panel);

  const adopt=panel.querySelector('#nexoPetAdopt');
  const hide=panel.querySelector('#nexoPetHide');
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

  const renderer=new THREE.WebGLRenderer({alpha:true,antialias:true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000,0);
  renderer.domElement.id='nexoPetCanvas';
  hero.insertBefore(renderer.domElement,hero.querySelector('.hud'));

  const scene=new THREE.Scene();
  const camera=new THREE.PerspectiveCamera(34,1,.01,100);
  camera.position.set(0,1.12,5.25);
  scene.add(new THREE.HemisphereLight(0xffffff,0x55402d,2.1));
  const key=new THREE.DirectionalLight(0xffedda,2.2);key.position.set(3,5,5);scene.add(key);
  const fill=new THREE.DirectionalLight(0x8bdcff,1.1);fill.position.set(-4,2,2);scene.add(fill);

  // Chispa es el Cavalier King Charles Spaniel cargado desde el GLB.
  // No se crea ningún perro geométrico de respaldo: si el GLB falla, no aparece otro modelo.
  const pet=new THREE.Group();pet.position.set(-1.05,0,.12);pet.scale.setScalar(.66);scene.add(pet);
  pet.visible=active;
  if(active)hero.classList.add('pet-active');

  // Modelo elegido por el operador: Cavalier King Charles Spaniel (CC0).
  // El original es una malla estática; se conserva una escala pequeña junto a NEXO.
  const petBaseScale=.66;
  const petModelUrl='https://cdn.mint.gg/owned-artifacts/2a62aa9adbcdcc2867663395569e55fcf1eb8b559652ddf809ccc5be38b829b1';
  const petLoader=new GLTFLoader();
  // Rig procedural: crea cuatro cadenas óseas y asigna pesos a los vértices
  // de las patas del GLB, aunque el archivo original no traiga armature.
  function addProceduralLegRig(model, bounds){
    const size=bounds.getSize(new THREE.Vector3());
    const center=bounds.getCenter(new THREE.Vector3());
    const longAxis=size.x>=size.z?'x':'z';
    const length=longAxis==='x'?size.x:size.z;
    const width=longAxis==='x'?size.z:size.x;
    const height=size.y;
    const bones=[];
    const legs=[];
    const rootBone=new THREE.Bone();rootBone.name='Chispa_rig_root';model.add(rootBone);bones.push(rootBone);
    model.updateMatrixWorld(true);
    const sources=[];
    model.traverse(mesh=>{
      if(mesh.isMesh&&mesh.geometry&&mesh.geometry.attributes.position)sources.push(mesh);
    });
    const inverseModel=new THREE.Matrix4().copy(model.matrixWorld).invert();
    const prepared=sources.map(mesh=>{
      const geometry=mesh.geometry.clone();
      if(mesh.isSkinnedMesh&&mesh.skeleton){
        const sourcePosition=mesh.geometry.attributes.position;
        const bakedPosition=geometry.attributes.position;
        const vertex=new THREE.Vector3();
        for(let i=0;i<sourcePosition.count;i++){
          vertex.fromBufferAttribute(sourcePosition,i);
          mesh.applyBoneTransform(i,vertex);
          bakedPosition.setXYZ(i,vertex.x,vertex.y,vertex.z);
        }
        bakedPosition.needsUpdate=true;
        geometry.deleteAttribute('skinIndex');
        geometry.deleteAttribute('skinWeight');
      }
      const relative=new THREE.Matrix4().copy(inverseModel).multiply(mesh.matrixWorld);
      geometry.applyMatrix4(relative);
      return {mesh,geometry};
    });
    // Detecta las cuatro zonas reales de apoyo usando los vértices más bajos
    // del modelo, en vez de suponer que las patas están en cuatro porcentajes fijos.
    const samples=[];
    const lowLimit=bounds.min.y+height*.34;
    for(const item of prepared){
      const p=item.geometry.attributes.position;
      const stride=Math.max(1,Math.floor(p.count/3000));
      for(let i=0;i<p.count;i+=stride){
        const y=p.getY(i);
        if(y<=lowLimit)samples.push({x:p.getX(i),z:p.getZ(i)});
      }
    }
    if(samples.length<12)throw new Error('No hay suficientes vértices bajos para localizar las cuatro patas');
    // Dividir los vértices bajos por los dos ejes del plano del suelo.
    // El k-means anterior podía colapsar dos grupos en una misma pata y dejar
    // otra sin triángulos; los cuatro cuadrantes conservan los cuatro apoyos.
    const median=(values)=>{
      const sorted=values.slice().sort((a,b)=>a-b);
      const middle=Math.floor(sorted.length/2);
      return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2;
    };
    const middleX=median(samples.map(p=>p.x));
    const middleZ=median(samples.map(p=>p.z));
    const groups=[[],[],[],[]];
    for(const p of samples){
      const index=(p.x>=middleX?1:0)+(p.z>=middleZ?2:0);
      groups[index].push(p);
    }
    if(groups.some(group=>group.length<3)){
      throw new Error('La geometría baja no permite identificar cuatro apoyos separados');
    }
    const anchors=groups.map(group=>group.reduce((a,p)=>({
      x:a.x+p.x/group.length,
      z:a.z+p.z/group.length
    }),{x:0,z:0}));
    const alongValue=p=>longAxis==='x'?p.x:p.z;
    const sideValue=p=>longAxis==='x'?p.z:p.x;
    anchors.sort((a,b)=>alongValue(a)-alongValue(b)||sideValue(a)-sideValue(b));
    const middleAlong=(Math.min(...anchors.map(alongValue))+Math.max(...anchors.map(alongValue)))/2;
    const middleSide=(Math.min(...anchors.map(sideValue))+Math.max(...anchors.map(sideValue)))/2;
    for(const anchor of anchors){
      const along=alongValue(anchor)>=middleAlong?1:-1;
      const side=sideValue(anchor)>=middleSide?1:-1;
      const hip=new THREE.Bone();
      hip.name='Chispa_'+(along>0?'delantera':'trasera')+'_'+(side>0?'derecha':'izquierda')+'_cadera';
      hip.position.set(anchor.x,bounds.min.y+height*.70,anchor.z);
      rootBone.add(hip);bones.push(hip);
      const knee=new THREE.Bone();knee.name=hip.name+'_rodilla';knee.position.set(0,-height*.22,0);hip.add(knee);bones.push(knee);
      const ankle=new THREE.Bone();ankle.name=hip.name+'_tobillo';ankle.position.set(0,-height*.19,0);knee.add(ankle);bones.push(ankle);
      legs.push({hip,knee,ankle,along,side,anchor});
    }
    model.updateMatrixWorld(true);
    const smooth=(a,b,v)=>{const q=Math.max(0,Math.min(1,(v-a)/(b-a)));return q*q*(3-2*q);};
    const skeleton=new THREE.Skeleton(bones);
    let converted=0,removedTriangles=0,legTriangles=0;
    const limbCounts=[0,0,0,0];
    let discardedRedRigidTriangles=0;
    const makePart=(sourceGeometry,indices,name,legIndex)=>{
      if(!indices.length)return null;
      const part=sourceGeometry.clone();
      part.setIndex(indices);
      const count=part.attributes.position.count;
      const si=new Uint16Array(count*4),sw=new Float32Array(count*4);
      const oldIndex=sourceGeometry.getAttribute('skinIndex');
      const oldWeight=sourceGeometry.getAttribute('skinWeight');
      if(oldIndex&&oldWeight){
        part.setAttribute('skinIndex',oldIndex.clone());
        part.setAttribute('skinWeight',oldWeight.clone());
      }else{
        for(let i=0;i<count;i++){
          si[i*4]=0;sw[i*4]=1;
        }
        part.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(si,4));
        part.setAttribute('skinWeight',new THREE.Float32BufferAttribute(sw,4));
      }
      const skinned=new THREE.SkinnedMesh(part,sourceMaterials.get(sourceGeometry));
      skinned.name=name;skinned.position.set(0,0,0);skinned.quaternion.identity();skinned.scale.set(1,1,1);
      skinned.frustumCulled=false;model.add(skinned);model.updateMatrixWorld(true);skinned.bind(skeleton,skinned.matrixWorld);
      return skinned;
    };
    const sourceMaterials=new Map();
    for(const item of prepared){
      const mesh=item.mesh;
      const geometry=item.geometry;
      const pos=geometry.attributes.position;
      const count=pos.count;
      const influences=Array.from({length:4},()=>new Float32Array(count));
      const skinIndices=new Uint16Array(count*4),skinWeights=new Float32Array(count*4);
      for(let i=0;i<count;i++){
        const vx=pos.getX(i),vy=pos.getY(i),vz=pos.getZ(i);
        const scores=[];
        for(let j=0;j<legs.length;j++){
          const leg=legs[j],anchor=leg.anchor;
          const dx=(vx-anchor.x)/(length*.13);
          const dz=(vz-anchor.z)/(width*.13);
          const d=dx*dx+dz*dz;
          const radial=smooth(1.8,.48,d);
          const lower=smooth(bounds.min.y+height*.76,bounds.min.y+height*.28,vy);
          const belowHip=smooth(height*.03,height*.31,leg.hip.position.y-vy);
          influences[j][i]=Math.min(.94,radial*lower*belowHip);
          scores.push(influences[j][i]);
        }
        let best=0;
        for(let j=1;j<4;j++)if(scores[j]>scores[best])best=j;
        const base=1+best*3;
        const influence=scores[best];
        const ratio=(vy-bounds.min.y)/height;
        const kneeBlend=smooth(.48,.27,ratio),ankleBlend=smooth(.24,.08,ratio);
        const hipWeight=influence*(1-kneeBlend);
        const kneeWeight=influence*kneeBlend*(1-ankleBlend);
        const ankleWeight=influence*kneeBlend*ankleBlend;
        const off=i*4;
        skinIndices[off]=0;skinWeights[off]=1-hipWeight-kneeWeight-ankleWeight;
        skinIndices[off+1]=base;skinWeights[off+1]=hipWeight;
        skinIndices[off+2]=base+1;skinWeights[off+2]=kneeWeight;
        skinIndices[off+3]=base+2;skinWeights[off+3]=ankleWeight;
      }
      geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(skinIndices,4));
      geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute(skinWeights,4));
      const raw=geometry.index?Array.from(geometry.index.array):Array.from({length:count},(_,i)=>i);
      const body=[],limbs=[[],[],[],[]];
      // La referencia visual de Chispa identifica la pata roja como la del
      // lado izquierdo de pantalla. El modelo mira hacia la cámara (+Z), por
      // lo que ese apoyo corresponde al lado X negativo. La pata azul (X+)
      // queda expresamente fuera de este filtro.
      const redLegIndex=longAxis==='z'?legs.findIndex(leg=>leg.side<0):-1;
      for(let t=0;t+2<raw.length;t+=3){
        const a=raw[t],b=raw[t+1],c=raw[t+2];
        const avg=influences.map(arr=>(arr[a]+arr[b]+arr[c])/3);
        const ranked=[0,1,2,3].sort((x,y)=>avg[y]-avg[x]);
        const best=ranked[0],second=ranked[1];
        const triangleY=(pos.getY(a)+pos.getY(b)+pos.getY(c))/3;
        // En la zona baja, cada triángulo se asigna al apoyo más cercano.
        // No exigir una ventaja artificial del 6%: esa condición dejaba piezas
        // de una pata en el tronco cuando dos apoyos tenían puntuaciones similares.
        // El umbral mínimo y el límite vertical protegen el cuerpo.
        if(avg[best]>=.045 && triangleY<bounds.min.y+height*.78){
          limbs[best].push(a,b,c);legTriangles++;
        }else{
          // Eliminar únicamente restos rígidos del apoyo rojo que quedaron
          // pegados al tronco por debajo del umbral de rigging. Los triángulos
          // ya asignados a la pata articulada se conservan intactos.
          const redLeg=redLegIndex>=0?legs[redLegIndex]:null;
          if(redLeg){
            const cx=(pos.getX(a)+pos.getX(b)+pos.getX(c))/3;
            const cz=(pos.getZ(a)+pos.getZ(b)+pos.getZ(c))/3;
            const dx=(cx-redLeg.anchor.x)/(length*.13);
            const dz=(cz-redLeg.anchor.z)/(width*.13);
            const nearRedPaw=dx*dx+dz*dz<.90;
            const pawHeight=triangleY<bounds.min.y+height*.24;
            if(nearRedPaw&&pawHeight){discardedRedRigidTriangles++;continue;}
          }
          body.push(a,b,c);
        }
      }
      sourceMaterials.set(geometry,mesh.material);
      const bodyMesh=makePart(geometry,body,(mesh.name||'Chispa')+'_tronco',-1);
      if(bodyMesh){
        const bw=bodyMesh.geometry.attributes.skinWeight.array;
        const bi=bodyMesh.geometry.attributes.skinIndex.array;
        for(let i=0;i<bodyMesh.geometry.attributes.position.count;i++){
          bi[i*4]=0;bi[i*4+1]=0;bi[i*4+2]=0;bi[i*4+3]=0;
          bw[i*4]=1;bw[i*4+1]=0;bw[i*4+2]=0;bw[i*4+3]=0;
        }
        bodyMesh.geometry.attributes.skinIndex.needsUpdate=true;
        bodyMesh.geometry.attributes.skinWeight.needsUpdate=true;
      }
      limbs.forEach((indices,i)=>{
        if(indices.length){
          limbCounts[i]+=indices.length;
          makePart(geometry,indices,(mesh.name||'Chispa')+'_pata_articulada_'+(i+1),i);
        }
      });
      removedTriangles+=raw.length/3-body.length/3;
      mesh.parent.remove(mesh);mesh.geometry.dispose();converted++;
      geometry.dispose();
    }
    if(!converted||!legTriangles||limbCounts.some(count=>count<3))throw new Error('No se pudieron separar las cuatro patas originales completas');
    model.userData.legRig={bones,legs,longAxis,height,length,width,removedTriangles,legTriangles};
    console.info('NEXO PET: tronco y cuatro patas separados físicamente; restos rígidos rojos retirados', {...model.userData.legRig,discardedRedRigidTriangles});
    return model.userData.legRig;
  }

  let chispaRig=null;
  petLoader.load(petModelUrl,gltf=>{
    const model=gltf.scene;
    const bounds=new THREE.Box3().setFromObject(model);
    const center=bounds.getCenter(new THREE.Vector3());
    const size=bounds.getSize(new THREE.Vector3());
    const modelScale=.44;
    model.scale.setScalar(modelScale);
    model.position.set(-center.x*modelScale,-bounds.min.y*modelScale,-center.z*modelScale);
    model.userData.sitY=model.position.y;
    model.userData.sitZ=model.position.z;
    model.userData.baseScale=modelScale;
    model.rotation.set(0,0,0);
    try{
      chispaRig=addProceduralLegRig(model,bounds);
      console.info('NEXO PET: rig de cuatro patas creado',chispaRig);
      pet.userData.poseModel=model;
      pet.children.forEach(child=>{child.visible=false;});
      pet.add(model);
      pet.userData.modelLoaded=true;
      if(active)startRenderLoop();
    }catch(error){
      // Conservar siempre el GLB auténtico: si falla el rig, Chispa permanece
      // visible sin articulación en lugar de desaparecer. No se crea reemplazo.
      console.error('NEXO PET: Chispa cargó, pero falló el rig de cuatro patas.',error);
      chispaRig=null;
      pet.userData.poseModel=model;
      pet.userData.modelLoaded=true;
      pet.add(model);
      pet.visible=active;
      const status=panel.querySelector('#nexoPetStatus');
      if(status)status.textContent='Chispa está con NEXO. La movilidad de sus patas necesita un ajuste: '+(error?.message||'falló la inicialización del rig')+'.';
      if(active)startRenderLoop();
    }
  },undefined,error=>{
    console.error('NEXO PET: no se pudo cargar el modelo auténtico de Chispa.',error);
    pet.visible=false;
    const status=panel.querySelector('#nexoPetStatus');
    if(status)status.textContent='No se pudo cargar Chispa. No se mostrará otra mascota como reemplazo.';
  });


  const clock=new THREE.Clock();
  let previousFrame=0,frameHandle=0;
  let nextInteraction=5+Math.random()*3,lastInteraction=-100;
  // Postura cuadrúpeda reforzada: la grupa debe quedar elevada y las patas traseras extendidas durante la marcha; sentarse solo es una pausa breve.
  // La navegación usa puntos invisibles y radios de llegada, sin tocar el rig de cuatro patas.
  let posture=0,targetPosture=0,nextPostureAt=clock.getElapsedTime()+12+Math.random()*4;
  const restingX=-1.05;
  const route=[
    {x:-.70,z:.12,radius:.055,speed:.22,pause:1.5,action:'faceNexo'},
    {x:-.68,z:-.15,radius:.055,speed:.18,pause:1.1,action:'lookRight'},
    // Pausa ampliada para que el olfateo se perciba como una conducta completa.
    {x:-.90,z:-.27,radius:.055,speed:.19,pause:3.6,action:'sniff'},
    {x:-1.13,z:-.08,radius:.055,speed:.20,pause:1.4,action:'faceNexo'},
    {x:restingX,z:.12,radius:.055,speed:.18,pause:2.2,action:'lookLeft'}
  ];
  let routeIndex=0,routePhase='walk',routePauseUntil=0,routePauseStarted=0,routeAction='faceNexo';
  let routeTargetYaw=0;
  let heroVisible=true;
  function resize(){const r=hero.getBoundingClientRect();renderer.setSize(Math.max(1,r.width),Math.max(1,r.height),false);camera.aspect=Math.max(1,r.width)/Math.max(1,r.height);camera.updateProjectionMatrix();}
  const resizeObserver=new ResizeObserver(resize);resizeObserver.observe(hero);resize();
  function stopRenderLoop(){if(frameHandle){cancelAnimationFrame(frameHandle);frameHandle=0;}}
  function startRenderLoop(){
    if(!active||!heroVisible||document.hidden||frameHandle)return;
    previousFrame=clock.getElapsedTime();
    const frame=()=>{
      frameHandle=0;
      if(!active||!heroVisible||document.hidden)return;
      const t=clock.getElapsedTime();
      const dt=Math.min(.05,Math.max(0,t-previousFrame));previousFrame=t;
      pet.position.y=Math.sin(t*2.2)*.006;
      pet.scale.y=petBaseScale;
      if(routePhase==='pause'&&t>=nextPostureAt){
        targetPosture=targetPosture?0:1;
        // Las transiciones de postura ocurren en una parada, nunca a mitad del recorrido.
        nextPostureAt=t+(targetPosture?(3.5+Math.random()*1.5):(18+Math.random()*9));
      }
      posture+=(targetPosture-posture)*(1-Math.exp(-dt*1.65));

      // Cada waypoint tiene una zona de llegada invisible. Al entrar en su radio,
      // Chispa frena, ejecuta la acción asignada y espera antes de seguir.
      const waypoint=route[routeIndex];
      if(routePhase==='walk'&&posture<.15){
        const dx=waypoint.x-pet.position.x,dz=waypoint.z-pet.position.z;
        const distance=Math.hypot(dx,dz);
        if(distance<=waypoint.radius){
          routePhase='pause';
          routePauseStarted=t;
          routePauseUntil=t+waypoint.pause;
          routeAction=waypoint.action;
          if(routeAction==='faceNexo')routeTargetYaw=Math.atan2(-pet.position.x,-pet.position.z);
          else if(routeAction==='lookRight')routeTargetYaw=pet.rotation.y+.58;
          else if(routeAction==='lookLeft')routeTargetYaw=pet.rotation.y-.58;
          else routeTargetYaw=pet.rotation.y;
        }else{
          const approach=Math.min(1,distance/(waypoint.radius*2.8));
          const step=Math.min(distance,waypoint.speed*approach*dt);
          pet.position.x+=(dx/distance)*step;
          pet.position.z+=(dz/distance)*step;
          routeTargetYaw=Math.atan2(dx,dz);
        }
      }else if(routePhase==='pause'&&t>=routePauseUntil&&posture<.15&&targetPosture===0){
        routeIndex=(routeIndex+1)%route.length;
        routePhase='walk';
      }
      const yawDelta=Math.atan2(Math.sin(routeTargetYaw-pet.rotation.y),Math.cos(routeTargetYaw-pet.rotation.y));
      pet.rotation.y+=yawDelta*(1-Math.exp(-dt*5.5));
      const walking=routePhase==='walk'&&posture<.15;
      const sniffing=routePhase==='pause'&&routeAction==='sniff'&&t<routePauseUntil;
      // Olfateo: mantiene el hocico orientado hacia el suelo y añade pequeñas
      // inspiraciones rítmicas; no altera el GLB ni sustituye el modelo original.
      const sniffPulse=sniffing?Math.max(0,Math.sin((t-routePauseStarted)*Math.PI*2*1.15)):0;
      const gait=walking?Math.sin(t*5.0):0;
      const poseModel=pet.userData.poseModel;
      if(poseModel){
        // La postura se resuelve en las articulaciones; el tronco apenas acompaña.
        poseModel.rotation.x=posture*.07+(sniffing ? .19+sniffPulse*.045 : 0)+(walking?Math.abs(gait)*.012:0);
        poseModel.rotation.z=0;
        // Al levantarse, el tronco recupera altura; al sentarse desciende suavemente.
        // Elevar el tronco de forma visible en apoyo cuadrúpedo; el GLB de origen
        // viene con una silueta baja y la extensión leve anterior no liberaba la grupa.
        poseModel.position.y=poseModel.userData.sitY+(1-posture)*.105-posture*.018+(walking?Math.abs(gait)*.012:0);
        poseModel.position.z=poseModel.userData.sitZ;
        poseModel.scale.setScalar(poseModel.userData.baseScale);
      }
      if(chispaRig){
        const cadence=t*4.8;
        chispaRig.legs.forEach(leg=>{
          const fore=leg.along>0,right=leg.side>0;
          // Caminata de cuatro apoyos, desfasada en cuartos de ciclo.
          const phaseOffset=(fore?0:Math.PI)+(right?Math.PI/2:-Math.PI/2);
          const phase=cadence+phaseOffset;
          const swing=walking?Math.sin(phase):0;
          const lift=walking?Math.pow(Math.max(0,Math.cos(phase)),1.55):0;
          const axis=chispaRig.longAxis==='x'?'z':'x';
          // Pose erguida nueva: extensión activa de las patas traseras y apoyo frontal.
          // La pose sentada se mezcla encima sin sustituir ni resegmentar ninguna pata.
          // Extensión más marcada de las patas traseras para sacar la grupa
          // de la silueta sentada del GLB; las delanteras mantienen apoyo estable.
          const standHip=fore?-.06:.62;
          const standKnee=fore?.025:-.88;
          const standAnkle=fore?.015:.26;
          const sitHip=fore?.08:-.48;
          const sitKnee=fore?.04:.72;
          const sitAnkle=fore?.02:.18;
          const sniffFront=sniffing&&fore;
          const hipPose=standHip*(1-posture)+sitHip*posture+(sniffFront?.075+sniffPulse*.025:0);
          const kneePose=standKnee*(1-posture)+sitKnee*posture+(sniffFront?-.11-sniffPulse*.035:0);
          const anklePose=standAnkle*(1-posture)+sitAnkle*posture+(sniffFront?.045:0);
          leg.hip.rotation[axis]=swing*.34+hipPose;
          leg.knee.rotation[axis]=lift*.72+kneePose;
          leg.ankle.rotation[axis]=-.18*swing-lift*.30-anklePose;
        });
      }
      if(t>=nextInteraction){
        if(window.NexoMotion)window.NexoMotion.setGaze('front');
        lastInteraction=t;nextInteraction=t+5+Math.random()*4;
      }
      renderer.render(scene,camera);
      frameHandle=requestAnimationFrame(frame);
    };
    frameHandle=requestAnimationFrame(frame);
  }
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
    hide:()=>{active=false;pet.visible=false;try{localStorage.removeItem('nexo.pet.chispa');}catch(_){}hero.classList.remove('pet-active');syncPanel();stopRenderLoop();}
  };
  if(active)startRenderLoop();
})();
