import {mix,smooth,clamp} from './motion.js';
import {add,mul,point,unit,cross,sub,dot,visible,rng,Z} from './math.js';

// A small handmade volume impostor atlas. Each puff is a union of lit spheres
// with octave noise to break up the outline. The 3-D placements come from the film.
function cloudsTexture(gl){
 const N=192,R=rng(24490),pixels=new Uint8Array(N*N*16),grid=new Float32Array(65536);
 for(let j=0;j<grid.length;j++)grid[j]=R();
 function noise(x,y){
   x+=512;y+=512;
   let i=Math.floor(x),j=Math.floor(y),u=x-i,v=y-j;
   u=u*u*(3-2*u);v=v*v*(3-2*v);
   let k=(i&255)+(j&255)*256;
   return mix(mix(grid[k],grid[(k+1)&65535],u),mix(grid[(k+256)&65535],grid[(k+257)&65535],u),v);
 }
 for(let variant=0;variant<4;variant++){
   let cx=R()*.31-.15,balls=[[cx,.14,.47+R()*.136],[-.48,-.11,.347],[.45,-.076,.376],[.05,-.23,.432]];
   for(let i=0;i<28;i++){
     let a=balls[i%4],ang=R()*6.283;
     balls.push([a[0]+Math.cos(ang)*a[2]*.75,a[1]+Math.sin(ang)*a[2]*.75,a[2]*(.28+R()*.32)]);
   }
   for(let i=0;i<N;i++)for(let j=0;j<N;j++){
    let x=(i+.5)/N*2-1,y=(j+.5)/N*2-1;
    const f=noise(x*9,y*9)*.46+noise(x*23,y*23)*.26+noise(x*48,y*48)*.156+noise(x*99,y*99)*.128;
    let q=x+(noise(y*7,x*8)-.5)*.081,w=y+(f-.5)*.143;
    let edge=-1,light=0;
    for(let b of balls){
      let a=q-b[0],t=w-b[1],dist=b[2]**2-a*a-t*t;
      if(dist>edge){
        edge=dist;light=(.31*t-.08*a+.088*Math.sqrt(Math.max(0,dist)))/b[2];
      }
    }
    let opacity=smooth(-.021,.062,edge+(f-.51)*.14)*smooth(1,.83,Math.max(Math.abs(x),Math.abs(y)));
    let shade=clamp(.858+y*.318+light*.53+(f-.5)*.51,0,1);
    let k=4*(i+(variant%2)*N+2*N*(j+(variant>>1)*N));
    pixels[k]=188+67*shade;pixels[k+1]=206+49*shade;pixels[k+2]=234+21*shade;pixels[k+3]=Math.round(255*opacity);
   }
 }
 const h=gl.createTexture();
 gl.bindTexture(gl.TEXTURE_2D,h);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,2*N,2*N,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
 gl.generateMipmap(gl.TEXTURE_2D);return h;
}
const ix=[0,1,2,2,1,3], white=[1,1,1],gold=[1,.764,.19],coral=[1,.218,.208],aqua=[.22,.928,1],rose=[1,.514,.692];
class Sheets{
 constructor(gl,program){
   this.gl=gl;this.program=program;this.data=new Float32Array(60*2048);this.k=0;
   this.buffer=gl.createBuffer();this.vao=gl.createVertexArray();
   gl.bindVertexArray(this.vao);gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
   gl.bufferData(gl.ARRAY_BUFFER,this.data.byteLength,gl.STREAM_DRAW);
   for(let [i,n,b] of [[0,3,0],[1,4,12],[2,3,28]]){
     gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,40,b);
   }
   gl.bindVertexArray(null);this.texture=cloudsTexture(gl);
 }
 quad(p,x,y,c,alpha,type){
   if(this.k+60>this.data.length||alpha<.007)return;
   let d=this.data;
   for(let j=0;j<6;j++){
     const n=ix[j],a=(n&1)*2-1,b=(n&2)-1;
     d[this.k++]=p[0]+x[0]*a+y[0]*b;d[this.k++]=p[1]+x[1]*a+y[1]*b;d[this.k++]=p[2]+x[2]*a+y[2]*b;
     d[this.k++]=c[0];d[this.k++]=c[1];d[this.k++]=c[2];d[this.k++]=alpha;
     d[this.k++]=a;d[this.k++]=b;d[this.k++]=type;
   }
 }
 dot(p,r,c,a,t=1){this.quad(p,mul(this.cam.x,r),mul(this.cam.y,r),c,a,t)}
 line(a,b,r,c,opacity,t=2,axis=null){
   let d=mul(sub(b,a),.5),p=add(a,d);
   const x=axis||unit(cross(d,this.cam.f));
   this.quad(p,mul(x,r),d,c,opacity,t);
 }
 flush(additive=false){
   if(!this.k)return;
   let gl=this.gl,p=this.program;
   gl.useProgram(p.id);gl.uniformMatrix4fv(p.vp,false,this.cam.matrix);
   gl.bindVertexArray(this.vao);gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
   gl.bufferSubData(gl.ARRAY_BUFFER,0,this.data,0,this.k);
   gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.texture);gl.uniform1i(p.atlas,0);
   gl.blendFunc(gl.SRC_ALPHA,additive?gl.ONE:gl.ONE_MINUS_SRC_ALPHA);
   gl.drawArrays(gl.TRIANGLES,0,this.k/10);
   this.k=0;
 }
}
export class Effects extends Sheets{
 init(clouds){
   this.clouds=clouds.map((v,i)=>({p:v.slice(0,3),w:v[3]*1.39,h:v[5]*1.231,layer:v[6],i,d:0}));
   this.puffs=[];this.tracks=[];this.last=null;this.step=0;
   let R=rng(8209);
   this.flakes=Array.from({length:694},()=>[R(),R(),R(),R()]);
   // High cumulus banks outside the circuit remain in the far field as the player moves.
   for(let j=0;j<56;j++){
     let angle=j*2.4,r=318+R()*55;
     this.clouds.push({p:[r*Math.cos(angle),r*Math.sin(angle),12+R()*151],w:65+R()*61,h:20+R()*29,layer:7,i:j,d:0});
   }
 }
 sky(cam,now,quality){
   this.cam=cam;
   let list=[];
   for(let q of this.clouds){
    let p=q.layer===7?add(cam.eye,q.p):q.p;
    if(!visible(cam,p,Math.max(q.h,q.w),414))continue;
    let v=sub(p,cam.eye),dist=Math.sqrt(dot(v,v));
    if(dist<q.w*.78+4||dist<12)continue;
    if(quality<1&&q.layer<=3&&dist>180&&(q.i%2))continue;
    q.d=dist;q.at=p;list.push(q);
   }
   list.sort((a,b)=>b.d-a.d);
   for(let q of list){
    let shift=Math.sin(now*.055+q.i*1.912);
    let p=add(q.at,cam.x,shift*q.w*.092);
    let fade=smooth(7,48,q.d-q.w*.83)*(q.layer===7?.628:1.-.44*smooth(215,390,q.d));
    this.quad(p,mul(cam.x,q.w),mul(cam.y,q.h),white,fade,9+q.i%4);
   }
   this.flush();
 }
 burst(kind,k,rig){
   if(!rig)return;
   if(kind==='bomb'&&k.blast){
      const s=k.blast.s,p=k.track.at(s);
      for(let j=0;j<58;j++){
        const a=j*.81,v=4+Math.random()*8;
        this.puffs.push({kind:j%3?'spark':'dust',p:[p.x,p.y,p.z+.8],vel:[Math.cos(a)*v,Math.sin(a)*v,2+Math.random()*9],c:j%3?gold:coral,t:0,life:.44+Math.random()*.39,r:.15+Math.random()*.41});
      }
      return;
    }
    if(kind==='coin'||kind==='pickup'){
      for(let j=0;j<7;j++)this.puffs.push({kind:'spark',p:point(rig,[(Math.random()-.5)*2.8,-.5,.9]),vel:[Math.random()*3-1.5,Math.random()*2,Math.random()*4+1],c:kind==='coin'?gold:aqua,t:0,life:.33,r:.066+Math.random()*.075});
      return;
    }
    let n=kind==='finish'||kind==='lap'?140:kind==='cone'?10:kind==='land'?24:22;
   let celebrate=kind==='finish'||kind==='lap';
   for(let j=0;j<n;j++){
    let dust=kind==='land',s=Math.random()<.5?-1:1;
    const p=point(rig,[s*(celebrate?4.52:1.02),celebrate?-4+Math.random()*4:dust?Math.random()*3-1.5:-.96,celebrate?1.37:.236]);
    let color=celebrate?[coral,aqua,gold,rose,white][j%5]:dust?white:Math.random()>.38?gold:coral;
    this.puffs.push({p,vel:[(Math.random()-.5)*(celebrate?9:6),(Math.random()-.5)*(celebrate?10:7),Math.random()*(celebrate?11:dust?1.31:3.77)+.23],
     c:color,t:0,life:celebrate?2.92:dust?.6:.51,kind:celebrate?'flag':dust?'dust':'spark',r:Math.random()*.076+.045});
   }
 }
 update(k,rig,dt,now,cam,lite){
   if(dt<=0)return;
   for(let p of this.puffs){
     p.t+=dt;
     p.p=add(p.p,p.vel,dt);p.vel[2]-=dt*(p.kind==='dust'?.21:8.92);
   }
   this.puffs=this.puffs.filter(p=>p.t<p.life);
   const skid=k.slide>.24&&k.v>7&&!k.air,tyres=[-1,1].map(s=>point(rig,[s*1.094,1.075,.041]));
   if(skid&&this.last){
     for(let i=0;i<2;i++){
       let d=sub(tyres[i],this.last[i]);
       if(dot(d,d)<16)this.tracks.push({a:this.last[i],b:tyres[i],t:now});
       if(!lite||this.step%2===0){
         this.puffs.push({kind:'dust',p:tyres[i],c:white,vel:[Math.random()-.5,Math.random()-.5,.56+Math.random()],t:0,life:.62,r:.197});
         this.puffs.push({kind:'spark',p:tyres[i],c:k.slideHold>.61?aqua:gold,vel:[Math.random()*3-1.5,Math.random()*3-1.5,Math.random()*2.19],t:0,life:.335,r:.062});
       }
     }
   }
   this.last=skid?tyres:null;this.step++;
   this.tracks=this.tracks.filter(t=>now-t.t<1.95);
 }
 paint(cam,k,rig,dt,now,quality,reduced){
   this.cam=cam;
   this.update(k,rig,dt,now,cam,quality<1);
   const petals=k.spot===10,winter=k.spot===0||k.spot>=12;
   const size=reduced?0:(petals||winter?(quality>0?494:234):82);
   const e=cam.eye;
   for(let j=0;j<size;j++){
    const f=this.flakes[j],span=petals?29:37;
    const repeat=(x,v)=>((x-v)/span+.5-Math.floor((x-v)/span+.5)-.5)*span;
    let dx=repeat(f[0]*span+.568*now,e[0]),dy=repeat(f[1]*span+Math.sin(now*.87+j),e[1]),dz=repeat(f[2]*span-now*(.47+f[3]*.54),e[2]);
    let z=cam.f[0]*dx+cam.f[1]*dy+cam.f[2]*dz;
    if(z<1.8||z>=span*.47)continue;
    let r=(.015+.032*f[3])*(petals?1.43:1);
    let p=[e[0]+dx,e[1]+dy,e[2]+dz];
    const a=smooth(1.8,5,z)*smooth(span*.471,span*.338,z);
    if(petals)this.quad(p,mul(cam.x,r*Math.sin(now*4+j)),mul(add(cam.y,cam.x,Math.sin(j+now)),r*.76),j%2?[1,.81,.88]:rose,a,8);
    else this.dot(p,r,white,a*.813,winter?8:7);
   }
   if(k.shield>0||k.magnet>0){
     for(let n=0;n<2;n++){
       if(n===0?!k.shield:!k.magnet)continue;
       const c=n?rose:aqua;let prev;
       for(let j=0;j<=40;j++){
         let a=j*Math.PI/20+3*now+n;
         const pt=point(rig,[1.82*Math.sin(a),2.04*Math.cos(a),n?.47:1.14+.57*Math.cos(a*2+now*4)]);
         if(prev)this.line(prev,pt,.046,c,.91,2,Z);
         if(j%5===0)this.dot(pt,.088,c,.94,7);
         prev=pt;
       }
     }
     if(k.shield>0)this.dot(point(rig,[0,0,1.18]),2.34,aqua,.185,4);
   }
   if(k.blast&&k.clock-k.blast.at<.48){
     let f=(k.clock-k.blast.at)/.48,p=k.track.at(k.blast.s);
     this.dot([p.x,p.y,p.z+1],5.4*Math.sqrt(f),gold,(1-f)*.88,4);
   }
   for(let q of this.tracks)this.line(q.a,q.b,.131,[.086,.123,.202],.49*smooth(1.95,.56,now-q.t),2,unit(cross(sub(q.a,q.b),Z)));
   for(let p of this.puffs){
     let f=p.t/p.life;
     if(p.kind==='flag'){
       const a=now*8+p.r*124;
       this.quad(p.p,add(mul(cam.x,p.r*Math.sin(a)),cam.y,p.r*.45),mul(cam.y,p.r*.54),p.c,smooth(1,.76,f),0);
     }else if(p.kind==='dust')this.dot(p.p,p.r*(.79+f*2.94),p.c,(1-f)*.51);
     else this.dot(p.p,p.r,p.c,(1-f)*1.42,7);
   }
   for(let s of [-1,1]){
     const v=point(rig,k.car===4?[s*.39,2.227,.529]:[s*.477,1.596,.377]),power=k.burn;
     const rear=unit(sub(point(rig,[0,1,0]),point(rig,[0,0,0])));
     let hot=power*(.877+.094*Math.sin(now*137+s)+.073*Math.cos(now*57+s));
     if(power>.04){
       let end=add(add(v,rear,hot*(k.burst?4.3:2.831)),Z,.121*Math.sin(now*31+s)*power);
       this.line(v,end,.267*hot,k.burst?[.56,.27,1.]:[1,.55,.071],.957,3);
       this.line(v,add(v,sub(end,v),.618),.125*hot,k.burst?aqua:[1,.974,.51],1.,3);
       this.dot(add(v,rear,.268),.358*hot,gold,.82);
       this.dot(add(v,rear,.081),.136*hot,[1,1,.935],.907,8);
       for(let j=0;j<9;j++){
         let t=(now*3.62+j*.6415)%1,off=(.15+t*.26)*Math.sin(j*18+s);
         let pt=add(add(add(v,rear,t*power*3.42),cam.x,off),Z,t*.48*Math.cos(j));
         this.line(pt,add(pt,rear,.29),.021,t>.56?coral:gold,(1-t)*hot,2);
       }
     }
   }
   this.flush();
   if(k.burn>.04){
    for(let side of [-1,1]){
     this.dot(point(rig,k.car===4?[side*.39,2.43,.529]:[side*.477,1.826,.379]),.803,coral,k.burn*.32,5);
     this.dot(point(rig,k.car===4?[side*.39,2.88,.529]:[side*.477,2.264,.379]),.63,gold,k.burn*.25,4);
    }
    if(!reduced){
     for(let i=0;i<32;i++){
       let [x,y,t]=this.flakes[i],r=(now*1.4+t)%1,base=add(cam.eye,cam.f,2);
       const edge=add(mul(cam.x,Math.cos(x*6.283)*2*cam.tanX),cam.y,Math.sin(x*6.283)*2*cam.tanY);
       let start=add(base,edge,.704+r*.65);
       this.line(start,add(start,edge,.13+y*.226),.0026,white,k.burn*.37*smooth(0,.245,r),6);
     }
    }
   }
   this.flush(true);
 }
 reset(){this.last=null;this.tracks.length=0;this.puffs.length=0}
}
