import{A as e,C as t,D as n,E as r,O as i,S as a,T as o,_ as s,a as c,b as l,c as u,d,f as ee,g as f,h as p,i as m,j as h,k as te,l as g,m as _,n as ne,o as v,p as re,r as y,s as b,t as x,u as S,v as ie,w as ae,x as C,y as w}from"./dots-gl-BNaEg41v.js";import{n as oe,t as se}from"./main-CRiJ_Iq3.js";var ce={phone:9e3,wide:24e3},le={phone:320,wide:1100},ue={phone:1100,wide:2600},T={w:3.2,h:1.9,ox:1.42,oy:1.08},de={yaw:-.52,pitch:.17,roll:-.045},et={period:5.6,travel:3.6,start:1.25},tt=`
  attribute vec3 aSea; attribute vec3 aSeaN; attribute vec3 aLogo;
  attribute vec4 aSubC; attribute vec4 aSeaC; attribute vec4 aLogoC;
  attribute vec3 aSize; attribute vec3 aRnd;
  uniform vec2 uView; uniform vec3 uSub; uniform vec3 uSea; uniform vec3 uLogo; // centre x, y, scale (px)
  uniform vec3 uDot; // dot diameter per shape (CSS px)
  uniform mat3 uRotSub; uniform mat3 uRotSea; uniform float uTime; uniform float uDpr; uniform vec2 uMorph;
  uniform float uGrow; // > 1 when the watchdog has halved the dots
  varying vec4 vC;
  ${y} ${c} ${x} ${m}
  float turn(float m, float d) { float t = clamp(m * 1.55 - d * 0.55, 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
  void main() {
    // submarine
    vec3 p = position;
    if (aSize.x < 0.0) { float a = uTime * 2.4, c = cos(a), s = sin(a); p.yz = mat2(c, s, -s, c) * p.yz; } // propeller
    vec3 v = uRotSub * p; vec3 n = uRotSub * normal;
    float k = 4.2 / (4.2 - v.z);
    vec2 sub = uSub.xy + vec2(v.x, -v.y) * uSub.z * k;
    float rim = 1.0 - abs(n.z);
    float lit = 0.34 + 0.42 * max(0.0, n.y * 0.8 + n.x * 0.35) + 0.6 * rim * rim * rim;
    float aS = aSubC.a * (n.z > -0.05 ? lit + step(0.95, aSubC.a) * 0.3 : 0.09);
    // seahorse
    vec3 w = uRotSea * aSea; vec3 m = uRotSea * aSeaN;
    float kw = 3.0 / (3.0 - w.z);
    vec2 sea = uSea.xy + vec2(w.x, -w.y) * uSea.z * kw;
    float rimW = 1.0 - abs(m.z);
    float aW = aSeaC.a * (m.z > -0.02 ? 0.34 + 0.4 * max(0.0, m.y * 0.7 + m.x * 0.4) + 0.75 * rimW * rimW + step(0.95, aSeaC.a) * 0.45 : 0.12);
    // logo; its sonar arcs (z > 0) pulse one after another
    vec2 name = uLogo.xy + vec2(aLogo.x, -aLogo.y) * uLogo.z;
    float beat = 0.72 + 0.28 * sin(aLogo.x * 60.0 - uTime * 2.6);
    float aL = aLogoC.a * (aLogo.z > 0.0005 ? beat : 1.0);

    float a = turn(uMorph.x, aRnd.x), b = turn(uMorph.y, aRnd.y);
    vec2 q = mix(mix(sub, sea, a), name, b);
    float loose = 4.0 * (a * (1.0 - a) * (1.0 - b) + b * (1.0 - b)); // 1 half way between two shapes
    // Between shapes each dot is carried through the flow field: four small steps, each read where the last one
    // ended, and the field turns as the morph goes on, so the paths curl like a current instead of running straight.
    // While a shape holds, loose = 0 and nothing moves.
    if (loose > 0.001) {
      vec2 u = q / uSub.z;
      float phase = uTime * 0.2 + (a + b) * 2.4 + aRnd.z * 0.5;
      float stepLen = loose * (0.035 + 0.035 * aRnd.x);
      for (int i = 0; i < 6; i++) u += curl(u * 1.7, phase + float(i) * 0.3) * stepLen;
      // and the whole cloud turns in one big eddy, faster near its middle, so it winds into spiral arms
      vec2 c0 = mix(mix(uSub.xy, uSea.xy, a), uLogo.xy, b) / uSub.z;
      vec2 d = u - c0;
      float turnA = loose * (1.5 + 0.7 * aRnd.y) * exp(-length(d) * 0.5);
      u = c0 + mat2(cos(turnA), sin(turnA), -sin(turnA), cos(turnA)) * d;
      q = u * uSub.z;
    }
    q += current(aRnd.xy * 40.0, uTime * 1.6) * uSub.z * mix(0.0022, 0.0009, b);
    q += pushed(q, aRnd.z);
    vC = mix(mix(vec4(aSubC.rgb, aS), vec4(aSeaC.rgb, aW), a), vec4(aLogoC.rgb, aL), b);
    vC.a = min(1.0, vC.a) * calm(q);
    float size = mix(mix(uDot.x * abs(aSize.x) * k, uDot.y * aSize.y * kw, a), uDot.z * aSize.z, b) * (0.82 + 0.36 * aRnd.y) * uDpr * uGrow;
    vC.a *= min(1.0, size * size / 1.21); // smaller than a device pixel: dimmer instead of flickering
    gl_PointSize = max(size, 1.1) + 0.9;
    gl_Position = vC.a < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : place(q, uView);
  }`,nt=`
  attribute vec4 aRnd;
  uniform vec2 uView; uniform float uTime; uniform float uDpr; uniform float uIn; uniform vec4 uPing; uniform float uDir; uniform float uS;
  varying vec4 vC;
  ${y} ${c} ${x} ${m}
  void main() {
    float depth = aRnd.z * aRnd.z; // few near flakes, many far ones
    vec2 speed = vec2(-(9.0 + 30.0 * depth), 4.0 + 9.0 * depth); // the sub moves right, so the water passes to the left
    vec2 q = mod(position.xy * (uView + 40.0) + speed * uTime, uView + 40.0) - 20.0;
    q += current(q / 260.0 + aRnd.w * 6.0, uTime * 0.35) * (4.0 + 10.0 * depth);
    q += pushed(q, aRnd.w) * 0.8;
    // sonar: behind the outer ring's front the snow glows and fades
    vec2 d = q - uPing.xy; float r = length(d); float ang = abs(atan(d.y, d.x) - uDir);
    float glow = (1.0 - smoothstep(0.95, 1.25, ang)) * step(r, uPing.z) * exp(-(uPing.z - r) / (0.34 * uS)) * uPing.w;
    float s = (0.9 + 2.0 * depth) * (1.0 + glow * 0.9);
    vC = vec4(mix(vec3(0.62, 0.75, 0.78), vec3(0.42, 0.95, 0.89), min(1.0, glow * 1.4)), (0.14 + 0.38 * aRnd.w * (0.4 + depth) + glow) * uIn);
    vC.a = min(1.0, vC.a) * mix(0.1, 1.0, calm(q));
    gl_PointSize = s * uDpr + 0.9;
    gl_Position = place(q, uView);
  }`,rt=`
  attribute vec3 aRnd; // position = mid radius, thickness (both relative to the outer arc), angle
  uniform vec2 uView; uniform float uDpr; uniform vec4 uPing; uniform float uDir; uniform float uEdge; uniform float uS; uniform float uDotA;
  varying vec4 vC;
  ${c} ${x} ${m}
  void main() {
    float thick = min(position.y * uPing.z, 0.052 * uS);
    float r = position.x * uPing.z + aRnd.x * thick;
    float a = position.z + uDir;
    vec2 q = uPing.xy + r * vec2(cos(a), sin(a));
    q += pushed(q, aRnd.y);
    float edge = 1.0 - smoothstep(uEdge - 0.16 * uS, uEdge, q.x);
    vC = vec4(0.169, 0.769, 0.722, uPing.w * (0.5 + 0.5 * aRnd.y) * edge * calm(q));
    gl_PointSize = uDotA * (0.8 + 0.4 * aRnd.z) * uDpr + 0.9;
    gl_Position = place(q, uView);
  }`,E=(e,t,n)=>Math.min(n,Math.max(t,e)),D=(e,t,n)=>{let r=E((e-t)/(n-t),0,1);return r*r*(3-2*r)},it=e=>D(e,.1,.38)+D(e,.56,.84);function at(e,t,n){let r=f(n),i=new Float32Array(e*t);for(let e=0;e<i.length;e++)i[e]=r();return new l(i,t)}async function ot(e,t){let n=[w(e)];await v(),n.push(await s(e)),await v(),n.push(await _(e,t===`phone`?1:1.5)),await v();let r=ie(e),i=new C,a=new Float32Array(e*3),o=[[`position`,`normal`,`aSubC`],[`aSea`,`aSeaN`,`aSeaC`],[`aLogo`,null,`aLogoC`]];for(let t=0;t<3;t++){let s=n[t],c=p(s),u=new Float32Array(e*3),d=new Float32Array(e*3),ee=new Uint8Array(e*4);for(let n=0;n<e;n++){let e=c[n],i=r[n];for(let t=0;t<3;t++)u[i*3+t]=s.p[e*3+t],d[i*3+t]=s.n[e*3+t];for(let t=0;t<4;t++)ee[i*4+t]=s.c[e*4+t];a[i*3+t]=s.s[e]}i.setAttribute(o[t][0],new l(u,3)),o[t][1]&&i.setAttribute(o[t][1],new l(d,3)),i.setAttribute(o[t][2],new l(ee,4,!0)),await v()}return i.setAttribute(`aSize`,new l(a,3)),i.setAttribute(`aRnd`,at(e,3,21)),i}function st(e){let t=new C,n=new Float32Array(e*3),r=new Float32Array(e*3),i=f(41);for(let t=0;t<e;t++){let e=i(),a=e<.2?0:e<.52?1:2;n.set([[.243,.585,1][a],[.159,.193,.226][a],(i()-.5)*2*(Math.PI/3)],t*3);let o=i();r.set([o<.2?-.5:o<.4?.5:i()-.5,i(),i()],t*3)}return t.setAttribute(`position`,new l(n,3)),t.setAttribute(`aRnd`,new l(r,3)),t}async function ct(s){let c=matchMedia(`(prefers-reduced-motion: reduce)`),l=new URLSearchParams(location.search),f=l.has(`freeze`),p=l.has(`bare`),m=l.has(`hero-slow`),_=s.querySelector(`.hero__pin`),y=s.querySelector(`.hero__still`),x=y.querySelector(`img`),ie=s.querySelector(`.hero__content`),w=s.querySelector(`.hero__motion`),ct=document.querySelector(`.gauge`),O=matchMedia(`(max-width: 47.99em), (max-height: 31.99em) and (pointer: coarse)`).matches?`phone`:`wide`,k=document.querySelector(`.site-header`),A=ce[O],j={state:`loading`,frames:0,count:A,snow:le[O],arcs:ue[O],jsMs:0,morph:0,dpr:1};window.__hero=j;let M={release:()=>M.onRelease?.(),lost:()=>M.onLost?.()},lt=u(M,{freeze:f});if(!lt){j.state=`no-webgl`;return}let{canvas:N,context:ut,renderer:P}=lt,dt=!1;P.debug.onShaderError=()=>{dt=!0};let en=()=>c.matches?(g(M),j.state=`reduced-motion`,!0):!1;await v();let tn=await ot(A,O);if(en())return;let F=new C;F.setAttribute(`position`,at(le[O],3,31)),F.setAttribute(`aRnd`,at(le[O],4,32));let nn=st(ue[O]),I={uView:{value:new te},uTime:{value:0},uDpr:{value:1},uPush:{value:[0,1,2,3].map(()=>new h(-9999,-9999,0,1))},uText:{value:new h},uPing:{value:new h},uDir:{value:0},uS:{value:1},uIn:{value:+!!f},uEdge:{value:0},uTop:{value:0},uDotA:{value:1}},L={uSub:{value:new e},uSea:{value:new e},uLogo:{value:new e},uDot:{value:new e},uRotSub:{value:new ae},uRotSea:{value:new ae},uMorph:{value:new te},uGrow:{value:1}},rn=[],an=new n,on=new a,sn=(e,t,n,a={})=>{let o=new r(e,new i({vertexShader:t,fragmentShader:ne,uniforms:{...I,...a},depthTest:!1,depthWrite:!1,transparent:!0,blending:5,blendSrc:201,blendDst:205}));return rn.push(o.material),o.frustumCulled=!1,o.renderOrder=n,an.add(o),o},cn=sn(F,nt,0),ln=sn(nn,rt,1);sn(tn,tt,2,L),cn.visible=!p;let R=1,un=0,z=0,B=0,V={x:0,y:0},dn=()=>{z=_.getBoundingClientRect().top,B=un>50?E(-s.getBoundingClientRect().top/un,0,1):0},H=()=>{let e=_.getBoundingClientRect(),t=x.getBoundingClientRect(),n=Math.min(window.devicePixelRatio||1,p?3:2);S(M)&&(P.setPixelRatio(n),P.setSize(e.width,e.height,!1)),j.dpr=n,I.uDpr.value=n,I.uView.value.set(e.width,e.height),R=Math.min(t.width/T.w,t.height/T.h),j.S=R,I.uS.value=R;let r=t.left-e.left,i=t.top-e.top,a=getComputedStyle(x).objectPosition.startsWith(`0`);V.x=r+(a?0:(t.width-T.w*R)/2)+T.ox*R,V.y=i+(t.height-T.h*R)/2+T.oy*R;let o=ct?ct.getBoundingClientRect():null,c=o&&o.width?o.left-e.left:0,l=Math.max(20,r),u=Math.min(r+t.width,c?c-28:e.width-20)-l,d=l+u/2,f=r<1,m=k?Math.max(...[...k.querySelectorAll(`.logo, .menu-toggle, .site-nav`)].filter(e=>getComputedStyle(e).position===`static`).map(e=>e.getBoundingClientRect()).filter(e=>e.height).map(e=>e.bottom-k.getBoundingClientRect().top))+10:20,h=Math.max(f?20:i,m);I.uTop.value=k?m-10:0;let te=ie.firstElementChild.getBoundingClientRect().top-e.top,g=(f?Math.min(i+t.height,te-14):i+t.height)-h,ne=h+g/2,v=Math.min(g*.96,u/re*.96,R*2.75),y=Math.min(u*(c?.92:1),g*ee,900);L.uSea.value.set(d,ne,v),L.uLogo.value.set(d,ne,y);let b=Math.sqrt(24e3/A);L.uDot.value.set(R*.0065*b,v*.003*b,y*.00212*b),I.uDotA.value=R*.0078*Math.sqrt(b),I.uEdge.value=c?c-10:e.width+R*.1;let ae=document.createRange(),C=[...ie.children].map(e=>(ae.selectNodeContents(e),ae.getBoundingClientRect()));I.uText.value.set(Math.min(...C.map(e=>e.left))-e.left-8,Math.min(...C.map(e=>e.top))-e.top-2,Math.max(...C.map(e=>e.right))-e.left+4,Math.max(...C.map(e=>e.bottom))-e.top+8),un=s.offsetHeight-_.offsetHeight,dn()},U=Number(l.get(`t`))||0,W=0,er=new t(0,0,0,`ZXY`),tr=new o,G=new e,K=()=>{I.uTime.value=U,er.set(de.pitch+.035*Math.sin(U*.43),de.yaw+.15*Math.sin(U*.31),de.roll+.03*Math.sin(U*.52)),L.uRotSub.value.setFromMatrix4(tr.makeRotationFromEuler(er));let e=V.x+R*.03*Math.sin(U*.37),t=V.y+R*.022*Math.sin(U*.7);L.uSub.value.set(e,t,R),er.set(.05*Math.sin(U*.5),.26*Math.sin(U*.45+.6),.025*Math.sin(U*.6)),L.uRotSea.value.setFromMatrix4(tr.makeRotationFromEuler(er)),L.uMorph.value.set(E(W,0,1),E(W-1,0,1)),G.set(d,0,0).applyMatrix3(L.uRotSub.value);let n=4.2/(4.2-G.z),r=(U+et.start)%et.period,i=E(r/et.travel,0,1),a=D(r,0,.25)*(1-D(i,.62,1))*(1-D(W,0,.22));I.uDir.value=Math.atan2(-G.y,G.x)*.8,I.uPing.value.set(e+(G.x*n-.05)*R,t-G.y*n*R,R*(.1+.74*(1-(1-i)**1.7)),a),ln.visible=a>.001,P.render(an,on),j.frames+=1,j.morph=W},q={x:0,y:0,on:!1,until:0,s:0,v:0,trail:[0,1,2,3].map(()=>[0,0])},nr=(e,t)=>{let n=q.on||t<q.until;q.v+=((+!!n-q.s)*(n?150:46)-q.v*(n?20:7.5))*e,q.s=E(q.s+q.v*e,-.16,1.05),j.push=q.s;let r=q.x,i=q.y-z,a=Math.max(74,R*.5);q.trail.forEach((t,n)=>{let o=1-Math.exp(-e*(n?9:22));t[0]+=(r-t[0])*o,t[1]+=(i-t[1])*o,I.uPush.value[n].set(t[0],t[1],q.s*(n?.34:.8),a*(1-n*.12)),[r,i]=t})},J=e=>{b(M)&&(N.className=e,_.append(N),H())};if(f){J(`hero__canvas`);let e=l.get(`shape`);W=e===null?it(B):Number(e);let t=(l.get(`push`)||``).split(`,`).map(Number);if(t.length===2&&(Object.assign(q,{x:t[0],y:t[1]+z,s:1,on:!0,trail:q.trail.map(()=>[...t])}),nr(1e-4,0)),K(),dt)return;N.classList.add(`is-on`,`is-instant`),se(w),w.hidden=p,y.classList.add(`is-replaced`),j.state=`frozen`,j.freezeAt=(e,t=U)=>{W=e,U=t,J(`hero__canvas is-on is-instant`),H(),K()},s.dataset.hero=`frozen`,new IntersectionObserver(([e])=>{e.isIntersecting&&!S(M)&&(J(`hero__canvas is-on is-instant`),K())}).observe(_);return}let Y=0,rr=0,ir=!0,X=!0,ar=0,or=0,Z=0,sr=0,cr=0,lr=!1,ur=new AbortController,{signal:Q}=ur,dr,ei,ti=e=>{X&&(X=!1,ur.abort(),j.state=e,s.dataset.hero=e,cancelAnimationFrame(Y),dr?.disconnect(),ei?.disconnect(),y.classList.remove(`is-replaced`),S(M)&&N.classList.remove(`is-on`),w.hidden=!0,g(M),setTimeout(()=>{[tn,F,nn,...rn].forEach(e=>e.dispose())},400))},ni=e=>{if((or+=e)<2e3||(Z+=e,sr+=1,Z<2e3))return;let t=sr*1e3/Z;Z=0,sr=0,(cr=t<25?cr+1:0)<2||(cr=0,lr?ti(`too-slow`):(lr=!0,tn.setDrawRange(0,Math.round(A/2)),F.setDrawRange(0,Math.round(le[O]/2)),L.uGrow.value=1.25,j.count=Math.round(A/2),j.state=`halved`))},ri=e=>{if(Y=0,!X)return;let t=performance.now(),n=oe(),r=rr?e-rr:16,i=Math.min(r/1e3,.05);if(rr=e,m)for(;performance.now()-t<60;);let a=it(B);W=n?a:W+(a-W)*(1-Math.exp(-i*9)),Math.abs(a-W)<5e-4&&(W=a),n?I.uIn.value=1:(U+=i*ar,I.uIn.value=Math.min(1,I.uIn.value+i*.8*ar),nr(i,e),ni(r)),X&&(K(),j.jsMs+=performance.now()-t,n||$())},$=()=>{!Y&&X&&ir&&!document.hidden&&S(M)&&(Y=requestAnimationFrame(ri))},ii=()=>{cancelAnimationFrame(Y),Y=0},ai=()=>{dn(),rr=0,Z=0,sr=0,$()};M.onRelease=ii,M.onLost=()=>ti(`context-lost`);let oi=_.getBoundingClientRect(),si=!lt.current||oi.bottom>0&&oi.top<innerHeight;if(si?(J(`hero__canvas`),N.remove()):H(),W=it(B),ut.getExtension(`KHR_parallel_shader_compile`)&&await P.compileAsync(an,on),en())return;if((si&&=S(M))&&K(),dt||ut.isContextLost()){g(M),j.state=`no-webgl`;return}si&&(_.append(N),requestAnimationFrame(()=>{S(M)&&(N.classList.add(`is-on`),W>.001&&y.classList.add(`is-replaced`),setTimeout(()=>{X&&(y.classList.add(`is-replaced`),ar=1)},320))})),se(w,Q),w.hidden=!1,j.state=`running`,s.dataset.hero=`running`,(dr=new IntersectionObserver(([e])=>{(ir=e.isIntersecting)?(X&&!S(M)&&(J(`hero__canvas is-on`),K(),y.classList.add(`is-replaced`),ar=1),ai()):ii()})).observe(_),(ei=new ResizeObserver(()=>{X&&(H(),$())})).observe(_),document.fonts.ready.then(()=>{X&&(H(),$())}),document.addEventListener(`visibilitychange`,()=>document.hidden?ii():ai(),{signal:Q}),document.addEventListener(`dc:motion`,()=>{q.on=!1,ai()},{signal:Q}),addEventListener(`scroll`,()=>{X&&ir&&(dn(),$())},{passive:!0,signal:Q}),c.addEventListener(`change`,e=>{e.matches&&ti(`reduced-motion`)},{signal:Q});let ci=(e,t)=>{oe()||(q.x=e,q.y=t,!q.on&&Math.abs(q.s)<.05&&q.trail.forEach(n=>{n[0]=e,n[1]=t-z}),q.on=!0)};_.addEventListener(`pointermove`,e=>{e.pointerType!==`touch`&&ci(e.clientX,e.clientY)},{passive:!0}),_.addEventListener(`pointerleave`,e=>{e.pointerType!==`touch`&&(q.on=!1)},{passive:!0});let li=e=>ci(e.touches[0].clientX,e.touches[0].clientY),ui=()=>{q.on=!1,q.until=performance.now()+260};_.addEventListener(`touchstart`,li,{passive:!0}),_.addEventListener(`touchmove`,li,{passive:!0}),_.addEventListener(`touchend`,ui,{passive:!0}),_.addEventListener(`touchcancel`,ui,{passive:!0}),$()}export{ct as startHeroDots};