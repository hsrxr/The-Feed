import {readFileSync,writeFileSync} from "node:fs";
const read=(name)=>readFileSync(new URL(name,import.meta.url),"utf8");
const {cards,generated_at}=JSON.parse(read("../client/public/data/feed_items.json"));
const embedded=JSON.stringify({cards:cards.map(({highlight,content,source_name,source_url,category,published_at})=>({highlight,content,source_name,source_url,category,published_at})),generated_at}).replaceAll("<","\\u003c");
const html=read("template.html").replace("<!--STYLE-->",()=>"<style>"+read("reader.css")+"</style>").replace("<!--SCRIPT-->",()=>'<script id="snapshot" type="application/json">'+embedded+"</script><script>"+["feed-core.cjs","mesh.js","stream.js","reader.js"].map(read).join("\n")+"</script>");
const output = new URL("The-Feed.html", import.meta.url);
if (process.argv.includes("--check")) {
  if (readFileSync(output, "utf8") !== html) {
    throw new Error("The-Feed.html is stale. Run node prototype/build.mjs and commit the result.");
  }
  console.log("The-Feed.html matches the reader sources and snapshot.");
} else {
  writeFileSync(output, html);
}
