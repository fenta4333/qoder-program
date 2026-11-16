# 高原生态环境 RAG 知识库 · 设计文档

日期：2026-11-16
状态：已定稿（2026-11-16 用户确认站点名、管理员用户名、审核角色；模型参数经 SiliconFlow 与阿里云官方文档核实回填）。待用户提供 SiliconFlow API Key 与开工授权后方可进入实现阶段。
决策记录：需求选项、界面方向 C + 背景自定义 5 项、向量应用内计算、公开站点 + 自建账号、跳过扫描件名录、邀请码注册、贡献审核制、token 申请制均已由用户确认。模型平台由 DashScope 改选为硅基流动 SiliconFlow（2026-11-16）。2026-11-16 用户补充确认：站点名称「高原生态知识库」、首个管理员用户名 `plateau-admin`、**贡献审核增设 reviewer 角色**（原「待确认」项已定为非管理员单人审核）。

## 1. 目标与非目标

### 目标
面向西藏保护区管护员的生态环境 RAG 知识库网页应用：
1. 收录高原生态法规、西藏保护区规范、物种图鉴资料（首期全部来自公开合法来源；学术文献由用户后续提供授权副本）。
2. 向量化语义检索；管护员自然语言提问，基于知识库回答，**每条回答强制带引用溯源**，可跳转原文段落。
3. 物种图鉴卡片浏览（保护级别/类群/分布筛选）。
4. 管护员可提交文献、物种资料及照片，**管理员审核通过后方可入库更新**。
5. 管理员上传/管理语料后台；邀请码注册的自建账号体系。
6. 外部 AI Agent 检索 API：管护员申请 → 管理员审核 → 自动签发 Bearer token；返回内容附引用与溯源网址；全流程配面向非技术用户的引导。
7. 查不到时明确拒答，不编造；涉法回答附「以官方文本为准」提示。

### 非目标（首期不做）
藏语界面、离线/弱网模式、拍照识物种、学术文献全文抓取（站点多为 SPA/受限，待用户提供授权副本）、外接向量数据库（预留适配层）、开放注册。

## 2. 总体架构

- 新建独立 Qoder Sites 站点（不影响现有计算器站点），项目目录 `plateau-rag-kb/`。
- React 前端（构建产物 `dist`）+ Deno 后端函数（同域 `/functions/v1/app`，`function_backend` 模式）+ 托管数据库（app schema）+ 私有 Storage 桶。
- 模型服务：**硅基流动 SiliconFlow**（用户由 DashScope 改选；OpenAI 兼容接口）。设计为**可替换适配层**：统一接口封装，换平台仅改 base URL + Key + 模型名。凭据仅存平台 Secrets `LLM_API_KEY`。
  - 接口地址：`https://api.siliconflow.com/v1`（官方 OpenAPI servers 字段；官方公告 2025.07.21 起启用 `.com` 端点，`.cn` 仍可继续使用）。适配层把 base URL 做成配置项，默认 `.com`。鉴权 `Authorization: Bearer <key>`。
  - 向量化：**默认锁定 `Qwen/Qwen3-Embedding-8B`，`dimensions=1024`**（官方 embeddings 接口文档：Qwen3-Embedding 系列最大输入 32,768 token，`dimensions` 仅 Qwen3 系列支持，8B 可选 `[64,128,256,512,768,1024,2048,4096]`；该模型同时是接口文档的默认值）。备选 `BAAI/bge-m3`（官方标注最大输入 8,192 token，1024 维，无 `dimensions` 参数）。**批量上限：官方 OpenAPI 规定 `input` 数组 `maxItems: 32`**；同一段落还写着「当前模型每项不得超过 512 token」，与 8,192/32,768 的单条上限表述冲突，须在冒烟阶段用真实请求验证（见 §12 第 2 步）。
  - 问答：主力聊天模型 **不在设计阶段凭第三方信息写死**；官方公开文档未给出逐模型价格与限速明细（指向需登录的模型广场）。开工授权后第一件事是用 Key 调 `GET /v1/models` 拿实际可用列表，从中选定并写入 `functions/config/models.ts` 常量，随后不再变更。官方文档列出的免费档（32K 上下文）：`Qwen/Qwen2-7B-Instruct`、`Qwen/Qwen2-1.5B-Instruct`、`Qwen/Qwen1.5-7B-Chat`、`THUDM/glm-4-9b-chat`、`THUDM/chatglm3-6b`、`internlm/internlm2_5-7b-chat`、`mistralai/Mistral-7B-Instruct-v0.2`；付费档示例 `deepseek-ai/DeepSeek-V3`。选型判据：中文法规问答质量优先，其次单请求 30s 内可完成（官方建议长输出用 `stream=true` 防超时，`max_tokens` 不得设为上下文上限、需留约 10k 输入空间）。
  - 查询改写/拒答判定：从同一 `/v1/models` 列表中选轻量档（免费档或最小参数量），与主力型号一并写死在 `functions/config/models.ts`。
  - 注意：不同 embedding 模型向量不兼容，**平台与向量模型须在批量灌库前定稿**；更换需整库重算（管线支持重跑）。
  - **模型下线风险（官方证据）**：官方 embeddings 文档原文声明平台会「periodically make changes... including model on/offlining」并以公告通知；官方更新公告在 2025–2026 年间高频下线模型（如 2026.03.17、2026.04.29、2026.06.11 批次），并存在「请求自动迁移至最新版本」机制；`Qwen/Qwen3-Reranker-4B` 已被下线。对策：① chunks 表逐行记录 `model` + `dim` + `quant`，混合向量可被检出；② 灌库前在 `functions/config/models.ts` 固定型号并在运维说明里登记「公告页监控」职责；③ 重跑管线设计为按 `model` 字段整库重算，而非增量修补。
- 平台约束（调研证实）：数据库无 pgvector/数组类型/事务/RPC；迁移仅支持 CREATE TABLE / ADD COLUMN / 普通 CREATE INDEX；列类型限 boolean/integer/bigint/text/uuid/timestamptz/jsonb；Function 超时官方无量化数字，设计一律假设单请求 ≤30s，部署后探针实测。

## 3. 数据模型（app schema，全部经迁移创建）

| 表 | 关键字段 | 说明 |
|---|---|---|
| app_users | id(uuid pk), username(text unique), password_hash, role(admin/**reviewer**/ranger), status, created_at | 自建账号；密码加盐哈希（WebCrypto PBKDF2/scrypt） |
| sessions | token_hash(pk), user_id, expires_at, created_at | 会话存哈希；过期定期清理 |
| invite_codes | code_hash(pk), created_by, used_by, expires_at, status | 管理员生成，一次性 |
| documents | id, title, category(law/regulation/species/literature), source_url, doc_number(文号), publish_date, effective_date, sha256, version, status, uploaded_by | 版本与来源齐全，支持法规改版整部重跑 |
| chunks | id, doc_id, article_no, seq, text, vector_b64(text), dim, quant, model, category, protect_level, region, taxon_group, effective_date | 向量 int8 量化 base64 存 text；可索引元数据列做预筛 |
| species | id, name_cn, name_latin, protect_level, taxon_group, distribution, description(自撰写), facts_jsonb, source_refs, status | 图鉴结构化卡片 |
| species_images | id, species_id, storage_path, license_code, attribution, source_url, status | 逐张记录许可与署名 |
| contributions | id, type(document/species/photo), submitted_by, payload_jsonb, storage_path, license_declaration, status(pending/approved/rejected), reviewed_by, review_note, created_at | 管护员贡献与审核队列 |
| token_requests | id, user_id, purpose, status(pending/approved/rejected), reviewed_by, reviewed_at, token_id | token 申请制 |
| api_tokens | id, token_hash(pk), owner_user_id, scopes, status, revoked_at, created_at, last_used_at | 明文仅签发时返回一次 |
| ingest_jobs / ingest_batches | job: id, doc_id, status, cursor, idempotency_key(unique), retry_count; batch: job_id, seq, status | 分片 ≤20 条/批，断点续跑，幂等防重 |
| rate_limits | key(pk), window, count | 登录/问答/公开端点限速 |
| qa_logs | id, user_id, question, hit_chunk_ids, refused, created_at | 提问记录（登录后） |

检索流程：查询向量化 → 元数据列预筛（category/protect_level/region/taxon_group 等 eq/order/limit，候选 ≤2k）→ Function 内解码余弦 top-k → 组装上下文。预留 `vector_backend` 适配层；规模 >10 万 chunk 或预筛失效时再评估外接向量库。关键词召回不依赖未验证的 ilike/textSearch，必要时用模型 sparse 向量补充。

## 4. 语料与入库管线

### 首期来源（调研已实测可达）
- 国家法规：青藏高原生态保护法（2023）、自然保护区条例（国务院令 830 号 2026 修订）、野生动物保护法（2022）、国家公园法（2026-01-01 施行）、湿地保护法等 11 部核心文本起步，逐步补齐至 30-60 部（森林法/草原法/环保法等）。
- 西藏规范：自治区实施《自然保护区条例》办法（政府令 188 号，2024-11-01 施行，**弃用 2001 旧版**）、自治区湿地保护条例（2025-02-01 施行）、自治区实施《野生动物保护法》办法（2025 修正）、国家公园法官方解读。渠道：西藏林业信息网（HTTP 可达）。
- 图鉴：植物名录（2021 年第 15 号公告，有文字层）+ 三有名录 2026-05 文字层版；**跳过扫描件**（动物名录 2021 PDF、三有 2023 PDF），动物名录从权威结构化源（GBIF API 等）交叉核对后录入。首期筛「青藏分布 + 一/二级 + 有合规图片」300-600 种。
- 图片：iNaturalist/GBIF，**逐张按 license_code 白名单（CC0/BY/BY-SA）过滤**，记录 attribution；预设背景图同样只用合规来源。
- 规模估计：法规 25-40 万字 / 1,500-3,000 chunk；图鉴 600-3,000 chunk；图片 500-1,500 张（单张 <5MB，MIME 限 png/jpeg/pdf）。成本核算见 §11。

### 版权与时效
- 法规/名录公告属政府公开信息，注明来源+文号+日期；志书/图书形态描述有版权，**描述文字自撰写**，只取名录事实字段。
- ⚠️ 2026-11-06 全国人大常委会对野生动物保护法、湿地保护法等有修改，本机未取到权威修正全文：**入库前由调研员经浏览器渠道核对最新版；核对不到的暂缓入库并在后台标注**。
- 每 chunk 落 source_url + 文号 + 生效日期 + sha256，法规改版整部重跑。

### 入库管线
管理员上传或贡献审核通过 → 创建 documents → ingest_job（幂等键）→ 分片 embedding → 回灌 chunks → 前端轮询/SSE 看进度。响应丢失先读回幂等键，不自动重放写。批量灌入一律走应用 Function 导入接口，不用管理侧 CRUD 硬灌。

- **分片预算 ≤500 token**：SiliconFlow 官方 embeddings 文档同时出现「`input` 数组批量 ≤32」与「每项不得超过 512 token」两种表述，且与 8192/32768 的上下文说明冲突。因此分片按 ≤500 token 设计（留出格式化前后缀余量），冒烟阶段用真实 Key 实测三条：单条上限、批量是否生效、超限时返回 400 还是截断。法规分片以「条」为天然边界，超过预算的条再按子句切并保留 `article_no`。
- **单次请求批量 ≤32 条**（官方 `maxItems`）：管线以 32 条为一批提交，批内顺序与返回 `index` 对齐后才写库；`dimensions` 与 `model` 固定在 `functions/config/models.ts`。

## 5. 账号、权限与贡献审核

### 账号（公开站点 + 自建）
- 站点访问模式 public；**图鉴与法规浏览公开**（科普价值），**问答需登录**（控成本、留记录），管理后台仅 admin。
- 注册：管理员生成邀请码 → 管护员凭码注册（用户名+密码）；登录限速防爆破；会话 token 存哈希、有过期、定期清理。
- 首个管理员：部署时用一次性 setup 密钥初始化（用户名由用户提供），之后管理员在后台管理用户/邀请码。
- 角色谓词在 Function 内逐路由校验（平台 RLS 只做租户隔离）。

### 贡献审核流
管护员提交（三选一）：文献（PDF/文本 + 来源与授权声明）、物种资料（结构化表单：种名/学名/保护级别/分布/描述 + 来源）、照片（图片 + 许可声明：本人拍摄或 CC 来源+署名）。
→ contributions 状态 pending → **管理员或审核员审核**（通过/驳回+理由，驳回可修改重提）→ 通过后自动创建 documents/species/图片记录并触发入库管线 → 引用中可显示贡献者署名。
照片入库前校验 MIME/大小/许可声明完整性；未声明者不得通过。

### 审核角色（2026-11-16 用户确认：增设 reviewer）
- `role` 取值扩展为 `admin` / `reviewer` / `ranger`；`reviewer` 由管理员在后台指派（可撤销），本身仍凭邀请码注册。
- reviewer **可以**：查看与处理贡献审核队列（文献/物种资料/照片三类）、填写通过或驳回理由、查看自己审核过的记录。
- reviewer **不可以**：用户管理、邀请码生成、Agent token 申请审核与签发、语料直接上传或重跑入库、删除文档/物种记录、运行时与运维查看——即全部系统管理与对外凭据能力仍为 admin 专属。
- 通过后触发的入库动作以 reviewer 为 `reviewed_by`、系统身份执行管线；`documents.uploaded_by` 记录原始提交人。
- 实现约束：角色谓词集中在 `functions/auth/roles.ts` 的 `requireRole(ctx, ...roles)`，每个路由显式声明允许角色，禁止在前端判断权限代替后端校验。

### 外部 Agent token（申请制）
管护员在「AI 接口」页申请（填写用途）→ 管理员审核 → **通过后自动签发**：明文 token 仅显示一次（大按钮复制+保存提醒），库内只存 SHA-256 哈希 + scopes + 状态；可随时吊销即时生效；记录 last_used_at。
依赖 `createSiteContext(request,{forwardApplicationCredentials:true})` 保留 Authorization 头；**上线先做带 token 的 echo 验收路由**（旧 SDK 会静默剥离凭据）。严禁通用代理，只暴露固定端点。

### 面向非技术用户的引导（硬性验收项）
- 首次登录引导：三步图示（怎么提问 → 怎么看引用 → 怎么查图鉴）；问答页预置示例问题一键提问。
- 「AI 接口」页：人话解释「这是什么/能干什么」；申请流程状态可视化（已提交/审核中/已通过）；通过后展示**三步接入指南**：① 复制 token ② 复制接口地址 ③ 粘贴到你的 AI 工具——附可复制的配置片段与示例提问；token 丢失只能吊销重发，页面明示。
- 所有错误提示用产品语言（「审核还没通过，通过后这里会出现你的密钥」而非 HTTP 码）；帮助中心页汇总常见问题。

## 6. 对外 Agent API 契约（Bearer token，全部同域 /functions/v1/app/api/v1/）

| 端点 | 方法 | 说明 |
|---|---|---|
| /api/v1/search | POST | 语义检索：{query, category?, protect_level?, limit≤20} → {items:[{chunk_id, text, score, citation:{doc_title, article_no, doc_number, source_url, permalink}}]} |
| /api/v1/species | GET | 图鉴列表（筛选参数同站内） |
| /api/v1/species/{id} | GET | 物种详情含图片签名 URL（短时效）与许可署名 |
| /api/v1/docs/{id} | GET | 文档元数据 + 分段原文（锚点） |
| /api/v1/qa | POST | 知识库问答（非流式 JSON，供 Agent）；回答含 citations 数组与 permalink |

- permalink 为**稳定的应用内溯源网址**（`https://<站点>/#/doc/{id}?a={条号}`），不用短时效签名 URL 作引用地址；PDF 原件在锚点页内按需换新签名链接（TTL ≤7200s）。
- 鉴权失败 401、越权 403、限速 429、模型/库故障 503（安全错误码，不泄露内部细节）；无命中返回明确的 refused 标记与文案。
- 站内前端走同一套业务逻辑的会话鉴权版本；问答 SSE 流式，引用以结构化事件随流下发。

## 7. 问答与拒答

查询改写（轻量模型）→ 检索 → 命中为空或最高分低于阈值 → **直接拒答**（「知识库未收录相关内容」+ 建议换问法/联系管理员补充），不进入生成。
命中 → 主力聊天模型生成，提示词强制 `[n]` 引用标注且只能引用提供的段落；引用集合为空视为失败重试一次后拒答。涉法回答尾部固定提示「以官方发布文本为准」。

## 8. 界面（已确认）

- 方向 C「草甸门户」：首页液态玻璃卡片门户（生态问答/物种图鉴/法规文献/管护员登录），明暗自适应；问答页为工作台布局（对话区+引用侧栏）。
- 液态玻璃材质全局基调（backdrop-filter 磨砂+高光边缘+悬浮层次；提供降级方案保证低端设备可用）。
- 背景自定义 5 项全做：预设高原风景库（合规图片）/上传本地图片（仅存浏览器 IndexedDB/localStorage，不上传服务器）/纯色渐变/玻璃强度滑块/明暗模式（手动或随背景自适应）。全部 localStorage 本地生效、刷新保留、仅本机本浏览器。
- 管理后台：语料管理、入库进度、贡献审核队列、token 申请审核、邀请码与用户管理。

## 9. 安全与错误处理

- API Key 仅平台 Secrets；前端与日志不出现凭据/原始 SQL/上游错误体。
- 公开端点（登录/注册/图鉴/法规）与问答全部限速；密码哈希加盐；会话与 token 只存哈希。
- 写入幂等（唯一键+指纹）；超时/断连属未知结果，先读回再决策，不自动重放；版本化编辑用条件更新。
- 上传校验 MIME/大小/路径规范；贡献照片许可声明强制。
- suspend/resume 会吊销数据库凭据且 resume 不自动恢复（调研提示的运维风险）：发布前实测并写入运维说明。

## 10. 测试与验收（测试工程师真实交互验收）

1. 问答：真实问题命中并带正确引用；点击引用跳转原文锚点；PDF 原件可打开。
2. 拒答：未收录问题明确拒答不编造；涉法提示存在。
3. 图鉴：筛选（级别/类群/分布）正确；图片许可署名展示。
4. 账号：邀请码注册、错误码拒绝、登录限速、会话过期、越权访问被拒（管护员进不了后台）。
5. 贡献流：提交三类资料 → 管理员通过/驳回 → 通过后入库可检索、驳回有理由可重提；无许可声明照片不能通过。
6. Agent API：申请→审核→自动签发→Bearer 检索/问答成功且带 permalink；吊销后立即 401；错误 token 401；限速 429。
7. 引导：非技术用户路径走查（首次引导、示例问题、token 三步接入指南可复制可用）。
8. 界面：背景 5 项设置即时生效且刷新保留；明暗切换；玻璃强度；移动端可用。
9. 入库：批量任务断点续跑、幂等（重复发起不产生重复 chunk）、进度可见。
10. 运行时探针：超时/内存/并发实测记录。

## 11. 资费与限速核算（2026-11-16 按官方文档核实）

核算只用官方口径，未核实项显式标注，不以第三方博客数字充当官方价。规模按 §4 首期估算：法规 25–40 万字 / 1,500–3,000 chunk，图鉴另加 600–3,000 chunk。

| 口径 | 数字 |
|---|---|
| 一次性入库 embedding 用量 | 约 3,100 条 chunk、每条 ≤500 token，含改写与重试余量 ≈ **1.0M–4.8M token** |
| 阿里云百炼 `text-embedding-v4` 官方价 0.5 元/百万 token | **0.5–2.4 元**；Batch 调用半价 **0.25–1.2 元**；新号 100 万 token 免费额度可覆盖下界 |
| 每千次问答（约 3,000 输入 / 600 输出 token） | 百炼 `qwen-plus` 官方档约 **3.6 元/千次** |
| 百炼官方限速 | embedding 1,800 RPM / 1.2M TPM；`qwen-plus` 30,000 RPM / 5M TPM |
| SiliconFlow 免费档限速 | 按账号 Tier 基线，新号 L0 约 **1,000 RPM / 40,000 TPM**——TPM 偏低，问答并发需限速与排队 |
| SiliconFlow 逐模型单价 | **官方无公开页可得**：`cloud.siliconflow.cn/pricing` 与 `/models` 均 307 跳登录，`api.siliconflow.com/v1/models` 无 Key 返回 401。须拿到 Key 后在控制台核实回填，本表不填估计数字 |

结论：入库为一次性个位数元级成本，可接受；运行期成本由问答次数线性驱动，因此「问答需登录 + 全局限速 + 后台用量展示」是成本控制项而非附加功能。若 SiliconFlow 免费档限速无法支撑验收并发，按 §2 适配层原则切换平台而不改业务代码；届时资费仍只按目标平台官方页核实。

## 12. 实施与发布顺序

1. 用户授权后：创建新站点 → ensure_backend(database+functions+storage) → 迁移建表。
2. 探针实测运行时限制 + echo 路由验收凭据透传 + SiliconFlow 冒烟（小批 embedding + 1 次流式问答）。
3. **空库跑通一条真实端到端问答**（手工灌 1 部法规）。
4. 实现全部功能 → 批量灌语料（法规先行，图鉴随后）→ 测试验收 → 按风险代码审查 → 用户授权后发布。

## 13. 风险与未覆盖项

| 风险 | 对策 |
|---|---|
| 2026-11 法律修正全文未取到 | 入库前浏览器渠道核对；核对不到暂缓并标注 |
| Function 超时/内存无官方数字 | 探针实测；分片+幂等兜底 |
| SDK 过滤能力（or/ilike）未验证 | 只用已证实方法；最小路由验证后再扩展 |
| 动物名录换结构化源的核对工作量 | 交叉核对+抽样人工校验；首期只收一/二级 |
| 公开站点被滥用 | 问答需登录+全局限速+邀请码注册 |
| 学术文献 | 首期不承诺，待用户授权副本 |
| 扫描件名录 | 首期跳过（用户已确认） |

## 14. 需要用户提供 / 授权

已确认（2026-11-16）：站点名称「高原生态知识库」、首个管理员用户名 `plateau-admin`、贡献审核增设 reviewer 角色（权限边界见 §5）、本轮范围＝先出实施计划且云端不动。

仍需用户提供：

1. **SiliconFlow API Key**（siliconflow.cn 控制台创建）。用于三件事，缺一不可：① `GET /v1/models` 选定聊天主力/轻量型号并写入 `functions/config/models.ts`；② 核实逐模型单价与当前账号 Tier 限速，回填 §11；③ 实测 embeddings 的 512-token 批量约束（§4）。
2. **开工授权**：创建站点、开通数据库/函数/存储、应用迁移建表（云端写操作）。本轮未获授权，计划中所有云端步骤标记为 gated。
3. **发布授权**（验收通过后另行请示）。