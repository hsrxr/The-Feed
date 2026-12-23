import test from "node:test";
import assert from "node:assert/strict";
import engine from "./feed-core.cjs";
const { groupCards, latest, nextBatch, stageUpdate } = engine;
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
