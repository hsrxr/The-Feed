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
  const find = selector => document.querySelector(selector);
  const named = label => [...document.querySelectorAll("#view button")]
    .find(b => b.textContent.trim() === label);
  const assert = (ok,msg) => { if (!ok) throw new Error(msg); };
  try {
    assert(find('[data-mode="discover"][aria-pressed="true"]'), "opens in discovery");
    const stream = find("#stream");
    assert(stream?.clientHeight > 0 && find(".counter"), "initial deck");
    assert(getComputedStyle(stream).scrollSnapType.includes("mandatory"), "native paging");
    const captions = [...stream.querySelectorAll(".slide h1")].slice(0,8).map(h=>h.textContent);
    assert(new Set(captions).size===8, "eight distinct stories");
    assert(!named("下一条") && !named("下一篇"), "no paging button");
    assert(document.documentElement.scrollWidth<=innerWidth, "deck fits phone width");

    find('[data-mode="latest"]').click();
    assert(document.querySelectorAll(".row").length>8, "snapshot list");
    named("科研").click();
    assert(document.querySelectorAll(".row").length>0, "research exists");
    assert([...document.querySelectorAll(".row .label")].every(e=>e.textContent==="科研"), "research filter");
    find(".title").click();
    const title = find("#view .article h1").textContent;
    assert(find("#view .article .excerpt"), "reader detail");
    find(".controls .save").click();
    assert(find('.controls .save[aria-pressed="true"]'), "save toggle");
    find("#simulate").click();
    assert(find("#view .article h1").textContent===title, "staging keeps article open");
    find("#load-update").click();
    assert(find("#view .article h1").textContent===title, "applying keeps article open");
    find(".controls .back").click();
    find('[data-mode="saved"]').click();
    assert(find(".title").textContent===title, "saved list");
    find('[data-mode="latest"]').click();
    named("全部").click();
    assert(find(".title").textContent.includes("模拟收到"), "update in latest");
    find('[data-mode="discover"]').click();
    assert(find("#stream .slide h1").textContent===captions[0], "deck preserved");
    assert(document.documentElement.scrollWidth<=innerWidth, "no sideways overflow");
    document.body.dataset.browserProof="passed";
  } catch(error) {document.body.dataset.browserProof=String(error);}
};
writeFileSync(file,html.replace("</body>","<script>("+probe.toString()+")()</script></body>"));
const result=spawnSync(edge,["--headless=new","--no-first-run","--disable-background-networking","--disable-extensions","--disable-gpu","--window-size=390,840","--user-data-dir="+join(folder,"profile"),"--dump-dom",pathToFileURL(file).href],{encoding:"utf8",timeout:30000,maxBuffer:5e6,windowsHide:true});
const proof=result.stdout?.match(/data-browser-proof="([^"]+)"/)?.[1];
if(proof!=="passed")throw new Error("Browser proof: "+(proof??result.error??result.stderr?.slice(0,1400)??result.status));
console.log("Browser verified: discovery, category, detail, saving, staged updates and viewport.");
