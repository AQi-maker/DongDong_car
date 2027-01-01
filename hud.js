import {clamp,fmt,smooth} from './motion.js';
import {beat} from './timing.js';
import {point,sub,dot} from './math.js';
export const el=id=>document.getElementById(id);
export const svg=n=>'<svg aria-hidden="true"><use href="#'+n+'"/></svg>';
export const display=(node,text)=>{if(node.textContent!==text)node.textContent=text};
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
function updateMap(k,now){
 if(route!==k.track)prepareMap(k.track);
 if(now-lastMap<.055)return;
 lastMap=now;
 g.clearRect(0,0,map.width,map.height);g.drawImage(mapArt,0,0);
 let p=k.track.at(k.s,k.u);g.save();g.translate(...projection([p.x,p.y]));g.rotate(-Math.atan2(p.ty,p.tx));
 g.beginPath();g.moveTo(19,0);g.lineTo(-12,13);g.lineTo(-8,0);g.lineTo(-12,-13);g.closePath();
 g.lineJoin='round';g.strokeStyle='#112855';g.lineWidth=12;g.stroke();g.strokeStyle='#fff';g.lineWidth=7;g.stroke();g.fillStyle='#ff3855';g.fill();g.restore();
}
export function beatHUD(q,cam,car,enabled,touch){
 const active=enabled&&q.active;
 document.body.classList.toggle('beating',active);
 el('taps').hidden=!active||!touch;
 rhythm.hidden=!enabled||q.state==='off';
 if(rhythm.hidden)return;
 if(rhythm.dataset.mode!==q.state)rhythm.dataset.mode=q.state;
 el('pulses').hidden=!active;
 // Keep the strip a few pixels over the moving driver's head in landscape and portrait.
 const pt=sub(point(car.cab,[0,.199,2.31]),cam.eye);
 const a=Math.max(.01,dot(cam.f,pt)),x=dot(cam.x,pt)/(a*cam.tanX)+cam.offset,y=dot(cam.y,pt)/(a*cam.tanY)+cam.vertical;
 rhythm.style.left=clamp((x+1)*.5,.203,.797)*100+'%';
 rhythm.style.top='calc('+clamp((1-y)*.5,.345,.685)*100+'% - 6px)';
 if(active){
   for(let i=0;i<4;i++){
     let cell=slots[i],state=i<q.n?'done':i===q.n?(q.ready?'hit':'next'):'';
     if(cell.className!==state)cell.className=state;
     display(cell,i<q.n?'✓':q.queue[i]?'K':'J');
   }
   let seg=0;
   while(seg<3&&q.t>beat(q.at+seg+1))seg++;
   let f=(q.t-beat(q.at+seg))/(beat(q.at+seg+1)-beat(q.at+seg));
   marker.style.left=clamp((seg+f+.5)*23.81+2.38,2.8,97.2)+'%';
   for(let i=0;i<2;i++)buttons[i].classList.toggle('cue',q.ready&&q.expected===i);
   display(el('beatText'),q.n>0?'':q.delta>.22?(touch?'合拍点 J / K':'跟拍按 J / K'):'');
 }else display(el('beatText'),q.state==='bonus'?'四连！ 氮气 +1':q.reason);
}
export function updateHUD(k,t,prefs){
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
 power.classList.toggle('ready',(k.energy>=.332||k.bonus>0)&&!k.air&&k.boost<=.12);
 let state=k.air?'飞跃':k.slide>.45&&k.slideHold>.59?'松开小喷':k.slide>.33?'漂移':k.burn>.48?'加速':'';
 el('drift').hidden=!state;
 display(el('drift'),state);
 map.hidden=!prefs.map;if(prefs.map)updateMap(k,t);
}
