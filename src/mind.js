import * as T from '../lib/three.js';
import {Controller} from '../lib/mindar-image.prod.js';
import {overlay} from './plane.js';
import {config} from './config.js';

// Version-pinned MindAR 1.2.5. Schedule one detection/tracking pass per fresh
// camera frame without processVideo's duplicate-frame loop or second pose filter.
export async function start(s){
 const {signal,stage}=s;
 const video=document.createElement('video');video.muted=true;video.playsInline=true;video.autoplay=true;
 stage.append(video);
 const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30,max:30}}});
 const stop=()=>{stream.getTracks().forEach(t=>t.stop());video.srcObject=null};
 if(signal.aborted)return stop();signal.addEventListener('abort',stop,{once:true});
 video.srcObject=stream;await video.play();if(signal.aborted)return;
 s.camera(video);s.message('در حال آماده‌سازی ردیابی…');
 const response=await fetch(config.mind,{signal});if(!response.ok)throw Error('target');
 const data=await response.arrayBuffer();if(signal.aborted)return;
 const cap=Math.min(1,config.maxTrackingSide/Math.max(video.videoWidth,video.videoHeight));
 const W=video.width=Math.round(video.videoWidth*cap),H=video.height=Math.round(video.videoHeight*cap);
 const ctrl=new Controller({inputWidth:W,inputHeight:H,maxTrack:1});
 signal.addEventListener('abort',()=>{ctrl.stopProcessVideo();ctrl.worker.terminate();
   for(const list of [ctrl.tracker?.featurePointsListT,ctrl.tracker?.imagePixelsListT,ctrl.tracker?.imagePropertiesListT])list?.forEach(t=>t.dispose());
 },{once:true});
 ctrl.worker.onerror=()=>s.fail(Error('worker'));
 const {dimensions:[[ow,oh]]}=ctrl.addImageTargetsFromBuffer(data);
 const renderer=new T.WebGLRenderer({alpha:true,antialias:false,powerPreference:'high-performance'});
 stage.append(renderer.domElement);renderer.domElement.style.width=renderer.domElement.style.height='100%';
 const scene=new T.Scene(),camera=new T.PerspectiveCamera();
 const base=new T.Matrix4().fromArray(ctrl.getProjectionMatrix());
 const target=overlay(s,scene,camera,ow),transform=new T.Matrix4();
 const post=new T.Matrix4().makeScale(ow,ow,ow).setPosition(ow/2,oh/2,0);
 let raf,frame,previous,lock=null,streak=0,disabled=false,dirty=true;
 let quality=1, avg=0, samples=0;
 s.dirty=()=>{dirty=true};
 function resize(){
   const w=stage.clientWidth,h=stage.clientHeight;
   const cover=Math.max(w/W,h/H);
   camera.projectionMatrix.makeScale(W*cover/w,H*cover/h,1).multiply(base);
   camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
   renderer.setPixelRatio(quality*Math.min(devicePixelRatio||1,1.5,1380/Math.max(w,h)));dirty=true;
   renderer.setSize(w,h,false);
 }
 resize();window.addEventListener('resize',resize,{signal});
 video.addEventListener('resize',()=>{
   if(video.videoWidth && Math.abs(video.videoWidth/video.videoHeight-W/H)>.07&&!signal.aborted)s.restart();
 },{signal});
 signal.addEventListener('abort',()=>{disabled=true;cancelAnimationFrame(raf);video.cancelVideoFrameCallback?.(frame);renderer.dispose();renderer.forceContextLoss()},{once:true});
 const draw=()=>{if(!disabled)renderer.render(scene,camera)};
 s.repaint=draw;
 let lastTexture=-1;
 function tick(){if(disabled)return;raf=requestAnimationFrame(tick);if(target.mesh.visible&&(dirty||!s.film.paused)){
   if(dirty||!s.film.requestVideoFrameCallback||target.mesh.material.map.version!==lastTexture){
    draw();s.render();dirty=false;lastTexture=target.mesh.material.map.version;
   }
  }}
 function schedule(){
   if(disabled)return;
   if(video.requestVideoFrameCallback)frame=video.requestVideoFrameCallback(step);
   else frame=requestAnimationFrame(step);
 }
 async function step(){
   if(disabled)return;
   if(video.readyState<2||document.hidden||(!video.requestVideoFrameCallback&&previous===video.currentTime))return schedule();
   previous=video.currentTime;
   const t0=performance.now();let input;
   try{
     input=ctrl.inputLoader.loadInput(video);
     if(!lock){
       const found=await ctrl._detectAndMatch(input,[0]);
       if(found.targetIndex===0)lock=found.modelViewTransform;
     }
     if(lock&&!disabled)lock=await ctrl._trackAndUpdate(input,lock,0);
     if(disabled)return;
     if(lock){
       avg+=performance.now()-t0;
       if(++samples===50){
         const next=avg/samples>43 ? 0.8 : avg/samples<21 ? 1 : quality;
         if(next!==quality){quality=next;resize()}
         samples=0;avg=0;
       }
       if(++streak>=2)target.update(transform.fromArray(ctrl.getWorldMatrix(lock,0)).multiply(post));
     }else {streak=0;target.lost()}
     s.step();
   }catch(e){if(!disabled)s.fail(e);return}finally{input?.dispose()}
   schedule();
 }
 ctrl.dummyRun(video);s.ready();tick();schedule();
}
