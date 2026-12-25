// A real scroll surface: the browser owns inertia, vertical paging and system gestures.
// Only update chrome and retain a few nearby canvases while moving through the queue.
window.mountStream = function mountStream({
  view, queue, element: el, button, icon, date, openArticle, saveButton, themeButton, mark, status, remember
}) {
  const {entries} = queue;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let height=0, raf=0, settleTimer, warmFrame, active=-1, lastGroup=-1;
  const layers = new Map(), slides=[];
  // The box starts below the actual heading and ends above the tab bar.
  // Clamp to complete lines, leaving space for the article action. The next
  // headline is optional and never participates in this calculation.
  const copyObserver=new ResizeObserver(changes=>{
    const fits=[];
    for(const {target,contentRect} of changes) {
      const preview=target.querySelector(".preview");
      if(!preview) continue;
      const footer=target.querySelector(".slide-bottom");
      const gap=parseFloat(getComputedStyle(footer).marginTop);
      const lineHeight=parseFloat(getComputedStyle(preview).lineHeight);
      const count=Math.floor((contentRect.height-footer.offsetHeight-gap)/lineHeight);
      fits.push([preview,count]);
    }
    for(const [preview,count] of fits) preview.style.setProperty("--lines",Math.max(1,count));
  });
  const top = el("div","stream-top");
  const bar = el("div","bar");
  const title = el("div","stream-title");
  const logo = el("i","mark");
  logo.setAttribute("aria-hidden","true");
  title.append(logo,el("span","","发现"));
  const counter = el("div","counter");
  const actions = el("div","stream-actions");
  bar.append(title,counter,themeButton(),actions);
  const steps = el("div","steps");
  steps.setAttribute("role","group");
  steps.setAttribute("aria-label","本组进度");
  top.append(bar,steps);
  const track=el("div","stream");
  track.id="stream";
  track.tabIndex=0;
  track.setAttribute("aria-label","发现，上滑下一篇，下滑上一篇");
  view.append(top,track);

  function makeSlide({row,offset,size},i) {
    const slide=el("article","slide");
    const copy=FeedCore.previewCopy(row,2);
    slide.setAttribute("aria-label","第 "+(offset+1)+" 篇，共 "+size+" 篇");
    const art=el("div","art");
    art.setAttribute("aria-hidden","true");
    const {host,name}=FeedCore.sourceInfo(row.url,row.source);
    const source=el("div","byline");
    const identity=el("div","source-identity");
    const domain=el("bdi","source-host",host);
    domain.dir="ltr";
    if(name) identity.append(el("bdi","source",name));
    identity.append(domain);
    source.append(identity);
    const topic=FeedCore.categories[row.category];
    if(!name.includes(topic)) source.append(el("span","topic",topic));
    if(row.date) source.append(el("time","stamp",date(row.date,true)));
    const story=el("div","story");
    const project=copy.title.match(/^([\w.-]+\/)([\w.-]+)$/);
    const compact=copy.title.length>62 || (copy.title.match(/\p{Script=Han}/gu)||[]).length>30 ||
      (project && copy.title.length>20);
    const h=el("h1",compact?"long":"",copy.title);
    if(project) h.replaceChildren(project[1],el("wbr"),project[2]);
    const show=()=>openArticle(row.url,i);
    h.addEventListener("click",show);
    story.append(source,h);
    const space=el("div","reading-space");
    if(copy.body) space.append(el("p","preview",copy.body));
    else {
      slide.classList.add("headline-only");
      space.append(el("p","title-note","仅收录标题"));
    }
    const line=el("div","slide-bottom");
    const more=button("查看详情",show,"more");
    more.prepend(icon("book"));
    more.tabIndex=-1;
    more.setAttribute("aria-label","查看详情 · "+copy.title);
    const hint=el("span","swipe-hint");
    hint.setAttribute("aria-hidden","true");
    line.append(more,hint);
    const spare=el("div","spare");
    const peek=el("div","peek");
    peek.setAttribute("aria-hidden","true");
    spare.append(line,peek);
    space.append(spare);
    story.append(space);
    slide.append(story);
    slides.push({slide,art,hint,more,h,peek,host});
    copyObserver.observe(space);
    return slide;
  }
  function append() {
    const f=document.createDocumentFragment();
    while(slides.length<entries.length) {
      const i=slides.length;
      f.append(makeSlide(entries[i],i));
      if(i>0) {
        const previous=slides[i-1];
        const info=el("div","peek-info");
        const label=el("div","peek-label");
        label.append(icon("up"),el("span","","上滑看下一篇"),el("span","peek-source",slides[i].host));
        info.append(label,el("p","peek-title",slides[i].h.textContent));
        previous.peek.append(info,previous.art);
        if(i-1===active) paint(active,true);
      }
    }
    track.append(f);
  }
  function populate() {
    queue.prepare(queue.position);
    append();
    const i=queue.position, current=entries[i];
    const hint=slides[i].hint;
    hint.replaceChildren();
    const last=i===entries.length-1;
    if (last || !i || current.offset===current.size-1) {
      if(!last) hint.append(icon("up"));
      hint.append(last?"已读到最后一篇":i?"上滑继续":"上滑看下一篇");
    }
  }
  function paint(i,force=false) {
    if(!slides[i]?.art.isConnected || !slides[i].art.clientHeight || (!force && layers.has(i))) return;
    let canvas=layers.get(i);
    if (!canvas) {
      canvas=el("canvas");
      slides[i].art.append(canvas);
      layers.set(i,canvas);
    }
    if(window.FeedMesh) FeedMesh.draw(canvas,i%FeedMesh.count);
  }
  function warm(i,force=false) {
    cancelAnimationFrame(warmFrame);
    for(const [k,canvas] of layers) {
      if(Math.abs(k-i)>1) {
        canvas.width=canvas.height=1;
        canvas.remove();
        layers.delete(k);
      }
    }
    paint(i,force);
    warmFrame=requestAnimationFrame(()=>{
      paint(i+1,force);
      paint(i-1,force);
    });
  }
  function go(i) {
    if(i<0 || i>=entries.length) return;
    track.scrollTo({top:i*height,behavior:reduced.matches?"instant":"smooth"});
    if(reduced.matches) sync();
  }
  function select(i) {
    if(i===active || !entries[i]) return;
    if(slides[active]) {
      slides[active].more.tabIndex=-1;
      slides[active].slide.removeAttribute("aria-current");
    }
    const {row,number,offset,size}=entries[i];
    queue.position=active=i;
    slides[i].more.tabIndex=0;
    slides[i].slide.setAttribute("aria-current","true");
    populate();
    if(lastGroup!==number) {
      steps.replaceChildren();
      for(let j=0;j<size;j++) {
        const step=button("",()=>go(i-offset+j),"step");
        step.setAttribute("aria-label","本组第 "+(j+1)+" 篇");
        steps.append(step);
      }
      lastGroup=number;
    }
    [...steps.children].forEach((node,n)=>{
      node.classList.toggle("passed",n<offset);
      node.setAttribute("aria-current",n===offset?"step":"false");
    });
    const pad=n=>String(n).padStart(2,"0");
    counter.replaceChildren(el("b","",pad(offset+1)),el("span",""," / "+pad(size)));
    const save=saveButton(row);
    save.id="quick-save";
    actions.replaceChildren(save);
    warm(i);
  }
  function settle() {
    const i=queue.position;
    if(!height || Math.abs(track.scrollTop-i*height)>2 || !entries[i]) return;
    mark(entries[i].row.url);
    remember(queue.snapshotAt(i));
    status("第 "+(entries[i].offset+1)+" 篇，"+slides[i].slide.querySelector("h1").textContent);
  }
  function sync() {
    raf=0;
    if(!height) return;
    const raw=track.scrollTop/height;
    const nearest=Math.min(entries.length-1,Math.max(0,Math.round(raw)));
    select(nearest);
    if(!reduced.matches) {
      for(const [i,canvas] of layers) {
        const dy=Math.max(-1,Math.min(1,raw-i));
        canvas.style.transform="translateY("+(dy*10)+"%)";
      }
    }
    clearTimeout(settleTimer);
    settleTimer=setTimeout(settle,140);
  }
  function onScroll() {
    if(!raf) raf=requestAnimationFrame(sync);
  }
  function align() {
    const bounds=track.getBoundingClientRect();
    if(height===bounds.height && width===bounds.width) return;
    width=bounds.width;
    height=bounds.height;
    if(!height) return;
    track.scrollTop=queue.position*height;
    warm(queue.position,true);
  }
  function onKey(event) {
    if(event.altKey || event.metaKey || event.ctrlKey ||
       event.target.closest?.("input,select,textarea,[contenteditable]")) return;
    const dir=({ArrowUp:-1,ArrowDown:1,PageDown:1,PageUp:-1})[event.key];
    if(dir) {event.preventDefault();go(queue.position+dir);}
  }

  append();
  for (const s of slides) s.more.tabIndex=-1;
  const bounds=track.getBoundingClientRect();
  height=bounds.height;
  let width=bounds.width;
  track.scrollTop=queue.position*height;
  select(queue.position);
  settle();
  track.addEventListener("scroll",onScroll,{passive:true});
  track.addEventListener("scrollend",settle);
  document.addEventListener("keydown",onKey);
  const ro=new ResizeObserver(align);
  ro.observe(track);
  return {
    checkMore(){
      const before=entries.length;
      if(active>=before-2) {
        populate();
        if(before!==entries.length) warm(active);
      }
    },
    destroy(){
      ro.disconnect();
      copyObserver.disconnect();
      track.removeEventListener("scroll",onScroll);
      track.removeEventListener("scrollend",settle);
      document.removeEventListener("keydown",onKey);
      clearTimeout(settleTimer);
      cancelAnimationFrame(raf);
      cancelAnimationFrame(warmFrame);
      for(const canvas of layers.values()) canvas.width=canvas.height=1;
    },
  };
};
