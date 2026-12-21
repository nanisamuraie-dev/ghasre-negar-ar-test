import {config} from './config.js';
const $=id=>document.getElementById(id),film=$('film'),viewer=$('viewer');
const params=new URLSearchParams(location.search);
let engine,session,mode='home',autoplay=true,locked=false,hideTimer,lossTimer,waitTimer,orientationTimer;
let report={},counts,startedAt=0,readyAt=0,camCallback,cam,rateTime;
const now=()=>performance.now();
const stamp=n=>[Math.floor((n||0)/60),Math.floor((n||0)%60)].map(x=>String(x).padStart(2,'0')).join(':');
const show=(id,visible)=>$(id).hidden=!visible;
const icon=(id,name,label)=>{const b=$(id);b.querySelector('use').setAttribute('href','#i-'+name);if(label)b.setAttribute('aria-label',label)};
function message(text=''){$('notice').textContent=text;show('notice',!!text)}
function choose(id){
 engine=id==='b'?'b':'a';for(const n of ['a','b'])$(n).setAttribute('aria-pressed',n===engine);
 $('engine').textContent=engine==='a'?'A · MindAR':'B · 8th Wall';
}
choose(params.get('engine')||config.defaultEngine);
document.querySelector('fieldset').hidden=!config.showSelector;
for(const n of ['a','b'])$(n).onclick=()=>{choose(n);const u=new URL(location.href);u.searchParams.set('engine',n);history.replaceState(null,'',u)};
function reveal(){
 clearTimeout(hideTimer);viewer.classList.remove('quiet');
 if(!film.paused && $('metrics').hidden && $('notice').hidden && (mode==='free'||locked))hideTimer=setTimeout(()=>viewer.classList.add('quiet'),4100);
}
viewer.addEventListener('pointerdown',reveal);viewer.addEventListener('focusin',reveal);
function ui(){
 const free=mode==='free';viewer.classList.toggle('free',free);show('stage',!free);
 show('home',mode==='home');show('viewer',mode!=='home');show('scan',mode==='scan'&&!locked);
 show('controls',free||locked);show('stats',!free||!!report.engine);
 $('swap').querySelector('span').textContent=free?'بازگشت به دوربین':'تماشا بدون عکس';
 icon('swap',free?'scan':'play');reveal();
}
function metrics(){
 const q=film.getVideoPlaybackQuality?.();
 if(q)report.droppedFilmFrames=q.droppedVideoFrames-(report.dropBase||0);
 const val=x=>x??'–';
 $('numbers').textContent=[report.engine||'',`Camera    ${report.camera||'–'}  ${val(report.cameraFPS)} fps`,
 `Poses/s   ${val(report.posesPerSec)}`,`First fix ${val(report.firstFixMs)} ms`,
 `Losses    ${report.losses||0}`,`Re-locks  ${report.relocks||0}`,`Video drops ${val(report.droppedFilmFrames)}`,`State     ${locked?'locked':mode}`].join('\n');
}
function camera(v){
 cam=v;report.camera=`${v.videoWidth}x${v.videoHeight}`;
 if(v.requestVideoFrameCallback){const next=()=>{if(cam!==v)return;counts.camera++;camCallback=v.requestVideoFrameCallback(next)};camCallback=v.requestVideoFrameCallback(next)}
}
setInterval(()=>{
 if(session&&counts){const t=now(),rate=1000/(t-rateTime);rateTime=t;
  if(cam?.requestVideoFrameCallback)report.cameraFPS=Math.round(counts.camera*rate);
  report.posesPerSec=Math.round(counts.pose*rate);report.renderCallsPerSec=Math.round(counts.render*rate);
  if(locked){report.samples=(report.samples||0)+1;report.sumRates=(report.sumRates||0)+report.posesPerSec;report.meanPoseRate=Math.round(10*report.sumRates/report.samples)/10}
  if(engine==='a')report.trackingPassesPerSec=Math.round(counts.step*rate);
  counts={camera:0,pose:0,step:0,render:0};
 }
 if(!$('metrics').hidden)metrics();
},1000);
function stats(open){show('metrics',open);$('stats').setAttribute('aria-expanded',String(open));metrics();reveal()}
$('stats').onclick=()=>stats($('metrics').hidden);
$('copy').onclick=async()=>{metrics();const result=JSON.stringify({...report,state:mode,locked},null,2);try{await navigator.clipboard.writeText(result);$('copy').textContent='گزارش کپی شد'}catch{prompt('متن گزارش را کپی کنید',result)}setTimeout(()=>$('copy').textContent='کپی گزارش تست',1800)};
function stop(){
 clearTimeout(lossTimer);clearTimeout(waitTimer);clearTimeout(orientationTimer);
 if(cam)cam.cancelVideoFrameCallback?.(camCallback);cam=null;
 const prev=session;session=null;prev?.abort();$('stage').replaceChildren();locked=false;
}
function fail(error){
 console.error(error);stop();film.pause();mode='error';ui();
 const str=`${error?.name} ${error?.message}`;
 message(/DENY|NotAllowed|Permission/i.test(str)?'اجازهٔ دوربین داده نشد. دسترسی دوربین را در تنظیمات مرورگر فعال کنید و دوباره وارد شوید.':
 /secure/i.test(str)?'برای دسترسی به دوربین، لینک HTTPS را در مرورگر اصلی گوشی باز کنید.':
 /NO_CAMERA|NotFound|NotReadable/i.test(str)?'دوربین در دسترس نیست. برنامه‌های دیگر دوربین را ببندید و دوباره امتحان کنید.':
 'ردیابی شروع نشد. در مرورگر اصلی گوشی دوباره تلاش کنید یا موتور دیگر را انتخاب کنید. امکان تماشا بدون عکس هم دارید.');
}
function loadMovie(){if(!film.getAttribute('src')||film.error){film.preload='auto';film.src=config.movie;film.load()}}
async function runFilm(){
 if(!(mode==='free'||locked)||!autoplay)return;
 try{await film.play()}catch(e){
  if(e.name==='AbortError'||mode==='home')return;
  if(!film.muted){film.muted=true;return runFilm()}
  if(!film.error)message('برای ادامه، دکمهٔ پخش را لمس کنید.');reveal();
 }
}
function begin(){
 stop();film.pause();loadMovie();autoplay=true;mode='loading';ui();message('دسترسی دوربین را تأیید کنید…');
 const ac=new AbortController();session=ac;
 startedAt=rateTime=now();readyAt=0;counts={camera:0,pose:0,step:0,render:0};
 report={engine:$('engine').textContent,viewport:`${innerWidth}x${innerHeight}`,losses:0,relocks:0,dropBase:film.getVideoPlaybackQuality?.().droppedVideoFrames||0};
 const valid=()=>session===ac;
 const s={stage:$('stage'),film,signal:ac.signal,camera,message,step:()=>counts.step++,render:()=>counts.render++,
  ready(){if(!valid()||readyAt)return;clearTimeout(waitTimer);readyAt=now();report.setupMs=Math.round(readyAt-startedAt);mode='scan';message();ui()},
  pose(){if(!valid())return;
    counts.pose++;clearTimeout(lossTimer);
    if(!locked){
      if(!readyAt)s.ready();
      if(report.firstFixMs==null)report.firstFixMs=Math.round(now()-readyAt);else report.relocks++;
      locked=true;message();ui();runFilm();
    }
  },
  lost(){if(!valid()||!locked)return;
    clearTimeout(lossTimer);lossTimer=setTimeout(()=>{if(!valid())return;report.losses++;locked=false;film.pause();message();ui()},config.pauseAfterLossMs);
  },
  restart(){clearTimeout(orientationTimer);orientationTimer=setTimeout(()=>{if(valid())begin()},250)},
  fail(e){if(valid())fail(e)}
 };
 if(!isSecureContext||!navigator.mediaDevices?.getUserMedia)return fail(Error('secure'));
 waitTimer=setTimeout(()=>s.fail(Error('timeout')),45000);
 message('در حال بارگذاری موتور…');
 const lib=engine==='a'?import('./mind.js'):import('./wall.js');
 lib.then(mod=>{if(valid()){message('برای شروع، دسترسی دوربین را تأیید کنید.');return mod.start(s)}}).catch(s.fail);
}
function free(){
 stop();loadMovie();mode='free';autoplay=true;message();ui();runFilm();
}
function returnHome(){
 stop();film.pause();mode='home';message();stats(false);ui();
 if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});
}
$('start').onclick=begin;$('watch').onclick=free;$('back').onclick=returnHome;
$('swap').onclick=()=>{if(mode==='free')begin();else free()};
$('play').onclick=()=>{if(film.paused){autoplay=true;message();runFilm()}else{autoplay=false;film.pause()}};
$('sound').onclick=()=>{film.muted=!film.muted;if(autoplay)runFilm()};
$('full').onclick=async()=>{
 if(mode!=='free')free();
 try{
   if(document.fullscreenElement)await document.exitFullscreen();
   else if(viewer.requestFullscreen)await viewer.requestFullscreen();
   else if(film.webkitEnterFullscreen)film.webkitEnterFullscreen();
   else throw Error('fullscreen');
 }catch{message('برای نمایش بزرگ‌تر، گوشی را افقی بگیرید.');setTimeout(()=>{if(mode==='free')message()},2700)}
};
$('seek').oninput=()=>{if(Number.isFinite(film.duration))film.currentTime=Number($('seek').value);reveal()};
film.ontimeupdate=()=>{$('elapsed').textContent=stamp(film.currentTime);$('seek').value=film.currentTime};
film.onloadedmetadata=()=>{$('end').textContent=$('length').textContent=stamp(film.duration);$('seek').max=film.duration};
film.onvolumechange=()=>icon('sound',film.muted?'mute':'sound',film.muted?'روشن کردن صدا':'قطع صدا');
film.onplay=()=>{icon('play','pause','توقف');reveal()};
film.onplaying=()=>{if(mode==='free'||locked){message();reveal()}else film.pause()};
film.onpause=()=>{icon('play','play','پخش');reveal()};
film.onended=()=>{autoplay=false;reveal()};
film.onerror=()=>{message('بارگذاری فیلم ممکن نشد. اتصال اینترنت را بررسی و دوباره تلاش کنید.');reveal()};
film.onwaiting=()=>{if(!film.paused&&(mode==='free'||locked)){message('در حال دریافت فیلم…');reveal()}};
document.addEventListener('visibilitychange',()=>{if(document.hidden){if(session)returnHome();else film.pause()}});
window.addEventListener('pagehide',returnHome);
