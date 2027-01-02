// A one-way, user-initiated handoff. Only a verified trial origin receives the save.
export const trialOrigin='https://dongdong-racing-d7f40ss8ec605eb1-1594269917.tcloudbaseapp.com';
const source=location.origin==='https://aqi-maker.github.io';
const local=location.origin==='http://127.0.0.1:8461';
// Only offer transfers for the verified free term. Reconfirm domain control before extending.
const target=local?'http://localhost:8461':source&&Date.now()<Date.parse('2027-07-03T00:00:00+08:00')?trialOrigin:'';
import {storageName} from './records.js';
const message='cloud-rally/carry/3/';
const fields=['driver.key','league.driver','practice.garage','options','pb.0.1','pb.0.3','pb.1.1','pb.1.3'];
let stop;

export function transferPanel(){
 if(target)return '<button class="secondary" data-action="carry">带存档去试玩站 ↗</button>'+
   '<p id="carryStatus" role="status">腾讯云小范围试玩。首次打开须确认访问，原站存档保留。</p>';
 if(location.origin===trialOrigin||location.origin==='http://localhost:8461'){
    return '<p><b>已有原站存档？</b> 请用原来的浏览器打开原站，在「设置」里选「带存档去试玩站」。</p>';
 }
 return '';
}
export function sendSave(league){
 if(!target||window.top!==window)return;
 const status=document.getElementById('carryStatus');
 if(!status)return;
 const say=text=>{status.textContent=text};
 if(league.pending||league.settling||league.sending){
    say('还有成绩正在同步。请先联网完成结算，再带存档去新站。');return;
 }
 let snapshot;
 try{
    if(JSON.parse(localStorage.getItem(storageName('league.pending'))))throw Error();
    snapshot=Object.fromEntries(fields.map(k=>[k,JSON.parse(localStorage.getItem(storageName(k)))]));
    if(!/^[a-f0-9]{64}$/.test(snapshot['driver.key']))throw Error();
 }catch{say('无法读取完整存档，请先允许浏览器保存站点数据。');return}
 stop?.();
 const win=window.open(target+'/carry/','_blank');
 if(!win){say('请允许此站弹出新标签页，再点一次。');return}
 say('在新标签页阅读腾讯云提示后，确认车手信息。原站存档保留。');
 const channel=crypto.randomUUID();
 let offered=false,sent=false;
 function handle(e){
   if(e.origin!==target||e.source!==win)return;
   if(e.data?.type===message+'hello'&&!offered){
     offered=true;
     win.postMessage({type:message+'preview',channel,driver:snapshot['league.driver'],practice:snapshot['practice.garage']},target);
   }else if(offered&&e.data?.channel===channel){
     if(e.data.type===message+'accept'&&!sent){
       sent=true;
       win.postMessage({type:message+'save',channel,snapshot},target);
       snapshot=null;
     }else if(e.data.type===message+'done'&&sent){
       say('存档已转入。两个站共用全服车库和排名，练习记录各自保存。');finish();
     }else if(e.data.type===message+'cancel'){
       say('这次没有转入，原站存档保持不变。');finish();
     }
   }
 }
 function finish(){
    clearInterval(timer);window.removeEventListener('message',handle);snapshot=null;stop=null;
 }
 stop=finish;
 const until=Date.now()+180000;
 const timer=setInterval(()=>{
   if(win.closed||Date.now()>=until){
      say('如未完成，请允许弹窗并重新操作。原站存档保持不变。');finish();
   }
 },1200);
 window.addEventListener('message',handle);
}
// An already-open new-site menu must not write a stale guest over an imported driver.
window.addEventListener('storage',e=>{
 if(e.key===storageName('driver.key')&&e.newValue&&e.oldValue&&e.newValue!==e.oldValue)location.reload();
});
