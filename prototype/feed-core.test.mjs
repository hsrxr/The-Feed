import test from "node:test";
import assert from "node:assert/strict";
import engine from "./feed-core.cjs";
const { groupCards, latest, nextBatch, stageUpdate, makeQueue, previewCopy } = engine;
const card=(id, category="tech", published_at="2026-12-01", source_url="https://example.com/"+id)=>({id,category,published_at,source_url,source_name:"Test",highlight:id,content:"摘要 "+id});
test("deduplicates canonical links while preserving distinct excerpts; drops unsafe links",()=>{
  const result=groupCards([card("a","tech","2026-12-01","https://example.com/a?utm_source=x"),card("b","tech","2026-12-01","https://example.com/a#x"),card("bad","tech","2026-12-01","javascript:alert(1)")]);
  assert.equal(result.length,1); assert.equal(result[0].excerpts.length,2);
});
test("latest is strict reverse chronology, not recency biased by saved or seen",()=>{
  const rows=groupCards([card("a"),card("b","research","2026-12-03"),card("c","tech","2026-12-02")]);
  assert.deepEqual(latest(rows).map(x=>x.title),["b","c","a"]);
  assert.deepEqual(latest(rows,"tech").map(x=>x.title),["c","a"]);
});
test("one article in Discover remains readable under every source that published it",()=>{
  const cards=groupCards([
    {...card("Paper"),source_id:"news",source_ids:["news","eng"]},
    {...card("Paper"),source_id:"research"},
  ]);
  assert.equal(cards.length,1);
  for(const id of ["news","eng","research"]) {
    const view=engine.inSource(cards,{id,name:"Lab",category:"research"});
    assert.equal(view.length,1);
    assert.equal(view[0].sourceId,id);
    if(id!=="news") assert.equal(view[0].source,"Lab");
  }
  assert.equal(cards[0].sourceId,"news");
  assert.equal(engine.inSource(cards,{id:"unrelated"}).length,0);
});
test("undated archives retain their listing order and never present missing summaries as text",()=>{
  const rows=groupCards(["z","a"].map(k=>({...card(k,"blog",""),content:"原站没有提供摘要。"})));
  assert.deepEqual(latest(rows).map(a=>a.title),["z","a"]);
  assert.equal(previewCopy(rows[0]).body,"");
});

test("source labels preserve the subscription and show the linked site without path or query",()=>{
  assert.deepEqual(engine.sourceInfo("https://blog.cloudflare.com/article?ref=hn#section","  Hacker News Top "),
    {name:"Hacker News Top",host:"blog.cloudflare.com"});
  assert.deepEqual(engine.sourceInfo("https://www.github.com/org/project/issues/2","org/project · Issues"),
    {name:"org/project · Issues",host:"github.com"});
});
test("missing or duplicate labels show one host, including headline-only entries",()=>{
  for(const label of [null,undefined,"  ","Example.com","www.example.com","https://www.example.com/"]) {
    const [row]=groupCards([{...card("Headline","tech",undefined,"https://www.example.com/a"),
      content:"No excerpt provided",source_name:label}]);
    assert.equal(row.source,"example.com");
    assert.deepEqual(engine.sourceInfo(row.url,row.source),{name:"",host:"example.com"});
  }
  const [row]=groupCards([{...card("a"),source_name:" "},{...card("a"),source_name:"Science blog"}]);
  assert.equal(row.source,"Science blog");
});
test("discovery alternates categories, avoids seen and never wraps; default is eight",()=>{
  const rows=groupCards([...Array.from({length:10},(_,i)=>card("a"+i)), ...Array.from({length:10},(_,i)=>card("b"+i,"research"))]);
  const picked=nextBatch(rows,new Set([rows[0].url]),()=>0);
  assert.equal(picked.length,8); assert.ok(!picked.some(x=>x.url===rows[0].url)); assert.ok(picked.every((x,i)=>!i||x.category!==picked[i-1].category));
  assert.deepEqual(nextBatch(rows,new Set(rows.map(x=>x.url))),[]);
});
test("incoming content stages only unique additions without moving active article",()=>{
  const rows=groupCards([card("a")]);
  assert.deepEqual(stageUpdate(rows,groupCards([card("a"),card("b")]),rows[0].url),{ additions:groupCards([card("b")]), activeUrl:rows[0].url });
});

test("discovery caps a project across issues, releases and differently branded sources", () => {
  const rows = groupCards(Array.from({length:24}, (_,i) => ({
    ...card("issue-"+i,"open","2026-10-31","https://github.com/"+(i%2?"Org/Repo/issues/":"org/repo/releases/tag/v")+i),
    source_id:i%2?"issues":"releases",
  })));
  assert.equal(nextBatch(rows,new Set()).length,2);
  const other = groupCards([card("o","open","2026-10-30","https://github.com/org/other/issues/1")]);
  const picked = nextBatch([...rows,...other,...rows],new Set(),()=>0);
  assert.deepEqual(picked.map(engine.projectKey),["repo:org/repo","repo:org/other","repo:org/repo"]);
});

test("small sources get a first turn and non-GitHub feeds cannot fill a batch", () => {
  const rows = groupCards(Array.from({length:50},(_,i) => ({...card("id-"+i),source_id:i<47?"busy":"small-"+i})));
  const picked = nextBatch(rows,new Set(),()=>0);
  assert.equal(picked.length,5);
  assert.ok(picked.slice(1,4).every(x=>x.sourceId.startsWith("small")));
  assert.equal(new Set(picked.map(x=>x.url)).size,5);
});

const stories = n => groupCards(Array.from({ length:n }, (_,i) => card("story-"+i)));
const urls = entries => entries.map(e => e.row.url);
const first = () => 0;

test("swiping past eight keeps the previous group and preloads without marking anything read", () => {
  const rows = stories(19), seen = new Set([rows[0].url]);
  const queue = makeQueue(rows, seen, null, first);
  assert.equal(queue.entries.length, 8);
  const initial = urls(queue.entries);
  queue.prepare(6);
  queue.prepare(7);
  assert.equal(queue.entries.length, 16);
  assert.deepEqual(urls(queue.entries.slice(0,8)), initial);
  assert.deepEqual(queue.entries.slice(7,9).map(e => [e.number,e.offset,e.size]), [[0,7,8],[1,0,8]]);
  assert.deepEqual([...seen], [rows[0].url]);
  queue.prepare(14);
  queue.prepare(17);
  assert.deepEqual(new Set(urls(queue.entries)), new Set(rows.slice(1).map(r => r.url)));
  assert.equal(queue.entries.length, 18);
  assert.equal(queue.entries.at(-1).size, 2);
});

test("a refresh affects future groups only and respects both reserved and newly read URLs", () => {
  const rows = stories(10), seen = new Set();
  const queue = makeQueue(rows, seen, null, first);
  const before = queue.snapshotAt(4);
  const [incoming] = groupCards([card("incoming")]);
  seen.add(rows[8].url);
  queue.update([incoming, ...rows, incoming]);
  assert.deepEqual(queue.snapshotAt(4), before);
  queue.prepare(7);
  assert.deepEqual(urls(queue.entries.slice(0,8)), before.groups[0]);
  assert.deepEqual(urls(queue.entries.slice(8)), [incoming.url, rows[9].url]);
  assert.equal(queue.entries[4].row.url, before.current);
});

test("restoring by URL survives reordered input, even for an already-read current article", () => {
  const rows = stories(24);
  const queue = makeQueue(rows, new Set(), null, first);
  queue.prepare(6);
  queue.prepare(14);
  const snapshot = queue.snapshotAt(10);
  const restored = makeQueue([...rows].reverse(), new Set([snapshot.current]), snapshot, first);
  assert.equal(restored.position, 10);
  assert.deepEqual(restored.snapshotAt(restored.position), snapshot);
  const partial = makeQueue(rows, new Set(), {
    current:rows[2].url,
    groups:[[rows[0].url, rows[0].url, "https://example.com/removed"], [rows[0].url, rows[2].url]]
  }, first);
  assert.equal(partial.entries[partial.position].row.url, rows[2].url);
  assert.equal(new Set(urls(partial.entries)).size, partial.entries.length);
  assert.ok(!urls(partial.entries).includes("https://example.com/removed"));
});

test("empty and exhausted queues stay empty until fresh articles arrive, short groups never wrap", () => {
  const rows = stories(2), seen = new Set(rows.map(r => r.url));
  for (const pool of [[], rows]) {
    const queue = makeQueue(pool, seen, null, first);
    assert.deepEqual(queue.entries, []);
    assert.equal(queue.snapshotAt(0), null);
    queue.update(stories(3));
    queue.prepare(0);
    queue.prepare(0);
    assert.equal(queue.entries.length, 1);
    assert.equal(queue.entries[0].size, 1);
    assert.equal(queue.entries[0].row.title, "story-2");
  }
});

test("the discovery preview hides repeated titles and feed boilerplate without changing the detail", () => {
  const story = {title:"My paper",excerpts:["My paper arXiv:2501.12345 Announce Type: new Abstract: A **new** [model](https://example.org)."]};
  const original = story.excerpts[0];
  assert.deepEqual(previewCopy(story), {title:"My paper",body:"A new model."});
  assert.equal(story.excerpts[0], original);
  for (const text of ["Title", "No excerpt provided", "来自测试的公开目录，仅收录标题"]) {
    assert.equal(previewCopy({title:"Title",excerpts:[text]}).body,"");
  }
  assert.deepEqual(previewCopy({title:"Title Dec 20, 2026 · 7 min read",excerpts:["Title Dec 20, 2026 · 7 min read Short summary."]}),
    {title:"Title", body:"Short summary."});
});

test("clipped directory headlines split on dates or a repeated heading", () => {
  assert.deepEqual(previewCopy({sourceId:"metr",title:"New evals November 1, 2026 The…",
    excerpts:["New evals November 1, 2026 The authors report initial results. Read more"]}),
    {title:"New evals",body:"The authors report initial results."});
  assert.deepEqual(previewCopy({title:"开放源代码技术论坛 开放源代码技术论坛…",
    excerpts:["开放源代码技术论坛 开放源代码技术论坛 将在本周举行。"]}),
    {title:"开放源代码技术论坛",body:"将在本周举行。"});
  assert.deepEqual(previewCopy({title:"New recipes for inference serv…",
    excerpts:["New recipes for inference servers Dec 20, 2026 · 7 min read Learn how to schedule a batch."]}),
    {title:"New recipes for inference servers",body:"Learn how to schedule a batch."});
});

test("Discover uses spare space for another excerpt without changing list density", () => {
  const row={title:"Make something people want",excerpts:[
    "No excerpt provided", "Make something people want. 第一段内容。", "第一段内容。",
    "来自测试的公开目录，仅收录标题。", "第二段内容。", "第三段内容。"
  ]};
  assert.equal(previewCopy(row).body,"第一段内容。");
  assert.equal(previewCopy(row,2).body,"第一段内容。\n\n第二段内容。");
  assert.equal(row.excerpts.length,6);
});

test("a clipped directory heading never hides a real synopsis", () => {
  const title="第十届机器学习学术论坛";
  const text="来自各地的研究者将分享这一年在具身学习、推理优化和机器人感知上的新工作。";
  assert.deepEqual(previewCopy({title:title+" 来自各地…",excerpts:[title+" "+text]}),
    {title,body:text});
  const raw="An engineering update without a separator that still has useful context for readers.";
  assert.ok(previewCopy({title:"An engineering update…",excerpts:[raw]}).body.includes("useful context"));
});
