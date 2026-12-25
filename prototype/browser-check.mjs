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
    for(const slide of stream.querySelectorAll(".slide")) {
      const box=slide.getBoundingClientRect();
      const heading=slide.querySelector("h1").getBoundingClientRect();
      const host=slide.querySelector(".byline .source-host");
      assert(host?.textContent.trim() && host.offsetHeight>0 &&
        host.getBoundingClientRect().bottom<=heading.top,"website precedes every heading");
      assert(heading.top-box.top < box.height*.2, "article begins near the top");
      assert(slide.querySelector(".more").getBoundingClientRect().bottom<=box.bottom, "article action fits");
      const art=slide.querySelector(".art")?.getBoundingClientRect();
      if(art?.height) assert(art.height<=54 && art.top>heading.bottom, "art only appears in the footer");
    }

    const theme = () => document.documentElement.dataset.theme;
    assert(theme()==="dark", "default dark theme");
    stream.scrollTop=stream.clientHeight;
    const position=stream.scrollTop;
    assert(position>0, "test theme away from first slide");
    find(".stream-top .appearance-button").click();
    const dialog=find("dialog#appearance");
    assert(dialog?.open, "open appearance");
    for (const choice of ["light","system","paper"]) {
      const option=dialog.querySelector('[data-choice="'+choice+'"]');
      option.click();
      const effective=choice==="system" ? (matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light") : choice;
      assert(dialog.open && option.getAttribute("aria-pressed")==="true" && theme()===effective, "preview "+choice);
    }
    dialog.querySelector(".close-theme").click();
    assert(!dialog.open && theme()==="paper" && localStorage.getItem("the-feed-theme-v1")==="paper", "paper theme saved");
    assert(find('[data-mode="discover"][aria-pressed="true"]') && find("#stream")===stream &&
      stream.scrollTop===position && stream.querySelectorAll(".slide h1")[1].textContent===captions[1], "theme preserves reading position");

    find('[data-mode="latest"]').click();
    assert(find(".brand .appearance-button") && theme()==="paper", "theme on list");
    assert(document.querySelectorAll(".row").length>8, "snapshot list");
    named("科研").click();
    assert(document.querySelectorAll(".row").length>0, "research exists");
    assert([...document.querySelectorAll(".row .label")].every(e=>e.textContent==="科研"), "research filter");
    find(".title").click();
    const title = find("#view .article h1").textContent;
    assert(find("#view .article .excerpt"), "reader detail");
    assert(find(".controls .appearance-button") && theme()==="paper", "theme on detail");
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
console.log("Browser verified: discovery, themes, category, detail, saving, staged updates and viewport.");
