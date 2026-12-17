/* Triple O's fit · no face data */
(()=>{if(self.__oooFit)return;self.__oooFit=1;
const D=document,S=D.currentScript,U=new URL(S?.dataset.app||'https://fit.EXAMPLE.sa'),APP=U.origin,NS='ooo-facefit',V=1,R=D.documentElement,M=t=>D.createElement(t),
ar=()=>!/^en/.test(R.lang),lg=()=>ar()?'ar':'en',
pid=()=>{try{const p=salla.config.get('page');if(p.slug=='product.single'&&p.id)return''+p.id}catch{}return null};
let W,fr,ok,t;
const P=(type,payload)=>fr?.contentWindow.postMessage({ns:NS,v:V,type,payload},APP);
function open(){if(W)return;history.pushState(1,'');ok=0;
W=M('div');W.id='ooo-facefit';W.style.cssText='position:fixed;inset:0;z-index:2147483647;background:#fff';
fr=M('iframe');fr.src=new URL('?'+new URLSearchParams({embed:1,pid:pid()||'',lang:lg(),po:location.origin,v:V}),U).href;
fr.allow='camera;fullscreen;web-share;clipboard-write';fr.title="Triple O's";fr.style.cssText='border:0;width:100%;height:100dvh;display:block';
fr.onload=()=>{ok=0;let n=0;clearInterval(t);t=setInterval(()=>ok||n++>30?clearInterval(t):P('hello'),250)};
W.append(fr);D.body.append(W);R.style.overflow='hidden'}
function close(){clearInterval(t);W?.remove();W=fr=null;R.style.overflow=''}
addEventListener('popstate',()=>W&&close());
addEventListener('message',async e=>{const d=e.data;if(e.origin!=APP||!fr||e.source!=fr.contentWindow||!d||d.ns!=NS||d.v!=V)return;const p=d.payload||{},y=d.type;
if(y=='ready'){ok=1;P('init',{productId:pid(),lang:lg(),currency:'SAR'})}
else if(y=='pageUrl')P('pageUrl',{url:location.href});else if(y=='close')history.back();
else if(y=='openProduct'&&/^\w{1,32}$/.test(p.productId))location.href='/redirect/products/'+p.productId;
else if(y=='openCart')location.href='/cart';else if(y=='addToCart'){let r={requestId:p.requestId,ok:true};try{await salla.cart.addItem({id:+p.productId,quantity:1,options:p.options||{}})}catch(x){r.ok=false;r.error=String(x?.message||x)}P('addToCartResult',r)}});
const A='A50 50 0 0 ',B='A44.6 44.6 0 0 ',H=`M1 41${A}1 99 41H94${B}0 6 41ZM2 65${A}0 98 65H92${B}1 8 65Z`,
O=`M159 1.4${A}0 159 98.6V93${B}1 159 7ZM182 1.4${A}1 182 98.6V93${B}0 182 7Z`,
E='cubic-bezier(.16,1,.3,1)';
function pill(){if(D.getElementById('ooo-fit-entry')||!pid())return;const h=M('div'),s=h.attachShadow({mode:'open'});h.id='ooo-fit-entry';
s.innerHTML=`<style>:host{all:initial}button{border:0;position:fixed;${ar()?'right':'left'}:16px;bottom:calc(100px + env(safe-area-inset-bottom));z-index:2147483646;display:flex;align-items:center;height:52px;padding:0 17px;border-radius:26px;background:#1d1d1f;color:#fff;font:500 15px/1 system-ui;box-shadow:0 12px 32px -12px #000a;white-space:nowrap;cursor:pointer}i{position:relative;width:18px;height:18px;overflow:hidden;transition:width .42s ${E}}svg{position:absolute;left:50%;width:61px;height:18px;translate:-50%}path{fill:currentColor}span{max-width:0;overflow:hidden;opacity:0;transition:max-width .42s ${E},opacity .3s .2s}.x i{width:61px}.x span{max-width:240px;opacity:1;margin-inline-start:10px}button:focus-visible{outline:2px solid}</style><button dir="${ar()?'rtl':'ltr'}"><i><svg viewBox="0 0 341 100" aria-hidden=true><path d="${H}"/><path d="${O}"/><path d="${H}" transform="translate(241)"/></svg></i><span>${ar()?'جرّبها على وجهك':'Try it on your face'}</span></button>`;
const b=s.querySelector('button');b.onclick=open;
setTimeout(()=>b.classList.add('x'),6e3);D.body.append(h)}
D.addEventListener('click',e=>{const a=e.target.closest?.('a[href]');if(a&&/#ooo-fit|room\.ooo\.sa/.test(a.href)){e.preventDefault();open()}},1);
let n=0;function init(){if(!self.salla&&n++<25)return setTimeout(init,200);pill();/#ooo-fit/.test(location.hash)&&open();
setTimeout(()=>[APP,'https://cdn.jsdelivr.net'].map(u=>D.head.append(Object.assign(M('link'),{rel:'preconnect',href:u,crossOrigin:''}))),1500)}
D.readyState=='loading'?D.addEventListener('DOMContentLoaded',init):init();
D.addEventListener('twilight::initiated',()=>{n=0;init()});
self.oooFaceFit={open,close}})();
