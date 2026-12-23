(function () {
const categories={tech:"工程",open:"开源",research:"科研",blog:"随笔",finance:"金融",market:"商业",general:"世界"};
function canonical(raw){
 try {const u=new URL(raw); if(!["https:","http:"].includes(u.protocol)||u.username||u.password)return null;
 u.hash="";for(const k of [...u.searchParams.keys()])if(/^utm_/i.test(k)||["fbclid","gclid"].includes(k))u.searchParams.delete(k);
 u.searchParams.sort();return u.href;}catch{return null;}
}
function groupCards(cards){
 const map=new Map();
 for(const c of cards){const url=canonical(c.source_url);const body=String(c.content??"").trim();if(!url||!body)continue;
 const date=Date.parse(c.published_at);const category=Object.hasOwn(categories,c.category)?c.category:"general";
 if(!map.has(url))map.set(url,{url,title:String(c.highlight||body.slice(0,56)),source:String(c.source_name||new URL(url).hostname),category,date:Number.isFinite(date)?date:0,excerpts:[]});
 const a=map.get(url);if(Number.isFinite(date)&&date>a.date)a.date=date;
 if(!a.excerpts.includes(body))a.excerpts.push(body);
 }return [...map.values()];
}
function latest(rows,category="all"){return rows.filter(x=>category==="all"||x.category===category).sort((a,b)=>b.date-a.date||a.url.localeCompare(b.url));}
function nextBatch(rows,seen,rng=Math.random,limit=8){
 const groups=new Map();for(const x of rows){if(seen.has(x.url))continue;if(!groups.has(x.category))groups.set(x.category,[]);groups.get(x.category).push(x);}
 for(const arr of groups.values())for(let i=arr.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[arr[i],arr[j]]=[arr[j],arr[i]];}
 const out=[];let previous=null;while(out.length<limit){const available=[...groups.keys()].filter(k=>groups.get(k).length);if(!available.length)break;const other=available.filter(k=>k!==previous);const eligible=other.length?other:available;previous=eligible[Math.floor(rng()*eligible.length)];out.push(groups.get(previous).pop());}
 return out;
}
function stageUpdate(rows,incoming,activeUrl){const known=new Set(rows.map(x=>x.url));return {additions:incoming.filter(x=>!known.has(x.url)&&(known.add(x.url),true)),activeUrl};}
const api={categories,groupCards,latest,nextBatch,stageUpdate};if(typeof module==="object")module.exports=api;else globalThis.FeedCore=api;
})();
