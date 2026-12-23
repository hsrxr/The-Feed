# The Feed 本地服务

从仓库根目录使用 Python 3.11 或更新版本运行。采集器与 HTTP 服务只用标准库。

```sh
python -B local-feed/feed.py serve --interval 1800
```

在浏览器打开 [本机阅读器](http://127.0.0.1:8765/)。这个命令会在后台先抓取一次，之后每 30 分钟同步。首次打开如果列表为空，等待终端打印同步结果，再点「检查更新」。浏览器的「检查更新」向本地服务请求最新数据，不会触发外部抓取。

## 运行方式

| 目的 | 命令 |
| --- | --- |
| 抓取一次后退出 | `python -B local-feed/feed.py ingest` |
| 只同步指定来源 | `python -B local-feed/feed.py ingest --source openai --source claude` |
| 阅读已入库的内容，关闭自动抓取 | `python -B local-feed/feed.py serve --interval 0` |
| 使用不同的端口和数据库 | `python -B local-feed/feed.py serve --port 8766 --db local-feed/data/test.sqlite3 --interval 1800` |

`--host`、`--port`、`--db`、`--interval` 分别覆盖 `FEED_HOST`、`FEED_PORT`、`FEED_DB`、`FEED_INTERVAL`。未配置时依次使用 `127.0.0.1`、`8765`、`local-feed/data/feed.sqlite3`、`0`。同步间隔以秒为单位，启用时至少 300 秒。退出进程后定时同步随之停止。

## 数据和接口

- [ingest.py](ingest.py) 中的 `SOURCES` 定义四个来源。OpenAI News 和 Claude Blog 用 RSS，vLLM-Omni 的 Issues 和 Releases 分别用 GitHub API 和 Atom。Issues 跳过拉取请求，匿名请求可能受限。如有需要，在运行服务的环境里提供只读的 `FEED_GITHUB_TOKEN`。服务不会读取根目录的 `.env`。
- SQLite 按规范化的链接去重，保留标题、最多 900 字符的摘编、原始链接和时间等字段。单个来源失败时会保留旧数据，并在 `sync_state` 记录错误。每个来源的 `article_count` 是本次收到的条数，可能包含重复链接。
- [webapp.py](webapp.py) 从 [共享阅读器](../prototype/) 组装首页。资源在启动时载入，修改后需重启。[`/healthz`](http://127.0.0.1:8765/healthz) 检查服务响应，[`/api/feed`](http://127.0.0.1:8765/api/feed) 返回最新 500 篇以内的文章与各源同步结果。
- 浏览器在同一站点保存收藏和已读链接。收藏列表依赖当前文章列表，较早的收藏可能暂时不显示。备份 SQLite 时请使用 SQLite 的在线备份功能，或先停止服务再复制数据库。浏览器记录需要另行保留。

## 离线阅读和访问范围

首次联网访问后，支持 Service Worker 的浏览器可缓存页面和最近一次成功读取的信息流。缓存不含外部原文。可在本机回环地址或可信 HTTPS 站点验证离线重载。普通局域网 HTTP 不适合验证手机安装和离线功能。

服务没有账号或访问控制。默认仅在本机监听。若要远程访问，需另外配置访问控制、HTTPS 和数据持久化，并在目标设备实测。

## 测试

```sh
python -B -m unittest discover -s local-feed -v
node local-feed/smoke-browser.mjs
```

单元测试使用临时数据库和本地样本。浏览器测试需要 Node.js 22.4+、Chrome 和有数据的 SQLite 库。默认在回环端口 18865 临时启动服务，不执行采集，随后停止该进程并验证断网重载。也可传入已经运行的服务地址，在独立 Chrome 会话内模拟断网，不停止现有服务。

```sh
node local-feed/smoke-browser.mjs http://127.0.0.1:8765/
```

如需指定 Chrome 程序路径，将它作为服务地址之后的第二个参数传入。

## Docker 部署

从仓库根目录构建，保留同目录的 `Dockerfile.dockerignore`，让构建上下文只包含服务和阅读器需要的文件。

```sh
docker build -f local-feed/Dockerfile -t the-feed-local .
docker run --rm --name the-feed -p 127.0.0.1:8765:8765 -v the-feed-data:/data the-feed-local
```

容器内使用非特权用户，每 30 分钟同步，数据库写入 `/data/feed.sqlite3`。命名卷与宿主机开发目录中的数据库相互独立。如果本机服务已占用端口 8765，可把映射改为 `127.0.0.1:8766:8765`，然后访问 [端口 8766](http://127.0.0.1:8766/)。
