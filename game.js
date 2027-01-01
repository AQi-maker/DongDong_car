import {Circuit,Kart,H,clamp,fmt} from './motion.js';
import {Painter} from './renderer.js';
import {Director} from './director.js';
import {Combo} from './timing.js';
import {Soundtrack} from './sound.js';
import {Replay,read,write,best} from './records.js';
import {el,svg,display,beatHUD,updateHUD} from './hud.js';
const game=el('game'),canvas=el('world'),body=document.body;
const overlay=el('overlay'),sheet=el('sheet'),label=el('title');
const worker=new Worker('./loader.js',{type:'module'});
const pointer=matchMedia('(pointer:coarse)');
const prefs={route:0,quality:'auto',laps:1,auto:true,assist:true,ghost:false,map:true,orbit:true,comfort:matchMedia('(prefers-reduced-motion:reduce)').matches,mute:false,music:75,sfx:54,combo:true,fps:false,touch:'auto',...read('options',{})};
prefs.route=+!!prefs.route;prefs.laps=prefs.laps===3?3:1;
const sound=new Soundtrack(prefs),director=new Director(),pressed=new Set(),held=new Map();
let painter,tracks=[],kart,qte,replay;
let phase='loading',dialog='',queued='',loaded=new Set(),sizes={},loadError='',fatal=false;
let then=0,worldTime=0,accum=0,orbitStart=0,go=0,countLeft=0,countMark=-1,toastEnd=0;
let lastFlash=0,finishTime=0,usingTouch=false,ready=false,dirty=true,lastSize='';
let scale=1,quality=2,perf={start:0,frames:0,slow:0,fast:0,fps:0};
const autoTouch=()=>pointer.matches||navigator.maxTouchPoints>0&&innerWidth<=960;
const gaming=()=>phase==='race'||phase==='countdown'||phase==='orbit';
function optionSave(){write('options',prefs)}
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
 else if(kind==='lap')toast('第 '+kart.lap+' 圈  ·  '+fmt(v),2);
 else if(kind==='hit'||kind==='rail')blink('hit');
 else if(kind==='pad'||kind==='nitro')blink('boost');
 else if(kind==='reset'){toast('已返回赛道',1);director.reset();painter.reset()}
 if(painter)painter.event(kind,kart);
 sound.event(kind,v);
}
function setKart(){
 kart=new Kart(tracks[prefs.route],prefs,handleEvent);
 replay=new Replay(kart);
 qte=new Combo(kart,Math.random,(kind,n)=>sound.event(kind,n));
 director.reset();painter.reset();accum=0;countLeft=0;countMark=-1;
}
function selectCourse(id){
 if(!ready)return;
 prefs.route=id;optionSave();
 for(let e of document.querySelectorAll('[data-route]'))e.setAttribute('aria-pressed',String(+e.dataset.route===id));
 let record=best(tracks[id],prefs.laps);
 el('personal').hidden=!record;
 el('personal').lastElementChild.textContent=record?'个人最佳  '+fmt(record.time)+(prefs.laps===3?' · 3 圈':''):'';
 el('start').querySelector('span').textContent=prefs.laps===3?'开始三圈赛':'开始比赛';
 if(loaded.size<10)worker.postMessage({short:id});
 setKart();dirty=true;
}
function home(){
 sound.stop();release();closeDialog();showPhase('menu');selectCourse(prefs.route);
}
function start(){
 if(!ready)return;
 closeDialog();release();setKart();sound.start();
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
   return '';
 }
 const s=kart.s;
 for(let [mark,key] of [[12,'rain'],[74,'candy'],[455,'bay'],[1133,'yarn'],[1860,'post'],[2450,'sakura'],[3020,'snow']])
   if(s>mark&&!loaded.has(key))return key;
 return '';
}
function buffer(){
 queued=phase;sound.pause();release();showPhase('buffer');progress();
}
function finishBuffer(){
 if(!queued||need())return;
 const p=queued;queued='';showPhase(p);
 if(document.hidden)pause();else sound.resume();
}
function progress(){
 const total=Object.values(sizes).reduce((s,a)=>s+a[0],0)||1;
 let fraction=phase==='loading'?.05+.95*(+loaded.has('kart')*.18+(+loaded.has('start'))*.82):[...loaded].reduce((s,i)=>s+sizes[i][0],0)/total;
 if(loadError){
   el('loadMsg').textContent=loadError;el('retry').hidden=false;
 }else{
   el('retry').hidden=true;
   el('loadMsg').textContent=phase==='loading'?'正在准备起跑区…':'正在加载前方赛道  '+Math.round(fraction*100)+'%';
 }
 el('barFill').style.transform='scaleX('+fraction+')';
}
function fail(reason,permanent=false){
 loadError=reason;fatal=permanent;
 if(!ready||permanent){
   sound.stop();closeDialog();showPhase('loading');if(permanent)ready=false;
 }
 progress();
}
worker.onmessage=({data:m})=>{
 if(fatal)return;
 try{
  if(m.type==='course'){
    sizes=m.info.files;tracks=m.info.courses.map((data,i)=>new Circuit(data,i));
    painter.fx.init(m.info.clouds);
  }else if(m.type==='mesh'){
    if(!loaded.has(m.key))painter.add(m.key,m.data);
    loaded.add(m.key);
    if(!ready&&loaded.has('kart')&&loaded.has('start')){ready=true;home()}
    if(queued)finishBuffer();
  }else if(m.type==='error')fail('赛道资源加载失败。请检查网络后重试。 '+m.message);
  progress();
 }catch(e){console.error(e);fail('无法解包赛道。请刷新页面后重试。',true)}
};
worker.onerror=e=>fail('当前浏览器无法加载赛道，请使用新版浏览器。',true);
el('retry').onclick=()=>{
 if(fatal){location.reload();return}
 loadError='';progress();worker.postMessage({short:prefs.route});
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
 overlay.hidden=true;dialog='';sheet.replaceChildren();document.activeElement?.blur();dirty=true;
}
function modal(type,title,html){
 dialog=type;label.textContent=title;sheet.innerHTML=html;overlay.hidden=false;el('modal').scrollTop=0;
 el('exit').hidden=type==='result';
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
 if(dialog==='pause')resume();
 else if(dialog==='result')home();
 else if(gaming())pauseMenu();
 else{closeDialog();if(phase==='menu')selectCourse(prefs.route)}
}
function results(){
 sound.stop();showPhase('result');
 let head=replay.pb?(replay.best?'刷新纪录':'首次完赛'):'顺利完赛';
 let detail=kart.splits.length>1?row('最快单圈',fmt(kart.bestLap)):'';
 modal('result',head,
  '<div class="finishTime">'+fmt(kart.time)+(replay.saved?'<span class="record">个人最佳</span>':'')+'</div>'+
  row(kart.track.title+' · '+kart.laps+' 圈', (kart.track.length*kart.laps*.001).toFixed(2)+' km')+
  row('最快时速',Math.round(kart.peak*3.6)+' km/h')+
  (prefs.combo?row('节拍四连',kart.combos+' 次'):'')+row('漂移距离',Math.round(kart.skidMeters)+' m')+detail+
  (replay.best?row('此前最佳',fmt(replay.best.time)):'')+
  (replay.pb&&!replay.saved?'<p>此浏览器无法保存个人纪录。</p>':'<p></p>')+
  btn('restart','再跑一次','retry',true)+btn('home','回到首页','home'));
}
function howTo(){
 const keyboard=(...words)=>words.map(w=>'<kbd>'+w+'</kbd>').join('');
 const r=(name,...keys)=>row(name,keyboard(...keys));
 modal('help','玩法说明',
   '<p>沿着彩虹桥跑完一圈。'+(prefs.auto?'小车会自动巡航，按住油门能跑得更快。':'按住油门出发。')+'提前转向，绕过路障和摆锤。</p>'+
   (usingTouch?'<p><b>左手转向，右手踩油门或漂移。</b>点击闪电消耗一格氮气。两侧按键可以同时按住。</p>':
    r('左右转向','A','D','←','→')+r('油门 / 刹车','W','S')+r('按住漂移，松开小喷','空格')+r('氮气加速','Shift')+r('回到赛道 / 暂停','R','Esc'))+
   '<p><b>漂移和加速带可以蓄氮。</b>过弯时按住漂移，出现“松开小喷”后松手，还能获得一段加速。</p>'+
   '<p><b>节拍四连</b>　看车顶小横条，菱形到达亮格时按对应的 '+keyboard('J','K')+'。跟随钢琴连续命中四拍，额外获得一次氮气。按错或漏拍等下一组即可。</p>'+
   (usingTouch?'<p>可直接按屏幕下方的 J、K，也可以点车顶对应的亮格。</p>':'')+
   btn('back','知道了','check',true));
}
const labels={quality:'画质',laps:'圈数',auto:'自动巡航',assist:'弯道辅助',ghost:'个人最佳影车',map:'小地图',orbit:'起跑环绕',combo:'节拍挑战',touch:'触控按键',comfort:'减少晃动',music:'钢琴配乐',sfx:'游戏音效',fps:'显示帧率'};
function pref(key,choices,disable=false){
 let val=prefs[key],attrs=' data-opt="'+key+'" '+(disable?'disabled':'');
 let input=choices?'<select'+attrs+'>'+choices.map(([v,t])=>'<option value="'+v+'"'+(val==v?' selected':'')+'>'+t+'</option>').join('')+'</select>':
    typeof val==='boolean'?'<input type="checkbox"'+attrs+(val?' checked':'')+'>':'<input type="range"'+attrs+' min="0" max="100" value="'+clamp(+val||0,0,100)+'">';
 return '<label class="pref"><span>'+labels[key]+'</span>'+input+'</label>';
}
function settings(){
 const racing=gaming();
 modal('settings','设置',
   pref('quality',[['auto','自动'],['low','流畅'],['medium','均衡'],['high','精细']])+
   (!racing?pref('laps',[[1,'1 圈'],[3,'3 圈']]):'')+
   pref('music')+pref('sfx')+pref('auto')+pref('assist')+pref('combo')+pref('map')+
   (!racing?pref('orbit'):'')+pref('ghost')+pref('comfort')+
   pref('touch',[['auto','自动'],['on','显示'],['off','隐藏']])+pref('fps')+
   '<p class="quiet">'+(sound.warning||'原创配乐《跳过云朵》 · 120 BPM')+'<br>圈速和影车仅保存在这台设备的浏览器里。</p>');
}
sheet.addEventListener('input',e=>{
 let n=e.target,key=n.dataset.opt;if(!key||!Object.hasOwn(labels,key))return;
 prefs[key]=n.type==='checkbox'?n.checked:n.type==='range'||key==='laps'?+n.value:n.value;
 if(key==='quality'||key==='fps')configure();
 if(key==='touch')touchMode();
 if(key==='combo')qte=new Combo(kart,Math.random,(kind,value)=>sound.event(kind,value));
 if(key==='music'||key==='sfx'){if(prefs[key]>0)prefs.mute=false;setSound()}
 if(key==='comfort'&&prefs.comfort&&phase==='orbit')skip();
 if(key==='auto'||key==='assist')kart.prefs=prefs;
 optionSave();
});
sheet.addEventListener('click',e=>{
 const cmd=e.target.closest('button')?.dataset.action;
 if(cmd)({resume,settings,help:howTo,restart:start,home,back:closeSheet,return:()=>{kart.recoverKart();resume()}})[cmd]?.();
});
el('exit').onclick=closeSheet;
overlay.onclick=e=>{if(e.target===overlay&&dialog!=='result')closeSheet()};
el('options').onclick=()=>{clickSound();settings()};
el('guide').onclick=()=>{clickSound();howTo()};
el('pause').onclick=pause;
el('audio').onclick=mute;
el('skip').onclick=skip;
el('start').onclick=start;
for(let n of document.querySelectorAll('[data-route]'))n.onclick=()=>{clickSound();selectCourse(+n.dataset.route)};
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
 pressed.clear();held.clear();for(let n of document.querySelectorAll('.circle.down'))n.classList.remove('down');
}
function nitro(){
 if(phase!=='race'||dialog)return;
 if(!kart.nitro()){
   if(kart.air)toast('落地后可以加速',.71);
   else if(!kart.bonus&&kart.energy<.332)toast('氮气不足',.83);
 }
}
function tap(code){
 if(phase==='race'&&prefs.combo&&!dialog)qte.hit(code,sound.time);
}
const on=(name,...keys)=>keys.some(key=>pressed.has(key))||[...held.values()].some(n=>n.dataset.hold===name);
function input(){
 const steer=+on('right','ArrowRight','KeyD')-on('left','ArrowLeft','KeyA');
 return {steer,gas:on('gas','KeyW','ArrowUp'),brake:on('brake','KeyS','ArrowDown'),drift:on('drift','Space')};
}
const keys=['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','KeyA','KeyD','KeyW','KeyS','KeyR','KeyP','Space','KeyJ','KeyK','ShiftLeft','ShiftRight','Enter'];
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
   if(c==='Tab'){
    let focusable=[...el('modal').querySelectorAll('button:not([hidden]),input,select')];
    if(e.shiftKey&&document.activeElement===focusable[0]){e.preventDefault();focusable.at(-1).focus()}
    else if(!e.shiftKey&&document.activeElement===focusable.at(-1)){e.preventDefault();focusable[0].focus()}
   }
   return;
 }
 if(!keys.includes(c)||!ready)return;
 if(phase==='menu'&&document.activeElement?.tagName==='BUTTON'&&['Enter','Space'].includes(c))return;
 e.preventDefault();if(e.repeat||pressed.has(c))return;
 pressed.add(c);
 if(phase==='menu'){
   if(c==='Enter'||c==='Space')start();
   if(['ArrowLeft','KeyA','ArrowRight','KeyD'].includes(c))selectCourse(1-prefs.route);
 }else if(phase==='orbit'&&(c==='Enter'||c==='Space'))skip();
 else if(phase==='race'){
   if(c.startsWith('Shift'))nitro();
   if(c==='KeyR')kart.recoverKart();
   if(c==='KeyJ'||c==='KeyK')tap(+(c==='KeyK'));
 }
});
window.addEventListener('keyup',e=>pressed.delete(e.code));
game.addEventListener('pointerdown',e=>{
 if(e.pointerType==='touch'&&!usingTouch&&prefs.touch==='auto')touchMode(true);
 const b=e.target.closest('.circle');
 if(!b||dialog||!gaming())return;
 e.preventDefault();b.setPointerCapture(e.pointerId);
 if(b.dataset.hold)held.set(e.pointerId,b);
 if(b.dataset.beat!==undefined)tap(+b.dataset.beat);
 if(b.dataset.act==='nitro')nitro();
 b.classList.add('down');
});
function releasePointer(e){
 const n=held.get(e.pointerId)||e.target.closest?.('.circle');
 held.delete(e.pointerId);if(n&&![...held.values()].includes(n))n.classList.remove('down');
}
for(let name of ['pointerup','pointercancel','lostpointercapture'])game.addEventListener(name,releasePointer);
el('pulses').onpointerdown=e=>{
 if(!qte.active)return;
 const i=[...el('pulses').querySelectorAll('span')].indexOf(e.target);
 if(i>=0){e.preventDefault();tap(qte.queue[i])}
};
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
     showPhase('race');accum=0;
     if(!prefs.auto)toast(usingTouch?'按住油门出发':'按住 W 出发',2.1);
   }
 }
 if(phase==='race'){
    if(loaded.size<10&&need()){buffer();return}
    accum=Math.min(.206,accum+dt);
    const cmd=input();
    while(accum>=H&&!kart.done){
      kart.step(cmd,H);accum-=H;
      if(!kart.done)replay.record(kart);
    }
    if(prefs.combo)qte.tick(song);
 }
 if(phase==='win'&&worldTime-finishTime>1.23){results();return}
 if(!el('count').hidden&&song>countLeft)el('count').hidden=true;
 if(worldTime>=toastEnd)el('toast').hidden=true;
 el('flash').style.opacity=String(.58*clamp((lastFlash-worldTime)*4.255,0,1));
 sound.engine(gaming()?kart:null);
}
function frame(t){
 if(!ready||document.hidden){then=t;requestAnimationFrame(frame);return}
 const sleeping=!!dialog||phase==='buffer';
 if(sleeping&&!dirty){then=t;requestAnimationFrame(frame);return}
 let elapsed=(t-then)*.001;
 if(!dirty&&!sleeping&&elapsed<(phase==='menu'?1/44:1/94)-.0007){requestAnimationFrame(frame);return}
 const dt=sleeping?0:clamp(elapsed,0,.18);then=t;
 try{
   if(!sleeping)advance(dt);
   if(dirty)resize();
   let p=phase==='buffer'?queued:phase;
   let cam=director.view(kart,game.clientWidth/game.clientHeight,p,worldTime,dt,(sound.time-orbitStart)/6,prefs.comfort);
   let ghost=prefs.ghost&&p==='race'?replay.ghost(kart):null;
   painter.paint(kart,cam,worldTime,dt,{menu:p==='menu'||p==='result',orbit:p==='orbit',comfort:prefs.comfort,ghost});
   if(p==='race'||p==='countdown'){
     updateHUD(kart,worldTime,prefs);
     beatHUD(qte,cam,painter.car,prefs.combo&&p==='race',usingTouch);
   }
   if(!sleeping)fps(t);
 }catch(e){console.error(e);fail('赛车画面暂停。请重新加载。 '+e.message,true)}
 requestAnimationFrame(frame);
}
try{
 painter=new Painter(canvas);configure();touchMode();setSound();progress();
 worker.postMessage({short:prefs.route});requestAnimationFrame(frame);
}catch(e){console.error(e);fail(e.message,true)}
