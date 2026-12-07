# career-ops 适配中国大陆招聘市场：调查与计划

调查日期：2026-12-07。只读代码，没有改业务逻辑，也没有开 Pull Request。

对象：张煜（中国软件工程师）fork 的 [career-ops](https://github.com/career-ops-hq/career-ops)。目标是让它面向国内市场，而不是默认的 LinkedIn / Indeed / Glassdoor 路径。

结论先说：

- 这个仓库**不是**「爬招聘网站的爬虫套件」。扫描层只读**免登录、免验证码**的公开接口或服务端渲染页面。登录墙和验证码是硬停止（`CONTRIBUTING.md`「Source Indexing Policy」规则 6，以及「What we do NOT accept」）。
- **BOSS直聘、拉勾、智联、前程无忧、猎聘在 `providers/` 里都不存在。** 拉勾已被仓库实测拒绝（阿里云滑块，2026-12-02）。2026-12-07 在本环境对另外四家做了未登录探测，结论见第 3.a 节：猎聘和前程无忧的列表不要求登录；智联列表页可以匿名打开，关键词搜索会被腾讯云 EdgeOne 验证挡住；BOSS 直聘在环境校验之前拿不到职位，页面停在「加载中」。
- 国内覆盖的正确起点是**已经接好的公司官网 / 国内 ATS**，不是那五家综合平台。现成的高杠杆适配器是 **飞书招聘**（`providers/feishu-jobs.mjs`，字节及任意 `*.jobs.feishu.cn` 租户）和 **摩卡 MokaHR**（`providers/mokahr.mjs`，一份适配器覆盖很多公司）。腾讯、美团、阿里也已有公开 JSON 适配器。
- 中文评估、中文薪资写法（`25-40K·15薪`）、中文年限/学历句式、CJK 简历 PDF，**已经在仓库里**。缺的是个人配置、更多公司官网，以及综合平台的合规入口（用户粘贴 JD，而不是代登录）。

下文凡是「仓库里没有」的，都标明了，没有把行业传闻写成代码事实。

---

## 1. 架构总览

career-ops 是**本机优先、模型无关、人在回路**的求职工具（`ARCHITECTURE.md`）。没有独立的云后端。AI 编程 CLI（或独立评测脚本）读 `modes/*.md` 提示词，再调用根目录的 Node ESM 脚本。文件是事实来源；SQLite 只是派生索引。

```
portals.yml ──► scan.mjs + providers/     零 token，公开职位
                      │
                      ▼
              data/pipeline.md            待评估收件箱
                      │
cv.md + profile ──► modes/oferta.md       LLM 做 A–H 评估与 1–5 分
                      │
                      ▼
         reports/*.md + PDF + tracker TSV
                      │
                      ▼
         merge-tracker.mjs → data/applications.md
                      │
                      ▼
              人自己打开雇主页面投递（工具不点提交）
```

运行时流程图在 `docs/ARCHITECTURE.md`。组件图在 `ARCHITECTURE.md`。

### 1.1 职位发现 / 抓取

| 部件 | 路径 | 做什么 |
|---|---|---|
| 扫描器 | `scan.mjs` | 读 `portals.yml`，按公司或职位板拉列表，做标题/地点/薪资等过滤，写入 `data/pipeline.md` 和 `data/scan-history.tsv`。扫描本身零 token。 |
| 适配器 | `providers/*.mjs` | 每个文件一个公开来源。本仓库 `providers/` 下有 192 个 `.mjs`，其中 26 个以下划线开头的是共享助手（`_types.js`、`_registry.mjs`、`_http.mjs` 等），约 **166** 个可加载适配器。`_` 开头的文件不会被当成适配器加载。 |
| 注册表 | `providers/_registry.mjs` | `loadProviders()` 按文件名字母序 `import`；`resolveProvider()` 决定一条 `portals.yml` 条目走谁。 |
| 门户配置 | `{数据根}/portals.yml`，样例 `templates/portals.example.yml` | `tracked_companies:` 一家雇主一条；`job_boards:` 一块聚合板一条。两份列表用同一套适配器。 |
| 门户健康 | `verify-portals.mjs`、`audit-portals.mjs` | 板子是否应答、帖子是否属于声明的主体。 |
| 存活检查 | `check-liveness.mjs`、`liveness-api.mjs` | 评估前确认帖子还在。美团详情走 `zhaopin.meituan.com/api/official/job/getJobDetail`（这是美团官网，不是智联）。 |
| 浏览器扫描 | 顶层 `scan-<来源>.mjs` | 没有公开 API、但页面是服务端可见的来源。条件见 `providers/ADDING_A_PROVIDER.md`「Browser-based scanners」。禁止登录、禁止解验证码。 |
| 本地解析器 | `providers/local-parser.mjs` | `portals.yml` 里 `parser.command` + `parser.script`，在本机跑受限制的解释器，把结果变成 `Job[]`。命令必须是白名单解释器或数据根 `local/` 里的脚本。 |
| 插件 | `plugins/`、`plugins.local/`、`plugins.mjs` | 需要密钥或外部服务的集成。核心默认不加载。见 `docs/PLUGINS.md`、`plugins/README.md`。 |

`scan.mjs` 的过滤（都在 `templates/portals.example.yml` 里有注释，实现在 `scan.mjs`）包括：`title_filter`、`location_filter`、`salary_filter`（`buildSalaryFilter`，约 1577 行）、`employment_type_filter`、`visa_filter`、`experience_filter`（年限，可选，默认关）、`content_filter`、黑名单 `data/blacklist.md`。

**没有** `education_filter`，**没有**公司规模字段。`providers/_types.js` 的 `Job` 不含 `companySize` / 学历。

LinkedIn / Indeed / Glassdoor **都不是** `providers/` 里的适配器（全库 `id:` 搜索无 `indeed` / `linkedin` / `glassdoor`）。

- LinkedIn 的入口是邮件粘贴：`docs/LINKEDIN_JOBS.md`、`linkedin-import.mjs`。工具不登录 LinkedIn、不搜索 LinkedIn。评估时还有「一次浏览器尝试」的加载守卫（`AGENTS.md`「LinkedIn JD loading guard」）。
- Glassdoor 记在 `docs/SUPPORTED_JOB_BOARDS.md`「Evaluated, not supported」：参考实现需要 Playwright 加 stealth，技术和伦理上都不收。
- Indeed 在本仓库没有适配器，也没有与 Glassdoor 并列的拒绝记录。不能从代码断言 Indeed 的反爬现状。

### 1.2 今天已经覆盖的国内来源

这些是**公司自己的招聘站或国内 ATS**，不是综合平台。全部免登录，走站点自己的公开 JSON。

| id | 文件 | 读什么 | 仓库里写明的限制 |
|---|---|---|---|
| `tencent` | `providers/tencent.mjs` | `GET https://careers.tencent.com/tencentcareer/api/post/Query`，`language=zh-cn` | 关键词在服务端查；日期解析 `2026年06月23日`；列表里带职责、BG、经验年限文案 |
| `meituan` | `providers/meituan.mjs` | `POST https://zhaopin.meituan.com/api/official/job/getJobList` | **写死社招**：`jobType: [{ code: "3" }]`。空页会重试（注释写明偶发限流）。域名是美团，不是智联 `zhaopin.com` |
| `alibaba` | `providers/alibaba.mjs` | `POST https://talent.alibaba.com/position/search` | 无登录。每次自己造一对 `XSRF-TOKEN` cookie / `x-xsrf-token` 头（双提交 CSRF，不是用户会话）。详情 URL 冷打开会跳回首页，URL 主要当去重键。渠道 `group_official_site`，`language: zh`，路径是 off-campus |
| `feishu-jobs` | `providers/feishu-jobs.mjs` | `POST {origin}/api/v1/search/job/posts` | 字节 `jobs.bytedance.com` 和任意 `*.jobs.feishu.cn`。字节域名对 Windows Chrome UA 回 405，适配器固定发 macOS Chrome UA。列表自带 `description` + `requirement` |
| `mokahr` | `providers/mokahr.mjs` | `POST /api/outer/ats-apply/website/jobs/v2` | 摩卡，国内 HR SaaS。`app.mokahr.com` 响应是 AES-128-CBC（密钥在每次响应的 `necromancer` 字段，IV 写死为三个租户实测相同的值）。`hire-r1.mokahr.com` 是明文。HTML 页有阿里云 WAF，**JSON API 不需要 cookie**（文件头注释，2026-08 对 DeepSeek / 月之暗面 / 智谱实测）。`limit` 上限 50 |
| `tiktok` | `providers/tiktok.mjs` | `POST https://api.lifeattiktok.com/api/v1/public/supplier/search/job/posts` | 字节海外品牌站，不是国内 BOSS。2026-12-05 实测约 3444 条；薪资字段全是 null，适配器不读薪资 |

Web「中国雇主预设」只勾选三家：腾讯、字节、美团（`web/src/lib/employer-preset.mjs` 的 `CHINA_SOURCES`）。阿里被明确排除：详情链接会跳到 `/`，标题对不上（`web/docs/china-employer-preset.md`，2026-10-18）。预设只做标题和地点过滤，不跑评估、不写 pipeline。

`templates/portals.example.yml` 约 1471–1820 行和 2870 行附近有这几家的注释样例（含 DeepSeek 的 Moka 租户 URL）。

**仓库里没有**华为、百度、小米、京东、网易、拼多多、快手、B 站、滴滴、北森、大易的适配器。有没有公开 JSON，必须逐家抓它们自己的 XHR 才能知道。本文不猜测端点。

### 1.3 评分 / 匹配

评分不在一个数值公式里。`modes/_shared.md`「Scoring System」（约 77 行起）定义五个维度，由模型合成一个 1–5 的 Global，**禁止把 A–H 区块平均**：

| 维度 | 含义 |
|---|---|
| Match con CV | 技能、经历、量化成果 |
| North Star | 是否对准 `modes/_profile.md` 里的目标画像 |
| Comp | 相对市场的薪酬 |
| Cultural signals | 文化、稳定性、远程；可被 `config/profile.yml` 的 `culture_screen` 封顶 |
| Red flags | 减分项 |
| Global | 五维的整体判断 |

分数带在 `lib/score-action.mjs`：低于 4.0 建议不投。报告结构 A–H 在 `modes/oferta.md`（H 仅当分数 ≥ 4.5）。合法性（Block G）**不进** 1–5 分。

中文市场规则在 `modes/zh/_shared.md` 和 `modes/zh/oferta.md`：五险一金、年终奖、试用期、竞业、应届/社招、996、税前税后、落户。市场目录在 `modes/_markets.md`（简体 `modes/zh/`，繁体 `modes/zh-TW/`）。

扫描期的「匹配」不是 NLP，是子串关键词：`title_filter`。注释写明 CJK 字符算词边界，所以 `AI` 能命中 `AI工程师`（`templates/portals.example.yml` 标题过滤一节）。没有分词器、没有词向量。可选的 `rank-pipeline.mjs` 才用 LLM 给 pipeline 行打 `rank:`，默认关闭，不参与 `scan.mjs`。

年限：`jd-years.mjs` 能读中文，例如「本科及以上学历，5年以上工作经验」「本科5年以上，硕士3年以上」。测试在 `tests/jd-years-zh.test.mjs`。它服务 `experience_filter`，默认只打标签不丢弃。

### 1.4 简历

| 部件 | 路径 | 事实 |
|---|---|---|
| 权威简历 | `{数据根}/cv.md` | Markdown。生成内容只能来自它和 `config/profile.yml`、`modes/_profile.md` 等用户层文件（`AGENTS.md` Source-of-Truth）。 |
| 画像 | `config/profile.yml`（样例 `config/profile.example.yml`）、`modes/_profile.md` | 身份、目标角色、薪酬、地点、`language.output` / `language.modes_dir`。已有可选 `wechat` 字段。 |
| 摄入 | `modes/intake.md`、`intake.mjs` | 只读 `documents/`（PDF 等），抽出文本后**提议**写回用户层，未经确认不写。`.docx` 和扫描件不解析（模式文件写明要用户自己转换；OCR 未做）。 |
| PDF | `generate-pdf.mjs`、`templates/cv-template.html` | Playwright HTML→PDF。`language.output: zh-CN` 会启用中文排版（`profile.example.yml` 约 120–126 行）。不要改系统模板，用户模板放 `{数据根}/data/templates/`。 |
| LaTeX CJK | `templates/cv-template.cjk.tex`、`build-cv-latex.mjs --template=cjk` | 测试 `tests/cv-latex-cjk.test.mjs`。 |
| 章节别名 | `lib/cv-section-aliases.mjs` | `学历` → `education`，`工作经历` 等有映射。 |
| 照片 | `profile.example.yml` 的 `photo` | 默认空。注释说美英 ATS 惩罚照片，只建议 DACH。国内简历常要照片，这是配置层缺口，不是代码缺口。 |

没有单独的「中文简历解析器」把 PDF 简历变成结构化 JSON 再参与打分。打分读的是 `cv.md` 全文，由模型理解。

### 1.5 申请跟踪

| 文件 | 角色 |
|---|---|
| `data/applications.md` | 权威跟踪表。状态只许 `templates/states.yml` 里的规范值。 |
| `data/pipeline.md` | 扫描收件箱。 |
| `data/scan-history.tsv` | 去重与「见过」记录。 |
| `reports/{NNN}-{公司}-{日期}.md` | 一次评估的全文。编号用 `reserve-report-num.mjs` 领取。 |
| `batch/tracker-additions/*.tsv` | 新行。`merge-tracker.mjs` 并入跟踪表。禁止手改表来新增。 |
| `set-status.mjs` | 改状态的唯一正规写路径。 |
| `tracker.mjs` | `node:sqlite` 派生索引（Node ≥ 22.13，见 `lib/node-floor.mjs`）。文件仍是事实来源（`ARCHITECTURE.md`「Files are canonical」）。 |

批量：`batch/batch-runner.sh`。`--cli` 支持 `claude`、`opencode`、`gemini`、`qwen`、`grok`。只有 claude 并行。`docs/deepseek.md` 写明 batch runner **不支持** DeepSeek Harness（`dsh`）。

伦理线：填表、生成 PDF 可以，**永不代点提交**（`AGENTS.md` Ethical Use，`web/AGENTS.md` 第 3 条）。

### 1.6 LLM

模型不写死。两条路：

1. **交互 / 批处理 CLI。** 人用 Claude Code、Codex、OpenCode、Qwen、Kimi、Grok 等打开仓库，CLI 读 `AGENTS.md` 和 `modes/`。技能入口：`.agents/skills/career-ops/SKILL.md`，以及 `.qwen/`、`.kimi/`。`rank-pipeline.mjs` 的 CLI 列表含 `qwen`。
2. **独立评测脚本**（不依赖交互 CLI）：
   - `gemini-eval.mjs` — Google Gemini，`GEMINI_API_KEY`
   - `ollama-eval.mjs` — 本机 Ollama
   - `openai-eval.mjs` — 任意 OpenAI 兼容端点。文件头点名 DeepSeek、智谱 GLM、MiniMax，以及 Groq、Together、本地 vLLM / LM Studio。环境变量：`OPENAI_API_KEY`、`OPENAI_BASE_URL`、`OPENAI_MODEL`（或 `--url` / `--model` / `--key`）。配套 `openai-tailor.mjs`。
   - `docs/deepseek.md` — DeepSeek Harness 怎么加载本仓库技能。

密钥从数据根 `.env` 读（`openai-eval.mjs` 约 63–68 行，`dotenv` 的 `config({ path: [数据根/.env, cwd/.env] })`）。出站还有 `lib/llm-outbound.mjs` 的 `assertLlmRequestAllowed`。`cv.md` 和 JD 全文会发给所选端点；脚本头写了隐私提醒。

扫描、PDF 渲染、存活检查、年限抽取（ATS JSON）都是零 token。评估才花钱。

`modes/zh/` 已翻译的只有：`_shared.md`、`oferta.md`、`apply.md`、`pipeline.md`、`interview/`。`modes/zh/README.md` 写明 `scan`、`batch`、`pdf`、`tracker` 仍用英文模式文件（指令是命令和路径）。

### 1.7 前端 / 后端

没有传统前后端分离的服务端。

- **核心**：仓库根的 `*.mjs` + `modes/*.md`。数据根由 `path-resolver.mjs` 决定（`CAREER_OPS_ROOT` / `CAREER_OPS_DATA_DIR` / `.career-ops-data`）。
- **Web**：`web/`，Next.js 16（`web/package.json`：`next` 16.4.6，React 19），`npm run ui` → `scripts/ui-server.mjs`，默认 `127.0.0.1:3000`。`web/AGENTS.md`：它是用户文件的视图，编排核心，不重写规则。页面包括 pipeline、explore、portals、cv、apply、analytics（`web/src/app/`）。
- **TUI**：`dashboard/`，Go，可选。

### 1.8 数据、配置、密钥

用户层（更新器不碰）与系统层的边界在 `DATA_CONTRACT.md`、`AGENTS.md`。个人内容进 `cv.md`、`config/profile.yml`、`modes/_profile.md`、`modes/_custom.md`、`portals.yml`、`data/`。

密钥不进仓库：数据根 `.env`、插件的 `requiredEnv`（`plugins/README.md`）。`config/plugins.yml` 不存在时，插件代码不运行。

---

## 2. 扩展性：新职位源怎么接

有三层，干净程度不同。

### 2.1 核心适配器（推荐路径，前提是公开、无登录）

契约在 `providers/_types.js` 和 `providers/ADDING_A_PROVIDER.md`。

放一个 `providers/{name}.mjs`（不以 `_` 开头），默认导出：

```js
export default {
  id: 'unique-id',          // 全局唯一
  detect(entry) { ... },    // 可选。返回 { url } 或 null
  async fetch(entry, ctx) { // 必须。返回 Job[]
    // 只用 ctx.fetchJson / ctx.fetchText / ctx.fetchResponse
    // 禁止裸 fetch，禁止 redirect: 'follow'
  },
};
```

`Job` 至少要 `title`、绝对 `url`（去重键）、`company`、`location`。可选：`description`（仅当列表接口免费带上，或入口显式 `fetchDetails`）、`postedAt`、`salary`（来源有数字才填，禁止推断）、`locations`、`country`、`language`、`employmentType`、`department`、`team`、`requisitionId`、`listingIdentity`、`eligibilityText`、`visaText`。

`detect` 三种形状：URL 主机匹配、显式 `provider: id`、或干脆不写 `detect`（只能靠 `portals.yml` 点名）。注册表顺序：显式 `provider:` > `local-parser` > 各 `detect()` 字母序第一次命中。

必须遵守的护栏（`ADDING_A_PROVIDER.md` 第 2 节）：

- 只读游客可见的公开数据。登录、账号、验证码即停。
- 从 `portals.yml` 拼 URL 时，先做主机白名单，再自己拼 `https://主机` + 固定路径。
- `redirect: 'error'`。
- 用户代理用 `providers/_http.mjs` 的共享常量，不要自造（飞书是例外：必须用 macOS UA，文件里写了原因）。
- 一个适配器只读一个来源。聚合多家板的「元聚合」不收（政策规则 5）。
- 测试：`tests/providers/{name}.test.mjs`，自动发现，不用登记。

`portals.yml` 条目字段：`name`、`careers_url` 或 `api`、可选 `provider`、`keywords`、`max_pages`、条目级 `title_filter`。

### 2.2 浏览器脚本

仅当没有可用 API、页面又是公开 HTML 时，写成顶层 `scan-<来源>.mjs`，不进 `providers/`。三条：独立脚本、只读公开页、不解验证码、不伪造 cookie。拉勾已用这条判过：无头 Chromium 停在滑块上，零职位链接（`docs/SUPPORTED_JOB_BOARDS.md` 拉勾一行）。

### 2.3 插件（密钥 / 登录类的唯一官方出口，但仍不是「代登录爬虫」）

`plugins/<id>/manifest.json` + `index.mjs`。钩子只有：`provider`、`ingest`、`search`、`notify`、`export`。**没有自动提交钩子。** `provider` 钩子的形状与核心 `Provider` 相同，经 `portals.yml` 的 `provider: <id>` 进入 `scan`。网络只能走 `ctx.fetch`，主机必须在 `allowedHosts`。`humanInTheLoop` 必须为 true。

个人实验放 `plugins.local/`（git 忽略，不随上游更新）。这仍然要过同一条伦理线：上游明确不收「登录后读取或解验证码」的 PR。插件层是为 API key 准备的，不是为绕过 WAF 准备的。

### 2.4 本地解析器

`local-parser` 适合「我自己有一份导出」。解释器白名单：`python3`、`python`、`node`、`deno`、`bun`、`sh`、`bash`。不适合拿来跑一个对抗验证码的浏览器。

**因此：五家综合平台没有一条「实现这个接口就能进核心」的干净路。** 接口很干净，资格门槛（公开、无登录、无验证码、职位归到可识别雇主）把它们挡在外面。

---

## 3. 国内适配计划

### 3.a 站点可行性

下面「仓库结论」只来自代码和文档。「仓库外常识」单独标出，**不是本仓库的实测**，落地前要自己复测。

| 站点 | 仓库结论 | 建议接法 | 风险（政策 + 常识） |
|---|---|---|---|
| 飞书招聘 / 字节 | **已接入** `feishu-jobs`。公开 JSON，无登录。字节域对 UA 敏感（405），适配器已处理 | 第一优先。一家公司一条 `careers_url` | 低。仍要限速（适配器已有页间延迟）。不要改 UA 去「更像别的客户端」以外的伪装 |
| 摩卡 Moka | **已接入** `mokahr`。响应加密是站点自己的前端格式，密钥在响应里，不是用户登录 | 第一优先。把目标公司的 `app.mokahr.com/social-recruitment/{org}/{siteId}` 写进 `portals.yml` | 低到中。HTML 页有阿里云 WAF，API 在 2026-08 实测不需要 cookie。IV 若换了，按文件头所说加租户级覆盖，不要去绕 WAF |
| 腾讯招聘 | **已接入** `tencent` | 与飞书并列，作为大厂样板 | 低。公开 Query API |
| 美团 | **已接入** `meituan`，且写死社招 | 社招够用就直接开。校招要新参数，先抓官方页面自己的请求，确认有无公开校招接口 | 低。注意它不是智联。注释写了偶发空页限流 |
| 阿里 | **已接入** `alibaba`，但 Web 预设不用它：详情深链会跳首页 | 扫描列表可用；评估时 JD 正文若列表接口已带上就用列表，不要依赖那个会跳转的详情 URL | 低到中。CSRF 双提交不是登录。详情页不可靠是已知缺陷 |
| TikTok 招聘站 | **已接入** `tiktok`，海外站 | 仅当人投海外字节相关岗位 | 与国内平台无关。薪资字段实测为空 |
| 拉勾 | **已拒绝**。2026-12-02：无 cookie 的 `fetch` 和浏览器 UA 都拿到约 11KB 阿里云 WAF 页；无头 Chromium 停在滑块，零职位链接。`docs/SUPPORTED_JOB_BOARDS.md` | **不要做适配器，不要做浏览器扫描。** 人自己登录后复制 JD，走粘贴评估 | 高。验证码是规则 6 的停止条件。滑块绕过会变成对抗安全产品，本计划不提供做法 |
| BOSS直聘 `zhipin.com` | **无适配器。** 2026-12-07 未登录探测：搜索页 HTML 与无头 Chrome 截图都停在「加载中，请稍候」；`/wapi/zpgeek/search/joblist.json` 返回 HTTP 200、`code: 37`、`message: 您的环境存在异常`，没有职位数组。没有看到「请登录」页 | 不进 `providers/`。合规入口仍是用户粘贴 JD | 这次挡住采集的是环境校验，不是已渲染的登录框。不要解这个校验，不要代登录 |
| 智联 `zhaopin.com` | **无适配器。** 2026-12-07：`/beijing/` 与一次 `/jobs/?order=4&jl=530` 在未登录时返回了含职位标题的 HTML，页头是「登录/注册」，不是登录墙。带 `kw=java` 的搜索以及随后对同一列表的重复请求变成腾讯云 EdgeOne「Security Verification」（勾选框），无职位。`reply-watch.mjs` 的 `alerts@zhaopin.com` 只是邮件夹具 | 列表匿名可读的部分不要做成绕过验证码的采集器。关键词搜索以粘贴为准。不要把美团的 `zhaopin.meituan.com` 当成智联 | 门槛是 EdgeOne 验证，不是登录。验证码是规则 6 的停止条件 |
| 前程无忧 51job | **无适配器。** 2026-12-07：`we.51job.com/pc/search` 的裸 HTTP 只有「需要 JavaScript」空壳。无头 Chrome 未登录渲染出职位卡片（职位名、月薪、区、技能词、公司链接）。页头有登录/注册，没有「请登录后查看」。旧 `search.51job.com/list/...` 第一次响应是空 body 加 `acw_tc` | 浏览器能看见列表，仍不建议写进核心适配器：空壳加阿里云 cookie 第一跳，和「游客 JSON」不是同一类。个人使用以粘贴或已打开的页面为准 | 列表不要求登录。没有为 `acw_tc` 做第二次带 cookie 的请求 |
| 猎聘 `liepin.com` | **无适配器。** 2026-12-07：`/city-beijing/zhaopin/` 的裸 HTTP 就有职位卡片；`/job/{id}.shtml` 详情含工作内容和任职要求，无「请登录」。`/zhaopin/?key=java` 的静态 HTML 没有职位，无头 Chrome 渲染后有（薪资、学历、公司）。页头有登录/注册；「短信验证码」出现在登录框，不挡住已渲染的列表 | 匿名页面能读到列表和部分 JD。猎头帖仍要做 Block G：雇主不可识别就停。不进核心的原因是它是综合/猎头板，不是「必须登录」 | 不需要登录就能看到上述页面。页面上有招聘者称呼，属于个人信息，不要收进索引 |

**最可行的「站点」其实是 ATS，不是综合平台：** 飞书招聘和摩卡已经把「接一个源 = 覆盖一批公司」做完了。下一份工程应该是**把张煜目标公司的租户 URL 配进 `portals.yml`**，以及为**同样公开**的其它官网（若实测有 JSON）各写一个 `providers/{公司}.mjs`。北森、大易在仓库里不存在，是否公开要单独调查，本文不预设能接。

综合平台若将来出现「游客可见、无验证码、职位能归到雇主」的接口，再按 `ADDING_A_PROVIDER.md` 提 source proposal。在那之前，正确产品是：

1. 扫描公司官网 / 飞书 / 摩卡。
2. 综合平台上看到的好职位，由人粘贴正文或 URL（正文优先，因为登录页的 URL 对工具是不可读的）。
3. 评估、改简历、跟踪，全部走现有管道。

### 3.b 中文语言

已经有的，不要重做：

- 市场模式 `modes/zh/`（评分、五险一金、996、年终、竞业、落户）。启用方式：`config/profile.yml` 里

  ```yaml
  language:
    output: zh-CN
    modes_dir: modes/zh
  ```

  `output: zh-CN` 同时打开中文 PDF 排版。`modes/_markets.md`：英文流程规则优先，市场文件叠加上去。
- 薪资文本：`providers/_salary-text.mjs`。`25-40K·15薪` → 年化 375000–600000；`年薪 60-80 万人民币` 按年薪；`月薪` 但没有「N薪」则**不解析**（乘数不在字符串里）。测试 `tests/salary-text-zh.test.mjs`。没有写出币种时货币是 `UNKNOWN`，**不会默认 CNY**。
- 年限与学历句式：`jd-years.mjs`（本科/硕士/大专、优先/必须、试用期年限不当成经验）。
- 简历章节中文标题、CJK LaTeX、PDF 字体栈（`tests/cv-cjk-pdf-font.test.mjs` 要求 Arial Unicode MS 排在思源/冬青/雅黑之前，避免缺字）。
- 短英文关键词与中文连写：`AI工程师` 能被 `AI` 命中。

还缺的（按价值）：

1. **个人层，不是系统层。** 画像、叙事、薪资目标、城市，写进 `modes/_profile.md` 和 `config/profile.yml`。不要改 `modes/_shared.md`（更新会覆盖）。系统中文模式已有，但默认画像是上游作者的 AI 岗位，不是张煜的。
2. **扫描关键词。** `title_filter.positive` 要写成中文职位名（后端、Java、客户端……），外加必要英文。子串匹配没有同义词：「服务端」不会自动等于「后端」。同义词表应放用户的 `portals.yml`，不要写进共享模式。
3. **未翻译的模式。** `pdf`、`cover`、`tracker`、`scan`、`contacto` 的操作说明仍是英文。模型仍应遵守 `language.output` 用中文写给人看的文字（`AGENTS.md` 的注入句）。若发现报告夹杂英文，先查 `output` 是否为 `zh-CN`，再考虑把 `modes/cover.md` 等补一份 `modes/zh/`，这是提示词工作，不是新引擎。
4. **简历解析。** `intake.mjs` 能抽 PDF 文本，不能可靠吃扫描件和 docx。中文简历建议人维护 `cv.md`，摄入只做带来源标注的提议。不要上一个会「补全」经历的解析模型。
5. **没有中文分词或嵌入模型。** 评估匹配靠 LLM 读全文；扫描靠关键词。若要语义召回，现成挂钩是可选的 `rank-pipeline.mjs`（把 CLI 指到 Qwen / Kimi），它只标注、不删行。不要在 `scan.mjs` 里加默认的模型调用（扫描零 token 是设计）。
6. **模型选择。** 不需要改架构。`openai-eval.mjs` 已是 OpenAI 兼容客户端。国内可用端点（仓库头注释已点名 DeepSeek、智谱 GLM、MiniMax；Qwen 兼容模式、Kimi/Moonshot 需自己核对是否仍是 `/v1/chat/completions`，**本文不编造 URL**）：
   - 设 `OPENAI_BASE_URL`、`OPENAI_MODEL`、`OPENAI_API_KEY`。
   - 完全本地：`ollama-eval.mjs`，或把 `--url` 指到本机。
   - 交互：装 Qwen CLI 或 Kimi CLI，仓库已有 `.qwen/`、`.kimi/` 技能入口；或按 `docs/deepseek.md` 用 `dsh`。
   - 批量：`batch-runner.sh --cli qwen` 可以；`dsh` 不行。

### 3.c 登录（手机号 / 短信 / 二维码 / Cookie）

核心和浏览器扫描都禁止：用户会话、真实用户 cookie、验证码、短信验证。见 `ADDING_A_PROVIDER.md`「Public, no-auth sources only」和浏览器三条件，以及 `CONTRIBUTING.md` 不接受的 PR。

因此：

- **不要**做 BOSS / 拉勾 / 智联的扫码登录、短信登录、cookie 罐、设备指纹。
- 阿里那种「自己生成的、无服务端会话的 CSRF 双提交」已经在 `alibaba.mjs` 里，那不是用户登录，不要把它推广成「带上我的浏览器 cookie」。
- 摩卡 HTML 的 `acw_tc` 挑战，现有适配器**故意不碰**，只打不设防的 JSON。保持这样。
- 若人已经在自己的浏览器里登录，正确交接是**复制 JD 正文**（或雇主官网的同一职位链接）。这和 LinkedIn 邮件粘贴是同一模式，工具不接触账号。
- 插件 `requiredEnv` 适合官方、有书面授权的 API key。不适合存放招聘网站的 session cookie。把 cookie 放进 `.env` 再由脚本重放，就是规则 6 禁止的「用户账号后面的内容」。

### 3.d 数据模型 / 评分（国内市场）

| 国内概念 | 现状 | 建议 |
|---|---|---|
| 月薪 × N 薪 | `_salary-text.mjs` 会年化。`salary_filter` 的 `min`/`max` 是**年薪**（`portals.example.yml` 约 330–358 行）。跨币种用 `min_by_currency` | 个人目标写成税前年薪，并在 `compensation.currency` 写 `CNY`。过滤例：`min_by_currency: { CNY: 400000 }`。没有「N薪」的纯月薪字符串今天解析为 null，过滤会放行（缺数据不罚）。要覆盖「25-40K」不带薪数，应改解析器并补测试；在那之前不要把 null 当成 0 |
| 币种 | 不写人民币时是 `UNKNOWN`，和 CNY 门槛对不上就会被币种规则处理（不同已知币种会拒；见 `portals.example.yml` 薪资过滤注释） | 评估报告里让模型在有 `K·N薪` 时标注 CNY，但这是提示词，解析器不会猜 |
| 学历 | 无扫描过滤器。`jd-years.mjs` 只在「学历或年限」句式里调整年限，不按「只要本科」丢职位。`modes/zh/apply.md` 把学历当淘汰题，用简历回答 | 社招场景：在 `modes/_profile.md` 写明最高学历，让评估扣分或标红，而不是扫描期硬丢。硬丢误伤大（很多 JD 写「本科及以上」但是加分） |
| 经验年限 | `experience_filter` + `candidate.years_of_experience` | 打开后默认 `action: label`。中文 JD 已有测试。不要先 `drop` |
| 公司规模 | `Job` 无此字段。文化分可参考 JD 里写明的规模，没有就当 unknown（`modes/_shared.md`：没有证据不要打 3 分） | 若某官网 JSON 有员工数，适配器可放进 `description` 前缀（腾讯已把 BG、类别、经验年限 prepend 进 description）。不要发明规模 |
| 城市 | `location_filter.allow` 子串。美团把多城用 `/` 拼进 `location` | `allow` 写「北京」「上海」「远程」。预设和扫描都不是地理编码，注释写明了 |
| 社招 / 校招 | 美团写死社招 code `3`。阿里样例是 off-campus。飞书 / 摩卡是否分校招取决于租户 URL 和返回字段，本调查没有把每个租户的校招开关读完 | 张煜若只看社招，美团现状正确。要校招就单独立项，先抓官方请求，不要猜 code |
| 五险一金、公积金、落户、996、竞业 | 已在 `modes/zh/_shared.md` 约 122–137 行 | 把个人底线写进 `_profile.md` / `culture_screen`（例如 996 封顶文化分）。系统中文模式已经要求评估时分析这些，不必再改 `_shared.md` |
| 税前 / 税后 | 中文模式：Comp 按税前比市场，同时给人税后估计。`_salary-text.mjs` 对「税后」不解析 | 保持。不要把广告薪资当到手 |
| 照片、微信 | 字段有，国内习惯未写成默认 | 仅在投国内公司的模板里放照片。系统默认无照片是对的（外企 ATS） |
| 画像 | `modes/zh/_shared.md` 的画像表仍是 AI 平台 / Agent / PM 等，来自上游 | **必须改用户的 `_profile.md`**，否则 North Star 分数无意义 |

### 3.e 在中国部署 / 网络 / 模型

架构是本机程序，没有「部署到国内云」这一层。`web/` 默认只绑 `127.0.0.1`。

- **人在国内跑：** 公司官网 API（腾讯、美团、阿里、飞书、摩卡）从国内访问是这些适配器的设计假设（注释里的实测日期多在 2026-07 至 2026-10）。Claude / OpenAI / Gemini 的境外端点可能不可用。评测改走 `openai-eval.mjs` 的国内兼容端点，或 `ollama-eval.mjs`。交互改走能在国内用的 CLI（仓库已接 Qwen、Kimi 技能目录；DeepSeek 见 `docs/deepseek.md`）。密钥只放数据根 `.env`。
- **人在境外跑：** 国内站点可能慢、重置或按地区给验证码。拉勾的验证码实测「来自一个网络」（`#8268`），换网络不一定更好，而且验证码本身就是停止条件。不要为了扫描去挂住宅代理。代理池属于规避，本计划不采用。
- **依赖：** Node 22.13+ 或 23.4+（`node:sqlite`）。Playwright 用于 PDF 和少数浏览器扫描。部分 ATS 需要 npm `undici`（Workday 的 TLS ALPN 问题，`SUPPORTED_JOB_BOARDS.md` Workday 一行）。国内 npm 镜像是环境问题，不是代码问题。
- **更新：** `update-system.mjs` 只更新系统路径。个人 `portals.yml` 和 `cv.md` 不会被上游覆盖。fork 若改了 `providers/` 或 `modes/zh/`，合并上游时要自己重放。用户数据不要放进系统文件。

---

## 4. 分阶段路线（先 MVP）

工作量用改动面表示，不用日历。

### 阶段 0 — 配置，零新抓取（小）

只动用户层。

1. `config/profile.yml`：`language.output: zh-CN`，`language.modes_dir: modes/zh`，城市、`years_of_experience`、`compensation.currency: CNY`、目标年薪、`wechat`（若投国内）。
2. 按 `cv.md` 重写 `modes/_profile.md` 的画像和证明点。事实只来自 `cv.md`。
3. `portals.yml` 启用已有源：腾讯、美团、阿里、字节（`provider: feishu-jobs`）、以及目标公司里用飞书或摩卡的租户。`title_filter.positive` 用中文职位词。`salary_filter.min_by_currency.CNY` 按税前年薪。
4. 用 `node doctor.mjs --json` 看缺什么。评估一条中文 JD，确认报告是中文且引用了五险一金等规则。
5. 模型：交互 CLI 或 `openai-eval.mjs` 指向选定的国内兼容端点。先评 1 条，不要先批量。

验收：一条腾讯或飞书职位从扫描进 `data/pipeline.md`，再出一份中文 `reports/`，跟踪表有一行。全程不登录任何综合平台。

### 阶段 1 — MVP 发现面：飞书 + 摩卡，外加已有大厂（小到中）

**就从这两家「站点」开始，而不是 BOSS 或拉勾。** 原因：适配器已在树里、免登录、一份适配器覆盖多雇主、和上游政策一致、反爬风险低。大厂三家是同一类东西的样板，Web 预设已经演示过腾讯 / 字节 / 美团（`web/docs/china-employer-preset.md`）。

工作：

- 收集目标公司的飞书租户主机和摩卡 `org/siteId`（公开招聘页 URL 即可，适配器会 `detect`）。
- 每家在 `tracked_companies` 一条。关键词不要留空去拉全库，除非真要全库；`keywords` 在这些适配器里是服务端查询。
- 美团保持社招。阿里列表可以扫，评估时核对 JD 正文是否真在列表 payload 里（详情 URL 会跳转，文档已记录）。
- 可选：把雇主预设从三家扩到「用户 `portals.yml` 里的国内公司」。那是 `web/src/lib/employer-preset.mjs` 的产品改动，MVP 不必做，CLI 扫描已经够。

验收：一次 `scan` 能从至少两个雇主族（例如飞书租户 + 摩卡租户）拿到标题匹配的职位，重复扫描不重复进 pipeline（`scan-history.tsv`）。

### 阶段 2 — 更多公司官网，仅当公开 JSON 被实测（每家中等）

对华为、百度、小米、京东、网易等：**先抓浏览器里招聘页自己的 XHR**。若与腾讯/美团同形（HTTPS、无登录、无验证码、列表带标题和稳定 URL），按 `ADDING_A_PROVIDER.md` 加 `providers/{id}.mjs` + 测试 + `portals.example.yml` 注释。

一家一份模块。不要做一个「中国招聘聚合器」去转载五家平台（规则 5，也违反上游对元聚合的拒绝）。

若首页就是验证码或登录，记入一份「已评估、不支持」笔记后停，不要改成浏览器 stealth。

### 阶段 3 — 中文产出补齐（中）

提示词和模板，仍不抓综合平台。

- 按需补 `modes/zh/` 里还没有的 `cover`、`pdf`、`contacto`（微信/邮件口吻，而不是 LinkedIn）。英文流程规则保持权威。
- 国内 PDF 模板：可选照片、微信、期望城市。放用户数据根，不改 `templates/cv-template.html`。
- `_profile.md` 写 996、公积金比例、城市、职级口径（阿里 P、腾讯、字节，只写 `cv.md` 能支持的，不编级）。
- `experience_filter.enabled: true`，`action: label`，用真实中文 JD 看 `yrs:` 标签是否可懂。
- 学历只做评估时的差距说明。确认误伤模式之前不要做扫描期硬过滤。

### 阶段 4 — 综合平台的合规入口（中等产品，零对抗）

仿 `linkedin-import.mjs` / `docs/LINKEDIN_JOBS.md`：

- 人从 BOSS、拉勾、智联、51job、猎聘复制 JD 正文，贴进 pipeline 或 `node openai-eval.mjs --file`。
- URL 若打不开（登录墙），状态是「未确认」，不是「已关闭」。不要重试登录。
- 猎聘/代招：雇主不可识别则 Block G 停。
- 跟踪表照常登记，投递由人在原网站完成。

明确不做：短信登录、扫码协议、cookie 重放、打码、指纹浏览器、代理池。这些既违反本仓库规则，也有账号和法律风险（第 5 节）。即使只放在私人 `plugins.local/`，也不建议写。

### 阶段 5 — 模型与网络收尾（小）

- 选定一个国内端点，把 base URL 和模型名记在数据根 `.env`（不进 git）。
- 用 `ollama-eval.mjs` 留一条断网也能评的退路。
- 批量只用 `--cli qwen`（或当时安装的 CLI）。不要假设 `dsh` 能跑 `batch-runner.sh`。
- 从境外扫国内官网时，失败就记为未确认，不要上代理。

---

## 5. 法律与合规（需要标出来的）

不是法律意见。落地前若要规模化抓取，应问律师。和个人、小规模、只读公开职位相比，下面这些是风险点。

1. **本仓库自己的规则。** 登录后内容、验证码、代提交申请，都是不接受的改动（`CONTRIBUTING.md`）。fork 可以偏离，但把绕过 WAF 的代码推回上游会被拒，公开分发绕过工具还有额外问题。
2. **平台用户协议。** 综合招聘网站通常禁止自动化抓取、批量注册和把内容再分发。违约是民事风险；封号是直接后果。拉勾滑块是技术措施，绕过它和「读公开页」不是一回事。
3. **中国法上的技术措施与数据。** 绕过验证码、伪造设备或盗用会话，可能碰到《刑法》关于非法获取计算机信息系统数据、破坏计算机信息系统的条款，以及《反不正当竞争法》里妨碍、破坏其他经营者合法网络产品的规定。本计划不设计这类行为。只读网站自己对游客公开的 JSON（腾讯、美团、飞书、摩卡现有适配器的范围）风险低得多，但仍应限速、标明身份、雇主要求停止就停（规则 6 的精神）。
4. **个人信息。** 《个人信息保护法》约束的是个人信息，不是职位标题本身。JD 里的招聘负责人手机号、微信号、邮箱不要收进索引，不要发给无关的模型供应商，不要写进可分享的报告附件。`openai-eval.mjs` 会把整份 JD 和 `cv.md` 发给端点：选有合同、不拿数据训练的供应商，或用本机模型。简历是本人的敏感个人信息，`.env` 和 `cv.md` 不要进 git（仓库已把用户层当私有数据）。
5. **再发布。** 个人跟踪表留一份 JD 供自己投递，和做一个公开职位搜索引擎不是一回事。上游对「共享列表层」有单独规则（不对外提供 JD 全文、雇主要求删除就删）。私人 fork 不要把 `reports/` 或 pipeline 变成公开网站。
6. **自动化投递。** 即使用户同意，工具也不点「投递」。国内平台对批量投递封号很快，也违反本仓库「少量、高匹配」的伦理（`AGENTS.md`）。低于 4.0 分应劝退。
7. **加密的摩卡响应。** `mokahr.mjs` 解密的是该站点前端每次下发的密钥，用于读公开职位。不要把同一段代码改去解密用户会话或其它接口。
8. **跨境。** 若把 `cv.md` 发到境外模型，属于个人信息出境，个人自用和向平台提供给不特定第三方不是同一评估。不确定就用国内端点或本机模型。

---

## 6. 建议的起点（1–2 个源）

1. **飞书招聘 `feishu-jobs`**：多租户，字节已验证，第三方面试公司只要招聘站在 `*.jobs.feishu.cn` 就能复用。无登录。
2. **摩卡 `mokahr`**：国内公司使用面广，DeepSeek、月之暗面、智谱已作为真实租户写在适配器注释里。无登录。

腾讯和美团作为「单公司、公开 JSON」的对照，配置成本接近零，可同时打开，但不算第三套新工程。

不要从 BOSS直聘或拉勾开始。拉勾已被验证码挡住；BOSS 在本仓库没有可行的公开接口记录，登录方案和项目规则冲突。

---

## 7. 本调查未能从代码确定的事

- 上述四家在住宅宽带、已登录浏览器里是否和 2026-12-07 这次云主机探测一致。这次只覆盖未登录的裸 HTTP 和无头 Chrome，没有解验证码，也没有打开 BOSS 的登录框（页面一直停在加载中）。
- 华为、百度、小米、京东、网易、拼多多、快手、B 站、滴滴、北森、大易是否存在与腾讯同级的游客 JSON。
- 通义千问、Kimi 在 2026-12 的具体兼容 URL 和模型名。代码只保证「OpenAI 兼容 base URL + 模型名」这个形状，以及 Qwen/Kimi **CLI** 能加载技能。
- 阿里详情页跳转是否后来修好。文档记录截止 2026-10-18，适配器头注释仍说冷打开会跳首页。
- 飞书 / 摩卡每个租户的校招开关。只确认了美团列表请求写死社招 code `3`。
