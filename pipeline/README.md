# 旧版 Personal Feed · React 阅读器与 LLM 管道

旧版保留全屏翻页、按停留和收藏调整本地权重、杂志式卡片，以及通过模型提炼中文摘编的实现。日常使用的 [The Feed 本地服务](../README.md) 独立运行。这里的源配置、浏览器偏好和模型处理不会自动应用到 SQLite 版。

## 查看已有卡片

从仓库根目录执行以下命令，按 Vite 在终端输出的地址打开页面。通常使用端口 3000。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

[React 首页](../client/src/pages/Home.tsx) 从 `/data/feed_items.json` 加载数据。[偏好记录](../client/src/hooks/usePreferences.ts) 和 [队列生成](../client/src/lib/feed-engine.ts) 共同控制排序和重复展示。阅读历史快照无需调用模型。`pnpm check` 执行 TypeScript 检查，`pnpm build` 构建旧版前端及静态资源服务器。

## 生成卡片

1. 在独立的 Python 虚拟环境中运行 `python -m pip install -r pipeline/requirements.txt`。
2. 编辑 [config/sources.yaml](config/sources.yaml) 中的订阅源、抓取窗口及每轮卡片上限。`extract_mode` 支持观点提炼、研究摘要和新闻摘编，分别对应 `insights`、`summary`、`news`。
3. 在环境变量或本机根目录的 `.env` 中配置 `LLM_API_KEY`，按需提供 `LLM_BASE_URL` 与 `LLM_MODEL`。密钥留在本机。运行 `python pipeline/src/main.py` 会将文章内容发往配置的模型服务，可能产生费用。
4. [抓取器](src/fetcher.py) 读取订阅内容，[处理器](src/llm_processor.py) 生成中文卡片，[主程序](src/main.py) 合并历史记录，按卡片 ID 去重并保留最多 500 张，写入 [feed_items.json](../client/public/data/feed_items.json)。
5. 如需更新单文件演示，运行 `node prototype/build.mjs`，核对 JSON 和 HTML 两份变更后一起保存。

**注意**　`python pipeline/src/seed_data.py` 会用演示数据覆盖当前 JSON。仅预览页面时直接使用仓库中的数据即可。当前仓库没有自动提交卡片的定时工作流。

[早期界面构思](../ideas.md) 记录了杂志式视觉设计的选择。
