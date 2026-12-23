(() => {
const {categories,groupCards,latest,nextBatch,stageUpdate}=FeedCore;
const data=JSON.parse(document.getElementById("snapshot").textContent);
let articles=groupCards(data.cards), mode="latest", category="all", reader=null, batch=[], index=0, ended=false, pending=[];
const $=id=>document.getElementById(id), view=$("view");
function load(key){try{const v=JSON.parse(localStorage.getItem("the-feed-prototype-v1:"+key)||"[]");return new Set(Array.isArray(v)?v:[]);}catch{return new Set();}}
function persist(key,values){try{localStorage.setItem("the-feed-prototype-v1:"+key,JSON.stringify([...values]));}catch{/* browsing still works */}}
const saved=load("saved"), seen=load("seen");
const date=n=>n?new Intl.DateTimeFormat("zh-CN",{year:"numeric",month:"short",day:"numeric",timeZone:"Asia/Shanghai"}).format(n):"未标日期";
$("issue").textContent=data.generated_at?"快照 "+date(Date.parse(data.generated_at)):"等待同步";
function element(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;}
function button(text,cb,cls="action",disabled=false){const b=element("button",cls,text);b.type="button";b.disabled=disabled;b.addEventListener("click",cb);return b;}
function status(message){$("reading-status").textContent=message;}
function mark(url){seen.add(url);persist("seen",seen);}
function empty(title,message){const d=element("div","empty");d.append(element("h1","",title),element("p","",message));return d;}
function openArticle(url){reader={url,scroll:window.scrollY};mark(url);render();view.querySelector("h1")?.focus();window.scrollTo(0,0);}
function swapSave(url,b){if(saved.has(url))saved.delete(url);else saved.add(url);persist("saved",saved);b.textContent=saved.has(url)?"已收藏":"收藏";b.setAttribute("aria-pressed",String(saved.has(url)));status(b.textContent);}
function article(a,discovery){
 const section=element("article","article"),h=element("h1","",a.title);h.tabIndex=-1;
 section.append(element("div","label",categories[a.category]),h,element("div","meta",a.source+" · "+date(a.date)));
 const texts=discovery?a.excerpts.slice(0,1):a.excerpts;
 for(const body of texts)section.append(element("p","excerpt",body));
 section.append(element("div","subtle",discovery?"点「阅读详情」看摘编和原始出处。":"这里显示的是来源提供的摘编，不是完整原文。"));
 return section;
}
function listRow(a){
 const row=element("article","row"),badge=element("div","label",categories[a.category]),right=element("div"),h=element("h2");
 h.append(button(a.title,()=>openArticle(a.url),"title"));right.append(h,element("div","meta",a.source+" · "+date(a.date)),element("p","",a.excerpts[0]));row.append(badge,right);return row;
}
function startBatch(){batch=nextBatch(articles,seen);index=0;ended=false;render();status(batch.length?"开始一组，共 "+batch.length+" 条":"没有未读内容");}
function move(step,focus=true){if(mode!=="discover"||reader||ended||!batch.length)return;if(index+step<0)return;if(index+step>=batch.length){ended=true;}else{index+=step;}render();if(focus)view.querySelector("h1")?.focus({preventScroll:true});}
function render(){
 view.replaceChildren();document.querySelectorAll("[data-mode]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.mode===mode)));
 if(reader){
  const a=articles.find(x=>x.url===reader.url);if(!a){reader=null;render();return;}
  const controls=element("div","controls"), back=button("← 返回",()=>{const y=reader.scroll;reader=null;render();window.scrollTo(0,y);},"action secondary");
  const save=button(saved.has(a.url)?"已收藏":"收藏",()=>swapSave(a.url,save),"action secondary");save.setAttribute("aria-pressed",String(saved.has(a.url)));
  const link=element("a","","原始出处 ↗");link.href=a.url;link.target="_blank";link.rel="noopener noreferrer";
  controls.append(back,element("span","spacer"),save,link);view.append(controls,article(a,false));return;
 }
 if(mode==="discover"){
  if(ended){const e=empty("这一组读完了","要不要继续，由你决定。");e.append(button("打开下一组",startBatch));view.append(e);return;}
  const a=batch[index];if(!a){view.append(empty("暂时没有未读内容","已看过的卡片不会自动重播。可以去「最新」或「收藏」重看。"));return;}
  mark(a.url);const panel=article(a,true), ctr=element("div","controls");
  ctr.append(button("上一条",()=>move(-1),"action secondary",index===0),element("span","counter",(index+1)+" / "+batch.length),button(index+1===batch.length?"读完这组":"下一条",()=>move(1)),element("span","spacer"),button("阅读详情",()=>openArticle(a.url),"action secondary"));
  let start=null;panel.addEventListener("touchstart",e=>{start=e.touches.length===1?e.touches[0].clientY:null;},{passive:true});panel.addEventListener("touchend",e=>{if(start!==null){const dy=e.changedTouches[0].clientY-start;if(Math.abs(dy)>75&&window.getSelection()?.isCollapsed)move(dy<0?1:-1,false);}start=null;},{passive:true});view.append(panel,ctr);return;
 }
 if(mode==="latest"){
  const filters=element("div","filters");filters.setAttribute("aria-label","栏目");
  Object.entries({all:"全部",...categories}).forEach(([key,label])=>{const b=button(label,()=>{category=key;render();view.querySelector('.filters button[aria-pressed=true]')?.focus();},"");b.setAttribute("aria-pressed",String(category===key));filters.append(b);});view.append(filters);
 }
 const rows=mode==="saved"?latest(articles.filter(x=>saved.has(x.url))):latest(articles,category);
 view.append(element("p","count",(mode==="saved"?"收藏 ":"按发布时间 · ")+rows.length+" 篇"));
 if(!rows.length)view.append(empty(mode==="saved"?"还没有收藏":"暂无可读文章",mode==="saved"?"打开一篇，在阅读页点「收藏」。":"等服务器同步，或切回「全部」看看。"));
 for(const a of rows)view.append(listRow(a));
}
$("modes").addEventListener("click",e=>{const b=e.target.closest("button[data-mode]");if(!b)return;const previous=mode;mode=b.dataset.mode;reader=null;if(mode==="discover"&&previous!==mode&&!batch.length&&!ended)startBatch();else render();});
document.addEventListener("keydown",e=>{if(e.altKey||e.ctrlKey||e.metaKey||e.target?.matches("input,textarea,select,button,a,[contenteditable]"))return;if(mode==="discover"&&!reader&&!ended&&batch.length&&["ArrowDown","ArrowUp"].includes(e.key)){e.preventDefault();move(e.key==="ArrowDown"?1:-1);}});
if(!window.theFeedLive)$("simulate").addEventListener("click",()=>{
 const a={url:"https://github.com/hsrxr/The-Feed",title:"测试条目：模拟收到一篇新文章",source:"The Feed · 演示",category:"tech",date:Date.now(),excerpts:["这是本地模拟更新，不是实际抓取的资讯。更新来到时，当前阅读页保持不动。"]};
 pending=stageUpdate(articles,[a],reader?.url??batch[index]?.url??null).additions;
 $("simulate").disabled=true;$("notice").hidden=false;$("notice-text").textContent="有 1 条模拟更新，当前位置不变。";
});
$("load-update").addEventListener("click",()=>{articles=[...articles,...pending];pending=[];$("notice").hidden=true;if(!reader&&mode==="latest"){const y=window.scrollY;render();window.scrollTo(0,y);}status(window.theFeedLive?"已加载新文章":"已加载 1 条模拟更新");});
function startLive(){
 const banner=$("notice"), notice=$("notice-text"), refresh=$("simulate");
 const oldLabel=document.querySelector(".proof span");oldLabel.textContent="正在读取本地服务…";
 $("load-update").textContent="加载新文章";
 document.querySelector(".seal").textContent="本地服务 · 在线阅读";
 refresh.disabled=false;refresh.textContent="检查更新";refresh.onclick=()=>void update(false);
 function consume(payload,initial,offline=false){
  const incoming=groupCards(payload.cards);
  const bad=(payload.sources??[]).filter(s=>s.error).map(s=>s.key);
  oldLabel.textContent=(offline?"离线缓存":bad.length?"部分来源未同步":"本地服务器")+" · "+incoming.length+" 篇"+(bad.length?" · "+bad.join(", "):"");
  $("issue").textContent=payload.generated_at?"同步 "+date(Date.parse(payload.generated_at)):"尚未同步";
  if(initial||!articles.length){articles=incoming;render();return;}
  const patch=stageUpdate(articles,incoming,reader?.url??batch[index]?.url??null);
  if(patch.additions.length){
   pending=patch.additions;banner.hidden=false;notice.textContent="有 "+pending.length+" 篇新内容，当前位置不变。";
  }
 }
 const cacheKey="the-feed-local-payload-v1";
 let loaded=false;
 try{const raw=localStorage.getItem(cacheKey);if(raw){consume(JSON.parse(raw),true,true);loaded=true;}}catch{}
 async function update(initial){
  if(refresh.disabled)return;
  refresh.disabled=true;
  try{
   const response=await fetch("/api/feed",{signal:AbortSignal.timeout(12000)});
   if(!response.ok)throw new Error("Feed unavailable");
   const payload=await response.json();
   if(!Array.isArray(payload.cards))throw new Error("Malformed feed");
   const offline=response.headers.get("X-Feed-Offline")==="1";
   consume(payload,initial&&!loaded,offline);
   loaded=true;
   if(!offline)try{localStorage.setItem(cacheKey,JSON.stringify(payload));}catch{}
   if(!initial&&!pending.length)status("已检查，没有新文章");
  }catch{oldLabel.textContent=articles.length?"服务暂不可达 · 显示之前缓存":"服务暂不可达 · 尚无缓存";}
  finally{refresh.disabled=false;}
 }
 void update(true);
 window.addEventListener("online",()=>void update(false));
 document.addEventListener("visibilitychange",()=>{if(!document.hidden)void update(false);});
}
render();
if(window.theFeedLive)startLive();
})();
