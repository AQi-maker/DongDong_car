// Decode only public, relative files on a worker. A level becomes usable as a single transaction.
import {MeshoptDecoder as D} from './decoder.js';
const readText=bytes=>JSON.parse(new TextDecoder().decode(bytes));
const wait=ms=>new Promise(ok=>setTimeout(ok,ms));
// Pass compact progress messages to the UI while retaining the original compressed bytes.
// Browsers without a readable response stream still decode and publish complete packs.
let courseBytes=0;
async function readPack(rep,key){
 const stream=rep.body;
 if(key==='course'||!stream?.getReader)return new Uint8Array(await rep.arrayBuffer());
 const reader=stream.getReader(),chunks=[];
 let received=0,pending=null;
 const report=()=>{pending=null;postMessage({type:'transfer',key,received})};
 try{
   for(;;){
     const {done,value}=await reader.read();
     if(done)break;
     chunks.push(value);received+=value.byteLength;
     // Publish the latest count even when this chunk is followed by a network stall.
     if(pending===null)pending=setTimeout(report,60);
   }
 }finally{clearTimeout(pending);reader.releaseLock()}
 report();
 if(chunks.length===1)return chunks[0];
 const bytes=new Uint8Array(received);
 let off=0;
 for(const chunk of chunks){bytes.set(chunk,off);off+=chunk.byteLength}
 return bytes;
}
async function get(name){
 let error;
 for(let attempt=0;attempt<3;attempt++){
  try{
   const timeout=new AbortController(),stop=setTimeout(()=>timeout.abort(),45000);
   let bytes;
   try{
    const version=8;
    const rep=await fetch('./data/'+name+'.track?v='+version,{signal:timeout.signal,cache:attempt?'reload':'default'});
    if(!rep.ok)throw Error('HTTP '+rep.status+' · '+name);
    bytes=await readPack(rep,name);
    if(name==='course')courseBytes=bytes.byteLength;
   }finally{clearTimeout(stop)}
   if(bytes[0]===31&&bytes[1]===139){
    if(self.DecompressionStream){
     bytes=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    }else{
     const {gunzipSync}=await import('./inflate.js');
     bytes=gunzipSync(bytes);
    }
   }
   return bytes;
  }catch(e){error=e;await wait(240*(attempt+1))}
 }
 throw error;
}
async function decode(key){
 let bytes=await get(key);
 const size=new DataView(bytes.buffer).getUint32(0,true);
 const groups=readText(bytes.subarray(4,size+4)),transfer=[];
 const data=groups.map(([tag,mode,items,bbox,raw])=>{
  let lod=raw.map(([offset,n,ni,lv,li,...space])=>{
   const w=n<65535?2:4,b=4+size+offset;
   let v=new Uint8Array(n*12),i=new Uint8Array(ni*w);
   D.decodeVertexBuffer(v,n,12,bytes.subarray(b,b+lv));
   D.decodeIndexBuffer(i,ni,w,bytes.subarray(b+lv,b+lv+li));
   transfer.push(v.buffer,i.buffer);return {v,i,ni,w,space};
  });
  return {tag,mode,items,bbox,lod};
 });
 postMessage({type:'mesh',key,data},transfer);
}
let received=new Set(),busy=false,levelID=0;
onmessage=async e=>{
 // The garage and snow route share five packs. Only the island lap needs the rest.
 levelID=e.data.short||e.data.menu?1:0;
 if(busy)return;
 busy=true;
 try{
  if(!received.has('course')){
   let info=readText(await get('course'));
   postMessage({type:'course',info,courseBytes});received.add('course')
  }
  await D.ready;
  while(received.size<11){
   const order=levelID?['kart','start','garden','snow','rain']:['kart','start','garden','rain','candy','snow','bay','yarn','post','sakura'];
   const works=order.filter(key=>!received.has(key)).slice(0,2);
   if(!works.length)break;
   const results=await Promise.allSettled(works.map(async key=>{await decode(key);received.add(key)}));
   const fail=results.find(r=>r.status==='rejected');
   if(fail)throw fail.reason;
  }
  postMessage({type:'finish'});
 }catch(e){postMessage({type:'error',message:e.message})}
 busy=false;
};
