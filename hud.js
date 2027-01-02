import {clamp,fmt,smooth} from './motion.js';
import {items} from './racing.js';
import {beat} from './timing.js';
import {point,sub,dot} from './math.js';
export const el=id=>document.getElementById(id);
export const svg=n=>'<svg aria-hidden="true"><use href="#'+n+'"/></svg>';
export const display=(node,text)=>{if(node.textContent!==text)node.textContent=text};
const driftButton=document.querySelector('[data-hold=drift]');
const num=el('speed').firstElementChild,energy=[...el('tank').querySelectorAll('i')],power=document.querySelector('[data-act=nitro]');
const ramp=el('progress').firstElementChild,slots=[...el('pulses').querySelectorAll('span')],marker=el('pulses').lastElementChild;
const rhythm=el('qte'),buttons=[...document.querySelectorAll('[data-beat]')];
const map=el('overview'),g=map.getContext('2d');
const colors=['#a2ebff','#ffe646','#ff92aa','#ffe646','#a2ff9c','#ffe646','#befbe1','#ffe646','#ffba71','#ffe646','#ffabd9','#ffe646','#9decff','#7acfff','#ffdc44'];
let route,projection,mapArt,lastMap=-90;
function prepareMap(track){
 route=track;
 const [x,y,z,w]=track.bounds,scale=Math.min((map.width-58)/(z-x),(map.height-48)/(w-y));
 projection=([a,b])=>[map.width*.5+(a-(x+z)*.5)*scale,map.height*.5-(b-(y+w)*.5)*scale];
 mapArt=document.createElement('canvas');mapArt.width=map.width;mapArt.height=map.height;
 let d=mapArt.getContext('2d');d.lineCap='round';d.lineJoin='round';
 d.beginPath();
 for(let j=0;j<track.N;j+=6)d.lineTo(...projection(track.rows[j]));
 d.closePath();d.strokeStyle='rgba(11,35,76,.83)';d.lineWidth=15;d.stroke();
 d.strokeStyle='#eefaff';d.lineWidth=6.4;d.stroke();
 for(let [s,key] of track.sectors){
   if(key===0||(key>0&&key<11&&key%2===0)){
     d.beginPath();d.arc(...projection(track.rows[Math.floor(s/track.step)]),8.1,0,6.29);
     d.fillStyle=key?colors[key]:'#fcfcff';d.fill();d.strokeStyle='#0f254f';d.lineWidth=4;d.stroke();
   }
 }
}
function updateMap(k,now,ghost){
 if(route!==k.track)prepareMap(k.track);
 if(now-lastMap<.055)return;
 lastMap=now;
 g.clearRect(0,0,map.width,map.height);g.drawImage(mapArt,0,0);
 if(ghost){
  const q=k.track.at(ghost.s,ghost.u);
  g.beginPath();g.arc(...projection([q.x,q.y]),12,0,Math.PI*2);g.strokeStyle='#17335c';g.lineWidth=6;g.stroke();g.fillStyle='#75ffff';g.fill();
 }
 let p=k.track.at(k.s,k.u);g.save();g.translate(...projection([p.x,p.y]));g.rotate(-Math.atan2(p.ty,p.tx));
 g.beginPath();g.moveTo(19,0);g.lineTo(-12,13);g.lineTo(-8,0);g.lineTo(-12,-13);g.closePath();
 g.lineJoin='round';g.strokeStyle='#112855';g.lineWidth=12;g.stroke();g.strokeStyle='#fff';g.lineWidth=7;g.stroke();g.fillStyle='#ff3855';g.fill();g.restore();
}
function projectKart(cam,car,height){
 const pt=sub(point(car.cab,[0,.199,height]),cam.eye);
 const a=Math.max(.01,dot(cam.f,pt));
 return [.5*(1+dot(cam.x,pt)/(a*cam.tanX)+cam.offset),.5*(1-dot(cam.y,pt)/(a*cam.tanY)-cam.vertical)];
}
export function beatHUD(q,cam,car,enabled,touch,rival=null){
 const active=enabled&&q.active;
 document.body.classList.toggle('beating',active);
 buttons[0].classList.toggle('cue',active&&q.ready);
 rhythm.hidden=!enabled||q.state==='off';
 const tag=el('rivalTag');
 const [x,y]=projectKart(cam,car,2.31);
 if(rival){
   let [gx,gy]=projectKart(cam,rival,2.59);
   if(!rhythm.hidden&&Math.abs(x-gx)*innerWidth<Math.max(76,innerWidth*.085)&&Math.abs(y-gy)*innerHeight<89)
     gy=Math.min(gy,y-(active?69:45)/innerHeight);
   tag.hidden=!(gx>.035&&gx<.965&&gy>.13&&gy<.83);
   if(!tag.hidden){tag.style.left=(gx*100)+'%';tag.style.top=(gy*100)+'%'}
 }else tag.hidden=true;
 if(rhythm.hidden)return;
 if(rhythm.dataset.mode!==q.state)rhythm.dataset.mode=q.state;
 el('pulses').hidden=!active;
 // Keep the strip a few pixels over the moving driver's head in landscape and portrait.
 rhythm.style.left=clamp(x,.203,.797)*100+'%';
 rhythm.style.top='calc('+clamp(y,.345,.685)*100+'% - 6px)';
 if(active){
   for(let i=0;i<4;i++){
     let cell=slots[i],state=i<q.n?'done':i===q.n?(q.ready?'hit':'next'):'';
     if(cell.className!==state)cell.className=state;
     display(cell,i<q.n?'✓':touch?'♪':'J');
   }
   let seg=0;
   while(seg<3&&q.t>beat(q.at+seg+1))seg++;
   let f=(q.t-beat(q.at+seg))/(beat(q.at+seg+1)-beat(q.at+seg));
   marker.style.left=clamp((seg+f+.5)*23.81+2.38,2.8,97.2)+'%';
   display(el('beatText'),q.n>0?'':q.delta>.22?(touch?'跟拍点 QTE':'跟拍按 J'):'');
 }else display(el('beatText'),q.state==='bonus'?'四连！ 氮气 +1':q.reason);
}
export function updateHUD(k,t,prefs,ghost,champ){
 const use=el('useItem'),item=items[k.slot];
 if(use.dataset.item!==k.slot){
    use.dataset.item=k.slot;
    use.querySelector('use').setAttribute('href','#'+(k.slot||'crate'));
    use.style.setProperty('--item',item?.color||'#c8ddff');
    display(use.querySelector('span'),item?.name||'道具');
    use.setAttribute('aria-label',item?'使用'+item.name:'使用道具');
 }
 display(el('collected'),String(k.coins));
 let status='';
 for(let name of ['shield','magnet','burst'])if(k[name]>0)status+=(status?' · ':'')+items[name].name+' '+Math.ceil(k[name])+'s';
 display(el('activePower'),status);
 const opponent=el('opponent');
 opponent.hidden=!champ;
 if(champ){
   const gap=ghost?(k.lap-ghost.lap)*k.track.length+k.s-ghost.s:0;
   const caption=(!ghost||!k.started)?(k.time>=champ.time?'冠军已冲线':champ.badge):Math.abs(gap)<.8?'与冠军并驾齐驱':(gap>0?'领先 ':'落后 ')+Math.abs(gap).toFixed(1)+' m';
   display(opponent.lastElementChild,caption);
 }
 display(el('clock'),fmt(k.time));
 display(el('laps'),k.lap+' / '+k.laps);
 display(el('stage'),k.location);el('sector').firstElementChild.style.background=colors[k.spot];
 display(el('pct'),Math.floor(k.progress*100)+'%');
 ramp.style.transform='scaleX('+k.progress+')';
 display(num,Math.round(k.speed)+'');num.style.color=k.burn>.52?'#ffec67':'white';
 for(let j=0;j<3;j++){
    let f=clamp(k.energy*3-j,0,1);
    energy[j].style.transform='scaleX('+f+')';energy[j].parentElement.classList.toggle('full',f>=.996);
 }
 display(el('reserve'),k.bonus?'+'+k.bonus:'');
 power.classList.toggle('ready',(k.energy>=.332||k.bonus>0)&&!k.air&&k.nitrous<=.12&&!k.burst&&k.bump<=.18);
 let state=k.burst>0?'极速爆发':k.air?'飞跃':k.slide>.45&&k.slideHold>.59?'松开小喷':k.slide>.33?'漂移':k.nitrous>0?'氮气':k.burn>.48?'加速':'';
 // A short cue uses the existing status position and never covers the road or QTE.
 const hint=!k.air&&k.slide<.26&&k.v>22&&(k.track.driftTurns||[]).find(turn=>{
    const ahead=turn.entry-k.s;
    return ahead>0&&ahead<clamp(k.v*1.48,38,68);
 });
 const label=el('drift');
 if(hint)state=hint.sign<0?'← 左漂':'右漂 →';
 label.classList.toggle('turnHint',!!hint);
 driftButton.classList.toggle('turnHint',!!hint);
 label.hidden=!state;display(label,state);
 map.hidden=!prefs.map;if(prefs.map)updateMap(k,t,ghost);
}
