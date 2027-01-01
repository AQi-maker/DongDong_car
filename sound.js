import {clamp} from './motion.js';

// All prompt times refer to the audible output of this clock, including segment reloads.
// When the browser has no audio device the same timeline advances on performance.now().
const stamp=()=>performance.now()*.001;
export class Soundtrack{
 constructor(settings){
   this.pref=settings;this.ctx=null;this.playing=false;this.anchor=0;this.paused=0;
   this.source=null;this.music=null;this.bytes=null;this.last=0;this.sync=0;
   this.prepare();
 }
 async prepare(){
   try{
     let reply=await fetch('./data/cloud-skipping.mp3',{priority:'low'});
     if(!reply.ok)throw Error('HTTP '+reply.status);
     this.bytes=await reply.arrayBuffer();
     if(this.ctx)await this.decode();
   }catch(e){this.warning='配乐加载失败，已保留节拍提示';}
 }
 async decode(){
   if(this.pending||!this.bytes||this.music||!this.ctx)return;
   this.pending=true;
   try{
     this.music=await this.ctx.decodeAudioData(this.bytes.slice(0));this.bytes=null;
     if(this.playing)this.connectTrack();
   }catch(e){this.warning='当前设备无法解码配乐'}
   this.pending=false;
 }
 unlock(){
   if(!this.ctx){
     try{
       let AC=window.AudioContext||window.webkitAudioContext;
       const c=this.ctx=new AC({latencyHint:'interactive'});
       let out=this.out=c.createGain();out.connect(c.destination);
       this.score=c.createGain();this.score.connect(out);
       this.sound=c.createGain();this.sound.connect(out);
       this.filter=c.createBiquadFilter();this.filter.type='lowpass';this.filter.frequency.value=260;
       this.rev=c.createGain();this.rev.gain.value=0;
       this.rev.connect(this.filter);this.filter.connect(this.sound);
       this.pistons=[1,2.024,3.016].map((n,i)=>{
         const o=c.createOscillator(),g=c.createGain();g.gain.value=[.61,.27,.12][i];
         o.type=i?'sine':'triangle';o.connect(g);g.connect(this.rev);o.start();return [o,n];
       });
       const samples=this.noise=c.createBuffer(1,c.sampleRate*2,c.sampleRate);
       let a=samples.getChannelData(0);
       for(let i=0;i<a.length;i++)a[i]=(Math.random()*2-1);
       this.tyres=c.createGain();this.tyres.gain.value=0;
       let hiss=c.createBufferSource(),band=c.createBiquadFilter();
       hiss.buffer=samples;hiss.loop=true;band.type='bandpass';band.frequency.value=1920;band.Q.value=.72;
       hiss.connect(band);band.connect(this.tyres);this.tyres.connect(this.sound);hiss.start();
       this.adjust(true);this.decode();
     }catch(e){this.ctx=null;return}
   }
   if(this.ctx.state!=='running')this.ctx.resume().catch(()=>{});
 }
 adjust(immediate=false){
   if(!this.ctx)return;
   let t=this.ctx.currentTime;
   const set=(g,v)=>{if(immediate)g.gain.value=v;else g.gain.setTargetAtTime(v,t,.027)};
   set(this.out,this.pref.mute?0:1);set(this.score,.77*this.pref.music/100);
   set(this.sound,this.pref.sfx/100);
 }
 get time(){
   if(!this.playing)return this.paused;
   let d=stamp()-this.wall+this.anchor;
   if(this.ctx&&this.ctx.state==='running'&&this.source){
      const c=this.ctx;
      let a=c.currentTime-(c.outputLatency||0)-(c.baseLatency||0);
      if(c.getOutputTimestamp){
        const sample=c.getOutputTimestamp();
        if(sample.performanceTime>0&&Math.abs(sample.contextTime-c.currentTime)<.28)
          a=sample.contextTime+(performance.now()-sample.performanceTime)/1000;
      }
      d=a-this.zero;
   }
   return this.last=Math.max(this.last,d);
 }
 connectTrack(){
   if(!this.ctx||!this.music||this.source||!this.playing)return;
   const c=this.ctx,t=this.time+.042;
   let src=this.source=c.createBufferSource();
   src.buffer=this.music;src.loop=true;src.loopStart=0;src.loopEnd=Math.min(this.music.duration,96);
   src.connect(this.score);
   const s=c.currentTime+.042;
   this.zero=s-t;src.start(s,t%96);
 }
 start(t=0){
   this.unlock();
   if(this.playing)this.stop();
   this.playing=true;this.last=this.anchor=t;this.wall=stamp();this.connectTrack();
 }
 pause(){
   if(!this.playing)return;
   this.paused=this.time;this.playing=false;
   if(this.source){this.source.stop();this.source.disconnect();this.source=null}
   this.engine(null);
 }
 resume(){this.start(this.paused)}
 stop(){this.pause();this.paused=this.last=0}
 engine(k){
   if(!this.ctx)return;
   let t=this.ctx.currentTime;
   let v=k?k.v:0,load=k?clamp(.54+k.acc*.031,0,1):0;
   const hz=39+v*.568+((v+4)%12)*1.36+load*9+Math.sin(t*13)*1.5;
   for(let [o,n] of this.pistons)o.frequency.setTargetAtTime(hz*n,t,.056);
   this.rev.gain.setTargetAtTime(k?.043+Math.min(.042,v*.001)+k.burn*.022:0,t,.049);
   this.tyres.gain.setTargetAtTime(k?.094*k.slide+.023*k.burn+v*.00047:0,t,.044);
 }
 // Short non-musical feedback: filtered tyre noise, impact, UI clicks and the start signal.
 event(kind,value=1){
   const c=this.ctx;
   if(!c||c.state!=='running'||this.pref.mute)return;
   const pulse=(start,end,length,level,random=false)=>{
      let t=c.currentTime,osc=random?c.createBufferSource():c.createOscillator();
      let fade=c.createGain(),dest=fade;
      if(random){
        osc.buffer=this.noise;
        dest=c.createBiquadFilter();dest.type='lowpass';dest.connect(fade);
      }
      let f=(random?dest:osc).frequency;
      f.setValueAtTime(start,t);f.exponentialRampToValueAtTime(end,t+length);
      fade.gain.setValueAtTime(0,t);fade.gain.linearRampToValueAtTime(level,t+.007);fade.gain.exponentialRampToValueAtTime(.0001,t+length);
      osc.connect(dest);fade.connect(this.sound);osc.start(t);osc.stop(t+length+.02);
   };
   switch(kind){
     case 'pad':case 'nitro':case 'drift':pulse(430,4700,.61,.226,true);break;
     case 'land':case 'rail':case 'hit':pulse(120,36,.27,.25);pulse(1820,230,.28,.216,true);break;
     case 'cone':pulse(390,113,.174,.106);break;
     case 'count':pulse(778,765,.156,.133);break;
     case 'go':pulse(1377,1320,.434,.15);break;
     case 'bonus':pulse(656,1963,.259,.087);break;
     case 'correct':pulse(1396,1170,.099,.077);break;
     case 'miss':pulse(236,168,.112,.057);break;
     case 'ui':pulse(685,920,.068,.08);break;
     case 'lap':case 'finish':pulse(375,2878,.446,.069);pulse(7400,824,.889,.074,true);break;
   }
 }
}
