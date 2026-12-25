# The Feed 阅读器与单文件演示

双击 [The-Feed.html](The-Feed.html) 即可阅读历史摘编。文件自带数据和样式，无需安装依赖或启动服务器。在「关注」页可模拟收到更新。

- **发现**是首页。上滑看下一篇，下滑回上一篇。电脑上也可用上下方向键或 Page Up、Page Down。点顶部进度条可在组内跳转。
- **关注**按发布时间倒序排列，可切换栏目，同一链接的摘编合并展示。
- **详情**可通过标题打开，正文可单独滚动，返回后保留阅读位置。点「发现」或详情页右上角的书签即可收藏。

「发现」在每个标题上方列出订阅名和原文链接的域名。订阅名缺失或与域名相同时，只显示一次域名。标题下方按可用高度排版摘编，最多展示两段。来源只提供标题时，页面会标明这一点。短文下方有足够空间时会预告下一篇，预告不会标记已读。

「发现」每组最多 8 篇，选取未读文章，尽量交错栏目。同一 GitHub 仓库的版本、议题和 PR 合计每组最多 2 篇。有更多文章时继续上滑即可进入下一组。新内容会参与后续选取，当前组顺序不变。

右上角的圆形按钮可切换深色、浅色、纸张或跟随系统。主题、收藏和已读记录留在当前浏览器。浏览器若限制本地文件的存储，这些记录可能只在当前页面有效。

## 维护

页面结构和样式见 `template.html`、`reader.css`，阅读器逻辑见 `reader.js`、`feed-core.cjs`。滑动翻页和点阵图形分别由 `stream.js`、`mesh.js` 实现。构建脚本读取 [历史快照](../client/public/data/feed_items.json)，只写出 `The-Feed.html`。请随源文件提交重新生成的 HTML。

在仓库根目录运行以下命令。最后一项默认使用 Windows 版 Chrome，可在脚本名后传入浏览器路径。

```sh
node prototype/build.mjs
node prototype/build.mjs --check
node --test prototype/feed-core.test.mjs
node prototype/browser-check.mjs
```
