(function () {
const categories={tech:"工程",open:"开源",research:"科研",blog:"随笔",finance:"金融",market:"商业",general:"世界",nearby:"附近",people:"同行"};
function canonical(raw){
 try {const u=new URL(raw); if(!["https:","http:"].includes(u.protocol)||u.username||u.password)return null;
 u.hash="";for(const k of [...u.searchParams.keys()])if(/^utm_/i.test(k)||["fbclid","gclid"].includes(k))u.searchParams.delete(k);
 u.searchParams.sort();return u.href;}catch{return null;}
}
// The subscription label and the website it links to may be different.
// Keep subdomains, never expose query strings or paths in the byline.
function sourceInfo(url,rawName) {
 const hostname=new URL(url).hostname;
 const host=hostname.replace(/^www\./i,"") || hostname;
 const name=String(rawName??"").trim();
 const normalized=name.toLowerCase().replace(/^https?:\/\//,"").replace(/^www\./,"").replace(/\/$/,"");
 return {host,name:normalized===host ? "" : name};
}
function groupCards(cards){
 const map=new Map();
 for(const c of cards){const url=canonical(c.source_url);const body=String(c.content??"").trim();if(!url||!body)continue;
 const date=Date.parse(c.published_at);const category=Object.hasOwn(categories,c.category)?c.category:"general";
 const {host,name}=sourceInfo(url,c.source_name);
 if(!map.has(url))map.set(url,{url,sourceId:c.source_id||"",title:String(c.highlight||body.slice(0,56)),source:name||host,category,date:Number.isFinite(date)?date:0,excerpts:[]});
 const a=map.get(url);if(Number.isFinite(date)&&date>a.date)a.date=date;
 if(a.source===host && name) a.source=name;
 for(const id of [c.source_id,...(Array.isArray(c.source_ids)?c.source_ids:[])]) {
   if(!id || typeof id!=="string" || id===a.sourceId) continue;
   a.otherSources??=[];
   if(!a.otherSources.includes(id)) a.otherSources.push(id);
 }
 if(!a.excerpts.includes(body))a.excerpts.push(body);
 }return [...map.values()];
}
function inSource(rows,subscription) {
 if(!subscription) return rows;
 const {id,category,name}=subscription;
 return rows.filter(a=>a.sourceId===id||a.otherSources?.includes(id)).map(a=>
   a.sourceId===id?a:{...a,sourceId:id,source:name,category});
}
// Preserve the publisher's order for undated archives and same-day entries.
function latest(rows,category="all"){return rows.filter(x=>category==="all"||x.category===category).sort((a,b)=>b.date-a.date);}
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
const titleOnly = text=>/^(No excerpt provided|原站没有提供摘要。?$|来自.{1,140}的公开目录，仅收录标题)/i.test(text);
// Keep the source intact for the detail page. These edits only shorten the preview.
function excerptCopy(row, excerpt) {
 const raw = String(excerpt || "").trim();
 let title=row.title.replace(/\s*约 \d+ (?:秒|分钟)完.*$/,"").trim() || row.title;
 let body=raw;
 // Directory parsers sometimes derive a clipped heading from an entire list row.
 // Split only known separators, or an exact title that occurs twice at the start.
 const prefix=title.replace(/(?:…|\.\.\.)$/,"").trimEnd();
 if(prefix && raw.startsWith(prefix)) {
  const dated=raw.slice(0,350).match(/^(.{3,220}?)\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?) \d{1,2}, 20\d\d(\s*·\s*\d+ min read)?(?:\s+|$)/);
  const repeated=raw.slice(0,460).match(/^(.{6,220}?)\s+\1/u);
  if(dated && (dated[2] || row.sourceId==="metr")) {
   title=dated[1].trim();
   body=raw.slice(dated[0].length);
  } else if(row.sourceId==="claude-dev" && / \d+ minutes?$/.test(raw)) {
   title=raw.replace(/ \d+ minutes?$/,"");
   if(row.date) title=title.replace(/^[A-Z][a-z]{2} \d{1,2}, 20\d\d\s+/,"");
   body="";
  } else if(repeated) {
   title=repeated[1];
   body=raw.slice(repeated[0].length).trim();
   if(/^（[^）]{1,200}）/.test(body)) body=body.replace(/^（[^）]+）\s*/,"");
  } else if(raw.startsWith(title)) {
   body=raw.slice(title.length).trim().replace(/^(?:[.。:：]|[-–—])\s+/u,"");
  } else {
   // A directory may join the title and a Chinese synopsis with one space.
   const sentence=raw.slice(0,110).match(/^(.{10,84}?[。？！])\s+/u) ||
      raw.slice(0,110).match(/^(.{8,70}?\p{Script=Han}{3})\s+(?=\p{Script=Han}{3})/u);
   if(sentence) {
    title=sentence[1];
    body=raw.slice(sentence[0].length);
   } else if(raw.length<=prefix.length+32) {
    title=raw;
    body="";
   } else body="…"+raw.slice(prefix.length).trim();
  }
 } else {
  title=title.replace(/\s+[A-Z][a-z]{2} \d{1,2}, 20\d\d\s+·\s+\d+ min read.*$/,"") || title;
 }
 if (titleOnly(body)) body="";
 body=body.replace(/\s+Read more\s*$/i,"").replace(/^arXiv:\S+\s+Announce Type: .*?Abstract:\s*/i,"")
   .replace(/^(?:[A-Z][a-z]{2} \d{1,2}, 20\d\d\s+·\s+)?\d+ min read\s+/,"")
   .replace(/^### Type of Change .*?### Problem Statement\s*/i,"")
   .replace(/^### (?:Describe the bug|Summary|Problem Statement)\s+/i,"")
   .replace(/\s+Comments URL: https?:\/\/news\.ycombinator\.com\/.+$/,"")
   .replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g,"$1").replace(/[\x60*#]{1,3}/g,"")
   .replace(/\s+/g," ").trim();
 return {title,body};
}

// Some feeds send a headline-only entry and another excerpt for the same URL.
// Keep the compact list preview, but let Discover show a second distinct passage.
function previewCopy(row, limit=1) {
 const first=excerptCopy(row,row.excerpts[0]);
 const paragraphs=first.body ? [first.body] : [];
 for(let i=1;i<row.excerpts.length && paragraphs.length<limit;i++) {
  const {body}=excerptCopy(row,row.excerpts[i]);
  if(body && body!==first.title && !paragraphs.includes(body)) paragraphs.push(body);
 }
 return {title:first.title,body:paragraphs.join("\n\n")};
}

// The queue is independent of rendering. New arrivals become candidates for the
// next group, and preloading a neighbour never records it as read.
function makeQueue(rows, seen, snapshot, rng=Math.random) {
 const groups=[], entries=[], reserved=new Set();
 let pool=rows;
 function append(group) {
  if (!group.length) return;
  const number=groups.length;
  groups.push(group);
  group.forEach((row,offset)=>{
   reserved.add(row.url);
   entries.push({row,number,offset,size:group.length});
  });
 }
 const byUrl=new Map(pool.map(item=>[item.url,item]));
 if (Array.isArray(snapshot?.groups)) {
  for (const links of snapshot.groups.slice(0,3)) {
   if (!Array.isArray(links)) continue;
   const clean = [...new Set(links)].slice(0,8).filter(url=>!reserved.has(url) && byUrl.has(url));
   append(clean.map(url=>byUrl.get(url)));
  }
 }
 let position=Math.max(0,entries.findIndex(e=>e.row.url===snapshot?.current));
 function extend() {
  const excluded=new Set([...seen,...reserved]);
  // Start with a readable excerpt when possible. A directory entry can wait.
  const group=nextBatch(pool,excluded,rng);
  if(!entries.length && group.length) {
   const good=group.findIndex(row=>previewCopy(row).body.length>=50 && row.title.length<=80);
   if(good>0) group.unshift(...group.splice(good,1));
  } else if (entries.length && group.length>1 && projectKey(group[0])===projectKey(entries.at(-1).row)) {
   const different=group.findIndex(row=>projectKey(row)!==projectKey(entries.at(-1).row));
   if(different>0) group.unshift(...group.splice(different,1));
  }
  append(group);
 }
 function prepare(i) {
  if(!entries.length || i>=entries.length-2) extend();
 }
 function snapshotAt(i) {
  const current=entries[i];
  if (!current) return null;
  const start=Math.max(0,current.number-1);
  return {current:current.row.url,groups:groups.slice(start,start+3).map(g=>g.map(row=>row.url))};
 }
 prepare(position);
 return {entries,position,prepare,snapshotAt,update(rows){pool=rows;}};
}

const api={canonical,sourceInfo,titleOnly,previewCopy,makeQueue,categories,groupCards,inSource,latest,projectKey,nextBatch,stageUpdate};if(typeof module==="object")module.exports=api;else globalThis.FeedCore=api;
})();
