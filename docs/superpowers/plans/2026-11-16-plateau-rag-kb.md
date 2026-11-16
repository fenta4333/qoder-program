# 高原生态知识库 · 计划 1：地基与最小端到端问答 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 搭起「高原生态知识库」的本地可测试地基（账号体系、schema、向量内核、SiliconFlow 适配层），并跑通**一条真实端到端问答**：手工灌入 1 部法规 → 语义检索 → SSE 流式回答带 `[n]` 引用与 permalink。

**Architecture:** React 静态前端 + 单个 `app` Edge Function（Deno，同域 `/functions/v1/app`）+ 托管数据库 `function_backend` 模式 + 私有 Storage。数据库无 pgvector，因此向量以 int8 对称量化后 base64 存 text 列，检索靠元数据列预筛候选（≤2k 行）后在 Function 内解码算余弦取 top-k。模型调用全部经 `functions/lib/provider/siliconflow.ts` 单一适配层，密钥只在平台 Secrets `LLM_API_KEY`。

**Tech Stack:** Node v26.13.1（本机，跑测试与本地后端）、`node --test` + TypeScript type stripping、Deno（Function 运行时，本机**未安装**）、React 19.2.6 + Vite 8 + Tailwind 4.2.1（来自 sites 内置 react-starter）、zod、WebCrypto（PBKDF2-SHA256 / SHA-256）、SiliconFlow OpenAI 兼容接口。

**Spec:** [docs/superpowers/specs/2026-11-16-plateau-rag-kb-design.md](/home/fenta/Desktop/qoder-program/docs/superpowers/specs/2026-11-16-plateau-rag-kb-design.md)

**参考实现（真实路径，任务里会引用）：**

- 技能根目录 `SKILL_ROOT = /opt/Qoder-CN/resources/extensions/qoder.sites/dist/plugin/skills/sites-building`
- 脚手架脚本 `<SKILL_ROOT>/scripts/create-site.mjs`，模板 `<SKILL_ROOT>/templates/react-starter/`
- Function 入口形态 `<SKILL_ROOT>/assets/function-backend/index.ts`；路由与 SDK 面 `<SKILL_ROOT>/assets/function-backend/routes.mjs`；内存 harness `<SKILL_ROOT>/assets/function-backend/dev/local.mjs`
- 平台约束文档 `<SKILL_ROOT>/references/function-backend.md`、`<SKILL_ROOT>/references/environment.md`

## Global Constraints

每个任务都隐含本节要求，值均逐字取自 spec 与平台文档。

- 本轮授权范围＝**先出计划，云端暂不动**：Task 1–9 一律只做本地文件与本地测试；任何调用 `prepare_site` / `ensure_backend` / `apply_database_migration` / `publish_site` 的步骤都在 Task 10，且标 **GATED**，未获开工授权不得执行。
- 项目目录固定为 `/home/fenta/Desktop/qoder-program/plateau-rag-kb/`，不得在别处或建第二个站点项目。
- Function 侧 `.ts` 一律用 `import type { ... } from`，禁止用值导入引类型；跨文件导入必须写显式 `.ts` / `.mjs` 扩展名（Deno 与 Node type stripping 共同要求）。
- 前端与 Function 的错误响应只回机器码（如 `search_failed`），**不得**出现凭据、原始 SQL、上游响应体或堆栈；上游错误细节只进 Function 内部受控日志字段（不打印请求体）。
- SiliconFlow：`baseUrl = https://api.siliconflow.com/v1`；embedding 锁定 `Qwen/Qwen3-Embedding-8B`、`dimensions = 1024`；单次请求 `input` 数组 **≤32 条**；单条分片 **≤500 token**。
- 聊天型号默认 `Qwen/Qwen2.5-72B-Instruct`（主力）/ `Qwen/Qwen2-7B-Instruct`（轻量），**必须**在 Task 11 Step 6 用 `GET /v1/models` 核对存在后才可灌库与放量；未核对前不得把默认值当作已核实事实写进任何文档或回答里。
- 密码：PBKDF2-SHA256、210,000 迭代、16 字节随机盐、32 字节派生密钥；会话与 Agent token 库内只存 SHA-256 十六进制哈希，明文只在响应中出现一次。
- 权限判断只在 Function 侧；`reviewer` 只能进内容审核队列，任何系统管理与凭据签发为 `admin` 专属（spec §5）。
- 上传/下载校验沿用平台已证实边界：MIME ∈ `image/png | image/jpeg | application/pdf`、单对象 ≤5 MiB、请求体 JSON ≤8 KiB、读流 15 s 超时。
- 数据库无事务；写响应丢失时**先用同一幂等键读回**再决策，不自动重放写。条件更新（`eq('version', n)`）返回空集即 `write_conflict` 409。
- git 提交信息沿用仓库朴素祈使句风格（例：`Harden calculator input validation`），不用 `feat:` / `fix:` 前缀。
- 本机无 `deno`：`npm run check:function` 与 `npm run dev:function` 属于**未执行检查**，必须如实记账（见 Task 5 Step 6 与「未执行检查」节），不得声称通过。

---

## File Structure（本计划产出）

```
plateau-rag-kb/
├── package.json                      # 追加 test / dev:local / seed 脚本
├── migrations/001_init.sql           # 放 Function 目录之外（平台文档要求）
├── functions/
│   ├── index.ts                      # 唯一 Function 入口：createSiteContext + Deno.serve
│   ├── types.ts                      # 跨模块共享类型（Query/Db/StorageClient/AppUser/Deps/Route…）
│   ├── app.ts                        # application({db,storage,BackendError}) 路由装配
│   ├── config/models.ts              # 型号、维度、批量与分片预算（唯一可变点）
│   ├── lib/tokenize.ts               # estimateTokens
│   ├── lib/vector.ts                 # quantize / dequantize / cosine / topK
│   ├── lib/split-law.ts              # splitLaw：条号 + ≤500 token 分片
│   ├── lib/provider/siliconflow.ts   # embed / chat 适配层（fetchImpl 注入）
│   ├── auth/password.ts              # hashPassword / verifyPassword
│   ├── auth/session.ts               # hashToken / createSession / resolveSession / requireAppUser
│   ├── auth/roles.ts                 # requireRole / REVIEW_ROLES / ADMIN_ONLY / ALL_ROLES
│   ├── auth/invites.ts               # createInviteCode / redeemInviteCode
│   └── api/{auth,documents,search,qa}.ts  # 本计划的路由族（后台/图鉴属后续计划）
├── dev/memory-runtime.ts             # credential-free 通用表内存 db/storage，供测试与本地后端
├── dev/local-backend.mts             # node 起本地后端（内存表 + 一次性本地管理员，不连云端）
├── src/                              # 保留 starter，仅改 App.tsx / globals.css
└── tests/*.test.ts                   # node --test
```

后续计划负责、本计划**不做**：批量灌库管线与断点续跑（计划 2）、物种图鉴与图片许可（计划 3）、贡献审核流与 reviewer 后台界面（计划 4）、对外 Agent token 申请与 `/api/v1/*`（计划 5）、背景自定义与外观变量（计划 6）。因此本计划的 schema 只建 Task 1–10 需要的表，其余表留给后续迁移文件，避免一次建完再改。

---

### Task 1: 脚手架与本地测试基座

**Files:**
- Create: `plateau-rag-kb/`（由 starter 复制生成）
- Create: `plateau-rag-kb/functions/types.ts`
- Create: `plateau-rag-kb/functions/app.ts`
- Create: `plateau-rag-kb/dev/memory-runtime.ts`
- Create: `plateau-rag-kb/dev/local-backend.mts`
- Modify: `plateau-rag-kb/package.json`（加 `test`、`dev:local`）
- Test: `plateau-rag-kb/tests/memory-runtime.test.ts`

**Interfaces:**
- Consumes: 平台 SDK 面 `db.from(table).select(cols).eq(k,v).order(k,{ascending}).limit(n).insert(v)` / `.insertIfAbsent(v,{onConflict})` / `.update(v)`，返回值恒为 `{ data, error }`（形状取自 `<SKILL_ROOT>/assets/function-backend/routes.mjs:23-48`）。
- Produces:
  - `createMemoryRuntime(options?: { tables?: string[] }): MemoryRuntime`，`MemoryRuntime = { db, storage, tables: Record<string, any[]>, reset(empty?: boolean): void, BackendError: typeof MemoryError }`
  - `class MemoryError extends Error { constructor(code: string, status: number) }`（与 harness 的 `LocalError` 同形）
  - `storage`：`createSignedUploadUrl(path) -> Promise<{ signedUrl: string }>`、`createSignedUrl(path, ttl) -> Promise<{ signedUrl: string }>`、`download(path) -> Promise<Response>`、`objects: Map<string,{bytes: Uint8Array; type: string}>`

- [ ] **Step 1: 生成项目并装依赖**

Run:

```bash
node "/opt/Qoder-CN/resources/extensions/qoder.sites/dist/plugin/skills/sites-building/scripts/create-site.mjs" \
  "/home/fenta/Desktop/qoder-program/plateau-rag-kb"
cd /home/fenta/Desktop/qoder-program/plateau-rag-kb && npm ci && npm run build
```

Expected: `Created /home/fenta/Desktop/qoder-program/plateau-rag-kb. Run npm ci and npm run dev from that directory.`；`npm run build` 产出 `dist/` 且 `tsc --noEmit` 无错误。`create-site.mjs` 只在空目录复制（脚本第 21–26 行会拒绝已有文件），因此不要复用工作区根目录。

- [ ] **Step 2: 写失败的测试 `tests/memory-runtime.test.ts`**

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryRuntime } from '../dev/memory-runtime.ts';

test('insert 后可按等值条件读回，投影只返回 select 列', async () => {
  const { db } = createMemoryRuntime({ tables: ['documents'] });
  await db.from('documents').insert({ id: 'd1', title: '湿地保护法', category: 'law' });
  const rows = await db.from('documents').select('id,title').eq('category', 'law');
  assert.deepEqual(rows.data, [{ id: 'd1', title: '湿地保护法' }]);
  assert.equal(rows.error, null);
});

test('insertIfAbsent 命中 onConflict 时返回空集不重复写', async () => {
  const { db, tables } = createMemoryRuntime({ tables: ['chunks'] });
  const first = await db.from('chunks').insertIfAbsent({ doc_id: 'd1', ord: 0, fingerprint: 'fp1' }, { onConflict: 'doc_id,ord' });
  assert.equal(first.data.length, 1);
  const again = await db.from('chunks').insertIfAbsent({ doc_id: 'd1', ord: 0, fingerprint: 'fp2' }, { onConflict: 'doc_id,ord' });
  assert.deepEqual(again.data, []);
  assert.equal(tables.chunks.length, 1);
});

test('update 的多等值条件全不匹配时不改动任何行', async () => {
  const { db, tables } = createMemoryRuntime({ tables: ['documents'] });
  await db.from('documents').insert({ id: 'd1', title: '旧', version: 1 });
  const miss = await db.from('documents').update({ title: '新', version: 2 }).eq('id', 'd1').eq('version', 9);
  assert.deepEqual(miss.data, []);
  assert.equal(tables.documents[0].version, 1);
  const hit = await db.from('documents').update({ title: '新', version: 2 }).eq('id', 'd1').eq('version', 1);
  assert.equal(hit.data.length, 1);
  assert.equal(hit.data[0].title, '新');
  assert.equal(hit.data[0].version, 2);
});

test('order + limit 先排序再截断，desc 生效', async () => {
  const { db } = createMemoryRuntime({ tables: ['chunks'] });
  for (const ord of [2, 0, 1]) await db.from('chunks').insert({ doc_id: 'd1', ord, created_at: `2026-11-1${ord}T00:00:00Z` });
  const rows = await db.from('chunks').select('ord').eq('doc_id', 'd1').order('created_at', { ascending: false }).limit(2);
  assert.deepEqual(rows.data.map((r: { ord: number }) => r.ord), [2, 1]);
});
```

- [ ] **Step 3: 跑测试确认失败**

Run: `cd /home/fenta/Desktop/qoder-program/plateau-rag-kb && node --test tests/memory-runtime.test.ts`
Expected: FAIL，报错 `Cannot find module .../dev/memory-runtime.ts`。若报 `Unknown file extension ".ts"`，改用 `node --experimental-strip-types --test tests/memory-runtime.test.ts` 并把该 flag 写进 `package.json` 的 `test` 脚本（本机 Node v26.13.1 默认支持 type stripping，正常情况下不需要）。

- [ ] **Step 4a: 建立共享类型 `functions/types.ts`（此后所有 Function 与测试都从这里取类型）**

```ts
// 只放跨模块共享的结构类型，不含业务逻辑。AppRole 定义在这里，
// 使 dev/memory-runtime.ts 不必反向依赖 auth/roles.ts。
export type AppRole = 'admin' | 'reviewer' | 'ranger';
export type Ctor = new (code: string, status: number) => Error;

export type QueryResult = { data: Record<string, unknown>[]; error: null };
// 平台 SDK 的查询构造器是 thenable：链式收集条件，await 时才执行。
// 继承 PromiseLike<QueryResult> 让调用点写成 `const { data } = await db.from(...)...`，
// 不必在每个调用处断言返回形状。（Task 4/7/8 的实现与测试都依赖这个形状。）
export interface Query extends PromiseLike<QueryResult> {
  select(columns: string): Query;
  eq(key: string, value: unknown): Query;
  order(key: string, options?: { ascending?: boolean }): Query;
  limit(value: number): Query;
  insert(value: Record<string, unknown>): Query;
  insertIfAbsent(value: Record<string, unknown>, options: { onConflict: string }): Query;
  update(value: Record<string, unknown>): Query;
}
export type Db = { from(table: string): Query };
export type StorageClient = {
  createSignedUploadUrl(path: string, options?: { upsert?: boolean }): Promise<{ signedUrl: string }>;
  createSignedUrl(path: string, ttl: number): Promise<{ signedUrl: string }>;
  download(path: string): Promise<Response>;
};
export type AppUser = { id: string; username: string; role: AppRole };
/** 只做鉴权所需的最小依赖；Task 7 的 Deps 在此基础上追加模型客户端。 */
export type AuthDeps = { BackendError: Ctor; now: () => Date };
```

- [ ] **Step 4b: 实现 `dev/memory-runtime.ts`**

```ts
// credential-free 内存 db/storage：只实现路由用到的 SDK 子集，形状对齐平台 Function backend 文档。
// 严禁在此写入任何真实凭据；本文件同时被测试与本地后端使用。
import { randomUUID } from 'node:crypto';

export class MemoryError extends Error {
  code: string; status: number;
  constructor(code: string, status: number) { super(code); this.code = code; this.status = status; }
}

type Row = Record<string, unknown>;
type Filter = [string, unknown];
export type MemoryRuntime = ReturnType<typeof createMemoryRuntime>;

export function createMemoryRuntime(options: { tables?: readonly string[] } = {}) {
  const tables: Record<string, Row[]> = {};
  for (const name of options.tables ?? []) tables[name] = [];
  const objects = new Map<string, { bytes: Uint8Array; type: string }>();
  const signatures = new Map<string, { path: string; operation: 'upload' | 'download'; expires: number }>();

  function table(name: string): Row[] {
    const rows = tables[name];
    if (!rows) throw new MemoryError('invalid_table', 400);
    return rows;
  }
  function sign(path: string, operation: 'upload' | 'download') {
    const token = randomUUID();
    signatures.set(token, { path, operation, expires: Date.now() + 60_000 });
    const bucket = operation === 'upload' ? 'upload/sign' : 'sign';
    return { signedUrl: `/storage/v1/object/${bucket}/11111111-1111-4111-8111-111111111111/${path}?token=${token}` };
  }
  const storage = {
    objects,
    async createSignedUploadUrl(path: string) { return sign(path, 'upload'); },
    async createSignedUrl(path: string) { return sign(path, 'download'); },
    async download(path: string) {
      const object = objects.get(path);
      if (!object) throw new MemoryError('storage_object_not_found', 404);
      return new Response(object.bytes, { headers: { 'content-type': object.type, 'content-length': String(object.bytes.length) } });
    },
    async upload(path: string, bytes: Uint8Array, type: string) {
      if (bytes.byteLength > 5 * 1024 * 1024) throw new MemoryError('payload_too_large', 413);
      objects.set(path, { bytes, type });
    },
  };

  function query(name: string) {
    const filters: Filter[] = []; const order: [string, boolean][] = [];
    let mode: 'read' | 'insert' | 'update' = 'read';
    let values: Row | undefined; let conflict: string[] | undefined; let columns: string | undefined; let count = 1_000;
    const api = {
      select(value: string) { columns = value; return api; },
      eq(key: string, value: unknown) { filters.push([key, value]); return api; },
      // gte 仅供本地辅助（本计划路由不使用；Task 7 Step 6 有守卫测试禁止它）。
      gte(key: string, value: unknown) { filters.push([`>=${key}`, value]); return api; },
      order(key: string, opts: { ascending?: boolean } = {}) { order.push([key, opts.ascending !== false]); return api; },
      limit(value: number) { count = value; return api; },
      insert(value: Row) { mode = 'insert'; values = value; return api; },
      insertIfAbsent(value: Row, opts: { onConflict: string }) { mode = 'insert'; values = value; conflict = opts.onConflict.split(','); return api; },
      update(value: Row) { mode = 'update'; values = value; return api; },
      then<F, R>(fulfilled?: (v: { data: Row[]; error: null }) => F | Promise<F>, rejected?: (e: unknown) => R | Promise<R>) {
        return Promise.resolve().then(() => run()).then(fulfilled as never, rejected as never);
      },
    };
    function matches(row: Row) {
      return filters.every(([key, value]) => key.startsWith('>=')
        ? String(row[key.slice(2)]) >= String(value) : row[key] === value);
    }
    function run(): { data: Row[]; error: null } {
      const rows = table(name);
      let result: Row[];
      if (mode === 'insert') {
        const conflictHit = conflict ? rows.some(row => conflict!.every(key => row[key] === values![key])) : false;
        if (conflictHit) result = [];
        else {
          const row = { id: randomUUID(), created_at: new Date().toISOString(), ...values };
          rows.push(row); result = [row];
        }
      } else {
        result = rows.filter(matches);
        if (mode === 'update') { result.forEach(row => Object.assign(row, values)); result = result.map(row => ({ ...row })); }
      }
      for (const [key, asc] of [...order].reverse()) {
        result = [...result].sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0) * (asc ? 1 : -1));
      }
      result = result.slice(0, count).map(row => columns
        ? Object.fromEntries(columns.split(',').map(key => [key, row[key]])) : { ...row });
      return { data: result, error: null };
    }
    return api;
  }

  return {
    db: { from: (name: string) => query(name) },
    storage,
    tables,
    BackendError: MemoryError,
    reset(empty = false) {
      for (const name of Object.keys(tables)) tables[name].length = 0;
      objects.clear(); signatures.clear();
    },
  };
}
```

- [ ] **Step 5: 跑测试确认通过**

Run: `node --test tests/memory-runtime.test.ts`
Expected: PASS，4 个测试全绿。若 `insertIfAbsent` 的 `onConflict` 分支返回 1 行，检查 `conflict` 是否在 `run()` 闭包里被重新求值（TS 会把 `let` 推断成 `string[] | undefined`，必须用 `conflict!` 局部变量）。

- [ ] **Step 6: 写本地后端入口 `dev/local-backend.mts`**

```ts
// 本地后端：无 Deno、无云端。RECORDS_LOCAL_API=<origin> 供 vite 前端使用。
import { createServer } from 'node:http';
import { application } from '../functions/app.ts';
import { createMemoryRuntime } from './memory-runtime.ts';

const runtime = createMemoryRuntime({ tables: ['app_users', 'invite_codes', 'app_sessions', 'documents', 'chunks', 'ingest_jobs'] });
const handle = application({ db: runtime.db, storage: runtime.storage, BackendError: runtime.BackendError });

const server = createServer(async (incoming, outgoing) => {
  try {
    const url = new URL(incoming.url ?? '/', `http://${incoming.headers.host}`);
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw new runtime.BackendError('invalid_host', 403);
    const chunks: Buffer[] = []; let size = 0;
    for await (const chunk of incoming) { size += chunk.length; if (size > 5 * 1024 * 1024) throw new runtime.BackendError('payload_too_large', 413); chunks.push(chunk as Buffer); }
    const request = new Request(url, { method: incoming.method, headers: incoming.headers, ...(['GET', 'HEAD'].includes(incoming.method ?? '') ? {} : { body: Buffer.concat(chunks) }) });
    const response = await handle({ request, user: null });
    outgoing.writeHead(response.status, { ...Object.fromEntries(response.headers), 'cache-control': 'no-store' });
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    const status = error instanceof runtime.BackendError ? error.status : 500;
    const code = error instanceof runtime.BackendError ? error.code : 'local_failure';
    outgoing.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    outgoing.end(JSON.stringify({ error: code }));
  }
});

await new Promise<void>(resolve => server.listen(8787, '127.0.0.1', resolve));
process.env.RECORDS_LOCAL_API = `http://127.0.0.1:8787`;
console.log('本地后端已启动 http://127.0.0.1:8787（内存数据，重启即清空，不连云端）');
const stop = () => { server.close(() => process.exit(0)); };
process.once('SIGINT', stop); process.once('SIGTERM', stop);
```

同时把 `package.json` 的 `scripts` 补成（保留 starter 原有条目）：

```json
    "test": "node --test tests/",
    "dev:local": "node dev/local-backend.mts"
```

Task 1 只需 `functions/app.ts` 的最小版本（Task 9 会把它扩成完整路由装配），使本地后端有一个可运行的入口。`functions/app.ts`：

```ts
// 依赖注入只用于本地测试；functions/index.ts 仍保留 Deno.serve 与平台 SDK 装配。
import type { AppUser, AuthDeps, Db, HandlerCtx, StorageClient } from './types.ts';

export type Seed = { db: Db; storage: StorageClient; BackendError: AuthDeps['BackendError'] };

export function application(seed: Seed) {
  return async function handle(ctx: HandlerCtx): Promise<Response> {
    const pathname = new URL(ctx.request.url).pathname;
    if (pathname === '/api/health' && ctx.request.method === 'GET') return Response.json({ ok: true });
    throw new seed.BackendError('not_found', 404);
  };
}

export type { AppUser };
```

`HandlerCtx` 在 Task 1 尚未定义，因此在 Step 4a 的 `functions/types.ts` 末尾追加两行（与 Task 7 共用，追加后 Task 1 的测试仍需全绿）：

```ts
export type HandlerCtx = { request: Request; user: AppUser | null };
export type Route = (ctx: HandlerCtx) => Promise<Response>;
```

- [ ] **Step 7: 冒烟本地后端**

Run:

```bash
npm run dev:local & sleep 1; curl -s http://127.0.0.1:8787/api/health; curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8787/api/nope; kill %1
```

Expected: `{"ok":true}` 与 `404`（`/api/nope` 未注册，最小装配统一返回 `not_found`；本地后端的 catch 会把 `BackendError.status` 写进响应码）。同时验证 `{\"error\":\"not_found\"}` 不含堆栈。

- [ ] **Step 8: Commit**

```bash
cd /home/fenta/Desktop/qoder-program
git add plateau-rag-kb/package.json plateau-rag-kb/dev plateau-rag-kb/functions/types.ts plateau-rag-kb/functions/app.ts plateau-rag-kb/tests
git commit -m "Add knowledge base scaffold and local backend harness"
```

---

### Task 2: 向量内核（int8 量化 + 余弦 top-k）

**Files:**
- Create: `plateau-rag-kb/functions/lib/vector.ts`
- Test: `plateau-rag-kb/tests/vector.test.ts`

**Interfaces:**
- Consumes: 无（纯函数，不依赖 db/storage）。
- Produces:
  - `quantize(values: readonly number[]): { base64: string; scale: number; dim: number }`
  - `dequantize(base64: string, scale: number): Float64Array`
  - `cosine(a: ArrayLike<number>, b: ArrayLike<number>): number`（长度不等或零向量返回 `-1`）
  - `topK<T extends { id: string; vec: ArrayLike<number> }>(query: ArrayLike<number>, candidates: readonly T[], k: number): { id: string; score: number }[]`
  - `export const QUANT_SCHEME = 'int8_sym'`（写入 `chunks.quant_scheme`，重算时据此判定）

- [ ] **Step 1: 写失败的测试 `tests/vector.test.ts`**

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { quantize, dequantize, cosine, topK, QUANT_SCHEME } from '../functions/lib/vector.ts';

test('量化再反量化后与原向量的余弦不低于 0.999', () => {
  const vec = Array.from({ length: 1024 }, (_, i) => Math.sin(i / 7) * 0.31 + (i % 13) / 40);
  const q = quantize(vec);
  assert.equal(q.dim, 1024);
  assert.equal(QUANT_SCHEME, 'int8_sym');
  const back = dequantize(q.base64, q.scale);
  assert.equal(back.length, 1024);
  assert.ok(cosine(vec, back) >= 0.999, `cosine=${cosine(vec, back)}`);
});

test('base64 长度等于维度（每维 1 字节）', () => {
  const q = quantize([0.5, -0.25, 1, -1]);
  assert.equal(Buffer.from(q.base64, 'base64').length, 4);
  assert.deepEqual([...dequantize(q.base64, q.scale)].map(v => Math.round(v / q.scale)), [64, -32, 127, -127]);
});

test('cosine 边界：同向 1、正交 0、零向量 -1、长度不等 -1', () => {
  assert.ok(Math.abs(cosine([1, 2, 3], [2, 4, 6]) - 1) < 1e-9);
  assert.ok(Math.abs(cosine([1, 0], [0, 1])) < 1e-9);
  assert.equal(cosine([0, 0], [1, 1]), -1);
  assert.equal(cosine([1], [1, 2]), -1);
});

test('topK 按分数降序截断，且 k 大于候选数时返回全部', () => {
  const candidates = [
    { id: 'a', vec: [1, 0] }, { id: 'b', vec: [0.9, 0.1] }, { id: 'c', vec: [0, 1] },
  ];
  assert.deepEqual(topK([1, 0], candidates, 2), [{ id: 'a', score: 1 }, { id: 'b', score: cosine([1, 0], [0.9, 0.1]) }]);
  assert.equal(topK([1, 0], candidates, 9).length, 3);
  assert.deepEqual(topK([1, 0], [], 3), []);
});

test('空向量与非有限值直接抛错，不产出 NaN 入库', () => {
  assert.throws(() => quantize([]), /empty_vector/);
  assert.throws(() => quantize([0, 0, 0]), /degenerate_vector/);
  assert.throws(() => quantize([Number.NaN, 1]), /degenerate_vector/);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test tests/vector.test.ts`
Expected: FAIL，`Cannot find module .../functions/lib/vector.ts`。

- [ ] **Step 3: 实现 `functions/lib/vector.ts`**

```ts
export const QUANT_SCHEME = 'int8_sym';

export function quantize(values: readonly number[]): { base64: string; scale: number; dim: number } {
  if (values.length === 0) throw new Error('empty_vector');
  let max = 0;
  for (const value of values) {
    const abs = Math.abs(value);
    if (!Number.isFinite(abs)) throw new Error('degenerate_vector');
    if (abs > max) max = abs;
  }
  if (max === 0) throw new Error('degenerate_vector');
  const scale = max / 127;
  let binary = '';
  for (const value of values) {
    const q = Math.max(-127, Math.min(127, Math.round(value / scale)));
    binary += String.fromCharCode(q < 0 ? q + 256 : q);
  }
  return { base64: btoa(binary), scale, dim: values.length };
}

export function dequantize(base64: string, scale: number): Float64Array {
  const binary = atob(base64);
  const out = new Float64Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    const unsigned = binary.charCodeAt(i);
    out[i] = (unsigned > 127 ? unsigned - 256 : unsigned) * scale;
  }
  return out;
}

export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length || a.length === 0) return -1;
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i], y = b[i];
    dot += x * y; normA += x * x; normB += y * y;
  }
  if (normA === 0 || normB === 0) return -1;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function topK<T extends { id: string; vec: ArrayLike<number> }>(
  query: ArrayLike<number>, candidates: readonly T[], k: number,
): { id: string; score: number }[] {
  return candidates
    .map(candidate => ({ id: candidate.id, score: cosine(query, candidate.vec) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(0, k));
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test tests/vector.test.ts`
Expected: PASS，5 个测试全绿。

- [ ] **Step 5: Commit**

```bash
git add plateau-rag-kb/functions/lib/vector.ts plateau-rag-kb/tests/vector.test.ts
git commit -m "Add int8 vector quantization and cosine top-k kernel"
```

---

### Task 3: token 估算与法规分片器（≤500 token，保留条号）

**Files:**
- Create: `plateau-rag-kb/functions/lib/tokenize.ts`
- Create: `plateau-rag-kb/functions/lib/split-law.ts`
- Test: `plateau-rag-kb/tests/split-law.test.ts`

**Interfaces:**
- Consumes: 无。
- Produces:
  - `estimateTokens(text: string): number`（中文按字计、其余按词 ×1.3 上取整；只用于预算控制，不宣称等于上游 tokenizer）
  - `const CHUNK_TOKEN_BUDGET = 500`
  - `type LawArticle = { articleNo: string; text: string }`
  - `type LawSource = { title: string; docNumber: string; effectiveOn: string; sourceUrl: string; articles: readonly LawArticle[] }`
  - `type LawSegment = { ord: number; articleNo: string; text: string; tokens: number }`
  - `splitLaw(source: LawSource, budget?: number): LawSegment[]`（分片自带 `《标题》第X条 ` 前缀，保证嵌入看到文档上下文）

- [ ] **Step 1: 写失败的测试 `tests/split-law.test.ts`**

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateTokens } from '../functions/lib/tokenize.ts';
import { splitLaw, CHUNK_TOKEN_BUDGET } from '../functions/lib/split-law.ts';

const meta = {
  title: '中华人民共和国湿地保护法', docNumber: '主席令第一一六号',
  effectiveOn: '2022-06-01', sourceUrl: 'https://example.gov.cn/wetland',
};
const shortLaw = { ...meta, articles: [
  { articleNo: '第一条', text: '为了保护湿地，改善生态环境，根据宪法，制定本法。' },
  { articleNo: '第二条', text: '本法所称湿地，是指具有特定生态功能的自然水域。' },
] };
const longLaw = { ...meta, articles: [
  shortLaw.articles[0],
  { articleNo: '第二条', text: `本法所称湿地，是指具有特定生态功能的自然水域。${'延伸表述用于压测预算。'.repeat(120)}` },
] };

test('estimateTokens 中文按字、英文按词放大', () => {
  assert.equal(estimateTokens('湿地保护法'), 5);
  assert.equal(estimateTokens(''), 0);
  assert.equal(estimateTokens('wetland protection law'), 4);
});

test('短条款每条一片，ord 连续且带文档前缀', () => {
  const segments = splitLaw(shortLaw);
  assert.equal(segments.length, 2);
  assert.deepEqual(segments.map(s => s.articleNo), ['第一条', '第二条']);
  assert.deepEqual(segments.map(s => s.ord), [0, 1]);
  assert.ok(segments[0].text.startsWith('《中华人民共和国湿地保护法》第一条 '));
  assert.ok(segments.every(s => s.tokens === estimateTokens(s.text)));
});

test('超预算的条按句切成多片，全部 ≤ 预算且保留条号', () => {
  const segments = splitLaw(longLaw);
  assert.ok(segments.length > 2, '长条应产生多片');
  assert.ok(segments.every(s => s.tokens <= CHUNK_TOKEN_BUDGET), JSON.stringify(segments.map(s => s.tokens)));
  const second = segments.filter(s => s.articleNo === '第二条');
  assert.ok(second.length >= 2);
  assert.ok(second.every(s => s.text.includes('第二条')));
  assert.ok(second[0].text.includes('自然水域'));
});

test('budget 下调后仍全量覆盖，ord 全局唯一且文本不丢', () => {
  const segments = splitLaw(longLaw, 120);
  assert.ok(segments.every(s => s.tokens <= 120));
  assert.equal(new Set(segments.map(s => s.ord)).size, segments.length);
  const joined = segments.filter(s => s.articleNo === '第二条').map(s => s.text).join('');
  assert.ok(joined.includes('自然水域'));
  assert.ok(joined.includes('延伸表述'));
});

test('空文本条目被跳过；预算过小直接拒绝而不是产生超界分片', () => {
  assert.deepEqual(splitLaw({ ...meta, articles: [{ articleNo: '第一条', text: '   ' }] }), []);
  assert.throws(() => splitLaw(shortLaw, 20), /chunk_budget_too_small/);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test tests/split-law.test.ts`
Expected: FAIL，`Cannot find module .../functions/lib/tokenize.ts`。

- [ ] **Step 3: 实现 `functions/lib/tokenize.ts` 与 `functions/lib/split-law.ts`**

`functions/lib/tokenize.ts`：

```ts
const CJK = /[\u3000-\u303F\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/;

export function estimateTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0; const rest: string[] = [];
  for (const char of text) {
    if (CJK.test(char)) cjk += 1; else rest.push(char);
  }
  const words = rest.join('').split(/\s+/).filter(Boolean).length;
  return cjk + Math.ceil(words * 1.3);
}
```

`functions/lib/split-law.ts`：

```ts
import { estimateTokens } from './tokenize.ts';

export const CHUNK_TOKEN_BUDGET = 500;
export type LawArticle = { articleNo: string; text: string };
export type LawSource = {
  title: string; docNumber: string; effectiveOn: string; sourceUrl: string;
  articles: readonly LawArticle[];
};
export type LawSegment = { ord: number; articleNo: string; text: string; tokens: number };

function sentences(text: string): string[] {
  const parts = text.replace(/\s+/g, ' ').match(/[^。；！？]+[。；！？]?/g) ?? [];
  return parts.map(part => part.trim()).filter(Boolean);
}

const MIN_BUDGET = 50;

export function splitLaw(source: LawSource, budget: number = CHUNK_TOKEN_BUDGET): LawSegment[] {
  if (budget < MIN_BUDGET) throw new Error('chunk_budget_too_small');
  const segments: LawSegment[] = [];
  let ord = 0;
  const emit = (articleNo: string, text: string): void => {
    const trimmed = text.trimEnd();
    segments.push({ ord: ord++, articleNo, text: trimmed, tokens: estimateTokens(trimmed) });
  };

  for (const article of source.articles) {
    const body = article.text.replace(/\s+/g, ' ').trim();
    if (!body) continue;
    const prefix = `《${source.title}》${article.articleNo} `;
    const whole = prefix + body;
    if (estimateTokens(whole) <= budget) {
      emit(article.articleNo, whole);
      continue;
    }
    let current = prefix;
    for (const sentence of sentences(body)) {
      let piece = sentence;
      // 单句本身就超预算（法律文本少见但存在）：按字符窗口硬切，保证任何一片都不越界。
      while (estimateTokens(prefix + piece) > budget && piece.length > 0) {
        let cut = 1;
        while (cut < piece.length && estimateTokens(prefix + piece.slice(0, cut + 1)) <= budget) cut += 1;
        if (current !== prefix) { emit(article.articleNo, current); current = prefix; }
        emit(article.articleNo, prefix + piece.slice(0, cut));
        piece = piece.slice(cut);
      }
      if (current !== prefix && estimateTokens(current + piece) > budget) {
        emit(article.articleNo, current);
        current = prefix;
      }
      current += piece;
    }
    if (current !== prefix) emit(article.articleNo, current);
  }
  return segments;
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test tests/split-law.test.ts`
Expected: PASS，5 个测试全绿。若「超预算的条按句切成多片」失败，先打印 `segments.map(s => s.tokens)` 定位是句子贪心装填还是字符硬切分支的问题，再改；不得通过放宽断言让它通过。

- [ ] **Step 5: 与预算常量对齐的守卫测试（追加到 `tests/split-law.test.ts` 末尾）**

```ts
test('默认预算不超过上游单条 512 token 的官方表述', async () => {
  const { CHUNK_TOKEN_BUDGET: budget } = await import('../functions/lib/split-law.ts');
  assert.ok(budget <= 500 && budget > 0);
});
```

Run: `node --test tests/split-law.test.ts`
Expected: PASS（6 个）。

- [ ] **Step 6: Commit**

```bash
git add plateau-rag-kb/functions/lib/tokenize.ts plateau-rag-kb/functions/lib/split-law.ts plateau-rag-kb/tests/split-law.test.ts
git commit -m "Add law splitter with token budget and article anchors"
```

---

### Task 4: 迁移文件 `migrations/001_init.sql`（含 reviewer 约束与检索索引）

**Files:**
- Create: `plateau-rag-kb/migrations/001_init.sql`
- Test: `plateau-rag-kb/tests/schema.test.ts`

**Interfaces:**
- Consumes: 无运行时依赖（文件是纯 SQL 文本，云端 `apply_database_migration` 属 GATED）。
- Produces: 表名与列名契约，Task 6/7/8/10 的路由与查询全部按此列名书写：
  `app_users(id, username, password_json, role, status, created_at)`、
  `invite_codes(code_hash, created_by, used_by, expires_at, created_at)`、
  `app_sessions(token_hash, user_id, expires_at, created_at)`、
  `documents(id, owner_id, title, doc_number, category, jurisdiction, effective_on, source_url, status, fingerprint, created_at, updated_at)`、
  `chunks(id, doc_id, ord, article_no, text, token_count, embedding, dim, quant_scale, quant_scheme, model, category, protect_level, region, taxon_group, source_url, doc_number, effective_on, fingerprint, created_at)`、
  `ingest_jobs(id, doc_id, status, total, done, error_code, idempotency_key, created_at, updated_at)`、
  `qa_logs(id, user_id, question, hit_chunk_ids, refused, created_at)`、
  `rate_limits(key, window, count, updated_at)`

- [ ] **Step 1: 写失败的测试 `tests/schema.test.ts`**

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../migrations/001_init.sql', import.meta.url), 'utf8');

test('本计划需要的表全部创建', () => {
  for (const table of ['app_users', 'invite_codes', 'app_sessions', 'documents', 'chunks', 'ingest_jobs', 'qa_logs', 'rate_limits']) {
    assert.match(sql, new RegExp(`create table if not exists ${table}\\b`, 'i'), `缺少表 ${table}`);
  }
});

test('role 检查约束包含 reviewer', () => {
  assert.match(sql, /role\s+text[^,]*,\s*constraint\s+app_users_role_check\s+check\s*\(role\s+in\s*\('admin',\s*'reviewer',\s*'ranger'\)/i);
});

test('chunks 具备预筛元数据列与三个索引 + 唯一约束', () => {
  for (const column of ['category', 'protect_level', 'region', 'taxon_group']) {
    assert.match(sql, new RegExp(`\\b${column}\\s+text`, 'i'), `chunks 缺元数据列 ${column}`);
  }
  assert.match(sql, /create index if not exists chunks_doc_ord on chunks \(doc_id, ord\)/i);
  assert.match(sql, /create index if not exists chunks_category on chunks \(category\)/i);
  assert.match(sql, /create index if not exists chunks_metadata_filter on chunks \(category, protect_level, region, taxon_group\)/i);
  assert.match(sql, /constraint chunks_doc_ord_unique unique \(doc_id, ord\)/i);
});

test('向量与溯源列齐备，幂等键唯一', () => {
  for (const column of ['embedding', 'dim', 'quant_scale', 'quant_scheme', 'model', 'fingerprint', 'source_url', 'doc_number', 'effective_on', 'article_no', 'token_count']) {
    assert.match(sql, new RegExp(`\\b${column}\\s`, 'i'), `chunks 缺列 ${column}`);
  }
  assert.match(sql, /create unique index if not exists documents_fingerprint_unique on documents \(fingerprint\)/i);
  assert.match(sql, /create unique index if not exists ingest_jobs_idempotency_unique on ingest_jobs \(idempotency_key\)/i);
});

test('不使用 provider 专有语法与凭据字符串', () => {
  assert.doesNotMatch(sql, /vector\(|pgvector|uuid_generate_v4|gen_random_uuid|create extension/i);
  assert.doesNotMatch(sql, /password\s*=\s*'|api[_-]?key\s*=\s*'/i);
  assert.match(sql, /^-- 所有主键由 Function 侧生成/i);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test tests/schema.test.ts`
Expected: FAIL，`ENOENT: no such file or directory ... migrations/001_init.sql`。

- [ ] **Step 3: 实现 `migrations/001_init.sql`**

```sql
-- 所有主键由 Function 侧生成 UUID 文本，不使用 provider 专有函数；无扩展、无 pgvector。
-- 本文件放在 Function 目录之外，不进入上传包（平台 function-backend 文档要求）。

create table if not exists app_users (
  id text primary key,
  username text not null,
  password_json text not null,
  role text not null default 'ranger',
  status text not null default 'active',
  created_at text not null,
  constraint app_users_username_unique unique (username),
  constraint app_users_role_check check (role in ('admin', 'reviewer', 'ranger')),
  constraint app_users_status_check check (status in ('active', 'disabled'))
);

create table if not exists invite_codes (
  code_hash text primary key,
  created_by text not null,
  used_by text,
  expires_at text not null,
  created_at text not null
);
create index if not exists invite_codes_used_by on invite_codes (used_by);

create table if not exists app_sessions (
  token_hash text primary key,
  user_id text not null,
  expires_at text not null,
  created_at text not null
);
create index if not exists app_sessions_user on app_sessions (user_id);
create index if not exists app_sessions_expiry on app_sessions (expires_at);

create table if not exists documents (
  id text primary key,
  owner_id text,
  title text not null,
  doc_number text not null default '',
  category text not null,
  jurisdiction text not null default 'national',
  effective_on text not null default '',
  source_url text not null default '',
  status text not null default 'draft',
  fingerprint text not null,
  created_at text not null,
  updated_at text not null
);
create unique index if not exists documents_fingerprint_unique on documents (fingerprint);
create index if not exists documents_category on documents (category);

create table if not exists chunks (
  id text primary key,
  doc_id text not null,
  ord integer not null,
  article_no text not null default '',
  text text not null,
  token_count integer not null,
  embedding text not null,
  dim integer not null,
  quant_scale double precision not null,
  quant_scheme text not null default 'int8_sym',
  model text not null,
  category text not null default 'other',
  protect_level text not null default '',
  region text not null default '',
  taxon_group text not null default '',
  source_url text not null default '',
  doc_number text not null default '',
  effective_on text not null default '',
  fingerprint text not null,
  created_at text not null,
  constraint chunks_doc_ord_unique unique (doc_id, ord)
);
create index if not exists chunks_doc_ord on chunks (doc_id, ord);
create index if not exists chunks_category on chunks (category);
create index if not exists chunks_metadata_filter on chunks (category, protect_level, region, taxon_group);

create table if not exists ingest_jobs (
  id text primary key,
  doc_id text not null,
  status text not null default 'pending',
  total integer not null default 0,
  done integer not null default 0,
  error_code text not null default '',
  idempotency_key text not null,
  created_at text not null,
  updated_at text not null
);
create unique index if not exists ingest_jobs_idempotency_unique on ingest_jobs (idempotency_key);
create index if not exists ingest_jobs_doc on ingest_jobs (doc_id);

-- 提问留痕（spec §3）：只存问题原文与命中片段 id，不存回答正文。
create table if not exists qa_logs (
  id text primary key,
  user_id text not null,
  question text not null,
  hit_chunk_ids text not null default '',
  refused boolean not null default false,
  created_at text not null
);
create index if not exists qa_logs_user_window on qa_logs (user_id, created_at);

-- 登录/问答限速计数（spec §9）。平台无事务，读写非原子：只用于「明显滥用」阈值，不做强一致配额。
create table if not exists rate_limits (
  key text primary key,
  window text not null,
  count integer not null default 0,
  updated_at text not null
);
```

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test tests/schema.test.ts`
Expected: PASS，5 个测试全绿。

- [ ] **Step 5: SQL 语法静态核对（本机无 provider 客户端，只做词法核对）**

Run: `grep -c 'if not exists' migrations/001_init.sql && grep -c 'create table' migrations/001_init.sql`
Expected: 前者 `19`（8 张表 + 11 条索引），后者 `8`。**真实建表是否被 provider 接受属 GATED 检查**，只能在 Task 11 Step 3 经 `apply_database_migration` 验证，届时把结果写回运维说明。

- [ ] **Step 6: Commit**

```bash
git add plateau-rag-kb/migrations/001_init.sql plateau-rag-kb/tests/schema.test.ts
git commit -m "Add initial schema for accounts, documents and chunks"
```

---

### Task 5: SiliconFlow 适配层（批量 ≤32、错误脱敏、型号集中）

**Files:**
- Create: `plateau-rag-kb/functions/config/models.ts`
- Create: `plateau-rag-kb/functions/lib/provider/siliconflow.ts`
- Test: `plateau-rag-kb/tests/siliconflow.test.ts`

**Interfaces:**
- Consumes: `BackendError`（Task 1 的 `MemoryError` 同形：`new BackendError(code, status)`）。
- Produces:
  - `MODELS: { baseUrl: string; embedding: { model: string; dimensions: number; batchLimit: number; maxInputTokens: number }; chat: { primary: string; light: string } }`
  - `createEmbeddings(deps: { fetchImpl: typeof fetch; apiKey: string | null; BackendError: Ctor }): { embed(texts: readonly string[], signal?: AbortSignal): Promise<{ vector: number[] }[]> }`
  - `createChat(deps: { fetchImpl: typeof fetch; apiKey: string | null; BackendError: Ctor }): { complete(args: { model: string; messages: readonly { role: string; content: string }[]; maxTokens?: number; signal?: AbortSignal }): Promise<string>; stream(args: 同 complete): AsyncIterable<string> }`
  - `listModels(deps: 同 createEmbeddings): () => Promise<string[]>`（Task 11 Step 6 核对型号用）

- [ ] **Step 1: 写失败的测试 `tests/siliconflow.test.ts`**

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { MODELS } from '../functions/config/models.ts';
import { createEmbeddings, createChat, listModels } from '../functions/lib/provider/siliconflow.ts';
import { MemoryError } from '../dev/memory-runtime.ts';

function fetchStub(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = async (input: string, init: RequestInit = {}) => {
    calls.push({ url: String(input), init });
    return handler(String(input), init);
  };
  return { impl: impl as unknown as typeof fetch, calls };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('MODELS 锁定官方核实参数', () => {
  assert.equal(MODELS.baseUrl, 'https://api.siliconflow.com/v1');
  assert.deepEqual(MODELS.embedding, { model: 'Qwen/Qwen3-Embedding-8B', dimensions: 1024, batchLimit: 32, maxInputTokens: 500 });
  assert.ok(MODELS.chat.primary && MODELS.chat.light);
});

test('40 条文本切成两批 32 + 8，按 index 对齐后原序返回', async () => {
  const { impl, calls } = fetchStub((_url, init) => {
    const body = JSON.parse(String(init.body)) as { input: string[] };
    return json({ data: body.input.map((text, index) => ({ index, embedding: new Array(MODELS.embedding.dimensions).fill(Number(text)) })) });
  });
  const client = createEmbeddings({ fetchImpl: impl, apiKey: 'k', BackendError: MemoryError as never });
  const out = await client.embed(Array.from({ length: 40 }, (_, i) => String(i)));
  assert.equal(calls.length, 2);
  assert.equal(out.length, 40);
  out.forEach((item, i) => {
    assert.equal(item.vector.length, MODELS.embedding.dimensions);
    assert.equal(item.vector[0], i);
  });
});

test('超过 32 的批量在客户端侧分片，任何一次请求都不超过 batchLimit', async () => {
  const { impl, calls } = fetchStub((_url, init) => {
    const body = JSON.parse(String(init.body)) as { input: string[] };
    return json({ data: body.input.map((_text, index) => ({ index, embedding: new Array(MODELS.embedding.dimensions).fill(0.1) })) });
  });
  await createEmbeddings({ fetchImpl: impl, apiKey: 'k', BackendError: MemoryError as never }).embed(Array.from({ length: 100 }, (_, i) => `t${i}`));
  assert.deepEqual(calls.map(c => (JSON.parse(String(c.init.body)) as { input: string[] }).input.length), [32, 32, 32, 4]);
});

test('响应 index 缺失或数量不符 → model_bad_response 503，且不外泄上游体', async () => {
  const { impl } = fetchStub(() => json({ data: [{ embedding: [1] }] }));
  const client = createEmbeddings({ fetchImpl: impl, apiKey: 'k', BackendError: MemoryError as never });
  await assert.rejects(client.embed(['a', 'b']), (error: Error & { code: string; status: number }) => {
    assert.equal(error.code, 'model_bad_response'); assert.equal(error.status, 503);
    assert.equal(error.message, 'model_bad_response');
    return true;
  });
});

test('429 → model_rate_limited 429；500 → model_unavailable 503；401 → model_access_denied 503', async () => {
  const codes: [number, string][] = [[429, 'model_rate_limited'], [500, 'model_unavailable'], [401, 'model_access_denied']];
  for (const [status, expected] of codes) {
    const { impl } = fetchStub(() => json({ error: { message: 'secret upstream detail' } }, status));
    const client = createEmbeddings({ fetchImpl: impl, apiKey: 'k', BackendError: MemoryError as never });
    await assert.rejects(client.embed(['a']), (error: Error & { code: string }) => {
      assert.equal(error.code, expected);
      assert.ok(!error.message.includes('secret upstream detail'));
      return true;
    });
  }
});

test('无密钥 → model_not_configured 503，且不发起请求', async () => {
  const { impl, calls } = fetchStub(() => json({}));
  await assert.rejects(
    createEmbeddings({ fetchImpl: impl, apiKey: null, BackendError: MemoryError as never }).embed(['a']),
    (error: Error & { code: string; status: number }) => { assert.equal(error.code, 'model_not_configured'); assert.equal(error.status, 503); return true; },
  );
  assert.equal(calls.length, 0);
});

test('chat.complete 走非流式并返回内容；密钥只出现在 Authorization 头', async () => {
  const { impl, calls } = fetchStub(() => json({ choices: [{ message: { content: '答案 [1]' } }] }));
  const out = await createChat({ fetchImpl: impl, apiKey: 'secret-key', BackendError: MemoryError as never })
    .complete({ model: 'm', messages: [{ role: 'user', content: '问' }] });
  assert.equal(out, '答案 [1]');
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers.authorization, 'Bearer secret-key');
  assert.ok(!String(calls[0].init.body).includes('secret-key'), '请求体不得包含密钥');
  assert.equal((JSON.parse(String(calls[0].init.body)) as { stream: boolean }).stream, false);
});

test('chat.stream 解析 SSE data 行、忽略 [DONE] 与非 data 行', async () => {
  const sse = ['data: {"choices":[{"delta":{"content":"湿"}}]}\n\n', 'data: {"choices":[{"delta":{"content":"地"}}]}\n\n',
    ': keep-alive\n\n', 'data: [DONE]\n\n'].join('');
  const { impl } = fetchStub(() => new Response(sse, { headers: { 'content-type': 'text/event-stream' } }));
  const chunks: string[] = [];
  for await (const piece of createChat({ fetchImpl: impl, apiKey: 'k', BackendError: MemoryError as never })
    .stream({ model: 'm', messages: [{ role: 'user', content: '问' }] })) chunks.push(piece);
  assert.equal(chunks.join(''), '湿地');
});

test('listModels 取 data[].id', async () => {
  const { impl } = fetchStub(() => json({ data: [{ id: 'A' }, { id: 'B' }] }));
  assert.deepEqual(await listModels({ fetchImpl: impl, apiKey: 'k', BackendError: MemoryError as never })(), ['A', 'B']);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test tests/siliconflow.test.ts`
Expected: FAIL，`Cannot find module .../functions/config/models.ts`。

- [ ] **Step 3: 实现 `functions/config/models.ts`**

```ts
// 唯一的模型可变点：换型号或换平台只改这里（spec §2 适配层原则）。
export const MODELS = {
  baseUrl: 'https://api.siliconflow.com/v1',
  embedding: { model: 'Qwen/Qwen3-Embedding-8B', dimensions: 1024, batchLimit: 32, maxInputTokens: 500 },
  // 以下两项为默认候选，Task 11 Step 6 必须用 GET /v1/models 核对存在性后才可放量。
  chat: { primary: 'Qwen/Qwen2.5-72B-Instruct', light: 'Qwen/Qwen2-7B-Instruct' },
} as const;
```

- [ ] **Step 4: 实现 `functions/lib/provider/siliconflow.ts`**

```ts
import { MODELS } from '../../config/models.ts';
import type { Ctor } from '../../types.ts';

type Deps = { fetchImpl: typeof fetch; apiKey: string | null; BackendError: Ctor };
type ChatArgs = { model: string; messages: readonly { role: string; content: string }[]; maxTokens?: number; signal?: AbortSignal };

function guard(deps: Deps): void {
  if (!deps.apiKey) throw new deps.BackendError('model_not_configured', 503);
}

/** 上游状态码 → 本机对外错误码；上游响应体一律丢弃。 */
function upstreamCode(status: number): { code: string; status: number } {
  if (status === 429) return { code: 'model_rate_limited', status: 429 };
  if (status === 401 || status === 403) return { code: 'model_access_denied', status: 503 };
  if (status >= 500) return { code: 'model_unavailable', status: 503 };
  return { code: 'model_bad_request', status: 503 };
}

async function post(deps: Deps, path: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<Response> {
  guard(deps);
  let response: Response;
  try {
    response = await deps.fetchImpl(`${MODELS.baseUrl}${path}`, {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${deps.apiKey}` },
      body: JSON.stringify(body),
    });
  } catch { throw new deps.BackendError('model_unavailable', 503); }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    const failure = upstreamCode(response.status);
    throw new deps.BackendError(failure.code, failure.status);
  }
  return response;
}

export function createEmbeddings(deps: Deps) {
  async function batch(texts: readonly string[], signal?: AbortSignal): Promise<number[][]> {
    const response = await post(deps, '/embeddings', {
      model: MODELS.embedding.model, input: [...texts],
      dimensions: MODELS.embedding.dimensions, encoding_format: 'float',
    }, signal);
    const payload = await response.json().catch(() => null) as { data?: { index?: number; embedding?: number[] }[] } | null;
    const items = payload?.data;
    if (!Array.isArray(items) || items.length !== texts.length) throw new deps.BackendError('model_bad_response', 503);
    const ordered: number[][] = new Array(texts.length);
    items.forEach((item, position) => {
      const index = Number.isInteger(item.index) ? item.index as number : position;
      if (!Array.isArray(item.embedding) || index < 0 || index >= texts.length) throw new deps.BackendError('model_bad_response', 503);
      ordered[index] = item.embedding;
    });
    if (ordered.some(vector => !Array.isArray(vector) || vector.length !== MODELS.embedding.dimensions)) {
      throw new deps.BackendError('model_bad_response', 503);
    }
    return ordered;
  }
  return {
    async embed(texts: readonly string[], signal?: AbortSignal): Promise<{ vector: number[] }[]> {
      guard(deps);
      if (texts.some(text => typeof text !== 'string' || text.length === 0)) throw new deps.BackendError('model_bad_request', 503);
      const out: { vector: number[] }[] = [];
      for (let start = 0; start < texts.length; start += MODELS.embedding.batchLimit) {
        const slice = texts.slice(start, start + MODELS.embedding.batchLimit);
        for (const vector of await batch(slice, signal)) out.push({ vector });
      }
      return out;
    },
  };
}

export function createChat(deps: Deps) {
  const bodyFor = (args: ChatArgs, stream: boolean) => ({
    model: args.model, messages: [...args.messages], stream,
    max_tokens: args.maxTokens ?? 1200, temperature: 0.2,
  });
  return {
    async complete(args: ChatArgs): Promise<string> {
      const response = await post(deps, '/chat/completions', bodyFor(args, false), args.signal);
      const payload = await response.json().catch(() => null) as { choices?: { message?: { content?: string } }[] } | null;
      const content = payload?.choices?.[0]?.message?.content;
      if (typeof content !== 'string') throw new deps.BackendError('model_bad_response', 503);
      return content;
    },
    async *stream(args: ChatArgs): AsyncGenerator<string> {
      guard(deps);
      let response: Response;
      try {
        response = await deps.fetchImpl(`${MODELS.baseUrl}/chat/completions`, {
          method: 'POST', signal: args.signal,
          headers: { 'content-type': 'application/json', authorization: `Bearer ${deps.apiKey}`, accept: 'text/event-stream' },
          body: JSON.stringify(bodyFor(args, true)),
        });
      } catch { throw new deps.BackendError('model_unavailable', 503); }
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        const failure = upstreamCode(response.status);
        throw new deps.BackendError(failure.code, failure.status);
      }
      if (!response.body) throw new deps.BackendError('model_bad_response', 503);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let boundary = buffer.indexOf('\n\n');
        while (boundary >= 0) {
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          for (const line of block.split('\n')) {
            if (!line.startsWith('data:')) continue;
            const data = line.slice(5).trim();
            if (data === '[DONE]') { await reader.cancel().catch(() => {}); return; }
            try {
              const parsed = JSON.parse(data) as { choices?: { delta?: { content?: string } }[] };
              const piece = parsed?.choices?.[0]?.delta?.content;
              if (typeof piece === 'string' && piece) yield piece;
            } catch { /* 忽略心跳行与无法解析的片段 */ }
          }
          boundary = buffer.indexOf('\n\n');
        }
      }
    },
  };
}

export function listModels(deps: Deps) {
  return async (): Promise<string[]> => {
    guard(deps);
    const response = await deps.fetchImpl(`${MODELS.baseUrl}/models`, { headers: { authorization: `Bearer ${deps.apiKey}` } });
    if (!response.ok) throw new deps.BackendError(response.status === 429 ? 'model_rate_limited' : 'model_unavailable', response.status === 429 ? 429 : 503);
    const payload = await response.json().catch(() => null) as { data?: { id?: string }[] } | null;
    return (payload?.data ?? []).map(item => item.id).filter((id): id is string => typeof id === 'string');
  };
}
```

- [ ] **Step 5: 跑测试确认通过**

Run: `node --test tests/siliconflow.test.ts`
Expected: PASS，9 个测试全绿。`chat.stream` 用 `async *stream()` 异步生成器方法，`for await` 直接可用；若断言数量不符，先确认批量分片是按 `MODELS.embedding.batchLimit` 而不是硬编码数字。

- [ ] **Step 6: 类型收敛检查（无 Deno 情况下的替代验证）**

Run: `npx tsc --noEmit -p tsconfig.json`（starter 的 tsconfig 只覆盖 `src`；把 `functions/**/*.ts` 与 `dev/**/*.ts` 临时加入 `include` 后运行，确认零错误再还原 tsconfig——这一步替代 `deno check`，后者本机不可用）。
Expected: 零类型错误。`npm run check:function`（需 Deno）在本机**不执行**，在交付说明里记为 not-run。

- [ ] **Step 7: Commit**

```bash
git add plateau-rag-kb/functions/config plateau-rag-kb/functions/lib/provider plateau-rag-kb/tests/siliconflow.test.ts
git commit -m "Add SiliconFlow provider adapter with batching and redaction"
```

---

### Task 6: 账号体系（PBKDF2、会话、邀请码、角色谓词）

**Files:**
- Create: `plateau-rag-kb/functions/auth/password.ts`
- Create: `plateau-rag-kb/functions/auth/session.ts`
- Create: `plateau-rag-kb/functions/auth/roles.ts`
- Create: `plateau-rag-kb/functions/auth/invites.ts`
- Test: `plateau-rag-kb/tests/auth.test.ts`

**Interfaces:**
- Consumes: `MemoryRuntime.db`（Task 1）、`AppRole` / `Ctor` / `Db` / `AuthDeps` / `AppUser`（Task 1 Step 4a 的 `functions/types.ts`）。
- Produces:
  - `functions/auth/roles.ts`：`export type { AppRole }`（从 `../types.ts` 转出，避免两处定义）、`REVIEW_ROLES: readonly AppRole[] = ['admin','reviewer']`、`ADMIN_ONLY: readonly AppRole[] = ['admin']`、`ALL_ROLES: readonly AppRole[] = ['admin','reviewer','ranger']`、`requireRole<T extends { role: AppRole }>(user: T | null, allowed: readonly AppRole[], BackendError: Ctor): T` → 未登录 `login_required` 401，角色不符 `forbidden` 403
  - `hashPassword(password: string): Promise<PasswordRecord>`、`verifyPassword(record: PasswordRecord, password: string): Promise<boolean>`、`validatePasswordStrength` / `validateUsername`；`type PasswordRecord = { algo: 'pbkdf2_sha256'; iterations: number; salt: string; hash: string }`
  - `functions/auth/session.ts`：`hashToken(value: string): Promise<string>`（SHA-256 hex）、`SESSION_COOKIE`、`SESSION_TTL_HOURS`、`readSessionToken(cookieHeader?: string | null): string | null`、`createSession(db, deps: AuthDeps, userId, ttlHours?): Promise<{ token: string; cookie: string }>`、`resolveSession(db, deps: AuthDeps, cookieHeader?): Promise<AppUser | null>`、`requireAppUser(db, deps: AuthDeps, request): Promise<AppUser>`
  - `functions/auth/invites.ts`：`createInviteCode(db, deps: AuthDeps, admin: AppUser): Promise<string>`（明文只返回一次；内部 `requireRole(admin, ADMIN_ONLY)`）、`redeemInviteCode(db, deps: AuthDeps, code, username, password): Promise<{ id: string }>`

- [ ] **Step 1: 写失败的测试 `tests/auth.test.ts`**

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryRuntime } from '../dev/memory-runtime.ts';
import { hashPassword, verifyPassword } from '../functions/auth/password.ts';
import { createSession, readSessionToken, resolveSession, requireAppUser, hashToken } from '../functions/auth/session.ts';
import { requireRole, REVIEW_ROLES, ADMIN_ONLY, ALL_ROLES } from '../functions/auth/roles.ts';
import { createInviteCode, redeemInviteCode } from '../functions/auth/invites.ts';

const TABLES = ['app_users', 'invite_codes', 'app_sessions', 'documents', 'chunks', 'ingest_jobs'];
const fresh = () => {
  const runtime = createMemoryRuntime({ tables: TABLES });
  return { runtime, deps: { BackendError: runtime.BackendError as never, now: () => new Date('2026-11-16T00:00:00Z') } };
};
const adminOf = (id: string): { id: string; username: string; role: 'admin' } => ({ id, username: 'plateau-admin', role: 'admin' });

test('密码哈希随机盐、可验证、错误口令不通过，密文不含明文', async () => {
  const a = await hashPassword('湿地保护法2026');
  const b = await hashPassword('湿地保护法2026');
  assert.notEqual(a.salt, b.salt);
  assert.equal(a.algo, 'pbkdf2_sha256');
  assert.equal(a.iterations, 210000);
  assert.ok(!JSON.stringify(a).includes('湿地保护法2026'));
  assert.equal(await verifyPassword(a, '湿地保护法2026'), true);
  assert.equal(await verifyPassword(a, '湿地保护法2027'), false);
});

test('会话：签发后凭 cookie 解析出用户，过期即失效', async () => {
  const { runtime, deps } = fresh();
  await runtime.db.from('app_users').insert({ id: 'u1', username: 'plateau-admin', role: 'admin', status: 'active' });
  const { token, cookie } = await createSession(runtime.db, deps, 'u1', 24);
  assert.equal(readSessionToken(cookie), token);
  const user = await resolveSession(runtime.db, deps, `other=1; ${cookie}`);
  assert.deepEqual(user, { id: 'u1', username: 'plateau-admin', role: 'admin' });
  const expired = new Date('2026-11-14T00:00:00Z').toISOString();
  await runtime.db.from('app_sessions').update({ expires_at: expired }).eq('token_hash', await hashToken(token));
  assert.equal(await resolveSession(runtime.db, deps, cookie), null);
});

test('会话库内只存哈希，明文 token 与 cookie 不落库', async () => {
  const { runtime, deps } = fresh();
  await runtime.db.from('app_users').insert({ id: 'u2', username: 'ranger-a', role: 'ranger', status: 'active' });
  const { token } = await createSession(runtime.db, deps, 'u2');
  assert.ok(!JSON.stringify(runtime.tables.app_sessions).includes(token));
});

test('停用账号的会话立即失效；requireAppUser 未登录抛 login_required 401', async () => {
  const { runtime, deps } = fresh();
  await runtime.db.from('app_users').insert({ id: 'u3', username: 'x', role: 'ranger', status: 'active' });
  const { cookie } = await createSession(runtime.db, deps, 'u3');
  await runtime.db.from('app_users').update({ status: 'disabled' }).eq('id', 'u3');
  assert.equal(await resolveSession(runtime.db, deps, cookie), null);
  await assert.rejects(requireAppUser(runtime.db, deps, new Request('http://x/api/qa', { method: 'POST' })),
    (error: Error & { code: string; status: number }) => { assert.equal(error.code, 'login_required'); assert.equal(error.status, 401); return true; });
});

test('角色谓词：reviewer 可审核但不得管理系统', async () => {
  assert.deepEqual([...REVIEW_ROLES], ['admin', 'reviewer']);
  assert.deepEqual([...ADMIN_ONLY], ['admin']);
  assert.deepEqual([...ALL_ROLES], ['admin', 'reviewer', 'ranger']);
  assert.equal(requireRole({ role: 'reviewer' }, REVIEW_ROLES, Error as never).role, 'reviewer');
  assert.throws(() => requireRole({ role: 'ranger' }, REVIEW_ROLES, Error as never), /forbidden/);
  assert.throws(() => requireRole(null, ADMIN_ONLY, Error as never), /login_required/);
  assert.equal(requireRole({ role: 'admin' }, ADMIN_ONLY, Error as never).role, 'admin');
});

test('邀请码：管理员生成，凭码注册成功且不可复用', async () => {
  const { runtime, deps } = fresh();
  await runtime.db.from('app_users').insert({ id: 'a1', username: 'plateau-admin', role: 'admin', status: 'active' });
  const code = await createInviteCode(runtime.db, deps, adminOf('a1'));
  assert.equal(code.length >= 16, true);
  assert.ok(!runtime.tables.invite_codes.some(row => String(row.code_hash) === code));
  const created = await redeemInviteCode(runtime.db, deps, code, 'ranger-01', 'Passw0rd!2026');
  assert.equal(typeof created.id, 'string');
  assert.equal(runtime.tables.app_users.filter(row => row.username === 'ranger-01').length, 1);
  await assert.rejects(redeemInviteCode(runtime.db, deps, code, 'ranger-02', 'Passw0rd!2026'), (error: Error & { code: string }) => { assert.equal(error.code, 'invite_used'); return true; });
  await assert.rejects(redeemInviteCode(runtime.db, deps, 'nope', 'ranger-03', 'Passw0rd!2026'), (error: Error & { code: string }) => { assert.equal(error.code, 'invite_invalid'); return true; });
});

test('用户名重复拒绝；弱密码拒绝', async () => {
  const { runtime, deps } = fresh();
  await runtime.db.from('app_users').insert({ id: 'a2', username: 'plateau-admin', role: 'admin', status: 'active' });
  const code = await createInviteCode(runtime.db, deps, adminOf('a2'));
  await assert.rejects(redeemInviteCode(runtime.db, deps, code, 'plateau-admin', 'Passw0rd!2026'),
    (error: Error & { code: string }) => { assert.equal(error.code, 'username_taken'); return true; });
  const another = await createInviteCode(runtime.db, deps, adminOf('a2'));
  await assert.rejects(redeemInviteCode(runtime.db, deps, another, 'ok-name', '123'),
    (error: Error & { code: string }) => { assert.equal(error.code, 'weak_password'); return true; });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test tests/auth.test.ts`
Expected: FAIL，`Cannot find module .../functions/auth/password.ts`。

- [ ] **Step 3: 实现 `functions/auth/password.ts` 与 `functions/auth/roles.ts`**

```ts
export type PasswordRecord = { algo: 'pbkdf2_sha256'; iterations: number; salt: string; hash: string };
export const PASSWORD_PARAMS = { iterations: 210_000, keyLengthBytes: 32, saltBytes: 16 } as const;

function toHex(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return [...view].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
function fromHex(value: string): Uint8Array {
  const out = new Uint8Array(value.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16);
  return out;
}
async function derive(password: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new Uint8Array(salt) as unknown as BufferSource, iterations, hash: 'SHA-256' }, key, PASSWORD_PARAMS.keyLengthBytes * 8);
  return toHex(bits);
}

export async function hashPassword(password: string): Promise<PasswordRecord> {
  if (!validatePasswordStrength(password)) throw new Error('weak_password');
  const salt = crypto.getRandomValues(new Uint8Array(PASSWORD_PARAMS.saltBytes));
  return { algo: 'pbkdf2_sha256', iterations: PASSWORD_PARAMS.iterations, salt: toHex(salt), hash: await derive(password, salt, PASSWORD_PARAMS.iterations) };
}

export async function verifyPassword(record: PasswordRecord, password: string): Promise<boolean> {
  if (record.algo !== 'pbkdf2_sha256') return false;
  const candidate = await derive(password, fromHex(record.salt), record.iterations);
  if (candidate.length !== record.hash.length) return false;
  let diff = 0;
  for (let i = 0; i < candidate.length; i += 1) diff |= candidate.charCodeAt(i) ^ record.hash.charCodeAt(i);
  return diff === 0;
}

export function validatePasswordStrength(password: string): boolean {
  return typeof password === 'string' && password.length >= 10 && /[A-Za-z]/.test(password) && /\d/.test(password);
}
export function validateUsername(username: string): boolean {
  return /^[a-z0-9][a-z0-9_-]{2,31}$/.test(username);
}
```

```ts
import type { AppRole, Ctor } from '../types.ts';

export type { AppRole };
export const REVIEW_ROLES: readonly AppRole[] = ['admin', 'reviewer'];
export const ADMIN_ONLY: readonly AppRole[] = ['admin'];
/** 已登录即可用的能力（问答、检索）用这个集合，与「未登录 = 匿名」区分。 */
export const ALL_ROLES: readonly AppRole[] = ['admin', 'reviewer', 'ranger'];

export function requireRole<T extends { role: AppRole }>(user: T | null, allowed: readonly AppRole[], BackendError: Ctor): T {
  if (!user) throw new BackendError('login_required', 401);
  if (!allowed.includes(user.role)) throw new BackendError('forbidden', 403);
  return user;
}
```

- [ ] **Step 4: 实现 `functions/auth/session.ts` 与 `functions/auth/invites.ts`**

```ts
import type { AppRole, AppUser, AuthDeps, Db } from '../types.ts';

export const SESSION_COOKIE = 'kb_session';
export const SESSION_TTL_HOURS = 24 * 7;

/** 会话与邀请码一律只存 SHA-256 摘要（spec §9）。 */
export async function hashToken(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function readSessionToken(cookieHeader?: string | null): string | null {
  const match = /(?:^|;\s*)kb_session=([^;]+)/.exec(cookieHeader ?? '');
  return match ? decodeURIComponent(match[1]) : null;
}

export async function createSession(
  db: Db, deps: AuthDeps, userId: string, ttlHours: number = SESSION_TTL_HOURS,
): Promise<{ token: string; cookie: string }> {
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join('');
  const now = deps.now();
  await db.from('app_sessions').insert({
    token_hash: await hashToken(token), user_id: userId, created_at: now.toISOString(),
    expires_at: new Date(now.getTime() + ttlHours * 3_600_000).toISOString(),
  });
  return { token, cookie: `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${ttlHours * 3600}` };
}

export async function resolveSession(db: Db, deps: AuthDeps, cookieHeader?: string | null): Promise<AppUser | null> {
  const token = readSessionToken(cookieHeader);
  if (!token) return null;
  const sessions = await db.from('app_sessions').select('user_id,expires_at').eq('token_hash', await hashToken(token)).limit(1);
  const session = sessions.data[0] as { user_id: string; expires_at: string } | undefined;
  if (!session || session.expires_at <= deps.now().toISOString()) return null;
  const users = await db.from('app_users').select('id,username,role,status').eq('id', session.user_id).limit(1);
  const user = users.data[0] as { id: string; username: string; role: AppRole; status: string } | undefined;
  if (!user || user.status !== 'active') return null;
  return { id: user.id, username: user.username, role: user.role };
}

export async function requireAppUser(db: Db, deps: AuthDeps, request: Request): Promise<AppUser> {
  const user = await resolveSession(db, deps, request.headers.get('cookie'));
  if (!user) throw new deps.BackendError('login_required', 401);
  return user;
}
```

`functions/auth/invites.ts`：

```ts
import type { AppUser, AuthDeps, Db } from '../types.ts';
import { ADMIN_ONLY, requireRole } from './roles.ts';
import { hashToken } from './session.ts';
import { hashPassword, validatePasswordStrength, validateUsername } from './password.ts';

const INVITE_TTL_DAYS = 30;

function randomHex(bytes: number): string {
  return [...crypto.getRandomValues(new Uint8Array(bytes))].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** 明文邀请码只返回一次；库内仅存 SHA-256 摘要。鉴权由调用方（路由层）传入已解析的 admin。 */
export async function createInviteCode(db: Db, deps: AuthDeps, admin: AppUser): Promise<string> {
  requireRole(admin, ADMIN_ONLY, deps.BackendError);
  const code = randomHex(16);
  const now = deps.now();
  await db.from('invite_codes').insert({
    code_hash: await hashToken(code), created_by: admin.id, used_by: null,
    created_at: now.toISOString(),
    expires_at: new Date(now.getTime() + INVITE_TTL_DAYS * 86_400_000).toISOString(),
  });
  return code;
}

export async function redeemInviteCode(
  db: Db, deps: AuthDeps, code: string, username: string, password: string,
): Promise<{ id: string }> {
  if (!validateUsername(username)) throw new deps.BackendError('invalid_username', 400);
  if (!validatePasswordStrength(password)) throw new deps.BackendError('weak_password', 400);
  const rows = await db.from('invite_codes').select('code_hash,used_by,expires_at').eq('code_hash', await hashToken(code)).limit(1);
  const invite = rows.data[0] as { code_hash: string; used_by: string | null; expires_at: string } | undefined;
  if (!invite) throw new deps.BackendError('invite_invalid', 400);
  if (invite.used_by || invite.expires_at <= deps.now().toISOString()) throw new deps.BackendError('invite_used', 409);
  const taken = await db.from('app_users').select('id').eq('username', username).limit(1);
  if (taken.data.length) throw new deps.BackendError('username_taken', 409);
  const user = {
    id: crypto.randomUUID(), username,
    password_json: JSON.stringify(await hashPassword(password)),
    role: 'ranger', status: 'active', created_at: deps.now().toISOString(),
  };
  await db.from('app_users').insert(user);
  await db.from('invite_codes').update({ used_by: user.id }).eq('code_hash', invite.code_hash);
  return { id: user.id };
}
```

- [ ] **Step 5: 跑测试确认全绿**

Run: `node --test tests/auth.test.ts`
Expected: 7 个测试全部 PASS（密码、会话签发/解析、会话只存哈希、停用即失效 + `login_required`、角色谓词、邀请码生成与兑换、用户名重复与弱密码拒绝）。

本机 Node 与 Function 运行时（Deno）都提供全局 `crypto.subtle`，无需兜底分支；若日后在缺少 WebCrypto 的环境跑测试，改用 `import { webcrypto } from 'node:crypto'` 并在测试文件顶部注明「仅本地兜底，生产走 Deno 全局 crypto」。

- [ ] **Step 6: Commit**

```bash
git add plateau-rag-kb/functions/auth plateau-rag-kb/tests/auth.test.ts
git commit -m "Add account authentication and invite codes"
```

---

### Task 7: 检索内核路由（元数据预筛 + 解码余弦 + 引用构造）

**Files:**
- Modify: `plateau-rag-kb/functions/types.ts`（在 Task 1 Step 4a 的共享类型末尾追加检索/模型类型）
- Create: `plateau-rag-kb/functions/api/search.ts`
- Test: `plateau-rag-kb/tests/search.test.ts`

**Interfaces:**
- Consumes: `db.from('chunks')` 链式子集（Task 1 内存 runtime 与平台 SDK 同形）、`Db` / `StorageClient` / `AppUser` / `AuthDeps` / `HandlerCtx` / `Route`（Task 1 Step 4a）、`createEmbeddings(...).embed`（Task 5）、`dequantize` / `topK` / `cosine`（Task 2）、`requireRole` + `ALL_ROLES`（Task 6）。鉴权约定：**会话由 Task 9 的分派器解析成 `ctx.user` 后传入，路由内只用 `requireRole` 判角色**，不在路由里读 cookie。
- Produces（追加到 `functions/types.ts`，Task 8/9 直接引用）:
  - `type Embeddings = { embed(texts, signal?): Promise<{ vector: number[] }[]> }`、`type Chat = { complete(args): Promise<string>; stream(args): AsyncIterable<string> }`
  - `type Deps = { db: Db; storage: StorageClient; BackendError: Ctor; embeddings: Embeddings; chat: Chat; now: () => Date }`（Task 8/9 共用；是 Task 6 `AuthDeps` 的超集）
  - `type Citation = { n: number; docTitle: string; docNumber: string; articleNo: string; effectiveOn: string; sourceUrl: string; permalink: string }`
  - `type Retrieved = { chunkId: string; docId: string; text: string; score: number; category: string; citation: Citation }`
  - `retrieve(deps: Deps, args: { query: string; category?: string; limit?: number }): Promise<Retrieved[]>`（**HTTP 路由与问答共用同一实现**，不分叉）
  - `createSearchRoute(deps: Deps): Route` → `POST /api/search`
  - `const SCORE_THRESHOLD = 0.20`、`const CANDIDATE_LIMIT = 2000`

- [ ] **Step 1: 在 `functions/types.ts` 末尾追加检索与模型类型**

```ts
export type ModelMessage = { role: string; content: string };
export type ChatArgs = {
  model: string; messages: readonly ModelMessage[];
  maxTokens?: number; signal?: AbortSignal;
};
export type Embeddings = { embed(texts: readonly string[], signal?: AbortSignal): Promise<{ vector: number[] }[]> };
export type Chat = {
  complete(args: ChatArgs): Promise<string>;
  stream(args: ChatArgs): AsyncIterable<string>;
};
/** 业务路由的统一依赖；鉴权只用到其中的 AuthDeps 字段。 */
export type Deps = AuthDeps & {
  db: Db; storage: StorageClient; embeddings: Embeddings; chat: Chat;
};
export type Citation = {
  n: number; docTitle: string; docNumber: string; articleNo: string;
  effectiveOn: string; sourceUrl: string; permalink: string;
};
export type Retrieved = { chunkId: string; docId: string; text: string; score: number; category: string; citation: Citation };
```

追加后跑 `node --test tests/` 确认 Task 1–6 的测试仍全绿（纯类型新增，不应有影响）。

- [ ] **Step 2: 写失败的测试 `tests/search.test.ts`**

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryRuntime } from '../dev/memory-runtime.ts';
import { quantize } from '../functions/lib/vector.ts';
import { retrieve, createSearchRoute, SCORE_THRESHOLD, CANDIDATE_LIMIT } from '../functions/api/search.ts';
import { MODELS } from '../functions/config/models.ts';

const TABLES = ['app_users', 'invite_codes', 'app_sessions', 'documents', 'chunks', 'ingest_jobs'];
const vector = (seed: number) => Array.from({ length: MODELS.embedding.dimensions }, (_, i) => Math.sin(i + seed));

function seeded() {
  const runtime = createMemoryRuntime({ tables: TABLES });
  const q = (values: number[]) => quantize(values);
  runtime.tables.documents.push(
    { id: 'doc-wet', title: '中华人民共和国湿地保护法', doc_number: '主席令第一一六号', category: 'law', effective_on: '2022-06-01', source_url: 'https://example/wet' },
    { id: 'doc-other', title: ' unrelated', doc_number: '', category: 'guide', effective_on: '', source_url: '' },
  );
  [['doc-wet', 0, '第一条', '为了保护湿地，改善生态环境，制定本法。', 1],
   ['doc-wet', 1, '第二条', '本法所称湿地是指具有生态功能的水域。', 1],
   ['doc-other', 2, '第一条', '无关内容，属于另一类目。', 7]].forEach(([docId, ord, articleNo, text, seed]) => {
    const encoded = q(vector(seed as number));
    runtime.tables.chunks.push({
      id: `c${ord}`, doc_id: docId, ord, article_no: articleNo, text, token_count: 20,
      embedding: encoded.base64, dim: encoded.dim, quant_scale: encoded.scale,
      quant_scheme: 'int8_sym', model: MODELS.embedding.model, category: docId === 'doc-wet' ? 'law' : 'guide',
      protect_level: '', region: '', taxon_group: '', source_url: '', doc_number: '', effective_on: '', fingerprint: `fp${ord}`, created_at: '2026-11-16T00:00:00Z',
    });
  });
  const deps = {
    db: runtime.db, storage: runtime.storage, BackendError: runtime.BackendError,
    embeddings: { embed: async ([value]: string[]) => [{ vector: value.includes('湿地') ? vector(1) : vector(9) }] },
    chat: { complete: async () => '', stream: () => ({ [Symbol.asyncIterator]: () => ({ next: async () => ({ done: true, value: undefined }) } }) } },
    now: () => new Date('2026-11-16T00:00:00Z'),
  };
  return { runtime, deps };
}

test('检索按相似度排序，带引用与 permalink', async () => {
  const { deps } = seeded();
  const hits = await retrieve(deps, { query: '湿地如何定义' });
  assert.ok(hits.length >= 1);
  assert.equal(hits[0].docId, 'doc-wet');
  assert.equal(hits[0].citation.docTitle, '中华人民共和国湿地保护法');
  assert.equal(hits[0].citation.permalink, `/#/doc/doc-wet?a=${encodeURIComponent(hits[0].citation.articleNo)}`);
  assert.equal(hits[0].citation.n, 1);
  assert.equal(hits[0].citation.docNumber, '主席令第一一六号');
  assert.ok(hits.every((hit, i) => hit.citation.n === i + 1));
});

test('category 预筛只在候选集中保留该类目', async () => {
  const { deps } = seeded();
  const guide = await retrieve(deps, { query: '湿地如何定义', category: 'guide' });
  assert.ok(guide.every(hit => hit.category === 'guide'));
});

test('低于阈值的命中全部丢弃，空结果返回空数组', async () => {
  const { deps } = seeded();
  const hits = await retrieve(deps, { query: '完全无关的查询' });
  assert.ok(hits.every(hit => hit.score >= SCORE_THRESHOLD));
});

test('limit 生效且上限 20', async () => {
  const { deps } = seeded();
  assert.equal((await retrieve(deps, { query: '湿地', limit: 1 })).length, 1);
  assert.equal(CANDIDATE_LIMIT, 2000);
});

test('HTTP 路由：未登录 401、非 POST 405、空查询 400、正常返回 items', async () => {
  const { deps, runtime } = seeded();
  const route = createSearchRoute(deps);
  const url = 'http://x/api/search';
  await assert.rejects(route({ request: new Request(url, { method: 'POST', body: '{}' }), user: null }),
    (e: Error & { status: number }) => e.status === 401);
  await assert.rejects(route({ request: new Request(url, { method: 'GET' }), user: { id: 'u', username: 'u', role: 'ranger' } }),
    (e: Error & { code: string }) => e.code === 'method_not_allowed');
  await assert.rejects(route({ request: new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"query":"  "}' }), user: { id: 'u', username: 'u', role: 'ranger' } }),
    (e: Error & { code: string }) => e.code === 'invalid_input');
  const response = await route({ request: new Request(url, { method: 'POST', body: JSON.stringify({ query: '湿地如何定义', category: 'law' }) }), user: { id: 'u', username: 'u', role: 'ranger' } });
  const payload = await response.json() as { items: { text: string; citation: { n: number } }[] };
  assert.equal(response.status, 200);
  assert.ok(payload.items.length >= 1);
  assert.equal(payload.items[0].citation.n, 1);
  assert.equal(runtime.tables.chunks.length, 3);
});
```

- [ ] **Step 3: 跑测试确认失败**

Run: `node --test tests/search.test.ts`
Expected: FAIL，`Cannot find module .../functions/api/search.ts`。

- [ ] **Step 4: 实现 `functions/api/search.ts`**

```ts
import { dequantize, topK } from '../lib/vector.ts';
import type { Citation, Deps, Retrieved, Route } from '../types.ts';
import { requireRole, ALL_ROLES } from '../auth/roles.ts';

export const SCORE_THRESHOLD = 0.20;
export const CANDIDATE_LIMIT = 2000;
const MAX_LIMIT = 20;
const CHUNK_COLUMNS = 'id,doc_id,ord,article_no,text,embedding,quant_scale,category,source_url,doc_number,effective_on';
const DOC_COLUMNS = 'id,title,doc_number,source_url,effective_on';

function permalink(docId: string, articleNo: string): string {
  return `/#/doc/${docId}${articleNo ? `?a=${encodeURIComponent(articleNo)}` : ''}`;
}

async function parseJsonBody(deps: Deps, request: Request): Promise<{ query?: unknown; category?: unknown; limit?: unknown }> {
  if (request.method !== 'POST') throw new deps.BackendError('method_not_allowed', 405);
  // 不强制 content-type（浏览器/Agent 客户端写法多样）；解析失败即按非法输入处理。
  // CSRF 由 SameSite=Strict 会话 cookie 兜底（spec §5/§9）。
  try { return await request.json() as { query?: unknown; category?: unknown; limit?: unknown }; }
  catch { throw new deps.BackendError('invalid_input', 400); }
}

export async function retrieve(deps: Deps, args: { query: string; category?: string; limit?: number }): Promise<Retrieved[]> {
  const [embedded] = await deps.embeddings.embed([args.query]);
  // 元数据列预筛：只用已证实的 eq/order/limit 组合，候选集上限 CANDIDATE_LIMIT（spec §3）。
  let queryChunks = deps.db.from('chunks').select(CHUNK_COLUMNS);
  if (args.category) queryChunks = queryChunks.eq('category', args.category);
  const { data: chunkRows } = await queryChunks.limit(CANDIDATE_LIMIT);
  const candidates = chunkRows.map(row => ({
    id: String(row.id),
    vec: dequantize(String(row.embedding), Number(row.quant_scale)),
    row,
  }));
  const ranked = topK(embedded.vector, candidates, Math.min(args.limit ?? MAX_LIMIT, MAX_LIMIT))
    .filter(hit => hit.score >= SCORE_THRESHOLD);
  // 文档标题/文号：平台未证实 in 过滤，逐个主键 eq 并发读回（Task 7 Step 6 有守卫测试）。
  const docResults = await Promise.all(
    [...new Set(ranked.map(hit => String(hit.row.doc_id)))].map(id =>
      deps.db.from('documents').select(DOC_COLUMNS).eq('id', id).limit(1)),
  );
  const byId = new Map(docResults.flatMap(result => result.data).map(doc => [String(doc.id), doc]));
  return ranked.map((hit, index) => {
    const doc = byId.get(String(hit.row.doc_id));
    const citation: Citation = {
      n: index + 1,
      docTitle: String(doc?.title ?? ''),
      docNumber: String(doc?.doc_number ?? hit.row.doc_number ?? ''),
      articleNo: String(hit.row.article_no ?? ''),
      effectiveOn: String(doc?.effective_on ?? hit.row.effective_on ?? ''),
      sourceUrl: String(doc?.source_url ?? hit.row.source_url ?? ''),
      permalink: permalink(String(hit.row.doc_id), String(hit.row.article_no ?? '')),
    };
    return { chunkId: String(hit.row.id), docId: String(hit.row.doc_id), text: String(hit.row.text), score: hit.score, category: String(hit.row.category), citation };
  });
}

export const createSearchRoute = (deps: Deps): Route => async ({ request, user }) => {
  // 会话在 Task 9 的分派器里解析一次，经 ctx.user 传入；路由只声明允许角色（spec §5，禁止前端判权限）。
  requireRole(user, ALL_ROLES, deps.BackendError);
  const body = await parseJsonBody(deps, request);
  const query = typeof body.query === 'string' ? body.query.trim() : '';
  if (!query || query.length > 400) throw new deps.BackendError('invalid_input', 400);
  const category = typeof body.category === 'string' && /^[a-z_]{1,20}$/.test(body.category) ? body.category : undefined;
  const limit = Number.isInteger(body.limit) && (body.limit as number) >= 1 && (body.limit as number) <= MAX_LIMIT ? body.limit as number : undefined;
  const items = await retrieve(deps, { query, category, limit });
  return Response.json({ items: items.map(item => ({ chunk_id: item.chunkId, text: item.text, score: Number(item.score.toFixed(4)), citation: item.citation })) });
};
```

- [ ] **Step 5: 跑测试确认通过**

Run: `node --test tests/search.test.ts`
Expected: 5 个测试全部 PASS。

- [ ] **Step 6: 追加 SDK 面守卫测试（防未证实方法混入）**

新建 `plateau-rag-kb/tests/sdk-surface.test.ts`，扫描全部 Function 源码，禁止 spec §13 标记为「未验证」的过滤/查询能力出现在 `db.from(...)` 链上：

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const ROOT = new URL('../functions/', import.meta.url);
const SDK_METHODS = ['select', 'eq', 'order', 'limit', 'insert', 'insertIfAbsent', 'update'];

function sources(dir: URL): { name: string; text: string }[] {
  const out: { name: string; text: string }[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const url = new URL(entry.name, dir);
    if (entry.isDirectory()) out.push(...sources(url));
    else if (entry.name.endsWith('.ts')) out.push({ name: url.pathname, text: readFileSync(url, 'utf8') });
  }
  return out;
}

test('db.from 链上只出现已证实的 SDK 方法', () => {
  for (const { name, text } of sources(ROOT)) {
    for (const match of text.matchAll(/db\.from\([^)]*\)((?:\s*\.\s*\w+\([^)]*\))+)/g)) {
      for (const method of match[1].match(/\.\s*(\w+)\s*\(/g) ?? []) {
        const bare = method.replace(/[.\s()]/g, '');
        assert.ok(SDK_METHODS.includes(bare), `${name} 在 db.from 链上使用了未证实方法 ${bare}`);
      }
    }
  }
});

test('types.ts 的 Query 接口未被私自扩写', () => {
  const text = readFileSync(new URL('../functions/types.ts', import.meta.url), 'utf8');
  const block = /export interface Query extends PromiseLike<QueryResult> \{([\s\S]*?)\n\}/.exec(text)?.[1] ?? '';
  const declared = [...block.matchAll(/^ {2}(\w+)\(/gm)].map(match => match[1]).sort();
  assert.deepEqual(declared, [...SDK_METHODS].sort());
});
```

Run: `node --test tests/sdk-surface.test.ts`
Expected: 2 个测试 PASS。若失败，说明实现里混入了未证实的 SDK 能力，必须改回 `eq` 组合（Task 8/9 的新增路由同样受本测试约束）。

- [ ] **Step 7: Commit**

```bash
git add plateau-rag-kb/functions/types.ts plateau-rag-kb/functions/api/search.ts plateau-rag-kb/tests/search.test.ts plateau-rag-kb/tests/sdk-surface.test.ts
git commit -m "Add retrieval route with metadata prefilter and citations"
```

---

### Task 8: 幂等导入路由（管理员灌 1 部法规的机器路径）

**Files:**
- Create: `plateau-rag-kb/functions/api/documents.ts`
- Test: `plateau-rag-kb/tests/documents-import.test.ts`

**Interfaces:**
- Consumes: `Deps` / `Route` / `AppUser`（Task 1 Step 4a + Task 7）、`splitLaw` / `CHUNK_TOKEN_BUDGET`（Task 3）、`quantize` / `QUANT_SCHEME`（Task 2）、`MODELS`（Task 5）、`requireRole` + `ADMIN_ONLY`（Task 6）。
- Produces:
  - `fingerprintOf(source: LawSource): Promise<string>`（sha256 over 规范化文本，`documents.fingerprint` 唯一）
  - `importLaw(deps: Deps, source: LawSource, admin: AppUser): Promise<{ documentId: string; total: number; done: number; reused: boolean }>`
  - `createImportRoute(deps: Deps): Route` → `POST /api/admin/documents/import`（**仅 admin**）
  - `createDocumentRoute(deps: Deps): Route` → `GET /api/doc/{id}?a={articleNo}` 返回该文档分片原文（Task 10 的溯源页依赖）

- [ ] **Step 1: 写失败的测试 `tests/documents-import.test.ts`**

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryRuntime } from '../dev/memory-runtime.ts';
import { importLaw, fingerprintOf, createImportRoute } from '../functions/api/documents.ts';
import { CHUNK_TOKEN_BUDGET } from '../functions/lib/split-law.ts';
import { MODELS } from '../functions/config/models.ts';

const TABLES = ['app_users', 'invite_codes', 'app_sessions', 'documents', 'chunks', 'ingest_jobs'];
const law = {
  title: '中华人民共和国湿地保护法', docNumber: '主席令第一一六号', effectiveOn: '2022-06-01',
  sourceUrl: 'https://example.gov.cn/wetland',
  articles: [
    { articleNo: '第一条', text: '为了保护湿地，改善生态环境，根据宪法，制定本法。' },
    { articleNo: '第二条', text: `本法所称湿地，是指具有生态功能的自然水域。${'补充表述。'.repeat(400)}` },
  ],
};
const admin = { id: 'a1', username: 'plateau-admin', role: 'admin' as const };

const harness = (embedCalls: string[][]) => {
  const runtime = createMemoryRuntime({ tables: TABLES });
  const deps = {
    db: runtime.db, storage: runtime.storage, BackendError: runtime.BackendError,
    embeddings: { embed: async (texts: readonly string[]) => { embedCalls.push([...texts]); return texts.map(() => ({ vector: new Array(MODELS.embedding.dimensions).fill(0.1) })); } },
    chat: { complete: async () => '', stream: () => ({ [Symbol.asyncIterator]: () => ({ next: async () => ({ done: true, value: undefined }) } }) } },
    now: () => new Date('2026-11-16T00:00:00Z'),
  };
  return { runtime, deps };
};

test('指纹稳定且随内容变化', async () => {
  assert.equal(await fingerprintOf(law), await fingerprintOf({ ...law }));
  assert.notEqual(await fingerprintOf(law), await fingerprintOf({ ...law, articles: [law.articles[0]] }));
});

test('导入写入文档、分片与作业，分片带溯源与量化列', async () => {
  const calls: string[][] = [];
  const { runtime, deps } = harness(calls);
  const result = await importLaw(deps, law, admin);
  assert.equal(result.reused, false);
  assert.equal(runtime.tables.documents.length, 1);
  assert.equal(runtime.tables.chunks.length, result.total);
  assert.equal(runtime.tables.ingest_jobs.length, 1);
  const job = runtime.tables.ingest_jobs[0] as Record<string, unknown>;
  assert.equal(job.status, 'completed');
  assert.equal(job.done, job.total);
  const chunk = runtime.tables.chunks[0] as Record<string, unknown>;
  assert.equal(chunk.model, MODELS.embedding.model);
  assert.equal(chunk.dim, MODELS.embedding.dimensions);
  assert.equal(chunk.quant_scheme, 'int8_sym');
  assert.equal(chunk.category, 'law');
  assert.equal(chunk.doc_number, '主席令第一一六号');
  assert.equal(chunk.effective_on, '2022-06-01');
  assert.ok(Number(chunk.token_count) <= CHUNK_TOKEN_BUDGET);
  assert.equal(typeof chunk.embedding, 'string');
  assert.ok(calls.every(batch => batch.length <= MODELS.embedding.batchLimit));
  assert.ok(calls.flat().length === result.total);
});

test('重复导入同一文本复用文档，不产生重复 chunk 或第二个作业', async () => {
  const calls: string[][] = [];
  const { runtime, deps } = harness(calls);
  const first = await importLaw(deps, law, admin);
  const before = [...calls];
  const again = await importLaw(deps, law, admin);
  assert.equal(again.reused, true);
  assert.equal(again.documentId, first.documentId);
  assert.equal(runtime.tables.documents.length, 1);
  assert.equal(runtime.tables.chunks.length, first.total);
  assert.equal(runtime.tables.ingest_jobs.length, 1);
  assert.deepEqual(calls, before);
});

test('模型调用失败：作业与文档标记 failed，错误上抛且不留下 ready 文档', async () => {
  const runtime = createMemoryRuntime({ tables: TABLES });
  const deps = {
    db: runtime.db, storage: runtime.storage, BackendError: runtime.BackendError,
    embeddings: { embed: async (): Promise<{ vector: number[] }[]> => { throw new Error('model_unavailable'); } },
    chat: { complete: async () => '', stream: () => ({ [Symbol.asyncIterator]: () => ({ next: async () => ({ done: true, value: undefined }) } }) } },
    now: () => new Date('2026-11-16T00:00:00Z'),
  };
  await assert.rejects(importLaw(deps, law, admin), /model_unavailable/);
  const job = runtime.tables.ingest_jobs[0] as Record<string, unknown>;
  assert.equal(job.status, 'failed');
  assert.equal(job.error_code, 'ingest_failed');
  assert.equal((runtime.tables.documents[0] as Record<string, unknown>).status, 'failed');
  // 响应丢失后按同一幂等键读回：作业记录仍在且不新增第二个作业（spec §9）。
  const keys = runtime.tables.ingest_jobs.map(row => row.idempotency_key);
  assert.equal(new Set(keys).size, keys.length);
});

test('路由：非 admin 403、未登录 401、body 过大 413、结构非法 400', async () => {
  const calls: string[][] = [];
  const { deps } = harness(calls);
  const route = createImportRoute(deps);
  const url = 'http://x/api/admin/documents/import';
  const request = (body: unknown) => new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  await assert.rejects(route({ request: request(law), user: null }), (e: Error & { status: number }) => e.status === 401);
  await assert.rejects(route({ request: request(law), user: { id: 'r', username: 'r', role: 'reviewer' } }), (e: Error & { code: string; status: number }) => { assert.equal(e.code, 'forbidden'); assert.equal(e.status, 403); return true; });
  await assert.rejects(route({ request: request({ ...law, articles: [{ articleNo: '第一条', text: 'x'.repeat(1_500_000) }] }), user: admin }), (e: Error & { code: string }) => assert.equal(e.code, 'payload_too_large'));
  await assert.rejects(route({ request: request({ ...law, articles: [] }), user: admin }), (e: Error & { code: string }) => assert.equal(e.code, 'invalid_input'));
  const ok = await route({ request: request(law), user: admin });
  assert.equal(ok.status, 201);
  assert.match(JSON.stringify(await ok.json()), /"total":\d+/);
});

test('导入后 retrieve 能命中该文档并带全溯源字段', async () => {
  const calls: string[][] = [];
  const { runtime, deps } = harness(calls);
  const imported = await importLaw(deps, law, admin);
  const { retrieve } = await import('../functions/api/search.ts');
  const hits = await retrieve({ ...deps, embeddings: { embed: async () => [{ vector: new Array(MODELS.embedding.dimensions).fill(0.1) }] } }, { query: '湿地定义', category: 'law' });
  assert.ok(hits.length >= 1);
  assert.equal(hits[0].citation.docTitle, '中华人民共和国湿地保护法');
  assert.ok(hits.every(hit => hit.docId === imported.documentId));
  assert.ok(hits.every(hit => hit.citation.sourceUrl === 'https://example.gov.cn/wetland'));
  assert.ok(hits.every(hit => /^第[一二三]+条$/.test(hit.citation.articleNo)));
  assert.ok(hits.every(hit => hit.citation.permalink.startsWith(`/#/doc/${imported.documentId}?a=`)));
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test tests/documents-import.test.ts`
Expected: FAIL，`Cannot find module .../functions/api/documents.ts`。

- [ ] **Step 3: 实现 `functions/api/documents.ts`**

```ts
import { quantize, QUANT_SCHEME } from '../lib/vector.ts';
import { splitLaw, type LawSource } from '../lib/split-law.ts';
import { estimateTokens } from '../lib/tokenize.ts';
import { MODELS } from '../config/models.ts';
import { requireRole, ADMIN_ONLY } from '../auth/roles.ts';
import type { AppUser, Deps, Route } from '../types.ts';

const MAX_BODY_BYTES = 1_048_576; // 导入路由独立上限：原文体量大，其余写请求仍按 8 KiB 守卫
const MAX_ARTICLES = 400;

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function fingerprintOf(source: LawSource): Promise<string> {
  const canonical = [source.title, source.docNumber, source.effectiveOn, source.sourceUrl,
    ...source.articles.map(article => `${article.articleNo}\u0000${article.text.replace(/\s+/g, ' ').trim()}`),
  ].join('\u0001');
  return sha256Hex(canonical);
}

function validate(source: unknown): LawSource {
  const value = source as Partial<LawSource>;
  const articles = Array.isArray(value?.articles) ? value.articles : [];
  if (typeof value?.title !== 'string' || !value.title.trim() || value.title.length > 300) throw new Error('invalid_input');
  if (articles.length === 0 || articles.length > MAX_ARTICLES) throw new Error('invalid_input');
  if (articles.some(article => typeof article?.articleNo !== 'string' || !article.articleNo.trim()
    || typeof article?.text !== 'string' || !article.text.trim() || article.text.length > 20_000)) throw new Error('invalid_input');
  if (typeof value.effectiveOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.effectiveOn)) throw new Error('invalid_input');
  if (typeof value.sourceUrl !== 'string' || !/^https?:\/\/.+/.test(value.sourceUrl)) throw new Error('invalid_input');
  return { title: value.title.trim(), docNumber: typeof value.docNumber === 'string' ? value.docNumber.trim() : '', effectiveOn: value.effectiveOn, sourceUrl: value.sourceUrl, articles };
}

export async function importLaw(deps: Deps, source: LawSource, admin: AppUser): Promise<{ documentId: string; total: number; done: number; reused: boolean }> {
  requireRole(admin, ADMIN_ONLY, deps.BackendError);
  const fingerprint = await fingerprintOf(source);
  const existing = await deps.db.from('documents').select('id').eq('fingerprint', fingerprint).limit(1);
  if (existing.data.length) {
    const docId = existing.data[0].id as string;
    const jobs = await deps.db.from('ingest_jobs').select('id,status,total,done,error_code').eq('doc_id', docId).order('created_at', { ascending: false }).limit(1);
    const job = jobs.data[0];
    return { documentId: docId, total: Number(job?.total ?? 0), done: Number(job?.done ?? 0), reused: true };
  }
  const documentId = crypto.randomUUID();
  const now = deps.now().toISOString();
  await deps.db.from('documents').insert({
    id: documentId, owner_id: admin.id, title: source.title, doc_number: source.docNumber, category: 'law',
    jurisdiction: 'national', effective_on: source.effectiveOn, source_url: source.sourceUrl,
    status: 'ingesting', fingerprint, created_at: now, updated_at: now,
  });
  const idempotencyKey = `ingest:${documentId}:1`;
  await deps.db.from('ingest_jobs').insertIfAbsent({
    id: crypto.randomUUID(), doc_id: documentId, status: 'running', total: 0, done: 0, error_code: '',
    idempotency_key: idempotencyKey, created_at: now, updated_at: now,
  }, { onConflict: 'idempotency_key' });

  const segments = splitLaw(source);
  let done = 0;
  try {
    for (let start = 0; start < segments.length; start += MODELS.embedding.batchLimit) {
      const batch = segments.slice(start, start + MODELS.embedding.batchLimit);
      const vectors = await deps.embeddings.embed(batch.map(segment => segment.text));
      for (let index = 0; index < batch.length; index += 1) {
        const segment = batch[index];
        const encoded = quantize(vectors[index].vector);
        await deps.db.from('chunks').insertIfAbsent({
          id: crypto.randomUUID(), doc_id: documentId, ord: segment.ord, article_no: segment.articleNo,
          text: segment.text, token_count: estimateTokens(segment.text),
          embedding: encoded.base64, dim: encoded.dim, quant_scale: encoded.scale, quant_scheme: QUANT_SCHEME,
          model: MODELS.embedding.model, category: 'law', protect_level: '', region: '', taxon_group: '',
          source_url: source.sourceUrl, doc_number: source.docNumber, effective_on: source.effectiveOn,
          fingerprint: `${fingerprint}:${segment.ord}`, created_at: now,
        }, { onConflict: 'doc_id,ord' });
        done += 1;
      }
      await deps.db.from('ingest_jobs').update({ status: 'running', total: segments.length, done, updated_at: deps.now().toISOString() }).eq('idempotency_key', idempotencyKey);
    }
    await deps.db.from('ingest_jobs').update({ status: 'completed', total: segments.length, done, updated_at: deps.now().toISOString() }).eq('idempotency_key', idempotencyKey);
    await deps.db.from('documents').update({ status: 'ready', updated_at: deps.now().toISOString() }).eq('id', documentId);
    return { documentId, total: segments.length, done, reused: false };
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : 'ingest_failed';
    await deps.db.from('ingest_jobs').update({ status: 'failed', total: segments.length, done, error_code: code.slice(0, 40), updated_at: deps.now().toISOString() }).eq('idempotency_key', idempotencyKey);
    await deps.db.from('documents').update({ status: 'failed', updated_at: deps.now().toISOString() }).eq('id', documentId);
    throw error;
  }
}

export const createImportRoute = (deps: Deps): Route => async ({ request, user }) => {
  const admin = requireRole(user, ADMIN_ONLY, deps.BackendError);
  if (request.method !== 'POST') throw new deps.BackendError('method_not_allowed', 405);
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) throw new deps.BackendError('payload_too_large', 413);
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new deps.BackendError('invalid_input', 400); }
  let source: LawSource;
  try { source = validate(parsed); } catch { throw new deps.BackendError('invalid_input', 400); }
  const result = await importLaw(deps, source, admin);
  return Response.json(result, { status: result.reused ? 200 : 201 });
};
```

`createDocumentRoute`（追加到同文件，Task 10 溯源页依赖）：

```ts
export const createDocumentRoute = (deps: Deps): Route => async ({ request }) => {
  const url = new URL(request.url);
  if (url.pathname === '/api/doc' && request.method !== 'GET') throw new deps.BackendError('method_not_allowed', 405);
  const docId = url.pathname.split('/').at(-1) ?? '';
  const docs = await deps.db.from('documents').select('id,title,doc_number,category,effective_on,source_url,status').eq('id', docId).limit(1);
  const doc = docs.data[0];
  if (!doc) throw new deps.BackendError('not_found', 404);
  const chunkResult = await deps.db.from('chunks').select('id,ord,article_no,text,token_count,source_url,doc_number,effective_on').eq('doc_id', docId).order('ord', { ascending: true }).limit(500);
  const anchor = url.searchParams.get('a');
  return Response.json({
    document: { id: doc.id, title: doc.title, doc_number: doc.doc_number, category: doc.category, effective_on: doc.effective_on, source_url: doc.source_url, status: doc.status },
    segments: chunkResult.data.map(row => ({ ord: Number(row.ord), article_no: row.article_no, text: row.text })),
    anchor: anchor ?? '',
  });
};
```

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test tests/documents-import.test.ts`
Expected: 6 个测试全部 PASS。若「重复导入」失败，检查 `documents.fingerprint` 读回是否在 insert 之前，以及分片 `insertIfAbsent` 的 `onConflict` 是否写成 `'doc_id,ord'`。

- [ ] **Step 5: 跑全量本地测试**

Run: `npm test`
Expected: PASS，此前所有测试文件（memory-runtime、vector、split-law、provider、auth、search、sdk-surface、documents-import）全部保持绿色（回归守卫）。

- [ ] **Step 6: Commit**

```bash
git add plateau-rag-kb/functions/api/documents.ts plateau-rag-kb/tests/documents-import.test.ts
git commit -m "Add idempotent law import route for administrators"
```

---

### Task 9: 问答路由（拒答判定 + SSE 流式 + `[n]` 引用）与 Function 装配

**Files:**
- Create: `plateau-rag-kb/functions/api/qa.ts`
- Create: `plateau-rag-kb/functions/api/auth.ts`（登录/注册/登出/邀请码路由：主链路要先能登录才能问）
- Modify: `plateau-rag-kb/functions/app.ts`（替换 Task 1 的最小装配）、`plateau-rag-kb/dev/local-backend.mts`（入口解析会话后传 `ctx.user`）
- Create: `plateau-rag-kb/functions/index.ts`（唯一 Function 入口，保留 `Deno.serve`）
- Test: `plateau-rag-kb/tests/qa.test.ts`、`plateau-rag-kb/tests/wiring.test.ts`

**Interfaces:**
- Consumes: `retrieve` / `Deps` / `Route` / `HandlerCtx`（Task 1 Step 4a + Task 7）、`requireRole` + `ALL_ROLES`（Task 6）、`MODELS`（Task 5）、`resolveSession`（Task 6，仅入口装配用）、`errorResponse` 约定（平台 asset `routes.mjs` 的 `throw BackendError` 形态）。
- Produces:
  - `buildAnswerPrompt(args: { question: string; passages: { n: number; text: string; label: string }[] }): { role: string; content: string }[]`
  - `isRefused(hits: readonly Retrieved[]): boolean`
  - `LEGAL_NOTICE = '以上依据官方发布文本整理，实际执行以最新官方发布文本为准。'`
  - `createQaRoute(deps: Deps): Route` → `POST /api/qa`，响应 `text/event-stream`
  - SSE 事件契约（Task 10 前端与计划 5 对外 API 共用，字段名固定）：
    `event: citations` → `data: {"items":[Citation…]}`
    `event: delta` → `data: {"text":"…"}`
    `event: notice` → `data: {"text":"以官方发布文本为准…"}`
    `event: done` → `data: {"finish_reason":"stop"}`
    `event: refused` → `data: {"reason":"no_hit","message":"知识库未收录相关内容，可换个问法或联系管理员补充。"}`
    `event: error` → `data: {"code":"model_unavailable"}`
  - `createAuthRoutes(deps: Deps): { register: Route; login: Route; logout: Route; invite: Route }` → `POST /api/auth/register`、`POST /api/auth/login`（成功时 `set-cookie: kb_session=<64hex>`；口令错/用户不存在统一 `login_failed` 401；15 分钟窗口内第 11 次 `too_many_requests` 429）、`POST /api/auth/logout`（会话置过期并清 cookie）、`POST /api/admin/invites`（仅 admin，返回一次性明文码）
  - `application(seed: Seed)` 返回 `handle(ctx)` 且挂有 `handle.deps`（入口用它解析会话；`Seed = { db: Db; storage: StorageClient; BackendError: Ctor; fetchImpl?: typeof fetch; apiKey?: string | null }`）。路由前缀正则容忍 `/functions/v1/app`、物理名 `app-d<32hex>`、Provider 可能剥离前缀（与平台 asset 同形）

- [ ] **Step 1: 写失败的测试 `tests/qa.test.ts`**

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryRuntime } from '../dev/memory-runtime.ts';
import { quantize } from '../functions/lib/vector.ts';
import { createQaRoute, buildAnswerPrompt, isRefused, LEGAL_NOTICE } from '../functions/api/qa.ts';
import { MODELS } from '../functions/config/models.ts';

const TABLES = ['app_users', 'invite_codes', 'app_sessions', 'documents', 'chunks', 'ingest_jobs', 'qa_logs'];
const vec = (seed: number) => Array.from({ length: MODELS.embedding.dimensions }, (_, i) => Math.sin(i + seed));

function seeded(streamOut: string[], embedSeed: number) {
  const runtime = createMemoryRuntime({ tables: TABLES });
  runtime.tables.app_users.push({ id: 'u1', username: 'ranger-01', role: 'ranger', status: 'active' });
  runtime.tables.documents.push({ id: 'doc-wet', title: '中华人民共和国湿地保护法', doc_number: '主席令第一一六号', category: 'law', effective_on: '2022-06-01', source_url: 'https://example/wet', status: 'ready' });
  const encoded = quantize(vec(1));
  runtime.tables.chunks.push({ id: 'c0', doc_id: 'doc-wet', ord: 0, article_no: '第二条', text: '本法所称湿地，是指具有生态功能的自然水域。', token_count: 24, embedding: encoded.base64, dim: encoded.dim, quant_scale: encoded.scale, quant_scheme: 'int8_sym', model: MODELS.embedding.model, category: 'law', protect_level: '', region: '', taxon_group: '', source_url: 'https://example/wet', doc_number: '主席令第一一六号', effective_on: '2022-06-01', fingerprint: 'fp0', created_at: '2026-11-16T00:00:00Z' });
  const deps = {
    db: runtime.db, storage: runtime.storage, BackendError: runtime.BackendError,
    embeddings: { embed: async () => [{ vector: vec(embedSeed) }] },
    chat: { complete: async () => '合成回答 [1]', stream: () => ({ [Symbol.asyncIterator]: () => ({ next: async () => (streamOut.length ? { value: streamOut.shift()!, done: false } : { done: true, value: undefined }) }) }) },
    now: () => new Date('2026-11-16T00:00:00Z'),
  };
  return { runtime, deps };
}
const request = (body: unknown) => new Request('http://x/api/qa', { method: 'POST', headers: { 'content-type': 'application/json', cookie: 'kb_session=none' }, body: JSON.stringify(body) });

test('命中时按顺序发 citations → delta* → notice(law) → done', async () => {
  const { deps } = seeded(['湿地是', '具有生态功能的', '自然水域 [1]。'], 1);
  const response = await createQaRoute(deps)({ request: request({ question: '湿地怎么定义' }), user: { id: 'u1', username: 'ranger-01', role: 'ranger' } });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /text\/event-stream/);
  const body = await response.text();
  const events = body.split('\n\n').filter(Boolean).map(block => /^event: (\w+)$/m.exec(block)?.[1]);
  assert.deepEqual(events.slice(0, 1), ['citations']);
  assert.ok(events.filter(e => e === 'delta').length >= 3);
  assert.deepEqual(events.at(-1), 'done');
  assert.ok(events.includes('notice'));
  const citations = JSON.parse(/event: citations\ndata: (.+)/.exec(body)![1]) as { items: { n: number; docTitle: string; permalink: string }[] };
  assert.equal(citations.items[0].n, 1);
  assert.equal(citations.items[0].docTitle, '中华人民共和国湿地保护法');
  assert.equal(citations.items[0].permalink, '/#/doc/doc-wet?a=%E7%AC%AC%E4%BA%8C%E6%9D%A1');
  assert.ok(body.includes('湿地是'));
});

test('未命中直接 refused，不调用聊天模型', async () => {
  const { deps } = seeded(['不该出现'], 9);
  const response = await createQaRoute(deps)({ request: request({ question: '完全无关的问题' }), user: { id: 'u1', username: 'ranger-01', role: 'ranger' } });
  const body = await response.text();
  assert.match(body, /event: refused/);
  assert.ok(!body.includes('不该出现'));
  assert.ok(!/event: delta/.test(body));
});

test('未登录 401、空问题 400、过长问题 400', async () => {
  const { deps } = seeded(['x'], 1);
  const route = createQaRoute(deps);
  await assert.rejects(route({ request: request({ question: 'a' }), user: null }), (e: Error & { status: number }) => e.status === 401);
  await assert.rejects(route({ request: request({ question: '  ' }), user: { id: 'u1', username: 'r', role: 'ranger' } }), (e: Error & { code: string }) => e.code === 'invalid_input');
  await assert.rejects(route({ request: request({ question: '长'.repeat(401) }), user: { id: 'u1', username: 'r', role: 'ranger' } }), (e: Error & { code: string }) => e.code === 'invalid_input');
});

test('检索故障返回安全错误码，不泄露上游细节', async () => {
  const runtime = createMemoryRuntime({ tables: TABLES });
  const deps = {
    db: runtime.db, storage: runtime.storage, BackendError: runtime.BackendError,
    embeddings: { embed: async () => { throw new runtime.BackendError('model_unavailable', 503); } },
    chat: { complete: async () => '', stream: () => ({ [Symbol.asyncIterator]: () => ({ next: async () => ({ done: true, value: undefined }) }) }) },
    now: () => new Date(),
  };
  const response = await createQaRoute(deps)({ request: request({ question: '湿地' }), user: { id: 'u1', username: 'r', role: 'ranger' } });
  assert.equal(response.status, 503);
  const text = await response.text();
  assert.match(text, /"error":"model_unavailable"/);
  assert.ok(!text.includes('api.siliconflow'));
});

test('提问留痕：命中与拒答都写 qa_logs', async () => {
  const { runtime, deps } = seeded(['回答 [1]。'], 1);
  const route = createQaRoute(deps);
  const hit = await route({ request: request({ question: '湿地怎么定义' }), user: { id: 'u1', username: 'ranger-01', role: 'ranger' } });
  await hit.text();
  assert.equal((runtime.tables.qa_logs[0] as Record<string, unknown>).user_id, 'u1');
  assert.equal((runtime.tables.qa_logs[0] as Record<string, unknown>).refused, false);
  const missed = await createQaRoute({ ...deps, embeddings: { embed: async () => [{ vector: vec(9) }] } })({ request: request({ question: '无关问题' }), user: { id: 'u1', username: 'ranger-01', role: 'ranger' } });
  await missed.text();
  assert.equal(runtime.tables.qa_logs.length, 2);
  assert.equal((runtime.tables.qa_logs[1] as Record<string, unknown>).refused, true);
});

test('提示词强制 [n] 引用且只含提供的段落与标签', () => {
  const messages = buildAnswerPrompt({ question: '湿地怎么定义', passages: [{ n: 1, text: '本法所称湿地…', label: '《湿地保护法》第二条' }] });
  assert.equal(messages[0].role, 'system');
  assert.match(messages[0].content, /\[1\]/);
  assert.ok(messages.some(m => /第[一二三]条|湿地保护法/.test(m.content)));
  assert.ok(!messages.some(m => /undefined|null/.test(m.content)));
});

test('isRefused 只看命中集合，LEGAL_NOTICE 文案固定', () => {
  assert.equal(isRefused([]), true);
  assert.equal(isRefused([{ score: 0.4 }]), false);
  assert.match(LEGAL_NOTICE, /以最新官方发布文本为准/);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test tests/qa.test.ts`
Expected: FAIL，`Cannot find module .../functions/api/qa.ts`。

- [ ] **Step 3: 实现 `functions/api/qa.ts`**

```ts
import { retrieve } from './search.ts';
import { MODELS } from '../config/models.ts';
import { requireRole, ALL_ROLES } from '../auth/roles.ts';
import type { Deps, Retrieved, Route } from '../types.ts';

export const LEGAL_NOTICE = '以上依据官方发布文本整理，实际执行以最新官方发布文本为准。';
const MAX_QUESTION = 400;

export function isRefused(hits: readonly { score: number }[]): boolean { return hits.length === 0; }

export function buildAnswerPrompt(args: { question: string; passages: { n: number; text: string; label: string }[] }): { role: string; content: string }[] {
  const corpus = args.passages.map(passage => `[${passage.n}]（${passage.label}）${passage.text}`).join('\n\n');
  return [
    { role: 'system', content: [
      '你是高原生态保护知识库助手。',
      '只能依据下面提供的资料回答，禁止使用资料之外的知识。',
      '每个结论句末必须标注来源编号，格式为 [1]、[2]，编号只能取自所给资料，不得自造。',
      '资料不足以回答时，直接说明无法回答，不要推测。',
      '回答使用简体中文，简洁、面向管护员。',
      '资料：',
      corpus,
    ].join('\n') },
    { role: 'user', content: args.question },
  ];
}

function encode(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export const createQaRoute = (deps: Deps): Route => async ({ request, user }) => {
  const askedBy = requireRole(user, ALL_ROLES, deps.BackendError);
  if (request.method !== 'POST') throw new deps.BackendError('method_not_allowed', 405);
  const body = await request.json().catch(() => ({})) as { question?: unknown; category?: unknown };
  const question = typeof body.question === 'string' ? body.question.trim() : '';
  if (!question || question.length > MAX_QUESTION) throw new deps.BackendError('invalid_input', 400);
  const category = typeof body.category === 'string' && /^[a-z_]{1,20}$/.test(body.category) ? body.category : undefined;

  let hits: Retrieved[];
  try {
    hits = await retrieve(deps, { query: question, category, limit: 6 });
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : 'search_failed';
    const status = error && typeof error === 'object' && 'status' in error ? Number((error as { status: unknown }).status) || 503 : 503;
    return Response.json({ error: code }, { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  }
  // 提问记录（spec §3 qa_logs）：只记问题原文与命中片段 id，失败不影响回答。
  try {
    await deps.db.from('qa_logs').insert({
      id: crypto.randomUUID(), user_id: askedBy.id, question,
      hit_chunk_ids: hits.map(hit => hit.chunkId).join(','), refused: hits.length === 0,
      created_at: deps.now().toISOString(),
    });
  } catch { /* 记录失败不阻断问答 */ }
  if (isRefused(hits)) {
    return new Response(encode('refused', { reason: 'no_hit', message: '知识库未收录相关内容，可换个问法或联系管理员补充。' }) + encode('done', { finish_reason: 'refused' }),
      { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' } });
  }

  const passages = hits.map(hit => ({ n: hit.citation.n, text: hit.text, label: `《${hit.citation.docTitle}》${hit.citation.articleNo}` }));
  const stream = deps.chat.stream({ model: MODELS.chat.primary, messages: buildAnswerPrompt({ question, passages }) });
  const encoder = new TextEncoder();
  const body2 = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(encoder.encode(encode('citations', { items: hits.map(hit => hit.citation) })));
      let emitted = false;
      try {
        for await (const piece of stream) { emitted = true; controller.enqueue(encoder.encode(encode('delta', { text: piece }))); }
        if (!emitted) { controller.enqueue(encoder.encode(encode('refused', { reason: 'empty_answer', message: '本次未能组织出答案，请重试。' }))); }
        else if (hits.some(hit => hit.category === 'law')) { controller.enqueue(encoder.encode(encode('notice', { text: LEGAL_NOTICE }))); }
        controller.enqueue(encoder.encode(encode('done', { finish_reason: emitted ? 'stop' : 'empty' })));
      } catch (error) {
        const code = error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : 'model_unavailable';
        controller.enqueue(encoder.encode(encode('error', { code })));
      } finally { controller.close(); }
    },
  });
  return new Response(body2, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' } });
};
```

- [ ] **Step 4a: 实现 `functions/api/auth.ts`（登录/注册/登出/邀请码路由）**

没有登录路由就无法跑通「登录后提问」这条主链路，因此本任务把 Task 6 的账号原语接成 HTTP 路由（后台管理界面仍属计划 4）。

```ts
import type { AppRole, Deps, Route } from '../types.ts';
import { createSession, hashToken, readSessionToken, SESSION_COOKIE } from '../auth/session.ts';
import { createInviteCode, redeemInviteCode } from '../auth/invites.ts';
import { verifyPassword } from '../auth/password.ts';
import { requireRole, ADMIN_ONLY } from '../auth/roles.ts';

const WINDOW_MS = 15 * 60_000;
const MAX_LOGIN_ATTEMPTS = 10;
const MAX_JSON_BYTES = 8_192; // Global Constraints：普通 JSON 请求体上限

async function readJson(deps: Deps, request: Request): Promise<Record<string, unknown>> {
  if (request.method !== 'POST') throw new deps.BackendError('method_not_allowed', 405);
  const raw = await request.text();
  if (raw.length > MAX_JSON_BYTES) throw new deps.BackendError('payload_too_large', 413);
  try { return JSON.parse(raw) as Record<string, unknown>; }
  catch { throw new deps.BackendError('invalid_input', 400); }
}

/** 登录限速：键＝来源 + 用户名，15 分钟窗口。平台无事务，读写非原子，只用于挡明显爆破（spec §9）。 */
async function throttle(deps: Deps, key: string, limit: number): Promise<void> {
  const rows = await deps.db.from('rate_limits').select('key,count').eq('key', key).limit(1);
  const row = rows.data[0] as { count: unknown } | undefined;
  const count = Number(row?.count ?? 0);
  if (count >= limit) throw new deps.BackendError('too_many_requests', 429);
  const window = new Date(Math.floor(deps.now().getTime() / WINDOW_MS) * WINDOW_MS).toISOString();
  const updated_at = deps.now().toISOString();
  if (row) await deps.db.from('rate_limits').update({ count: count + 1, window, updated_at }).eq('key', key);
  else await deps.db.from('rate_limits').insert({ key, window, count: 1, updated_at });
}

export function createAuthRoutes(deps: Deps) {
  const register: Route = async ({ request }) => {
    const body = await readJson(deps, request);
    const created = await redeemInviteCode(deps.db, deps,
      String(body.code ?? ''), String(body.username ?? ''), String(body.password ?? ''));
    return Response.json({ id: created.id, status: 'registered' }, { status: 201, headers: { 'cache-control': 'no-store' } });
  };

  const login: Route = async ({ request }) => {
    const body = await readJson(deps, request);
    const username = String(body.username ?? '').trim();
    const password = String(body.password ?? '');
    const origin = (request.headers.get('x-forwarded-for') ?? 'local').split(',')[0].trim();
    await throttle(deps, `login:${origin}:${username}`, MAX_LOGIN_ATTEMPTS);
    const rows = await deps.db.from('app_users').select('id,username,role,status,password_json').eq('username', username).limit(1);
    const found = rows.data[0] as { id: string; username: string; role: AppRole; status: string; password_json: string } | undefined;
    const ok = !!found && found.status === 'active'
      && await verifyPassword(JSON.parse(found.password_json), password);
    // 用户名不存在与口令错误同一码同一文案，避免账号枚举。
    if (!ok) throw new deps.BackendError('login_failed', 401);
    const { cookie } = await createSession(deps.db, deps, found.id);
    return Response.json({ ok: true, username: found.username, role: found.role },
      { headers: { 'set-cookie': cookie, 'cache-control': 'no-store' } });
  };

  const logout: Route = async ({ request }) => {
    const token = readSessionToken(request.headers.get('cookie'));
    if (token) await deps.db.from('app_sessions').update({ expires_at: deps.now().toISOString() }).eq('token_hash', await hashToken(token));
    return Response.json({ ok: true }, { headers: { 'set-cookie': `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`, 'cache-control': 'no-store' } });
  };

  const invite: Route = async ({ request, user }) => {
    const admin = requireRole(user, ADMIN_ONLY, deps.BackendError);
    await readJson(deps, request); // 统一方法与体积校验；邀请码生成不需要字段
    const code = await createInviteCode(deps.db, deps, admin);
    return Response.json({ code, note: '把邀请码交给管护员；一次性，30 天内有效。' }, { status: 201, headers: { 'cache-control': 'no-store' } });
  };

  return { register, login, logout, invite };
}
```

- [ ] **Step 4b: 实现 `functions/app.ts` 完整装配（覆盖 Task 1 的最小版本）**

```ts
import { createSearchRoute } from './api/search.ts';
import { createImportRoute, createDocumentRoute } from './api/documents.ts';
import { createQaRoute } from './api/qa.ts';
import { createAuthRoutes } from './api/auth.ts';
import { createChat, createEmbeddings } from './lib/provider/siliconflow.ts';
import type { Ctor, Db, Deps, HandlerCtx, Route, StorageClient } from './types.ts';

export type Seed = {
  db: Db; storage: StorageClient; BackendError: Ctor;
  fetchImpl?: typeof fetch; apiKey?: string | null;
};

export function application(seed: Seed) {
  const fetchImpl = seed.fetchImpl ?? fetch;
  const provider = { fetchImpl, apiKey: seed.apiKey ?? null, BackendError: seed.BackendError };
  const deps: Deps = {
    db: seed.db, storage: seed.storage, BackendError: seed.BackendError,
    embeddings: createEmbeddings(provider), chat: createChat(provider),
    now: () => new Date(),
  };
  const auth = createAuthRoutes(deps);
  const routes: [RegExp, readonly string[], Route][] = [
    [/^\/api\/health$/, ['GET'], async () => Response.json({ ok: true })],
    [/^\/api\/auth\/register$/, ['POST'], auth.register],
    [/^\/api\/auth\/login$/, ['POST'], auth.login],
    [/^\/api\/auth\/logout$/, ['POST'], auth.logout],
    [/^\/api\/admin\/invites$/, ['POST'], auth.invite],
    [/^\/api\/search$/, ['POST'], createSearchRoute(deps)],
    [/^\/api\/qa$/, ['POST'], createQaRoute(deps)],
    [/^\/api\/admin\/documents\/import$/, ['POST'], createImportRoute(deps)],
    [/^\/api\/doc\/[0-9a-f-]{36}$/, ['GET'], createDocumentRoute(deps)],
  ];
  async function handle(ctx: HandlerCtx): Promise<Response> {
    const url = new URL(ctx.request.url);
    // 网关保留业务后缀并把 app 换成物理函数名；Provider 也可能剥掉 /functions/v1。
    const match = url.pathname.match(/^\/(?:functions\/v1\/)?(?:app|app-d[0-9a-f]{32})(\/.*)?$/);
    const path = match ? (match[1] ?? '/') : url.pathname;
    for (const [pattern, methods, route] of routes) {
      if (!pattern.test(path)) continue;
      if (!methods.includes(ctx.request.method)) throw new seed.BackendError('method_not_allowed', 405);
      return route({ request: ctx.request, user: ctx.user });
    }
    throw new seed.BackendError('not_found', 404);
  }
  // deps 暴露给入口做会话解析；路由本身不读 cookie（权限只在路由内 requireRole 判）。
  return Object.assign(handle, { deps });
}
```

- [ ] **Step 4c: 实现唯一 Function 入口 `functions/index.ts`**

平台文档要求保留 `index.ts` + `Deno.serve` 形态，因此**不新增 `handler.ts`**；`_qoder/` 由平台在构建时注入，不打进 ZIP。

```ts
import { BackendError, createDatabaseClient, createSiteContext, errorResponse } from './_qoder/backend.mjs';
import { createStorageClient } from './_qoder/storage.mjs';
import { application } from './app.ts';
import { resolveSession } from './auth/session.ts';

const app = application({
  db: createDatabaseClient(),
  storage: createStorageClient(),
  BackendError,
  // 凭据只从平台 Secrets 读取（spec §9）；缺失时模型调用返回 model_not_configured，属预期降级。
  apiKey: Deno.env.get('LLM_API_KEY') ?? null,
});

Deno.serve(async request => {
  let context: { requestId?: string } | undefined;
  try {
    // forwardApplicationCredentials：Task 11 的 echo 验收与后续 Agent Bearer token 依赖它保留 Authorization 头。
    context = createSiteContext(request, { forwardApplicationCredentials: true });
    const user = await resolveSession(app.deps.db, app.deps, request.headers.get('cookie'));
    return await app({ request, user });
  } catch (error) {
    return errorResponse(error, context?.requestId);
  }
});
```

- [ ] **Step 4d: 更新 `dev/local-backend.mts`（本地会话解析 + 一次性本地管理员）**

三处改动，其余保持 Task 1 版本不变。本地管理员只存在于内存表、重启即清空，用于跑通「登录 → 提问」链路，**不是云端账号**。

1）表清单补全（与 Task 4 迁移一致）：

```ts
const TABLES = ['app_users', 'invite_codes', 'app_sessions', 'documents', 'chunks', 'ingest_jobs', 'qa_logs', 'rate_limits'];
const runtime = createMemoryRuntime({ tables: TABLES });
```

2）装配与本地管理员（替换原 `const handle = application({...})` 一行；`createSession(db, deps, userId)` 是 Task 6 的签名）：

```ts
import { application } from '../functions/app.ts';
import { createSession, resolveSession } from '../functions/auth/session.ts';
import { hashPassword } from '../functions/auth/password.ts';

const app = application({ db: runtime.db, storage: runtime.storage, BackendError: runtime.BackendError });
const adminId = crypto.randomUUID();
const adminPassword = process.env.LOCAL_ADMIN_PASSWORD ?? `local-${Math.random().toString(36).slice(2, 10)}`;
await runtime.db.from('app_users').insert({
  id: adminId, username: 'plateau-admin', role: 'admin', status: 'active',
  password_json: JSON.stringify(await hashPassword(adminPassword)), created_at: new Date().toISOString(),
});
const { cookie: adminCookie } = await createSession(runtime.db, app.deps, adminId);
```

启动日志追加两行，供本地 curl 与 Task 10 浏览器验收使用：

```ts
console.log(`本地管理员 plateau-admin 口令：${adminPassword}`);
console.log(`本地会话 cookie（仅供本机 curl 调试）：${adminCookie}`);
```

3）请求分发处把 `const response = await handle({ request, user: null });` 换成：

```ts
const user = await resolveSession(runtime.db, app.deps, request.headers.get('cookie'));
const response = await app({ request, user });
```

- [ ] **Step 5: 写装配与登录路由回归测试 `tests/wiring.test.ts`**

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryRuntime } from '../dev/memory-runtime.ts';
import { application } from '../functions/app.ts';
import { hashPassword } from '../functions/auth/password.ts';
import { hashToken } from '../functions/auth/session.ts';

const TABLES = ['app_users', 'invite_codes', 'app_sessions', 'documents', 'chunks', 'ingest_jobs', 'qa_logs', 'rate_limits'];
const build = () => {
  const runtime = createMemoryRuntime({ tables: TABLES });
  const app = application({ db: runtime.db, storage: runtime.storage, BackendError: runtime.BackendError, apiKey: null });
  const call = (path: string, init?: RequestInit, user: Parameters<typeof app>[0]['user'] = null) =>
    app({ request: new Request(`http://x${path}`, init), user });
  return { runtime, app, call };
};
const json = (body: unknown, headers: Record<string, string> = {}) => ({
  method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
});

test('未知路由 404 not_found；健康路由 200', async () => {
  const { call } = build();
  const missing = await call('/api/none').catch(error => error);
  assert.equal(missing.code, 'not_found');
  const ok = await call('/api/health');
  assert.deepEqual(await ok.json(), { ok: true });
});

test('物理函数名前缀与 /functions/v1 变体都能路由', async () => {
  const { app, runtime } = build();
  for (const base of ['http://x/functions/v1/app', 'http://x/app-d0123456789abcdef0123456789abcdef']) {
    const response = await app({ request: new Request(`${base}/api/health`), user: null });
    assert.equal(response.status, 200);
  }
  assert.equal(typeof runtime.tables.qa_logs, 'object');
});

test('方法不符 405 且不进业务逻辑', async () => {
  const { call } = build();
  const error = await call('/api/search', { method: 'GET' }, { id: 'u', username: 'u', role: 'ranger' }).catch(e => e);
  assert.equal(error.code, 'method_not_allowed');
  assert.equal(error.status, 405);
});

test('口令正确才发 cookie；错误口令与不存在用户同一码', async () => {
  const { call, runtime } = build();
  const record = await hashPassword('Wetland2026!');
  await runtime.db.from('app_users').insert({ id: 'u1', username: 'plateau-admin', role: 'admin', status: 'active', password_json: JSON.stringify(record), created_at: '2026-11-16T00:00:00Z' });
  const wrong = await call('/api/auth/login', json({ username: 'plateau-admin', password: 'nope' })).catch(e => e);
  assert.equal(wrong.code, 'login_failed');
  assert.equal(wrong.status, 401);
  const ghost = await call('/api/auth/login', json({ username: 'ghost', password: 'nope' })).catch(e => e);
  assert.equal(ghost.code, 'login_failed');
  const ok = await call('/api/auth/login', json({ username: 'plateau-admin', password: 'Wetland2026!' }));
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get('set-cookie') ?? '';
  assert.match(cookie, /^kb_session=[0-9a-f]{64}; HttpOnly/);
  const token = cookie.slice('kb_session='.length).split(';')[0];
  const stored = JSON.stringify(runtime.tables.app_sessions);
  assert.ok(stored.includes(await hashToken(token)), '库内应存 token 摘要');
  assert.ok(!stored.includes(token), '明文 token 不得落库');
});

test('登录限速：第 11 次尝试 429', async () => {
  const { call } = build();
  let last: unknown;
  for (let attempt = 0; attempt < 11; attempt += 1) last = await call('/api/auth/login', json({ username: 'nobody', password: 'whatever' }), null).catch(error => error);
  assert.equal((last as { code: string }).code, 'too_many_requests');
  assert.equal((last as { status: number }).status, 429);
});

test('缺密钥时问答返回 model_not_configured 而非崩溃', async () => {
  const { call } = build();
  const response = await call('/api/qa', json({ question: '湿地' }), { id: 'u', username: 'u', role: 'ranger' });
  assert.equal(response.status, 503);
  assert.match(await response.text(), /"error":"model_not_configured"/);
});
```

Run: `node --test tests/wiring.test.ts`
Expected: 6 个测试全部 PASS。第 4 个里的 `set-cookie` 断言同时验证「会话只存哈希」在装配层生效——明文 token 不出现在 `app_sessions` 行里。

- [ ] **Step 6: 全量测试 + 构建 + 本地端到端**

Run:

```bash
npm test
npm run build
npm run dev:local
```

Expected: `npm test` 全绿（11 个测试文件：memory-runtime、vector、split-law、siliconflow、schema、auth、search、sdk-surface、documents-import、qa、wiring）；`npm run build` 无类型错误。本地后端启动后会打印一次性管理员口令与 cookie，用它走一遍真实闭环（无云端、无 Key 时预期在模型调用处返回 `model_not_configured`，这是**正确降级行为**，不得当作已通过端到端）：

```bash
curl -s -X POST http://127.0.0.1:8787/api/admin/documents/import -H 'content-type: application/json' --data @- <<'JSON'
{"title":"测试法规","docNumber":"测试字〔2026〕1号","effectiveOn":"2026-01-01","sourceUrl":"https://example.gov.cn/test","articles":[{"articleNo":"第一条","text":"为验证链路而设的条款。"}]}
JSON
```

Expected 1：`{"error":"login_required"}` —— 未带 cookie 时装配生效、鉴权先于业务。

```bash
curl -s -X POST http://127.0.0.1:8787/api/auth/login -H 'content-type: application/json' -c /tmp/kb-cookies.txt \
  --data '{"username":"plateau-admin","password":"<启动日志里的口令>"}'
curl -s -X POST http://127.0.0.1:8787/api/qa -H 'content-type: application/json' -b /tmp/kb-cookies.txt --data '{"question":"湿地怎么定义"}'
```

Expected 2：登录返回 `{"ok":true,...}` 且 `set-cookie` 里是 64 位十六进制 token；问答返回 `{"error":"model_not_configured"}`（无 Key 的预期结果）。把两条实际输出记进 Task 11 的验收说明，不得在此处宣称端到端已通过。

- [ ] **Step 7: Commit**

```bash
git add plateau-rag-kb/functions plateau-rag-kb/dev/local-backend.mts plateau-rag-kb/tests/qa.test.ts plateau-rag-kb/tests/wiring.test.ts
git commit -m "Add streaming answer route and wire function handlers"
```

---

### Task 10: 草甸门户首屏与溯源页（本地端到端可见）

**Files:**
- Modify: `plateau-rag-kb/src/App.tsx`
- Create: `plateau-rag-kb/src/api/client.ts`
- Create: `plateau-rag-kb/src/components/{AskPanel,CitationList,DocAnchorView,LoginPanel}.tsx`
- Modify: `plateau-rag-kb/src/globals.css`
- Modify: `plateau-rag-kb/vite.config.ts`（本地把 `/functions/v1/app` 代理到 `127.0.0.1:8787`，与线上同源同路径）
- Test: `plateau-rag-kb/tests/frontend-contract.test.ts`

**Interfaces:**
- Consumes: Task 9 的 SSE 事件名与字段（`citations/delta/notice/done/refused/error`）、`POST /api/auth/login` 与 `POST /api/auth/logout`（Task 9）、`/api/search` 的 `items[].citation`、`/api/doc/{id}` 的 `{document,segments,anchor}`、`kb_session` HttpOnly cookie（前端不解析 token，也不接触任何凭据）。
- Produces: 页面路由 hash `#/ask`、`#/doc/{id}?a={条号}`、`#/login`；后续计划（图鉴、后台、AI 接口页）在同一 `App.tsx` 路由表上追加。

- [ ] **Step 1: 写契约测试 `tests/frontend-contract.test.ts`（不引入 vitest，只校验源码与产物）**

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('前端事件名与后端 SSE 契约一致', () => {
  const client = read('../src/api/client.ts');
  for (const event of ['citations', 'delta', 'notice', 'done', 'refused', 'error']) {
    assert.ok(client.includes(event), `client.ts 未处理 ${event} 事件`);
  }
  assert.doesNotMatch(client, /LLM_API_KEY|api\.siliconflow/, '前端不得出现上游地址或密钥名');
  // 同域固定基址：本地靠 vite 代理，不允许按环境拼不同地址。
  assert.match(client, /const base = '\/functions\/v1\/app';/);
  assert.doesNotMatch(client, /import\.meta\.env\./, '前端不得用环境变量切换接口地址');
});

test('引用与溯源 UI 存在，文案符合产品语言要求', () => {
  const ask = read('../src/components/AskPanel.tsx');
  assert.match(ask, /\[\$\{?citation\.n|\[n\]|引用/);
  assert.match(read('../src/components/CitationList.tsx'), /permalink/);
  const doc = read('../src/components/DocAnchorView.tsx');
  assert.match(doc, /article_no/);
  assert.match(doc, /API_BASE/, '取数路径只在 client.ts 里定义一次');
  assert.doesNotMatch(doc, /\/functions\/v1\/app/, '组件内不得重复写函数路径');
  assert.match(ask, /知识库未收录/);
  assert.doesNotMatch(ask, /status === 4\d\d|HTTP |错误码：|error_code/, '界面不得出现 HTTP 码或英文错误码');
});

test('构建产物存在且入口含根节点', () => {
  assert.ok(existsSync(new URL('../dist/index.html', import.meta.url)), '先执行 npm run build');
  const html = read('../dist/index.html');
  assert.match(html, /<div id="root">/);
  assert.match(html, /高原生态/);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test tests/frontend-contract.test.ts`
Expected: FAIL（`Cannot find module`→`ENOENT ... src/api/client.ts`）。

- [ ] **Step 3: 实现 `src/api/client.ts`**

```ts
// 与线上同路径：函数与站点同域，本地由 vite dev server 代理到 127.0.0.1:8787（见 vite.config.ts）。
// 不引入环境变量拼接基址，避免本地板子与线上行为不一致。
const base = '/functions/v1/app';
export const API_BASE = base;

export type Citation = {
  n: number; docTitle: string; docNumber: string; articleNo: string;
  effectiveOn: string; sourceUrl: string; permalink: string;
};

export type QaHandlers = {
  onCitations(items: Citation[]): void; onDelta(text: string): void;
  onNotice(text: string): void; onRefused(message: string): void; onError(code: string): void;
};

export async function ask(question: string, handlers: QaHandlers, signal?: AbortSignal): Promise<void> {
  const response = await fetch(`${base}/api/qa`, {
    method: 'POST', credentials: 'same-origin', signal,
    headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question }),
  });
  if (!response.ok && !response.headers.get('content-type')?.includes('text/event-stream')) {
    const payload = await response.json().catch(() => ({ error: 'request_failed' })) as { error?: string };
    handlers.onError(String(payload.error ?? 'request_failed'));
    return;
  }
  if (!response.body) { handlers.onError('stream_unavailable'); return; }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary;
    while ((boundary = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const event = /^event: (.+)$/m.exec(block)?.[1];
      const data = /^data: (.+)$/m.exec(block)?.[1];
      if (!event || !data) continue;
      const payload = JSON.parse(data) as Record<string, unknown>;
      if (event === 'citations') handlers.onCitations(payload.items as Citation[]);
      else if (event === 'delta') handlers.onDelta(String(payload.text ?? ''));
      else if (event === 'notice') handlers.onNotice(String(payload.text ?? ''));
      else if (event === 'refused') handlers.onRefused(String(payload.message ?? '知识库未收录相关内容'));
      else if (event === 'error') handlers.onError(String(payload.code ?? 'model_unavailable'));
    }
  }
}

export async function login(username: string, password: string): Promise<{ ok: boolean; role?: string; error?: string }> {
  const response = await fetch(`${base}/api/auth/login`, {
    method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }),
  }).catch(() => null);
  if (!response) return { ok: false, error: 'network' };
  const payload = await response.json().catch(() => ({ error: 'request_failed' })) as { error?: string; role?: string };
  return response.ok ? { ok: true, role: payload.role } : { ok: false, error: payload.error ?? 'request_failed' };
}

export async function logout(): Promise<void> {
  await fetch(`${base}/api/auth/logout`, { method: 'POST', credentials: 'same-origin' }).catch(() => null);
}
```

登录路由由 Task 9 交付，本任务直接接入：本地用 `npm run dev:local` 启动日志里打印的一次性管理员口令登录（该账号只存在于内存表，**不是云端账号**，验收记录里要这样注明）；`LoginPanel` 在 `error === 'login_failed'` 时显示「用户名或口令不对」，在 `'too_many_requests'` 时显示「试得太频繁了，请 15 分钟后再来」，不得显示假成功。

- [ ] **Step 4: 配置本地代理，实现四个组件与 `App.tsx` 路由**

先把 `vite.config.ts` 的 dev server 配成与线上同路径（同源，cookie 与 CSRF 行为一致，前端代码里不需要任何环境分支）：

```ts
export default defineConfig({
  // …starter 既有配置保持不动
  server: {
    host: '127.0.0.1',
    port: 5199,
    proxy: { '/functions/v1/app': { target: 'http://127.0.0.1:8787', changeOrigin: false } },
  },
});
```

`src/App.tsx` 用 hash 路由（无新依赖）：`#/ask`（默认）、`#/doc/{id}?a=`、`#/login`、门户卡片首屏遵循 spec §8 方向 C「草甸门户」：首页四张液态玻璃卡片（生态问答 / 物种图鉴 / 法规文献 / 管护员登录），问答页为「对话区 + 引用侧栏」工作台；图鉴与法规列表页本计划只显示「计划 3 / 计划 4 交付」的空态卡，不得显示假数据。CSS 变量沿用 starter 的 `src/globals.css` token，玻璃质感用 `backdrop-filter: blur()` + 高光边缘，并加 `@media (prefers-reduced-transparency: reduce)` 降级为实色背景。

`AskPanel` 关键实现要求（Step 1 契约测试会检查）：

```tsx
const [citations, setCitations] = useState<Citation[]>([]);
const [text, setText] = useState('');
const [notice, setNotice] = useState('');
const [refused, setRefused] = useState('');
const [errorCode, setErrorCode] = useState('');
const answer = useRef<HTMLDivElement>(null);
// 提交：ask(question, { onCitations: setCitations, onDelta: chunk => setText(prev => prev + chunk),
//   onNotice: setNotice, onRefused: setRefused, onError: setErrorCode })
// 渲染：正文中的 [n] 用 /\[(\d+)\]/g 替换成可点击 <button>，点击后 location.hash = citation.permalink
// 侧栏：CitationList 显示 [n] 文档名 + 条号 + 文号 + 生效日期 + 「查看原文」链接
// 错误码到产品语言映射（不得显示 HTTP 码）：
const COPY: Record<string, string> = {
  model_not_configured: '知识库助手还没接通，请联系管理员完成配置。',
  model_rate_limited: '问题太密集了，稍等十几秒再问一次。',
  model_unavailable: '助手暂时不可用，请稍后重试。',
  login_required: '需要登录后才能提问。',
  login_failed: '用户名或口令不对。',
  too_many_requests: '试得太频繁了，请 15 分钟后再来。',
  invalid_input: '问题格式不对，请重新输入。',
  not_found: '没找到这份资料，可能已被管理员下架。',
  search_failed: '没能检索到可用资料，请稍后重试。',
  request_failed: '网络有点问题，请稍后重试。',
  network: '连不上服务器，请检查网络后重试。',
};
// 未登记 code 一律落到 request_failed 文案；界面任何位置都不得出现 HTTP 状态码或英文 code。
```

`CitationList.tsx` 接收 `items: Citation[]`，每项渲染 `<a href={item.permalink}>`。`DocAnchorView.tsx` 用 `client.ts` 导出的 `API_BASE` 拼 `/api/doc/{id}` 取 `document` 与 `segments`（组件内不再重复写函数路径），按 `a=` 参数滚动到对应 `article_no` 段落（`document.getElementById(...)?.scrollIntoView`），页头显示标题、文号、生效日期与来源链接。

- [ ] **Step 5: 跑契约测试 + 构建 + 本地浏览器验收**

Run:

```bash
npm test
npm run build
npm run dev:local &
npm run dev &
```

Expected: `node --test tests/frontend-contract.test.ts` PASS（3 个）。随后在浏览器打开 vite 给出的 `http://127.0.0.1:5199/`，逐项核对并把结果写进 `docs/superpowers/plans/2026-11-16-plateau-rag-kb-acceptance.md`：

- [ ] 首页四卡片可见、明暗自适应、移动端单列不溢出。
- [ ] 用启动日志里的本地管理员口令在 `#/login` 登录成功，顶栏出现用户名与「退出」；错误口令显示「用户名或口令不对。」而不是 HTTP 码。
- [ ] 提问后引用侧栏先出现、正文逐字追加、`[n]` 可点击并跳到 `#/doc/{id}?a=条号`。
- [ ] 溯源页显示标题/文号/生效日期/来源链接与对应条原文。
- [ ] 无命中问题显示「知识库未收录相关内容」而非报错页。
- [ ] 未配置 Key 时显示「知识库助手还没接通，请联系管理员完成配置。」（本机 `LLM_API_KEY` 缺失属预期，此项**只证明降级路径**，不证明端到端命中）。
- [ ] 浏览器 Network 面板里所有请求都是同域 `/functions/v1/app/…`，页面源码与控制台无密钥、无上游域名。

本机没有 Deno，`functions/index.ts` 的 `Deno.serve` 形态只能在云端验证；本地验收走的是 `dev/local-backend.mts`，二者共用同一 `application()` 装配（此项差异要写进验收记录，见文末「未执行检查」）。

- [ ] **Step 6: Commit**

```bash
git add plateau-rag-kb/src plateau-rag-kb/vite.config.ts docs/superpowers/plans/2026-11-16-plateau-rag-kb-acceptance.md
git commit -m "Add meadow portal first screen with citation trail"
```

---

### Task 11: 云端与真实模型端到端（GATED，需开工授权 + SiliconFlow Key）

**本任务全部是云端写操作与真实计费调用。未同时获得「开工授权」与「SiliconFlow API Key」时，一个都不执行；执行时逐条请示。**

**Files:**
- Create: `.高原生态知识库.qoder.site`（由工具生成，**不可手写**）
- Modify: `plateau-rag-kb/functions/config/models.ts`（Step 3 核对后可能替换两个聊天型号字符串）
- Create: `docs/superpowers/plans/2026-11-16-plateau-rag-kb-runtime-notes.md`（探针与运维实录）

**Interfaces:**
- Consumes: Task 4 的 `migrations/001_init.sql`；Task 5 的 `listModels`；`<SKILL_ROOT>/references/function-backend.md` 的装配与迁移流程。
- Produces: 私有草稿站点、已建表 schemaRef、可用的真实问答链路、回填到 spec §11 的 SiliconFlow 单价与限速数字。

- [ ] **Step 1: 取得授权并创建站点草稿（不发布）**

先向用户复述本任务将产生的云端资源与费用口径，得到明确「同意」后再调用。用 `sites-building` / `sites-hosting` 流程：`prepare_site` 建立 React 产物草稿（站点名「高原生态知识库」，`secretNames: ["LLM_API_KEY"]`，名称须匹配 `[A-Z_][A-Z0-9_]{0,127}` 且不得用保留前缀）。Expected: 返回站点/项目 ID 与本地描述符路径；把该路径记进运维说明，不手写内容。

- [ ] **Step 2: 开通后端（用户已确认需要数据库/函数/存储）**

调用 `ensure_backend`，capabilities 含 `database` + `functions`，`databaseAccessModel: "function_backend"`。随后 `get_site(include: ["backend"])` 读回实际结构。Expected: `function_backend` 生效；`get_database_schema` 返回 schemaRef（打包时需要同一 projectId + `databaseAccess: read_write`）。**注意运维陷阱**：suspend 会吊销数据库凭据且 resume 不自动恢复（平台文档），在站点说明里写明，并在本步骤后不再随意 suspend。

- [ ] **Step 3: 迁移建表（reviewed plan 流程）**

`create_database_migration` 提交 `migrations/001_init.sql` → 审阅返回的 plan（逐表核对表名/列名/索引/约束）→ `apply_database_migration` 用**精确 planRef** → 再次 `get_database_schema` 验证。Expected: 8 表 + 11 索引全部存在（与 Task 4 Step 5 的词法计数一致）；`app_users_role_check` 含 `reviewer`。失败时只回滚本步骤并记录 provider 报错码，不改 SQL 迁就未验证语法（如需改类型，先改文件再重跑 Step 3 与 Task 4 测试）。

- [ ] **Step 4: Secret 由用户在站点设置中录入（本工具无写值能力）**

如实告知：Secret 值只能在 Portal/Sites Settings 的专用输入里填，工具侧只声明名称。请用户把 Key 配到 `LLM_API_KEY` 并确认同步状态，用 `get_site(include: ["secrets"])` 只核对**名称与同步状态**，不读取值。Expected: `sites_secret_not_ready` 阻塞消除后才能继续。

- [ ] **Step 5: 凭据透传与运行时探针**

部署含临时 `/api/echo-auth` 路由的版本，用真实 Authorization 头验证 `createSiteContext(request, { forwardApplicationCredentials: true })` 是否保留凭据（旧 SDK 会静默剥离）；同时实测 Function 超时/内存上限（spec §13 列为无官方数字）。Expected: 把实测数字写进 `…-runtime-notes.md`；echo 不通过则计划 5 的 Agent API 保持 blocked，不得改用通用代理。

- [ ] **Step 6: 型号存在性核对（硬性门槛）**

用 `listModels` 拉取全量型号，核对 `MODELS.embedding.model` 与 `MODELS.chat.primary/light` 四项。Expected: 缺失即替换 `functions/config/models.ts` 中对应字符串并重跑 `npm test`；把最终四项与当时的官方单价、账号 Tier 限速回填 spec §11 表格，替换「官方未公开」标注。

- [ ] **Step 7: embeddings 冲突表述实测**

上传 1 部法规（先 `青藏高原生态保护法`，走 Task 8 的 `/api/admin/documents/import`），刻意包含：长度接近 500 token 的分片、一批正好 32 条、一批 8 条。Expected: 三种情形全部成功；若「每项 ≤512 token」表述为真且触发 400，把 `CHUNK_TOKEN_BUDGET` 下调至实测值、重跑 Task 3 与 `npm test`，并把实测结论写回 spec §4。

- [ ] **Step 8: 真实端到端问答验收**

在私有草稿站点（不公开发布）登录后提问 3 类问题：定义类（命中条款）、跨条综合类、库外问题（必须拒答）。Expected: 引用编号、条号、文号、生效日期与官方来源链接正确；点击引用跳原文锚点正确；涉法回答尾部出现固定提示；库外问题走 `refused` 路径。全部结果与截图记入验收文件。

- [ ] **Step 9: 提交实测记录并请示发布**

```bash
git add plateau-rag-kb/functions/config/models.ts \
  docs/superpowers/plans/2026-11-16-plateau-rag-kb-runtime-notes.md \
  docs/superpowers/plans/2026-11-16-plateau-rag-kb-acceptance.md \
  docs/superpowers/specs/2026-11-16-plateau-rag-kb-design.md
git commit -m "Record cloud probe results for knowledge base launch"
```

Expected: 提交完成。**发布需另行授权**：验收通过后向用户请示，未获同意不得调用发布。

---

## 计划自审（writing-plans 清单）

**1. Spec 覆盖。** 本计划只承担 spec §12「实施与发布顺序」的第 1–3 步（地基 + 空库跑通一条真实问答）。spec 中由后续计划承担的项，本计划**不实现**，逐条登记以免被当作遗漏：批量灌库管线与断点续跑（§4、验收 9 → 计划 2）、物种图鉴与图片 CC 白名单署名（§4、§8、验收 4/5 → 计划 3）、贡献审核流与 reviewer 后台界面（§5、验收 6 → 计划 4；本计划只落 `role` 约束、`requireRole` 谓词与邀请码接口，不做审核队列 UI）、对外 Agent token 申请与 `/api/v1/*`（§6 → 计划 5）、背景自定义 5 项与外观变量（§8、验收 7 → 计划 6）、运行时用量看板（验收 10 → 计划 5）。本计划覆盖：§2 架构与适配层、§3 的 8 张地基表（含 `qa_logs` 留痕与 `rate_limits` 限速计数）、§4 的分片与量化策略、§5 的账号/角色/邀请码底座与**登录退出 HTTP 路由**（Task 9，因此验收 1 的「登录」在本计划即可跑通）、§7 检索拒答与引用强制、§9 的凭据/哈希/幂等/脱敏、验收 1/2/3/8 的本地与首次云端部分。

**2. 占位符扫描。** 全文无「TBD / 适当处理 / 类似 Task N」，也没有留「错误初稿 + 修正说明」的写法：Task 6 `hashToken`、Task 7 `docRows` 与 `parseJsonLimit`、Task 8 `createImportRoute` 头部、Task 9 的路由装配（原 `handler.ts` / `ROUTES` / `never`）此前各有一处需要收敛的草稿，现已全部改为**直接可执行的正确代码**，并同步了配套测试与 `git add` 清单。两处仍由执行者产出内容而非计划贴满代码，均已给定可失败约束：Task 10 Step 4 的 React 组件（接口、事件名、`COPY` 文案映射由 Step 1 契约测试与 Step 5 验收清单锁定）、Task 9 Step 4 的 `application()` 具体装配行（其契约在 Produces 中逐字段给定，由 `tests/wiring.test.ts` 6 个测试锁定）。已知需执行者收紧的类型：`DepsSeed.db/storage` 收紧为 `Db`/`StorageClient` 后 `npm run build` 的 `tsc --noEmit` 必须零错误——这是该步的验收条件。

**3. 类型一致性。** `Deps`（Task 7 Step 1 定义、Task 9 沿用）在 Task 7/8/9 与全部测试中字段一致：`db/storage/BackendError/embeddings/chat/now`，并是 Task 6 `AuthDeps`（`BackendError` + `now`）的超集，因此 `createSession(deps.db, deps, …)` 一类调用在三处同形；`HandlerCtx = { request, user }` 与 `Route = (ctx: HandlerCtx) => Promise<Response>` 只在 Task 1 Step 4a 的 `functions/types.ts` 定义一次，Task 7/8/9 的路由与分派器均按此签名写；`Embeddings.embed` 返回 `{ vector: number[] }[]`，Task 8 用 `vectors[index].vector`、Task 9 用 `vec(embedSeed)` 同形；`retrieve(deps, { query, category?, limit? })` 三处调用签名一致；`Citation` 字段名（`docTitle/docNumber/articleNo/effectiveOn/sourceUrl/permalink`）在 Task 7 后端、Task 10 `client.ts` 与验收清单三处一致；角色常量 `AppRole`/`ALL_ROLES`/`REVIEW_ROLES`/`ADMIN_ONLY` 全部产自 Task 6 `roles.ts`，Task 7/8/9 只 import 不重复定义；`hashToken` 统一为 async（Task 6 测试里 `await import` 后比较）；`requireAppUser` 只保留在 `session.ts` 供单测与将来的独立入口使用，HTTP 路由一律走 `ctx.user` + `requireRole`，不出现第二种鉴权口径。

**4. 未执行检查（必须如实记账，不得声称通过）。**

| 项 | 状态 | 说明 |
|---|---|---|
| `deno check functions/index.ts`（`npm run check:function`） | **not-run** | 本机无 `deno`，starter 的 `dev:function`/`check:function` 均依赖它。Function 侧代码只经 Node type stripping 与内存 harness 验证，Deno 编译与运行时行为待有 Deno 或云端部署时验证。 |
| `migrations/001_init.sql` 被 provider 接受 | **not-run** | 本地仅词法核对（Task 4 Step 5）；真实建表在 Task 11 Step 3。 |
| SiliconFlow 真实接口（含 512-token 冲突表述、`/v1/models`、单价与 Tier 限速） | **gated** | 需 Key（Task 11 Step 4/6/7）。计划内所有 mock 测试不替代实测。 |
| 凭据透传 echo 与运行时探针 | **gated** | Task 11 Step 5。 |
| 前端真实浏览器交互验收 | Task 10 Step 5 执行 | 必须留截图/记录，未完成不得声称端到端通过。 |

**5. 执行环境已知限制。** `Agent` 的 `general-purpose` 类型在本会话被 `disallowedTools` 禁用，因此若选「Subagent-Driven」执行，需用其他可用 agent 类型；不可用时按 writing-plans 的回退口径顺序执行并如实说明「未做独立子代理评审」。

---

## Execution Handoff

计划已存到 [docs/superpowers/plans/2026-11-16-plateau-rag-kb.md](/home/fenta/Desktop/qoder-program/docs/superpowers/plans/2026-11-16-plateau-rag-kb.md)。Task 1–10 全程本地、零云端写操作、零模型计费，符合本轮「先出实施计划，云端暂不动」的授权范围；Task 11 是唯一 GATED 任务，需 SiliconFlow Key + 开工授权才会执行。

两种执行方式（由用户选择，未选定前不开工）：

1. **Subagent-Driven**（writing-plans 推荐）：每个 Task 派一份全新 subagent，任务之间由主会话复核。本会话 `Agent` 的 `general-purpose` 类型被禁用，只能用其他已注册类型（如 `Explore`，但它禁用写工具，不适合实现）；若没有可写的 agent 类型，则按 writing-plans 的回退口径顺序执行，并在验收记录中如实写明「未做独立子代理评审」。
2. **Inline Execution**：用 superpowers:executing-plans 在当前会话按批次执行，每个 Task 结束跑 `npm test` 并提交，批次之间停下来给用户看结果。

无论哪种方式：Task 1–10 只在本地创建 `plateau-rag-kb/` 与文档，不调用任何 Sites 云端写操作；Task 11 每一步单独请示。

