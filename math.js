// Blender and WebGL both use a right-handed world. The kart points along its local -Y axis.
export const X=[1,0,0],Y=[0,1,0],Z=[0,0,1],I=[1,0,0,0,0,1,0,0,0,0,1,0],O=[0,0,0];
export const add=(a,b,t=1)=>[a[0]+b[0]*t,a[1]+b[1]*t,a[2]+b[2]*t];
export const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
export const mul=(a,s)=>[a[0]*s,a[1]*s,a[2]*s];
export const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export const unit=a=>mul(a,1/(Math.sqrt(dot(a,a))||1));
export const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export const v3=q=>[q.x,q.y,q.z];
export const dir=q=>[q.tx,q.ty,q.tz||0];
export const right=q=>[q.ty,-q.tx,0];
export const lerp=(a,b,s)=>add(a,sub(b,a),s);
export const at=(x,y,z)=>[1,0,0,x,0,1,0,y,0,0,1,z];
export const basis=(x,y,z,t)=>[x[0],y[0],z[0],t[0],x[1],y[1],z[1],t[1],x[2],y[2],z[2],t[2]];
export function rotation(axis,ang){
 const [x,y,z]=axis,c=Math.cos(ang),s=Math.sin(ang),g=1-c;
 return [c+x*x*g,x*y*g-z*s,x*z*g+y*s,0,x*y*g+z*s,c+y*y*g,y*z*g-x*s,0,x*z*g-y*s,y*z*g+x*s,c+z*z*g,0];
}
export function mm(a,b){
 const m=[];
 for(let i=0;i<12;i+=4){
  for(let j=0;j<4;j++)m[i+j]=a[i]*b[j]+a[i+1]*b[4+j]+a[i+2]*b[8+j]+(j===3?a[i+3]:0)
 }
 return m;
}
export function point(m,p){
 return [m[0]*p[0]+m[1]*p[1]+m[2]*p[2]+m[3],m[4]*p[0]+m[5]*p[1]+m[6]*p[2]+m[7],m[8]*p[0]+m[9]*p[1]+m[10]*p[2]+m[11]];
}
export function pivot(axis,theta,centre){
 const r=rotation(axis,theta),p=point(r,centre);
 r[3]=centre[0]-p[0];r[7]=centre[1]-p[1];r[11]=centre[2]-p[2];return r;
}
function toColumns(a,b,c,d){
 return new Float32Array([a[0],b[0],c[0],d[0],a[1],b[1],c[1],d[1],a[2],b[2],c[2],d[2],a[3],b[3],c[3],d[3]]);
}
export function camera(eye,aim,tanY,aspect,offset=0,vertical=0,roll=0,far=265,near=.139){
 const f=unit(sub(aim,eye)),east=unit(cross(f,Z)),up=cross(east,f);
 const x=add(mul(east,Math.cos(roll)),up,Math.sin(roll)),y=cross(x,f);
 const tanX=tanY*aspect;
 const row=(v,n=0)=>[...v,n-dot(v,eye)];
 const matrix=toColumns(row(add(mul(x,1/tanX),f,offset)),row(add(mul(y,1/tanY),f,vertical)),row(mul(f,(far+near)/(far-near)),-2*far*near/(far-near)),row(f));
 return {eye,f,x,y,tanX,tanY,offset,vertical,matrix,far};
}
export function shadowMatrix(target,sun,r){
 const x=unit(cross(Z,sun)),y=cross(sun,x);
 const row=(v,h)=>[...mul(v,h),-h*dot(v,target)];
 return toColumns(row(x,1/r),row(y,1/r),row(sun,-.0093),[0,0,0,1]);
}
export function visible(c,p,r,limit,pad=1.73){
 let dx=p[0]-c.eye[0],dy=p[1]-c.eye[1],dz=p[2]-c.eye[2];
 let v=c.f,h=v[0]*dx+v[1]*dy+v[2]*dz;
 if(h< -r||h>=limit+r)return false;
 let q=r*pad;
 v=c.x;
 if(Math.abs(v[0]*dx+v[1]*dy+v[2]*dz+h*c.tanX*c.offset)>h*c.tanX+q)return false;
 v=c.y;
 if(Math.abs(v[0]*dx+v[1]*dy+v[2]*dz+h*c.tanY*c.vertical)>h*c.tanY+q)return false;
 return dx*dx+dy*dy+dz*dz<(limit+r)**2;
}
export function rng(seed){
 return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
}
