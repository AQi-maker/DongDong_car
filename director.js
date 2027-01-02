import {pose,smooth,mix,clamp,follow,TAU} from './motion.js';
import {X,Y,Z,add,sub,dot,dir,v3,right,mul,cross,unit,camera,lerp,basis,at,rotation,pivot,mm} from './math.js';

// A bend warning gives the driver time to get ready. The steering cue comes
// later on the inside line, where an early turn would scrape the guardrail.
export function driftCue(k){
 if(k.air||k.slide>=.26||k.v<=22)return null;
 const preview=clamp(k.v*1.48,38,68);
 for(const turn of k.track.driftTurns||[]){
   const ahead=turn.entry-k.s;
   if(ahead<=-5||ahead>=preview)continue;
   const inside=clamp((k.u*turn.sign-2)*2.15,0,9);
   return {sign:turn.sign,now:ahead<clamp(k.v*.5,11,18)-inside};
 }
 return null;
}

// Both axles are independent of the sprung chassis. Inner and outer wheels
// follow different radii, and the front knuckles take on a little caster camber.
export function frontWheels(steer){
 let abs=Math.abs(steer),s=Math.sign(steer);
 const turn=2.11/Math.tan(Math.max(abs,.00001));
 return [-1,1].map(side=>{
   const a=abs<.00001?0:s*Math.atan(2.11/(turn+s*side*1.094));
   return {yaw:-a,camber:-.204*a,side};
 });
}
export function assemble(track,k,t,deploy=k.burn){
 const p=pose(track,k),o=v3(p);
 const x=[-p.rx,-p.ry,0],y=mul(dir(p),-1),z=cross(x,y);
 const rig=basis(x,y,z,o);
 const roll=clamp(k.roll,-.056,.056)*.55;
 const bounce=.005*Math.sin(k.wheel*1.72)*smooth(2,26,k.v);
 const spring=k.spring*.56+bounce;
 const cab=mm(rig,mm(at(0,0,spring),
    mm(pivot(Y,roll,[0,0,.51]),pivot(X,clamp(-k.acc*.00127,-.021,.024),[0,0,.39]))));
 const sway=k.steer*.089+k.corner*.097+Math.sin(t*2.16)*.043;
 const head=mm(cab,mm(pivot(Z,-sway,[0,.17,1.15]),pivot(Y,k.corner*.045+Math.sin(t*2.2)*.026,[0,.13,1.09])));
 const scarf=mm(cab,pivot(X,.068*Math.sin(t*4.8+k.clock*7.31)+.034*k.burn,[0,.86,1.34]));
 // Keep the scarf tails clear of the alternate high wing supports at full suspension travel.
 const ribbon=k.car?mm(scarf,[1,0,0,0,0,.364,0,.869*.636,0,0,1,0]):scarf;
 let pieces={body:[cab],head:[head],scarf:[ribbon]};
 if(k.car===4){
   // Scale the complete driver and head about the same seat datum, inside the roof.
   const seat=[.738,0,0,0,0,.738,0,-.025,0,0,.738,-.123];
   const yaw=mm(pivot(Z,-sway*.61,[0,.17,1.15]),pivot(Y,k.corner*.036,[0,.13,1.09]));
   const lift=smooth(.03,.98,deploy||0);
   pieces={body:[mm(cab,seat)],head:[mm(mm(cab,seat),yaw)],skin4:[cab],glass4:[cab],
     wing4:[mm(cab,pivot(X,.173*lift,[0,1.817,1.258]))]};
 }
 if(k.car===3){
   const lift=smooth(.04,.98,deploy||0);
   pieces.wing3=[mm(cab,mm(at(0,.012*lift,.163*lift),pivot(X,.19*lift,[0,1.457,1.355])))];
 }
 const steers=frontWheels(k.wheelSteer);
 for(let i=0;i<2;i++){
   const a=steers[i],list=[],guards=[];
   for(let j=0;j<2;j++){
    const steering=j?0:a.yaw,tilt=j?0:a.camber;
    const m=mm(rig,mm(at(1.094*a.side,j?1.055:-1.055,.42+.125*Math.abs(tilt)),
        mm(rotation(Z,steering),rotation(Y,tilt))));
    list.push(mm(m,rotation(X,k.wheel)));
    guards.push(m);
   }
   pieces['wheel'+i]=list;
   if(k.car!==4)pieces['fender'+i]=guards;
   pieces[(k.car===4?'rim4':k.car===3?'alloy':'hub')+i]=list;
 }
 return {pieces,rig,cab,p,o,side:x};
}
export class Director{
 constructor(){this.reset();this.turn=this.yaw=-.7}
 reset(){this.rear=null;this.lane=null;this.pitch=null;this.drive=null;this.zoom=null;this.roll=0}
 view(k,aspect,phase,time,dt,opening,comfort=false){
   const track=k.track,s=k.s,q=track.at(s,k.u),f=dir(q),r=right(q);
   const speed=smooth(3,48,k.v),hero=[q.x,q.y,k.z+.987];
   const portraitFollow=1-smooth(.456,.82,aspect),zoom=1-smooth(.75,1.47,aspect);
   let garage=phase==='garage',menu=garage||phase==='menu'||phase==='result'||phase==='flyby';
   let distance=6.93+speed*3.174+k.burn*.556+zoom*1.65;
   let height=3.546+speed*1.207+zoom*.67;
   let lens=.493+speed*.019+k.burn*.036+zoom*.223;
   const bump=comfort?0:Math.min(k.shake,1.13);
   const shake=Math.sin(time*48.1)*bump*.118;
   // The road centreline leads the lens. Keep the rear of the kart framed even in a slide.
   const bend=track.at(s+5+k.v*.179,0);
   const behind=track.at(s-distance);
   const rearHeading=unit(lerp(dir(behind),f,.716));
   let followDir=unit(lerp(rearHeading,dir(bend),.089));
   if(this.drive===null||menu||dt>.35)this.drive=followDir;
   this.drive=unit(lerp(this.drive,followDir,1-Math.exp(-13.95*dt)));
   let rear=add(add(hero,this.drive,-distance),r,-.108*k.u-.417*Math.sin(k.angle));
   let ground=track.at(s-distance).z;
   let high=Math.max(0,k.z-q.z);
   let goalPitch=(q.z-ground)*.54+.32*(bend.z-q.z);
   if(this.pitch===null||menu)this.pitch=goalPitch;
   this.pitch=follow(this.pitch,goalPitch,8.76,dt);
   rear[2]=Math.max(ground+1.38,hero[2]+height-.986-this.pitch-high*.28+shake);
   const anticipated=add(hero,unit(lerp(f,dir(bend),.65)),4.019+speed*1.6);
   let target=add(anticipated,r,-k.u*.218+.423*Math.sin(k.angle)+shake*.37);
   // Reserve horizontal space for the rear wing at full yaw on tall phones.
   // Keep the original chase distance and pitch. The look-ahead still points into the turn.
   if(portraitFollow>0&&!menu){
     const lead=(4.019+speed*1.6)/distance;
     for(let j=0;j<2;j++)target[j]=mix(target[j],hero[j]+(hero[j]-rear[j])*lead,.78*portraitFollow);
     lens=Math.max(lens,.343/aspect);
   }
   target[2]=hero[2]+(bend.z-q.z)*.43+.104-high*.252;
   this.roll=follow(this.roll,comfort?0:-k.corner*.026+k.shock*.036,6.627,dt);
   let eye=rear,aim=target,dx=0,dy=-.118+zoom*.032,roll=this.roll+shake*.044;
   if(menu){
     if(garage)this.yaw=comfort?this.turn:follow(this.yaw,this.turn,10.436,dt);
     const yaw=garage?this.yaw:-.596+.056*Math.sin(time*.324);
     const direction=add(mul(f,Math.cos(yaw)),r,Math.sin(yaw));
     const compact=aspect<1.04,portrait=aspect<.78;
     const radius=(compact?5.02+.42*smooth(.58,.96,aspect):5.42)+(k.car===4&&!garage?.48:0);
     eye=add(hero,direction,radius);eye[2]=hero[2]+1.26+Math.sin(time*.48)*.062;
     aim=add(hero,Z,k.car===4&&!garage?-.173:-.07);
     lens=compact?Math.max(.552,.451/aspect):Math.max(.338,.657/aspect);
     dx=compact?0:.419;dy=compact?(portrait?.063:.046):-.016;roll=0;
     if(garage){
       const upright=aspect<1.08;
       const edge=this.garageEdge??.49;
       dx=upright?0:edge;dy=upright?edge+.022:.016;
       lens=upright?Math.max(.349/(1-edge),.535/aspect):Math.max(.427,.504/(aspect*(1-edge)));
     }
     if(phase==='result'){
       eye=add(hero,direction,5.83);eye[2]+=1.39;lens*=1.125;
     }
   }else if(phase==='orbit'){
     // Start at the chase position, circle through a low front three-quarter shot, then line up.
     const w=clamp(opening,0,1);
     const u=w*w*(3-2*w),a=u*TAU;
     let qd=smooth(0,.288,w)*smooth(1,.712,w);
     const radial=add(mul(f,-Math.cos(a)),r,Math.sin(a));
     eye=add(hero,radial,mix(distance,k.car===4?5.6:4.95,qd));eye[2]=mix(rear[2],hero[2]+1.028,qd);
     aim=lerp(target,add(hero,Z,k.car===4?-.153:-.057),qd);
     lens=mix(lens,Math.max(.343,.446/aspect),qd);dy*=1-qd;
   }
   // The starting arch can cross the chase lens as the first bomb goes off.
   // Trim only the foreground behind the kart while passing under the crossbar.
   const gap=distance-s;
   const arch=phase==='race'?smooth(7.5,4.5,gap)*smooth(-5,-2,gap):0;
   const near=mix(.139,Math.min(4.2,(eye[2]-ground)*.91/Math.max(1,lens+.2)),arch);
   return camera(eye,aim,lens,aspect,dx,dy,roll,508,near);
 }
}
