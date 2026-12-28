# 变更记录

兼容性一栏列出该版本支持的 DSH 宿主版本区间。

## 0.4.3

**兼容性**：DSH `0.4.0-rc.1` 运行时修复；沿用 0.4.2 的兼容声明与依赖。

**修复**
- DSH 0.4 的 `agent/created` 事件参数改为 `{ agent, source, signal }`；兼容读取新载荷并保留旧版 Agent 直传形式，修复每模型 `reasoningEfforts` 覆盖在 0.4 上静默失效。
- 等待 `model.select()` 完成再结束创建通知，并继续吞掉单次选择失败以免阻塞 Agent 创建。

## 0.4.2

**兼容性**：沿用 0.3.16 的声明，包含 `^0.3.0-rc.1 || ^0.4.0-alpha.1`；在 0.4.0-alpha.1 构建基线上合并本地 v0.4.1 功能。npm 最新 0.4.0 预发布版本如需使用，请先做隔离 profile 验收。

**变更**
- 以线上 0.3.16 为基线，保留 DSH 0.4 的 `remote:session` 客户端注入迁移、0.4 cohort 依赖与锁文件。
- 回迁此前只存在于本地 v0.4.1 构建产物的增强：6 个模型管理工具、管理 HTTP API、每模型采样温度、推理力度覆盖，以及按模型的缓存键/前缀缓存兼容开关与受控请求体注入。对应实现已恢复为 `src/server/admin.ts`、`src/server/admin-api.ts` 并接入 `src/index.ts`、`src/server/service.ts`、`src/server/adapter.ts`、`src/shared/config.ts`。
- 构建时将 `@deepseek-ai/dsh-tools` 的纯辅助函数内联进宿主 bundle，避免通过本地 `link:` 安装时因未在插件目录物化 peer 而加载失败。
- 不包含旧本地构建里未被引用、且写入本机固定日志路径的 `gemini-prefix-cache.js` 实验模块；本版不会向 Gemini 自动注入伪工具、改写工具声明或重发请求。缓存控制仅为声明式适配；第三方中转的命中率会随通道/账号变化。
- 更新 README：补充模型管理工具、温度/推理力度/缓存键配置示例与 Gemini 隐式缓存说明。

**验证**：服务端与客户端 `tsc --noEmit` 均通过；vitest 5 个文件、68 项全部通过；声明文件与 tsdown 双端产物构建成功。新管理功能来源于本地已运行的 v0.4.1 构建，本次做了源码回迁、类型检查与单元测试，未声称已在 0.4.0 宿主上重新完成整机验收。

## 0.3.16

**兼容性**：dsh `^0.1.2-alpha.2 || ^0.2.0-rc.1 || ^0.2.1-alpha.1 || ^0.2.1-rc.2 || ^0.2.1-rc.3 || ^0.2.1-rc.5 || ^0.2.2-rc.3 || ^0.3.0-rc.1 || ^0.4.0-alpha.1` —— 已在 DSH `0.4.0-alpha.1`（npm CLI，隔离 web profile）上验证。

**变更**
- 构建基线 `@deepseek-ai/*` 从 `0.3.0-rc.1` 升到 `0.4.0-alpha.1`；`@deepseek-ai/cordis` `4.2.0` → `4.2.2-alpha.3`、`@deepseek-ai/schemastery` `3.20.0` → `3.20.2-alpha.3`；每个 DSH peer 追加 `|| ^0.4.0-alpha.1`，cordis / schemastery peer 追加对应预发布范围。
- **代码迁移**：客户端主 `inject` 与 composer 模型座位的子 `inject` 中 `remote.session` 改为 `remote:session`（`ctx.remote.session` 属性访问不变），测试同步更新。
- 增加直接开发依赖 `@deepseek-ai/dsh-client-ui-slots@0.4.0-alpha.1`，避免仅靠自动安装 peer 时锁文件仍解析到 `0.3.0-rc.1`。
- `pnpm-workspace.yaml` 合并补齐 0.4.0-alpha.1 cohort 与相关预发布依赖的 `minimumReleaseAgeExclude`；锁文件无 0.3.0-rc.1 DSH cohort 残留。

**验证**：`pnpm typecheck` / `build` / `test`（66 项）全部通过；在真实 npm `0.4.0-alpha.1` 隔离 web profile 冷启动，客户端产物可访问，模型路由设置页与 composer 模型座位（`.mr-seat-root`）均挂载，无页面/控制台错误。
## 0.3.15

**兼容性**：dsh `^0.1.2-alpha.2 || ^0.2.0-rc.1 || ^0.2.1-alpha.1 || ^0.2.1-rc.2 || ^0.2.1-rc.3 || ^0.2.1-rc.5 || ^0.2.2-rc.3 || ^0.3.0-rc.1` —— 已在 DSH Desktop `0.3.0-rc.1` 上验证（隔离 profile 冷启动通过）。

**变更**
- **行为迁移**：`dsh-host-webserver` 0.3.0 的 `WebRoute` 新增 `auth`（缺省 `'required'`），未声明的路由会在宿主鉴权层直接 503。本插件注册的 RPC 路由自带 Host/Origin 围栏、本就不依赖宿主 Peer，故显式声明 `auth: 'anonymous'` 保持 0.2.x 的等价行为。
- 构建基线升到 `0.3.0-rc.1`；`SnapshotStore<T>` 改为本地结构子集（宿主不再随包发布 `dsh-client-store`）。

**验证**：`typecheck` / `build` / `test` 全部通过；隔离 profile 冷启动（真 `0.3.0-rc.1` 宿主）加载成功。
## 0.3.14

**兼容性**：dsh `^0.1.2-alpha.2 || ^0.2.0-rc.1 || ^0.2.1-alpha.1 || ^0.2.1-rc.2 || ^0.2.1-rc.3 || ^0.2.1-rc.5 || ^0.2.2-rc.3 || ^0.3.0-rc.1` —— 已在 DSH Desktop `0.3.0-rc.1` 上验证（隔离 profile 冷启动 + 真宿主 provider 冒烟）。

**变更**
- 构建基线 `@deepseek-ai/*` 从 `0.2.2-rc.3` 升到 `0.3.0-rc.1`（`@deepseek-ai/cordis` `4.2.0`、`@deepseek-ai/schemastery` `3.20.0`）。
- 每个 `@deepseek-ai/dsh*` 的 `peerDependencies` 追加 `|| ^0.3.0-rc.1`，`@deepseek-ai/cordis` peer 提到 `^4.2.0`。
- **真代码迁移**：0.3.0 不再随宿发布 `@deepseek-ai/dsh-client-store`，`SnapshotStore<T>` 改为本文件既有的结构子集写法（`getSnapshot()` / `subscribe()`），不再依赖宿主内部类型；同时移除 `INERT_DIRECTORY_STORE` 里已无类型约束的 `update`/`set` 空实现。
- 其余表面（`ctx.modelDirectories.directoryFor`、`llm.registerAdapter/stream`、`conversation.input.model` 槽、`settings.replace`、`webServer.register`）在 0.3.0 未变。

**验证**：`typecheck` 0 错、`build` 通过、`test` 66 项全通过；另用真宿主组合（cordis `4.2.0` + `dsh-llm 0.3.0-rc.1`）冒烟：注册 provider 后聚合出模型列表并流式返回。
## 0.3.13

**兼容性**：dsh `^0.1.2-alpha.2 || ^0.2.0-rc.1 || ^0.2.1-alpha.1 || ^0.2.1-rc.2 || ^0.2.1-rc.3 || ^0.2.1-rc.5 || ^0.2.2-rc.3` —— 已在 DSH Desktop `0.2.2-rc.3` 上验证（隔离 profile 冷启动通过）。

**变更**
- 构建基线 `@deepseek-ai/*` 从 `0.2.1-rc.5` 升到 `0.2.2-rc.3`（`@deepseek-ai/cordis` `4.1.0`、`@deepseek-ai/schemastery` `3.19.0`）。
- 每个 `@deepseek-ai/dsh*` 的 `peerDependencies` 追加 `|| ^0.2.2-rc.3`，`@deepseek-ai/cordis` peer 提到 `^4.1.0`。
- 源码零改动：`new LlmError(..., "NO_ADAPTER")` 在 0.2.2 中仍是内置失败码；模型路由仍走 `agentOptions`，未使用被移除的 `agent/request` 改路由写法。

**验证**：`pnpm install` / `typecheck` / `build` / `test`（66 项）全部通过；隔离 profile 冷启动（真 `0.2.2-rc.3` 宿主）通过。

## 0.3.12

**兼容性**：dsh `^0.1.2-alpha.2 || ^0.2.0-rc.1 || ^0.2.1-alpha.1 || ^0.2.1-rc.2 || ^0.2.1-rc.3 || ^0.2.1-rc.5` —— 已在 DSH Desktop `0.2.1-rc.5` 上验证（隔离 profile 冷启动 `pass-timeout-alive`）。

**变更**
- 构建基线 `@deepseek-ai/*` 从 `0.2.1-rc.3` 升到 `0.2.1-rc.5`（`@deepseek-ai/cordis` `4.0.5`、`@deepseek-ai/schemastery` `3.18.5` 不变）。
- 每个 `@deepseek-ai/dsh*` 的 `peerDependencies` 追加 `|| ^0.2.1-rc.5`。
- 源码零改动：`0.2.1-rc.3 → 0.2.1-rc.5` 的两处宿主变化都在宿主内部（rc.4 修 ACP 模式诊断输出混入 stdout；rc.5 优化对话思考内容展示），未触及本插件消费的 API（typecheck 通过）。

**验证**：`pnpm install` / `typecheck` / `build` / `test`（66 项）全部通过；隔离 profile 冷启动（真 `0.2.1-rc.5` 宿主）通过。

## 0.3.11

**兼容性**：dsh `^0.1.2-alpha.2 || ^0.2.0-rc.1 || ^0.2.1-alpha.1 || ^0.2.1-rc.2 || ^0.2.1-rc.3` —— 已在 DSH Desktop `0.2.1-rc.3` 上验证（隔离 profile 冷启动 `pass-timeout-alive`）。

**变更**
- 构建基线 `@deepseek-ai/*` 从 `0.2.1-rc.2` 升到 `0.2.1-rc.3`（`@deepseek-ai/cordis` `4.0.5`、`@deepseek-ai/schemastery` `3.18.5` 不变）。
- 每个 `@deepseek-ai/dsh*` 的 `peerDependencies` 追加 `|| ^0.2.1-rc.3`。
- 源码零改动：`0.2.1-rc.2 → 0.2.1-rc.3` 的宿主变化是新增 entry 自定义菜单/图标与两个新槽位（`sidebar.panellist.actions`、`conversation.session.header.views.actions`），未触及本插件消费的 API（typecheck 通过）。

**验证**：`pnpm install` / `typecheck` / `build` / `test`（66 项）全部通过；隔离 profile 冷启动（真 `0.2.1-rc.3` 宿主）通过。

## 0.3.10

**兼容性**：dsh `^0.1.2-alpha.2 || ^0.2.0-rc.1 || ^0.2.1-alpha.1 || ^0.2.1-rc.2` —— 已在 DSH Desktop `0.2.1-rc.2` 上验证（隔离 profile 冷启动 `pass-timeout-alive`）；dsh web `0.2.1-alpha.2` 仍落在同一 peer 区间内（门禁离线求值 ADMITTED）。

**变更**
- 构建基线 `@deepseek-ai/*` 从 `0.2.1-alpha.1` 升到 `0.2.1-rc.2`（含 `@deepseek-ai/cordis` `4.0.5`、`@deepseek-ai/schemastery` `3.18.5`）。
- 每个 `@deepseek-ai/dsh*` 的 `peerDependencies` 追加 `|| ^0.2.1-rc.2`。
- 源码零改动：`0.2.1-alpha.1 → 0.2.1-rc.2` 的声明面变化未触及本插件消费的 API（typecheck 通过）。

**验证**：`pnpm install` / `typecheck` / `build` / `test`（66 项）全部通过；隔离 profile 冷启动（真 `0.2.1-rc.2` 宿主）通过。

## 0.3.9

**兼容性**：dsh `^0.1.2-alpha.2 || ^0.2.0-rc.1 || ^0.2.1-alpha.1` —— 已在 dsh web `0.2.1-alpha.1` 与 DSH Desktop `0.2.0-rc.2` 上验证。

**变更**
- 构建基线 `@deepseek-ai/*` 从 `0.2.0-rc.1` 升到 `0.2.1-alpha.1`（含 `@deepseek-ai/cordis` `4.0.5-alpha.1`、`@deepseek-ai/schemastery` `3.18.5-alpha.1`）。
- 每个 `@deepseek-ai/dsh*` 的 `peerDependencies` 追加 `|| ^0.2.1-alpha.1`。
- 删除 `@deepseek-ai/dsh-invariants` devDependency：该包在 `0.2.1-alpha.1` 已下线。

**验证**：`pnpm install` / `typecheck` / `build` / `test`（66 项）全部通过；隔离 profile 冷启动（真 `0.2.1-alpha.1` 宿主）通过。
