# The Feed 阅读器与单文件演示

双击 [The-Feed.html](The-Feed.html) 即可阅读历史摘编。文件自带数据和样式，无需安装依赖或启动服务器。页面上的模拟更新仅用于演示。

- **最新**按发布时间倒序排列，可切换栏目，同一链接的摘编合并展示。
- **随便刷**每组最多 8 篇，跳过已读文章，尽量交错栏目。同一 GitHub 仓库的版本、议题和 PR 合计每组最多 2 篇。读完一组后手动打开下一组。
- **详情**支持收藏和访问原始出处。收到新内容时，当前文章保持打开。

收藏和已读记录留在当前浏览器。浏览器若限制本地文件的存储，这些记录可能只在当前页面有效。

## 维护

修改 `template.html`、`reader.css`、`reader.js` 和 `feed-core.cjs` 这四个源文件。构建脚本读取 [历史快照](../client/public/data/feed_items.json)，只写出 `The-Feed.html`。请随源文件提交重新生成的 HTML。

在仓库根目录运行以下命令。最后一项默认使用 Windows 版 Chrome，可在脚本名后传入浏览器路径。

```sh
node prototype/build.mjs
node prototype/build.mjs --check
node --test prototype/feed-core.test.mjs
node prototype/browser-check.mjs
```
