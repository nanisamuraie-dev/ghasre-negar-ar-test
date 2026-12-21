import * as T from '../lib/three.js';
import {config} from './config.js';
let movieTexture;

// Work in normalized print coordinates, not in camera metres. A single gain is
// chosen from corner motion in CSS pixels so rotation and translation stay in sync.
export function overlay(session,scene,camera,trackedWidth) {
  const {film}=session;
  const [x,y,w,h]=config.region,[ow,oh]=config.original;
  // Keep one VideoTexture per movie, not one recursive frame callback per AR entry.
  const texture=movieTexture ??= new T.VideoTexture(film);
  if(film.readyState>=2)texture.needsUpdate=true;
  texture.colorSpace=T.SRGBColorSpace;
  texture.minFilter=T.LinearFilter;
  function crop(){
    const ratio=(film.videoWidth/film.videoHeight || 16/9)/(w/h);
    const rx=Math.min(1,1/ratio), ry=Math.min(1,ratio);
    texture.repeat.set(rx,ry);texture.offset.set((1-rx)/2,(1-ry)/2);
  }
  crop();film.addEventListener('loadedmetadata',crop,{signal:session.signal});
  const material=new T.MeshBasicMaterial({map:texture,toneMapped:false,side:T.DoubleSide,depthTest:false,depthWrite:false});
  const mesh=new T.Mesh(new T.PlaneGeometry(1,1),material);
  mesh.matrixAutoUpdate=false;mesh.visible=false;mesh.frustumCulled=false;
  scene.add(mesh);
  const local=new T.Matrix4().makeScale(w/trackedWidth,h/trackedWidth,1);
  local.setPosition((x+w/2-ow/2)/trackedWidth, (oh/2-y-h/2)/trackedWidth,0);
  // Both engines use the centre of a symmetric target. XR's CLI crops the
  // landscape print to 4:3; all XR coordinate units here are fractions of crop width.
  const next=new T.Matrix4(), vp=new T.Matrix4(),p=new T.Vector3();
  const samples=new Float64Array(8),prev=new Float64Array(8);
  let last=0, reject=0,hideId;
  function update(mat){
    if(session.signal.aborted)return;
    const now=performance.now(),dt=now-last;
    camera.updateMatrixWorld();
    next.multiplyMatrices(mat,local);
    vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(next);
    let sum=0;
    for(let i=0;i<4;i++){
      p.set((i&1)-.5,(i>>1)-.5,0).applyMatrix4(vp);
      if(!Number.isFinite(p.x+p.y+p.z)||Math.abs(p.x)>6||Math.abs(p.y)>6||Math.abs(p.z)>1.01){lost();return;}
      samples[2*i]=p.x*innerWidth*.5;samples[2*i+1]=p.y*innerHeight*.5;
      sum+=(samples[2*i]-prev[2*i])**2+(samples[2*i+1]-prev[2*i+1])**2;
    }
    const travel=Math.sqrt(sum/4),reset=!last||dt>210;
    // Wait one observation on very large, isolated jumps; never chase a stale pose.
    if(!reset && dt<70 && travel>Math.max(80,Math.min(innerWidth,innerHeight)*.25) && !reject){reject=1;return;}
    reject=0; clearTimeout(hideId);
    const motion=Math.min(1,Math.max(0,(travel-.55)/4.3));
    const tau=66*(1-motion)**2+2.5;
    const gain=reset||motion===1 ? 1 : 1-Math.exp(-Math.max(5,dt)/tau);
    for(let i=0;i<16;i++)mesh.matrix.elements[i]+=gain*(next.elements[i]-mesh.matrix.elements[i]);
    for(let i=0;i<8;i++)prev[i]+=gain*(samples[i]-prev[i]);
    mesh.matrixWorldNeedsUpdate=true;last=now;mesh.visible=film.readyState>=2;
    session.dirty?.();session.pose();
  }
  film.addEventListener('loadeddata',()=>{if(last){mesh.visible=true;texture.needsUpdate=true;session.dirty?.()}},{signal:session.signal});
  function lost(){
    if(!last||session.signal.aborted)return;
    last=0;session.lost();
    hideId=setTimeout(()=>{mesh.visible=false;session.repaint?.()},75);
  }
  session.signal.addEventListener('abort',()=>{
    clearTimeout(hideId);scene.remove(mesh);mesh.geometry.dispose();material.dispose();texture.dispose();
  },{once:true});
  return {update,lost,mesh};
}
