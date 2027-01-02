// Lit in display space to preserve the painted pastel swatches exported from Blender.
const head=`#version 300 es
precision highp float;
precision highp int;
`;
const position=`
layout(location=0) in vec3 packedPos;
layout(location=3) in vec4 r0;
layout(location=4) in vec4 r1;
layout(location=5) in vec4 r2;
uniform mat4 vp;
uniform vec3 origin,stepSize;
vec3 worldPoint(){
 vec4 a=vec4(origin+stepSize*packedPos,1.);
 return vec3(dot(r0,a),dot(r1,a),dot(r2,a));
}
`;
export const depthVS=head+position+`
void main(){gl_Position=vp*vec4(worldPoint(),1.);}
`, depthFS=head+'void main(){}';

export const worldVS=head+position+`
layout(location=1) in vec2 oct;
layout(location=2) in vec4 tint;
out vec3 pos,nor,base;
flat out int code;
void main(){
 pos=worldPoint();gl_Position=vp*vec4(pos,1.);
 vec3 n=vec3(oct,1.-abs(oct.x)-abs(oct.y));
 n.xy-=clamp(-n.z,0.,1.)*mix(vec2(-1.),vec2(1.),step(vec2(0.),n.xy));
 nor=normalize(vec3(dot(r0.xyz,n),dot(r1.xyz,n),dot(r2.xyz,n))+vec3(.000001));
 base=tint.rgb; code=int(tint.a*255.+.5);
}
`;
const common=`
uniform vec3 sun,eye;
uniform float clock,range;
const vec3 mist=vec3(.861,.936,1.);
float hash(vec2 p){
 vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
 p3+=dot(p3,p3.yzx+33.33);
 return fract((p3.x+p3.y)*p3.z);
}
`;
export const worldFS=head+common+`
in vec3 pos,nor,base;
flat in int code;
uniform highp sampler2DShadow sunMap;
uniform vec3 body,side;
uniform vec2 texel;
uniform mat4 lightVP;
uniform int layer,trim;
uniform float wet,ghost;
out vec4 pixel;
float shadow(vec3 p,vec3 n){
 if(texel.x==0.)return 1.;
 vec3 h=(lightVP*vec4(p+n*.028,1.)).xyz*.5+.5;
 float r=max(abs(h.x-.5),abs(h.y-.5));
 if(r>.498||h.z<0.||h.z>1.)return 1.;
 h.z-=.00014+.00022*(1.-max(0.,dot(n,sun)));
 float s=texture(sunMap,h);
 if(texel.y>0.){
  s=(s+texture(sunMap,h+vec3(.376,.817,0.)*texel.x)
      +texture(sunMap,h+vec3(-.817,.376,0.)*texel.x)
      +texture(sunMap,h+vec3(.817,-.376,0.)*texel.x)
      +texture(sunMap,h+vec3(-.376,-.817,0.)*texel.x))*.2;
 }
 return mix(s,1.,smoothstep(.425,.498,r));
}
void main(){
 int mat=code&127;
 vec3 p=pos,view=eye-pos;
 float dist=length(view);
 vec3 v=view/max(.001,dist);
 vec3 geo=cross(dFdx(pos),dFdy(pos));
 vec3 n=normalize((code&128)!=0?geo:nor);
 if(dot(n,v)<0.)n=-n;
 float light=max(0.,dot(n,sun));
 float s=light>.001?shadow(p,n):1.;
 float up=clamp(n.z*.5+.5,0.,1.);
 float gl=float(mat&7)/7.;
 float illum=mat<64?float(mat>>3)/7.:0.;
 float facing=clamp(dot(v,n),0.,1.);
 float rim=pow(1.-facing,3.);
 vec3 diff=mix(vec3(.525,.537,.658),vec3(.784,.838,.958),up)
   +vec3(.344,.305,.212)*(light*s);
 diff+=.076*max(0.,dot(n,vec3(-.4,.85,.37)));
 vec3 color=base*diff;
 if(trim!=0&&base.r>base.g*1.38&&base.r>base.b*1.26&&base.r>.35)
   color=(trim==1?vec3(.06,.88,.76):trim==3?vec3(.074,.139,.308):vec3(.55,.31,.99))*base.r*diff;
 if(trim==3&&base.r>.63&&base.g>.37&&base.b<base.g*.76)
   color=mix(vec3(.02,.66,.85),vec3(.25,.99,1.),base.g)*diff;
 vec3 reflected=reflect(-v,n);
 float spec=pow(max(0.,dot(reflected,sun)),9.+gl*gl*72.)*s;
 color+=vec3(.988,.926,.866)*spec*(.049+.45*gl*gl);
 color+=vec3(.72,.843,1.)*(.036+.095*gl)*rim;
 color+=.015*up;
 if(gl>.38){
   float streak=smoothstep(.37,.54,reflected.z)-smoothstep(.55,.68,reflected.z);
   float line=smoothstep(.798,.89,sin(dot(reflected.xy,vec2(8.,2.5))))*(1.-smoothstep(-.12,.24,reflected.z));
   color+=gl*gl*(vec3(.085,.11,.143)*smoothstep(.0,.84,reflected.z)+vec3(.18,.176,.172)*streak+vec3(.072,.062,.056)*line);
 }
 if(illum>0.)color=mix(color,base*(1.18+illum*.5)+vec3(.06,.032,.011),min(.96,.39+illum));
 if(mat==64){
   float grain=hash(floor(gl_FragCoord.xy));
   color=base*(.731+.243*up+.155*light*s)+vec3(.005,.017,.042)+rim*.109+(grain-.5)*.061;
 }
 float alpha=1.;
 if(mat==72){
    float shine=pow(abs(sin(p.x*.29+p.y*.36+clock*.47)),45.);
    color=mix(base,vec3(1.),.095+rim*.143)+.075*shine+.06*spec;alpha=.558+.142*rim;
 }
 if(layer==2){
   float grit=hash(floor(pos.xy*153.+pos.z*18.))-.5;
   color+=grit*.048*(1.-smoothstep(5.,25.,dist));
 }
 if(layer!=1){
    vec3 d=p-body;float hh=abs(d.z);
    if(hh<5.&&dot(d.xy,d.xy)<16.){
      vec2 xy=abs(vec2(dot(d.xy,side.xy),dot(d.xy,vec2(-side.y,side.x))));
      float foot=length(max(xy-vec2(.65,.88),vec2(0.)));
      float wheel=length((xy-vec2(1.09,1.05))*vec2(1.3,.9));
      float ao=.50*(1.-smoothstep(.003,.93+.31*hh,foot))*exp(-.68*hh)
             +.34*(1.-smoothstep(.0,.47,wheel))*(1.-smoothstep(.0,.42,hh));
      color*=1.-ao*vec3(1.0,.97,.87);
    }
 }else{
   float high=smoothstep(.15,.91,p.z-body.z);
   float key=max(0.,dot(n,normalize(v+vec3(-.33,.28,.61))));
   color*=.795+.219*high;
   color+=base*(.117*key+.083)*high*(1.-.757*light*s)*(mat==64?.061:1.);
   color+=vec3(.081,.054,.037)*key*key*high*gl;
   color+=vec3(.072,.049,.025)*high*smoothstep(.47,.92,rim);
   if(trim==4){
     // Laminated canopy. Tint strengthens at glancing angles and catches a horizon reflection.
     float band=smoothstep(.14,.29,reflected.z)-smoothstep(.31,.49,reflected.z);
     color=mix(vec3(.026,.104,.205),vec3(.31,.63,.84),.22*up+.77*rim+.35*band)+spec*.37;
     alpha=.263+.40*rim+.105*band;
   }
   if(ghost>0.){
     color=mix(color,vec3(.298,.927,1.),.623)+rim*.36;alpha=ghost*(.633+.366*rim);
   }
 }
 float fog=clamp((dist-14.)/range,0.,1.);
 color=mix(color,mist,smoothstep(.025,1.,fog)*.98);
 color=color-vec3(.805)*max(color-vec3(.946),vec3(0.))*.62;
 pixel=vec4(color,alpha);
}
`;
export const skyVS=head+`
out vec2 uv;
void main(){
 vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2)*2.-1.;
 uv=p;gl_Position=vec4(p,1.,1.);
}
`;
export const skyFS=head+common+`
uniform vec3 axisX,axisY,fwd;
uniform vec2 bias;
in vec2 uv;
out vec4 col;
void main(){
 vec3 d=normalize(fwd+axisX*(uv.x-bias.x)+axisY*(uv.y-bias.y));
 float h=max(d.z,0.);
 vec3 sky=mix(mist,vec3(.343,.73,.997),smoothstep(.0,.415,h));
 sky=mix(sky,vec3(.159,.413,.88),smoothstep(.36,1.1,h));
 sky=mix(sky,vec3(.76,.879,.986),smoothstep(.03,.42,-d.z));
 float f=max(dot(d,sun),0.);
 sky+=vec3(1.,.892,.667)*(.085*pow(f,5.)+.31*pow(f,29.)+.48*pow(f,190.));
 col=vec4(sky+(.5-hash(gl_FragCoord.xy))*.006,1.);
}
`;

export const spriteVS=head+`
layout(location=0) in vec3 pos;
layout(location=1) in vec4 rgba;
layout(location=2) in vec3 param;
uniform mat4 vp;
out vec3 t;
out vec4 a;
void main(){gl_Position=vp*vec4(pos,1.);a=rgba;t=param;}
`;
export const spriteFS=head+`
in vec3 t;
in vec4 a;
uniform sampler2D atlas;
out vec4 pixel;
void main(){
 vec2 uv=t.xy;float type=floor(t.z+.5),r=dot(uv,uv);
 vec4 c=a;
 if(type>8.5){
    vec4 cloud=texture(atlas,(uv+vec2(1.))*.25+vec2(mod(type-9.,2.),floor((type-9.)*.5))*.5);
    c*=cloud;c.a*=1.-smoothstep(.876,.992,max(abs(uv.x),abs(uv.y)));
 }else if(type>7.5){
    c.a*=1.-smoothstep(.63,1.,r);
 }else if(type>6.5){
    float b=abs(uv.x)+abs(uv.y);
    c.a*=1.-smoothstep(.64,1.,b+6.*abs(uv.x*uv.y));
 }else if(type>5.5){
    c.a*=(1.-smoothstep(.7,1.,abs(uv.x)))*(1.-uv.y*uv.y*.57);
 }else if(type>4.5){
    c.a*=1.-smoothstep(0.,1.,r);c.a*=c.a;
 }else if(type>3.5){
    c.a*=max(0.,1.-r);
 }else if(type>2.5){
    float f=uv.y*.5+.5;
    float w=abs(uv.x)/max(.01,(1.-f)*(.776+.38*sin(5.*f)));
    c.a*=1.-smoothstep(.52,1.1,w);c.a*=1.-smoothstep(.63,1.,f);
    c.rgb=mix(vec3(1.,.242,.048),c.rgb,1.-smoothstep(.26,.91,f+w*.37));
    c.rgb=mix(c.rgb,vec3(1.,.991,.807),max(0.,1.-w*1.42-f*.91));
 }else if(type>1.5){
    c.a*=1.-smoothstep(.4,1.,abs(uv.x));
 }else if(type>.5){
    c.a*=1.-smoothstep(.08,1.,r);
 }
 if(c.a<.006)discard;
 pixel=c;
}
`;
