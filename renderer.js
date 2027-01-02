import {smooth,mix,clamp,gateRaise,pendulum} from './motion.js';
import {basis,X,Y,Z,I,O,point,rotation,pivot,mm,at,dir,v3,add,unit,sub,mul,dot,shadowMatrix,visible} from './math.js';
import {assemble} from './director.js';
import {Effects} from './effects.js';
import * as shader from './shaders.js';
function link(gl,vertex,fragment){
 const p=gl.createProgram();
 for(let [source,kind] of [[vertex,gl.VERTEX_SHADER],[fragment,gl.FRAGMENT_SHADER]]){
   let sh=gl.createShader(kind);gl.shaderSource(sh,source);gl.compileShader(sh);
   if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));
   gl.attachShader(p,sh);gl.deleteShader(sh);
 }
 gl.linkProgram(p);
 if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
 const un={id:p};
 for(let j=0;j<gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);j++){
   const name=gl.getActiveUniform(p,j).name;un[name]=gl.getUniformLocation(p,name);
 }
 return un;
}
const isNear=(a,b,r)=>{let x=a[0]-b[0],y=a[1]-b[1],z=a[2]-b[2];return x*x+y*y+z*z<r*r};
const d2=(a,b)=>{let x=a[0]-b[0],y=a[1]-b[1],z=a[2]-b[2];return x*x+y*y+z*z};
const trans=m=>[m[3],m[7],m[11]];
function animate(g,o,k,clock){
 let m=o.m,phase=o.phase;
 switch(g.motion){
   case 'mill':return mm(m,rotation(Y,clock*.719+phase*.08));
   case 'horse':return mm(pivot(Z,clock*.459,g.root),m);
   case 'swing':return mm(m,rotation(Y,.123*Math.sin(clock*2.2+phase)));
   case 'gate':case 'pend':{
     if(o.track!==k.track){
       o.track=k.track;
       let [s,u]=k.track.nearest(m[3],m[7]);
       o.s=s;o.sign=Math.sign(u)||1;o.axis=dir(k.track.at(s));
       // The shortened pendants sway above the road and no longer obstruct the lane.
       if(g.motion==='pend'&&k.track.swing.length)o.s=k.track.swing.reduce((a,b)=>Math.abs(a-s)<Math.abs(b-s)?a:b);
     }
     let angle=g.motion==='gate'?gateRaise(o.s,k.s):pendulum(o.s,k.clock);
     return mm(m,rotation(o.axis,angle*o.sign));
   }
   default:{
     let a=m.slice();
     if(g.motion==='hop')a[11]+=.129*Math.max(0,Math.sin(4.03*clock+phase))**2;
     if(g.motion==='float'){a[11]+=.963*Math.sin(.712*clock+phase);a[7]+=.661*Math.cos(.421*clock+phase)}
     if(g.motion==='ride')a[11]+=.18*Math.sin(1.9*clock+phase);
     if(g.motion==='tram')a[3]=241+24*Math.sin(.302*clock);
     return a;
   }
 }
}
function kicked(g,k){
 if(g.link!==k.track){
   g.link=k.track;let best=1.061;g.marker=-1;
   if(g.motion==='ids')g.marker=+g.mode.split(':')[1+k.track.id];
   else k.track.obstacles.forEach(([s,u,w,l,type],i)=>{
     if(type!==0)return;
     const p=k.track.at(s,u);let d=(p.x-g.c[0])**2+(p.y-g.c[1])**2;
     if(d<best){best=d;g.marker=i}
   });
 }
 const hit=k.fallen.get(g.marker);
 if(!hit)return I;
 const t=k.clock-hit.t;
 if(t>(hit.hard?1.53:1.17))return null;
 const q=k.track.at(hit.s);
 if(hit.hard){
    let seed=g.marker*.78,sign=hit.side;
    const axis=unit([q.ty+.28*Math.sin(seed),-q.tx,.42*sign]);
    let a=pivot(axis,-t*(5.25+1.72*Math.cos(seed)),g.c);
    let out=sign*t*(5.1+1.21*Math.sin(seed)),forward=t*(hit.bomb?3.2:Math.min(13,hit.v*.29+2.7));
    a[3]+=q.tx*forward+q.ty*out;a[7]+=q.ty*forward-q.tx*out;
    a[11]+=t*((hit.bomb?9:7.9)+1.2*Math.sin(seed)-7.2*t)+forward*q.grade;
    return a;
 }
 let a=pivot([q.ty,-q.tx,0],-t*9.13,g.c);
 const ricochet=hit.side*(Math.min(5,1.82+hit.v*.094))*t;
 const thrust=Math.min(6.8,hit.v*.272+1.59)*t;
 a[3]+=q.tx*thrust+q.ty*ricochet;
 a[7]+=q.ty*thrust-q.tx*ricochet;
 a[11]+=Math.max(0,(4.67-4.9*t)*t)+thrust*q.grade-2*smooth(.935,1.17,t);
 return a;
}
class Batch{
 constructor(gl,m){
   this.tag=m.tag;this.mode=m.mode;this.motion=m.mode.split(':')[0];
   if(this.motion==='horse')this.root=m.mode.split(':')[1].split(',').map(Number);
   this.animated=!['static','garden'].includes(m.mode);
   let b=m.bbox;
   this.c=[(b[0]+b[3])/2,(b[1]+b[4])/2,(b[2]+b[5])/2];
   this.r=Math.sqrt(d2(this.c,b))+.012;
   this.parts=m.items.map(a=>{
     let scale=Math.max(a[0]*a[0]+a[4]*a[4]+a[8]*a[8],
       a[1]*a[1]+a[5]*a[5]+a[9]*a[9],a[2]*a[2]+a[6]*a[6]+a[10]*a[10]);
     return {m:a,c:point(a,this.c),r:this.r*Math.sqrt(scale),phase:a[3]*.865+a[7]*.72};
   });
   this.many=this.parts.length>1;
   this.count=new Uint32Array(2);
   this.lod=m.lod.map(({v,i,w,ni,space})=>{
     let vao=gl.createVertexArray();gl.bindVertexArray(vao);
     let vb=gl.createBuffer(),ib=gl.createBuffer();
     gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bufferData(gl.ARRAY_BUFFER,v,gl.STATIC_DRAW);
     gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,i,gl.STATIC_DRAW);
     const atr=(j,n,t,norm,stride,off)=>{gl.vertexAttribPointer(j,n,t,norm,stride,off);gl.enableVertexAttribArray(j)};
     atr(0,3,gl.UNSIGNED_SHORT,false,12,0);atr(1,2,gl.BYTE,true,12,6);atr(2,4,gl.UNSIGNED_BYTE,true,12,8);
     let x=null,buf=null;
     if(this.many){
       buf=gl.createBuffer();x=new Float32Array(12*this.parts.length);
       gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.bufferData(gl.ARRAY_BUFFER,x.byteLength,gl.STREAM_DRAW);
       for(let j=0;j<3;j++){atr(3+j,4,gl.FLOAT,false,48,16*j);gl.vertexAttribDivisor(3+j,1)}
     }
     gl.bindVertexArray(null);
     return {vb,ib,vao,n:ni,t:w===2?gl.UNSIGNED_SHORT:gl.UNSIGNED_INT,space,x,buf};
   });
   this.layer=this.tag==='hero'?1:this.tag==='road'?2:0;
 }
}
export class Painter{
 constructor(canvas){
   this.canvas=canvas;
   const gl=this.gl=canvas.getContext('webgl2',{alpha:false,antialias:true,depth:true,stencil:false,
     powerPreference:'high-performance',preserveDrawingBuffer:false,desynchronized:false});
   if(!gl)throw Error('此浏览器未开启 WebGL 2，请开启硬件加速或使用新版 Chrome、Edge 或 Safari。');
   this.env=link(gl,shader.worldVS,shader.worldFS);
   this.shadow=link(gl,shader.depthVS,shader.depthFS);
   this.air=link(gl,shader.skyVS,shader.skyFS);
   this.fx=new Effects(gl,link(gl,shader.spriteVS,shader.spriteFS));
   this.sun=unit([.337,-.502,.834]);this.sunTarget=null;this.shadowSize=0;
   this.tokens=new Map();this.flying=[];
   this.hero=[];this.ribbons=[];this.props=[];this.scenery=[];this.gardens=[];
   this.quality=2;this.calls=0;this.tris=0;this.instances=0;
   this.makeSun(1);
   gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);
   gl.disable(gl.CULL_FACE);gl.clearColor(.827,.927,1,1);
 }
 add(key,items){
    for(let x of items){
     const token=x.tag==='hero'&&['coin','magnet','bomb','shield','burst'].includes(x.mode);
     if(token)x.items=Array(48).fill(I);
     const g=new Batch(this.gl,x);
     g.key=key;
     if(token){g.layer=0;this.tokens.set(g.mode,g)}
     else if(g.tag==='opal')this.ribbons.push(g);
     else if(g.tag==='hero')this.hero.push(g);
     else if(g.tag==='garden')this.gardens.push(g);
     else if(g.parts.length)this.props.push(g);
     else this.scenery.push(g);
    }
    this.sunTarget=null;
 }
 makeSun(n){
   const gl=this.gl;
   if(n===this.shadowSize)return;
   if(this.map){gl.deleteTexture(this.map);gl.deleteFramebuffer(this.fb)}
   this.fb=gl.createFramebuffer();this.map=gl.createTexture();this.sunTarget=null;
   gl.bindTexture(gl.TEXTURE_2D,this.map);
   gl.texStorage2D(gl.TEXTURE_2D,1,gl.DEPTH_COMPONENT24,n,n);
   for(let [kind,value] of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],
       [gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE],[gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE],[gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL]])gl.texParameteri(gl.TEXTURE_2D,kind,value);
   gl.bindFramebuffer(gl.FRAMEBUFFER,this.fb);
   gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,this.map,0);
   gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);
   this.canShadow=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
   gl.bindFramebuffer(gl.FRAMEBUFFER,null);this.shadowSize=n;
 }
 submit(g,m=I,level=0,count=1){
    const gl=this.gl,u=this.program,l=g.lod[level],p=l.space;
    gl.bindVertexArray(l.vao);gl.uniform3f(u.origin,p[0],p[1],p[2]);gl.uniform3f(u.stepSize,p[3],p[4],p[5]);
    if(u===this.env)gl.uniform1i(u.layer,g.layer);
    if(g.many){
      gl.bindBuffer(gl.ARRAY_BUFFER,l.buf);gl.bufferSubData(gl.ARRAY_BUFFER,0,l.x,0,count*12);
      gl.drawElementsInstanced(gl.TRIANGLES,l.n,l.t,0,count);
    }else{
      if(m!==this.previous){
        gl.vertexAttrib4f(3,m[0],m[1],m[2],m[3]);gl.vertexAttrib4f(4,m[4],m[5],m[6],m[7]);gl.vertexAttrib4f(5,m[8],m[9],m[10],m[11]);
        this.previous=m;
      }
      gl.drawElements(gl.TRIANGLES,l.n,l.t,0);
    }
    this.calls++;this.tris+=l.n*count/3;this.instances+=count;
 }
  drawScenery(k,cam,t,casting=false){
    let quality=this.quality,r=this.sunTarget;
    let near=[17,28,42][quality],limit=this.range;
    let shadow=casting?this.lightRadius*1.48:0;
    for(let g of this.scenery){
      // Both junctions follow the chosen circuit's permanent collision rail.
      // A route change also resets the cached shadow map, including after a retry.
      if((g.tag==='snowgate'&&k.track.id!==1)||(g.tag==='islandgate'&&k.track.id!==0))continue;
      let cone=g.tag==='cone'||g.tag==='block';
      if(casting){
        if(g.tag==='road'||g.tag==='land'||cone||!isNear(g.c,r,shadow+g.r))continue;
      }else if(!visible(cam,g.c,g.r,cone?Math.min(limit,94):limit,2.36))continue;
      let detail=g.lod.length===1||isNear(g.c,casting?r:cam.eye,near*.83+g.r*.82)||g.tag==='road';
      let m=cone?kicked(g,k):I;
      if(m)this.submit(g,m,detail?0:1);
    }
    for(let i=0;i<2;i++){
     const list=i?this.gardens:this.props;
     for(let g of list){
      if(casting&&(g.motion==='pend'||g.motion==='gate'||g.motion==='tram'||g.motion==='horse'||g.motion==='mill'||g.motion==='float'))continue;
      let counts=g.count;counts[0]=counts[1]=0;
      let many=g.many;
      for(let o of g.parts){
        let max=i?([25,39,57][quality]+o.r*12):Math.min(limit,([43,60,84][quality]+o.r*27));
        if(casting){
           if(!isNear(o.c,r,Math.min(shadow,i?28:63)+o.r))continue;
        }else{
           let extra=g.motion==='horse'?14:g.motion==='tram'?26:g.animated?2.41:0;
           if(!visible(cam,o.c,o.r+extra,max,2.28))continue;
        }
        let m=g.animated?animate(g,o,k,t):o.m;
        let n=g.lod.length===1||isNear(o.c,casting?r:cam.eye,near+o.r*.926)?0:1;
        if(!many)this.submit(g,m,n);
        else{g.lod[n].x.set(m,12*counts[n]);counts[n]++}
      }
      for(let n=0;n<2;n++)if(counts[n])this.submit(g,null,n,counts[n]);
     }
    }
 }
 drawCar(car,model=0,glass=false){
   const u=this.program,gl=this.gl;
   for(let g of this.hero){
     if((g.mode==='glass4')!==glass)continue;
     let part=model!==4&&g.mode==='skin'+model?'body':g.mode,poses=car.pieces[part];
     if(!poses)continue;
     if(u===this.env)gl.uniform1i(u.trim,glass?4:part.startsWith('fender')||part.startsWith('hub')?model:0);
     for(let m of poses)this.submit(g,m);
   }
   if(u===this.env)gl.uniform1i(u.trim,0);
 }
 drawTokens(k,cam,t){
   for(let g of this.tokens.values())g.count[0]=0;
   const instance=(p,pos,roll,scale=1)=>{
     let g=this.tokens.get(p.kind);if(!g||g.count[0]>=48)return;
     const m=mm(basis([-p.ty,p.tx,0],[-p.tx,-p.ty,0],Z,pos),rotation(Z,roll));
     if(scale!==1)for(let i=0;i<12;i++)if(i%4!==3)m[i]*=scale;
     g.lod[0].x.set(m,g.count[0]++*12);
   };
   const bins=k.track.pickBins;
   for(let j=Math.max(0,Math.floor((k.s-9)/16));j<=Math.floor((k.s+88)/16);j++){
     for(const p of bins[j]||[]){
       if(Math.floor(p.s/16)!==j||p.s<k.s-6||p.s>k.s+86||k.taken.has(p.i)||!visible(cam,p.xyz,2,91))continue;
       const coin=p.kind==='coin',phase=t*3.78+p.s*.32;
       instance(p,add(p.xyz,Z,(coin?.92:1.27)+Math.sin(phase)*.114),coin?phase*.865:.32*Math.sin(t*1.87+p.i));
     }
   }
   this.flying=this.flying.filter(q=>{
      let f=(k.clock-q.start)/q.length;
      if(f>=1)return false;
      const a=add(q.p.xyz,Z,.94),b=add(this.car.o,Z,1.26);
      const pos=add(a,sub(b,a),smooth(0,1,f));pos[2]+=.88*Math.sin(Math.PI*f);
      instance(q.p,pos,t*10,1-.75*f*f);return true;
   });
   for(const g of this.tokens.values())if(g.count[0])this.submit(g,null,0,g.count[0]);
 }
 event(kind,k,v){
    if(kind==='coin'&&v&&k.magnet>0)this.flying.push({p:v,start:k.clock,length:.17+.01*Math.abs(v.s-k.s)});
    if(this.fx.puffs&&['finish','lap','hit','rail','cone','land','coin','pickup','smash','bomb'].includes(kind))this.fx.burst(kind,k,this.car?.rig);
 }
 reset(){
   this.flying=[];if(this.fx.puffs)this.fx.reset();this.sunTarget=null;this.car=null;
 }
 shade(k,cam,t,state){
   const gl=this.gl,u=this.shadow,quality=this.quality;
   let n=[1,1024,1536][quality];this.makeSun(n);
   const show=quality>0&&this.canShadow;this.lightRadius=quality>1?40:32;
   let far=add(this.car.o,dir(this.car.p.base),state.menu?0:11.31);
   const heroSun=state.menu||state.orbit;
   if(!show){this.lightVP=shadowMatrix(far,this.sun,24);return}
   if(this.sunTarget&&isNear(far,this.sunTarget,heroSun?3.62:quality>1?6.2:8.625)&&this.lastHeroShade===heroSun&&t-this.shadeTime<(heroSun?1.82:3.22))return;
   this.sunTarget=far;this.lastHeroShade=heroSun;this.shadeTime=t;
   this.lightVP=shadowMatrix(far,this.sun,heroSun?18:this.lightRadius);
   gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,null);
   gl.bindFramebuffer(gl.FRAMEBUFFER,this.fb);gl.viewport(0,0,n,n);
   gl.enable(gl.DEPTH_TEST);gl.depthMask(true);gl.clear(gl.DEPTH_BUFFER_BIT);
   gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(1.16,2.84);
   this.program=u;gl.useProgram(u.id);gl.uniformMatrix4fv(u.vp,false,this.lightVP);
   this.drawScenery(k,cam,t,true);
   if(heroSun)this.drawCar(this.car,k.car);
   gl.disable(gl.POLYGON_OFFSET_FILL);gl.bindFramebuffer(gl.FRAMEBUFFER,null);
 }
 paint(k,cam,t,dt,state={}){
   const quality=this.quality,gl=this.gl,a=this.air,u=this.env;
   this.calls=this.tris=this.instances=0;this.previous=null;
   this.range=[95,134,174][quality];this.car=assemble(k.track,k,t,state.showcase&&!state.comfort?.5+.5*Math.sin(t*1.503):k.burn);this.shade(k,cam,t,state);
   gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight);
   gl.disable(gl.BLEND);gl.depthMask(true);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
   gl.depthMask(false);gl.disable(gl.DEPTH_TEST);
   gl.useProgram(a.id);gl.bindVertexArray(null);
   gl.uniform3fv(a.axisX,mul(cam.x,cam.tanX));gl.uniform3fv(a.axisY,mul(cam.y,cam.tanY));
   gl.uniform3fv(a.fwd,cam.f);gl.uniform3fv(a.sun,this.sun);gl.uniform2f(a.bias,cam.offset,cam.vertical);
   gl.drawArrays(gl.TRIANGLES,0,3);
   gl.enable(gl.DEPTH_TEST);gl.depthMask(true);
   this.program=u;gl.useProgram(u.id);gl.uniformMatrix4fv(u.vp,false,cam.matrix);
   gl.uniformMatrix4fv(u.lightVP,false,this.lightVP);gl.uniform3fv(u.sun,this.sun);
   gl.uniform3fv(u.eye,cam.eye);gl.uniform1f(u.clock,t);gl.uniform1f(u.range,this.range);
   gl.uniform3fv(u.body,this.car.o);gl.uniform3fv(u.side,this.car.side);
   gl.uniform2f(u.texel,quality&&this.canShadow?1/this.shadowSize:0,quality>1?1:0);
   gl.uniform1f(u.ghost,0);
   gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,this.map);gl.uniform1i(u.sunMap,1);
   this.drawCar(this.car,k.car);this.drawScenery(k,cam,t);
   if(!state.menu&&!state.orbit)this.drawTokens(k,cam,t);
   const callsSolid=this.calls;
   gl.depthMask(false);gl.enable(gl.BLEND);
   this.fx.sky(cam,t,quality);
   gl.useProgram(u.id);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
   const see=this.ribbons.filter(g=>visible(cam,g.c,g.r,this.range,2.25));
   see.sort((a,b)=>d2(b.c,cam.eye)-d2(a.c,cam.eye));
   for(let g of see)this.submit(g);
   if(k.car===4)this.drawCar(this.car,4,true);
   this.rival=null;
   if(state.ghost){
     const g=assemble(k.track,state.ghost,t);
     if(visible(cam,g.o,2.76,88)){
       let a=smooth(.68,3,Math.sqrt(d2(g.o,this.car.o)))*smooth(83,58,Math.sqrt(d2(g.o,cam.eye)));
       if(a>.02){
         if(state.ghost.champion)this.rival=g;
         gl.enable(gl.CULL_FACE);gl.cullFace(gl.BACK);gl.depthMask(true);
         gl.uniform1f(u.ghost,(state.ghost.champion?.78:.51)*a);this.drawCar(g,state.ghost.car||0);
         if(state.ghost.car===4)this.drawCar(g,4,true);
         gl.uniform1f(u.ghost,0);
         gl.disable(gl.CULL_FACE);gl.depthMask(false);
       }
     }
   }
   this.fx.paint(cam,k,this.car.cab,dt,t,quality,state.comfort);
   gl.disable(gl.BLEND);gl.depthMask(true);gl.bindVertexArray(null);
   return callsSolid;
 }
}
