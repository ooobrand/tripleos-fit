/* Triple O's fit · no face data */
(()=>{if(self.__oooFit)return;self.__oooFit=1;
const D=document,S=D.currentScript,U=new URL(S?.dataset.app||'https://fit.EXAMPLE.sa'),APP=U.origin,NS='ooo-facefit',V=1,R=D.documentElement,M=t=>D.createElement(t),
ar=()=>!/^en/.test(R.lang),lg=()=>ar()?'ar':'en',
pid=()=>{try{const p=salla.config.get('page');if(p.slug=='product.single'&&p.id)return''+p.id}catch{}return null};
let W,fr,ok,t,h,s,Q;
const P=(type,payload)=>fr?.contentWindow.postMessage({ns:NS,v:V,type,payload},APP),E='cubic-bezier(.16,1,.3,1)',bk=()=>W&&!W.x&&history.back(W.x=1);
function host(){if(h?.isConnected)return;h=M('div');h.id='ooo-fit-entry';s=h.attachShadow({mode:'open'});
s.innerHTML=`<style>:host{all:initial}button{border:0;position:fixed;${ar()?'right':'left'}:16px;bottom:calc(100px + env(safe-area-inset-bottom));z-index:2147483646;display:flex;align-items:center;height:52px;padding:0 17px;border-radius:26px;background:#1d1d1f;color:#fff;font:500 15px/1 system-ui;box-shadow:0 12px 32px -12px #000a;white-space:nowrap;cursor:pointer}i{position:relative;width:18px;height:18px;overflow:hidden;transition:width .42s ${E}}svg{position:absolute;left:50%;width:61px;height:18px;translate:-50%}path{fill:currentColor}span{max-width:0;overflow:hidden;opacity:0;transition:max-width .42s ${E},opacity .3s .2s}.x i{width:61px}.x span{max-width:240px;opacity:1;margin-inline-start:10px}button:focus-visible{outline:2px solid}
.w{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:#0009;opacity:0;transition:opacity .3s}.o{opacity:1}.b{position:relative;width:min(430px,100vw - 32px);height:min(880px,100% - 40px);border-radius:22px;overflow:hidden;background:#fff;box-shadow:0 30px 90px -20px #000;translate:0 40px;transition:translate .5s ${E}}.o .b{translate:0}.b:before{content:'';position:absolute;inset:50%;margin:-15px;width:24px;height:24px;border:3px solid #e5e5e5;border-top-color:#1d1d1f;border-radius:50%;animation:r .8s linear infinite}@keyframes r{to{rotate:1turn}}iframe{position:relative;border:0;width:100%;height:100%;display:block}@media(max-width:600px){.w{align-items:end}.b{width:100%;height:calc(100% - max(56px,9vh));border-radius:20px 20px 0 0;translate:0 100%}}</style>`;D.body.append(h)}
function open(){if(W)return;host();history.pushState(1,'');ok=0;
W=M('div');W.className='w';W.onclick=e=>e.target==W&&bk();Q=M('div');Q.className='b';
fr=M('iframe');fr.src=new URL('?'+new URLSearchParams({embed:1,pid:pid()||'',lang:lg(),po:location.origin,v:V}),U).href;
fr.allow='camera;fullscreen;web-share;clipboard-write';fr.title="Triple O's";
fr.onload=()=>{ok=0;let n=0;clearInterval(t);t=setInterval(()=>ok||n++>30?clearInterval(t):P('hello'),250)};
Q.append(fr);W.append(Q);s.append(W);R.style.overflow='hidden';setTimeout(()=>W?.classList.add('o'),30)}
function close(){clearInterval(t);W?.remove();W=fr=null;R.style.overflow=''}
addEventListener('popstate',()=>W&&close());addEventListener('keydown',e=>W&&e.key=='Escape'&&bk());
addEventListener('message',async e=>{const d=e.data;if(e.origin!=APP||!fr||e.source!=fr.contentWindow||!d||d.ns!=NS||d.v!=V)return;const p=d.payload||{},y=d.type;
if(y=='ready'){ok=1;P('init',{productId:pid(),lang:lg(),currency:'SAR',pull:1})}
else if(y=='drag')Q.style.cssText='transition:none;translate:0 '+Math.max(0,+p.dy||0)+'px';else if(y=='drop'){Q.style.cssText=p.close?'translate:0 100%':'';p.close&&(W.classList.remove('o'),setTimeout(bk,300))}
else if(y=='event'){const n=''+p.name,i='open scan results complete add_to_cart'.split(' ').indexOf(n.slice(8)),o={fit_product:pid()};if(i<0||n.slice(0,8)!='facefit_')return;(self.dataLayer||=[]).push({event:n,...o});try{ttq.track(n,o)}catch{}try{snaptr('track','CUSTOM_EVENT_'+(i+1))}catch{}}
else if(y=='pageUrl')P('pageUrl',{url:location.href});else if(y=='close')bk();
else if(y=='openProduct'&&/^\w{1,32}$/.test(p.productId))location.href='/redirect/products/'+p.productId;
else if(y=='openCart')location.href='/cart';else if(y=='addToCart'){let r={requestId:p.requestId,ok:true};try{await salla.cart.addItem({id:+p.productId,quantity:1,options:p.options||{}})}catch(x){r.ok=false;r.error=String(x?.message||x)}P('addToCartResult',r)}});
const A='A50 50 0 0 ',B='A44.6 44.6 0 0 ',H=`M1 41${A}1 99 41H94${B}0 6 41ZM2 65${A}0 98 65H92${B}1 8 65Z`,
O=`M159 1.4${A}0 159 98.6V93${B}1 159 7ZM182 1.4${A}1 182 98.6V93${B}0 182 7Z`;
function pill(){if(!pid())return;host();if(s.querySelector('button'))return;const b=M('button');b.dir=ar()?'rtl':'ltr';
b.innerHTML=`<i><svg viewBox="0 0 341 100" aria-hidden=true><path d="${H}"/><path d="${O}"/><path d="${H}" transform="translate(241)"/></svg></i><span>${ar()?'جرّبها على وجهك':'Try it on your face'}</span>`;
b.onclick=open;s.append(b);setTimeout(()=>b.classList.add('x'),6e3)}
D.addEventListener('click',e=>{const a=e.target.closest?.('a[href]');if(a&&/#ooo-fit|room\.ooo\.sa/.test(a.href)){e.preventDefault();open()}},1);
let n=0;function init(){if(!self.salla&&n++<25)return setTimeout(init,200);pill();/#ooo-fit/.test(location.hash)&&open();
setTimeout(()=>[APP,'https://cdn.jsdelivr.net'].map(u=>D.head.append(Object.assign(M('link'),{rel:'preconnect',href:u,crossOrigin:''}))),1500)}
D.readyState=='loading'?D.addEventListener('DOMContentLoaded',init):init();
D.addEventListener('twilight::initiated',()=>{n=0;init()});
self.oooFaceFit={open,close}})();
