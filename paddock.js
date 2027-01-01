import {cars,costs,tuning,remaining} from './racing.js';
import {fmt} from './motion.js';
import {el,svg,display} from './hud.js';

function safe(text){
 const span=document.createElement('span');span.textContent=text;return span.innerHTML;
}
const speed=v=>(v/100).toFixed(2);
const fmtMs=x=>fmt(x/1000);
export function paddock({league,prefs,modal,closeSheet,challenge,preview,save,dialog}){
 let route=0,laps=1,kind='time',index=0,loading=false,requestId=0;
 const sheet=el('sheet');
 const active=()=>dialog()==='rank';
 function refresh(){
   const p=league.driver;
   el('garage').classList.toggle('available',!league.busy&&remaining(p).ready);
   display(el('levelMark'),'Lv.'+p.level);el('garage').title='车库 · '+p.coins+' 枚金币 · '+league.status;
   if(dialog()==='garage'&&!loading)drawGarage();
 }
 function garage(){
   index=league.car;modal('garage','车库','');drawGarage();
 }
 function drawGarage(note=''){
   const p=league.driver,price=costs[p.level],v=cars[index],unlock=v.level<=p.level;
   const model=tuning(Math.max(p.level,v.level),index);
   const opt=(n,i)=>'<button class="choice" aria-pressed="'+(index===i)+'" data-model="'+i+'" style="--chip:'+n.paint+'"><i></i>'+n.name+'<small>'+(i===league.car?'已装备':n.level<=p.level?n.type:'Lv.'+n.level+' 解锁')+'</small></button>';
   const meter=(name,value)=>'<div class="perf"><span>'+name+'</span><i><b style="width:'+Math.min(100,Math.round(value))+'%"></b></i></div>';
   const next=cars.find(c=>c.level===p.level+1),upgrade=remaining(p);
   const need=unlock?upgrade:remaining(p,v.level);
   const gaps=[need.laps&&need.laps+' 圈',need.coins&&need.coins+' 枚金币'].filter(Boolean).join('、');
   const target=unlock?(next?'解锁'+next.name:'升到 Lv.'+(p.level+1)):'解锁'+v.name;
   const hint=p.level===5?'车队已满级 · 四款赛车均已解锁':gaps?target+'还差 '+gaps:!unlock?'条件已满足，逐级升级即可解锁':next?'升级即可解锁「'+next.name+'」':'升级提升所有赛车性能';
   const busy=loading||league.busy||!!league.settling;
   preview(index);
   sheet.innerHTML='<div class="wallet"><b>Lv.'+p.level+'</b> '+svg('money')+' <strong>'+p.coins+'</strong><em>'+p.completed+' 圈</em><span>'+safe(league.status)+'</span></div>'+
     '<div class="cars">'+cars.map(opt).join('')+'</div>'+
     '<div class="specs">'+meter('极速',56+model.top*7.3)+meter('起步',55+model.launch*9)+meter('抓地',60+model.grip*8.8)+'</div>'+
     '<div class="garageNote" role="status">'+safe(note||(league.pending?'上一局待同步，联网后重试':hint))+'</div>'+
     '<div class="pair"><button class="secondary" data-choose '+(!unlock||busy?'disabled':'')+'>'+svg('check')+(index===league.car?'已装备':'装备赛车')+'</button>'+
     '<button class="gold" data-upgrade '+(!upgrade.ready||busy?'disabled':'')+'>'+(price?svg('money')+price+' 升级':'已满级')+'</button></div>'+
     (league.enabled&&(!league.online||league.pending)?'<button class="textBtn" data-network>重新连接全服</button>':'');
 }
 async function upgrade(){
   if(loading)return;
   const level=league.driver.level;loading=true;drawGarage('正在升级…');
   let info='';
   try{
     await league.upgrade();
     const newCar=cars.findIndex(c=>c.level===level+1);
     if(newCar>=0){prefs.car=index=newCar;save()}
     info='已升到 Lv.'+(level+1)+(newCar>=0?' · 获得'+cars[newCar].name:' · 赛车性能提升');
   }catch(e){info=e.message}
   loading=false;if(dialog()==='garage')drawGarage(info);
 }
 function entry(a,mode){
   const t=fmtMs(a.ms),s=speed(a.peak);
   return '<div class="rankingEntry'+(a.me?' you':'')+'"><b>'+a.rank+'</b><div>'+safe(a.badge)+(a.me?' <em>我</em>':'')+
    '<small>'+safe(cars[a.car]?.name??'赛车')+' · Lv.'+a.level+'</small></div><strong>'+(mode==='time'?t:s+' km/h')+
    '<small>'+(mode==='time'?s+' km/h':t)+'</small></strong></div>';
 }
 function ranks(r=prefs.route,l=prefs.laps,k='time'){
   route=r;laps=l;kind=k;
   modal('rank','全服榜','<div class="filterbar"><select aria-label="赛道选择" id="selRoute"><option value="0">五岛环游</option><option value="1">雪城短道</option></select>'+
    '<select id="selLaps" aria-label="比赛圈数"><option value="1">1 圈</option><option value="3">3 圈</option></select><button aria-label="刷新榜单" data-tab="reload">'+svg('retry')+'</button></div>'+
    '<div class="rankTabs"><button data-tab="time">'+svg('time')+'竞速榜</button><button data-tab="speed">'+svg('rush')+'极速榜</button></div>'+
    '<div id="rankRows" tabindex="0"></div><div id="mine" role="status"></div><button class="gold" id="duel" data-duel>'+svg('ghost')+'挑战冠军影车</button>');
   el('selRoute').value=String(route);el('selLaps').value=String(laps);
   el('selRoute').onchange=e=>{route=+e.target.value;list()};
   el('selLaps').onchange=e=>{laps=+e.target.value;list()};
   list();
 }
 async function list(){
   const token=++requestId,me=el('mine'),rows=el('rankRows'),duel=el('duel');
   for(const b of sheet.querySelectorAll('.rankTabs button'))b.setAttribute('aria-pressed',String(kind===b.dataset.tab));
   duel.disabled=true;duel.hidden=true;me.textContent='';rows.scrollTop=0;
   rows.innerHTML='<p class="center">正在加载全服成绩…</p>';
   try{
     if(league.settling)await league.settling;
     const board=await league.board(route,laps,kind);
     if(!active()||requestId!==token)return;
     if(!board.top.length){
       rows.innerHTML='<div class="emptyRank">'+svg('cup')+'<strong>冠军席位还空着</strong><span>第一个完赛的车手将留下冠军影车。</span></div>';
       me.textContent=league.enabled?'全服成绩会在完赛校验后更新':'本机练习不计入全服榜';
       duel.innerHTML=svg('flag')+'开跑挑战首榜';duel.dataset.duel='first';
     }else{
       rows.innerHTML=board.top.map(a=>entry(a,kind)).join('');
       const p=board.mine,lead=board.top[0];
       const gap=p?(kind==='time'?'差 '+((p.ms-lead.ms)/1000).toFixed(3)+' 秒':'差 '+speed(lead.peak-p.peak)+' km/h'):'';
       me.textContent=(p?'我 · 第 '+p.rank+' 名'+(p.rank===1?' · 当前冠军':' · '+gap):'尚未上榜')+'　共 '+board.count+' 人';
       duel.innerHTML=svg('ghost')+'挑战'+(kind==='time'?'竞速':'极速')+'冠军影车';duel.dataset.duel='leader';
     }
     duel.disabled=false;duel.hidden=false;
   }catch{
     if(!active()||requestId!==token)return;
     rows.innerHTML='<div class="emptyRank">'+svg('cup')+'<strong>榜单暂时无法连接</strong><span>请检查网络，仍可返回首页练习。</span><button class="secondary" data-tab="reload">重新加载</button></div>';
   }
 }
 async function duel(b){
   const token=++requestId;
   if(b.dataset.duel==='first'){challenge(route,laps,null);return}
   b.disabled=true;el('mine').textContent='正在下载本组冠军的驾驶轨迹…';
   try{
     const ghost=await league.champion(route,laps,kind);
     if(active()&&token===requestId)challenge(route,laps,ghost);
   }catch(e){
     if(active()&&token===requestId){el('mine').textContent=e.message;b.disabled=false}
   }
 }
 sheet.addEventListener('click',e=>{
   const b=e.target.closest('button');if(!b||b.disabled)return;
   const d=b.dataset;
   if(d.model!==undefined){index=+d.model;drawGarage();sheet.querySelector('[aria-pressed=true]')?.focus({preventScroll:true})}
   if(d.choose!==undefined){prefs.car=index;save();closeSheet()}
   if(d.upgrade!==undefined)upgrade();
   if(d.network!==undefined)league.connect();
   if(d.tab){if(d.tab!=='reload')kind=d.tab;list()}
   if(d.duel!==undefined)duel(b);
 });
 return {refresh,garage,ranks};
}
