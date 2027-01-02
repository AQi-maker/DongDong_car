import {H,Kart,clamp} from './motion.js';
import {Combo} from './timing.js';

// Lower 10 bits are actions, next four are an analog steering sample. Lengths
// encode runs of identical controls. The server never accepts a client score.
export const BOOST=8,USE=16,RESET=32,TAP=64,BASE=16384;
export function encode(input,prefs,actions){
 return ((7+Math.round(7*clamp(input.steer,-1,1)))<<10) |
  (input.brake?2:0)|(input.drift?4:0)|actions|
  (prefs.assist?256:0)|(prefs.combo?512:0);
}
export class Drive{
 constructor(kart,onBeat){
   this.k=kart;this.qte=new Combo(kart,onBeat);this.tick=0;this.offset=360;
   this.cmd={};this.tape=[];this.overflow=false;
 }
 push(word){
   const a=this.tape,i=a.length-1;
   if(i>=0&&a[i]%BASE===word)a[i]+=BASE;
   else if(a.length<12000)a.push(BASE+word);
   else this.overflow=true;
   this.step(word);
 }
 step(word){
   const k=this.k,x=this.cmd;
   x.steer=((word>>10)-7)/7;
   x.brake=!!(word&2);x.drift=!!(word&4);
   x.boost=!!(word&BOOST);x.item=!!(word&USE);x.reset=!!(word&RESET);
   k.prefs.assist=!!(word&256);
   k.step(x,H);
   const t=(this.offset+(++this.tick))*H;
   const enabled=!!(word&512);
   // Pre-update races advanced the beat tracker even while cues were hidden.
   this.qte.tick(t,enabled||!!k.manualItems);
   if(enabled&&(word&TAP))this.qte.hit(t);
 }
 packet(){return {offset:this.offset,tape:this.tape,steps:this.tick}}
}
export const elapsedMS=k=>Math.floor(k.time*1000+.0001);
export const peak100=k=>Math.round(k.peak*360);
export function validPacket(data,route,laps){
 if(!data||!Number.isInteger(data.steps)||data.steps<(route?12:57)*120*laps||data.steps>(route?140:410)*120*laps)return false;
 if(!Number.isInteger(data.offset)||data.offset<350||data.offset>1100||!Array.isArray(data.tape)||!data.tape.length||data.tape.length>12000)return false;
 let ticks=0;
 for(const n of data.tape){
   if(!Number.isSafeInteger(n)||n<BASE||n%BASE>=15360)return false;
   ticks+=Math.floor(n/BASE);if(ticks>data.steps)return false;
 }
 return ticks===data.steps;
}
export function verifyRun(track,laps,level,car,data,previousSpec=null){
 if(!validPacket(data,track.id,laps))return null;
 const k=new Kart(track,{laps,level,car}),d=new Drive(k),path=[];
 // Only the server may supply a legacy spec for an already issued ticket.
 if(previousSpec)Object.assign(k,previousSpec);
 d.offset=data.offset;
 let next=0;
 for(let block of data.tape){
   let n=Math.floor(block/BASE),word=block%BASE;
   while(n--){
     if(k.done)return null;
     d.step(word);
     if(k.started&&(k.time>=next||k.done)){
       path.push([k.time,k.s,k.u,k.angle,k.slip,k.z,k.pitch,k.roll,k.wheel,k.wheelSteer,k.lap]);
       next+=.1;
     }
   }
 }
 if(!k.done||k.splits.length!==laps||!Number.isFinite(k.peak+k.time))return null;
 return {ms:elapsedMS(k),peak:peak100(k),coins:k.coins,path};
}

// Only the winner's sampled vehicle poses are public. Do not send raw player inputs back.
// A 16-bit station measured in twelfths of a metre fits the entire 4.17 km route.
export function ghostBytes(path){
 const bytes=new Uint8Array(path.length*24),v=new DataView(bytes.buffer);
 for(let i=0;i<path.length;i++){
   const [t,s,u,a,slip,z,pitch,roll,wheel,steer,lap]=path[i],b=i*24;
   v.setUint32(b,Math.round(t*1000));v.setUint16(b+4,Math.round(s*12));
   v.setInt16(b+6,Math.round(u*1000));v.setInt16(b+8,Math.round(a*9800));
   v.setInt16(b+10,Math.round(slip*20000));v.setFloat32(b+12,z);
   v.setInt8(b+16,Math.round(pitch*100));v.setInt8(b+17,Math.round(roll*100));
   v.setFloat32(b+18,wheel);v.setInt8(b+22,Math.round(steer*300));v.setUint8(b+23,lap);
 }
 let result='';
 for(let j=0;j<bytes.length;j+=12288)result+=String.fromCharCode(...bytes.subarray(j,j+12288));
 return btoa(result);
}
export function decodeGhost(str){
 if(typeof str!=='string'||str.length>410000)throw Error('影车文件过大');
 const a=Uint8Array.from(atob(str),x=>x.charCodeAt(0));
 if(a.length%24||a.length<48)throw Error('影车记录不完整');
 const v=new DataView(a.buffer),trace=[];
 for(let i=0;i<a.length;i+=24){
   const row=[v.getUint32(i)/1000,v.getUint16(i+4)/12,v.getInt16(i+6)/1000,v.getInt16(i+8)/9800,
     v.getInt16(i+10)/20000,v.getFloat32(i+12),v.getInt8(i+16)/100,v.getInt8(i+17)/100,
     v.getFloat32(i+18),v.getInt8(i+22)/300,v.getUint8(i+23)];
   if(!row.every(Number.isFinite)||row[0]<(trace.at(-1)?.[0]||0))throw Error('影车轨迹异常');
   trace.push(row);
 }
 return trace;
}
