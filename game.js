import {Circuit,Kart,H,clamp,fmt} from './motion.js';
import {Painter} from './renderer.js';
import {Director} from './director.js';
import {Drive,encode,BOOST,RESET,TAP} from './drive.js';
import {items} from './racing.js';
import {League} from './league.js';
import {transferPanel,sendSave} from './handoff.js?v=13';
import {paddock} from './paddock.js';
import {Soundtrack} from './sound.js';
import {Replay,read,write,best,demo} from './records.js';
import {el,svg,display,beatHUD,updateHUD} from './hud.js';
const game=el('game'),canvas=el('world'),body=document.body;
const overlay=el('overlay'),sheet=el('sheet'),label=el('title');
const worker=new Worker('./loader.js?v=9',{type:'module'});
const pointer=matchMedia('(pointer:coarse)');
// Past versions persisted combo:true even when the player had never opted in.
const {qteEnabled,...savedOptions}=read('options',{})||{};
const prefs={online:true,car:0,route:0,quality:'auto',laps:1,assist:true,ghost:false,map:true,orbit:true,comfort:matchMedia('(prefers-reduced-motion:reduce)').matches,mute:false,music:75,sfx:54,fps:false,touch:'auto',...savedOptions,combo:qteEnabled===true};
delete prefs.auto; // Remove legacy cruise control on the next settings save.
prefs.route=+!!prefs.route;prefs.laps=prefs.laps===3?3:1;
const pageQuery=new URLSearchParams(location.search);
if(pageQuery.has('course'))prefs.route=pageQuery.get('course')==='1'?1:0;
if(pageQuery.has('laps'))prefs.laps=pageQuery.get('laps')==='3'?3:1;
const sound=new Soundtrack(prefs),director=new Director(),pressed=new Set(),held=new Map();
let painter,tracks=[],kart,qte,replay,drive,currentRun,champion=null,pending=0,initial=true;
let touchSteer=0;const steering=new Map();
let menus;
const league=new League(prefs,()=>{
 if(!ready)return;
 menus.refresh();
 if(phase==='menu'&&kart&&dialog!=='garage')kart.car=league.car;
 if(dialog==='result')updateResult();
});
let phase='loading',dialog='',queued='',loaded=new Set(),sizes={},loadError='',fatal=false;
let then=0,worldTime=0,accum=0,orbitStart=0,go=0,countLeft=0,countMark=-1,toastEnd=0;
let lastFlash=0,finishTime=0,usingTouch=false,ready=false,dirty=true,lastSize='';
let scale=1,quality=2,perf={start:0,frames:0,slow:0,fast:0,fps:0};
const autoTouch=()=>pointer.matches||navigator.maxTouchPoints>0&&innerWidth<=960;
const gaming=()=>phase==='race'||phase==='countdown'||phase==='orbit';
function optionSave(){
 const {combo,...options}=prefs;
 write('options',{...options,qteEnabled:combo});
}
function showQTE(){
 el('taps').hidden=el('beatKey').hidden=!prefs.combo;
 if(!prefs.combo){
   pending&=~TAP;
   el('qte').hidden=true;
   body.classList.remove('beating');
   el('taps').firstElementChild.classList.remove('cue','down');
 }
}
showQTE();
function touchMode(force=false){
 usingTouch=prefs.touch==='on'||prefs.touch==='auto'&&(autoTouch()||force);
 body.classList.toggle('touch',usingTouch);
}
function showPhase(p){
 phase=p;body.dataset.screen=p;
 if(p!=='race'){el('toast').hidden=true;body.classList.remove('beating')}
 if(p!=='countdown'&&p!=='race')el('count').hidden=true;
 if(p!=='race')el('qte').hidden=true;
 dirty=true;
}
function toast(text,s=1.6){
 const node=el('toast');display(node,text);node.hidden=false;toastEnd=worldTime+s;
}
function blink(kind){
 if(prefs.comfort)return;
 el('flash').style.setProperty('--flash',kind==='hit'?'#ff4532':'#6fefff');
 lastFlash=worldTime+.235;
}
function setSound(){
 const b=el('audio');b.setAttribute('aria-label',prefs.mute?'开启声音':'静音');
 b.title=b.getAttribute('aria-label')+' (M)';
 b.firstElementChild.firstElementChild.setAttribute('href',prefs.mute?'#silent':'#volume');
 sound.adjust();
}
function clickSound(){sound.unlock();sound.event('ui')}
function mute(){
 sound.unlock();prefs.mute=!prefs.mute;setSound();optionSave();
}
function handleEvent(kind,v){
 if(kind==='finish'){finishTime=worldTime;replay.update(kart);release();showPhase('win')}
 else if(kind==='smash'){blink('hit');toast('撞飞路障 · 减速',.67)}
 else if(kind==='bomb'){blink('boost');toast('炸开路障！',.68)}
 else if(kind==='clearRoad')toast('前方已畅通',.72);
 else if(kind==='burst'){blink('boost');toast('超级加速！',.7)}
 else if(kind==='magnet'||kind==='shield')toast(items[kind].name+'生效 · '+items[kind].seconds+' 秒',.75);
 else if(kind==='lap')toast('第 '+kart.lap+' 圈  ·  '+fmt(v),2);
 else if(kind==='hit'||kind==='rail')blink('hit');
 else if(kind==='pad'||kind==='nitro')blink('boost');
 else if(kind==='reset'){toast('已返回赛道',1);director.reset();painter.reset()}
 if(painter)painter.event(kind,kart,v);
 if(kind!=='pickup')sound.event(kind,typeof v==='number'?v:0);
}
function setKart(){
 kart=new Kart(tracks[prefs.route],{...prefs,level:league.driver.level,car:league.car},handleEvent);
 replay=new Replay(kart,champion);
 drive=new Drive(kart,(kind,n)=>{if(prefs.combo)sound.event(kind,n)});qte=drive.qte;
 pending=0;
 director.reset();painter.reset();accum=0;countLeft=0;countMark=-1;
}
function selectCourse(id){
 if(!ready)return;
 prefs.route=id;optionSave();
 for(const e of document.querySelectorAll('[data-route]')){
   const route=+e.dataset.route,m=tracks[route].length*prefs.laps;
   e.setAttribute('aria-pressed',String(route===id));
   const distance=m<1000?Math.round(m)+' m':(m/1000).toFixed(2)+' km';
   display(e.querySelector('small'),(prefs.laps===3?'全程 ':'')+distance);
 }
 for(const e of document.querySelectorAll('[data-lap-count]'))e.setAttribute('aria-pressed',String(+e.dataset.lapCount===prefs.laps));
 // Keep explicit share links in sync with later menu selections, including settings and rank challenges.
 if(pageQuery.has('course')||pageQuery.has('laps')){
   pageQuery.set('course',String(id));pageQuery.set('laps',String(prefs.laps));
   const search='?'+pageQuery.toString();
   if(location.search!==search)history.replaceState(null,'',location.pathname+search+location.hash);
 }
 let record=best(tracks[id],prefs.laps);
 el('personal').hidden=!record;
 el('personal').lastElementChild.textContent=record?'个人最佳  '+fmt(record.time)+(prefs.laps===3?' · 3 圈':''):'';
 el('start').querySelector('span').textContent=prefs.laps===3?'开始三圈赛':'开始比赛';
 requestPacks(true);
 setKart();dirty=true;
}
function home(){
 sound.stop();release();closeDialog();champion=null;currentRun=null;showPhase('menu');selectCourse(prefs.route);menus.refresh();
 if(initial){
   initial=false;league.connect();
   const type=pageQuery.get('challenge');
   if(type==='speed'||type==='time')menus.ranks(prefs.route,prefs.laps,type);
 }else if(!league.online&&league.enabled)league.connect();
}
function start(){
 if(!ready)return;
 requestPacks(false);
 closeDialog();release();setKart();sound.start();currentRun=league.begin(kart);
 orbitStart=sound.time;go=orbitStart+(prefs.orbit&&!prefs.comfort?9:3);
 showPhase(prefs.orbit&&!prefs.comfort?'orbit':'countdown');
 perf.start=performance.now();perf.frames=0;
}
function skip(){
 if(phase!=='orbit')return;
 go=sound.time+3;showPhase('countdown');director.reset();
}
function need(){
 if(!loaded.has('garden'))return 'garden';
 if(kart.track.id){
   if(kart.s>28&&!loaded.has('snow'))return 'snow';
   if(kart.s>72&&!loaded.has('rain'))return 'rain';
   return '';
 }
 const s=kart.s;
 for(let [mark,key] of [[12,'rain'],[74,'candy'],[455,'bay'],[1133,'yarn'],[1860,'post'],[2450,'sakura'],[3020,'snow']])
   if(s>mark&&!loaded.has(key))return key;
 return '';
}
const launch=el('loadBox'),loadMeter=el('loadMeter');
const packNames={garden:'雪城街景',snow:'雪林弯道',rain:'彩虹桥',candy:'奶糖云堡',bay:'兔耳湾',yarn:'毛线小径',post:'纸箱工坊',sakura:'樱川夏祭'};
const transferred=Object.create(null);
let courseBytes=0,lastPercent=-1;
launch.classList.toggle('still',prefs.comfort);
function buffer(){
 launch.classList.remove('depart');
 launch.removeAttribute('aria-hidden');
 launch.classList.toggle('still',prefs.comfort);
 queued=phase;sound.pause();release();showPhase('buffer');progress();
}
function finishBuffer(){
 if(!queued||need())return;
 const p=queued;queued='';showPhase(p);
 launch.setAttribute('aria-hidden','true');
 if(document.hidden)pause();else sound.resume();
}
function progress(){
 if(phase!=='loading'&&phase!=='buffer')return;
 const boot=phase==='loading',key=boot?null:need();
 const weight=k=>sizes[k]?.[0]||0;
 const count=k=>loaded.has(k)?weight(k):Math.min(weight(k),transferred[k]||0);
 const total=boot?courseBytes+weight('kart')+weight('start'):weight(key);
 const bytes=boot?courseBytes+count('kart')+count('start'):count(key);
 const complete=boot?loaded.has('kart')&&loaded.has('start'):!key;
 const percent=complete?100:total?Math.min(99,Math.floor(100*bytes/total)):0;
 const loading=boot?(!courseBytes?'读取赛道':!loaded.has('kart')?'装配赛车':'布置起跑区'):'加载'+(packNames[key]||'前方赛道');
 const status=loadError||(complete?'准备就绪':loading);
 display(el('loadMsg'),status);
 const retry=el('retryLoad');
 retry.hidden=!loadError;
 if(loadError)display(retry,fatal?'重新加载':'重新尝试');
 launch.classList.toggle('problem',!!loadError);
 if(lastPercent!==percent){
   loadMeter.style.setProperty('--amount',percent+'%');
   loadMeter.setAttribute('aria-valuenow',String(percent));
   display(el('loadPercent'),percent+'%');
   lastPercent=percent;
 }
}
function enterMenu(){
 ready=true;progress();home();
 launch.setAttribute('aria-hidden','true');
 // Exit over the first rendered menu frame. Never put a timer in front of play.
 if(!prefs.comfort&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
   launch.classList.add('depart');
   setTimeout(()=>launch.classList.remove('depart'),420);
 }
}
function fail(reason,permanent=false){
 loadError=reason;fatal=permanent;
 launch.classList.remove('depart');
 launch.removeAttribute('aria-hidden');
 if(!ready||permanent){
   sound.stop();closeDialog();showPhase('loading');if(permanent)ready=false;
 }
 progress();
}
worker.onmessage=({data:m})=>{
 if(fatal)return;
 try{
  if(m.type==='transfer'){
    transferred[m.key]=Math.max(transferred[m.key]||0,m.received);
    if(phase==='loading'||phase==='buffer')progress();
    return;
  }
  if(m.type==='course'){
    courseBytes=m.courseBytes||0;
    sizes=m.info.files;tracks=m.info.courses.map((data,i)=>new Circuit(data,i));
    painter.fx.init(m.info.clouds);
  }else if(m.type==='mesh'){
    if(!loaded.has(m.key))painter.add(m.key,m.data);
    loaded.add(m.key);
    if(!ready&&loaded.has('kart')&&loaded.has('start'))enterMenu();
    if(queued)finishBuffer();
  }else if(m.type==='error'){console.warn(m.message);fail('赛道加载中断，请检查网络后重试。')}
  progress();
 }catch(e){console.error(e);fail('无法解包赛道。请刷新页面后重试。',true)}
};
worker.onerror=e=>fail('当前浏览器无法加载赛道，请使用新版浏览器。',true);
function requestPacks(menu){
 if(fatal||loaded.size>=10)return;
 if(loadError){
   loadError='';
   for(const key in transferred)if(!loaded.has(key))delete transferred[key];
   progress();
 }
 worker.postMessage({short:prefs.route,menu});
}
el('retryLoad').onclick=()=>{
 if(fatal)location.reload();
 else requestPacks(!ready);
};
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();fail('图形设备已暂停。请重新加载游戏。',true)});
function configure(){
 const auto=prefs.quality==='auto',phone=autoTouch();
 quality=auto?(phone?1:2):({low:0,medium:1,high:2}[prefs.quality]??1);scale=1;dirty=true;
 perf={start:performance.now(),frames:0,slow:0,fast:0,fps:0};lastSize='';
 el('meter').hidden=!prefs.fps;
}
function resize(){
 const w=game.clientWidth,h=game.clientHeight,phone=autoTouch();
 if(!w||!h)return;
 let cap=([610000,1110000,2190000][quality])*(phone?.79:1);
 let ratio=Math.min(devicePixelRatio||1,1.75,Math.sqrt(cap/(w*h)))*scale;
 const x=Math.round(w*ratio),y=Math.round(h*ratio);
 if(lastSize!==x+'x'+y){canvas.width=x;canvas.height=y;lastSize=x+'x'+y}
 if(dialog==='garage'){
   const panel=el('modal');
   director.garageEdge=w/h<1.08?1-panel.offsetTop/h:(panel.offsetLeft+panel.offsetWidth)/w;
 }
 painter.quality=quality;dirty=false;
}
function fps(t){
 let d=t-perf.start;
 perf.frames++;
 if(d<1100)return;
 let f=perf.frames/d*1000;perf.fps=f;
 if(prefs.fps)display(el('meter'),Math.round(f)+' FPS  ·  '+lastSize+'  ·  '+['流畅','均衡','精细'][quality]);
 if(!dialog&&gaming()&&prefs.quality==='auto'&&d<1700){
   perf.slow=f<44?perf.slow+1:0;perf.fast=f>56?perf.fast+1:0;
   if(perf.slow>=2||f<28){
     if(scale>.84)scale=.82;
     else if(quality>0){quality--;scale=.93}
     else if(scale>.66)scale=.65;
     perf.slow=0;dirty=true;
   }else if(perf.fast>=7&&scale<1){
     scale=Math.min(1,scale+.08);dirty=true;perf.fast=0;
   }
 }
 perf.start=t;perf.frames=0;
}
function closeDialog(){
 overlay.hidden=true;dialog='';body.dataset.dialog='';sheet.replaceChildren();document.activeElement?.blur();dirty=true;
}
function modal(type,title,html){
 dialog=type;body.dataset.dialog=type;label.textContent=title;dirty=true;sheet.innerHTML=html;overlay.hidden=false;el('modal').scrollTop=0;
 el('exit').hidden=type==='result';
 el('turnCar').hidden=type!=='garage';
 if(type==='garage')director.turn=director.yaw=-.7;
 const choice=sheet.querySelector('.gold')||el('exit');choice.focus({preventScroll:true});
}
function btn(action,text,icon,primary=false){
 return '<button class="'+(primary?'gold':'secondary')+'" data-action="'+action+'">'+svg(icon)+text+'</button>';
}
function row(a,b){return '<div class="row"><span>'+a+'</span><b>'+b+'</b></div>'}
const pair=(a,b)=>'<div class="pair">'+a+b+'</div>';
function pause(){
 if(!gaming()||dialog)return;
 sound.pause();release();
 pauseMenu();
}
function pauseMenu(){
 modal('pause','比赛暂停',
 '<p>'+kart.track.title+' · '+kart.location+' &nbsp; '+fmt(kart.time)+'</p>'+
 btn('resume','继续比赛','play',true)+
 pair(btn('settings','设置','gear'),btn('help','玩法','help'))+
 pair(btn('restart','重新开始','retry'),btn('home','回到首页','home'))+
 (phase==='race'?btn('return','回到赛道','flag'):'') );
}
function resume(){
 if(!gaming())return;
 closeDialog();release();sound.resume();then=performance.now();perf.start=then;perf.frames=0;
}
function closeSheet(){
 if(dialog==='rank'&&phase==='result')results();
 else if(dialog==='pause')resume();
 else if(dialog==='result')home();
 else if(gaming())pauseMenu();
 else{closeDialog();if(phase==='menu')selectCourse(prefs.route)}
}
function updateResult(){
 const stat=el('settle');
 if(!stat||!currentRun)return;
 display(stat,currentRun.status||'正在保存成绩…');
 const retry=el('retryScore');if(retry)retry.hidden=!league.pending||!!league.sending||!!league.settling;
}
async function retryScore(){
 const b=el('retryScore');if(!b||!league.pending)return;
 b.hidden=true;const run=currentRun;run.status='正在同步…';updateResult();
 const data=await league.retry();
 run.status=data?'全服成绩已保存':league.pending?'成绩待同步':league.last;
 updateResult();
}
function results(){
 sound.stop();showPhase('result');
 let head=replay.pb?(replay.best?'刷新纪录':'首次完赛'):'顺利完赛';
 let detail=kart.splits.length>1?row('最快单圈',fmt(kart.bestLap)):'';
 modal('result',head,
  '<div class="finishTime">'+fmt(kart.time)+(replay.saved?'<span class="record">个人最佳</span>':'')+'</div>'+
  row(kart.track.title+' · '+kart.laps+' 圈', (kart.track.length*kart.laps*.001).toFixed(2)+' km')+
  row('最快时速',(kart.peak*3.6).toFixed(2)+' km/h')+row('本局金币',svg('money')+' +'+kart.coins)+
  (prefs.combo?row('节拍四连',kart.combos+' 次'):'')+row('漂移距离',Math.round(kart.skidMeters)+' m')+detail+
  (replay.best?row('此前最佳',fmt(replay.best.time)):'')+
  (replay.pb&&!replay.saved?'<p>此浏览器无法保存个人纪录。</p>':'<p></p>')+
  (champion?'<div class="duelResult">'+(champion.kind==='time'?((kart.time<champion.time?'快 ':'慢 ')+Math.abs(kart.time-champion.time).toFixed(3)+' 秒'):('极速差 '+(kart.peak*3.6-champion.peak/100).toFixed(2)+' km/h'))+' · 对手 <span id="rivalName"></span></div>':'')+
  '<div class="standing"><span id="settle" role="status"></span><button id="retryScore" data-action="retryScore" hidden>重试</button><button data-action="rank">'+svg('cup')+'全服榜</button></div>'+
  '<div class="resultBtns">'+btn('restart','再跑一次','retry',true)+btn('home','回到首页','home')+'</div>');
 if(champion)display(el('rivalName'),champion.badge);
 updateResult();
}
function howTo(){
 const keyboard=(...words)=>words.map(w=>'<kbd>'+w+'</kbd>').join('');
 const r=(name,...keys)=>row(name,keyboard(...keys));
 modal('help','玩法说明',
   '<p>'+(prefs.route?'雪城短道走左侧，右侧彩虹桥已封闭。':'五岛环游每圈都从右侧上彩虹桥，左侧雪城捷径已封闭。绕过五座浮岛后回到雪城。')+'倒计时后自动全速前进。高速直冲急弯容易撞上外栏。蓝色弯道预告亮起时先准备，等黄色「左漂」或「右漂」出现再转向并按住漂移，出弯松手小喷。也可以先刹车再转向。撞飞硬路障会减速，氮气和爆发能减少速度损失。</p>'+
   (usingTouch?'<p><b>左手转向，右手漂移。</b>点击闪电消耗一格氮气。两侧按键可以同时按住。</p>':
    r('左右转向','A','D','←','→')+r('刹车','S','↓')+r('按住漂移，松开小喷','空格')+r('氮气加速','Shift')+r('回到赛道 / 暂停','R','Esc'))+
   '<p><b>漂移和加速带可以蓄氮。</b>过弯时按住漂移，出现“松开小喷”后松手，还能获得一段加速。</p>'+
   '<p><b>道具自动生效</b>　碰到就用。磁铁吸金币，炸弹清除前方路障，无敌可穿过障碍，爆发立即超级加速 1.08 秒。同类道具刷新时长，不同效果可以同时生效。</p>'+
   '<p><b>QTE 节拍挑战</b>　'+(prefs.combo?'菱形到亮格时，'+(usingTouch?'点右下角 QTE 或车顶横条':'按 '+keyboard('J'))+'。':'默认关闭，可在「设置」里开启。')+'连续命中四拍可获得一次额外氮气。</p>'+
   '<p><b>车库与全服榜</b>　跑完全程才结算。五岛每圈有 300 枚金币，短道有 90 枚。在车库里选中喜欢的赛车，达到圈数后可直接用金币解锁，无需先买其他车。各车性能固定。常速为无加速道具的平直路段极速，零百为静止至 100 km/h 的时间，转向与抓地以车库最佳值为 100。氮气和超级加速两行分别列出平路极速和时速 100 km/h 时的加速度。两条路线、两种圈数分别排名，可下载冠军影车同场挑战。</p>'+
   '<p><b>游客存档</b>　车手凭证保存在当前浏览器。清除站点数据后将无法找回原车库。关闭全服排名后，练习金币独立保存。</p>'+
   btn('back','知道了','check',true));
}
const labels={online:'全服排名与云端车库',quality:'画质',laps:'圈数',assist:'弯道辅助',ghost:'个人最佳影车',map:'小地图',orbit:'起跑环绕',combo:'QTE 节拍挑战',touch:'触控按键',comfort:'减少晃动',music:'钢琴配乐',sfx:'游戏音效',fps:'显示帧率'};
function pref(key,choices,disable=false){
 let val=prefs[key],attrs=' data-opt="'+key+'" '+(disable?'disabled':'');
 let input=choices?'<select'+attrs+'>'+choices.map(([v,t])=>'<option value="'+v+'"'+(val==v?' selected':'')+'>'+t+'</option>').join('')+'</select>':
    typeof val==='boolean'?'<input type="checkbox"'+attrs+(val?' checked':'')+'>':'<input type="range"'+attrs+' min="0" max="100" value="'+clamp(+val||0,0,100)+'">';
 return '<label class="pref"><span>'+labels[key]+'</span>'+input+'</label>';
}
function settings(){
 const racing=gaming();
 modal('settings','设置',
   pref('combo')+
   pref('quality',[['auto','自动'],['low','流畅'],['medium','均衡'],['high','精细']])+
   (!racing?pref('laps',[[1,'1 圈'],[3,'3 圈']]):'')+
   pref('music')+pref('sfx')+pref('assist')+pref('map')+
   (!racing?pref('online')+pref('orbit'):'')+pref('ghost')+pref('comfort')+
   pref('touch',[['auto','自动'],['on','显示'],['off','隐藏']])+pref('fps')+
   (!racing&&!demo?transferPanel():'')+
   '<p class="quiet">'+(sound.warning||'原创配乐《跳过云朵》 · 120 BPM')+'<br>联网完赛会提交本局驾驶操作。公开榜展示随机车手名、车型、等级和成绩，冠军可供影车挑战。车手凭证仅保存在此浏览器，清除站点数据会丢失。练习车库与全服车库独立。</p>');
}
sheet.addEventListener('input',e=>{
 let n=e.target,key=n.dataset.opt;if(!key||!Object.hasOwn(labels,key))return;
 prefs[key]=n.type==='checkbox'?n.checked:n.type==='range'||key==='laps'?+n.value:n.value;
 if(key==='quality'||key==='fps')configure();
 if(key==='touch')touchMode();
 if(key==='combo')showQTE();
 if(key==='online'&&prefs.online)league.connect();
 if(key==='music'||key==='sfx'){if(prefs[key]>0)prefs.mute=false;setSound()}
 if(key==='comfort'&&prefs.comfort&&phase==='orbit')skip();
 if(key==='online')menus.refresh();
 optionSave();
});
sheet.addEventListener('click',e=>{
 const cmd=e.target.closest('button')?.dataset.action;
 if(cmd)({resume,settings,carry:()=>sendSave(league),retryScore,rank:()=>menus.ranks(),help:howTo,restart:start,home,back:closeSheet,return:()=>{resume();pending|=RESET}})[cmd]?.();
});
menus=paddock({league,prefs,modal,closeSheet,save:optionSave,dialog:()=>dialog,
 preview:index=>{kart.car=index;dirty=true},
 challenge:(route,laps,ghost)=>{
   prefs.route=route;prefs.laps=laps;optionSave();champion=ghost;start();
 }});
el('ranks').onclick=()=>{clickSound();menus.ranks()};
el('garage').onclick=()=>{clickSound();menus.garage()};
el('exit').onclick=closeSheet;
let orbitDrag=null;
el('turnCar').onclick=()=>{clickSound();director.turn-=Math.PI};
overlay.onpointerdown=e=>{
 if(dialog!=='garage'||e.target!==overlay||orbitDrag||e.button!==0)return;
 overlay.setPointerCapture(e.pointerId);
 orbitDrag={id:e.pointerId,x:e.clientX,origin:director.yaw};
};
overlay.onpointermove=e=>{
 if(orbitDrag?.id!==e.pointerId||dialog!=='garage')return;
 const span=Math.max(230,Math.min(innerWidth*.82,innerHeight*.89));
 director.yaw=director.turn=orbitDrag.origin+(e.clientX-orbitDrag.x)*Math.PI/span;
};
overlay.onlostpointercapture=()=>{orbitDrag=null};
overlay.onclick=e=>{if(e.target===overlay&&dialog!=='result'&&dialog!=='garage')closeSheet()};
el('options').onclick=()=>{clickSound();settings()};
el('guide').onclick=()=>{clickSound();howTo()};
el('pause').onclick=pause;
el('audio').onclick=mute;
el('skip').onclick=skip;
el('start').onclick=start;
for(let n of document.querySelectorAll('[data-route]'))n.onclick=()=>{clickSound();selectCourse(+n.dataset.route)};
for(const n of document.querySelectorAll('[data-lap-count]'))n.onclick=()=>{
 clickSound();prefs.laps=+n.dataset.lapCount;selectCourse(prefs.route);
};
async function fullscreen(){
 try{
   if(document.fullscreenElement)await document.exitFullscreen();
   else await game.requestFullscreen({navigationUI:'hide'});
 }catch{toast('请使用浏览器全屏功能')}
}
el('fullBtn').hidden=!document.fullscreenEnabled;
el('fullBtn').onclick=fullscreen;
document.addEventListener('fullscreenchange',()=>{
 let b=el('fullBtn');b.title=document.fullscreenElement?'退出全屏 (F)':'全屏 (F)';
 b.setAttribute('aria-label',document.fullscreenElement?'退出全屏':'全屏');dirty=true;
});
function release(){
 pressed.clear();held.clear();steering.clear();touchSteer=0;pending=0;for(let n of document.querySelectorAll('.circle.down'))n.classList.remove('down');
}
function nitro(){
 if(phase!=='race'||dialog)return;
 if(kart.air)toast('落地后可以加速',.71);
 else if(!kart.bonus&&kart.energy<.332)toast('氮气不足',.83);
 else if(kart.nitrous>.12||kart.burst)toast('已在加速',.53);
 else if(kart.bump>.18)toast('碰撞恢复中',.5);
 else pending|=BOOST;
}
function tap(){
 if(phase==='race'&&!dialog&&prefs.combo&&qte.active)pending|=TAP;
}
const on=(name,...keys)=>keys.some(key=>pressed.has(key))||[...held.values()].some(n=>n.dataset.hold===name);
function input(){
 const steer=steering.size?touchSteer:(+on('right','ArrowRight','KeyD')-on('left','ArrowLeft','KeyA'));
 return {steer,brake:on('brake','KeyS','ArrowDown'),drift:on('drift','Space')};
}
const keys=['ArrowLeft','ArrowRight','ArrowDown','KeyA','KeyD','KeyS','KeyR','KeyP','Space','KeyJ','ShiftLeft','ShiftRight','Enter'];
window.addEventListener('keydown',e=>{
 if(e.ctrlKey||e.altKey||e.metaKey||e.isComposing)return;
 const c=e.code;
 if(c==='Escape'||c==='KeyP'){
   e.preventDefault();if(e.repeat)return;
   if(dialog)closeSheet();else if(gaming())pause();return;
 }
 if(c==='KeyM'){if(!e.repeat)mute();return}
 if(c==='KeyF'){if(document.fullscreenEnabled&&!e.repeat)fullscreen();return}
 if(dialog){
   if(dialog==='garage'&&(c==='ArrowRight'||c==='ArrowLeft')){e.preventDefault();director.turn+=(c==='ArrowRight'?1:-1)*Math.PI/8;return}
   if(c==='Tab'){
    let focusable=[...el('modal').querySelectorAll('button:enabled:not([hidden]),input:enabled,select:enabled')];
    if(e.shiftKey&&document.activeElement===focusable[0]){e.preventDefault();focusable.at(-1).focus()}
    else if(!e.shiftKey&&document.activeElement===focusable.at(-1)){e.preventDefault();focusable[0].focus()}
   }
   return;
 }
 if(phase==='menu'&&ready&&/^(Digit|Numpad)[13]$/.test(c)){
   e.preventDefault();if(!e.repeat)el('lapPick').querySelector('[data-lap-count="'+c.at(-1)+'"]').click();
   return;
 }
 if(!keys.includes(c)||!ready||(c==='KeyJ'&&!prefs.combo))return;
 if(phase==='menu'&&document.activeElement?.tagName==='BUTTON'&&['Enter','Space'].includes(c))return;
 e.preventDefault();if(e.repeat||pressed.has(c))return;
 pressed.add(c);
 if(phase==='menu'){
   if(c==='Enter'||c==='Space')start();
   if(['ArrowLeft','KeyA','ArrowRight','KeyD'].includes(c))selectCourse(1-prefs.route);
 }else if(phase==='orbit'&&(c==='Enter'||c==='Space'))skip();
 else if(phase==='race'){
   if(c.startsWith('Shift'))nitro();
   if(c==='KeyR')pending|=RESET;
   if(c==='KeyJ')tap();
 }
});
window.addEventListener('keyup',e=>pressed.delete(e.code));
game.addEventListener('pointerdown',e=>{
 if(e.pointerType==='touch'&&!usingTouch&&prefs.touch==='auto')touchMode(true);
 const b=e.target.closest('.circle');
 if(!b||dialog||!gaming())return;
 e.preventDefault();b.setPointerCapture(e.pointerId);
 if(b.dataset.hold)held.set(e.pointerId,b);
 if(b.closest('#steer')){
   const r=el('steer').getBoundingClientRect();
   steering.set(e.pointerId,{x:r.left+r.width/2,unit:r.width/4,value:b.dataset.hold==='right'?1:-1});
   updateSteer(e,true);
 }
 if(b.dataset.beat!==undefined)tap();
 if(b.dataset.act==='nitro')nitro();
 b.classList.add('down');
});
function paintSteer(){
 touchSteer=[...steering.values()].at(-1)?.value??0;
 for(const n of el('steer').children)n.classList.toggle('down',n.dataset.hold==='left'?touchSteer<0:touchSteer>0);
}
function updateSteer(e,initial=false){
 const s=steering.get(e.pointerId);
 if(!s||dialog)return;
 const d=(e.clientX-s.x)/s.unit;
 s.value=Math.abs(d)<.12&&!initial?0:Math.sign(d||s.value)*clamp((Math.abs(d)-.08)*1.11,initial?.58:.2,1);
 paintSteer();
}
game.addEventListener('pointermove',e=>{if(steering.has(e.pointerId))updateSteer(e)});
function releasePointer(e){
 const n=held.get(e.pointerId)||e.target.closest?.('.circle');
 held.delete(e.pointerId);if(n&&![...held.values()].includes(n))n.classList.remove('down');
 if(steering.delete(e.pointerId))paintSteer();
}
for(let name of ['pointerup','pointercancel','lostpointercapture'])game.addEventListener(name,releasePointer);
el('pulses').onpointerdown=e=>{if(prefs.combo&&qte.active){e.preventDefault();tap()}};
const rotated=()=>{release();dirty=true;touchMode()};
screen.orientation?.addEventListener?.('change',rotated);
matchMedia('(orientation: portrait)').addEventListener?.('change',rotated);
game.addEventListener('contextmenu',e=>e.preventDefault());
window.addEventListener('blur',()=>{release();if(gaming()&&!dialog)pause()});
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){release();if(gaming()&&!dialog)pause()}
 then=performance.now();dirty=true;
});
window.addEventListener('resize',()=>{dirty=true;touchMode()});
function numeral(which,t){
 if(countMark===which)return;
 countMark=which;const n=el('count');
 n.hidden=false;display(n,['GO!','一','二','三'][which]);
 n.style.animation='none';void n.offsetWidth;n.style.animation='';
 sound.event(which?'count':'go');
 countLeft=t+(which?.891:.85);
}
function advance(dt){
 worldTime+=dt;
 const song=sound.time;
 if(phase==='orbit'&&song>=go-3){showPhase('countdown');director.reset()}
 if(phase==='countdown'){
   const remaining=clamp(Math.ceil(go-song),0,3);
   numeral(remaining,song);
   if(!remaining){
     drive.offset=Math.round(go/H);showPhase('race');accum=0;
     if(champion)toast('挑战 '+champion.badge,1.9);

   }
 }
 if(phase==='race'){
    if(loaded.size<10&&need()){buffer();return}
    // Integrate against the audio transport so browser FPS cannot shift a four-beat sequence.
    const goal=Math.max(0,Math.floor(song/H)-drive.offset);
    const cmd=input();
    let budget=72;
    while(drive.tick<goal&&!kart.done&&budget-->0){
      const last=drive.tick+1===goal;
      drive.push(encode(cmd,prefs,last?pending:pending&~TAP));
      pending=last?0:pending&TAP;
      if(!kart.done)replay.record(kart);
    }
    if(kart.done&&currentRun&&!currentRun.submitted){
      currentRun.submitted=true;
      const run=currentRun;
      league.finish(run,kart,drive).catch(()=>{run.status='成绩待同步';updateResult()});
    }
 }
 if(phase==='win'&&worldTime-finishTime>1.23){results();return}
 if(!el('count').hidden&&song>countLeft)el('count').hidden=true;
 if(worldTime>=toastEnd)el('toast').hidden=true;
 el('flash').style.opacity=String(.58*clamp((lastFlash-worldTime)*4.255,0,1));
 sound.engine(gaming()?kart:null);
}
function frame(t){
 if(!ready||document.hidden){then=t;requestAnimationFrame(frame);return}
 const sleeping=(!!dialog&&dialog!=='garage')||phase==='buffer';
 if(sleeping&&!dirty){then=t;requestAnimationFrame(frame);return}
 let elapsed=(t-then)*.001;
 if(!dirty&&!sleeping&&elapsed<(phase==='menu'?1/44:1/94)-.0007){requestAnimationFrame(frame);return}
 const dt=sleeping?0:clamp(elapsed,0,.18);then=t;
 try{
   if(!sleeping)advance(dt);
   if(dirty)resize();
   let p=dialog==='garage'?'garage':phase==='buffer'?queued:phase;
   let cam=director.view(kart,game.clientWidth/game.clientHeight,p,worldTime,dt,(sound.time-orbitStart)/6,prefs.comfort);
   let ghost=(champion||prefs.ghost)&&p==='race'?replay.ghost(kart):null;
   painter.paint(kart,cam,worldTime,dt,{menu:p==='menu'||p==='result'||p==='garage',showcase:p==='garage',orbit:p==='orbit',comfort:prefs.comfort,ghost});
   if(p==='race'||p==='countdown'){
     updateHUD(kart,worldTime,prefs,ghost,champion);
     if(demo){
       const data=el('telemetry');data.hidden=false;
       display(data,'程序试跑　'+kart.s.toFixed(2)+' m　横向 '+kart.u.toFixed(2)+' m　横移 '+(kart.v*Math.sin(kart.angle)).toFixed(2)+' m/s');
     }
     const ahead=ghost&&(ghost.lap-kart.lap)*kart.track.length+ghost.s-kart.s>1;
     beatHUD(qte,cam,painter.car,prefs.combo&&p==='race',usingTouch,ahead?painter.rival:null);
   }
   if(!sleeping)fps(t);
 }catch(e){console.error(e);fail('赛车画面暂停。请重新加载。 '+e.message,true)}
 requestAnimationFrame(frame);
}
try{
 painter=new Painter(canvas);configure();touchMode();setSound();progress();
 requestPacks(true);requestAnimationFrame(frame);
}catch(e){console.error(e);fail(e.message,true)}
