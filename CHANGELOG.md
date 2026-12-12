# 变更记录

兼容性一栏列出该版本支持的 DSH 宿主版本区间。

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
