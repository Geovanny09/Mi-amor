// Galaxy letter: Canvas starfield + interactive envelope + floating letter
(function(){
  // --- DOM refs ---
  const canvas = document.getElementById('stars');
  const ctx = canvas.getContext('2d');
  const envelope = document.getElementById('envelope');
  const magicButton = document.getElementById('magicButton');
  const letterWrap = document.getElementById('letter');
  const closeLetter = document.getElementById('closeLetter');

  // offscreen trails canvas for motion-blur accumulation
  const trailCanvas = document.createElement('canvas');
  const trailCtx = trailCanvas.getContext('2d');

  // --- sizing ---
  let DPR = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  let W = canvas.width = Math.floor(window.innerWidth * DPR);
  let H = canvas.height = Math.floor(window.innerHeight * DPR);
  canvas.style.width = window.innerWidth + 'px';
  canvas.style.height = window.innerHeight + 'px';
  ctx.setTransform(DPR,0,0,DPR,0,0);
  // trail canvas sizing
  trailCanvas.width = Math.floor(window.innerWidth * DPR);
  trailCanvas.height = Math.floor(window.innerHeight * DPR);
  trailCanvas.style.width = window.innerWidth + 'px';
  trailCanvas.style.height = window.innerHeight + 'px';
  trailCtx.setTransform(DPR,0,0,DPR,0,0);

  // --- starfield data ---
  const stars = [];
  const meteors = [];
  const particles = [];
  const hearts = [];
  const starSprites = {};

  // parameters - tuned for look + performance
  const BASE_STARS = Math.round((window.innerWidth * window.innerHeight) / 8000); // scales with viewport
  const STAR_ACROSS = Math.max(600, BASE_STARS);
  const METEOR_SPAWN_RATE = 0.003;
  const METEOR_SPAWN_RATE_ACTIVE = 0.012;
  const METEOR_MAX_IDLE = 2;
  const METEOR_MAX_ACTIVE = 5;
  const METEOR_SPEED_IDLE = [160, 320];
  const METEOR_SPEED_ACTIVE = [240, 440];
  const METEOR_LIFE_IDLE = [700, 2200];
  const METEOR_LIFE_ACTIVE = [1000, 2600];

  // random helper
  const rand = (a,b)=> (Math.random()*(b-a)+a);

  // init stars (layers: far dust, mid stars, near bright)
  function initStars(){
    stars.length = 0;
    const w = window.innerWidth, h = window.innerHeight;
    const count = STAR_ACROSS;
    for(let i=0;i<count;i++){
      // depth model: z in [0.12..1] where 1 = near, 0.12 = far
      const z = rand(0.12, 1.0);
      const layer = z > 0.82 ? 'near' : z > 0.45 ? 'mid' : 'far';
      const x = Math.random() * w;
      const y = Math.random() * h;
      // base size reduced: stars are thinner; z affects apparent length/scale
      const size = layer === 'near' ? rand(1.0,2.8) : layer === 'mid' ? rand(0.6,1.4) : rand(0.28,0.9);
      const alpha = layer === 'far' ? rand(0.06,0.28) : rand(0.28,0.95);
      const hue = Math.random() > 0.92 ? rand(280,320) : Math.random() > 0.98 ? rand(200,240) : rand(250,290);
      const speed = layer === 'near' ? rand(0.03,0.12) : layer === 'mid' ? rand(0.012,0.06) : rand(0.003,0.018);
      // add flicker speed and subtle jitter for realism
      const flicker = rand(0.6,1.6);
      const jitter = rand(0.02,0.18);
      // initial small motion vector for orientation
      const vx = (Math.random()-0.5) * 0.02 * (1 + (1 - z) * 0.4);
      const vy = (Math.random()-0.5) * 0.02 * (1 + (1 - z) * 0.4);
      stars.push({x,y,z,size,baseSize:size,alpha,hue,layer,speed,tw:Math.random()*1000,flicker,jitter,vx,vy});
    }

    // prepare small pre-rendered sprites for performance and nicer glows
    function makeSprite(r, tint){
      const s = document.createElement('canvas');
      const sr = Math.ceil(r*4);
      s.width = sr; s.height = sr; const c = s.getContext('2d');
      const cx = sr/2, cy = sr/2;
      const g = c.createRadialGradient(cx,cy,0,cx,cy,r*2);
      g.addColorStop(0,'rgba(255,255,255,1)');
      g.addColorStop(0.2, `rgba(${tint},0.95)`);
      g.addColorStop(0.45, `rgba(${tint},0.35)`);
      g.addColorStop(1,'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(0,0,sr,sr);
      return s;
    }
    starSprites.near = makeSprite(8, '220,230,255');
    starSprites.mid = makeSprite(4, '200,210,255');
    starSprites.far = makeSprite(2, '230,235,255');
  }

  // handle resize
  function resize(){
    DPR = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    W = canvas.width = Math.floor(window.innerWidth * DPR);
    H = canvas.height = Math.floor(window.innerHeight * DPR);
    canvas.style.width = window.innerWidth + 'px';
    canvas.style.height = window.innerHeight + 'px';
    ctx.setTransform(DPR,0,0,DPR,0,0);
    initStars();
    // resize trail canvas as well
    trailCanvas.width = Math.floor(window.innerWidth * DPR);
    trailCanvas.height = Math.floor(window.innerHeight * DPR);
    trailCanvas.style.width = window.innerWidth + 'px';
    trailCanvas.style.height = window.innerHeight + 'px';
    trailCtx.setTransform(DPR,0,0,DPR,0,0);
  }
  window.addEventListener('resize', resize);

  // mouse state for slight parallax
  const mouse = {x: window.innerWidth/2, y: window.innerHeight/2, active:false};
  window.addEventListener('mousemove',(e)=>{ mouse.x = e.clientX; mouse.y = e.clientY; mouse.active = true; });
  window.addEventListener('mouseleave',()=>{ mouse.active=false });

  // device motion / orientation for mobile parallax
  const deviceTilt = {gamma:0,beta:0,enabled:false};
  function handleDeviceOrientation(e){
    // gamma: left/right tilt, beta: front/back tilt
    deviceTilt.gamma = e.gamma || 0;
    deviceTilt.beta = e.beta || 0;
  }
  // iOS requires permission for DeviceOrientationEvent - request on first user interaction
  let motionPermissionRequested = false;
  async function requestMotionPermission(){
    if(motionPermissionRequested) return;
    motionPermissionRequested = true;
    if(typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function'){
      try{
        const resp = await DeviceMotionEvent.requestPermission();
        if(resp === 'granted'){
          window.addEventListener('deviceorientation', handleDeviceOrientation, true);
          deviceTilt.enabled = true;
        }
      }catch(e){ /* ignore */ }
    } else {
      // non-iOS: just listen
      window.addEventListener('deviceorientation', handleDeviceOrientation, true);
      deviceTilt.enabled = true;
    }
  }
  // request permission on first touch/click so motion works on iOS
  window.addEventListener('pointerdown', ()=>{ requestMotionPermission().catch(()=>{}); }, {once:true});

  // magic button interaction state
  let gathering = false;
  let gatherX = 0, gatherY = 0;
  // heart formation state
  let formingHeart = false;
  let heartFormed = false;
  // typewriter cancellation token (increment to cancel running instance)
  let typewriterToken = 0;
  // ensure the message types only once ever
  let typedOnce = false;
  // if the user closes the message manually, suppress automatic reopen
  let letterClosedByUser = false;
  let revealOnRelease = false;
  // text formation state (name first, then heart)
  let formingText = false;
  let textFormed = false;
  const NAME_TEXT = 'Katherin';

  // draw background gradient overlay (mauve/blue/pink) for depth
  function drawBackground(){
    // use bgBoost to softly tint the background when revealing; values in [0..1]
    const boost = Math.max(0, Math.min(1, bgBoost));
    // subtle radial glows (alpha gently increases with boost)
    const g = ctx.createLinearGradient(0,0,0,window.innerHeight);
    g.addColorStop(0, `rgba(90,24,160,${0.06 + 0.18 * boost})`);
    g.addColorStop(0.28, `rgba(24,8,48,${0.16 + 0.22 * boost})`);
    g.addColorStop(1, `rgba(0,0,6,${0.85 + 0.04 * boost})`);
    ctx.fillStyle = g; ctx.fillRect(0,0,window.innerWidth,window.innerHeight);
    // soft nebula blobs for depth (more subtle influence)
    const neb = ctx.createRadialGradient(window.innerWidth*0.22, window.innerHeight*0.18, 0, window.innerWidth*0.22, window.innerHeight*0.18, window.innerWidth*0.6);
    neb.addColorStop(0, `rgba(145,80,200,${0.06 + 0.22 * boost * 0.9})`);
    neb.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = neb; ctx.fillRect(0,0,window.innerWidth,window.innerHeight);
  }

  // draw stars
  function drawStars(dt){
    for(let i=0;i<stars.length;i++){
      const s = stars[i];
      // enhanced orbital drift + small random jitter
      const time = Date.now();
      const layerFactor = (s.layer==='near'?1.6:s.layer==='mid'?1.0:0.6);
      const tw = (time * 0.00008) * layerFactor;
      // gentle orbital motion
      s.x += Math.cos(tw + s.tw) * s.speed * dt * 0.04 * (1 + (1 - s.z) * 0.25);
      s.y += Math.sin(tw + s.tw*0.32) * s.speed * dt * 0.03 * (1 + (1 - s.z) * 0.25);
      // if forming text or heart, move each star toward its assigned target (tx,ty)
      if((formingHeart || formingText) && s.tx !== undefined){
        const dx = s.tx - s.x; const dy = s.ty - s.y; const dist = Math.sqrt(dx*dx + dy*dy) + 0.0001;
        // text stage is gentler/slower for legibility; heart stage is a bit faster
        const baseSpeed = formingText ? (0.018 + (1 - s.z) * 0.04) : (0.045 + (1 - s.z) * 0.09);
        const factor = Math.min(1, baseSpeed * (dt / 16));
        s.x += dx * factor;
        s.y += dy * factor;
        // damp velocity so they lock into place
        s.vx *= 0.6; s.vy *= 0.6;
      }
      // subtle velocity jitter
  // reduce jitter while forming heart so stars don't fight the pull
  const jitterFactor = formingHeart ? 0.009 : (gathering ? 0.012 : 0.06);
  s.vx += (Math.random()-0.5) * s.jitter * 0.002 * dt * jitterFactor;
  s.vy += (Math.random()-0.5) * s.jitter * 0.002 * dt * jitterFactor;
      s.x += s.vx * dt * 0.0012; s.y += s.vy * dt * 0.0012;
      // wrap
      if(s.x < -8) s.x = window.innerWidth + 8;
      if(s.x > window.innerWidth + 8) s.x = -8;
      if(s.y < -8) s.y = window.innerHeight + 8;
      if(s.y > window.innerHeight + 8) s.y = -8;

  // twinkle - stronger and varied per-star for a lively field
  const flick = Math.sin((time * 0.0013 * s.flicker) + s.tw) * 0.45 + 0.65;
  const alpha = Math.min(1, s.alpha * flick);

      // Draw as a thin streak oriented by velocity + a tiny core
      const px = s.x; const py = s.y;
      // draw brighter stars when they are assigned to the name formation
      const targetDist = s.tx !== undefined ? Math.hypot(s.tx - s.x, s.ty - s.y) : 999;
      const focus = formingText || textFormed ? Math.max(0, 1 - targetDist / 72) : 0;
      const glowBoost = Math.min(0.55, focus * 0.55);
      const length = Math.max(1.2, s.baseSize * (1 + (1 - s.z) * 6) + focus * 0.9);
      const width = Math.max(0.45, s.baseSize * 0.18 * (0.8 + s.z*0.6) + focus * 0.9);
      const angle = Math.atan2(s.vy || 0.001, s.vx || 0.001);
      ctx.save(); ctx.translate(px,py); ctx.rotate(angle);
      const lg = ctx.createLinearGradient(-length*0.5,0,length*0.5,0);
      lg.addColorStop(0,'rgba(255,255,255,0)');
      lg.addColorStop(0.35, `rgba(255,255,255,${Math.min(1, alpha*0.18 + 0.04 + glowBoost)})`);
      lg.addColorStop(0.5, `rgba(255,255,255,${Math.min(1, alpha*0.75 + glowBoost)})`);
      lg.addColorStop(0.65, `rgba(255,255,255,${Math.min(1, alpha*0.18 + 0.02 + glowBoost*0.4)})`);
      lg.addColorStop(1,'rgba(255,255,255,0)');
      ctx.fillStyle = lg; ctx.beginPath();
      ctx.ellipse(0,0,length*0.9, width, 0, 0, Math.PI*2); ctx.fill();
      ctx.fillStyle = `rgba(255,255,255,${Math.min(1, alpha*1.05 + glowBoost*0.7)})`;
      ctx.beginPath(); ctx.ellipse(0,0, Math.max(0.6, width*0.9), Math.max(0.6, width*0.9),0,0,Math.PI*2); ctx.fill();
      ctx.restore();
    }
  }

  // METEOR SYSTEM - prominent, slow meteors with soft, diffused trails
  function spawnMeteor(active = false){
    // spawn from an edge with a tilted direction for cinematic streak
    const spawnEdge = Math.random();
    let x, y;
    if(spawnEdge < 0.33){ x = -80; y = rand(0, window.innerHeight); }
    else if(spawnEdge < 0.66){ x = window.innerWidth + 80; y = rand(0, window.innerHeight); }
    else { x = rand(0, window.innerWidth); y = -80; }
    const tx = rand(window.innerWidth*0.25, window.innerWidth*0.75);
    const ty = rand(window.innerHeight*0.25, window.innerHeight*0.75);
    const angle = Math.atan2(ty - y, tx - x) + rand(-0.28,0.28);
    const speedRange = active ? METEOR_SPEED_ACTIVE : METEOR_SPEED_IDLE;
    const speed = rand(speedRange[0], speedRange[1]);
    const vx = Math.cos(angle) * speed;
    const vy = Math.sin(angle) * speed;
    const size = rand(0.6,1.8);
    const tailLen = Math.round(rand(active ? 18 : 12, active ? 56 : 48));
    const life = rand(active ? METEOR_LIFE_ACTIVE[0] : METEOR_LIFE_IDLE[0], active ? METEOR_LIFE_ACTIVE[1] : METEOR_LIFE_IDLE[1]);
    const color = Math.random() > 0.4 ? '255,240,220' : '220,235,255';
    meteors.push({x,y,vx,vy,size,tailLen,life,age:0,color,trail:[]});
  }

  // start gathering: pull stars toward (tx,ty)
  function startGather(tx,ty){
    gathering = true;
    revealOnRelease = false;
    try{ document.body.classList.remove('heart-fine'); }catch(e){}
    gatherX = tx;
    gatherY = ty;
    // begin by forming the name text, then morph into the heart
    formingText = true; textFormed = false; formingHeart = false; heartFormed = false;
    // hide the magic button gracefully so only the animation remains
    if(magicButton) magicButton.classList.add('hidden');
    const cx = window.innerWidth/2; const cy = window.innerHeight/2;
    // generate text point cloud sized to viewport (one point per star)
    const textPoints = makeTextPoints(stars.length, NAME_TEXT, cx, cy, Math.min(window.innerWidth*0.82, 1200));
    for(let i=0;i<stars.length;i++){ const p = textPoints[i % textPoints.length]; stars[i].tx = p.x; stars[i].ty = p.y; }
    // subtle UI feedback while the user holds the button
    if(magicButton){ magicButton.classList.add('pressed','glowing'); magicButton.classList.remove('breathing'); }
    if(magicButton){ spawnGlowRing(cx, cy); }
  }

  // release gather: give stars outward impulse and optionally reveal letter when the name has formed
  function releaseGather(){
  gathering = false; formingHeart = false;
    if(magicButton){ magicButton.classList.remove('pressed'); }
    // pulse ring on release for a stronger visual climax
    if(magicButton){ const rect = magicButton.getBoundingClientRect(); const cx = rect.left + rect.width/2; const cy = rect.top + rect.height/2; spawnGlowRing(cx, cy); }
    // apply outward velocity to stars from gather point
    for(let s of stars){
      const dx = s.x - gatherX; const dy = s.y - gatherY; const d = Math.sqrt(dx*dx+dy*dy) + 0.0001;
      // gentler outward impulse with slight rotational component for elegance
      const base = (900 / (d + 60)) * (0.8 + Math.random()*0.55);
      const ang = Math.atan2(dy, dx) + (Math.sign((s.x - gatherX)) * 0.7 * Math.random());
      s.vx = Math.cos(ang) * base * 0.0011;
      s.vy = Math.sin(ang) * base * 0.0011 - (Math.random()*0.0008);
    }
    // if the user releases early before the heart has formed, scatter the stars
    if(!heartFormed){
      disperseStars();
      return;
    }
    if(revealOnRelease){
      revealOnRelease = false;
      for(let s of stars){
        const dx = s.x - window.innerWidth/2;
        const dy = s.y - window.innerHeight/2;
        const d = Math.sqrt(dx*dx + dy*dy) + 0.001;
        // gentler outward bloom so it doesn't feel like a heavy pop
        const speed = 0.0032 + (1 - s.z) * 0.0018;
        s.vx += (dx / d) * speed * 8;
        s.vy += (dy / d) * speed * 8;
      }
      // reveal the letter immediately to avoid perceived lag; stars will bloom subtly in background
      if(letterWrap) letterWrap.classList.add('show');
      // small deferred start for the typewriter so the UI can settle
      setTimeout(()=>{ startTypewriterIfNeeded(); }, 140);
    }
  }

  // gently disperse the heart back to randomized motion (used when closing)
  function disperseStars(){
    formingHeart = false; heartFormed = false; formingText = false; textFormed = false;
    try{ document.body.classList.remove('heart-fine'); }catch(e){}
    // clear assigned targets and give a soft random impulse so they spread
    for(let s of stars){
      delete s.tx; delete s.ty;
      // small randomized velocities scaled by depth
      const ang = Math.random() * Math.PI * 2;
      const speed = (0.6 + Math.random()*0.8) * (0.3 + s.z*0.9);
      s.vx = Math.cos(ang) * speed * 0.0009;
      s.vy = Math.sin(ang) * speed * 0.0009 - 0.0002;
    }
    // restore the magic button after dispersal
    if(magicButton) setTimeout(()=>{ magicButton.classList.remove('hidden'); }, 420);
  }

  // create heart-shaped point cloud (parametric heart)
  function makeHeartPoints(n, cx, cy, scale){
    const pts = [];
    for(let i=0;i<n;i++){
      const t = Math.PI * 2 * (i / n);
      // parametric heart (polar-like)
      const x = 16 * Math.pow(Math.sin(t),3);
      const y = 13 * Math.cos(t) - 5 * Math.cos(2*t) - 2 * Math.cos(3*t) - Math.cos(4*t);
      pts.push({x: cx + x * (scale/32), y: cy - y * (scale/32)});
    }
    // jitter and shuffle for natural look
    for(let p of pts){ p.x += rand(-8,8); p.y += rand(-8,8); }
    return pts;
  }

  // create point cloud for text by rendering to an offscreen canvas and sampling pixels
  function makeTextPoints(n, text, cx, cy, maxWidth){
    const w = Math.min(maxWidth || window.innerWidth * 0.78, window.innerWidth);
    const h = Math.min(Math.floor(w * 0.35), window.innerHeight * 0.4);
    const oc = document.createElement('canvas'); oc.width = Math.max(260, Math.floor(w)); oc.height = Math.max(120, Math.floor(h));
    const octx = oc.getContext('2d');
    octx.clearRect(0,0,oc.width, oc.height);
    const fontSize = Math.floor(oc.height * 0.82);
    octx.textAlign = 'center';
    octx.textBaseline = 'middle';
    octx.fillStyle = '#ffffff';
    octx.shadowColor = 'rgba(255,255,255,0.22)';
    octx.shadowBlur = 12;
    octx.lineWidth = Math.max(4, Math.floor(fontSize * 0.06));
    octx.strokeStyle = 'rgba(255,255,255,0.18)';
    octx.font = `900 ${fontSize}px "Dancing Script", "Poppins", serif`;
    octx.fillText(text, oc.width/2, oc.height/2 + oc.height*0.03);
    octx.strokeText(text, oc.width/2, oc.height/2 + oc.height*0.03);
    const data = octx.getImageData(0,0,oc.width, oc.height).data;
    const pts = [];
    const step = Math.max(1, Math.floor(Math.min(oc.width, oc.height) / 78));
    for(let y = 0; y < oc.height; y += step){
      for(let x = 0; x < oc.width; x += step){
        const idx = (y*oc.width + x) * 4 + 3;
        if(data[idx] > 128){
          const nx = cx - oc.width/2 + x;
          const ny = cy - oc.height/2 + y;
          pts.push({x: nx + rand(-3,3), y: ny + rand(-2.5,2.5)});
        }
      }
    }
    if(pts.length < Math.min(300, n*0.35)){
      const fine = Math.max(1, Math.floor(step/2));
      for(let y = 0; y < oc.height; y += fine){
        for(let x = 0; x < oc.width; x += fine){
          const idx = (y*oc.width + x) * 4 + 3;
          if(data[idx] > 128){ pts.push({x: cx - oc.width/2 + x + rand(-2,2), y: cy - oc.height/2 + y + rand(-2,2)}); }
        }
      }
    }
    if(pts.length === 0){
      const baselineY = cy; for(let i=0;i<n;i++){ pts.push({x: cx - (n/2) + i*6, y: baselineY + rand(-6,6)}); }
    }
    while(pts.length > n) pts.splice(Math.floor(Math.random()*pts.length),1);
    while(pts.length < n){ const p = pts[pts.length % Math.max(1, pts.length)]; pts.push({x: p.x + rand(-6,6), y: p.y + rand(-6,6)}); }
    return pts;
  }

  function drawTextGlow(){
    return;
  }

  function updateAndDrawMeteors(dt){
    if(!meteors.length) return;
  // clear trail canvas each frame to avoid persistent ghosting
  trailCtx.setTransform(1,0,0,1,0,0);
  trailCtx.clearRect(0,0,trailCanvas.width, trailCanvas.height);
  trailCtx.setTransform(DPR,0,0,DPR,0,0);
  trailCtx.globalCompositeOperation = 'lighter';

    for(let i = meteors.length - 1; i >= 0; i--){
      const m = meteors[i];
      m.age += dt;
      const tstep = dt * 0.0012;
      m.x += m.vx * tstep;
      m.y += m.vy * tstep;
      // record trail
      m.trail.unshift({x:m.x,y:m.y,age:m.age});
      if(m.trail.length > m.tailLen) m.trail.pop();

      const lifeRatio = 1 - (m.age / m.life);
      // draw trail to trailCtx with gradient falloff
      // draw only a few points of the trail to keep it short and subtle
      const maxDraw = Math.min(m.trail.length, 12);
      for(let j=0;j<maxDraw;j+=Math.max(1, Math.floor(maxDraw/6))){
        const p = m.trail[j];
        const jRatio = j / maxDraw;
        const fall = Math.pow(1 - jRatio, 2.2);
        const rad = Math.max(0.35, m.size * (1 + (1 - jRatio) * 1.2));
        const alpha = Math.max(0, Math.min(0.9, lifeRatio * 0.85 * fall * 1.1));
        const col = `rgba(${m.color}, ${alpha})`;
        trailCtx.beginPath(); trailCtx.fillStyle = col; trailCtx.arc(p.x, p.y, rad, 0, Math.PI*2); trailCtx.fill();
      }

      // subtle streak core using a thin line between newest points
      if(m.trail.length > 2){
        trailCtx.beginPath();
        trailCtx.moveTo(m.trail[0].x, m.trail[0].y);
        for(let k=1;k<Math.min(6, m.trail.length); k++) trailCtx.lineTo(m.trail[k].x, m.trail[k].y);
        trailCtx.strokeStyle = `rgba(${m.color}, ${Math.max(0.28, lifeRatio*0.8)})`;
        trailCtx.lineWidth = Math.max(0.5, m.size*0.45);
        trailCtx.lineCap = 'round'; trailCtx.stroke();
      }

      // draw head glow on main ctx for crispness
  const headAlpha = Math.max(0.65, lifeRatio);
  const headRad = Math.max(1.2, m.size*1.1);
  const rg = ctx.createRadialGradient(m.x,m.y,0,m.x,m.y, headRad*3);
  rg.addColorStop(0, `rgba(255,255,255,${headAlpha})`);
  rg.addColorStop(0.12, `rgba(${m.color}, ${headAlpha*0.42})`);
  rg.addColorStop(0.5, `rgba(${m.color}, ${headAlpha*0.09})`);
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(m.x,m.y, headRad*3,0,Math.PI*2); ctx.fill();

      if(m.age > m.life || m.x < -260 || m.x > window.innerWidth + 260 || m.y < -260 || m.y > window.innerHeight + 260){
        meteors.splice(i,1);
      }
    }
  }

  // shooting particles (sparkles / hearts) managed by JS
  function spawnGlowRing(x,y){
    const el = document.createElement('div');
    el.className = 'spark-ring';
    document.body.appendChild(el);
    const start = performance.now();
    const duration = 420;
    function step(now){
      const t = (now - start) / duration;
      if(t >= 1){ el.remove(); return; }
      const ease = 1 - Math.pow(1 - Math.min(1,t), 2.8);
      el.style.left = x + 'px'; el.style.top = y + 'px';
      el.style.opacity = String((1 - ease) * 0.36);
      el.style.transform = `translate(-50%,-50%) scale(${0.18 + ease * 2.6})`;
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function spawnHeart(x,y){
    const el = document.createElement('div');
    el.className = 'particle-heart';
    document.body.appendChild(el);
    // vary visual fidelity: smaller sizes and varied brightness for elegance
    const size = Math.round(rand(8,14));
    el.style.width = size + 'px'; el.style.height = size + 'px';
    const initialAlpha = rand(0.36, 0.95);
    el.style.opacity = String(initialAlpha);
    // subtle box-shadow proportional to size and alpha
    el.style.boxShadow = `0 0 ${Math.max(6, size*0.6)}px rgba(163,122,251,${0.18 * initialAlpha}), inset 0 0 ${Math.max(3, size*0.25)}px rgba(255,255,255,${0.28 * initialAlpha})`;
    const vx = rand(-0.28,0.28);
    const vy = rand(-0.9,-0.45);
    const drift = rand(-0.12,0.12);
    const life = rand(1600,2800);
    const start = performance.now();
    const startX = x; const startY = y;
    function step(now){
      const t = (now - start) / life;
      if(t >= 1){ el.remove(); return; }
      const ease = 1 - Math.pow(1 - t, 2.2);
      const px = startX + vx * (t*life*0.04) + Math.sin(t*12) * 5;
      const py = startY + vy * (t*life*0.028) - (t*48);
      el.style.left = px + 'px'; el.style.top = py + 'px';
      el.style.opacity = String(Math.max(0, initialAlpha * (1 - t * 1.04)));
      el.style.transform = `translate(-50%,-50%) scale(${0.7 + ease * 0.4}) rotate(${drift * 2.4}rad)`;
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function spawnSpark(x,y){
    const el = document.createElement('div'); el.className='particle-spark'; document.body.appendChild(el);
    // finer sparks: smaller and varying brightness
    const w = rand(2.2,4.2); const h = rand(0.8,1.6);
    el.style.width = w + 'px'; el.style.height = h + 'px';
    const initialAlpha = rand(0.28, 0.86);
    el.style.opacity = String(initialAlpha);
    el.style.filter = 'blur(0.45px)';
    const ang = rand(-Math.PI, Math.PI); const speed = rand(0.6,1.8);
    const vx = Math.cos(ang)*speed; const vy = Math.sin(ang)*speed - 0.55;
    const life = rand(360,820); const start=performance.now();
    const sx = x; const sy = y;
    function step(now){
      const t=(now-start)/life; if(t>=1){ el.remove(); return; }
      const eased = 1 - Math.pow(1 - t, 2.4);
      const px = sx + vx * eased * 200 + Math.sin(t * 22) * 4;
      const py = sy + vy * eased * 200 - t * 72;
      el.style.left = px+'px'; el.style.top = py+'px';
      el.style.opacity = String(Math.max(0, initialAlpha * (1 - t * 1.18)));
      el.style.transform = `translate(-50%,-50%) rotate(${ang}rad) scale(${0.5 + eased * 0.7})`;
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function spawnRainbowParticle(x,y){
    const el = document.createElement('div'); el.className='particle-rainbow'; document.body.appendChild(el);
    // delicate rainbow motes
    const rsize = rand(3,6);
    el.style.width = rsize + 'px'; el.style.height = rsize + 'px';
    const initialAlpha = rand(0.24,0.9);
    el.style.opacity = String(initialAlpha);
    el.style.filter = 'blur(0.7px)';
    const angle = rand(-Math.PI, Math.PI); const speed = rand(0.5,1.4);
    const vx = Math.cos(angle) * speed; const vy = Math.sin(angle) * speed - 0.42;
    const life = rand(480,980); const start = performance.now();
    const sx = x; const sy = y;
    function step(now){
      const t = (now - start) / life;
      if(t >= 1){ el.remove(); return; }
      const eased = 1 - Math.pow(1 - t, 2.6);
      const px = sx + vx * eased * 200 + Math.sin(t * 16) * 5;
      const py = sy + vy * eased * 200 - t * 64;
      el.style.left = px + 'px'; el.style.top = py + 'px';
      el.style.opacity = String(Math.max(0, initialAlpha * (1 - t * 1.06)));
      el.style.transform = `translate(-50%,-50%) scale(${0.5 + eased * 0.7})`;
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  // envelope open animation and particle burst
  function openEnvelope(){
    if(!envelope) return;
    envelope.disabled = true; // avoid multiple clicks
    // start gentle glowing and stop breathing for subtlety
    envelope.classList.add('glowing');
    envelope.classList.remove('breathing');
    // animate flap via class toggle
    envelope.classList.add('opening');
    // subtle background boost -> let loop detect and accelerate nebula subtly
    // use a modest boost so the tint change is gentle
    bgBoost = Math.max(bgBoost, 0.28); // will be decayed in loop

    // orchestrate a slow open (matching CSS 1.8s)
    setTimeout(()=>{
      envelope.classList.add('opened');
      letterClosedByUser = false;
      // lift the insert visually
      const insert = document.getElementById('insert'); if(insert) insert.style.opacity = '1';
      // reveal the letter
      letterWrap.classList.add('show');
      // spawn romantic particles
      const rect = envelope.getBoundingClientRect();
      const cx = rect.left + rect.width/2; const cy = rect.top + rect.height/2;
      for(let i=0;i<8;i++){ setTimeout(()=>spawnSpark(cx + rand(-30,30), cy + rand(-10,30)), i*120); }
      for(let i=0;i<10;i++){ setTimeout(()=>spawnHeart(cx + rand(-26,26), cy + rand(-6,22)), i*110); }
      // start typewriter after a short delay so composition looks natural
      setTimeout(()=>{ startTypewriterIfNeeded(); }, 680);
    }, 920);
  }

  // close letter
  function close(){
    // hide letter and reset envelope states
    letterClosedByUser = true;
    letterWrap.classList.remove('show');
    const insert = document.getElementById('insert'); if(insert) insert.style.opacity = '0';
    // cancel any ongoing typewriter run and disperse the heart back to the field
    typewriterToken++;
    disperseStars();
    setTimeout(()=>{
      if(envelope){
        envelope.disabled = false;
        envelope.classList.remove('opening');
        envelope.classList.remove('opened');
        envelope.classList.remove('glowing');
        envelope.classList.add('breathing');
      }
    }, 620);
  }

  if(envelope){ envelope.addEventListener('click', openEnvelope); }
  if(closeLetter){ closeLetter.addEventListener('click', close); }

  // wire magic button events
  if(magicButton){
    magicButton.addEventListener('mousedown', (e)=>{ e.preventDefault(); const r = magicButton.getBoundingClientRect(); startGather(r.left + r.width/2, r.top + r.height/2); });
    window.addEventListener('mouseup', ()=>{ if(gathering) releaseGather(); if(magicButton) magicButton.classList.remove('glowing'); });
    // touch support
    magicButton.addEventListener('touchstart', (e)=>{ e.preventDefault(); const t = e.touches[0]; startGather(t.clientX, t.clientY); }, {passive:false});
    window.addEventListener('touchend', ()=>{ if(gathering) releaseGather(); if(magicButton) magicButton.classList.remove('glowing'); });
  }


  // Typewriter message
  const MESSAGE = `Mi niña hermosa, sé que relativa y legalmente hablando no eres mi novia, pero al menos ya mi mente se lo cree y mi corazoncito se alegra de recordarlo. 
  
  Soy muy afortunado por eso y muchas cosas más gracias a ti.

Tú me cambiaste la vida, de verdad. Me hiciste sentir algo que no había sentido antes, me mostraste lo que es tener a alguien que te hace querer ser mejor cada día.

Gracias por quedarte, por entenderme, por quererme como soy. 

Muchas veces me pongo a pensar en todo lo que hemos vivido, y me doy cuenta que no hay más nada bonito que haberlo vivido contigo.

Todas las risas, las locuras, los dramas y inventos que hemos hecho, hacen parte de los recuerdos más bonitos que tengo en mi memoria. 

Cada momento contigo tiene algo especial, incluso los más simples, porque eres tú quien les da ese valor.

No sé cómo lo haces, pero hasta los días más difíciles se vuelven más fáciles cuando estoy contigo. 

Tu forma de ser, de reír, de molestarme y de hacerme sentir querido es algo que nunca quiero dejar de tener en mi vida.

Quiero que sepas que admiro muchísimo la persona que eres. Eres fuerte, inteligente, hermosa y tienes un corazón increíble. 

Cada día encuentro una razón nueva para quererte un poquito más, y eso me hace sentir muy feliz.

No sé qué nos depare el futuro, pero sí sé que, mientras pueda, quiero seguir creando recuerdos contigo, seguir acompañándote en tus buenos y malos momentos, celebrar tus logros, apoyarte cuando lo necesites y hacerte sonreír siempre que pueda.

Gracias por llegar a mi vida y por convertirte en una parte tan importante de ella. Ojalá nunca dudes de lo mucho que significas para mí, porque, aunque a veces me cueste expresarlo, te quiero con todo mi corazón. Y si algún día llegamos a ser algo mucho más que lo que somos ahora, así sea algo tan lindo como ser esposos, solo será ponerle nombre a algo que mi corazón ya decidió hace mucho tiempo.

Te amo, mi amor, más de lo que te imaginas. Mucho mucho muuucho. ❤️`;

  async function runTypewriter(){
    const el = document.getElementById('typewriter');
    if(!el) return;
    // capture token snapshot so this run can be canceled
    const myToken = typewriterToken;
    // clear and use paragraph nodes for better readability
    el.innerHTML = '';
    // split MESSAGE into paragraphs (blank-line separated). Collapse single newlines inside paragraphs to spaces.
    const paragraphs = MESSAGE.split(/\n\s*\n/).map(p => p.replace(/\n/g, ' ').trim()).filter(p => p.length > 0);
    const SPACE_DELAY = 18;
    const CHAR_DELAY = 52;

    for(let pi = 0; pi < paragraphs.length; pi++){
      if(typewriterToken !== myToken) return;
      const pNode = document.createElement('p');
      pNode.className = 'tw-paragraph';
      el.appendChild(pNode);
      const chars = Array.from(paragraphs[pi]);
      for(let i = 0; i < chars.length; i++){
        if(typewriterToken !== myToken) return;
        pNode.appendChild(document.createTextNode(chars[i]));
        const delay = (chars[i] === ' ' ? SPACE_DELAY : CHAR_DELAY);
        await new Promise(r => setTimeout(r, delay));
      }
      // short pause between paragraphs
      if(pi < paragraphs.length - 1){
        await new Promise(r => setTimeout(r, CHAR_DELAY * 11));
      }
    }
    // remove caret after finish
    const caret = document.querySelector('.typewriter-caret'); if(caret) caret.style.opacity = '0';
  }

  // Start the typewriter only once; subsequent opens only reveal the letter
  function startTypewriterIfNeeded(){
    if(letterClosedByUser) return;
    if(letterWrap) letterWrap.classList.add('show');
    if(typedOnce) return;
    typedOnce = true;
    typewriterToken++;
    runTypewriter();
  }

  // background boost multiplier used during the reveal
  let bgBoost = 0.0;

  // main loop
  let last = performance.now();
  function loop(now){
    const dt = now - last; last = now;
    // clear main canvas
    ctx.clearRect(0,0,window.innerWidth,window.innerHeight);
    // background
    drawBackground();
  // subtle parallax based on mouse + device tilt (mobile)
  const mx = (mouse.x - window.innerWidth/2) * 0.002;
  const my = (mouse.y - window.innerHeight/2) * 0.002;
  // device tilt adds a gentle offset; normalize gamma/beta to a small range
  const tiltX = deviceTilt.enabled ? (deviceTilt.gamma || 0) / 40 : 0;
  const tiltY = deviceTilt.enabled ? (deviceTilt.beta || 0) / 50 : 0;
  ctx.save(); ctx.translate((mx + tiltX) * 18, (my + tiltY) * 8);
    drawStars(dt);
    ctx.restore();

const messageVisible = letterWrap && letterWrap.classList.contains('show');
    const spawnChance = messageVisible ? METEOR_SPAWN_RATE_ACTIVE : METEOR_SPAWN_RATE;
    const maxMeteors = messageVisible ? METEOR_MAX_ACTIVE : METEOR_MAX_IDLE;
    // more frequent shooting stars while the message is visible, but still pause when gathering
    if(!gathering && Math.random() < spawnChance && meteors.length < maxMeteors){ spawnMeteor(messageVisible); }

    // update meteors and draw trails to trail canvas + heads to main canvas
    updateAndDrawMeteors(dt);

    // composite trail canvas over main canvas for glow
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(trailCanvas, 0, 0, window.innerWidth, window.innerHeight);
    ctx.restore();

    // while formingHeart, check completion: count stars close to their targets
    // while formingText, check completion to transition to heart
    if(formingText && !textFormed){
      let close = 0;
      for(let s of stars){ if(s.tx !== undefined){ const dx = s.tx - s.x; const dy = s.ty - s.y; if(Math.hypot(dx,dy) < 5 + (1 - s.z) * 6) close++; } }
      const pct = close / stars.length;
      if(pct > 0.92){ textFormed = true; formingText = false; console.log('text formed', pct);
        // if still holding, begin the heart formation after a short pause
        setTimeout(()=>{
          if(!gathering) return;
          const cx = window.innerWidth/2; const cy = window.innerHeight/2;
          const size = Math.min(window.innerWidth, window.innerHeight) * 0.36;
          const hpts = makeHeartPoints(stars.length, cx, cy, size);
          for(let i=0;i<stars.length;i++){ const p = hpts[i % hpts.length]; stars[i].tx = p.x; stars[i].ty = p.y; }
          formingHeart = true; heartFormed = false;
        }, 900);
      }
    }

    // while formingHeart, check completion: count stars close to their targets
    if(formingHeart && !heartFormed){
      let close = 0;
      for(let s of stars){ if(s.tx !== undefined){ const dx = s.tx - s.x; const dy = s.ty - s.y; if(Math.hypot(dx,dy) < 4 + (1 - s.z) * 6) close++; } }
      const pct = close / stars.length;
      // require a high proportion to trigger (95%) to feel like "absolutely all"
      if(pct > 0.95){ heartFormed = true; revealOnRelease = true; console.log('heart formed', pct); }
      // when heart finishes forming, switch to a finer particle style
      if(pct > 0.95){
        try{ document.body.classList.add('heart-fine'); }catch(e){}
      }
    }

    // slowly decay background boost so tint returns smoothly
    bgBoost = Math.max(0, bgBoost - dt * 0.00016);
    requestAnimationFrame(loop);
  }

  // init
  initStars();
  // prefill trail canvas with transparent black to avoid initial pop
  trailCtx.fillStyle = 'rgba(0,0,0,1)'; trailCtx.fillRect(0,0,window.innerWidth,window.innerHeight);
  requestAnimationFrame(loop);

  // accessibility: close letter with ESC
  window.addEventListener('keydown',(e)=>{ if(e.key === 'Escape') close(); });

})();


