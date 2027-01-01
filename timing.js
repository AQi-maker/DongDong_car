import {offsets} from './beats.js';
// Times come from the same looping audio timeline, even when the player mutes the mix.
export function beat(i){
 const n=offsets.length;
 return .5*i+offsets[((i%n)+n)%n]/1000;
}
export const early=.202,late=.218;
export class Combo{
 constructor(kart,rng=Math.random,onBeat=()=>{}){
   this.k=kart;this.rng=rng;this.onBeat=onBeat;
   this.n=0;this.best=0;this.queue=[];this.at=null;
   this.t=0;this.feedback=0;this.state='off';this.error=0;this.lastTap=-10;
 }
 get active(){return this.state==='ask'}
 get expected(){return this.queue[this.n]}
 get target(){return beat(this.at+this.n)}
 get delta(){return this.target-this.t}
 get ready(){return this.delta<=early&&this.delta>=-late}
 generate(){
   this.queue=[];
   for(let j=0;j<4;j++){
     let code=this.rng()>.5?1:0;
     if(j>1&&this.queue[j-1]===this.queue[j-2])code=1-this.queue[j-1];
     this.queue.push(code);
   }
   this.n=0;this.state='ask';this.onBeat('ask');
 }
 tick(t){
   this.t=t;
   if(this.k.done){this.state='off';return}
   if(!this.k.started)return;
   if(this.at===null)this.at=4*Math.ceil((this.t+3.74)/2);
   if(this.active){
     if(this.delta< -late)this.fail('慢了');
   }else{
     if(t>=this.feedback)this.state='off';
     if(t>beat(this.at)+2)this.at=4*Math.ceil((this.t+2.44)/2);
     if(t>=beat(this.at)-1.23&&this.state==='off')this.generate();
   }
 }
 fail(reason){
   this.reason=reason;this.state='miss';this.feedback=this.t+.77;this.n=0;
   this.at+=12;this.onBeat('miss');
 }
 hit(key,t=this.t){
   if(!this.active||this.k.done||t-this.lastTap<.095)return false;
   this.t=t;this.lastTap=t;
   if(this.delta>.405&&this.n===0)return false;
   if(key!==this.expected){this.fail('按错了');return false}
   if(!this.ready){this.fail(this.delta>0?'早了':'慢了');return false}
   this.error=Math.abs(this.delta);
   this.n++;this.best=Math.max(this.n,this.best);
   if(this.n===4){
     this.state='bonus';this.feedback=t+1.29;this.at+=20;
     // Keep free charges separate from normal gauge segments. A full tank cannot eat a combo.
     this.k.bonus++;this.k.combos++;this.onBeat('bonus',4);
   }else this.onBeat('correct',this.n);
   return true;
 }
}
