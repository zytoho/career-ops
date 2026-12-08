# 本地运行 mcp-jobs 旁路（详细步骤）

分两段：先单独跑通 mcp-jobs，再接进 career-ops 扫描。按 macOS 写。mcp-jobs 默认在 `/Applications` 里找 Google Chrome。

## 0. 环境

Node、pnpm、Google Chrome。career-ops 的 `package.json` 要求 Node `^22.13.0` 或 `>=23.4.0`，只写 `node -v` 看到 22.0 还不够。人在国内网络里操作，不要开海外代理。

```bash
node -v
npm i -g pnpm
```

## 1. 安装 mcp-jobs（放在 career-ops 目录外）

```bash
cd ~/code
git clone --branch fix/mcp-search-stability https://github.com/mergedao/mcp-jobs.git
cd mcp-jobs
pnpm install --frozen-lockfile
pnpm build
pnpm exec playwright install chromium
ls dist/mcp.js
```

`dist/mcp.js` 存在才算构建完成。

## 2. 统一环境变量（建议写进 ~/.zshrc）

```bash
export MCP_JOBS_DIR=$HOME/code/mcp-jobs
export MCP_JOBS_PROFILE_DIR=$HOME/.mcp-jobs/profile
```

必须显式设置 `MCP_JOBS_PROFILE_DIR`。桥接脚本只在这个变量未设置（或为空）时才用 `$MCP_JOBS_DIR/profile`；mcp-jobs 登录默认用 `~/.mcp-jobs/profile`。两个目录不一致，搜索就看不到登录态。

Chrome 不在 `/Applications` 时设置 `MCP_JOBS_CHROME_PATH`，指到本机 `Google Chrome` 可执行文件。

写进 `~/.zshrc` 之后执行 `source ~/.zshrc`，或新开一个终端。

## 3. 扫码登录（每个平台一次，Cookie 过期后重做）

桥接脚本不调用登录。登录用 MCP Inspector 自己完成：

```bash
npx @modelcontextprotocol/inspector node $MCP_JOBS_DIR/dist/mcp.js
```

1. 在 Inspector 页面的 Environment Variables 填 `MCP_JOBS_PROFILE_DIR`（同第 2 步），点 Connect。
2. Tools 标签选 `mcp_platform_login`，platform 填 `zhipin`（猎聘 `liepin`、智联 `zhaopin`、前程无忧 `51job`），Run。
3. mcp-jobs 拉起独立 Chrome（调试端口 9223，可用 `MCP_JOBS_CDP_PORT` 改），打开官方登录页，用手机 App 扫码。检测到登录后返回 `logged_in`。
4. 可再跑 `mcp_profile_status` 确认。该 Chrome 窗口不要关，后面的搜索要连它。

也可以把 mcp-jobs 配进 Cursor 的 MCP 设置（JSON 见 mcp-jobs 自己的 README），让 AI 调 `mcp_platform_login`。仍然不要让它调用投递或打招呼工具。

## 4. 单独测试桥接脚本

career-ops 需要 `npm install`。`node scan.mjs` 通过 `lib/yaml-document.mjs` 加载 `js-yaml`，没有 `node_modules` 会在读 `portals.yml` 时失败。桥接脚本本身不读 career-ops 的依赖，它从 `MCP_JOBS_DIR/node_modules` 加载 MCP SDK。`npm install` 的 postinstall 还会尝试安装 career-ops 自己的 Playwright Chromium（给 PDF 用），这和上面 mcp-jobs 的 `pnpm exec playwright install chromium` 是两次安装。

```bash
cd ~/code
git clone https://github.com/zytoho/career-ops.git
cd career-ops
git checkout cursor/mcp-jobs-bridge-example-6e9a
npm install
MCP_JOBS_DISABLE_PLATFORM_APIS=0 node docs/examples/cn-mcp-jobs/mcp-jobs-bridge.mjs --keyword Java --city 上海
```

`MCP_JOBS_DISABLE_PLATFORM_APIS` 桥接脚本已经会尊重外部值：`mcp-jobs-bridge.mjs` 里是 `process.env.MCP_JOBS_DISABLE_PLATFORM_APIS || '1'`。未设置或空字符串时默认 `1`（纯公开页，不用登录态，结果很少或为空）。设成 `0` 会原样传给 mcp-jobs，不会被改回 `1`。`0` 才通过已登录的 Chrome 走平台接口。`MCP_JOBS_PROFILE_DIR` 同样只在未设置时才落到 `$MCP_JOBS_DIR/profile`。

成功时标准输出是 `{"jobs":[...]}`。各平台状态在标准错误。

## 5. 接入 career-ops 扫描

1. 打开仓库根目录的 `portals.yml`。这个文件已被 gitignore。没有的话从模板复制，模板的实际名字是 `templates/portals.example.yml`：

   ```bash
   cp templates/portals.example.yml portals.yml
   ```

2. 把同目录 [`portals.yml.example`](portals.yml.example) 里的那一条贴到 `tracked_companies:` 下面。改关键词和城市，把 `enabled: false` 改成 `true`，保留 `timeout_ms: 150000`。不要用模板整份覆盖你已经改过的 `portals.yml`。

3. 在同一个已经 export 过第 2 步变量的终端里：

   ```bash
   export MCP_JOBS_DISABLE_PLATFORM_APIS=0
   node scan.mjs
   ```

结果会与其他源一起过滤、去重，写入 `data/pipeline.md`。

## 注意

- 第 5 步尚未在 `scan.mjs` 里端到端验证。首次运行如果报错，请保留终端输出。
- 薪资是原文（如 `10-20k`）。`salary_filter` 不按这个字符串做数字筛选，会放行。
- 只读搜索。不要启用 `mcp_apply_job`、`mcp_prepare_application` 等投递或打招呼工具。扫描频率别太高，避免账号风控。
- Cookie 会过期。过期后回到第 3 步自己扫码，不要让脚本去刷新登录。
- 平台用户协议和《个人信息保护法》由使用者自己承担。评估时若把 JD 和简历发给境外模型，属于个人信息出境。
