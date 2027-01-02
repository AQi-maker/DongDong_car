import {VERSION,RULES,cars,owns,remaining,garageState,validMask} from './racing.js';
import {read,write,demo,retireTrial} from './records.js';
import {elapsedMS,peak100,decodeGhost} from './drive.js';

// Public domain, no service credentials. The client knows only its own random driver key.
const local=['localhost','127.0.0.1'].includes(location.hostname);
const base=(local&&location.port==='8461'&&!location.search.includes('hosted-ranks')
  ?'http://127.0.0.1:8794':'https://cloudrally-ranks-aqi.artful-tang-1757.chatgpt.site')+'/api/race/';
const empty={level:1,owned:1,coins:0,completed:0,revision:0};
const label={expired:'本局凭证已失效',desync:'本局回放未通过校验',finish:'未能核对终点',input:'本局记录不完整',level:'车库状态已改变',car:'请重新选车',changed:'请刷新车库',laps:'累计完赛圈数不足',funds:'金币不足，请刷新车库',clock:'本局计时未通过校验',update:'游戏已更新，请刷新',empty:'还没有冠军',wait:'稍后再试'};
function driverKey(){
 let key=read('driver.key','');
 if(!/^[0-9a-f]{64}$/.test(key)){
   key=[...crypto.getRandomValues(new Uint8Array(32))].map(x=>x.toString(16).padStart(2,'0')).join('');
   write('driver.key',key);
 }
 return key;
}
retireTrial();
const key=driverKey();
async function api(action,data={},timeout=7200){
 const ctl=new AbortController(),id=setTimeout(()=>ctl.abort(),timeout);
 try{
   const r=await fetch(base+action,{method:'POST',body:JSON.stringify({...data,key,version:VERSION,rules:RULES,demo}),
    credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:ctl.signal});
   const v=await r.json();
   if(!r.ok||v.error){
     const e=Error(label[v.error]||'暂时无法连接全服榜');e.code=v.error;e.permanent=r.status>=400&&r.status<500&&r.status!==429;throw e;
   }
   return v;
 }catch(e){
   if(e.code&&typeof e.code==='string')throw e;
   throw Error('暂时无法连接全服榜');
 }finally{clearTimeout(id)}
}
function profile(raw){
 const valid=raw&&Number.isInteger(raw.level)&&raw.level>=1&&raw.level<=6&&(raw.owned==null||validMask(raw.owned))&&Number.isInteger(raw.coins)&&raw.coins>=0;
 return valid?garageState({...raw,completed:Number.isSafeInteger(raw.completed)&&raw.completed>=0?raw.completed:0}):{...empty};
}
export class League{
 constructor(prefs,onChange){
   this.prefs=prefs;this.changed=onChange;
   this.remote=profile(read('league.driver',null));this.online=false;
   this.local=profile(read('practice.garage',null));this.last='';this.busy=false;
   this.pending=read('league.pending',null);
 }
 get enabled(){return this.prefs.online!==false}
 get driver(){return this.enabled&&(this.online||this.busy&&this.remote.badge)?this.remote:this.local}
 get car(){const v=this.prefs.car;return owns(this.driver,v)?v:0}
 get status(){return !this.enabled?'本机练习':this.online?this.remote.badge:this.busy?'正在连接…':'离线练习'}
 apply(p){
   p=profile(p);
   if(p.revision>=this.remote.revision||p.badge!==this.remote.badge){this.remote=p;write('league.driver',p)}
   this.online=true;this.last='';this.changed();
 }
 async connect(){
   if(!this.enabled||this.busy)return;
   this.busy=true;this.changed();
   try{
     if(this.pending)await this.retry();
     this.apply(await api('profile',{},4800));
   }catch(e){this.online=false;this.last=e.message}
   finally{this.busy=false;this.changed()}
 }
 begin(k){
   const current={route:k.track.id,laps:k.laps,car:k.car,level:k.level};
   const rank=this.enabled&&(this.online||(k.level===this.remote.level&&owns(this.remote,k.car)));
   const run={current,rank,status:''};
   if(rank)run.ticket=(async()=>{
     try{
       // Wait for an unsettled receipt, but never gate the next ticket on a standings query.
       if(this.pending&&!(await this.retry()))return null;
       const got=await api('start',current,6800);
       this.apply(got.driver);return got.ticket;
     }catch(e){this.last=e.message;this.online=false;this.changed();return null}
   })();
   return run;
 }
 async finish(run,k,d){
   const body={...run.current,...d.packet(),ms:elapsedMS(k),peak:peak100(k),coins:k.coins};
   run.status='正在核对成绩…';
   const work=(async()=>{
     const ticket=await run.ticket;
     if(!ticket||d.overflow){
       const old=this.local;
       this.local={...old,coins:old.coins+k.coins,completed:old.completed+k.laps,revision:old.revision+1};
       write('practice.garage',this.local);
       run.status=(d.overflow?'记录过长':'本机练习')+' · 金币存入练习车库';this.changed();return;
     }
     this.pending={...body,ticket};write('league.pending',this.pending);
     const result=await this.retry();
     if(!result){run.status=this.pending?'成绩待同步 · 请重试':this.last;return}
     run.accepted=true;run.status='全服成绩已保存';
     this.board(k.track.id,k.laps,'time').then(b=>{
       if(b.mine){run.status='全服竞速第 '+b.mine.rank+' 名 · 共 '+b.count+' 人';this.changed()}
     }).catch(()=>{});
   })();
   this.settling=work;
   try{await work}finally{if(this.settling===work)this.settling=null;this.changed()}
 }
 async retry(){
   if(!this.pending)return true;
   if(this.sending)return this.sending;
   this.sending=(async()=>{
     let result=null;
     try{
       result=await api('finish',this.pending,18000);
       this.apply(result.driver);
     }catch(e){
       this.last=e.message;
       if(!e.permanent)return false;
     }
     this.pending=null;write('league.pending',null);
     return result;
   })();
   try{return await this.sending}finally{this.sending=null}
 }
 async unlock(id){
   if(this.settling)await this.settling;
   const p=this.driver,c=cars[id];
   if(!c||id===0||this.busy||this.buying||this.pending)throw Error('请稍后再试');
   if(owns(p,id))return;
   const need=remaining(p,id);
   if(need.laps)throw Error(label.laps);
   if(!need.ready)throw Error(label.funds);
   this.buying=true;
   try{
     if(this.online&&this.enabled){
       const next=await api('unlock',{car:id});
       this.apply(next);
     }else{
       this.local={...p,level:Math.max(p.level,c.level),owned:p.owned|(1<<id),coins:p.coins-c.price,revision:p.revision+1};
       if(!write('practice.garage',this.local)){this.local=p;throw Error('请允许浏览器保存车库')}
     }
   }finally{this.buying=false}
   this.changed();
 }
 async board(route,laps,kind){
   const info=await api('board',{route,laps,kind});
   if(!Array.isArray(info.top))throw Error('暂时无法连接全服榜');
   return info;
 }
 async champion(route,laps,kind){
   const info=await api('ghost',{route,laps,kind},12800);
   return {...info,time:info.ms/1000,trace:decodeGhost(info.trace),champion:true,kind,route,laps};
 }
}
