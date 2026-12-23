import {readFileSync,writeFileSync,mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {spawnSync} from "node:child_process";
const edge=process.argv[2]??"C:/Program Files/Google/Chrome/Application/chrome.exe";
const folder=mkdtempSync(join(tmpdir(),"the-feed-proof-"));
const file=join(folder,"test.html");
const html=readFileSync(new URL("The-Feed.html",import.meta.url),"utf8");
const probe=() => {
const find=(s)=>document.querySelector(s);
const named=(label)=>[...document.querySelectorAll("#view button, #simulate, #load-update")].find(b=>b.textContent===label);
const assert=(ok,msg)=>{if(!ok)throw new Error(msg);};
try {
 assert(document.querySelectorAll(".row").length>8,"snapshot list");
 named("科研").click();assert(document.querySelectorAll(".row").length>0,"research exists");
 assert([...document.querySelectorAll(".row .label")].every(e=>e.textContent==="科研"),"research filter");
 find(".title").click();const title=find("h1").textContent;assert(!!find("article .excerpt"),"reader detail");
 named("收藏").click();assert(named("已收藏").getAttribute("aria-pressed")==="true","save toggle");
 named("模拟收到更新").click();assert(find("h1").textContent===title,"staging does not replace reader");
 named("加载更新").click();assert(find("h1").textContent===title,"applying does not replace reader");
 find('[data-mode="saved"]').click();assert(find(".title").textContent===title,"saved list");
 find('[data-mode="latest"]').click();named("全部").click();
 assert(find(".title").textContent.includes("模拟收到"),"update in latest");
 find('[data-mode="discover"]').click();
 const seen=new Set();
 for(let i=0;i<8;i++){assert(!!find(".counter"),"batch progress");const title=find("h1").textContent;assert(!seen.has(title),"batch no repeated captions");seen.add(title);(named("下一条")??named("读完这组")).click();}
 assert(find("h1").textContent==="这一组读完了","finite end");
 assert(!!named("打开下一组"),"manual next batch");
 assert(document.documentElement.scrollWidth<=innerWidth,"small viewport no sideways overflow");
 document.body.dataset.browserProof="passed";
} catch(error) {document.body.dataset.browserProof=String(error);}
};
writeFileSync(file,html.replace("</body>","<script>("+probe.toString()+")()</script></body>"));
const result=spawnSync(edge,["--headless=new","--no-first-run","--disable-background-networking","--disable-extensions","--disable-gpu","--window-size=390,840","--user-data-dir="+join(folder,"profile"),"--dump-dom",pathToFileURL(file).href],{encoding:"utf8",timeout:30000,maxBuffer:5e6,windowsHide:true});
const proof=result.stdout?.match(/data-browser-proof="([^"]+)"/)?.[1];
if(proof!=="passed")throw new Error("Browser proof: "+(proof??result.error??result.stderr?.slice(0,1400)??result.status));
console.log("Browser verified: category, reader detail, saving, non-disruptive update, finite batch, viewport.");
