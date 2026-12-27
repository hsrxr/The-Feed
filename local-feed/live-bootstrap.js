// The live edition keeps private features out of the standalone reading snapshot.
window.theFeedLive = function createLiveReader({
  view, element: el, button, render, receive, resetFilters, openMode, listRow,
}) {
  const $ = id => document.getElementById(id);
  const refresh = $("simulate");
  const summary = document.querySelector(".proof span");
  const feedback = el("div", "feedback");
  const logout = button("退出登录", signOut, "text-button");
  const dayFormat = new Intl.DateTimeFormat("sv-SE", {
    year:"numeric", month:"2-digit", day:"2-digit", timeZone:"Asia/Shanghai",
  });
  const clock = new Intl.DateTimeFormat("zh-CN", {
    month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit", hour12:false,
    timeZone:"Asia/Shanghai",
  });
  const today = () => dayFormat.format(new Date());
  const time = raw => Number.isFinite(Date.parse(raw)) ? clock.format(new Date(raw)) : "暂无时间";
  const minor = value => el("div", "meta", value);
  const textButton = (text, fn) => button(text, fn, "text-button");
  const section = (name, action) => {
    const head = el("div", "section-head");
    head.append(el("h2", "", name));
    if (action) head.append(action);
    return head;
  };
  const details = (title, cls="panel") => {
    const box = el("details", cls);
    box.append(el("summary", "", title));
    return box;
  };
  const link = (title, url) => {
    const a = el("a", "", title);
    try {
      const parsed = new URL(url);
      if (!["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password) throw Error();
      a.href = parsed.href;
      a.rel = "noopener noreferrer";
      a.target = "_blank";
      return a;
    } catch { return el("span", "", title); }
  };
  const field = (placeholder, value="", max=240, type="text") => {
    const node = el("input");
    node.type = type;
    node.maxLength = max;
    node.placeholder = placeholder;
    node.setAttribute("aria-label", placeholder);
    node.value = value;
    return node;
  };
  const choose = (name, choices) => {
    const select = el("select");
    select.setAttribute("aria-label", name);
    for (const [key, label] of Object.entries(choices)) {
      const opt = el("option", "", label);
      opt.value = key;
      select.append(opt);
    }
    return select;
  };
  function form(text, submit) {
    const node = el("form", "edit-form");
    const save = el("button", "action", text);
    save.type = "submit";
    node.onsubmit = async e => {
      e.preventDefault();
      if (save.disabled) return;
      save.disabled = true;
      try { await submit(); } finally { save.disabled = false; }
    };
    node.append(save);
    return node;
  }

  let data = null, sourceId = "", manage = false, search = "";
  let request = 0, busy = false, timer;
  function message(text, error=false) {
    feedback.classList.toggle("error", error);
    feedback.textContent = text;
    feedback.hidden = !text;
  }

  async function call(endpoint, body) {
    const options = {signal: AbortSignal.timeout(20000), cache:"no-store"};
    if (body) Object.assign(options, {
      method:"POST", headers:{"Content-Type":"application/json","X-Feed":"1"},
      body:JSON.stringify(body),
    });
    const response = await fetch(endpoint, options);
    if (response.status === 401 || response.redirected) {
      location.replace("/login");
      throw Error("请重新登录");
    }
    const payload = await response.json();
    if (!response.ok) throw Error(payload.error || "请求失败，请重试。");
    return { payload, offline:response.headers.get("X-Feed-Offline")==="1" };
  }
  async function signOut() {
    try { await call("/logout", {}); location.replace("/login"); }
    catch { message("退出失败，请检查网络后重试。", true); }
  }
  function consume({payload,offline}, manual) {
    if (!Array.isArray(payload.cards)) throw Error("读取失败，请重试。");
    data = payload;
    logout.hidden = !payload.authenticated;
    const bad = (data.sources || []).filter(s => s.error);
    summary.textContent = (offline ? "离线缓存" : bad.length ? "部分来源未同步" :
      payload.hosted ? "私人阅读台" : payload.authenticated ? "私人服务器" : "本地服务器") +
      " · 近期 " + data.cards.length + " 条" + (bad.length ? " · " + bad.length+" 个异常" : "");
    $("issue").textContent = data.generated_at ? "同步于 "+time(data.generated_at) : "等待首次采集";
    receive(data, manual);
    clearTimeout(timer);
    if (data.refreshing && !offline) {
      summary.textContent = "同步中 · 近期 "+data.cards.length+" 条";
      timer=setTimeout(load,4500);
    }
  }
  // Do not replace a draft when switching from another app on the phone.
  function composing() {
    return Boolean(view.querySelector("input[type=search]:focus,details[open]") ||
      document.activeElement?.closest?.("#view form") ||
      [...view.querySelectorAll("form[data-dirty]")].some(f=>!f.closest("[hidden],details:not([open])")));
  }
  async function load() {
    if (busy || document.hidden || composing()) return;
    const seq = ++request;
    try {
      const result = await call("/api/feed");
      if (request === seq && !composing()) consume(result, false);
    } catch {
      if (request !== seq) return;
      summary.textContent = data ? "连接中断 · 保留已加载内容" : "连接失败 · 点右侧重试";
      if (!data) {
        document.body.dataset.screen="empty";
        view.replaceChildren(el("p", "subtle", "无法加载信息流，请检查网络后重试。"));
      }
    }
  }
  async function write(body, note="") {
    if (busy || !data) return false;
    busy = true;
    request++;
    refresh.disabled = true;
    try {
      const result = await call("/api/action",body);
      consume(result,true);
      message(note);
      if (["refresh","github","subscribe","toggle"].includes(body.action)) {
        clearTimeout(timer);
        timer = setTimeout(load, 4500);
      }
      return true;
    } catch (error) {
      message(error instanceof TypeError || error.name === "TimeoutError"
        ? "未能确认保存，请联网后刷新检查。" : error.message, true);
      feedback.scrollIntoView({block:"nearest"});
      return false;
    } finally { busy=false; refresh.disabled=false; }
  }

  function taskForm(task={}) {
    const title = field("要做的事",task.title);
    const project = field("项目（选填）",task.project,100);
    const day = field("计划日期", task.day || today(), 10, "date");
    title.required = day.required = true;
    const editor = form(task.id ? "保存" : "加入计划", () => write({
      action:"task", id:task.id, title:title.value.trim(), project:project.value.trim(),
      day:day.value, done:Boolean(task.done),
    }, "计划已保存"));
    const pair = el("div","edit-pair");
    pair.append(project,day);
    editor.prepend(title,pair);
    if (task.id) editor.append(textButton("删除这项计划", () => {
      if (confirm("确定删除这项计划？")) write({action:"delete_task",id:task.id},"已删除计划");
    }));
    return editor;
  }
  function taskRow(task) {
    const row = el("div","task-row");
    const head = el("div","task-main");
    const label = el("label","task-label");
    const check = el("input");
    check.type = "checkbox";
    check.checked = task.done;
    check.onchange = async () => {
      check.disabled=true;
      const ok = await write({action:"task",id:task.id,title:task.title,project:task.project,
        day:task.day,done:check.checked});
      if (!ok) { check.checked=task.done; check.disabled=false; }
    };
    const caption = el("span");
    caption.append(el("span","task-name",task.title));
    const when = !task.done && task.day < today() ? task.day+" 顺延" : task.day !== today() ? task.day : "";
    const meta = [task.project,when].filter(Boolean).join(" · ");
    if (meta) caption.append(minor(meta));
    label.append(check,caption);
    const editor = taskForm(task);
    editor.hidden = true;
    const edit = textButton("编辑", () => {
      editor.hidden = !editor.hidden;
      edit.textContent = editor.hidden ? "编辑" : "收起";
      if (!editor.hidden) editor.querySelector("input").focus();
      else delete editor.dataset.dirty;
    });
    head.append(label,edit);
    row.append(head,editor);
    return row;
  }
  function drawTasks() {
    const tasks = data.tasks || [];
    const day = today();
    const due = tasks.filter(t => !t.done && t.day <= day);
    const future = tasks.filter(t => !t.done && t.day > day);
    const finished = tasks.filter(t => t.done);
    const editor = taskForm();
    editor.hidden = true;
    const add = textButton("＋ 记一件事", () => {
      editor.hidden = !editor.hidden;
      add.textContent = editor.hidden ? "＋ 记一件事" : "收起";
      if (!editor.hidden) editor.querySelector("input").focus();
      else delete editor.dataset.dirty;
    });
    view.append(section("今天想做",add),editor);
    if (!due.length) view.append(el("p","soft-copy",finished.some(t=>t.day===day)
      ? "今天的计划做完了。" : "今天还没有安排。"));
    for (const task of due) view.append(taskRow(task));
    for (const [name,rows] of [["未来计划",future],["已经完成",finished]]) {
      if (!rows.length) continue;
      const list = details(name+" · "+rows.length,"fold");
      for (const task of rows) list.append(taskRow(task));
      view.append(list);
    }
    const projects = new Map();
    for (const task of tasks.filter(t=>t.project)) {
      const stats = projects.get(task.project) || {done:0,total:0};
      stats.total++;
      if (task.done) stats.done++;
      projects.set(task.project,stats);
    }
    if (projects.size) {
      const list = details("项目进度 · "+projects.size,"fold");
      for (const [name,count] of projects) {
        const row = el("div","project-progress");
        const meter = el("progress");
        meter.max=count.total;
        meter.value=count.done;
        meter.setAttribute("aria-label",name);
        row.append(el("span","",name),meter,el("span","meta",count.done+" / "+count.total));
        list.append(row);
      }
      view.append(list);
    }
  }

  function drawPr(pr) {
    const item = el("article","pr-entry");
    const stage = ({merged:"已合并",closed:"已关闭"})[pr.state] ||
      ({approved:"已获批准",changes_requested:"请求修改",commented:"有审阅意见"})[pr.review] || "进行中";
    const checks = pr.checks || [];
    const events = pr.events || [];
    const header = el("div","line-meta");
    header.append(el("span","tag",stage),minor(time(pr.updated_at)));
    item.append(header,el("h3","",pr.title),link(pr.repo+" #"+pr.number+" ↗",pr.url));
    const activity = events.find(e=>!e.bot && e.author!==data.github_user && e.body) || events[0];
    if (activity) {
      const excerpt = el("div","pr-quote");
      excerpt.append(minor(activity.author+(activity.bot?" · 自动":"")+" · "+time(activity.created_at)),
        el("p","",activity.body || activity.state || activity.kind));
      item.append(excerpt);
    }
    const green = new Set(["success","neutral","skipped"]);
    const other = checks.filter(c=>!green.has(c.status));
    const alert = other.some(c=>["failure","error","action_required","timed_out"].includes(c.status));
    const checkTitle = !checks.length ? "未收到检查结果" : other.length
      ? other.length+" 项待确认" : checks.length+" 项已通过或跳过";
    const detail = details("CI · "+checkTitle+"　讨论 "+events.length,"fold"+(alert?" requires":""));
    detail.append(minor("提交 "+String(pr.head_sha||"").slice(0,10)));
    for (const check of checks) {
      const row=el("div","line-meta");
      row.append(link(check.name,check.url),el("span","meta",check.status));
      detail.append(row);
    }
    for (const ev of events) {
      const box=el("div","event");
      box.append(link(ev.author+(ev.bot?" · 自动":"")+" ↗",ev.url),
        minor([time(ev.created_at),ev.state || ev.kind].filter(Boolean).join(" · ")),
        el("p","",ev.body));
      detail.append(box);
    }
    item.append(detail);
    return item;
  }
  function drawPrs() {
    const login = field("GitHub 用户名",data.github_user,39);
    login.autocapitalize="none";
    login.spellcheck=false;
    const editor = form("保存账号",()=>write({action:"github",login:login.value.trim()},"已保存，等待同步。"));
    editor.prepend(login);
    editor.hidden=Boolean(data.github_user);
    const account=textButton(data.github_user?"@"+data.github_user:"公开活动",()=>{
      editor.hidden=!editor.hidden;
      if (!editor.hidden) login.focus();
    });
    view.append(section("我的 PR",account),editor);
    if (!data.github_user) {
      view.append(minor("填入用户名后，查看自己发起的公开 PR、评审和检查结果。"));
      return;
    }
    const state=data.pr_status || {};
    if (state.error) view.append(el("p","problem","同步异常 · "+state.error));
    else if (state.fetched_at) view.append(minor("最近检查 "+time(state.fetched_at)));
    const prs = data.prs || [];
    if (!prs.length) view.append(el("p","soft-copy",state.fetched_at?"暂无可显示的 PR。":"正在等待同步。"));
    const archived=prs.filter(p=>p.state!=="open");
    for (const pr of prs.filter(p=>p.state==="open")) view.append(drawPr(pr));
    if (archived.length) {
      const list=details("近期已合并或关闭 · "+archived.length,"fold");
      for (const pr of archived) list.append(drawPr(pr));
      view.append(list);
    }
  }

  function subscribeForm() {
    const kind = choose("来源类型", {
      xml:"博客 RSS / Atom", x:data.x_ready?"X · 公开原创（API 计费）":"X · 保存关注名单", repo:"GitHub 仓库 · 版本", issues:"GitHub 仓库 · 议题",
      person:"GitHub 个人", org:"GitHub 组织",
    });
    const category=choose("栏目",FeedCore.categories);
    const url=field("https://…/feed.xml","",1024);
    url.autocapitalize="none";
    url.spellcheck=false;
    const name=field("显示名称","",80);
    const note=field("为什么关注（选填）","",160);
    const fields=el("div","edit-pair");
    fields.append(kind,category);
    const profiles=el("div","line-meta");
    profiles.hidden=true;
    const suggested=(data.x_suggestions||[]).filter(p=>!data.subscriptions.some(s=>s.url===p.url));
    for (const person of suggested) {
      profiles.append(textButton(person.name,()=>{
        name.value=person.name;
        url.value=person.url;
        editor.dataset.dirty="1";
        note.focus();
      }));
    }
    kind.onchange=()=>{
      profiles.hidden=kind.value!=="x" || !suggested.length;
      const isProfile=["person","org","x"].includes(kind.value);
      category.value=kind.value==="xml"?"blog":isProfile?"people":"open";
      url.placeholder=kind.value==="x"?"@用户名或 X 个人主页":kind.value==="xml"?"https://…/feed.xml":isProfile?"GitHub 用户或组织名":"owner/repo";
      url.setAttribute("aria-label",url.placeholder);
    };
    category.value="blog";
    url.required=name.required=true;
    const editor=form("添加关注",()=>write({action:"subscribe",kind:kind.value,name:name.value.trim(),
      url:url.value.trim(),category:category.value,note:note.value.trim()},kind.value==="x" && !data.x_ready?"已保存到名单。X 自动取帖尚未启用。":"已添加，等待首次采集。"));
    editor.prepend(fields,profiles,url,name,note);
    return editor;
  }
  // Keep the archive page (including the current query) when opening a story.
  // A late response must never replace a different author's page.
  let archive=null;
  const totalLabel=n=>Number(n).toLocaleString("zh-CN");
  const isBlog=s=>s.enabled && Number.isInteger(s.archive_count);
  function archiveHome() {
    archive={};
    render();
    window.scrollTo(0,0);
  }
  async function openArchive(id,filters={}) {
    const args={id,q:"",year:"",kind:"",order:"new",page:1,...filters};
    const state=archive={args};
    render();
    window.scrollTo(0,0);
    try {
      state.result=(await call("/api/archive?"+new URLSearchParams(args))).payload;
    } catch {
      state.error="未能读取归档，请检查网络。";
    }
    if(archive===state) render();
  }
  async function readArchive(a,story,hint) {
    hint.textContent="正在读取公开正文…";
    try {
      const params=new URLSearchParams({id:a.sourceId,read:a.url});
      const {payload}=await call("/api/archive?"+params);
      if(!story.isConnected) return;
      if(!payload.text) throw Error();
      story.querySelectorAll(".excerpt").forEach(node=>node.remove());
      hint.before(el("div","excerpt archived-body",payload.text));
      hint.textContent="纯文本阅读 · 图片、公式和原始排版请见原文。";
    } catch {
      hint.textContent="暂时无法读取正文，可以打开原文。";
    }
  }
  function drawArchive() {
    const {args,result,error}=archive;
    const blogs=data.subscriptions.filter(isBlog);
    const back=()=>{
      archive=null;
      render();
      window.scrollTo(0,0);
    };
    const sub=blogs.find(s=>s.id===args?.id);
    if(!sub) {
      view.append(section("博客归档",textButton(manage?"管理关注":"关注动态",back)));
      const list=el("div","archive-authors");
      for(const s of blogs) {
        const entry=button("",()=>openArchive(s.id),"archive-author");
        entry.append(el("span","",s.name),el("span","meta",totalLabel(s.archive_count)+" 条"));
        list.append(entry);
      }
      if(!blogs.length) list.append(minor("暂无已启用的博客。"));
      view.append(list);
      return;
    }
    view.append(section(sub.name,textButton("全部博客",archiveHome)));
    if(!result) {
      const status=minor(error||"正在读取归档…");
      status.setAttribute("role","status");
      view.append(status);
      if(error) view.append(textButton("重新加载",()=>openArchive(sub.id,args)));
      return;
    }
    const {kinds,years,cards,total,count,page,pages}=result;
    const tools=el("div","archive-tools");
    const searchForm=el("form","archive-search");
    const query=field("搜索这位作者的文章标题",args.q,120,"search");
    const submit=el("button","text-button","搜索");
    submit.type="submit";
    const apply=changes=>openArchive(sub.id,{...args,q:query.value.trim(),page:1,...changes});
    searchForm.append(query,submit);
    searchForm.onsubmit=e=>{e.preventDefault();apply({});};
    query.onsearch=()=>{if(args.q && !query.value && archive?.args===args) apply({});};
    const selectors=el("div","archive-selects");
    const addChoice=(key,name,options)=>{
      const select=el("select");
      select.setAttribute("aria-label",name);
      for(const [value,label] of options) select.add(new Option(label,value));
      select.value=args[key];
      select.onchange=()=>apply(key==="kind"?{kind:select.value,year:""}:{[key]:select.value});
      const wrapper=el("div","archive-select");
      wrapper.append(select);
      selectors.append(wrapper);
    };
    if(Object.keys(kinds).length>1)
      addChoice("kind","内容类型",[["","全部类型"],...Object.keys(kinds).sort((a,b)=>Number(b==="文章")-Number(a==="文章")).map(k=>[k,k+" · "+totalLabel(kinds[k])])]);
    if(Object.keys(years).length)
      addChoice("year","年份",[["","全部年份"],...Object.keys(years).sort().reverse().filter(y=>y!=="none").map(y=>[y,y+" 年"]),
        ...(years.none?[["none","未标日期"]]:[])]);
    addChoice("order","排序",[["new","从新到旧"],["old","从旧到新"]]);
    tools.append(searchForm,selectors);
    const status=el("div","archive-status");
    const filtered=args.q || args.kind || args.year;
    status.append(minor(filtered?"找到 "+totalLabel(total)+" 条 · 共 "+totalLabel(count)+" 条":"共收录 "+totalLabel(count)+" 条"));
    if(filtered) status.append(textButton("清除筛选",()=>openArchive(sub.id)));
    else if(kinds["文章"] && kinds["文章"]<count)
      status.append(textButton("只看文章",()=>apply({kind:"文章",year:""})));
    view.append(tools,status);
    for(const card of cards) {
      const a=FeedCore.groupCards([card])[0];
      if(!a) continue;
      a.archive={type:card.archive_type||"文章",date:(card.published_at||"").slice(0,10),readable:card.readable};
      view.append(listRow(a));
    }
    if(!total) view.append(el("p","subtle",filtered?"没有匹配的文章，试试其他关键词或年份。":"暂未收到文章。"));
    if(pages>1) {
      const pager=el("div","archive-pages");
      pager.append(button("上一页",()=>apply({page:page-1}),"text-button",page===1),
        minor(page+" / "+pages),button("下一页",()=>apply({page:page+1}),"text-button",page===pages));
      view.append(pager);
    }
  }
  function sourceRow(s,state) {
    const item=el("div","source-entry");
    const row=el("div","task-main");
    const manual=s.kind==="x"&&!data.x_ready;
    const title=manual?link(s.name,s.url):button(s.name,()=>{
      if(isBlog(s)) return openArchive(s.id);
      sourceId=s.id;
      manage=false;
      resetFilters();
      render();
      window.scrollTo(0,0);
    },"source-title",!s.enabled);
    const on=el("input");
    on.type="checkbox";
    on.checked=s.enabled;
    on.setAttribute("role","switch");
    on.setAttribute("aria-label","订阅 "+s.name);
    on.onchange=async()=>{
      const y=window.scrollY;
      on.disabled=true;
      if (await write({action:"toggle",id:s.id,enabled:on.checked},on.checked?"已启用":"已暂停")) {
        window.scrollTo(0,y);
      } else {
        on.disabled=false;
        on.checked=s.enabled;
      }
    };
    if(manual) row.append(title,minor("X 名单"));
    else row.append(title,on);
    const label=FeedCore.categories[s.category] || s.category;
    const syncInfo=manual?"仅保存账号 · 未启用 X API":!s.enabled?"已暂停":!state?"等待首次采集":state.error?"同步失败":
      time(state.fetched_at)+(isBlog(s)?"":" · "+state.article_count+" 条");
    const info=details(label+" · "+(isBlog(s)?"归档 "+totalLabel(s.archive_count)+" 条 · ":"")+syncInfo,"fold"+(s.enabled&&state?.error?" requires":""));
    if (state?.error) info.append(el("div","problem",state.error));
    info.append(link(s.url,s.url));
    const note=field("为什么关注",s.note,160);
    const noteForm=form("保存备注",()=>write({action:"toggle",id:s.id,enabled:s.enabled,note:note.value.trim()},
      "已保存关注理由"));
    noteForm.prepend(note);
    if (s.custom) noteForm.append(textButton("取消关注",()=>{
      if (confirm("取消关注「"+s.name+"」？")) write({action:"unsubscribe",id:s.id},"已取消关注");
    }));
    info.append(noteForm);
    item.append(row);
    if (s.note) item.append(minor(s.note));
    item.append(info);
    return item;
  }
  function drawManagement() {
    view.append(section("管理关注",textButton("返回文章",()=>{manage=false;render();})));
    const add=details("＋ 添加博客、项目、个人或组织");
    add.append(subscribeForm());
    view.append(add);
    const active=(data.subscriptions||[]).filter(s=>s.enabled && (s.kind!=="x"||data.x_ready));
    const states=new Map((data.sources||[]).map(s=>[s.key,s]));
    const sources=[...(data.subscriptions||[])].sort((a,b)=>
      Number(b.custom)-Number(a.custom) || a.name.localeCompare(b.name,"zh-CN"));
    const filter=field("查找关注的来源");
    filter.type="search";
    filter.value=search;
    view.append(filter,minor("已启用 "+active.length+" / "+sources.length+" 个来源 · 展开查看详情与关注理由"));
    const list=el("div","source-list");
    const items=sources.map(s=>{
      const row=sourceRow(s,states.get(s.id));
      list.append(row);
      return row;
    });
    filter.oninput=()=>{
      search=filter.value;
      const needle=search.trim().toLowerCase();
      sources.forEach((s,i)=>items[i].hidden=![s.name,s.note,s.url,FeedCore.categories[s.category]]
        .some(v=>String(v||"").toLowerCase().includes(needle)));
    };
    filter.oninput();
    view.append(list);
  }
  function drawRecent(articles) {
    const all = () => {
      sourceId="";
      resetFilters();
      openMode("latest");
      window.scrollTo(0,0);
    };
    view.append(section("最近更新",textButton("全部关注",all)));
    const picked = new Set();
    for (const entry of FeedCore.latest(articles)) {
      const key = FeedCore.projectKey(entry);
      if (picked.has(key)) continue;
      picked.add(key);
      view.append(listRow(entry));
      if (picked.size===3) break;
    }
    if (!picked.size) view.append(minor("暂无文章。可在「关注」里添加来源，或点上方「同步」。"));
  }
  function draw(mode,articles) {
    if (!data) {
      if (mode==="discover") {
        document.body.dataset.screen="loading";
        const loading=el("div","loading");
        const logo=el("div","wordmark");
        logo.append(el("i","mark"),el("span","","The Feed"));
        const hint=el("p","subtle","正在读取…");
        hint.setAttribute("role","status");
        loading.append(logo,hint);
        view.append(loading);
      } else view.append(el("p","soft-copy","正在读取…"));
      return true;
    }
    if (mode==="today") {
      drawTasks();
      drawPrs();
      drawRecent(articles);
      return true;
    }
    if (mode==="latest") {
      if (archive) { drawArchive(); return true; }
      if (manage) { drawManagement(); return true; }
      const sub=(data.subscriptions||[]).find(s=>s.id===sourceId && s.enabled);
      if (!sub) sourceId="";
      const links=el("div","follow-links");
      if (data.subscriptions?.some(isBlog)) links.append(textButton("博客归档",archiveHome));
      links.append(textButton("管理关注",()=>{
        manage=true;
        search="";
        render();
      }));
      view.append(section(sub?sub.name:"关注动态",links));
      if (sub) view.append(textButton("全部来源",()=>{sourceId="";resetFilters();render();}));
    }
    return false;
  }

  function init() {
    document.documentElement.classList.add("live");
    const home=el("button","","今日");
    home.dataset.mode="today";
    $("modes").prepend(home);
    $("modes").querySelector('[data-mode=latest]').textContent="关注";
    $("modes").querySelector('[data-mode=discover]').textContent="发现";
    document.querySelector(".seal").textContent=dayFormat.format(new Date()).replaceAll("-"," · ");

    document.querySelector(".foot").append(logout);
    logout.hidden=true;
    summary.textContent="正在连接";
    $("load-update").textContent="加载更新";
    $("notice").before(feedback);
    feedback.hidden=true;
    feedback.setAttribute("role","status");
    refresh.textContent="同步";
    refresh.onclick=()=>data?write({action:"refresh"},"已请求采集，稍后刷新。"):load();
    view.addEventListener("input",e=>{
      if (e.target.form) e.target.form.dataset.dirty="1";
    });
    render();
    void load();
    window.addEventListener("online",load);
    document.addEventListener("visibilitychange",load);
    window.addEventListener("pageshow",e=>{if(e.persisted)void load();});
  }
  function appendReadingTask(a) {
    const title=("读完 "+a.title).slice(0,240);
    const exists=()=>data.tasks?.some(t=>t.title===title && !t.done);
    const add=button(exists()?"已在计划中":"加入今日计划",async()=>{
      if (await write({action:"task",title,project:"阅读",day:today(),done:false},"已加入今日计划")) {
        add.textContent="已在计划中";
        add.disabled=true;
      }
    },"action secondary",Boolean(exists()));
    view.append(add);
  }
  return {init,draw,appendReadingTask,readArchive,clearMessage:()=>message(""),
    leavePage(){archive=null;manage=false; message("");},
    filtered(rows){
      return sourceId ? FeedCore.inSource(rows,data.subscriptions.find(s=>s.id===sourceId)) : rows;
    },
  };
};
