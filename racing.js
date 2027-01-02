// Model data is shared by the showroom, the live kart and the server replay.
// VERSION scopes saved games and records. RULES distinguishes the current input/garage protocol.
export const VERSION='sky-6',RULES='auto-3';
export const engineBase=Object.freeze({speed:35.2,launch:14.9,grip:24.8,nitro:48.8,burst:58.8});
// Each power mode has a separate speed ceiling (km/h) and thrust curve. The two boost
// acceleration figures are measured on level ground at 100 km/h, in m/s² after drag.
// level is only for legacy saves. It does not scale acceleration, grip or steering.
export const cars=Object.freeze([
 {name:'红梅 07',paint:'#ff515a',type:'均衡',level:1,price:0,laps:0,speedKph:116,launch:-2.5,grip:0,steering:8.52,response:14.6,
  nitroKph:152,nitroPush:21,burstKph:184,burstPush:37},
 {name:'薄荷海豚',paint:'#17dfc6',type:'灵巧',level:2,price:30,laps:1,speedKph:130,launch:.3,grip:3.15,steering:9.58,response:18.3,
  nitroKph:172,nitroPush:26,burstKph:206,burstPush:45},
 {name:'星际彗星',paint:'#a586ff',type:'直道',level:4,price:270,laps:3,speedKph:146,launch:3.7,grip:1.93,steering:8.03,response:13.5,
  nitroKph:194,nitroPush:31,burstKph:232,burstPush:54},
 {name:'曜影 GT',paint:'#193264',type:'弯道',level:5,price:300,laps:5,speedKph:161,launch:7.1,grip:4.42,steering:8.85,response:16.2,
  nitroKph:218,nitroPush:37,burstKph:258,burstPush:64},
 {name:'炽翼 V12',paint:'#ff8823',type:'极速',level:6,price:450,laps:8,speedKph:176,launch:10.9,grip:5.02,steering:9.022,response:14.6,
  nitroKph:242,nitroPush:44,burstKph:286,burstPush:76}
].map(c=>Object.freeze({...c,top:c.speedKph/3.6-engineBase.speed})));
export const costs=cars.map(c=>c.price),requiredLaps=cars.map(c=>c.laps);
export const validMask=bits=>Number.isInteger(bits)&&bits>0&&bits<(1<<cars.length)&&(bits&1)===1;
export const owns=(p,id)=>Number.isInteger(id)&&id>=0&&id<cars.length&&!!(p.owned&(1<<id));
export const ownedCount=p=>cars.reduce((n,c,i)=>n+Number(owns(p,i)),0);
// The old Lv.3 step paid 100 coins for a stat increase only. Later levels already
// applied that payment towards the 270-coin Comet. Never pay it twice.
export function garageState(p){
 if(validMask(p.owned))return p;
 const owned=cars.reduce((bits,c,i)=>bits|(c.level<=p.level?1<<i:0),1);
 return {...p,owned,coins:p.coins+(p.level===3?100:0),level:p.level===3?2:p.level};
}
export function remaining(p,id){
 const c=cars[id],price=c.price;
 const coins=Math.max(0,price-p.coins),laps=Math.max(0,c.laps-(p.completed||0));
 return {price,coins,laps,ready:!owns(p,id)&&price>0&&coins===0&&laps===0};
}
// Powered acceleration tapers near the limiter. A short burst can reach its own ceiling
// without raising the speed of normal driving or extending the duration of either effect.
export function motorForce(v,goal,launch,nitro,burst,brake,spec=null){
 const drag=.59+v*v*.0038;
 if(brake)return -21.3-drag;
 if(spec&&(nitro||burst)&&v<=goal){
   const push=burst?spec.burstPush:spec.nitroPush;
   return Math.min(push+.0038*((100/3.6)**2-v*v),(goal-v)*11.5);
 }
 const max=(burst?51:nitro?28.5:engineBase.launch)+launch;
 if(v<goal)return Math.min(max,(goal-v)*3.9+drag)-drag;
 if(v>goal)return Math.min(max,Math.max(-17.5,(goal-v)*3.2+drag))-drag;
 return spec?0:-drag;
}
export function showroomStats(id){
 const c=cars[id],cap=engineBase.speed+c.top;
 let v=0,n=0;
 while(v<100/3.6&&n<1200){v+=motorForce(v,cap,c.launch,false,false,false,c)/120;n++}
 const agile=x=>x.steering*(1-Math.exp(-x.response*.10));
 return {speed:Math.round(3.6*cap),zero100:n/120,
   nitroKph:c.nitroKph,nitroPush:c.nitroPush,burstKph:c.burstKph,burstPush:c.burstPush,
   steering:Math.round(100*agile(c)/Math.max(...cars.map(agile))),
   grip:Math.round(100*(engineBase.grip+c.grip)/Math.max(...cars.map(x=>engineBase.grip+x.grip)))};
}
export const items={
 magnet:{name:'磁铁',color:'#ff6092',seconds:7},
 bomb:{name:'炸弹',color:'#ff9d43',seconds:0},
 shield:{name:'无敌',color:'#36ddec',seconds:4.6},
 burst:{name:'爆发',color:'#aa84ff',seconds:1.08}
};
export function tuning(level=1,car=0){
 const model=Number.isInteger(car)&&cars[car]?car:0;
 const {top,launch,grip,steering,response,nitroKph,nitroPush,burstKph,burstPush}=cars[model];
 return {level,car:model,top,launch,grip,steering,response,nitroKph,nitroPush,burstKph,burstPush};
}
export function circuitProps(track){
 let groups=[],last;
 for(const [i,a] of track.obstacles.entries()){
   if(!a[4])continue;
   if(!last||a[0]-last.s>2.1){last={s:a[0],side:Math.sign(a[1]),members:[]};groups.push(last)}
   last.members.push(i);
 }
 track.groups=groups;
 track.blockById=new Map();
 for(let g of groups)for(let id of g.members)track.blockById.set(id,g);
 // Leave empty landing / takeoff zones and at least a kart's width to each barrier.
 const pickups=[],route=track.length;
 const lane=(s,want)=>{
   const limit=track.at(s).w-1.75;
   let wish=Math.max(-limit,Math.min(limit,want));
   if(track.swing.some(x=>Math.abs(x-s)<7)||track.jumps.some(([a,b,,r])=>s>a-r-7&&s<b+17))return null;
   let near=track.obstacles.filter(o=>Math.abs(o[0]-s)<o[3]+3.25);
   for(let d=0;d<=limit*2+.25;d+=.25)for(let sign of [1,-1]){
     let u=wish+d*sign;
     if(Math.abs(u)<=limit&&near.every(o=>Math.abs(o[1]-u)>o[2]+1.41))return u;
   }
   return null;
 };
 function put(s,u,kind){
   let pos=track.at(s,u);
   pickups.push({s,u,kind,xyz:[pos.x,pos.y,pos.z],tx:pos.tx,ty:pos.ty});
 }
 let n=0;
 for(let s=10;s<route-16;s+=track.id?38:58){
   let h=groups.find(g=>g.s>=s-9&&g.s<s+34);
   let target=h?-h.side*2.62:[0,1.66,-2.28,0,-1.65,2.32][n%6];n++;
   for(let i=0;i<5;i++){
     let x=s+i*3.68,u=lane(x,target+.35*Math.sin(i*.77+n*1.4));
     if(u!==null)put(x,u,'coin');
   }
 }
 // Spread the allowance around the complete lap, preserving safe lanes and landing zones.
 const budget=track.id?90:300;
 if(pickups.length>budget){
   const stride=pickups.length/budget;
   const keep=Array.from({length:budget},(_,i)=>pickups[Math.floor((i+.5)*stride)]);
   pickups.splice(0,pickups.length,...keep);
 }
 // The opening bomb has a clear line of sight to the first barrier.
 const order=['bomb','magnet','shield','burst','magnet','burst','bomb','shield'];
 let slot=0;
 for(let s=2.45;s<route-25;s+=76){
   for(let delta=0;delta<67;delta+=2.5){
     let x=s+delta;if(x>route-15)break;
     let u=lane(x,slot%3===2?-.68:slot%3===1?.61:0);
     if(u===null||pickups.some(p=>Math.abs(p.s-x)<3.24))continue;
     let kind=order[slot++%order.length];
     // Put bombs within immediate range of a barrier.
     if(kind==='bomb'&&!groups.some(g=>g.s>x+13&&g.s<=x+81))kind=slot%8===1?'shield':'magnet';
     put(x,u,kind);break;
   }
 }
 track.pickups=pickups.sort((a,b)=>a.s-b.s);
 track.pickBins=Array.from({length:Math.ceil(route/16)},()=>[]);
 for(const [i,p] of pickups.entries()){
   p.i=i;
   for(let b=Math.max(0,Math.floor((p.s-15)/16));b<=Math.floor((p.s+15)/16);b++)track.pickBins[b]?.push(p);
 }
}
export function resetPowers(k){
 k.coins=0;k.slot='';k.taken=new Set();k.magnet=0;k.shield=0;k.burst=0;
 k.nitrous=0;k.crushed=0;k.blast=null;k.rescues=0;k.itemCount=0;
}
export function pickup(k){
 if(k.s<0||k.air)return;
 for(const p of k.track.pickBins[Math.floor(k.s/16)]||[]){
   if(k.taken.has(p.i))continue;
   let ds=p.s-k.s,du=p.u-k.u;
   const coin=p.kind==='coin',mag=coin&&k.magnet>0;
   if(mag?ds*ds+du*du>13**2:Math.abs(ds)>1.57||Math.abs(du)>(coin?1.4:1.66))continue;
   k.taken.add(p.i);
   if(coin){k.coins++;k.event('coin',p)}
   else{
     k.itemCount++;
     k.event('pickup',p);
     if(k.manualItems)k.slot=p.kind; // For replay of a verified pre-update race only.
     else activate(k,p.kind);
   }
 }
}
export function breakGroup(k,g,bomb=false){
 if(!g||k.fallen.has(g.members[0]))return false;
 for(const i of g.members){
   const [s,u]=k.track.obstacles[i];
   k.fallen.set(i,{s,u,hard:true,t:k.clock,side:Math.sign(u-k.u)||g.side||1,v:k.v,bomb});
 }
 k.crushed++;
 return true;
}
export function useItem(k){
 if(!k.slot||k.done||!activate(k,k.slot))return false;
 k.slot='';return true;
}
function activate(k,what){
 if(what==='bomb'){
   const ahead=k.track.groups.filter(g=>g.s>=k.s-1.5&&g.s<=k.s+85&&!k.fallen.has(g.members[0]));
   // If a previous bomb removed the stack, clear the nearest remaining cone.
   let target=ahead[0];
   if(!target){
     if(k.manualItems)return false;
     const cone=k.track.obstacles.find(([s,,,,type],i)=>!type&&s>=k.s&&s<=k.s+85&&!k.fallen.has(i));
     if(!cone){k.event('clearRoad');return true}
     target={s:cone[0]};
   }
   for(const g of ahead)if(g.s-target.s<15)breakGroup(k,g,true);
   for(const [i,[s,u,,,type]] of k.track.obstacles.entries()){
     if(!type&&s>=k.s-1&&Math.abs(s-target.s)<8&&!k.fallen.has(i))
       k.fallen.set(i,{s,u,t:k.clock,side:Math.sign(u)||1,v:25});
   }
   k.blast={at:k.clock,s:target.s};
 }else k[what]=items[what].seconds;
 k.event(what);return true;
}
