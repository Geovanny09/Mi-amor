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
  // text formation state (name first, then heart)
  let formingText = false;
  let textFormed = false;
  const NAME_TEXT = 'Anahí';

  // draw background gradient overlay (mauve/blue/pink) for depth
  function drawBackground(){
    // subtle radial glows
    const g = ctx.createLinearGradient(0,0,0,window.innerHeight);
    g.addColorStop(0,'rgba(90,24,160,0.06)');
    g.addColorStop(0.28,'rgba(24,8,48,0.16)');
    g.addColorStop(1,'rgba(0,0,6,0.85)');
    ctx.fillStyle = g; ctx.fillRect(0,0,window.innerWidth,window.innerHeight);
    // soft nebula blobs for depth
    const neb = ctx.createRadialGradient(window.innerWidth*0.22, window.innerHeight*0.18, 0, window.innerWidth*0.22, window.innerHeight*0.18, window.innerWidth*0.6);
    neb.addColorStop(0,'rgba(145,80,200,0.06)'); neb.addColorStop(1,'rgba(0,0,0,0)');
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
      // length influenced by depth: nearer stars slightly longer and brighter
      const length = Math.max(1.2, s.baseSize * (1 + (1 - s.z) * 6));
      const width = Math.max(0.45, s.baseSize * 0.18 * (0.8 + s.z*0.6));
      const angle = Math.atan2(s.vy || 0.001, s.vx || 0.001);
      ctx.save(); ctx.translate(px,py); ctx.rotate(angle);
      // gradient along streak
      const lg = ctx.createLinearGradient(-length*0.5,0,length*0.5,0);
      lg.addColorStop(0,'rgba(255,255,255,0)');
      lg.addColorStop(0.35, `rgba(255,255,255,${Math.min(1, alpha*0.18 + 0.04)})`);
      lg.addColorStop(0.5, `rgba(255,255,255,${Math.min(1, alpha*0.75)})`);
      lg.addColorStop(0.65, `rgba(255,255,255,${Math.min(1, alpha*0.18 + 0.02)})`);
      lg.addColorStop(1,'rgba(255,255,255,0)');
      ctx.fillStyle = lg; ctx.beginPath();
      ctx.ellipse(0,0,length*0.9, width, 0, 0, Math.PI*2); ctx.fill();
      // small crisp core
      ctx.fillStyle = `rgba(255,255,255,${Math.min(1, alpha*1.05)})`;
      ctx.beginPath(); ctx.ellipse(0,0, Math.max(0.6, width*0.9), Math.max(0.6, width*0.9),0,0,Math.PI*2); ctx.fill();
      ctx.restore();
    }
  }

  // METEOR SYSTEM - prominent, slow meteors with soft, diffused trails
  function spawnMeteor(){
    // spawn from an edge with a tilted direction for cinematic streak
    const spawnEdge = Math.random();
    let x, y;
    if(spawnEdge < 0.33){ x = -80; y = rand(0, window.innerHeight); }
    else if(spawnEdge < 0.66){ x = window.innerWidth + 80; y = rand(0, window.innerHeight); }
    else { x = rand(0, window.innerWidth); y = -80; }
    const tx = rand(window.innerWidth*0.25, window.innerWidth*0.75);
    const ty = rand(window.innerHeight*0.25, window.innerHeight*0.75);
  const angle = Math.atan2(ty - y, tx - x) + rand(-0.28,0.28);
  const speed = rand(160,320);
  const vx = Math.cos(angle) * speed;
  const vy = Math.sin(angle) * speed;
  // much smaller meteors visually
  const size = rand(0.5,1.6);
  // shorter tails and shorter life so no long persistent streaks
  const tailLen = Math.round(rand(12,48));
  const life = rand(700,2200);
    const color = Math.random() > 0.4 ? '255,240,220' : '220,235,255';
    meteors.push({x,y,vx,vy,size,tailLen,life,age:0,color,trail:[]});
  }

  // start gathering: pull stars toward (tx,ty)
  function startGather(tx,ty){
    // begin by forming the name text, then morph into the heart
    formingText = true; textFormed = false; formingHeart = false; heartFormed = false;
    // hide the magic button gracefully so only the animation remains
    if(magicButton) magicButton.classList.add('hidden');
    const cx = window.innerWidth/2; const cy = window.innerHeight/2;
    // generate text point cloud sized to viewport (one point per star)
    const textPoints = makeTextPoints(stars.length, NAME_TEXT, cx, cy, Math.min(window.innerWidth*0.82, 1200));
    for(let i=0;i<stars.length;i++){ const p = textPoints[i % textPoints.length]; stars[i].tx = p.x; stars[i].ty = p.y; }
    // subtle UI feedback
    if(magicButton){ magicButton.classList.add('pressed','glowing'); magicButton.classList.remove('breathing'); }
    for(let i=0;i<8;i++){ setTimeout(()=>spawnSpark(cx + rand(-18,18), cy + rand(-10,10)), i*90); }
  }

  // release gather: give stars outward impulse and show letter
  function releaseGather(){
  gathering = false; formingHeart = false;
    if(magicButton){ magicButton.classList.remove('pressed'); }
    // apply outward velocity to stars from gather point
    for(let s of stars){
      const dx = s.x - gatherX; const dy = s.y - gatherY; const d = Math.sqrt(dx*dx+dy*dy) + 0.0001;
      // gentler outward impulse with slight rotational component for elegance
      const base = (900 / (d + 60)) * (0.8 + Math.random()*0.5);
      const ang = Math.atan2(dy, dx) + (Math.sign((s.x - gatherX)) * 0.6 * Math.random());
      s.vx = Math.cos(ang) * base * 0.0009;
      s.vy = Math.sin(ang) * base * 0.0009 - (Math.random()*0.0006);
    }
    // small particle burst at center
    if(magicButton){ const rect = magicButton.getBoundingClientRect(); const cx = rect.left + rect.width/2; const cy = rect.top + rect.height/2; for(let i=0;i<14;i++){ setTimeout(()=>spawnHeart(cx + rand(-30,30), cy + rand(-20,20)), i*80); } }
    // after short delay show letter animation
    setTimeout(()=>{ letterWrap.classList.add('show'); startTypewriterIfNeeded(); }, 620);
  }

  // gently disperse the heart back to randomized motion (used when closing)
  function disperseStars(){
    formingHeart = false; heartFormed = false; formingText = false; textFormed = false;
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
    const h = Math.min( Math.floor(w * 0.35), window.innerHeight * 0.4);
    const oc = document.createElement('canvas'); oc.width = Math.max(200, Math.floor(w)); oc.height = Math.max(80, Math.floor(h));
    const octx = oc.getContext('2d');
    octx.clearRect(0,0,oc.width, oc.height);
    const fontSize = Math.floor(oc.height * 0.7);
    octx.fillStyle = '#ffffff';
    octx.textAlign = 'center';
    octx.textBaseline = 'middle';
    octx.font = `bold ${fontSize}px serif`;
    octx.fillText(text, oc.width/2, oc.height/2 + oc.height*0.03);
    const data = octx.getImageData(0,0,oc.width, oc.height).data;
    const pts = [];
    const step = Math.max(2, Math.floor(Math.min(oc.width, oc.height) / 90));
    for(let y = 0; y < oc.height; y += step){
      for(let x = 0; x < oc.width; x += step){
        const idx = (y*oc.width + x) * 4 + 3;
        if(data[idx] > 128){
          const nx = cx - oc.width/2 + x;
          const ny = cy - oc.height/2 + y;
          pts.push({x: nx + rand(-4,4), y: ny + rand(-3,3)});
        }
      }
    }
    if(pts.length < Math.min(200, n*0.25)){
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
  function spawnHeart(x,y){
    const el = document.createElement('div');
    el.className = 'particle-heart';
    document.body.appendChild(el);
    const vx = rand(-0.25,0.25);
    const vy = rand(-0.8,-0.4);
    const life = rand(2200,4200);
    const start = performance.now();
    const startX = x; const startY = y;
    function step(now){
      const t = (now - start) / life;
      if(t >= 1){ el.remove(); return; }
      const px = startX + vx * (t*life*0.06) + Math.sin(t*12)*6;
      const py = startY + vy * (t*life*0.04) - (t*80);
      el.style.left = px + 'px'; el.style.top = py + 'px';
      el.style.opacity = String(1 - t);
      el.style.transform = `translate(-50%,-50%) scale(${0.8 + t*0.6})`;
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function spawnSpark(x,y){
    const el = document.createElement('div'); el.className='particle-dot'; document.body.appendChild(el);
    const ang = rand(-Math.PI, Math.PI); const speed = rand(0.2,1.2);
    const vx = Math.cos(ang)*speed; const vy = Math.sin(ang)*speed - 0.6;
    const life = rand(600,1400); const start=performance.now();
    const sx = x; const sy = y;
    function step(now){
      const t=(now-start)/life; if(t>=1){ el.remove(); return; }
      const px = sx + vx * t * 220; const py = sy + vy * t * 220 - t*t*80;
      el.style.left = px+'px'; el.style.top = py+'px'; el.style.opacity = String(1 - t);
      el.style.transform = `translate(-50%,-50%) scale(${0.6 + t*0.8})`;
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
    // small background boost -> let loop detect and accelerate nebula subtly
    bgBoost = 1.0; // will be decayed in loop

    // orchestrate a slow open (matching CSS 1.8s)
    setTimeout(()=>{
      envelope.classList.add('opened');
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
    letterWrap.classList.remove('show');
    const insert = document.getElementById('insert'); if(insert) insert.style.opacity = '0';
    // cancel any ongoing typewriter run and disperse the heart back to the field
    typewriterToken++;
    disperseStars();
    setTimeout(()=>{ envelope.disabled=false; envelope.classList.remove('opening'); envelope.classList.remove('opened'); envelope.classList.remove('glowing'); envelope.classList.add('breathing'); }, 620);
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

  // global pointer handlers (also allow clicking anywhere)
  window.addEventListener('pointerdown', (e)=>{ if(!formingHeart){ startGather(e.clientX, e.clientY); } });
  window.addEventListener('pointerup', (e)=>{ if(formingHeart){
    // check if heart already formed - if yes, trigger reveal; otherwise trigger release
    if(heartFormed){ startTypewriterIfNeeded(); }
    else releaseGather();
    if(magicButton) magicButton.classList.remove('glowing');
  } });

  // Typewriter message
  const MESSAGE = `Mi amor, no puedo creer que ya haya pasado un año desde que empezamos todo esto.
Ha sido un año lleno de momentos, risas, abrazos, y sobre todo recuerdos que me han quedado para toda la vida.

Tú me cambiaste la vida, de verdad. Me hiciste sentir lo que es amar, lo que es tener a alguien que te hace querer ser mejor cada día.
Gracias por quedarte, por entenderme, por quererme como soy. 
Muchas veces me pongo a pensar en todo lo que hemos vivido, y me doy cuenta que no hay más nada bonito que haberlo vivido contigo.
Todavía recuerdo la primera vez que te vi llegando a la casa, yo todo nervioso y tu toda linda. Cuando estabamos caminando juntos, hablando de todas las cosas, esa sensación que tuve de que el mundo se hacía pequeño, y solo existíamos tú y yo. Simplemente no tengo las palabras para explicarlo.

Ese día supe que algo en mí había cambiado, que quería seguir caminando contigo, no solo por las calles, sino por la vida entera.
Yyy pues un año después, me doy cuenta de que no me equivoqué. 

Gracias por ser tú, por tu sonrisa que me desarma, por la forma en la que con tu sola presencia haces todo más bonito.
Este primer año contigo significa demasiado para mí, y espero la vida nos deje seguir sumando muchos más.
Te amo, mi amor, más de lo que te imaginas. ❤️`;

  async function runTypewriter(){
    const el = document.getElementById('typewriter');
    if(!el) return;
    // capture token snapshot so this run can be canceled
    const myToken = typewriterToken;
    // clear and use paragraph nodes for better readability
    el.innerHTML = '';
    // split MESSAGE into paragraphs (blank-line separated). Collapse single newlines inside paragraphs to spaces.
    const paragraphs = MESSAGE.split(/\n\s*\n/).map(p => p.replace(/\n/g, ' ').trim()).filter(p => p.length > 0);
    const SPACE_DELAY = 12;
    const CHAR_DELAY = 36;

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
        await new Promise(r => setTimeout(r, CHAR_DELAY * 8));
      }
    }
    // remove caret after finish
    const caret = document.querySelector('.typewriter-caret'); if(caret) caret.style.opacity = '0';
  }

  // Start the typewriter only once; subsequent opens only reveal the letter
  function startTypewriterIfNeeded(){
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

  // relatively rare, subtle meteors so they feel special (paused while gathering)
  if(!gathering && Math.random() < 0.003 && meteors.length < 2){ spawnMeteor(); }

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
        // assign heart targets after a short pause so text is readable
        setTimeout(()=>{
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
      if(pct > 0.95){ heartFormed = true; console.log('heart formed', pct);
        // small delay for visual settling then reveal
        setTimeout(()=>{ letterWrap.classList.add('show'); startTypewriterIfNeeded(); }, 420);
      }
    }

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


