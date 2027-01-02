import {circuitProps,tuning,engineBase,motorForce,resetPowers,pickup,breakGroup,useItem} from './racing.js';
// All distances are metres. Lane is positive to the right of the current path tangent.
// Integration is independent of presentation FPS; this module also runs in the headless simulator.
export const H=1/120, G=9.81, TAU=Math.PI*2;
export const clamp=(n,a,b)=>Math.min(b,Math.max(a,n)), mix=(a,b,w)=>a+(b-a)*w;
export function smooth(a,b,n){let t=clamp((n-a)/(b-a),0,1);return t*t*(3-2*t)}
export const follow=(a,b,rate,dt)=>a+(b-a)*(1-Math.exp(-rate*dt));
export const wrap=(x,L)=>x-L*Math.floor(x/L);
export const fmt=(s,ms=true)=>{
 if(!Number.isFinite(s)||s<0)return '–:––'+(ms?'.–––':'');
 const t=Math.floor(s*1000+.0001);
 return Math.floor(t/60000)+':'+String(Math.floor(t/1000)%60).padStart(2,'0')+(ms?'.'+String(t%1000).padStart(3,'0'):'');
};
export const STAGES=['迎春雪城','启程虹桥','奶糖云堡','蜜糖长桥','兔耳湾','云顶飞桥','毛线小径','云海螺旋','纸箱工坊','晴空栈道','樱川夏祭','回城云梯','雪林长弯','冰河飞桥','迎春冲线'];
export function launchHeight(r,t){
 const f=clamp(1+(t-r[0])/r[3],0,1);
 return (3-2*f)*f*f*r[2]+r[4]*f*f*(f-1);
}
const vzLaunch=(r,v)=>v*r[4]/r[3];
function interpolate(a,b,c,d,k){
 return b+.5*k*((c-a)+k*(2*a-5*b+4*c-d+k*(3*(b-c)+d-a)));
}
export class Circuit{
 constructor(data,id){
  Object.assign(this,data);
  this.id=id;this.N=this.rows.length;this.title=id?'雪城短道':'五岛环游';
  const rows=this.rows,L=this.N,d=this.step;
  const get=i=>rows[(i+L)%L];
  for(let i=0;i<L;i++){
   let a=get(i-2),b=get(i+2),u=get(i-5),v=get(i+5),r=rows[i];
   let dx=b[0]-a[0],dy=b[1]-a[1],ds=Math.hypot(dx,dy);
   r[4]=dx/ds;r[5]=dy/ds;r[6]=ds/(4*d);
   r[7]=(b[2]-a[2])/ds;
   let p=Math.atan2(r[1]-u[1],r[0]-u[0])-Math.atan2(v[1]-r[1],v[0]-r[0]);
   r[8]=Math.atan2(Math.sin(p),Math.cos(p))/Math.max(.5,5*d*r[6]);
  }
  for(let i=0;i<L;i++){
   let r=rows[i],k=0;
   for(let j=-4;j<=4;j++)k+=get(i+j)[8]*(5-Math.abs(j))*.04;
   r[9]=k;
   // Preview the highest speed at which the tyres can still generate the necessary lateral force.
   r[10]=Math.min(51,Math.sqrt(17.8/Math.max(.0002,Math.abs(k))));
  }
  for(let j=2*L-1;j>=0;j--){
   const r=get(j); r[10]=Math.min(r[10],Math.sqrt(get(j+1)[10]**2+2*d*13.25*r[6]));
  }
  this.bins=Array.from({length:Math.ceil(this.length/8)},()=>[]);
  this.obstacles.forEach(([s,u,w,l,type],i)=>{
    const v={s,u,w,l,type,i};
    for(let t=Math.max(0,Math.floor((s-l-3)/8));t<=Math.floor((s+l+3)/8);t++)this.bins[t]?.push(v)
  });
  // Choose a landing point a few metres past each gap, on the receiving ribbon.
  this.launchSpeeds=this.jumps.map(([s,t,h,len,rise])=>{
    const a=this.at(s),b=this.at(t+5),d=Math.hypot(b.x-a.x,b.y-a.y);
    const grade=a.grade+rise/len,drop=a.z+h+grade*d-b.z;
    return Math.sqrt(G*d*d*(1+grade*grade)/(2*Math.max(drop,1)));
  });
  this.hints=[];
  for(let a of this.obstacles){
    if(a[4]!==0&&(!this.hints.length||a[0]>this.hints.at(-1).s+6))this.hints.push({s:a[0],dir:-Math.sign(a[1])})
  }
  circuitProps(this);
  this.cuts=[...this.sectors.map(s=>s[0]),this.length];
  this.bounds=[Math.min(...rows.map(p=>p[0])),Math.min(...rows.map(p=>p[1])),Math.max(...rows.map(p=>p[0])),Math.max(...rows.map(p=>p[1]))];
 }
 at(s,u=0){
  const n=this.N,i=wrap(s/this.step,n),k=Math.floor(i),t=i-k;
  const a=this.rows[(k+n-1)%n],b=this.rows[k],c=this.rows[(k+1)%n],d=this.rows[(k+2)%n];
  let tx=mix(b[4],c[4],t),ty=mix(b[5],c[5],t);
  const scale=1/Math.hypot(tx,ty);tx*=scale;ty*=scale;
  const x=interpolate(a[0],b[0],c[0],d[0],t),y=interpolate(a[1],b[1],c[1],d[1],t);
  let z=interpolate(a[2],b[2],c[2],d[2],t);
  return {x:x+ty*u,y:y-tx*u,z,w:mix(b[3],c[3],t),tx,ty,met:mix(b[6],c[6],t),grade:mix(b[7],c[7],t),k:mix(b[9],c[9],t),limit:mix(b[10],c[10],t)};
 }
 ramp(s){
   for(let r of this.jumps)if(s>=r[0]-r[3]&&s<=r[0])return r;
   return null;
 }
 floor(s){
  const r=this.ramp(s);
  let p=this.at(s);
  return p.z+(r?launchHeight(r,s):0);
 }
 segment(s){
   let j=0;
   while(j+1<this.sectors.length&&s>=this.sectors[j+1][0])j++;
   return j;
 }
 nearest(x,y){
   let j=0,min=Infinity;
   for(let i=0;i<this.N;i++){
    let q=this.rows[i],d=(q[0]-x)**2+(q[1]-y)**2;
    if(d<min){j=i;min=d}
   }
   let r=this.rows[j],dx=x-r[0],dy=y-r[1];
   return [j*this.step+(dx*r[4]+dy*r[5])/r[6],dx*r[5]-dy*r[4]];
 }
}
export const pendulum=(s,t)=>.50*Math.sin(t*2.74+s*.312)-.145;
export const gateRaise=(s,d)=>.025+1.411*smooth(34,12,Math.abs(s-d));
export function pose(track,v){
 let p=track.at(v.s,v.u);
 let a=v.angle+v.slip;
 let c=Math.cos(a),sn=Math.sin(a);
 const tilt=v.pitch||0,ct=Math.cos(tilt);
 return {x:p.x,y:p.y,z:v.z,tx:(p.tx*c+p.ty*sn)*ct,ty:(p.ty*c-p.tx*sn)*ct,tz:Math.sin(tilt),rx:p.ty*c-p.tx*sn,ry:-p.tx*c-p.ty*sn,base:p};
}
// Half a car projected across the track plus a small clearance at both ends.
const clearance=yaw=>1.39*Math.abs(Math.cos(yaw))+2.09*Math.abs(Math.sin(yaw));
export class Kart{
 constructor(track,settings={},onEvent=()=>{}){
  this.track=track;
  Object.assign(this,tuning(settings.level,settings.car));
  this.prefs=settings;this.event=onEvent;
  this.laps=settings.laps===3?3:1;this.reset();
 }
 reset(){
  resetPowers(this);
  this.bonus=0;this.combos=0;this.fallen=new Map();this.coneLock=0;
  this.s=-9.76;this.u=0;this.lap=1;this.time=0;this.clock=0;this.started=false;this.done=false;
  this.lapTime=0;this.splits=[];this.bestLap=Infinity;this.section=0;this.wheel=0;this.hits=0;this.rails=0;this.pads=0;this.flights=0;
  this.skidMeters=0;this.energy=.57;this.peak=0;this.lock=0;this.lastPad=-99;this.clearMotion();
 }
 clearMotion(){
  this.v=0;this.angle=0;this.slip=0;this.steer=0;this.wheelSteer=0;this.counterTime=0;
  this.slide=0;this.driftTime=0;this.boost=0;this.burn=0;this.bump=0;
  this.z=this.track.floor(this.s);this.vz=0;this.air=false;this.flight=0;
  this.pitch=Math.atan(this.track.at(this.s).grade);this.roll=0;this.shock=0;this.spring=0;this.springV=0;this.shake=0;this.railLock=0;
  this.corner=0;this.acc=0;this.direction=0;this.slideHold=0;this.penalty=0;
 }
 useItem(){return useItem(this)}
 get powered(){return this.boost>0||this.burst>0}
 get progress(){return clamp((this.s/this.track.length+this.lap-1)/this.laps,0,1)}
 get speed(){return this.v*3.6}
 get spot(){return this.track.sectors[this.section][1]}
 get location(){return STAGES[this.spot]}
 recoverKart(){
   // Move backwards on the same leg only. Never jump across a timing gate.
   let s=this.s,course=this.track;
   if(this.done)return;
   this.nitrous=0;this.burst=0;this.rescues++;
   s=Math.max(this.started?0:-9.76,s-4.25);
   let j=course.jumps.find(a=>s>=a[0]-a[3]&&s<a[1]+1.5);
   if(j)s=j[0]-j[3]-8;
   for(let k=0;k<20&&course.obstacles.some(a=>Math.abs(a[0]-s)<3.1);k++)s-=1;
   this.s=Math.max(this.started?.1:-9.76,s);this.u=0;this.clearMotion();
   this.section=course.segment(this.s);this.v=5;
   this.event('reset');
 }
 nitro(){
   if(this.done||this.air||this.bump>.18||(this.bonus===0&&this.energy<.332)||this.nitrous>.12||this.burst>0)return false;
   if(this.bonus>0)this.bonus--;else this.energy=Math.max(0,this.energy-1/3);this.boost=this.nitrous=1.78;
   this.event('nitro');return true;
 }
 impact(strength,side,kind){
   this.shake=Math.max(this.shake,.35+.6*strength);
   this.springV-=strength*.40;
   this.shock=side*strength;this.slideHold=0;
   if(kind==='rail')this.rails++;else this.hits++;
   this.event(kind,strength);
 }
 handleHazard(o){
   if(this.shield>0||this.fallen.has(o.i))return;
   const d=o.s-this.s,l=this.u-o.u;
   if(Math.abs(d)>o.l+2.1||Math.abs(l)>o.w+1.89)return;
   let yaw=this.angle+this.slip,hx=1.18+.47*Math.abs(Math.sin(yaw)),hy=1.27+.35*Math.abs(Math.sin(yaw));
   // Rounded box versus a second padded box. Side glances cost less than a head-on impact.
   const x=Math.abs(l)-o.w-hx+.27,y=Math.abs(d)-o.l-hy+.27,r=.372;
   if(Math.max(0,x)**2+Math.max(0,y)**2>=r*r)return;
   let side=Math.abs(l)>.08?Math.sign(l):-Math.sign(o.u);
   const front=y>x-.075&&d>0,soft=o.type===0;
   if(front&&Math.abs(o.u)<this.track.at(this.s).w-1.4)side=-Math.sign(o.u)||1;
   let v=this.v,shock=clamp(v/37,.10,1);
   if(!soft){
     // One impact launches the entire stack. A nitrous or burst charge retains more momentum.
     const charged=this.nitrous>0||this.burst>0;
     if(breakGroup(this,this.track.blockById.get(o.i))){
       this.impact((charged?.42:.77)*shock,side,'smash');
       this.v*=charged?(front?.80:.88):(front?.55:.73);
       this.angle+=side*(charged?.018:.044);
       if(!charged){this.boost*=.32;this.bump=.24;this.driftTime=0}
     }
     return;
   }
   this.fallen.set(o.i,{t:this.clock,s:o.s,u:o.u,side:-side,v});
   if(this.coneLock<=0&&v>1){
     this.impact(shock*.43,side,'cone');
     this.coneLock=.24;this.v*=front?.895:.955;
     this.angle+=side*.032;if(!this.nitrous)this.boost*=.79;
   }
 }

 step(cmd={},dt=H){
  if(this.done)return;
  const track=this.track;
  this.clock+=dt;
  const was=this.s,prevSpeed=this.v,oldRun=this.legacyPhysics;
  for(let key of ['boost','bump','railLock','lock','coneLock','nitrous','burst','shield','magnet'])this[key]=Math.max(0,this[key]-dt);
  this.shake*=Math.exp(-7.2*dt);this.shock*=Math.exp(-10*dt);
  let steer=clamp(+cmd.steer||0,-1,1),brake=!!cmd.brake;
  if(cmd.reset)this.recoverKart();
  if(this.manualItems&&cmd.item)this.useItem();
  if(cmd.boost)this.nitro();
  let p=track.at(this.s),v=this.v;
  let ramp=track.ramp(this.s);
  let curve=p.k;
  // Countersteer and release get a faster response than initial steering.
  // Keep the quick response just past centre, then return to normal turn-in.
  this.counterTime=!steer?0:this.steer*steer<-.035?.072:Math.max(0,this.counterTime-dt);
  const reversing=this.counterTime>0;
  this.steer=follow(this.steer,steer,reversing?Math.max(22,this.response*(22/14.6)):steer===0?19:this.response,dt);
  let powered=this.powered;
  const ahead=cmd.drift&&!this.air?track.at(this.s+clamp(v*.32,3,12)).k:curve;
  const arc=.63*curve+.37*ahead;
  let turn=clamp(arc*28+this.steer*.59,-1,1);
  const wants=cmd.drift&&!this.air&&v>9.7&&(Math.abs(turn)>.128||Math.abs(this.steer)>.29||this.slide>.34)&&!brake;
  if(wants&&this.slide<.16)this.direction=Math.sign(turn)||1;
  if(wants&&Math.abs(turn)>.38&&turn*this.direction<0)this.direction=Math.sign(turn);
  this.slide=follow(this.slide,wants?1:0,wants?8.9:7.6,dt);
  if(!this.air){
   if(wants){
    this.driftTime+=dt;
    const qualified=Math.abs(curve)>.009||Math.abs(this.steer)>.37;
    if(qualified&&this.bump<=0){
     this.slideHold+=dt*clamp(v/24,.47,1.65);
     this.skidMeters+=v*dt;
     this.energy=Math.min(1,this.energy+dt*(.121+.076*Math.abs(turn)));
    }
   }else if(this.driftTime>0){
    if(this.slideHold>.61&&!brake&&this.bump<=0){
     this.boost=Math.max(this.boost,.37+Math.min(.73,this.slideHold*.22));
     this.event('drift',this.slideHold);
    }
    this.slideHold=0;this.driftTime=0;
   }
   const assisted=this.prefs.assist!==false;
   const cap=oldRun?((this.burst>0?engineBase.burst:powered?engineBase.nitro:engineBase.speed)+this.top)
     :this.burst>0?this.burstKph/3.6:powered?this.nitroKph/3.6:engineBase.speed+this.top;
   // Once the driver initiates a slide the established drift line and cornering
   // profile take over. In grip mode, lift off earlier with the brake or run wide.
   const driftGrip=oldRun?1:smooth(.03,.54,this.slide);
   const limit=p.limit;
   const prior=limit*((assisted?1.015:1.106)+this.slide*.154+(this.burst>0?.186:powered?.104:0)+this.grip*.012);
   // A narrow merge has less margin for corrections than the wide racing surface.
   const preview=oldRun?p:track.at(this.s+v*.52);
   const merge=!oldRun&&assisted?1-smooth(4.9,7.15,Math.min(p.w,preview.w)):0;
   const ordinary=limit*((assisted?1.30:1.38)+(this.burst>0?.065:powered?.05:0)+this.grip*.008);
   const safety=oldRun?prior:mix(ordinary,prior,Math.max(driftGrip,merge));
   // As the bend opens, let the stronger engines put more of their power down.
   // Keep the tight-apex target and the steering geometry identical on every lap.
   const exit=smooth(21.5,34,limit)*(1-merge);
   const bias=clamp((this.top-4.6)*.016,-.12,.13);
   const delivery=oldRun?1:1+bias*exit*(bias>0?smooth(-1.8,3,preview.limit-limit):1);
   let goal=Math.min(cap,safety*delivery);
   // The curvature preview saturates at 51 m/s on open straights. Release that
   // artificial ceiling so the fastest car can use its full burst.
   if(!oldRun&&powered&&limit>39&&cap>goal)goal=mix(goal,cap,smooth(39,50,limit)*(1-merge));
   for(let j of track.jumps){
    let q=j[0]-this.s;
    if(q>=0&&q<j[3]+21.4&&!brake){
     const landing=track.launchSpeeds[track.jumps.indexOf(j)];
     goal=clamp(goal,landing-.35,landing+(assisted?1.1:3.8));
    }
   }
   const force=motorForce(v,goal,this.launch,powered,this.burst>0,brake,oldRun?null:this);
   let grade=p.grade;
   if(ramp){
    grade+=(launchHeight(ramp,Math.min(ramp[0],this.s+.064))-launchHeight(ramp,this.s-.064))/.128;
   }
   let drive=force-G*Math.sin(Math.atan(grade))-this.slide*(1.38+v*.027);
   if(this.bump>.13&&drive>0)drive*=.23;
   let normalGrip=(this.burst>0?36:powered?31.1:engineBase.grip)+this.slide*9.2+this.grip;
   const demand=Math.abs(curve)*v*v;
   // Milder bends still allow a clean grip line. Tightening radius and high speed
   // progressively consume the tyres' grip and reduce steering assistance.
   const severity=.42+.58*smooth(.012,.033,Math.abs(curve));
   const load=smooth(10,27,demand)*severity*(1-driftGrip)*(1-merge*.94);
   const cornerBudget=normalGrip-(5.8+(this.burst>0?10:powered?5.5:0))*load;
   let maxLat=cornerBudget*Math.sqrt(Math.max(.43,1-(drive/(normalGrip*1.76))**2));
   let w=Math.max(.45,p.w-clearance(this.angle+this.slip));
   let inward=0;
   if(!steer){
     inward=-this.u*(assisted?.33:.039);
     if(Math.abs(this.u)>w-.38)inward-=this.u*.431;
     inward*=1-load*.86;
   }
   // Tyre forces in the osculating road plane. Steering controls lateral velocity,
   // with slip angle and longitudinal load sharing a finite grip budget.
   let desired=this.steer*Math.min(this.steering,v*.504)*(1-.074*this.slide)+inward;
   // Holding drift into a corner follows its inside line. Opposite lock is always manual.
   if(assisted&&this.slide>0&&arc*this.steer>0){
     const blend=this.slide*smooth(.005,.024,Math.abs(arc));
     const apex=Math.sign(arc)*Math.min(2.35,w*.43)*Math.abs(this.steer);
     desired=mix(desired,(apex-this.u)*1.83,blend);
   }
   // Ease off just inside the rail. Release the assist immediately when turning away.
   if(assisted&&this.u*desired>0){
     const margin=w-Math.abs(this.u);
     desired*=.23+.77*smooth(.02,1.47,margin);
   }
   if(ramp&&assisted)desired=desired*.548-this.u*.75;
   const kEff=curve/Math.max(.585,1-curve*this.u);
   const vy=v*Math.sin(this.angle);
   const response=(reversing||!steer?9.85:7.38)-this.slide*1.98;
   // Partial feed-forward only: the tyres must produce the required lateral force.
   // At speed, a neutral wheel follows the tangent instead of completing the turn for the driver.
   const followCurve=1-load*(assisted?.86:1)*(1-.44*Math.max(0,this.steer*Math.sign(curve)));
   const latTarget=kEff*v*v*Math.cos(this.angle)*followCurve+(desired-vy)*response;
   let lateral=clamp(latTarget,-maxLat,maxLat);
   this.corner=follow(this.corner,lateral/normalGrip,12,dt);
   let yaw=v>1?lateral/v:0;
   let rotational=kEff*v*Math.cos(this.angle);
   this.angle+=dt*(yaw-rotational);
   if(v<3.5)this.angle*=Math.exp(-dt*(3.5-v)*2.2);
   this.angle=clamp(this.angle,-.48,.48);
   let slip=(.0225*this.corner+this.slide*this.direction*(.236+.196*Math.abs(turn)+.168*smooth(.012,.045,Math.abs(arc))))*smooth(3,15,v);
   this.slip=follow(this.slip,slip,8.25,dt);
   this.wheelSteer=follow(this.wheelSteer,clamp(Math.atan2(2.11*lateral,Math.max(70,v*v))+.09*this.steer-this.slip*1.07,-.349,.349),13,dt);
   const hardMax=oldRun?(this.burst>0?59.8:Math.max(49.8,v-this.top-19*dt))+this.top:
     Math.max((this.burst>0?this.burstKph:this.nitroKph)/3.6+1,v-19*dt);
   this.v=v=clamp(v+drive*dt,0,hardMax);
   this.acc=follow(this.acc,drive,14,dt);
   let dS=v*Math.cos(this.angle)/(p.met*Math.max(.56,1-curve*this.u));
   this.u+=Math.sin(this.angle)*v*dt;
   this.s+=dS*dt;
   this.pitch=follow(this.pitch,Math.atan(grade),19,dt);
   this.z=track.floor(this.s);
   if(ramp&&this.s>ramp[0]&&v>0){
    const a=track.at(ramp[0],this.u),b=track.at(ramp[1],this.u);
    const runX=b.x-a.x,runY=b.y-a.y;
    const norm=Math.hypot(runX,runY)||1;
    // Near the jump the track bends. Let the lip guide the launch along its chord.
    const assistedAngle=clamp(this.angle*.34,-.078,.078);
    const fwdX=runX/norm,fwdY=runY/norm;
    let horiz=v/Math.hypot(1,grade);
    this.flightVX=(fwdX*Math.cos(assistedAngle)+fwdY*Math.sin(assistedAngle))*horiz;
    this.flightVY=(fwdY*Math.cos(assistedAngle)-fwdX*Math.sin(assistedAngle))*horiz;
    this.air=true;this.flight=0;this.v=horiz;
    this.z=a.z+ramp[2];this.vz=Math.max(.1,vzLaunch(ramp,horiz)+horiz*a.grade);
    this.send=this.s;this.flights++;this.event('jump',horiz);
   }
   if(this.s>=0){
    for(let i=0;i<track.pads.length;i++){
     const [ds,w]=track.pads[i];
     if(this.lastPad===i||this.s<ds-4.2||this.s>ds+4.2||Math.abs(this.u)>w+.10)continue;
     this.lastPad=i;this.pads++;
     this.energy=Math.min(1,this.energy+.176);this.boost=Math.max(this.boost,1.693);
     this.event('pad',this.pads);
    }
   }
  }else{
   this.flight+=dt;
   // Preserve the accumulated lane offset in world space throughout the jump.
   const x=p.x+p.ty*this.u+this.flightVX*dt,y=p.y-p.tx*this.u+this.flightVY*dt;
   this.s+=(this.flightVX*p.tx+this.flightVY*p.ty)*dt/(p.met*Math.max(.57,1-p.k*this.u));
   let q=track.at(this.s);
   this.u=(x-q.x)*q.ty-(y-q.y)*q.tx;
   this.angle=Math.atan2(this.flightVX*q.ty-this.flightVY*q.tx,this.flightVX*q.tx+this.flightVY*q.ty);
   this.vz-=G*.5*dt;this.z+=this.vz*dt;this.vz-=G*.5*dt;
   this.pitch=follow(this.pitch,clamp(Math.atan2(this.vz,Math.max(5,this.v))*.657,-.244,.232),6.5,dt);
   this.corner*=Math.exp(-3*dt);this.slip*=Math.exp(-1.65*dt);
   if(this.z<=q.z+.005){
     this.z=q.z;this.air=false;
     const strength=clamp((this.v*q.grade-this.vz)/8.7,.16,1.68);
     this.springV=-strength*2.55;this.shake=.819*strength;
     this.vz=0;this.v*=.976;this.event('land',strength);
   }
  }
  if(!this.air&&this.s>0){
   pickup(this);
   const bin=track.bins[Math.floor(this.s/8)];
   if(bin)for(const o of bin)this.handleHazard(o);
   for(const ss of track.swing){
    if(Math.abs(ss-this.s)>3.1)continue;
    const a=pendulum(ss,this.clock);
    for(let side of [-1,1])this.handleHazard({s:ss,u:side*(3.62-2.739*Math.sin(a)),w:.58,l:.61,type:2,i:1000+ss+side},dt);
   }
  }
  const bound=track.at(this.s).w-clearance(this.angle+this.slip);
  if(Math.abs(this.u)>bound){
   let sign=Math.sign(this.u);
   this.u=bound*sign;
   if(this.angle*sign>0){
    let strength=Math.abs(Math.sin(this.angle)*this.v);
    if(strength>1.01&&this.railLock<=0){
     this.impact(Math.min(1,strength/8),-sign,'rail');
     // A glancing touch sheds less speed than arriving at the barrier with a high normal velocity.
     if(oldRun)this.v*=clamp(.898-.014*strength,.56,.88);
     else{
       this.v*=clamp(.89-.025*strength,.48,.87);
       this.bump=Math.max(this.bump,.13+Math.min(.32,.024*strength));
     }
     this.railLock=.537;this.boost*=.49;this.nitrous*=.49;this.burst*=.5;
    }
    this.angle=-sign*Math.min(.22,Math.abs(this.angle)*.391+.019);
    this.slip*=.61;
    if(this.air){
      let q=track.at(this.s);
      this.flightVX=this.v*(q.tx*Math.cos(this.angle)+q.ty*Math.sin(this.angle));
      this.flightVY=this.v*(q.ty*Math.cos(this.angle)-q.tx*Math.sin(this.angle));
    }
   }
   if(steer*sign>.2)this.v=Math.max(0,this.v-dt*7.2);
  }
  this.roll=follow(this.roll,-this.corner*.079,9,dt);
  this.springV+=(-this.spring*189-this.springV*12.6)*dt;this.spring=clamp(this.spring+this.springV*dt,-.091,.063);
  this.burn=follow(this.burn,this.powered&&!brake?1:0,10,dt);
  this.wheel+=.5*(this.v+prevSpeed)*dt*(1+.052*this.slide)/.418;
  this.peak=Math.max(this.peak,this.v);
  this.energy=clamp(this.energy+Math.max(0,this.s-was)*.000216,0,1);
  if(this.s>=0&&!this.started){
    this.started=true;this.event('start');
    this.time=-dt*clamp(-was/Math.max(1e-6,this.s-was),0,1);
  }
  if(this.started){
    this.time+=dt;let next=track.segment(this.s);
    if(next>this.section){
      this.section=next;this.event('section',this.spot)
    }
    if(this.s>=track.length){
       const t=this.time-dt*(this.s-track.length)/Math.max(1e-6,this.s-was);
       const lap=t-this.lapTime;this.lapTime=t;this.splits.push(lap);
       this.bestLap=Math.min(this.bestLap,lap);
       if(this.lap>=this.laps){
        this.time=t;this.done=true;this.s=track.length;
        this.event('finish',this.time);
       }else{
        this.lap++;this.taken.clear();this.fallen.clear();this.s-=track.length;this.section=0;this.lastPad=-99;this.event('lap',lap);
       }
    }
  }
 }
}
