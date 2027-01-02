// Shared, deterministic race rules. All pickups have a road coordinate, never a screen coordinate.
export const VERSION='sky-6';
export const cars=[
 {name:'红梅 07',paint:'#ff515a',type:'均衡',level:1,grip:0,launch:0,top:0},
 {name:'薄荷海豚',paint:'#17dfc6',type:'灵巧',level:2,grip:.9,launch:.24,top:-.22},
 {name:'星际彗星',paint:'#a586ff',type:'极速',level:4,grip:-.35,launch:.37,top:.48},
 {name:'曜影 GT',paint:'#193264',type:'竞速',level:5,grip:.4,launch:.64,top:.8},
 {name:'炽翼 V12',paint:'#ff8823',type:'超跑',level:6,grip:1.22,launch:1.18,top:1.58}
];
// Indexed by current level. Prices are consecutive, required full laps are cumulative.
export const costs=[0,30,100,170,300,450];
export const requiredLaps=[0,1,2,3,5,8];
export function remaining(p,target=p.level+1){
 const price=costs.slice(p.level,target).reduce((a,b)=>a+b,0);
 const coins=Math.max(0,price-p.coins),laps=Math.max(0,requiredLaps[target-1]-(p.completed||0));
 return {price,coins,laps,ready:price>0&&laps===0&&coins===0};
}
export const items={
 magnet:{name:'磁铁',color:'#ff6092',seconds:7},
 bomb:{name:'炸弹',color:'#ff9d43',seconds:0},
 shield:{name:'无敌',color:'#36ddec',seconds:4.6},
 burst:{name:'爆发',color:'#aa84ff',seconds:1.08}
};
export function tuning(level=1,car=0){
 const L=Number.isInteger(level)&&level>=1&&level<=costs.length?level:1;
 const model=Number.isInteger(car)&&cars[car]?.level<=L?car:0;
 const b=L-1,c=cars[model];
 return {level:L,car:model,grip:.76*b+c.grip,launch:1.02*b+c.launch,top:1.27*b+c.top};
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
     // Avoid wasting a one-item slot on an empty bridge or a last-instant bomb.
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
   else{k.slot=p.kind;k.itemCount++;k.event('pickup',p)}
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
 if(!k.slot||k.done)return false;
 const what=k.slot;
 if(what==='bomb'){
   const ahead=k.track.groups.filter(g=>g.s>=k.s-1.5&&g.s<=k.s+85&&!k.fallen.has(g.members[0]));
   if(!ahead.length)return false;
   const target=ahead[0];
   for(const g of ahead)if(g.s-target.s<15)breakGroup(k,g,true);
   for(const [i,[s,u,,,type]] of k.track.obstacles.entries()){
     if(!type&&s>=k.s-1&&Math.abs(s-target.s)<8&&!k.fallen.has(i))
       k.fallen.set(i,{s,u,t:k.clock,side:Math.sign(u)||1,v:25});
   }
   k.blast={at:k.clock,s:target.s};
 }else k[what]=items[what].seconds;
 k.slot='';k.event(what);return true;
}
