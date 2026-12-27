(() => {
  const {categories,groupCards,latest,stageUpdate,makeQueue,previewCopy}=FeedCore;
  const initial=JSON.parse(document.getElementById("snapshot").textContent);
  const $=id=>document.getElementById(id), view=$("view");
  if ("scrollRestoration" in history) history.scrollRestoration="manual";
  const storageKey="the-feed-prototype-v1:";
  let articles=groupCards(initial.cards), mode="discover", category="all";
  let reader=null, queue=null, stream=null, pending=[];
  const read=(key)=>{
    try { return new Set(JSON.parse(localStorage.getItem(storageKey+key)||"[]")); }
    catch { return new Set(); }
  };
  function persist(key,set) {
    try { localStorage.setItem(storageKey+key,JSON.stringify([...set])); } catch {}
  }
  const saved=read("saved"), seen=read("seen");
  // An archived URL may never appear in the small daily snapshot. Retain just
  // its byline and title with the device bookmark, never the fetched article.
  const savedIndex=new Map([...read("saved-index")].filter(pair=>
    Array.isArray(pair) && pair[0]===pair[1]?.url && FeedCore.canonical(pair[0]) && saved.has(pair[0])));
  const sessionKey="the-feed-session-v2";
  function remember(snapshot) {
    try {sessionStorage.setItem(sessionKey,JSON.stringify(snapshot));} catch {}
  }
  function restore() {
    try {return JSON.parse(sessionStorage.getItem(sessionKey));} catch {return null;}
  }
  function mark(url) {
    if(!seen.has(url)) { seen.add(url);persist("seen",seen); }
  }
  const dateFormats=[true,false].map(long=>new Intl.DateTimeFormat("zh-CN",{
    year:long?"numeric":undefined,month:"short",day:"numeric",timeZone:"Asia/Shanghai",
  }));
  const date=(n,short=false)=>n?dateFormats[Number(short)].format(n):"未标日期";
  $("issue").textContent=initial.generated_at?"快照 "+date(Date.parse(initial.generated_at)):"等待同步";
  function element(tag,cls="",text) {
    const e=document.createElement(tag);
    if(cls) e.className=cls;
    if(text!==undefined) e.textContent=text;
    return e;
  }
  function button(text,callback,cls="action",disabled=false) {
    const b=element("button",cls,text);
    b.type="button";
    b.disabled=disabled;
    b.addEventListener("click",callback);
    return b;
  }
  const paths={
    today:"M6 5h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V8q0-3 3-3ZM7 3v4m10-4v4M3 10h18M8 15l2.5 2.5L16 13",
    latest:"M3 7l9-4 9 4-9 4ZM3 12l9 4 9-4M3 17l9 4 9-4",
    discover:"M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM16 8l-2.5 5.5L8 16l2.5-5.5Z",
    saved:"M5 5q0-2 2-2h10q2 0 2 2v16l-7-4.5L5 21Z",
    back:"M15 4l-8 8 8 8",
    up:"M6 14l6-6 6 6",
    book:"M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1Zm0 0v14",
    sync:"M20 10A8 8 0 0 0 5.5 7L4 10M4 4v6h6M4 14a8 8 0 0 0 14.5 3l1.5-3m0 6v-6h-6",
    external:"M14 4h6v6m0-6L10 14m0-10H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4",
  };
  function icon(name) {
    const ns="http://www.w3.org/2000/svg";
    const svg=document.createElementNS(ns,"svg"),path=document.createElementNS(ns,"path");
    svg.setAttribute("viewBox","0 0 24 24");
    svg.setAttribute("aria-hidden","true");
    path.setAttribute("d",paths[name]);
    svg.append(path);
    return svg;
  }
  function status(message){$("reading-status").textContent=message;}
  const appearance=$("appearance");
  function themeButton() {
    const b=button("",()=>{
      FeedTheme.refresh();
      appearance.showModal();
      appearance.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
    },"appearance-button");
    b.setAttribute("aria-label","阅读主题");
    b.setAttribute("aria-haspopup","dialog");
    b.setAttribute("aria-controls","appearance");
    b.title="阅读主题";
    return b;
  }
  document.querySelector(".brand").append(themeButton());
  appearance.addEventListener("click",event=>{
    const option=event.target.closest("[data-choice]");
    if(option) FeedTheme.select(option.dataset.choice);
    else if(event.target===appearance || event.target.closest(".close-theme")) appearance.close();
  });
  // Dialog keyboard actions must not turn pages or dismiss the article beneath it.
  appearance.addEventListener("keydown",event=>event.stopPropagation());
  function empty(title,message) {
    const d=element("div","empty");
    d.append(element("h1","",title),element("p","",message));
    return d;
  }
  function saveButton(a) {
    const update=()=>{
      b.setAttribute("aria-pressed",String(saved.has(a.url)));
      b.setAttribute("aria-label",saved.has(a.url)?"取消收藏":"收藏文章");
    };
    const b=button("",()=>{
      if(saved.has(a.url)) {
        saved.delete(a.url);
        savedIndex.delete(a.url);
      } else {
        saved.add(a.url);
        if(a.archive) savedIndex.set(a.url,{...a,excerpts:[]});
      }
      update();
      persist("saved",saved);
      persist("saved-index",savedIndex);
      status(saved.has(a.url)?"已收藏":"已取消收藏");
    },"save");
    b.append(icon("saved"));
    update();
    return b;
  }
  function openArticle(url,i,selected) {
    if(Number.isInteger(i) && queue?.entries[i]?.row.url===url) {
      queue.position=i;
      remember(queue.snapshotAt(i));
    }
    const row=selected || queue?.entries[i]?.row || articles.find(a=>a.url===url);
    if(!row) return;
    reader={row,scroll:window.scrollY};
    try { history.pushState({feedDetail:true},""); } catch {}
    mark(url);
    render();
    view.querySelector("h1")?.focus({preventScroll:true});
    window.scrollTo(0,0);
  }
  function closeArticle(pop=false) {
    if(!reader) return;
    const {scroll,row}=reader;
    reader=null;
    live?.clearMessage();
    render();
    if(mode==="discover") $("stream")?.focus({preventScroll:true});
    else {
      window.scrollTo(0,scroll);
      [...view.querySelectorAll(".title")].find(b=>b.textContent===previewCopy(row).title)?.focus({preventScroll:true});
    }
    if(!pop && history.state?.feedDetail) history.back();
  }
  window.addEventListener("popstate",()=>{
    if(appearance.open) appearance.close();
    closeArticle(true);
  });
  document.addEventListener("keydown",event=>{if(event.key==="Escape" && reader) closeArticle();});
  function detail(a) {
    const controls=element("div","controls");
    const back=button("",()=>closeArticle(),"back");
    back.setAttribute("aria-label","返回");
    back.append(icon("back"));
    controls.append(back,element("span","",a.source),themeButton(),saveButton(a));
    const story=element("article","article");
    const h=element("h1","",previewCopy(a).title);
    h.tabIndex=-1;
    const stamp=a.archive?.date || (a.date?date(a.date):"");
    story.append(element("div","meta",(a.archive?.type||categories[a.category])+(stamp?"   ·   "+stamp:"")),h);
    const bodies=a.excerpts.filter(t=>!FeedCore.titleOnly(t));
    for(const text of bodies) story.append(element("p","excerpt",text));
    const hint=element("p","subtle",bodies.length?"以上为来源摘编，完整内容见原文。":"这个来源只提供了标题。");
    story.append(hint);
    const source=element("a","source-link","查看原文");
    source.append(icon("external"));
    source.href=a.url;
    source.target="_blank";
    source.rel="noopener noreferrer";
    story.append(source);
    view.append(controls,story);
    if(a.archive?.readable) live?.readArchive(a,story,hint);
    live?.appendReadingTask(a);
  }
  function listRow(a) {
    const row=element("article","row"), h=element("h2");
    const copy=previewCopy(a);
    const meta=element("div","row-meta");
    meta.append(element("span","label",a.archive?.type||categories[a.category]),element("span","source-name",a.source));
    if(a.archive?.date || a.date) meta.append(element("span","stamp",a.archive?.date||date(a.date,true)));
    h.append(button(copy.title,()=>openArticle(a.url,undefined,a),"title"));
    row.append(meta,h);
    if(copy.body) row.append(element("p","",copy.body));
    return row;
  }
  function discover() {
    if(!queue && articles.length) queue=makeQueue(articles,seen,restore());
    if(!queue?.entries.length) {
      const e=empty(articles.length?"未读内容已看完":"还没有文章",articles.length?
        "到关注页回看，或同步最新内容。":"添加关注或同步后，就能在这里刷文章。");
      e.append(button("去关注页",()=>openMode("latest")));
      view.append(e);
      return;
    }
    document.body.dataset.screen="discover";
    stream=mountStream({view,queue,element,button,icon,date,openArticle,saveButton,themeButton,mark,status,remember});
  }
  function filters() {
    const strip=element("div","filters");
    strip.setAttribute("aria-label","栏目");
    for(const [key,label] of Object.entries({all:"全部",...categories})) {
      const b=button(label,()=>{
        category=key;
        render();
        const selected=view.querySelector('.filters [aria-pressed="true"]');
        selected?.focus({preventScroll:true});
        selected?.scrollIntoView({inline:"nearest",block:"nearest"});
      },"filter");
      b.setAttribute("aria-pressed",String(category===key));
      strip.append(b);
    }
    view.append(strip);
  }
  function render() {
    stream?.destroy();
    stream=null;
    view.replaceChildren();
    document.body.dataset.screen=reader?"reader":mode==="discover"?"empty":mode;
    document.querySelectorAll("[data-mode]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.mode===mode)));
    if(reader) return detail(reader.row);
    if(live?.draw(mode,articles)) return;
    if(mode==="discover") return discover();
    if(mode==="latest") filters();
    if(mode==="saved") view.append(element("h1","page-name","收藏"));
    const filtered=live?live.filtered(articles):articles;
    const rows=mode==="saved"?latest([...articles.filter(x=>saved.has(x.url) && !savedIndex.has(x.url)),
      ...savedIndex.values()]):latest(filtered,category);
    if(!rows.length) view.append(empty(mode==="saved"?"还没有收藏":"暂无可读文章",mode==="saved"?
      "在发现页或文章右上角轻点书签。":"等服务器同步，或切回「全部」看看。"));
    for(const a of rows) view.append(listRow(a));
  }
  function openMode(next) {
    live?.leavePage();
    if(pending.length) {
      articles=pending;
      queue?.update(articles);
      pending=[];
      $("notice").hidden=true;
    }
    mode=next;
    reader=null;
    render();
    window.scrollTo(0,0);
  }
  $("modes").addEventListener("click",e=>{
    const b=e.target.closest("button[data-mode]");
    if(b) openMode(b.dataset.mode);
  });
  function receive(payload,manual=false) {
    const incoming=groupCards(payload.cards);
    const fresh=stageUpdate(articles,incoming).additions;
    if(!manual && mode==="latest" && !reader && articles.length && fresh.length) {
      pending=incoming;
      $("notice").hidden=false;
      $("notice-text").textContent="有 "+fresh.length+" 篇新内容";
      return;
    }
    articles=incoming;
    pending=[];
    $("notice").hidden=true;
    queue?.update(incoming);
    // A removed subscription must not leak more of its articles into discovery.
    if(manual && mode==="latest" && queue) {
      const available=new Set(articles.map(a=>a.url));
      if(queue.entries.some(e=>!available.has(e.row.url))) queue=makeQueue(articles,seen,queue.snapshotAt(queue.position));
    }
    if(reader) return;
    if(stream) {stream.checkMore();return;}
    if(!queue?.entries.length) queue=null;
    render();
  }
  const live=window.theFeedLive?.({view,element,button,render,openMode,receive,listRow,
    resetFilters(){category="all";}
  });
  if(live) {
    live.init();
    $("simulate").prepend(icon("sync"));
  } else {
    $("simulate").onclick=()=>{
      const a={url:"https://github.com/hsrxr/The-Feed",title:"测试条目：模拟收到一篇新文章",source:"The Feed · 演示",category:"tech",date:Date.now(),excerpts:["这是本地模拟更新，不是实际抓取的资讯。"]};
      pending=[a,...articles];
      $("simulate").disabled=true;
      $("notice").hidden=false;
      $("notice-text").textContent="有 1 条模拟更新，当前位置不变。";
    };
    render();
  }
  $("load-update").onclick=()=>{
    if(pending.length) articles=pending;
    pending=[];
    queue?.update(articles);
    $("notice").hidden=true;
    if(!reader && !stream) render();
  };
  for (const item of $("modes").querySelectorAll("button")) item.prepend(icon(item.dataset.mode));
})();
