import * as THREE from 'three';

(() => {
  const hero = document.querySelector('.hero');
  if (!hero || window.NexoMotion) return;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.01, 100);
  camera.position.set(0, 1.12, 5.25);
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.id = 'nexoMotionCanvas';
  renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:3;pointer-events:none;';
  hero.insertBefore(renderer.domElement, hero.querySelector('.hud'));
  const hemi = new THREE.HemisphereLight(0xffffff, 0x303b52, 2.0); scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 2.3); key.position.set(3, 5, 5); scene.add(key);
  const fill = new THREE.DirectionalLight(0x68eaff, 1.15); fill.position.set(-4, 2, 2); scene.add(fill);
  const rim = new THREE.PointLight(0x42dfff, 2.2, 7); rim.position.set(0, 2.5, -1.5); scene.add(rim);

  const root = new THREE.Group(); scene.add(root);
  const mat = (color, metalness=0.12, roughness=0.32, emissive=0x000000, intensity=0) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness, emissive, emissiveIntensity:intensity });
  const white = mat(0xf5f8fb, 0.18, 0.24);
  const whiteShade = mat(0xdce4ec, 0.28, 0.3);
  const graphite = mat(0x424653, 0.62, 0.28);
  const dark = mat(0x171c27, 0.35, 0.2);
  const cyan = mat(0x35d9ee, 0.35, 0.22, 0x08aabd, 0.45);
  const cyanLight = mat(0x9af7ff, 0.12, 0.18, 0x45eaff, 1.2);
  const pink = mat(0xf07d9c, 0.2, 0.3);
  const orange = mat(0xf28b4c, 0.28, 0.27);
  const eyeBlack = mat(0x07121d, 0.15, 0.08);
  const eyeWhite = new THREE.MeshBasicMaterial({color:0xffffff});
  const sphere = (parent, name, position, scale, material, geometry) => {
    const mesh = new THREE.Mesh(geometry || new THREE.SphereGeometry(1, 40, 28), material);
    mesh.name=name; mesh.position.set(...position); mesh.scale.set(...scale); parent.add(mesh); return mesh;
  };
  const box = (parent, name, position, size, material, radiusSegments=1) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.name=name; mesh.position.set(...position); parent.add(mesh); return mesh;
  };
  const cylinder = (parent, name, position, radiusTop, radiusBottom, height, material, axis='y') => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop,radiusBottom,height,32),material);
    mesh.name=name; mesh.position.set(...position);
    if(axis==='x') mesh.rotation.z=Math.PI/2;
    parent.add(mesh); return mesh;
  };
  const capsule = (parent, name, position, radius, length, material) => {
    const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius,length,8,24),material);
    mesh.name=name; mesh.position.set(...position); parent.add(mesh); return mesh;
  };
  const torus = (parent,name,position,radius,tube,material,rotation=[0,0,0]) => {
    const mesh=new THREE.Mesh(new THREE.TorusGeometry(radius,tube,16,56),material);
    mesh.name=name; mesh.position.set(...position); mesh.rotation.set(...rotation); parent.add(mesh); return mesh;
  };

  // Cabeza grande y redondeada, con aro exterior grafito.
  const head = new THREE.Group(); head.position.set(0,1.62,0); root.add(head);
  sphere(head,'Casco exterior',[0,0,0],[0.59,0.52,0.39],graphite);
  sphere(head,'Carcasa blanca',[0,0.005,0.035],[0.535,0.465,0.375],white);
  // Visera frontal oscura, ojos grandes y anillos turquesa.
  sphere(head,'Panel facial',[0,-0.025,0.345],[0.445,0.315,0.075],dark);
  const eyes=[], pupils=[], irises=[];
  for (const x of [-0.205,0.205]) {
    const eye=new THREE.Group(); eye.position.set(x,0.015,0.414); head.add(eye);
    sphere(eye,'Ojo negro',[0,0,0],[0.145,0.158,0.045],eyeBlack);
    torus(eye,'Aro luminoso',[0,0,0.022],0.126,0.018,cyanLight);
    const iris=sphere(eye,'Iris turquesa',[0,0,0.035],[0.092,0.102,0.018],cyan); irises.push(iris);
    const pupil=sphere(eye,'Pupila',[0,0,0.05],[0.052,0.064,0.014],eyeBlack); pupils.push(pupil);
    sphere(eye,'Brillo',[ -0.034,0.045,0.068],[0.023,0.027,0.009],eyeWhite);
    eyes.push(eye);
  }
  // Cejas y sonrisa curva.
  const browMat=mat(0x262b35,0.1,0.55);
  for(const x of [-0.205,0.205]){
    const brow= capsule(head,'Ceja',[x,0.205,0.405],0.018,0.105,browMat);
    brow.rotation.z=x<0?-0.12:0.12;
  }
  const smileCurve=new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.075,-0.205,0.414),new THREE.Vector3(0,-0.23,0.43),new THREE.Vector3(0.075,-0.205,0.414)
  ]);
  const smile=new THREE.Mesh(new THREE.TubeGeometry(smileCurve,20,0.012,8,false),browMat); smile.name='Sonrisa'; head.add(smile);
  const mouthInterior=sphere(head,'Boca al hablar',[0,-0.205,0.423],[0.105,0.012,0.018],eyeBlack);
  const mouthGlow=sphere(head,'Interior boca luz',[0,-0.208,0.438],[0.065,0.004,0.006],pink);
  // Sensor frontal superior.
  cylinder(head,'Sensor superior',[0,0.425,0.04],0.105,0.105,0.055,graphite);
  cylinder(head,'Lente sensor',[0,0.458,0.04],0.066,0.066,0.018,cyan,'y');
  sphere(head,'Punto sensor',[0,0.47,0.04],[0.028,0.012,0.028],cyanLight);
  // Auriculares laterales con anillos y piezas rosas.
  for(const side of [-1,1]){
    cylinder(head,'Auricular exterior',[side*0.585,-0.005,0],0.19,0.19,0.19,graphite,'x');
    cylinder(head,'Auricular celeste',[side*0.685,-0.005,0],0.145,0.145,0.09,cyan,'x');
    cylinder(head,'Aro rosa',[side*0.735,-0.005,0],0.105,0.105,0.055,pink,'x');
    sphere(head,'Punta lateral',[side*0.78,-0.005,0],[0.045,0.055,0.055],pink);
    // Antenas con punta circular.
    cylinder(head,'Antena',[side*0.39,0.62,0],0.012,0.012,0.27,graphite);
    sphere(head,'Base antena',[side*0.39,0.49,0],[0.045,0.035,0.045],graphite);
    torus(head,'Aro antena',[side*0.39,0.77,0],0.061,0.014,pink);
    sphere(head,'Centro antena',[side*0.39,0.77,0],[0.043,0.043,0.025],pink);
  }

  // Cuello y torso compacto.
  const neck=cylinder(root,'Cuello',[0,1.08,0],0.13,0.13,0.16,graphite);
  const torso=new THREE.Group(); torso.position.set(0,0.91,0); root.add(torso);
  sphere(torso,'Torso blanco',[0,0.13,0],[0.34,0.39,0.235],white);
  sphere(torso,'Pecho superior',[0,0.24,0.018],[0.31,0.22,0.225],whiteShade);
  box(torso,'Pantalla pecho',[0,0.27,0.224],[0.37,0.22,0.035],cyan);
  for(const x of [-0.115,0,0.115]){
    sphere(torso,'Botón naranja',[x,-0.005,0.224],[0.045,0.045,0.025],orange);
  }
  // Cintura y cadera.
  const waist=sphere(root,'Cintura',[0,0.60,0],[0.24,0.14,0.19],graphite);
  const buckle=sphere(root,'Hebilla',[0,0.61,0.19],[0.10,0.07,0.035],orange);

  const arms=[], forearms=[], hands=[];
  for(const side of [-1,1]){
    const shoulder=new THREE.Group(); shoulder.position.set(side*0.37,1.14,0); root.add(shoulder); arms.push(shoulder);
    sphere(shoulder,'Hombro',[0,0,0],[0.15,0.16,0.16],graphite);
    sphere(shoulder,'Aro hombro',[0,0,0.035],[0.105,0.11,0.14],orange);
    capsule(shoulder,'Brazo superior',[0,-0.16,0],0.085,0.17,whiteShade);
    const elbow=new THREE.Group(); elbow.position.set(0,-0.31,0); shoulder.add(elbow); forearms.push(elbow);
    sphere(elbow,'Codo',[0,0,0],[0.105,0.105,0.11],graphite);
    capsule(elbow,'Antebrazo',[0,-0.15,0],0.09,0.15,white);
    cylinder(elbow,'Pulsera celeste',[0,-0.29,0],0.12,0.12,0.075,cyan);
    const hand=new THREE.Group(); hand.position.set(0,-0.36,0.015); elbow.add(hand); hands.push(hand);
    sphere(hand,'Palma',[0,-0.035,0],[0.09,0.09,0.075],graphite);
    for(let f=0;f<3;f++){
      capsule(hand,'Dedo',[ (f-1)*0.052,-0.13,0.012],0.025,0.065,whiteShade);
    }
    capsule(hand,'Pulgar',[side*-0.105,-0.07,0.015],0.025,0.055,whiteShade);
  }

  const legs=[], knees=[], feet=[];
  for(const side of [-1,1]){
    const hip=new THREE.Group(); hip.position.set(side*0.145,0.59,0); root.add(hip); legs.push(hip);
    sphere(hip,'Cadera',[0,0,0],[0.13,0.13,0.13],graphite);
    capsule(hip,'Muslo',[0,-0.15,0],0.085,0.16,whiteShade);
    const knee=new THREE.Group(); knee.position.set(0,-0.29,0); hip.add(knee); knees.push(knee);
    sphere(knee,'Rodilla',[0,0,0.015],[0.105,0.10,0.105],graphite);
    sphere(knee,'Tapa rodilla',[0,0,0.09],[0.055,0.055,0.025],cyan);
    capsule(knee,'Pantorrilla',[0,-0.16,0],0.09,0.16,white);
    cylinder(knee,'Aro tobillo',[0,-0.30,0],0.105,0.105,0.07,orange);
    const boot=new THREE.Group(); boot.position.set(0,-0.37,0.045); knee.add(boot); feet.push(boot);
    sphere(boot,'Bota',[0,-0.045,0.06],[0.145,0.105,0.22],white);
    sphere(boot,'Suela celeste',[0,-0.115,0.075],[0.15,0.025,0.22],cyan);
  }

  // Escala y encuadre.
  root.scale.setScalar(1.0);
  const robotGroundBounds = new THREE.Box3().setFromObject(root);
  root.position.y -= robotGroundBounds.min.y;
  let petFrameUpdate = null;
  const mode={value:'idle',gaze:'front'};
  let autoGazeUntil=0, autoGaze='front', nextGazeAt=4.5;
  // Pausas ocasionales: el mismo cuerpo adopta una postura sentada y luego vuelve a levantarse.
  let sitPhase='waiting', sitPhaseAt=0, sitHoldUntil=0, sitBlend=0;
  let nextSitAt=42+Math.random()*24;
  // Segunda acción independiente: sentarse en el suelo con piernas cruzadas.
  let meditationPhase='waiting', meditationPhaseAt=0, meditationHoldUntil=0, meditationBlend=0;
  let nextMeditationAt=100+Math.random()*35;
  const clock=new THREE.Clock();
  let blinkStart=-1, blinkLength=0.16, nextBlink=2.6+Math.random()*2.5;
  // Inspección espontánea de manos: alterna izquierda, derecha y, ocasionalmente, ambas.
  let handGestureStart=-1, handGestureDuration=3.25, handGestureType='left';
  let nextHandGestureAt=8+Math.random()*7;
  let lastSingleHand='right';
  const smoothStep=(a,b,x)=>{const v=Math.max(0,Math.min(1,(x-a)/(b-a)));return v*v*(3-2*v);};
  function resize(){
    const r=hero.getBoundingClientRect(); const w=Math.max(1,r.width),h=Math.max(1,r.height);
    renderer.setSize(w,h,false); camera.aspect=w/h; camera.updateProjectionMatrix();
  }
  function setGaze(name){ mode.gaze=name||'front'; autoGazeUntil=clock.elapsedTime+4; }
  function setMode(name){ mode.value=name||'idle'; }
  function animate(){
    requestAnimationFrame(animate);
    const dt=Math.min(clock.getDelta(),0.05),t=clock.elapsedTime;
    if(sitPhase==='waiting' && meditationPhase==='waiting' && t>=nextSitAt && mode.value!=='speaking' && mode.value!=='listening' && handGestureStart<0){sitPhase='lowering';sitPhaseAt=t;}
    if(sitPhase==='lowering'){
      sitBlend=smoothStep(sitPhaseAt,sitPhaseAt+1.9,t);
      if(t>=sitPhaseAt+1.9){sitPhase='seated';sitBlend=1;sitHoldUntil=t+5+Math.random()*3;}
    }else if(sitPhase==='seated'){
      sitBlend=1;
      if(t>=sitHoldUntil){sitPhase='rising';sitPhaseAt=t;}
    }else if(sitPhase==='rising'){
      sitBlend=1-smoothStep(sitPhaseAt,sitPhaseAt+1.8,t);
      if(t>=sitPhaseAt+1.8){sitPhase='waiting';sitBlend=0;nextSitAt=t+45+Math.random()*35;}
    }
    // La postura de piernas cruzadas tiene su propio ciclo y no reemplaza el arrodillamiento.
    if(meditationPhase==='waiting' && sitPhase==='waiting' && t>=nextMeditationAt && mode.value!=='speaking' && mode.value!=='listening' && handGestureStart<0){meditationPhase='lowering';meditationPhaseAt=t;}
    if(meditationPhase==='lowering'){
      meditationBlend=smoothStep(meditationPhaseAt,meditationPhaseAt+2.2,t);
      if(t>=meditationPhaseAt+2.2){meditationPhase='seated';meditationBlend=1;meditationHoldUntil=t+7+Math.random()*4;}
    }else if(meditationPhase==='seated'){
      meditationBlend=1;
      if(t>=meditationHoldUntil){meditationPhase='rising';meditationPhaseAt=t;}
    }else if(meditationPhase==='rising'){
      meditationBlend=1-smoothStep(meditationPhaseAt,meditationPhaseAt+2.0,t);
      if(t>=meditationPhaseAt+2.0){meditationPhase='waiting';meditationBlend=0;nextMeditationAt=t+110+Math.random()*30;nextSitAt=t+38+Math.random()*24;}
    }
    if(t>=nextGazeAt && t>=autoGazeUntil){
      const choices=['front','front','hands','feet','front'];
      autoGaze=choices[Math.floor(Math.random()*choices.length)];
      nextGazeAt=t+(autoGaze==='front'?3.5+Math.random()*3:1.1+Math.random()*1.1);
    }
    // Dispara una inspección cada tanto, sin interrumpir el habla ni la mirada a los pies.
    if(handGestureStart<0 && sitBlend<0.02 && meditationBlend<0.02 && t>=nextHandGestureAt && mode.value!=='speaking' && mode.value!=='listening'){
      handGestureStart=t;
      handGestureType=Math.random()<0.28?'both':(lastSingleHand==='left'?'right':'left');
      if(handGestureType!=='both') lastSingleHand=handGestureType;
      handGestureDuration=handGestureType==='both'?3.7:3.25;
      nextHandGestureAt=t+13+Math.random()*12;
    }
    let handPose=0;
    if(handGestureStart>=0){
      const elapsed=t-handGestureStart;
      handPose=elapsed<0.75?smoothStep(0,0.75,elapsed):elapsed<2.25?1:1-smoothStep(2.25,handGestureDuration,elapsed);
      if(elapsed>=handGestureDuration){handGestureStart=-1;handPose=0;}
    }
    const inspectingHands=handPose>0.02;
    const gazeNow=t<autoGazeUntil?mode.gaze:autoGaze;
    const gestureGaze=inspectingHands?'hands':gazeNow;
    const lookingHands=gestureGaze==='hands'||(mode.value==='speaking'&&Math.sin(t*0.42)>0.78);
    const lookingFeet=gazeNow==='feet'||gazeNow==='down';
    const loweredBlend=Math.max(sitBlend,meditationBlend);
    head.position.y=1.62-0.56*loweredBlend;
    head.rotation.x=inspectingHands?0.23*handPose:lookingFeet?0.27:lookingHands?0.16:gazeNow==='up'?-0.10:Math.sin(t*0.65)*0.018;
    head.rotation.y=inspectingHands?(handGestureType==='left'?-0.10:handGestureType==='right'?0.10:0)*handPose:lookingHands?Math.sin(t*1.2)*0.06:Math.sin(t*0.38)*0.025;
    // Mantener iris y pupilas dentro de la superficie del ojo durante las miradas.
    // El giro de la cabeza expresa la dirección; los ojos solo acompañan con un desplazamiento sutil.
    const pupilX=lookingHands?(handGestureType==='left'?-0.032:handGestureType==='right'?0.032:0)*handPose+0.012:lookingFeet?0:-0.004;
    const pupilY=lookingFeet?-0.026:lookingHands?-0.024:0;
    pupils.forEach((p,i)=>{p.position.x=pupilX;p.position.y=pupilY;});
    irises.forEach((p,i)=>{p.position.x=pupilX*0.72;p.position.y=pupilY*0.72;});
    const seatedOffset=0.56*sitBlend;
    torso.rotation.x=-0.16*sitBlend+0.015*meditationBlend;
    torso.rotation.z=Math.sin(t*0.8)*0.012;
    torso.position.y=0.91-0.56*loweredBlend+Math.sin(t*1.6)*0.008;
    neck.position.y=1.08-0.56*loweredBlend;
    waist.position.y=0.60-0.56*loweredBlend;
    buckle.position.y=0.61-0.56*loweredBlend;
    arms.forEach(arm=>{arm.position.y=1.14-0.56*loweredBlend;});
    // Inspección coordinada: el brazo sube al frente, flexiona el codo y vuelve a reposo.
    arms.forEach((arm,i)=>{
      const side=i===0?-1:1;
      const selected=handGestureType==='both'||(handGestureType==='left'&&i===0)||(handGestureType==='right'&&i===1);
      const lift=inspectingHands&&selected?handPose:0;
      const talk=mode.value==='speaking'?0.12:0;
      const listen=mode.value==='listening'?0.035:0;
      arm.rotation.z=side*0.10+(i===0?-talk:talk)+side*0.20*lift+Math.sin(t*1.25+i)*0.012;
      arm.rotation.x=-0.92*lift-0.48*sitBlend-0.28*meditationBlend+listen+Math.sin(t*0.9+i)*0.008;
    });
    forearms.forEach((arm,i)=>{
      const side=i===0?-1:1;
      const selected=handGestureType==='both'||(handGestureType==='left'&&i===0)||(handGestureType==='right'&&i===1);
      const lift=inspectingHands&&selected?handPose:0;
      const talk=mode.value==='speaking'?0.10+Math.max(0,Math.sin(t*2.0+i))*0.13:0;
      arm.rotation.z=side*0.035+side*0.10*lift+(i===0?talk:-talk)+Math.sin(t*1.3+i)*0.008;
      arm.rotation.x=-1.28*lift-0.72*sitBlend+0.25*meditationBlend+(mode.value==='speaking'?0.035+Math.sin(t*1.7+i)*0.02:0);
    });
    hands.forEach((hand,i)=>{
      const selected=handGestureType==='both'||(handGestureType==='left'&&i===0)||(handGestureType==='right'&&i===1);
      const lift=inspectingHands&&selected?handPose:0;
      hand.rotation.z=(mode.value==='speaking'?Math.sin(t*2.2+i)*0.10:Math.sin(t*0.8+i)*0.015)+Math.sin(t*3.1+i)*0.055*lift;
      hand.rotation.x=-0.18*lift+0.16*(sitBlend+meditationBlend);
    });
    legs.forEach((leg,i)=>{
      const side=i===0?-1:1;
      // Muslos abiertos hacia los lados y adelantados para apoyar las piernas en el suelo.
      leg.rotation.x=-1.24*sitBlend-1.32*meditationBlend+Math.sin(t*1.25+i*Math.PI)*0.012;
      leg.rotation.z=side*0.72*sitBlend+side*0.92*meditationBlend;
      leg.rotation.y=-side*0.18*(sitBlend+meditationBlend);
      leg.position.y=0.59-0.30*(sitBlend+meditationBlend);
    });
    knees.forEach((knee,i)=>{
      const side=i===0?-1:1;
      // Las pantorrillas se pliegan hacia delante y cruzan suavemente los tobillos.
      knee.rotation.x=2.48*sitBlend+0.55*meditationBlend;
      knee.rotation.y=side*0.68*sitBlend-side*0.75*meditationBlend;
      knee.rotation.z=side*0.16*sitBlend-side*0.10*meditationBlend;
    });
    feet.forEach((foot,i)=>{
      const side=i===0?-1:1;
      foot.rotation.x=(gazeNow==='feet'?0.045:0)+0.10*(sitBlend+meditationBlend)+Math.sin(t*0.9+i)*0.008;
      foot.rotation.y=-side*0.58*sitBlend-side*0.85*meditationBlend;
    });
    const talking=mode.value==='speaking';
    const mouthOpen=talking?(0.025+Math.abs(Math.sin(t*13.5))*0.095):0.012;
    mouthInterior.scale.y=mouthOpen;
    mouthGlow.scale.y=talking?0.018+Math.abs(Math.sin(t*13.5))*0.025:0.004;
    smile.visible=!talking;
    mouthInterior.visible=talking;
    mouthGlow.visible=talking;
    if(blinkStart<0&&t>=nextBlink){blinkStart=t;blinkLength=0.13+Math.random()*0.05;}
    let blink=0;
    if(blinkStart>=0){
      const p=(t-blinkStart)/blinkLength;
      if(p>=1){blinkStart=-1;nextBlink=t+2.8+Math.random()*3.6;}
      else blink=Math.sin(Math.PI*Math.max(0,p));
    }
    eyes.forEach(eye=>{eye.scale.y=1-blink*0.94;});
    if (petFrameUpdate) petFrameUpdate(dt,t);
    renderer.render(scene,camera);
  }
  const observer=new ResizeObserver(resize); observer.observe(hero); resize();
  window.NexoScene={scene,camera,renderer,root,registerPetFrame(callback){petFrameUpdate=typeof callback==='function'?callback:null;}};
  window.NexoMotion={setGaze,setMode};
  hero.classList.add('model-ready');
  const oldViewer=document.getElementById('nexoModel'); if(oldViewer) oldViewer.style.display='none';
  animate();
})();

// Prueba aislada: pelvis apoyada y piernas plegadas; conserva la animación base.
