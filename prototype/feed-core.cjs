(function () {
const categories={tech:"工程",open:"开源",research:"科研",blog:"随笔",finance:"金融",market:"商业",general:"世界",nearby:"附近",people:"同行"};
function canonical(raw){
 try {const u=new URL(raw); if(!["https:","http:"].includes(u.protocol)||u.username||u.password)return null;
 u.hash="";for(const k of [...u.searchParams.keys()])if(/^utm_/i.test(k)||["fbclid","gclid"].includes(k))u.searchParams.delete(k);
 u.searchParams.sort();return u.href;}catch{return null;}
}
function groupCards(cards){
 const map=new Map();
 for(const c of cards){const url=canonical(c.source_url);const body=String(c.content??"").trim();if(!url||!body)continue;
 const date=Date.parse(c.published_at);const category=Object.hasOwn(categories,c.category)?c.category:"general";
 if(!map.has(url))map.set(url,{url,sourceId:c.source_id||"",title:String(c.highlight||body.slice(0,56)),source:String(c.source_name||new URL(url).hostname),category,date:Number.isFinite(date)?date:0,excerpts:[]});
 const a=map.get(url);if(Number.isFinite(date)&&date>a.date)a.date=date;
 if(!a.excerpts.includes(body))a.excerpts.push(body);
 }return [...map.values()];
}
function latest(rows,category="all"){return rows.filter(x=>category==="all"||x.category===category).sort((a,b)=>b.date-a.date||a.url.localeCompare(b.url));}
// Group all GitHub events for a project, including releases, issues and PRs.
// For other sources, use the feed ID. Legacy unlabelled excerpts stay independent.
function projectKey(row) {
 const match = row.url.match(/^https?:\/\/(?:www\.)?github\.com\/([^/?#]+\/[^/?#]+)/i);
 return match ? "repo:" + match[1].toLowerCase() : row.sourceId || row.url;
}

function nextBatch(rows, seen, rng=Math.random, limit=8) {
 const buckets = new Map(), urls = new Set(seen);
 for (const row of rows) {
  if (urls.has(row.url)) continue;
  urls.add(row.url);
  const key = projectKey(row);
  if (!buckets.has(key)) buckets.set(key, {key, category:row.category, rows:[]});
  buckets.get(key).rows.push(row);
 }
 const draw = list => list[Math.floor(rng() * list.length)];
 const result = [], byCategory = new Map();
 // Give every project one turn before allowing a second. No padding with repeats.
 for (let round=0; round<2 && result.length<limit; round++) {
  const remaining = new Set([...buckets.values()].filter(b => b.rows.length));
  while (remaining.size && result.length < limit) {
   const choices = [...remaining];
   const previous = result.at(-1);
   let eligible = choices.filter(b => b.category !== previous?.category);
   if (!eligible.length) eligible = choices.filter(b => b.key !== (previous && projectKey(previous)));
   if (!eligible.length) eligible = choices;
   const counts = eligible.map(b => byCategory.get(b.category) || 0);
   const fewest = Math.min(...counts);
   const bucket = draw(eligible.filter((b,i) => counts[i] === fewest));
   result.push(bucket.rows.splice(Math.floor(rng()*bucket.rows.length),1)[0]);
   byCategory.set(bucket.category, fewest+1);
   remaining.delete(bucket);
  }
 }
 return result;
}
function stageUpdate(rows,incoming,activeUrl){const known=new Set(rows.map(x=>x.url));return {additions:incoming.filter(x=>!known.has(x.url)&&(known.add(x.url),true)),activeUrl};}
const api={categories,groupCards,latest,projectKey,nextBatch,stageUpdate};if(typeof module==="object")module.exports=api;else globalThis.FeedCore=api;
})();
