import * as T from '../lib/three.js';
import {overlay} from './plane.js';
import {config} from './config.js';
let init;
function loadXR(){
 if(!init)init=new Promise((resolve,reject)=>{
   window.THREE={...T};
   window.addEventListener('xrloaded',()=>resolve(window.XR8),{once:true});
   const script=document.createElement('script');
   // The MIT build still calls its image-tracking chunk 'slam'. No world tracking.
   script.dataset.preloadChunks='slam';script.src=new URL('../lib/xr.js',import.meta.url).href;
   script.onerror=()=>reject(Error('xr'));document.head.append(script);
 });
 return init;
}
export async function start(s){
 const {signal,stage}=s;
 const [xr,res]=await Promise.all([loadXR(),fetch(config.wall,{signal})]);
 if(!res.ok)throw Error('target');const meta=await res.json();if(signal.aborted)return;
 meta.imagePath=new URL(meta.imagePath,document.baseURI).href;
 const cv=document.createElement('canvas');stage.append(cv);
 function size(){
  const w=stage.clientWidth,h=stage.clientHeight;
  const d=Math.min(devicePixelRatio||1,1.5,1380/Math.max(w,h));
  cv.width=Math.round(w*d);cv.height=Math.round(h*d);
 }
 size();window.addEventListener('resize',size,{signal});
 let plane,stream,ready=false,confirmed=false;
 const m=new T.Matrix4(),v=new T.Vector3(),q=new T.Quaternion(),scale=new T.Vector3();
 function pose({detail:d}){
  if(signal.aborted||!plane||d.name!==meta.name)return;
  // Wait for an update after each found event. A transient one-frame detection
  // must not restart the clip while the target is obscured.
  if(!confirmed){confirmed=true;return}
  plane.update(m.compose(v.copy(d.position),q.copy(d.rotation),scale.setScalar(d.scale)));
 }
 const pipe={name:'ghasr-negar',
  onStart:()=>{
    if(signal.aborted)return;
    const {scene,camera}=xr.Threejs.xrScene();
    const units=meta.properties.height;
    plane=overlay(s,scene,camera,units);
  },
  onCameraStatusChange:({status,reason,video,stream:feed})=>{
    if(status==='hasStream')stream=feed;
    if(signal.aborted){feed?.getTracks().forEach(t=>t.stop());return;}
    if(status==='hasVideo'){s.camera(video);s.message('در حال آماده‌سازی ردیابی…')}
    if(status==='failed')s.fail(Error(reason||'camera'));
  },
  onUpdate:()=>{if(ready&&!signal.aborted)s.render()},
  onException:e=>s.fail(e),
  listeners:[{event:'reality.imagescanning',process:()=>{if(!ready&&!signal.aborted){ready=true;s.ready()}}},
   {event:'reality.imagefound',process:pose},{event:'reality.imageupdated',process:pose},
   {event:'reality.imagelost',process:()=>{confirmed=false;plane?.lost()}}]
 };
 signal.addEventListener('abort',()=>{
   try{xr.stop()}catch{}try{xr.clearCameraPipelineModules()}catch{}
   stream?.getTracks().forEach(t=>t.stop());
 },{once:true});
 xr.XrController.configure({disableWorldTracking:true,imageTargetData:[meta]});
 xr.addCameraPipelineModules([xr.GlTextureRenderer.pipelineModule(),xr.Threejs.pipelineModule(),xr.XrController.pipelineModule(),pipe]);
 await xr.run({canvas:cv,allowedDevices:xr.XrConfig.device().ANY});
}
