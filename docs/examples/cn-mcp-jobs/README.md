# mcp-jobs 旁路桥接（路线 B 示例）

本机从安装到扫描的步骤见 [LOCAL-SETUP.md](LOCAL-SETUP.md)。

把本机的 [mcp-jobs](https://github.com/mergedao/mcp-jobs)（分支 `fix/mcp-search-stability`）搜索结果，转成 career-ops `local_parser` 要的 `jobs-json-v1`，从标准输出交给 `scan.mjs`。

这是可选示例，不是内置职位源。没有改 `providers/`、`scan.mjs` 或其它核心代码。`local/` 和 `plugins.local/` 都在 `.gitignore` 里，所以脚本放在本目录，而不是那两个目录。

脚本只调用 `mcp_search_job`。它不调用登录、投递、打招呼或准备类工具。默认设置 `MCP_JOBS_DISABLE_PLATFORM_APIS=1`，走纯公开页模式。你要是在环境里把它改成别的值，那是你自己打开平台 API。

## 依赖

- 本仓库能跑的 Node（22 或更新）。
- 另一份 mcp-jobs 检出，并且已经 `pnpm build`，生成 `dist/mcp.js`。桥接从 `MCP_JOBS_DIR/node_modules` 加载 MCP SDK，所以依赖要装在那份检出里，不要装进 career-ops。

```bash
git clone --branch fix/mcp-search-stability https://github.com/mergedao/mcp-jobs.git
cd mcp-jobs
pnpm install
pnpm build
```

## 自己先跑一遍

在 career-ops 仓库根目录：

```bash
export MCP_JOBS_DIR=/绝对路径/mcp-jobs
node docs/examples/cn-mcp-jobs/mcp-jobs-bridge.mjs --keyword Java --city 上海
```

成功时标准输出是 `{"jobs":[...]}`。某个来源不是 `ok` 时，状态打到标准错误，不混进 JSON。

`MCP_JOBS_PROFILE_DIR` 可选，默认是 `$MCP_JOBS_DIR/profile`。

## 接到自己的 portals.yml

配置文件是数据根下的 `portals.yml`（默认就是仓库根目录那份，已被 gitignore）。没有 `local/portals.yml` 这个约定。`local/` 只用来放你不想提交的私人脚本。

把 [`portals.yml.example`](portals.yml.example) 里的那一条抄进 `tracked_companies:`。字段和 [`docs/local-parser-cookbook.md`](../../local-parser-cookbook.md) 一致：

- `scan_method: local_parser`
- `parser.command: node`（白名单解释器，脚本必须是它的第一个参数）
- `parser.script` 指向本目录的 `mcp-jobs-bridge.mjs`（在仓库根内，`local-parser` 允许）
- `parser.args` 传 `--keyword`、`--city`，需要时再加重复的 `--public-page`
- `parser.format: jobs-json-v1`
- `parser.timeout_ms: 150000`

最后一项不是食谱示例里写出来的，但是 `providers/local-parser.mjs` 会读它，`validate-portals.mjs` 也认。不写的话默认 20 秒，扫描会在 mcp-jobs 返回之前杀掉桥接进程。示例里这条默认 `enabled: false`，确认环境能跑再打开。

扫描时还要让子进程看见 `MCP_JOBS_DIR`（以及你如果用了的 `MCP_JOBS_PROFILE_DIR`）。`scan.mjs` 不会替你读这两个变量的说明；从已经 export 过的 shell 里跑 `node scan.mjs`。

职位 URL 来自 mcp-jobs 的 `jobDetail`，应当已是绝对地址。`careers_url` 只是这条 local parser 的 https 锚点，扫描器用它解析相对链接。示例写成猎聘首页，因为那是目前免登录还能打开详情的站，不是说搜索结果只来自猎聘。

`salary` 是来源页面上的原文（例如 `10-20k`），不是扫描器 `salary_filter` 要的 `{min,max,currency}`。开了薪资过滤时，这种字符串会被当成「没有可用薪资」而放行，不会按数字筛选。

想把脚本放进 gitignore 的 `local/` 也可以：复制过去，把 `parser.script` 改成 `local/mcp-jobs-bridge.mjs`。那样升级仓库时你自己留着这份副本。

## 已知限制（请先读）

在另一台机器上核对过 mcp-jobs 本身：能安装、能启动。免登录公开页模式下，BOSS直聘、智联、前程无忧基本停在验证页；猎聘详情页可以不登录打开。按关键词真正搜到结果，要你在本机自己扫码登录之后的环境。

这个示例**没有**在 `scan.mjs` 里做端到端验证。去重、`data/pipeline.md` 写入、和 20 秒默认超时是否够用，都还没在扫描里跑过。公开页模式被验证页拦住时，来源状态会出现在标准错误里，标准输出可能是空的 `jobs` 数组。

不要为了让验证页通过而去改这个脚本：不要解验证码，不要把招聘网站的 cookie 写进仓库，不要调用 mcp-jobs 的登录或投递工具。

## 安全与合规

- 只读搜索。career-ops 仍然不会替你点投递。不要打开 mcp-jobs 的自动打招呼或代投。
- 登录由你自己在本机扫码完成。会话 cookie 会过期，过期后搜索变空或被验证页挡住，是预期情况，不是让脚本去刷新登录。
- 各平台的用户协议你自己承担。绕过验证页、批量采集、再分发职位，可能违反平台条款，也可能碰到《个人信息保护法》。职位里的招聘者姓名、手机号不要收进可分享的报告。
- 评估如果把 JD 和 `cv.md` 发给境外模型，属于个人信息出境。不确定就用国内端点或本机模型。
- `MCP_JOBS_DIR` 指向你自己的检出。不要把它指到不受信任的目录：桥接会从那里加载 SDK 并启动 `dist/mcp.js`。
