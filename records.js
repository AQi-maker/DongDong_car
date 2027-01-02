import {VERSION} from './racing.js';
import {clamp,mix} from './motion.js';
// Demonstration drives have a separate guest identity and never replace a player's best.
export const demo=typeof location!=='undefined'&&new URLSearchParams(location.search).get('driver')==='demo';
const prefix=demo?'cloudkart.demo.v1.':'cloudkart.v1.';
// Persistent identity and settings are shared across seasons. Keep late writes
// from still-open trial tabs out of new balances, pending runs and local ghosts.
export const storageName=key=>prefix+(/^(?:pb\.|league\.|practice\.)/.test(key)?VERSION+'.':'')+key;
export function retireTrial(){
 try{
   for(const k of ['pb.0.1','pb.0.3','pb.1.1','pb.1.3','league.pending'])localStorage.removeItem(prefix+k);
   for(const k of ['league.driver','practice.garage']){
     const old=localStorage.getItem(prefix+k);
     if(!old)continue;
     if(localStorage.getItem(storageName(k))===null){
       const p=JSON.parse(old);
       if(p&&typeof p==='object')localStorage.setItem(storageName(k),JSON.stringify({...p,coins:0}));
     }
     localStorage.removeItem(prefix+k);
   }
   return true;
 }catch{return false}
}
export function read(key,base){
 try{return JSON.parse(localStorage.getItem(storageName(key)))??base}catch{return base}
}
export function write(key,value){
 try{localStorage.setItem(storageName(key),JSON.stringify(value));return true}catch{return false}
}
const id=(track,laps)=>'pb.'+track.id+'.'+laps;
export function best(track,laps){
 const record=read(id(track,laps),null);
 return record&&Number.isFinite(record.time)&&record.time>1?record:null;
}
export class Replay{
 constructor(k,champion=null){
   this.key=id(k.track,k.laps);this.best=best(k.track,k.laps);
   this.champion=champion;this.points=[];this.saved=false;this.pb=false;this.cursor=0;
   this.fields=['s','u','angle','slip','z','pitch','roll','wheel','wheelSteer'];
 }
 record(k){
   if(!k.started||this.points.length>8900)return;
   let i=this.points.length;
   if(i&&k.time-this.points[i-1][0]<.091&&!k.done)return;
   this.points.push([+k.time.toFixed(4),...this.fields.map(f=>+k[f].toFixed(4)),k.lap]);
 }
 update(k){
   this.record(k);
   if(this.best&&this.best.time<=k.time)return;
   this.pb=true;
   this.saved=write(this.key,{time:k.time,trace:this.points,car:k.car})||write(this.key,{time:k.time});
 }
 ghost(k){
   const target=this.champion||this.best;
   if(!k.started||!target?.trace?.length||k.time>=target.time)return null;
   const a=target.trace;
   if(k.time<a[0][0])return null;
   while(this.cursor+1<a.length-1&&k.time>a[this.cursor+1][0])this.cursor++;
   const x=a[this.cursor],y=a[this.cursor+1];
   if(!y||!Array.isArray(x)||!Array.isArray(y))return null;
   let f=clamp((k.time-x[0])/Math.max(.001,y[0]-x[0]),0,1);
   if(x.at(-1)!==y.at(-1)||Math.abs(y[1]-x[1])>9)f=0;
   let p={lap:x.at(-1),car:target.car||0,champion:!!this.champion,clock:k.clock,acc:0,spring:0,corner:0,steer:0,v:k.v,burn:0};
   for(let j=0;j<this.fields.length;j++){
     let v=mix(x[j+1],y[j+1],f);
     if(!Number.isFinite(v))return null;
     p[this.fields[j]]=v;
   }
   return p;
 }
}
