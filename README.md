# Oh My Model

为 DeepSeek Harness 提供独立管理的模型服务商、模型与提示词。配置保存在 Harness 主目录下的
`models.json` 中，在「设置 → 模型」页面的「Oh My Model」面板里编辑，界面跟随 Harness 语言设置。

## 功能

- 在独立文件中管理多个服务商或 API 代理。
- 从 [models.dev](https://models.dev) 目录继承上下文窗口、输出上限、输入类型、推理档位与价格。
- 复用同服务商下的已有模型，只写差异字段。
- 为每个模型追加系统提示词，仅在该模型被选中时生效。
- 按模型配置请求参数、上游模型名、价格与上下文压缩策略。

要求 DSH `>=0.1.5-rc.3 <0.3.0`、Node.js `>=22.13`。

## 安装

npm 包名为 `dsh-oh-my-model`，版本为 `0.1.0-1`（0.1.0 的第 1 个预发布版本）。

在「插件」页面填写 `dsh-oh-my-model@0.1.0-1` 安装，也可以使用本地目录：

1. 打开侧边栏「插件」页面，安装插件包并填入目录的绝对路径。
2. 重启 DSH，打开「设置 → 模型」，在页面下方找到「Oh My Model」面板。

升级时保留已安装的链接，替换目录中的文件后重启即可。只刷新浏览器不会重新加载后台模块。

## 快速配置

1. 点击「添加服务商」，填写服务商 ID、显示名称、接口地址与协议；能自动识别时协议可留白。
2. 在「API 密钥」中输入密钥，点击「保存密钥」。
3. 点击「添加模型」，填写模型 ID。用「继承模型」选择官方预设，或用「同服务商模型别名」复用已有模型。
4. 留空的字段沿用继承值，灰色文字显示当前生效值。
5. 在「提示词」中追加系统提示词，在「高级设置」中配置请求参数与压缩策略。
6. 点击「保存」。保存前的修改都是草稿。

面板顶部的搜索框按服务商或模型的名称、ID 筛选，Escape 或「清除搜索」清空。存在未保存修改时，
刷新或关闭页面会先提示；点击「放弃更改」以及加载外部新版本前也会确认。

## 密钥保存与模型保存

| 项目 | API 密钥 | 模型配置 |
| --- | --- | --- |
| 写入位置 | Harness 凭据库 | `models.json` |
| 操作 | 「保存密钥」 | 「保存」 |
| 生效 | 立即 | 保存并应用后 |
| 是否受「放弃更改」影响 | 否 | 是 |
| 文件中保存的内容 | 仅 `apiKeyEnv` 引用名 | 服务商与模型定义 |

- 密钥不写入 JSON，文件里只有引用名。
- 修改引用名后，还要保存模型配置才会使用新引用。

## 继承

- 「继承模型」从 models.dev 目录复制名称、上下文窗口、输出上限、输入类型、推理档位与价格；
  条目中填写的字段会覆盖继承值。
- 「同服务商模型别名」复用同服务商下的另一个模型，只需写差异字段，并继承它的提示词。
- 会话中修改提示词、增删工具等动态能力，在继承目标与 pi-ai 自带目录匹配时自动沿用；
  可用 `inheritCompat` 关闭或改源。

## 提示词

- `systemPrompt` 是追加在会话系统提示词之后的文本，按本地服务商与模型 ID 匹配。
- 别名默认继承目标的提示词；写 `""` 可清除，「↺ 恢复继承」可重新同步。
- 停用的模型不贡献提示词。
- Harness 的 `complete` 提示词覆盖保持最高优先级。

配置默认写在 Harness 主目录的 `models.json`；目录缓存与旧托管条目的所有权记录与其同目录。路径可配置，
外部编辑会被监听，正常修改自动生效，损坏的修改保留上一次可用配置。

## 文档

| 文档 | 内容 |
| --- | --- |
| [配置参考](docs/configuration.md) | 文档语法、字段、继承关键字、压缩策略、插件配置 |
| [设置面板](docs/editor.md) | 草稿、保存、冲突、密钥、搜索与状态说明 |
| [目录与能力](docs/catalog.md) | models.dev 缓存、协议推断、动态能力继承 |
| [架构](docs/architecture.md) | 模块、后台组合、提示词注入、路由服务、接口 |
| [兼容与升级](docs/compatibility.md) | 版本范围、已测组合、更新步骤 |
| [故障排查](docs/troubleshooting.md) | 状态与常见错误处理 |

## 许可证

MIT，见 [`LICENSE`](LICENSE)。

## English

Independently managed model providers, models and prompts for DeepSeek Harness.
Definitions live in a separate `models.json` in the Harness home and are edited
in the **Oh My Model** panel of **Settings → Models**, in English or Chinese
following the Harness language preference.

### Features

- Manage several providers or API gateways in one separate file.
- Inherit context window, output limit, input types, reasoning levels, and cost
  from the [models.dev](https://models.dev) catalog.
- Reuse another model of the same provider, writing only what differs.
- Append a system prompt per model, active only when that model is selected.
- Per-model request fields, upstream model names, cost, and compaction policy.

Requires DSH `>=0.1.5-rc.3 <0.3.0` and Node.js `>=22.13`.

### Installation

Install `dsh-oh-my-model@0.1.0-1` from the **Plugins** page. This is the first
prerelease of 0.1.0. You can also install from a local directory:

1. Open the sidebar **Plugins** page and install the bundle, entering the
   directory's absolute path.
2. Restart DSH, then open **Settings → Models** and find the **Oh My Model**
   panel below.

To upgrade, keep the installed link, replace the files in the directory, and
restart. Refreshing the browser alone does not reload the host module.

### Quick start

1. Click **Add**, then fill in the provider id, display name, base URL, and
   protocol; the protocol may be left empty when it can be detected.
2. Enter the key in **API key** and click **Save credential**.
3. Click **Add model** and fill in the model id. Use **inherit from** to pick a
   catalog preset, or **alias a sibling** to reuse a model of this provider.
4. Empty fields inherit; grey text shows the resolved value.
5. **Prompt** appends a system prompt; **Advanced settings** holds request
   fields and the compaction policy.
6. Click **Save**. Edits stay a draft until saved.

The search box at the top filters providers and models by name or ID; Escape or
**Clear search** clears it. With unsaved edits, refreshing or closing the page
warns first, and **Discard** and loading an external revision both ask for
confirmation.

### Saving a key vs. saving models

| — | API key | Model configuration |
| --- | --- | --- |
| Written to | The Harness credentials store | `models.json` |
| Action | **Save credential** | **Save** |
| Takes effect | Immediately | After the save is applied |
| Affected by **Discard** | No | Yes |
| Stored in the file | Only the `apiKeyEnv` reference | Provider and model definitions |

- The key never enters the JSON; the file holds only the reference name.
- After changing the reference, save the model configuration to use it.

### Inheritance

- **inherit from** copies name, context window, output limit, input types,
  reasoning levels, and cost from a models.dev entry; fields set on the entry
  override the inherited values.
- **alias a sibling** reuses another model of the same provider, writing only
  what differs, and inherits its prompt too.
- Mid-conversation capabilities (prompt updates, tool changes) are inherited
  when the target matches pi-ai's own catalog; `inheritCompat` can opt out or
  name another source.

### Prompts

- `systemPrompt` is appended after the session system prompt and matched by the
  local provider and model ID.
- An alias inherits its target's prompt; `""` clears it and **↺ inherited**
  restores it.
- Disabled models contribute no prompt.
- A Harness `complete` prompt override keeps its normal precedence.

Configuration defaults to `models.json` in the Harness home; the catalog cache and the
ownership record for previously managed entries sit beside it. Paths are configurable,
and the file is watched: a valid external edit applies, and a broken one keeps the last
good configuration.

### Documentation

| Document | Contents |
| --- | --- |
| [Configuration](docs/configuration.md) | Grammar, fields, inheritance keywords, compaction, plugin config |
| [Settings panel](docs/editor.md) | Draft, save, conflicts, credentials, search, status |
| [Catalog and capabilities](docs/catalog.md) | models.dev cache, protocol inference, capability inheritance |
| [Architecture](docs/architecture.md) | Modules, host composition, prompt injection, route service, endpoints |
| [Compatibility](docs/compatibility.md) | Version ranges, tested combinations, updates |
| [Troubleshooting](docs/troubleshooting.md) | Statuses and common errors |

## License

MIT. See [`LICENSE`](LICENSE).
