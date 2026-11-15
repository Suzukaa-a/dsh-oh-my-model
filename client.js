// Web half of model-split: the editor for the independent models document,
// mounted inside the built-in Models page.
//
// It lives in the Models page footer rather than a page of its own, because the
// two surfaces describe the same providers and a second page invites the
// question of which one is real. This one edits the *source document*
// (`models.json`) — the inherit/alias grammar, request-body fields, and the file
// itself — while the cards above edit the `llm-pi-ai` settings projection that
// document compiles into. The note at the top of the panel says so.
//
// Hand-written in DSH's lazy-CJS bundle protocol: no build step, and no imports
// beyond the platform seed modules. `react` is a seed word in the shell's frozen
// module table; everything else is plain markup styled with the DSH theme
// tokens, which keeps the bundle independent of client-package versions.
//
// Transport. The panel talks to its own host half over seven same-origin routes
// (`/dsh-oh-my-model/{describe,catalog,validate,save,reload,credential,models}`).
// Those sit behind the composition's `connection` trust fence, and the browser's
// login cookie rides along on a same-origin `fetch`. Editing is staged locally
// and committed as one revision-fenced full-document replacement; the same Save
// also writes any typed API keys to the credential store, so the panel offers
// exactly one save action.
window.__ModuleLoader__.load({
  // Must equal the installed package name: it is the boot-graph row id the
  // shell looks the factory up by.
  id: 'dsh-oh-my-model',
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;

    var react = require('react');
    var h = react.createElement;
    var useState = react.useState;
    var useEffect = react.useEffect;
    var useMemo = react.useMemo;
    var useRef = react.useRef;

    // Flat dictionaries use English keys so unavailable locales fall back predictably.
    var EN = {
  "Use engine default": "Use engine default",
  "Customized": "Customized",
  "Leave fields empty to use the engine defaults. Changes apply after Save.": "Leave fields empty to use the engine defaults. Changes apply after Save.",
  "The existing policy is invalid. Fill in a field or reset it.": "The existing policy is invalid. Fill in a field or reset it.",
  "Trigger threshold (%)": "Trigger threshold (%)",
  "Compact when context reaches this share of the window.": "Compact when context reaches this share of the window.",
  "Reserved space (tokens)": "Reserved space (tokens)",
  "Extra space reserved before compaction is triggered.": "Extra space reserved before compaction is triggered.",
  "Keep recent context": "Keep recent context",
  "By token count": "By token count",
  "By window percentage": "By window percentage",
  "Retained tokens": "Retained tokens",
  "Retained window (%)": "Retained window (%)",
  "Must be lower than the trigger threshold.": "Must be lower than the trigger threshold.",
  "Summary output limit (tokens)": "Summary output limit (tokens)",
  "Leave empty to follow the reserved space setting.": "Leave empty to use DSH’s summary output limit.",
  "Summary retries": "Summary retries",
  "Overflow retries": "Overflow retries",
  "Summary model": "Summary model",
  "Use the conversation model": "Use the conversation model",
  "Choose another model": "Choose another model",
  "Summary provider ID": "Summary provider ID",
  "Summary model ID": "Summary model ID",
  "Reset policy": "Reset policy",
  "Custom capabilities (compat)": "Custom capabilities (compat)",
  "Set the capability flags accepted by this model. Empty leaves its system prompt and tool list fixed.": "Set the capability flags accepted by this model. Empty leaves its system prompt and tool list fixed.",
  "Capabilities are defined by the JSON above.": "Capabilities are defined by the JSON above.",
  "Capability source": "Source model (optional)",
  "Connection": "Connection",
  "Credentials": "Credentials",
  "Basic settings": "Basic settings",
  "Model source": "Model source",
  "Capabilities": "Capabilities",
  "Prompt": "Prompt",
  "Advanced settings": "Advanced settings",
  "Provider ids cannot contain whitespace or /.": "Provider ids cannot contain whitespace or /.",
  "Model ids cannot contain whitespace.": "Model ids cannot contain whitespace.",
  "This id already exists. Choose a different id.": "This id already exists. Choose a different id.",
  "There is already a {kind} named \"{to}\", so \"{from}\" was not renamed. Use a different id or remove the existing entry first.": "There is already a {kind} named \"{to}\", so \"{from}\" was not renamed. Use a different id or remove the existing entry first.",

  "Search providers and models": "Search providers and models",
  "No matching providers or models. Try another name or ID.": "No matching providers or models. Try another name or ID.",
  "Clear search": "Clear search",
  "Discard unsaved changes?": "Discard unsaved changes?",
  "Load the newer revision and discard unsaved changes?": "Load the newer revision and discard unsaved changes?",
  "Oh My Model": "Oh My Model",
  "Rename": "Rename",
  "Reload": "Reload",
  "Discard": "Discard",
  "Save": "Save",
  "Add": "Add",
  "Details": "Details",
  "Fewer details": "Fewer details",
  "Loading…": "Loading…",
  "Saving…": "Saving…",
  "Delete model": "Delete model",
  "Add model": "Add model",
  "+ Add level": "+ Add level",
  "id": "id",
  "name": "name",
  "display name": "display name",
  "api protocol": "api protocol",
  "base url": "base url",
  "credential reference": "credential reference",
  "context window": "context window",
  "max output tokens": "max output tokens",
  "inherit from": "inherit from",
  "or alias a sibling": "or alias a sibling",
  "modalities": "modalities",
  "text": "text",
  "image": "image",
  "reasoning efforts": "reasoning efforts",
  "inherited": "inherited",
  "↺ inherited": "↺ inherited",
  "↺ default": "↺ default",
  "required": "required",
  "disabled": "disabled",
  "rejected": "rejected",
  "changed elsewhere": "changed elsewhere",
  "no file yet": "no file yet",
  "invalid": "invalid",
  "partial": "partial",
  "applying…": "applying…",
  "unsaved": "unsaved",
  "live": "live",
  "standalone": "standalone",
  "compiler output": "compiler output",
  "No problems.": "No problems.",
  "Routes: ": "Routes: ",
  "this document compiles to no routes.": "this document compiles to no routes.",
  "Stop overriding and inherit again": "Stop overriding and inherit again",
  "Invalid JSON": "Invalid JSON",
  "must be a JSON object": "must be a JSON object",
  "Rewrite the document key": "Rewrite the document key",
  "required — choose a protocol": "required — choose a protocol",
  " from the installed provider": " from the installed provider",
  " from the inherited models": " from the inherited models",
  "e.g. https://gateway.example/v1": "e.g. https://gateway.example/v1",
  "e.g. GATEWAY_API_KEY": "e.g. GATEWAY_API_KEY",
  "The credential reference names an entry in the credentials store — the value is resolved per request and never stored here. ": "The credential reference names an entry in the credentials store — the value is resolved per request and never stored here. ",
  "The api protocol may be left on auto: ": "The api protocol may be left on auto: ",
  "pi-ai ships this provider": "pi-ai ships this provider",
  ", and it speaks ": ", and it speaks ",
  "a model inherits one": "a model inherits one",
  "The api protocol is required here: pi-ai ships no provider by this name, and no model inherits one.": "The api protocol is required here: pi-ai ships no provider by this name, and no model inherits one.",
  "Advanced provider fields": "Advanced provider fields",
  "Any remaining pi-ai profile field: compat, headers, timeouts, retryPolicy, modelOverrides, …": "Any remaining pi-ai profile field: compat, headers, timeouts, retryPolicy, modelOverrides, …",
  "no inheritance": "no inheritance",
  "choose a provider first": "choose a provider first",
  "no models": "no models",
  "none — declare this model itself": "none — declare this model itself",
  "Leave a field empty to inherit it; the grey text is the value this model resolves to now.": "Leave a field empty to inherit it; the grey text is the value this model resolves to now.",
  "Rewrite the document key; this is the id sent upstream": "Rewrite the document key; this is the id sent upstream",
  "shown in the picker": "shown in the picker",
  "e.g. 200000": "e.g. 200000",
  "e.g. 8192": "e.g. 8192",
  "Choose a provider to see its models": "Choose a provider to see its models",
  "The catalog model this route takes its metadata from": "The catalog model this route takes its metadata from",
  "not an alias": "not an alias",
  "Compose another model of this provider": "Compose another model of this provider",
  "Not a reasoning model — this entry says so itself.": "Not a reasoning model — this entry says so itself.",
  "Not a reasoning model — inherited from its source.": "Not a reasoning model — inherited from its source.",
  "None. An inheriting model takes them from its source.": "None. An inheriting model takes them from its source.",
  "level": "level",
  "(send nothing)": "(send nothing)",
  "Remove this level": "Remove this level",
  "not a reasoning model": "not a reasoning model",
  "Write reasoningEfforts: false — this entry declares the model has no effort levels to map": "Write reasoningEfforts: false — this entry declares the model has no effort levels to map",
  "Request body fields (samplingParams)": "Request body fields (samplingParams)",
  "Extra fields written into the request body for this model, spelled as the provider expects them — e.g. service_tier. Applied by the plugin at request time.": "Extra fields written into the request body for this model, spelled as the provider expects them — e.g. service_tier. Applied by the plugin at request time.",
  "mid-conversation capabilities": "mid-conversation capabilities",
  "Stop overriding individual capability switches": "Stop overriding individual capability switches",
  "inherit from pi-ai’s catalog": "inherit from pi-ai’s catalog",
  "Read the system-prompt and tool-list switches from the pi-ai model this entry sends. Unchecking writes inheritCompat: false.": "Read the system-prompt and tool-list switches from the pi-ai model this entry sends. Unchecking writes inheritCompat: false.",
  "auto from inherit — or name a model, e.g. anthropic/claude-sonnet-4-5": "auto from inherit — or name a model, e.g. anthropic/claude-sonnet-4-5",
  "auto from inherit": "auto from inherit",
  "This route declares no mid-conversation capabilities of its own, so its system prompt and tool list stay fixed for the conversation.": "This route declares no mid-conversation capabilities of its own, so its system prompt and tool list stay fixed for the conversation.",
  "pi-ai’s installed catalog is what records this. ": "pi-ai’s installed catalog is what records this. ",
  "This route can update its system prompt in-history": "This route can update its system prompt in-history",
  "This route cannot update its system prompt mid-conversation": "This route cannot update its system prompt mid-conversation",
  "tools may be added or removed between steps.": "tools may be added or removed between steps.",
  "its tool list is fixed for the conversation.": "its tool list is fixed for the conversation.",
  " Override any single switch with `compat` in the advanced fields.": " Override any single switch with `compat` in the advanced fields.",
  "Compaction policy": "Compaction policy",
  "Per-model compaction-basic policy. Empty leaves this model on the engine defaults. ": "Per-model compaction-basic policy. Empty leaves this model on the engine defaults. ",
  "thresholdRatio (window fraction, e.g. 0.85), headroomTokens, retainTokens (or retainRatio, not both), ": "thresholdRatio (window fraction, e.g. 0.85), headroomTokens, retainTokens (or retainRatio, not both), ",
  "maxTokens (summary cap, defaults to headroomTokens), compactionRetries, maxOverflowRetries, ": "maxTokens (summary cap, defaults to headroomTokens), compactionRetries, maxOverflowRetries, ",
  "and summarizationProvider/summarizationModel as a pair.": "and summarizationProvider/summarizationModel as a pair.",
  "Advanced model fields": "Advanced model fields",
  "Anything else the pi-ai model profile accepts.": "Anything else the pi-ai model profile accepts.",
  "the host did not describe the models document": "the host did not describe the models document",
  "Saved — the live routes match this document.": "Saved — the live routes match this document.",
  "Saved and applied — ": "Saved and applied — ",
  "some providers on the settings entry are not in this document and were left untouched.": "some providers on the settings entry are not in this document and were left untouched.",
  "Saved, but the adapter rejected the compiled routes — the live routes are unchanged.": "Saved, but the adapter rejected the compiled routes — the live routes are unchanged.",
  "Saved to disk, but the document is unusable — the live routes are unchanged.": "Saved to disk, but the document is unusable — the live routes are unchanged.",
  "Saved — ": "Saved — ",
  "Saved — the routes are still being applied.": "Saved — the routes are still being applied.",
  "save failed": "Could not save changes. Try again.",
  "reload failed": "Could not reload the document. Try again.",
  "Re-read from disk.": "Re-read from disk.",
  "Oh My Model is unavailable: ": "Oh My Model is unavailable: ",
  " provider": " provider",
  " providers": " providers",
  " models": " models",
  " error": " error",
  " errors": " errors",
  "The settings push has not settled yet": "The settings push has not settled yet",
  "The adapter accepted the compiled routes": "The adapter accepted the compiled routes",
  "Hide the source path, route list, and warnings": "Hide the source path, route list, and warnings",
  "Show the source path, route list, and warnings": "Show the source path, route list, and warnings",
  "Fix the reported errors first": "Fix the reported errors first",
  "Save the document, write any typed API keys, and update the live routes": "Save the document, write any typed API keys, and update the live routes",
  "This file could not be read, so the live routes are still the last good ones:": "This file could not be read, so the live routes are still the last good ones:",
  "The document changed on disk since revision ": "The document changed on disk since revision ",
  "Loaded the newer revision from disk.": "Loaded the newer revision from disk.",
  "Reload the newer revision": "Reload the newer revision",
  "Overwrite with my draft": "Overwrite with my draft",
  "Saved, but the adapter refused the compiled routes, so the live routes are unchanged:": "Saved, but the adapter refused the compiled routes, so the live routes are unchanged:",
  "Saved to disk, but this document is unusable, so the live routes are unchanged:": "Saved to disk, but this document is unusable, so the live routes are unchanged:",
  "There is already a ": "There is already a ",
  " named \"": " named \"",
  "\", so \"": "\", so \"",
  "\" was not renamed onto it — ": "\" was not renamed onto it — ",
  "that would delete it. Use a different id, or remove the other one first.": "that would delete it. Use a different id, or remove the other one first.",
  "Keep the definition but drop it from the compiled routes": "Keep the definition but drop it from the compiled routes",
  "Delete this provider and its models": "Delete this provider and its models",
  "inherits ": "inherits ",
  "alias of ": "alias of ",
  "Request body fields: ": "Request body fields: ",
  "Delete this model": "Delete this model",
  "new model id": "new model id",
  "Source document ": "Source document ",
  " — revision ": " — revision ",
  ". The provider cards above edit the ": ". The provider cards above edit the ",
  " settings section; this panel edits the file those settings are compiled from, so saving here rewrites that section.": " settings section; this panel edits the file those settings are compiled from, so saving here rewrites that section.",
  "No providers yet.": "No providers yet.",
  "new provider id": "new provider id",
  "Retry status": "Retry status",
  "Independent provider definitions. Saving updates only the routes managed by this document.": "Independent provider definitions. Saving updates only the routes managed by this document.",
  "API key": "API key",
  "Enter a new key": "Enter a new key",
  "Remove credential": "Remove stored credential",
  "Enter a valid credential reference first.": "Enter a valid credential reference first.",
  "Checking credential…": "Checking credential…",
  "Credential configured": "Credential configured",
  "No credential configured": "No credential configured",
  "Credential status unavailable": "Credential status unavailable",
  "Environment credentials can remain available after removing the stored value.": "Environment credentials can remain available after removing the stored value.",
  "Source": "Source",
  "Read only": "Read only",
  "invalid-credential-request": "Enter a valid environment-variable credential reference.",
  "invalid-credential-value": "Enter a valid credential value.",
  "credentials-unavailable": "The credentials store is unavailable.",
  "credential-operation-failed": "Credential operation failed. Please try again.",
  "Appended system prompt": "Appended system prompt",
  "Optional instructions appended for this model": "Optional instructions appended for this model",
  "Appended after the session system prompt. An empty override clears the inherited prompt; reset inherits from an alias.": "Appended after the session system prompt. An empty override clears the inherited prompt; reset inherits from an alias.",
  "Choose an option": "Choose an option",
  "Add providers below, then add models inside each provider. Model settings stay in the draft until Save.": "Add providers below, then add models inside each provider. Model settings stay in the draft until Save.",
  "provider": "provider",
  "model": "model",
  "auto": "auto",
  "error": "error",
  "warning": "warning",

  "Fetch upstream models": "Fetch upstream models",
  "Fetching models…": "Fetching models…",
  "Search models": "Search models",
  "already added": "already added",
  "Select all new": "Select all new",
  "Clear selection": "Clear selection",
  "Refresh": "Refresh",
  "Close": "Close",
  "No models came back from the upstream endpoint.": "No models came back from the upstream endpoint.",
  "No models match this search.": "No models match this search.",
  "Fetched from ": "Fetched from ",
  " models found": " models found",
  "Credential saved.": "Credential saved.",
  "Add selected": "Add selected",
  "The api key is written to the Harness credential store when Save is pressed; models.json keeps only the reference.": "The api key is written to the Harness credential store when Save is pressed; models.json keeps only the reference.",
  "Save could not write one of the credentials; the document was not saved.": "Save could not write one of the credentials; the document was not saved.",
  "invalid-upstream-request": "The fetch request is not valid — check the base url, protocol, and header fields.",
  "missing-upstream-base-url": "The provider needs a base url before its models can be fetched.",
  "missing-credential": "The configured credential reference holds no value.",
  "upstream-unauthorized": "The upstream endpoint rejected the credential (401 or 403).",
  "upstream-not-found": "The upstream endpoint was not found (404).",
  "upstream-http-error": "The upstream endpoint answered with an error status.",
  "upstream-unreachable": "The upstream endpoint could not be reached.",
  "upstream-timeout": "The upstream endpoint took too long to answer.",
  "upstream-invalid-response": "The upstream endpoint did not return a usable model list."
};
    var ZH = {
  "Search providers and models": "搜索服务商和模型",
  "No matching providers or models. Try another name or ID.": "没有匹配的服务商或模型，请换个名称或 ID。",
  "Clear search": "清除搜索",
  "Discard unsaved changes?": "要放弃未保存的更改吗？",
  "Load the newer revision and discard unsaved changes?": "要加载外部新版本并放弃未保存的更改吗？",
  "Use engine default": "沿用默认",
  "Customized": "已自定义",
  "Leave fields empty to use the engine defaults. Changes apply after Save.": "留空沿用 DSH 的压缩设置，保存后生效。",
  "The existing policy is invalid. Fill in a field or reset it.": "已有策略格式有误，请填写字段或恢复默认。",
  "Trigger threshold (%)": "触发比例（%）",
  "Compact when context reaches this share of the window.": "上下文达到窗口的这一比例时触发压缩。",
  "Reserved space (tokens)": "预留空间（token）",
  "Extra space reserved before compaction is triggered.": "额外预留空间，让压缩提前触发。",
  "Keep recent context": "保留最近上下文",
  "By token count": "按 token 数",
  "By window percentage": "按窗口比例",
  "Retained tokens": "保留 token 数",
  "Retained window (%)": "保留比例（%）",
  "Must be lower than the trigger threshold.": "须低于触发比例。",
  "Summary output limit (tokens)": "摘要输出上限（token）",
  "Leave empty to follow the reserved space setting.": "留空沿用 DSH 的摘要输出上限。",
  "Summary retries": "摘要重试次数",
  "Overflow retries": "溢出重试次数",
  "Summary model": "摘要模型",
  "Use the conversation model": "使用当前会话模型",
  "Choose another model": "指定其他模型",
  "Summary provider ID": "摘要服务商 ID",
  "Summary model ID": "摘要模型 ID",
  "Reset policy": "恢复默认策略",
  "Custom capabilities (compat)": "自定义能力（compat）",
  "Set the capability flags accepted by this model. Empty leaves its system prompt and tool list fixed.": "填写模型支持的 compat 开关。留空时，系统提示词和工具列表在会话中保持固定。",
  "Capabilities are defined by the JSON above.": "能力由上方 JSON 定义。",
  "Capability source": "来源模型（可选）",
  "Connection": "连接设置",
  "Credentials": "凭据",
  "Basic settings": "基本信息",
  "Model source": "继承来源",
  "Capabilities": "模型能力",
  "Prompt": "提示词",
  "Advanced settings": "高级设置",
  "Provider ids cannot contain whitespace or /.": "服务商 ID 不能包含空格或斜杠 /。",
  "Model ids cannot contain whitespace.": "模型 ID 不能包含空格。",
  "This id already exists. Choose a different id.": "ID 已存在，请换一个。",
  "There is already a {kind} named \"{to}\", so \"{from}\" was not renamed. Use a different id or remove the existing entry first.": "已存在名为“{to}”的{kind}，未重命名“{from}”。请使用其他 ID，或先删除已有项。",

  "Oh My Model": "Oh My Model",
  "Rename": "重命名",
  "Reload": "重新加载",
  "Discard": "放弃更改",
  "Save": "保存",
  "Add": "添加服务商",
  "Details": "详细信息",
  "Fewer details": "收起详情",
  "Loading…": "加载中…",
  "Saving…": "保存中…",
  "Delete model": "删除模型",
  "Add model": "添加模型",
  "+ Add level": "＋ 添加档位",
  "id": "ID",
  "name": "显示名称",
  "display name": "显示名称",
  "api protocol": "API 协议",
  "base url": "接口地址",
  "credential reference": "凭据引用",
  "context window": "上下文窗口",
  "max output tokens": "最大输出",
  "inherit from": "继承模型",
  "or alias a sibling": "同服务商模型别名",
  "modalities": "输入类型",
  "text": "文本",
  "image": "图片",
  "reasoning efforts": "推理档位",
  "inherited": "已继承",
  "↺ inherited": "↺ 恢复继承",
  "↺ default": "↺ 恢复默认",
  "required": "必填",
  "disabled": "停用",
  "rejected": "加载未通过",
  "changed elsewhere": "外部已修改",
  "no file yet": "",
  "invalid": "配置错误",
  "partial": "部分生效",
  "applying…": "正在生效…",
  "unsaved": "未保存",
  "live": "已生效",
  "standalone": "独立配置",
  "compiler output": "配置校验结果",
  "No problems.": "配置有效。",
  "Routes: ": "生效路由：",
  "this document compiles to no routes.": "当前配置未生成任何可用路由。",
  "Stop overriding and inherit again": "清除自定义设置，恢复继承",
  "Invalid JSON": "JSON 格式有误",
  "must be a JSON object": "必须是有效的 JSON 键值对对象",
  "Rewrite the document key": "应用新 ID",
  "required — choose a protocol": "请选择协议 (必填)",
  " from the installed provider": " (内置服务商默认)",
  " from the inherited models": " (继承自目标模型)",
  "e.g. https://gateway.example/v1": "例如 https://api.openai.com/v1",
  "e.g. GATEWAY_API_KEY": "例如 OPENAI_API_KEY",
  "The credential reference names an entry in the credentials store — the value is resolved per request and never stored here. ": "",
  "The api protocol may be left on auto: ": "API 协议自动识别：",
  "pi-ai ships this provider": "已匹配内置服务商",
  ", and it speaks ": "，协议为 ",
  "a model inherits one": "已继承目标模型协议",
  "The api protocol is required here: pi-ai ships no provider by this name, and no model inherits one.": "未识别到已知协议，请手动选择。",
  "Advanced provider fields": "服务商高级设置",
  "Any remaining pi-ai profile field: compat, headers, timeouts, retryPolicy, modelOverrides, …": "扩展参数：如 headers、timeouts、retryPolicy、compat 等。",
  "no inheritance": "不继承",
  "choose a provider first": "请先选择服务商",
  "no models": "暂无可继承模型",
  "none — declare this model itself": "自行配置",
  "Leave a field empty to inherit it; the grey text is the value this model resolves to now.": "留空沿用继承值，灰色文字显示当前生效值。",
  "Rewrite the document key; this is the id sent upstream": "重命名 ID（该 ID 也作为请求上游接口时的模型名称）",
  "shown in the picker": "在模型列表中显示的名称",
  "e.g. 200000": "例如 128000",
  "e.g. 8192": "例如 4096",
  "Choose a provider to see its models": "选择服务商以浏览可选模型",
  "The catalog model this route takes its metadata from": "选择要继承配置的官方预设模型",
  "not an alias": "不使用别名",
  "Compose another model of this provider": "复用并微调本服务商下的其他模型",
  "Not a reasoning model — this entry says so itself.": "声明该模型不支持思考/推理。",
  "Not a reasoning model — inherited from its source.": "继承的上游预设不支持思考/推理。",
  "None. An inheriting model takes them from its source.": "未设置，默认沿用上游预设的推理档位。",
  "level": "档位",
  "(send nothing)": "（不传参数）",
  "Remove this level": "删除此档位",
  "not a reasoning model": "非推理模型",
  "Write reasoningEfforts: false — this entry declares the model has no effort levels to map": "关闭推理强度参数映射",
  "Request body fields (samplingParams)": "请求参数",
  "Extra fields written into the request body for this model, spelled as the provider expects them — e.g. service_tier. Applied by the plugin at request time.": "请求上游时注入的额外字段（如 service_tier 或 temperature）。",
  "mid-conversation capabilities": "会话动态能力",
  "Stop overriding individual capability switches": "清除覆盖，恢复继承",
  "inherit from pi-ai’s catalog": "继承官方模型特性",
  "Read the system-prompt and tool-list switches from the pi-ai model this entry sends. Unchecking writes inheritCompat: false.": "自动继承目标模型对多轮会话中动态调整系统提示词与增删工具的支持。",
  "auto from inherit — or name a model, e.g. anthropic/claude-sonnet-4-5": "自动继承，也可手动指定模型（如 anthropic/claude-sonnet-4-5）",
  "auto from inherit": "自动继承",
  "This route declares no mid-conversation capabilities of its own, so its system prompt and tool list stay fixed for the conversation.": "未开启动态更新。",
  "pi-ai’s installed catalog is what records this. ": "",
  "This route can update its system prompt in-history": "支持动态修改提示词",
  "This route cannot update its system prompt mid-conversation": "不支持动态修改提示词",
  "tools may be added or removed between steps.": "支持动态增删工具",
  "its tool list is fixed for the conversation.": "工具列表固定",
  " Override any single switch with `compat` in the advanced fields.": "",
  "Compaction policy": "上下文压缩策略",
  "Per-model compaction-basic policy. Empty leaves this model on the engine defaults. ": "上下文自动压缩参数，留空沿用默认规则。",
  "thresholdRatio (window fraction, e.g. 0.85), headroomTokens, retainTokens (or retainRatio, not both), ": "",
  "maxTokens (summary cap, defaults to headroomTokens), compactionRetries, maxOverflowRetries, ": "",
  "and summarizationProvider/summarizationModel as a pair.": "",
  "Advanced model fields": "模型高级设置",
  "Anything else the pi-ai model profile accepts.": "其他模型底层支持的配置参数。",
  "the host did not describe the models document": "未能获取模型配置",
  "Saved — the live routes match this document.": "已保存，配置已生效。",
  "Saved and applied — ": "已保存并生效 — ",
  "some providers on the settings entry are not in this document and were left untouched.": "其他服务商不受影响。",
  "Saved, but the adapter rejected the compiled routes — the live routes are unchanged.": "已保存，但配置未生效，请查看错误详情并重试。",
  "Saved to disk, but the document is unusable — the live routes are unchanged.": "已保存，但配置无法加载，请查看错误详情并修改。",
  "Saved — ": "已保存 — ",
  "Saved — the routes are still being applied.": "已保存，正在重新加载路由…",
  "save failed": "保存失败，请重试。",
  "reload failed": "重新加载失败，请重试。",
  "Re-read from disk.": "已重新载入最新文件。",
  "Oh My Model is unavailable: ": "Oh My Model 不可用：",
  " provider": " 个服务商",
  " providers": " 个服务商",
  " models": " 个模型",
  " error": " 处错误",
  " errors": " 处错误",
  "The settings push has not settled yet": "正在应用中…",
  "The adapter accepted the compiled routes": "已生效",
  "Hide the source path, route list, and warnings": "收起详细路径与诊断信息",
  "Show the source path, route list, and warnings": "查看配置文件路径与详细诊断",
  "Fix the reported errors first": "请先修复提示的错误后再保存",
  "Save the document, write any typed API keys, and update the live routes": "保存配置、写入已输入的 API 密钥并更新生效路由",
  "This file could not be read, so the live routes are still the last good ones:": "配置文件读取失败：",
  "The document changed on disk since revision ": "检测到外部修改，当前基线版本：",
  "Loaded the newer revision from disk.": "已加载外部修改后的新版本。",
  "Reload the newer revision": "采用外部新版本",
  "Overwrite with my draft": "覆盖外部修改",
  "Saved, but the adapter refused the compiled routes, so the live routes are unchanged:": "运行时加载失败：",
  "Saved to disk, but this document is unusable, so the live routes are unchanged:": "配置解析失败：",
  "There is already a ": "已存在同名",
  " named \"": " “",
  "\", so \"": "”，无法将“",
  "\" was not renamed onto it — ": "”重命名为该名称。",
  "that would delete it. Use a different id, or remove the other one first.": "请更换 ID。",
  "Keep the definition but drop it from the compiled routes": "暂不生效 (不参与路由编译)",
  "Delete this provider and its models": "删除此服务商及其所有模型",
  "inherits ": "继承自 ",
  "alias of ": "别名指向：",
  "Request body fields: ": "请求体附加参数：",
  "Delete this model": "删除模型",
  "new model id": "模型 ID，如 gpt-5",
  "Source document ": "配置文件 ",
  " — revision ": " — 版本 ",
  ". The provider cards above edit the ": "；上方卡片编辑的是系统内置",
  " settings section; this panel edits the file those settings are compiled from, so saving here rewrites that section.": "配置。在此保存后将自动同步路由。",
  "No providers yet.": "尚未添加服务商",
  "new provider id": "服务商 ID，如 gateway",
  "Retry status": "重新检查",
  "Independent provider definitions. Saving updates only the routes managed by this document.": "独立管理服务商，保存后更新本插件的路由。",
  "API key": "API 密钥",
  "Enter a new key": "输入新的 API 密钥",
  "Remove credential": "清除已存密钥",
  "Enter a valid credential reference first.": "请先填写凭据引用。",
  "Checking credential…": "正在检查密钥状态…",
  "Credential configured": "已配置密钥",
  "No credential configured": "未设置密钥",
  "Credential status unavailable": "凭据状态获取失败",
  "Environment credentials can remain available after removing the stored value.": "清除已存密钥后，仍可使用同名环境变量。",
  "Source": "来源",
  "Read only": "环境变量只读",
  "invalid-credential-request": "变量名格式不符合规范，建议使用大写英文字母、数字和下划线。",
  "invalid-credential-value": "密钥内容不能为空。",
  "credentials-unavailable": "系统安全凭据服务当前不可用。",
  "credential-operation-failed": "密钥处理失败，请重试。",
  "Appended system prompt": "追加系统提示词",
  "Optional instructions appended for this model": "为此模型单独追加的系统指令（可选）",
  "Appended after the session system prompt. An empty override clears the inherited prompt; reset inherits from an alias.": "追加在会话系统提示词后。留空可清除继承的提示词，恢复继承则沿用别名来源。",
  "Choose an option": "请选择",
  "Add providers below, then add models inside each provider. Model settings stay in the draft until Save.": "先添加服务商，再添加模型。编辑完成后保存。",
  "provider": "服务商",
  "model": "模型",
  "auto": "自动",
  "error": "错误",
  "warning": "警告",

  "Fetch upstream models": "获取上游模型列表",
  "Fetching models…": "正在获取模型…",
  "Search models": "搜索模型",
  "already added": "已添加",
  "Select all new": "全选新模型",
  "Clear selection": "清除勾选",
  "Refresh": "刷新",
  "Close": "关闭",
  "No models came back from the upstream endpoint.": "上游接口未返回任何模型。",
  "No models match this search.": "没有符合搜索条件的模型。",
  "Fetched from ": "获取自 ",
  " models found": " 个模型",
  "Credential saved.": "密钥已保存。",
  "Add selected": "添加所选",
  "The api key is written to the Harness credential store when Save is pressed; models.json keeps only the reference.": "点击“保存”时，API 密钥会写入 Harness 凭据存储；models.json 只保留引用名称。",
  "Save could not write one of the credentials; the document was not saved.": "有密钥写入失败，配置文件未保存。",
  "invalid-upstream-request": "获取请求无效，请检查接口地址、协议和请求头。",
  "missing-upstream-base-url": "请先填写该服务商的接口地址，再获取模型列表。",
  "missing-credential": "所配置的凭据引用没有对应的密钥值。",
  "upstream-unauthorized": "上游接口拒绝了当前密钥（401 或 403）。",
  "upstream-not-found": "上游接口不存在（404）。",
  "upstream-http-error": "上游接口返回了错误状态。",
  "upstream-unreachable": "无法连接到上游接口。",
  "upstream-timeout": "上游接口响应超时。",
  "upstream-invalid-response": "上游接口未返回可用的模型列表。"
};
    var translator = null;
    var localeService = null;
    function t(key, params) {
      if (translator !== null) {
        var translated = translator(key, params);
        if (typeof translated === 'string' && translated !== key) return translated;
      }
      return Object.hasOwn(EN, key) ? EN[key] : key;
    }

    //#region wire
    var DESCRIBE_ROUTE = '/dsh-oh-my-model/describe';
    var CATALOG_ROUTE = '/dsh-oh-my-model/catalog';
    var VALIDATE_ROUTE = '/dsh-oh-my-model/validate';
    var SAVE_ROUTE = '/dsh-oh-my-model/save';
    var RELOAD_ROUTE = '/dsh-oh-my-model/reload';
    var CREDENTIAL_ROUTE = '/dsh-oh-my-model/credential';
    var UPSTREAM_MODELS_ROUTE = '/dsh-oh-my-model/models';

    /**
     * How long a save waits for the settings push to settle, and how many times
     * it re-reads: the push runs on the host's clock, so the applied state is
     * polled rather than assumed, but a section that never appears must not
     * leave the panel reading forever.
     */
    var APPLIED_ATTEMPTS = 3;
    var APPLIED_DELAY_MS = 300;

    /**
     * The browser's Host base. A `file:`-style null origin cannot be used as a
     * fetch base, so it falls back to the connection carrier's sentinel host.
     */
    function hostBase() {
      var origin = globalThis.location && globalThis.location.origin;
      return origin !== undefined && origin !== null && origin !== 'null' ? origin : 'http://dsh.internal';
    }

    /** One JSON request against this plugin's Host routes. */
    function request(path, init) {
      var options = init || {};
      var headers = { accept: 'application/json' };
      if (options.body !== undefined) headers['content-type'] = 'application/json';
      return fetch(new URL(path, hostBase()), {
        method: options.method || 'GET',
        headers: headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      }).then(function (response) {
        return response.json().then(
          function (payload) { return { status: response.status, ok: response.ok, payload: payload }; },
          function () { return { status: response.status, ok: false, payload: { message: 'HTTP ' + response.status } }; },
        );
      });
    }
    //#endregion

    //#region shapes
    /**
     * Whether a value is a JSON object.
     *
     * The document is user input, and a malformed field stays in it for repair:
     * the compiler reports a `samplingParams` that is not an object as a
     * diagnostic and leaves the file alone, so the panel is handed values of any
     * shape and has to ask rather than assume. Walking one that is null, or a
     * string, would take the whole expanded panel down with a TypeError — a
     * worse report than the diagnostic the host already has for that entry.
     */
    function isRecord(value) {
      return typeof value === 'object' && value !== null && !Array.isArray(value);
    }

    /** A document- or host-supplied list, or an empty one when it is something else. */
    function asArray(value) {
      return Array.isArray(value) ? value : [];
    }

    /** The host's own words for a refusal, when its reply carries any. */
    function messageOf(payload, fallback) {
      return isRecord(payload) && typeof payload.message === 'string' ? payload.message : fallback;
    }

    /**
     * Set one own property, whatever the key is.
     *
     * Provider and model ids become dict keys, and `__proto__` is a legal JSON
     * key — but a plain assignment invokes the prototype setter instead of
     * storing the entry. Every draft builder below copies maps key by key, so
     * each of them silently dropped a provider or model named `__proto__` on the
     * first edit in the panel. `defineProperty` always creates an own enumerable
     * property, and leaves the object's ordinary prototype alone so the result
     * still compares and serializes like the document it came from.
     */
    function setKey(target, key, value) {
      Object.defineProperty(target, key, {
        value: value, enumerable: true, configurable: true, writable: true,
      });
      return target;
    }
    //#endregion

    //#region draft model
    /** Structured clone of a JSON value (this panel never touches live objects). */
    function clone(value) {
      return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
    }

    function emptyDocument() {
      return { version: 1, providers: {} };
    }

    /** Rewrite one provider, preserving key order. */
    function replaceProvider(draft, providerId, next) {
      var providers = {};
      Object.keys(draft.providers).forEach(function (key) {
        setKey(providers, key, key === providerId ? next : draft.providers[key]);
      });
      return { version: draft.version, providers: providers };
    }

    /** Rewrite one provider through a mutator over a copy of it. */
    function mutateProvider(draft, providerId, mutate) {
      var current = draft.providers[providerId];
      if (current === undefined) return draft;
      return replaceProvider(draft, providerId, mutate(clone(current)));
    }

    /**
     * Rename a provider in place in the key order (or a no-op when unchanged).
     *
     * A target that already exists is a refusal, not a rename: rebuilding the
     * key order puts the renamed entry on a key that is already taken, so the
     * document would lose one provider — and a save would persist that loss with
     * nothing said. The panel explains the refusal (see `renameConflict`);
     * returning the draft unchanged keeps the file safe for any caller that
     * forgets to check first.
     */
    function renameProvider(draft, from, to) {
      if (from === to || Object.hasOwn(draft.providers, to)) return draft;
      var providers = {};
      Object.keys(draft.providers).forEach(function (key) {
        setKey(providers, key === from ? to : key, draft.providers[key]);
      });
      return { version: draft.version, providers: providers };
    }

    // Include a stable hash as sanitized provider ids can otherwise collide.
    function credentialRef(id, draft) {
      var hash = 2166136261;
      for (var i = 0; i < id.length; i += 1) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
      var base = 'MODEL_SPLIT_' + (id.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'PROVIDER')
        + '_' + (hash >>> 0).toString(16).toUpperCase();
      var used = Object.keys(draft.providers).map(function (key) { return isRecord(draft.providers[key]) ? draft.providers[key].apiKeyEnv : undefined; });
      var ref = base + '_API_KEY';
      for (var suffix = 2; used.indexOf(ref) !== -1; suffix += 1) ref = base + '_' + suffix + '_API_KEY';
      return ref;
    }

    function idIssue(value, entries, provider) {
      var id = value.trim();
      if (id === '') return null;
      if (provider ? /[\s/]/.test(id) : /\s/.test(id)) return provider
        ? 'Provider ids cannot contain whitespace or /.' : 'Model ids cannot contain whitespace.';
      return Object.hasOwn(entries, id) ? 'This id already exists. Choose a different id.' : null;
    }

    function addProviderEntry(draft, providerId) {
      if (Object.hasOwn(draft.providers, providerId)) return draft;
      var providers = {};
      Object.keys(draft.providers).forEach(function (key) { setKey(providers, key, draft.providers[key]); });
      setKey(providers, providerId, { apiKeyEnv: credentialRef(providerId, draft), models: {} });
      return { version: draft.version, providers: providers };
    }

    function removeProvider(draft, providerId) {
      var providers = {};
      Object.keys(draft.providers).forEach(function (key) {
        if (key !== providerId) setKey(providers, key, draft.providers[key]);
      });
      return { version: draft.version, providers: providers };
    }

    function mutateModel(draft, providerId, modelId, mutate) {
      return mutateProvider(draft, providerId, function (provider) {
        var models = {};
        Object.keys(provider.models).forEach(function (key) {
          setKey(models, key, key === modelId ? mutate(clone(provider.models[key])) : provider.models[key]);
        });
        provider.models = models;
        return provider;
      });
    }

    /**
     * Rename one model in place in the key order (or a no-op when unchanged).
     *
     * Refused on a taken key for the same reason a provider rename is: the
     * entry sitting on that key would be replaced, silently. The check is made
     * before the copy so the refusal is the identical draft object, which is how
     * a caller tells "nothing happened" from "renamed to the same content".
     */
    function renameModel(draft, providerId, from, to) {
      if (from === to) return draft;
      var provider = draft.providers[providerId];
      if (!isRecord(provider) || !isRecord(provider.models) || Object.hasOwn(provider.models, to)) return draft;
      return mutateProvider(draft, providerId, function (next) {
        var models = {};
        Object.keys(next.models).forEach(function (key) {
          setKey(models, key === from ? to : key, next.models[key]);
        });
        next.models = models;
        return next;
      });
    }

    function addModelEntry(draft, providerId, modelId) {
      return mutateProvider(draft, providerId, function (provider) {
        if (!Object.hasOwn(provider.models, modelId)) setKey(provider.models, modelId, {});
        return provider;
      });
    }

    /**
     * Add many models in one rewrite, in the given order and preserving the
     * provider's existing key order.
     *
     * Ids already present and ids containing whitespace are skipped: the
     * upstream list can contain either, and a whitespace id is a document error
     * the picker would otherwise be bulk-inserting. When nothing was added the
     * identical draft object comes back, so a caller can tell "no change" from
     * "changed" by identity the way the other draft helpers allow.
     */
    function addModelEntries(draft, providerId, ids) {
      var provider = draft.providers[providerId];
      if (!isRecord(provider) || !isRecord(provider.models)) return draft;
      var added = false;
      var next = null;
      asArray(ids).forEach(function (id) {
        if (typeof id !== 'string') return;
        var trimmed = id.trim();
        if (trimmed === '' || /\s/.test(trimmed)) return;
        if (next === null) {
          next = {};
          Object.keys(provider.models).forEach(function (key) { setKey(next, key, provider.models[key]); });
        }
        if (!Object.hasOwn(next, trimmed)) { setKey(next, trimmed, {}); added = true; }
      });
      return added ? replaceProvider(draft, providerId, withModels(provider, next)) : draft;
    }

    /** The same provider entry with a rebuilt `models` map, other fields intact. */
    function withModels(provider, models) {
      var next = {};
      Object.keys(provider).forEach(function (key) { setKey(next, key, key === 'models' ? models : provider[key]); });
      return next;
    }

    function removeModel(draft, providerId, modelId) {
      return mutateProvider(draft, providerId, function (provider) {
        var models = {};
        Object.keys(provider.models).forEach(function (key) {
          if (key !== modelId) setKey(models, key, provider.models[key]);
        });
        provider.models = models;
        return provider;
      });
    }

    /** Drop a field whose editor was cleared, so the entry inherits instead. */
    function setField(target, field, value) {
      if (value === undefined || value === '' || value === null) delete target[field];
      else target[field] = value;
      return target;
    }

    function dirtyOf(snapshot, draft) {
      if (snapshot === null || draft === null) return false;
      return JSON.stringify(snapshot.document) !== JSON.stringify(draft);
    }

    /** Whether a source entry explicitly sets a field. */
    function isSet(entry, field) {
      return entry[field] !== undefined && entry[field] !== null && entry[field] !== '';
    }
    //#endregion

    //#region styles
    // Shared Models settings materials, typography, radii and focus tokens.
    // The container query follows the settings column, not the window width.
    var CSS = [
      // The panel is a block appended to the Models section, not a box inside
      // it: a divider and spacing, no second border.
      '.ms-panel{container-type:inline-size;margin-top:24px;padding-top:24px;border-top:1px solid var(--dsw-alias-border-l2,#00000014);font-family:var(--dsw-font-family,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,system-ui,sans-serif);font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary,#0f1115)}',
      '.ms-title{flex:none;white-space:nowrap;font-size:16px;font-weight:500;letter-spacing:normal;line-height:22px;color:var(--dsw-alias-label-primary,#0f1115)}',
      // Actions move to a second line when the settings column narrows.
      '.ms-head{display:flex;align-items:center;gap:10px;min-height:32px;flex-wrap:wrap;overflow:visible;user-select:none;cursor:pointer}',
      '.ms-head-open{cursor:pointer;border-radius:var(--dsw-radius-md,12px);margin-left:-6px;padding:4px 8px;transition:background 0.15s ease}',
      '.ms-head-open:hover{background:var(--dsw-alias-interactive-bg-hover,#2631480f)}',
      '.ms-grow{flex:1 1 auto;min-width:8px}',
      '.ms-meta{display:flex;align-items:center;gap:6px;flex:0 1 auto;min-width:0;overflow:hidden}',
      '.ms-actions{display:flex;align-items:center;gap:6px;flex:none;margin-left:auto}',
      '.ms-chevron{flex:none;width:16px;height:16px;display:inline-flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-tertiary,#81858c);font-size:11px;text-align:center;transition:color 0.15s ease,transform 0.15s ease}',
      '.ms-head-open:hover .ms-chevron,.ms-card-head:hover .ms-chevron,.ms-row:hover .ms-chevron{color:var(--dsw-alias-label-primary,#0f1115)}',
      '.ms-body{display:flex;flex-direction:column;gap:12px;padding-top:14px}',
      '.ms-note{font-size:12px;line-height:19px;color:var(--dsw-alias-label-secondary,#61666b);overflow-wrap:anywhere}',
      '.ms-note code{font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:12px;background:var(--dsw-alias-interactive-bg-hover,#2631480f);border:1px solid var(--dsw-alias-border-l1,#0000000a);padding:1px 5px;border-radius:4px}',
      // Quiet secondary actions and a single primary save action.
      '.ms-btn{appearance:none;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:6px;flex:none;height:32px;padding:0 12px;border:1px solid var(--dsw-alias-border-l3,#0000001f);border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#0f1115);font-family:inherit;font-size:14px;font-weight:400;line-height:20px;cursor:pointer;white-space:nowrap;transition:all 0.15s ease}',
      '.ms-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,#2631480f);border-color:var(--dsw-alias-border-l4,#00000029)}',
      '.ms-btn:active:not(:disabled){background:var(--dsw-alias-interactive-bg-active,#2631481a);transform:translateY(0.5px)}',
      '.ms-btn:disabled{opacity:0.45;cursor:not-allowed}',
      '.ms-btn-primary{border-color:transparent;background:var(--dsw-alias-button-primary-fill,#0f1115);color:var(--dsw-alias-label-primary-inverted,#fff)}',
      '.ms-btn-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover,var(--dsw-alias-button-primary-fill,#0f1115))}',
      '.ms-btn-primary:disabled{background:var(--dsw-alias-interactive-bg-active,#2631481a);color:var(--dsw-alias-label-tertiary,#81858c)}',
      '.ms-btn-icon{width:28px;padding:0;font-size:14px;border:0;height:28px;background:transparent}',
      '.ms-btn-danger{color:var(--dsw-alias-label-tertiary,#81858c);border-color:transparent}',
      '.ms-btn-danger:hover:not(:disabled){color:var(--dsw-alias-state-error-primary,#ec1313);background:var(--dsw-alias-interactive-bg-hover-danger,#ec13130d);border-color:var(--dsw-alias-state-error-primary,#ec1313)}',
      '.ms-btn-link{height:auto;padding:0 2px;border:0;border-radius:0;background:transparent;color:var(--dsw-alias-label-secondary,#61666b);font-size:12px}',
      '.ms-btn-link:hover:not(:disabled){background:transparent;color:var(--dsw-alias-label-primary,#0f1115);text-decoration:underline}',
      // Tags: the page's small bordered row tag.
      '.ms-tag{box-sizing:border-box;display:inline-flex;align-items:center;flex:none;max-width:240px;height:20px;padding:0 7px;border:1px solid var(--dsw-alias-border-l3,#0000001f);border-radius:var(--dsw-radius-xs,4px);background:var(--dsw-alias-interactive-bg-hover,#26314805);color:var(--dsw-alias-label-secondary,#61666b);font-size:11px;font-weight:500;line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:all 0.15s ease}',
      '.ms-tag-count{display:inline-flex}',
      '.ms-tag-warn{color:var(--dsw-alias-state-warn-label,#dd8629);border-color:var(--dsw-alias-state-warn-primary,#f59e0b);background:var(--dsw-alias-state-warn-tertiary,transparent)}',
      '.ms-tag-bad{color:var(--dsw-alias-state-error-primary,#ec1313);border-color:var(--dsw-alias-state-error-primary,#ec1313);background:var(--dsw-alias-state-error-tertiary,transparent)}',
      '.ms-tag-ok{color:var(--dsw-alias-state-success-primary,#22c55e);border-color:var(--dsw-alias-state-success-primary,#22c55e);background:var(--dsw-alias-state-success-tertiary,transparent)}',
      // Provider card, the page's rowCard.
      '.ms-card{min-width:0;border:.5px solid var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l3,#0000001f));border-radius:var(--dsw-radius-xl,20px);background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-base,#fff));overflow:hidden;transition:border-color 0.2s ease,box-shadow 0.2s ease}',
      '.ms-card:hover{border-color:var(--dsw-alias-border-l4,#00000029)}',
      '.ms-card+.ms-card{margin-top:0}',
      '.ms-card-head{display:flex;align-items:center;gap:10px;flex-wrap:nowrap;overflow:hidden;padding:12px 14px;cursor:pointer;min-height:32px;transition:background 0.15s ease;user-select:none}',
      '.ms-card-head:hover{background:var(--dsw-alias-interactive-bg-hover,#2631480f)}',
      '.ms-card-body{padding:4px 16px 16px;display:flex;flex-direction:column;gap:16px;min-width:0}',
      // A model row inside a provider card: a divider, not another card.
      '.ms-row{display:flex;align-items:center;gap:10px;flex-wrap:nowrap;overflow:hidden;padding:12px 16px 12px 24px;cursor:pointer;border-top:.5px solid var(--dsw-alias-border-l2,#00000014);margin:0;min-height:30px;transition:background 0.15s ease;user-select:none}',
      '.ms-row:hover{background:var(--dsw-alias-interactive-bg-hover,#2631480f)}',
      '.ms-mono{font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}',
      '.ms-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}',
      '.ms-field{display:flex;flex-direction:column;gap:4px;min-width:0}',
      '.ms-field-wide{grid-column:1/-1}',
      '.ms-label{display:flex;align-items:center;gap:6px;font-size:14px;font-weight:400;line-height:22px;color:var(--dsw-alias-label-secondary,#61666b)}',
      '.ms-label-note{font-weight:400;color:var(--dsw-alias-label-tertiary,#81858c)}',
      '.ms-input,.ms-select{box-sizing:border-box;width:100%;min-width:0;height:36px;padding:0 10px;border:1px solid var(--dsw-alias-border-l4,#00000029);border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-base,#fff));color:var(--dsw-alias-label-primary,#0f1115);font-family:inherit;font-size:14px;line-height:22px;transition:border-color 0.15s ease,box-shadow 0.15s ease}',
      '.ms-select{width:100%;min-width:0;cursor:pointer}',
      '.ms-select:disabled{cursor:default;color:var(--dsw-alias-label-tertiary,#81858c);background:transparent}',
      '.ms-input::placeholder{color:var(--dsw-alias-label-tertiary,#81858c)}',
      '.ms-input:focus,.ms-select:focus,.ms-textarea:focus{outline:none;border-color:var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#4176e6));box-shadow:0 0 0 var(--dsw-focus-ring-width,2px) var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#4176e6))}',
      '.ms-textarea{box-sizing:border-box;width:100%;min-height:76px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l4,#00000029);border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#0f1115);font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:13px;line-height:20px;resize:vertical;transition:border-color 0.15s ease,box-shadow 0.15s ease}',
      // A reset affordance sits in the label row, right-aligned.
      '.ms-reset{appearance:none;border:0;background:transparent;padding:1px 6px;margin-left:auto;border-radius:4px;color:var(--dsw-alias-label-secondary,#61666b);font-family:inherit;font-size:11px;font-weight:500;line-height:18px;cursor:pointer;transition:all 0.15s ease}',
      '.ms-reset:hover{background:var(--dsw-alias-interactive-bg-hover,#2631480f);color:var(--dsw-alias-label-primary,#0f1115);text-decoration:none}',
      '.ms-inline{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.ms-check{display:inline-flex;align-items:center;gap:8px;font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary,#0f1115);cursor:pointer;white-space:nowrap;user-select:none}',
      '.ms-check input{width:15px;height:15px;margin:0;accent-color:var(--dsw-alias-label-primary,#0f1115);cursor:pointer}',
      '.ms-disabled>.ms-identity{opacity:0.55}',
      '.ms-effort-row{display:grid;max-width:520px;grid-template-columns:minmax(0,1fr) 20px minmax(0,1fr) 28px;gap:8px;align-items:center;padding:2px 0}',
      '.ms-arrow{color:var(--dsw-alias-label-tertiary,#81858c);font-size:13px;text-align:center}',
      '.ms-diag{display:flex;flex-direction:column;gap:6px;font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:12px;line-height:20px}',
      '.ms-diag-error{color:var(--dsw-alias-state-error-primary,#ec1313)}',
      '.ms-diag-warn{color:var(--dsw-alias-state-warn-label,#dd8629)}',
      '.ms-banner{border-radius:var(--dsw-radius-md,12px);padding:10px 14px;font-size:13px;line-height:20px;display:flex;flex-direction:column;gap:6px;border-left:3px solid transparent}',
      '.ms-banner-error{background:var(--dsw-alias-interactive-bg-hover-danger,#ec13130d);color:var(--dsw-alias-state-error-primary,#ec1313);border-left-color:var(--dsw-alias-state-error-primary,#ec1313)}',
      '.ms-banner-warn{background:var(--dsw-alias-interactive-bg-hover,#2631480f);color:var(--dsw-alias-state-warn-label,#dd8629);border-left-color:var(--dsw-alias-state-warn-primary,#f59e0b)}',
      '.ms-banner-ok{background:var(--dsw-alias-state-success-tertiary,#e6faed);color:var(--dsw-alias-state-success-primary,#22c55e);border-left-color:var(--dsw-alias-state-success-primary,#22c55e)}',
      '.ms-empty{padding:24px 16px;text-align:center;font-size:14px;line-height:22px;color:var(--dsw-alias-label-secondary,#61666b);border:1px dashed var(--dsw-alias-border-l3,#0000001f);border-radius:var(--dsw-radius-lg,16px);background:var(--dsw-alias-interactive-bg-hover,#26314805)}',
      '.ms-add{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 12px;background:var(--dsw-alias-interactive-bg-hover,#26314805);border-radius:10px;border:1px dashed var(--dsw-alias-border-l3,#0000001f)}',
      '.ms-label:has(>.ms-input),.ms-label:has(>.ms-textarea){flex-direction:column;align-items:stretch}',
      '.ms-panel *{box-sizing:border-box}',
      '.ms-identity{display:flex;align-items:center;gap:8px;flex:1 1 auto;min-width:0;flex-wrap:wrap;overflow:hidden}',
      '.ms-name{font-size:14px;font-weight:500;max-width:100%;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.ms-row .ms-name{font-size:13px}',
      '.ms-row-meta{display:flex;gap:6px;min-width:0;max-width:100%;overflow:hidden;flex:0 1 auto}',
      '.ms-model-open>.ms-row{background:var(--dsw-alias-interactive-bg-hover,#2631480f)}',
      '.ms-model-open>.ms-card-body{padding:16px;border-top:.5px solid var(--dsw-alias-border-l1,#0000000a)}',
      '.ms-section{display:flex;flex-direction:column;gap:10px;min-width:0}',
      '.ms-section+.ms-section{border-top:.5px solid var(--dsw-alias-border-l2,#00000014);padding-top:16px}',
      '.ms-section-title{margin:0;font-size:14px;font-weight:500;line-height:22px}',
      '.ms-prompt{font-family:inherit;min-height:112px}',
      '.ms-btn-icon svg,.ms-chevron svg{width:15px;height:15px}',
      '.ms-add>.ms-input{flex:1 1 120px;min-width:0;width:auto}',
      '.ms-add>[role=status]{flex-basis:100%;font-size:12px}',
      '.ms-inline>.ms-input{min-width:0;flex:1 1 160px}',
      '.ms-card>.ms-card-body:last-child:has(>.ms-add){padding:12px 16px 16px;border-top:.5px solid var(--dsw-alias-border-l2,#00000014)}',
      '.ms-advanced{min-width:0;border-top:.5px solid var(--dsw-alias-border-l2,#00000014)}',
      '.ms-disclosure{appearance:none;display:flex;align-items:center;gap:8px;width:100%;min-height:44px;margin:0;padding:10px 0;border:0;background:transparent;color:var(--dsw-alias-label-primary,#0f1115);font:inherit;font-size:14px;font-weight:400;line-height:22px;text-align:left;cursor:pointer}',
      '.ms-disclosure:hover{color:var(--dsw-alias-label-secondary,#61666b)}',
      '.ms-disclosure-label{flex:1;min-width:0;overflow-wrap:anywhere}',
      '.ms-disclosure-body{display:flex;flex-direction:column;gap:8px;padding:0 0 16px 24px}',
      '.ms-advanced-group{display:flex;flex-direction:column;gap:0}',
      '.ms-advanced-group>.ms-section-title{margin-bottom:16px}',
      '.ms-compaction{padding-left:0;gap:14px}',
      '.ms-compaction .ms-fields>.ms-field,.ms-compaction .ms-fields>.ms-field:not(:has(>.ms-note)){display:flex;grid-row:auto;gap:4px}.ms-compaction .ms-fields>.ms-field>.ms-label{align-self:stretch}',
      '.ms-capabilities{display:flex;flex-direction:column;gap:10px;padding-bottom:16px}',
      '.ms-capability-options{display:flex;flex-direction:column;align-items:stretch;gap:12px;min-width:0}',
      '.ms-json-body{display:flex;flex-direction:column;gap:8px;min-width:0}.ms-json-body>.ms-textarea{min-height:120px}',
      // The upstream-model picker inside a provider card: a quiet inset panel,
      // not another card, with a scrollable list that never grows unbounded.
      '.ms-upstream{display:flex;flex-direction:column;gap:8px;min-width:0;padding:8px 12px;background:var(--dsw-alias-interactive-bg-hover,#26314805);border:1px solid var(--dsw-alias-border-l2,#00000014);border-radius:10px}',
      '.ms-upstream-list{display:flex;flex-direction:column;min-width:0;max-height:280px;overflow:auto;border:1px solid var(--dsw-alias-border-l1,#0000000a);border-radius:8px}',
      '.ms-upstream-row{display:flex;align-items:center;gap:8px;min-width:0;padding:6px 10px;border-bottom:.5px solid var(--dsw-alias-border-l1,#0000000a)}',
      '.ms-upstream-row:last-child{border-bottom:0}',
      '.ms-upstream-row .ms-mono{font-weight:500;flex:0 1 auto;min-width:0}',
      '.ms-upstream-row.has-name .ms-mono{flex:0 1 auto}',
      '.ms-upstream-name{flex:1 1 auto;min-width:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#61666b);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.ms-upstream-added{flex:none;font-size:11px;line-height:18px;color:var(--dsw-alias-label-tertiary,#81858c)}',
      '.ms-upstream-foot{display:flex;align-items:center;gap:6px;flex-wrap:wrap}',
      '.ms-upstream-foot .ms-grow{flex:1 1 auto}',
      '.ms-upstream-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.ms-upstream .ms-note{flex:1 1 140px;min-width:0}',
      '.ms-upstream-row .ms-check{white-space:normal}',
      '@container(max-width:480px){.ms-upstream-row{padding:5px 8px}.ms-upstream{padding:8px}}',

      '.ms-input:read-only,.ms-input:disabled{color:var(--dsw-alias-label-tertiary,#81858c);background:transparent}',
      '.ms-input[aria-invalid=true]{border-color:var(--dsw-alias-state-error-primary,#ec1313)}',
      '.ms-panel :focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#4176e6));outline-offset:2px}',
      '.ms-fields>.ms-field:not(:has(>.ms-note)){display:grid;grid-row:span 2;grid-template-rows:subgrid;row-gap:4px}',
      '.ms-fields>.ms-field>.ms-label{align-self:end;flex-wrap:wrap}',
      '@container(max-width:480px){.ms-head{gap:8px}.ms-actions{flex-wrap:wrap;justify-content:flex-end}.ms-row{padding-left:14px}.ms-check{white-space:normal}.ms-fields .ms-reset{width:20px;height:20px;font-size:0;padding:0}.ms-fields .ms-reset:before{content:"↺";font-size:14px}}',
      '@container(max-width:340px){.ms-fields:not(.ms-fields-basic){grid-template-columns:minmax(0,1fr)}.ms-fields{gap:10px}.ms-card-head,.ms-row{gap:6px;padding-right:10px;padding-left:10px}.ms-identity{gap:6px}.ms-card-head .ms-identity>.ms-tag:last-child:not(:nth-child(2)){flex:0 1 auto}.ms-name{flex-shrink:0;max-width:40%}.ms-row-meta>.ms-tag{flex-shrink:1}.ms-card-head .ms-check,.ms-row .ms-check{font-size:12px;gap:4px}.ms-add{padding:8px}}',
      '@media(prefers-reduced-motion:reduce){.ms-panel *{transition:none!important}}',
    ].join('\n');

    /** Inject the bundle stylesheet once, keyed by bundle id. */
    function ensureStyles() {
      if (typeof document === 'undefined') return;
      var id = 'dsh-oh-my-model/styles';
      if (document.querySelector('style[data-plugin-css="' + id + '"]') !== null) return;
      var tag = document.createElement('style');
      tag.setAttribute('data-plugin-css', id);
      tag.textContent = CSS;
      document.head.appendChild(tag);
      return function () { if (typeof tag.remove === 'function') tag.remove(); };
    }
    //#endregion

    //#region primitives
    function Icon(props) {
      var paths = { chevron: 'm6 4 5 4-5 4', trash: 'M3 4h10M6 2h4M4 4l1 10h6l1-10M7 6v5M9 6v5' };
      return h('svg', { viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4,
        strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
        style: props.open ? { transform: 'rotate(90deg)' } : undefined }, h('path', { d: paths[props.name] }));
    }

    function Section(props) {
      return h('section', { className: 'ms-section' + (props.title === 'Advanced settings' ? ' ms-advanced-group' : '') },
        h('h3', { className: 'ms-section-title' }, t(props.title)), props.children);
    }

    function Button(props) {
      var className = 'ms-btn'
        + (props.variant === 'primary' ? ' ms-btn-primary' : '')
        + (props.variant === 'link' ? ' ms-btn-link' : '')
        + (props.variant === 'danger' ? ' ms-btn-danger' : '')
        + (props.icon === true ? ' ms-btn-icon' : '');
      return h('button', {
        type: 'button',
        className: className,
        disabled: props.disabled === true,
        'aria-expanded': props.expanded,
        title: props.title,
        'aria-label': props.title,
        onClick: function (event) { event.stopPropagation(); props.onClick(); },
      }, props.children);
    }

    /**
     * The compiler's verdict, at the requested level.
     *
     * An editing surface should be quiet when nothing is wrong: at the default
     * `error` level this renders nothing at all unless something failed, and
     * the route list and its "no problems" preamble appear only in verbose.
     */
    function CompilerOutput(props) {
      var verbose = props.level === 'verbose';
      var shown = verbose ? props.diagnostics : props.diagnostics.filter(function (entry) { return entry.severity === 'error'; });
      // Silent unless there is something to report: at the default level that
      // means an error, and in verbose it means the whole picture including a
      // clean verdict.
      if (!verbose && shown.length === 0) return null;

      return h('div', null,
        h('span', { className: 'ms-label' }, t("compiler output")),
        shown.length === 0
          ? h('div', { className: 'ms-note', style: { marginTop: 4 } }, t("No problems."))
          : h('div', { className: 'ms-diag', style: { marginTop: 4 } }, shown.map(function (entry, index) {
            return h('div', {
              key: String(index),
              className: entry.severity === 'error' ? 'ms-diag-error' : 'ms-diag-warn',
            }, t(entry.severity) + '  ' + entry.path + ' — ' + entry.message);
          })),
        verbose && props.routed !== null
          ? h('div', { className: 'ms-note', style: { marginTop: 6 } }, t("Routes: ") + (props.routed.length > 0
            ? props.routed.map(function (entry) { return entry.provider + ' (' + asArray(entry.models).join(', ') + ')'; }).join(' · ')
            : t("this document compiles to no routes.")))
          : null);
    }

    /** The Models page's small bordered row tag. */
    function Chip(props) {
      return h('span', {
        className: 'ms-tag' + (props.tone ? ' ms-tag-' + props.tone : '') + (props.count === true ? ' ms-tag-count' : ''),
        title: props.title,
      }, props.children);
    }

    /**
     * One overridable field. Empty means "inherit", and the inherited value is
     * shown as the placeholder — so what a model resolves to is always visible,
     * and a ↺ appears only once the entry actually overrides it. That is the
     * whole inheritance story in one control.
     */
    function Field(props) {
      var explicit = props.explicit === true;
      return h('div', { className: 'ms-field' + (props.wide ? ' ms-field-wide' : '') },
        h('span', { className: 'ms-label' },
          props.label,
          explicit && props.onReset !== undefined
            ? h('button', {
              type: 'button',
              className: 'ms-reset',
              title: t("Stop overriding and inherit again"),
              onClick: function (event) { event.stopPropagation(); props.onReset(); },
            }, props.resetLabel || t("↺ inherited"))
            : null),
        h('input', {
          className: 'ms-input',
          type: 'text',
          'aria-label': props.label,
          spellCheck: false,
          value: props.value === undefined || props.value === null ? '' : String(props.value),
          placeholder: props.placeholder,
          onChange: function (event) { props.onChange(event.target.value); },
        }));
    }

    function Select(props) {
      return h('select', {
        className: 'ms-select',
        style: props.style,
        disabled: props.disabled === true,
        title: props.title,
        'aria-label': props.title || t('Choose an option'),
        value: props.value === undefined || props.value === null ? '' : String(props.value),
        onChange: function (event) { event.stopPropagation(); props.onChange(event.target.value); },
      }, props.options.map(function (option) {
        return h('option', {
          key: option.value,
          value: option.value,
          disabled: option.disabled === true,
        }, option.label);
      }));
    }

    function Check(props) {
      return h('label', { className: 'ms-check', title: props.title, onClick: function (event) { event.stopPropagation(); } },
        h('input', {
          type: 'checkbox',
          checked: props.checked === true,
          onChange: function (event) { event.stopPropagation(); props.onChange(event.target.checked); },
        }),
        props.label ? h('span', null, props.label) : null);
    }

    /** A collapsible raw-JSON editor for the fields the form does not cover. */
    function AdvancedJson(props) {
      var openState = useState(props.inline === true);
      var open = openState[0];
      var setOpen = openState[1];
      // Anything that is not an object is an empty editor: the value itself is
      // already described by the compiler's diagnostic for that path, and the
      // useful thing to offer is a place to spell the object correctly.
      var textState = useState(function () { return JSON.stringify(isRecord(props.value) ? props.value : {}, null, 2); });
      var text = textState[0];
      var setText = textState[1];
      var invalidState = useState(null);
      var invalid = invalidState[0];
      var setInvalid = invalidState[1];
      // The last text this editor emitted upward. Resynchronizing only when the
      // incoming value differs keeps half-typed JSON from being overwritten by
      // the render that the user's own keystroke caused.
      var emitted = useRef(text);
      useEffect(function () {
        var next = JSON.stringify(isRecord(props.value) ? props.value : {}, null, 2);
        if (emitted.current === next) return;
        emitted.current = next;
        setText(next);
        setInvalid(null);
      }, [props.value]);

      var count = isRecord(props.value) ? Object.keys(props.value).length : 0;
      return h('div', { className: props.inline ? 'ms-field-wide ms-json-inline' : 'ms-field-wide ms-advanced' },
        props.inline ? null : h('button', {
          type: 'button', className: 'ms-disclosure', 'aria-expanded': open,
          onClick: function () { setOpen(!open); },
        },
          h('span', { className: 'ms-chevron' }, h(Icon, { name: 'chevron', open: open })),
          h('span', { className: 'ms-disclosure-label' }, props.label),
          count > 0 ? h(Chip, null, String(count)) : null),
        open
          ? h('div', { className: props.inline ? 'ms-json-body' : 'ms-disclosure-body' },
            h('textarea', {
              className: 'ms-textarea',
              spellCheck: false,
              'aria-label': props.label,
              value: text,
              onChange: function (event) {
                setText(event.target.value);
                var parsed;
                try {
                  parsed = JSON.parse(event.target.value);
                } catch (error) {
                  setInvalid('Invalid JSON');
                  return;
                }
                if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
                  setInvalid('must be a JSON object');
                  return;
                }
                setInvalid(null);
                emitted.current = JSON.stringify(parsed, null, 2);
                props.onChange(parsed);
              },
            }),
            invalid === null
              ? h('span', { className: 'ms-note' }, props.hint)
              : h('div', { className: 'ms-banner ms-banner-error' }, t(invalid)))
          : null);
    }
    // Form values stay in the document's native units; percentages are display-only.
    function CompactionFields(props) {
      var policy = isRecord(props.value) ? props.value : {};
      var openState = useState(false);
      var retention = useState(policy.retainRatio !== undefined ? 'ratio' : policy.retainTokens !== undefined ? 'tokens' : 'default');
      var target = useState(policy.summarizationProvider === '' && policy.summarizationModel === '' ? 'current'
        : policy.summarizationProvider !== undefined || policy.summarizationModel !== undefined ? 'custom' : 'default');
      var emitted = useRef(JSON.stringify(policy));
      function emit(next) { emitted.current = JSON.stringify(next); props.onChange(next); }
      useEffect(function () {
        var signature = JSON.stringify(policy);
        if (signature === emitted.current) return;
        emitted.current = signature;
        retention[1](policy.retainRatio !== undefined ? 'ratio' : policy.retainTokens !== undefined ? 'tokens' : 'default');
        target[1](policy.summarizationProvider === '' && policy.summarizationModel === '' ? 'current'
          : policy.summarizationProvider !== undefined || policy.summarizationModel !== undefined ? 'custom' : 'default');
      }, [props.value]);
      function change(field, value) {
        var next = Object.assign({}, policy);
        if (value === undefined) delete next[field]; else next[field] = value;
        emit(next);
      }
      function numberField(field, label, options) {
        options = options || {};
        var value = policy[field];
        return h('label', { className: 'ms-field' + (options.wide ? ' ms-field-wide' : '') },
          h('span', { className: 'ms-label' }, t(label)),
          h('input', { className: 'ms-input', type: 'number', 'aria-label': t(label),
            min: options.min === undefined ? 0 : options.min, max: options.percent ? 100 : undefined,
            step: options.percent ? 'any' : 1,
            value: typeof value === 'number' ? (options.percent ? Number((value * 100).toPrecision(12)) : value) : value === undefined ? '' : String(value),
            placeholder: t('Use engine default'),
            onChange: function (event) {
              var text = event.target.value;
              change(field, text === '' ? undefined : options.percent ? Number(text) / 100 : Number(text));
            } }),
          options.hint ? h('span', { className: 'ms-note' }, t(options.hint)) : null);
      }
      function setRetention(mode) {
        retention[1](mode);
        var next = Object.assign({}, policy);
        delete next.retainRatio; delete next.retainTokens;
        emit(next);
      }
      function setTarget(mode) {
        target[1](mode);
        var next = Object.assign({}, policy);
        delete next.summarizationProvider; delete next.summarizationModel;
        if (mode === 'current') { next.summarizationProvider = ''; next.summarizationModel = ''; }
        emit(next);
      }
      var count = Object.keys(policy).length;
      return h('div', { className: 'ms-field-wide ms-advanced' },
        h('button', { type: 'button', className: 'ms-disclosure', 'aria-expanded': openState[0],
          onClick: function () { openState[1](!openState[0]); } },
          h('span', { className: 'ms-chevron' }, h(Icon, { name: 'chevron', open: openState[0] })),
          h('span', { className: 'ms-disclosure-label' }, t('Compaction policy')),
          count > 0 ? h(Chip, null, t('Customized')) : null),
        openState[0] ? h('div', { className: 'ms-disclosure-body ms-compaction' },
          h('div', { className: 'ms-note' }, t('Leave fields empty to use the engine defaults. Changes apply after Save.')),
          props.value !== undefined && !isRecord(props.value)
            ? h('div', { className: 'ms-banner ms-banner-error' }, t('The existing policy is invalid. Fill in a field or reset it.')) : null,
          h('div', { className: 'ms-fields' },
            numberField('thresholdRatio', 'Trigger threshold (%)', { percent: true, min: 0.01, hint: 'Compact when context reaches this share of the window.' }),
            numberField('headroomTokens', 'Reserved space (tokens)', { hint: 'Extra space reserved before compaction is triggered.' }),
            h('label', { className: 'ms-field' },
              h('span', { className: 'ms-label' }, t('Keep recent context')),
              h(Select, { title: t('Keep recent context'), value: retention[0], options: [
                { value: 'default', label: t('Use engine default') }, { value: 'tokens', label: t('By token count') }, { value: 'ratio', label: t('By window percentage') },
              ], onChange: setRetention })),
            retention[0] === 'tokens' ? numberField('retainTokens', 'Retained tokens')
              : retention[0] === 'ratio' ? numberField('retainRatio', 'Retained window (%)', { percent: true, min: 0.01, hint: 'Must be lower than the trigger threshold.' }) : null,
            numberField('maxTokens', 'Summary output limit (tokens)', { min: 1, wide: true, hint: 'Leave empty to follow the reserved space setting.' }),
            numberField('compactionRetries', 'Summary retries'),
            numberField('maxOverflowRetries', 'Overflow retries')),
          h('label', { className: 'ms-field' },
            h('span', { className: 'ms-label' }, t('Summary model')),
            h(Select, { title: t('Summary model'), value: target[0], options: [
              { value: 'default', label: t('Use engine default') }, { value: 'current', label: t('Use the conversation model') }, { value: 'custom', label: t('Choose another model') },
            ], onChange: setTarget })),
          target[0] === 'custom' ? h('div', { className: 'ms-fields' },
            h(Field, { label: t('Summary provider ID'), value: policy.summarizationProvider,
              onChange: function (value) { change('summarizationProvider', value); } }),
            h(Field, { label: t('Summary model ID'), value: policy.summarizationModel,
              onChange: function (value) { change('summarizationModel', value); } })) : null,
          count > 0 || props.value !== undefined ? h('div', null,
            h(Button, { onClick: function () { retention[1]('default'); target[1]('default'); emit({}); } }, t('Reset policy'))) : null) : null);
    }
    //#endregion

    //#region effective values
    // The panel shows each field's resolved value as its placeholder, so it has
    // to hold the compiler's answer for the *draft* rather than for the file on
    // disk. `snapshot.effective` describes the saved document: edit an `inherit`
    // or a `contextWindow` and the grey text would keep describing what the last
    // save resolved to. The describe route carries the per-model map and the
    // validate route answers for the draft, so the two are layered — see
    // `effectiveFor`.

    /** The metadata fields an entry may inherit, which is also what is shown. */
    var EFFECTIVE_FIELDS = ['name', 'contextWindow', 'maxTokens', 'input', 'reasoningEfforts', 'systemPrompt'];

    /**
     * What one catalog entry contributes to a model that inherits from it.
     *
     * The catalog route ships these per model, so an `inherit` resolves without
     * the compiler. `reasoningEfforts` is deliberately absent: the compiler
     * derives it from the entry's own thinking table, a field this summary does
     * not carry — so it keeps the snapshot's value rather than being guessed at.
     */
    function catalogMetadata(model) {
      var metadata = { systemPrompt: '' };
      if (typeof model.name === 'string') metadata.name = model.name;
      if (model.contextWindow !== undefined && model.contextWindow !== null) metadata.contextWindow = model.contextWindow;
      if (model.maxTokens !== undefined && model.maxTokens !== null) metadata.maxTokens = model.maxTokens;
      if (Array.isArray(model.input)) metadata.input = model.input;
      // The summary carries the level table, so a draft whose `inherit` moved
      // shows the levels it now resolves to rather than the last saved ones. The
      // shape is the compiler's already: level to wire spelling, `off` included.
      if (isRecord(model.reasoningEfforts)) metadata.reasoningEfforts = clone(model.reasoningEfforts);
      else if (model.reasoning === false) metadata.reasoningEfforts = false;
      return metadata;
    }

    /** The catalog's models indexed `provider/model`, the way `inherit` names one. */
    function indexCatalog(catalog) {
      var index = {};
      asArray(catalog.providers).forEach(function (provider) {
        asArray(provider.models).forEach(function (model) {
          if (typeof model.id === 'string') index[provider.id + '/' + model.id] = model;
        });
      });
      return index;
    }

    /**
     * The catalog as the panel needs it, read once where the reply becomes
     * state. A payload that is missing or wrong-typed degrades to an empty
     * catalog — an empty picker is what the panel already shows when the route
     * fails — instead of throwing somewhere deep in a select.
     */
    function normalizeCatalog(payload) {
      return {
        protocols: asArray(payload === null || payload === undefined ? undefined : payload.protocols).filter(function (protocol) {
          return typeof protocol === 'string';
        }),
        providers: asArray(payload === null || payload === undefined ? undefined : payload.providers).filter(isRecord).map(function (provider) {
          return { id: String(provider.id), models: asArray(provider.models).filter(isRecord) };
        }),
      };
    }

    /**
     * What one entry of the draft resolves to, following `inherit` and `aliasOf`
     * the way the compiler does: an `inherit` into the catalog the panel already
     * fetched, an `aliasOf` into a sibling entry, then the entry's own fields on
     * top of whichever came back.
     *
     * `null` means "the browser cannot answer this" — an unknown reference, an
     * alias cycle, or metadata the summary does not carry — and the caller fills
     * that in from the snapshot.
     */
    function draftMetadata(models, modelId, index, visiting) {
      var entry = models[modelId];
      if (!isRecord(entry)) return null;
      var base = { systemPrompt: '' };
      if (typeof entry.inherit === 'string') {
        var source = index[entry.inherit];
        if (source === undefined) return null;
        base = catalogMetadata(source);
      } else if (typeof entry.aliasOf === 'string') {
        if (visiting.indexOf(entry.aliasOf) !== -1) return null;
        var sibling = draftMetadata(models, entry.aliasOf, index, visiting.concat([modelId]));
        if (sibling === null) return null;
        base = sibling;
      }
      var metadata = {};
      EFFECTIVE_FIELDS.forEach(function (field) {
        if (base[field] !== undefined) metadata[field] = base[field];
        // A declared field wins over anything inherited, which is the one rule
        // that makes a placeholder honest while the user is typing a value in.
        if (entry[field] !== undefined) metadata[field] = clone(entry[field]);
      });
      return metadata;
    }

    /**
     * What every model of the draft resolves to, as far as the browser can reach
     * it, keyed `provider/model` like the describe snapshot's `effective`.
     */
    function draftEffective(draft, index) {
      var providers = isRecord(draft) && isRecord(draft.providers) ? draft.providers : {};
      var found = {};
      Object.keys(providers).forEach(function (providerId) {
        var models = isRecord(providers[providerId].models) ? providers[providerId].models : {};
        Object.keys(models).forEach(function (modelId) {
          var metadata = draftMetadata(models, modelId, index, []);
          if (metadata !== null) found[providerId + '/' + modelId] = metadata;
        });
      });
      return found;
    }

    /**
     * One model's effective values, most authoritative first: the answer the
     * validate reply gave for this draft (when the host sends one), then what the
     * draft itself resolves to, then the snapshot's value for whatever is left.
     *
     * The fallback is per field rather than per model on purpose: a field this
     * browser cannot resolve for the draft is still better described by the last
     * save than called unset.
     */
    function effectiveFor(saved, reported, computed) {
      var merged = {};
      [saved, reported, computed].forEach(function (layer) {
        if (!isRecord(layer)) return;
        Object.keys(layer).forEach(function (field) {
          if (layer[field] !== undefined) merged[field] = layer[field];
        });
      });
      return merged;
    }
    //#endregion

    //#region editors
    /** Format an inherited value for display as a placeholder. */
    function showValue(value) {
      if (value === undefined || value === null) return undefined;
      if (Array.isArray(value)) return value.join(', ');
      if (typeof value === 'object') return JSON.stringify(value);
      return String(value);
    }

    /**
     * The api-key field, controlled. The panel owns the typed value: it stays in
     * a pending-secrets table until the one global Save writes it to the
     * credential store, so this editor holds only the status it can answer for
     * itself — configured/writable/source, the retry link, and the immediate
     * removal of a stored value. There is deliberately no save button of its
     * own: two save actions that persisted different halves of the same form
     * read as one form that half-works.
     */
    function CredentialEditor(props) {
      var ref = typeof props.reference === 'string' ? props.reference : '';
      var valid = /^[A-Za-z_][A-Za-z0-9_]*$/.test(ref);
      var value = typeof props.value === 'string' ? props.value : '';
      var statusState = useState(null);
      var status = statusState[0], setStatus = statusState[1];
      var busyState = useState(false);
      var busy = busyState[0], setBusy = busyState[1];
      var errorState = useState(null);
      var error = errorState[0], setError = errorState[1];
      var refreshState = useState(0);
      var refresh = refreshState[0], setRefresh = refreshState[1];
      // A successful global Save bumps this so every editor re-describes: the
      // credential the user just saved is exactly the one whose status line
      // must stop saying "not configured".
      var refreshToken = typeof props.refreshToken === 'number' ? props.refreshToken : 0;
      var generation = useRef(0);
      useEffect(function () {
        var current = ++generation.current;
        setStatus(null); setError(null); setBusy(false);
        if (valid) request(CREDENTIAL_ROUTE, { method: 'POST', body: { action: 'describe', ref: ref } }).then(function (result) {
          if (generation.current !== current) return;
          if (result.ok && isRecord(result.payload) && isRecord(result.payload.info)) setStatus(result.payload.info);
          else setError(credentialError(result.payload));
        }, function () { if (generation.current === current) setError('credential-operation-failed'); });
        return function () { generation.current += 1; };
      }, [ref, refresh, refreshToken]);
      function act(action) {
        if (!valid || busy) return;
        var current = generation.current;
        setBusy(true); setError(null);
        request(CREDENTIAL_ROUTE, { method: 'POST', body: { action: action, ref: ref } }).then(function (result) {
          if (generation.current !== current) return;
          setBusy(false);
          if (result.ok && isRecord(result.payload) && isRecord(result.payload.info)) setStatus(result.payload.info);
          else setError(credentialError(result.payload));
        }, function () {
          if (generation.current !== current) return;
          setBusy(false); setError('credential-operation-failed');
        });
      }
      return h('div', { className: 'ms-field ms-field-wide' },
        h('label', { className: 'ms-label' }, t('API key'),
          h('input', { className: 'ms-input', type: 'password', autoComplete: 'new-password',
            value: value, disabled: !valid || busy || (status !== null && status.writable === false),
            placeholder: t('Enter a new key'), 'aria-label': t('API key'),
            onChange: function (event) { if (typeof props.onChange === 'function') props.onChange(event.target.value); } })),
        h('div', { className: 'ms-inline' },
          h(Button, { variant: 'danger', disabled: !valid || busy || !status || !status.configured || status.writable === false,
            onClick: function () { act('unset'); } }, t('Remove credential')),
          error && valid ? h(Button, { onClick: function () { setRefresh(function (v) { return v + 1; }); } }, t('Retry status')) : null,
          h('span', { className: 'ms-note', role: 'status', 'aria-live': 'polite' },
            !valid ? t('Enter a valid credential reference first.') : busy ? t('Saving…') : status === null ? t(error ? 'Credential status unavailable' : 'Checking credential…')
              : t(status.configured ? 'Credential configured' : 'No credential configured'),
            status && status.source ? ' · ' + t('Source') + ': ' + status.source : '',
            status && status.writable === false ? ' · ' + t('Read only') : '')),
        h('span', { className: 'ms-note' }, t('The api key is written to the Harness credential store when Save is pressed; models.json keeps only the reference.'), ' ', t('Environment credentials can remain available after removing the stored value.')),
        error ? h('div', { className: 'ms-banner ms-banner-error', role: 'alert' }, t(error)) : null);
    }
    function credentialError(payload) {
      var code = isRecord(payload) ? payload.code : '';
      return ['invalid-credential-request', 'invalid-credential-value', 'credentials-unavailable'].indexOf(code) !== -1
        ? code : 'credential-operation-failed';
    }

    /** The host's own words for a refused model fetch, as its error code. */
    function upstreamError(payload) {
      var code = isRecord(payload) && typeof payload.code === 'string' ? payload.code : '';
      return Object.hasOwn(UPSTREAM_ERROR_KEYS, code) ? code : 'upstream-invalid-response';
    }

    // A fetch error renders as a localized sentence keyed by the host's code,
    // with the host's message as a small mono detail after it. The code is the
    // contract, so an unrecognized one still reads as a refusal this UI can
    // phrase.
    var UPSTREAM_ERROR_KEYS = {
      'invalid-upstream-request': true,
      'missing-upstream-base-url': true,
      'missing-credential': true,
      'upstream-unauthorized': true,
      'upstream-not-found': true,
      'upstream-http-error': true,
      'upstream-unreachable': true,
      'upstream-timeout': true,
      'upstream-invalid-response': true,
    };

    /**
     * The inline "fetch upstream models" picker inside one provider card.
     *
     * Self-contained on purpose: the panel's hooks are replayed positionally by
     * this repository's tests, so a feature that needs state of its own keeps it
     * here rather than widening the panel's hook list. Everything the fetch needs
     * arrives as props — the provider id for the pi-ai base-url fallback, the
     * section's own endpoint fields, and the api protocol the check reply already
     * resolved for this provider when the section leaves it on auto.
     */
    function UpstreamModelPicker(props) {
      var openState = useState(false);
      var open = openState[0];
      var setOpen = openState[1];
      var busyState = useState(false);
      var busy = busyState[0];
      var setBusy = busyState[1];
      var failureState = useState(null);
      var failure = failureState[0];
      var setFailure = failureState[1];
      var resultState = useState(null);
      var result = resultState[0];
      var setResult = resultState[1];
      var queryState = useState('');
      var query = queryState[0];
      var setQuery = queryState[1];
      var selectedState = useState(null);
      var selected = selectedState[0];
      var setSelected = selectedState[1];

      var existing = {};
      asArray(props.existing).forEach(function (id) {
        if (typeof id === 'string') existing[id] = true;
      });

      function select(ids) {
        var next = {};
        ids.forEach(function (id) { next[id] = true; });
        setSelected(next);
      }

      function load() {
        setOpen(true);
        setBusy(true);
        setFailure(null);
        request(UPSTREAM_MODELS_ROUTE, { method: 'POST', body: {
          provider: props.providerId,
          api: isRecord(props.section) && typeof props.section.api === 'string' && props.section.api !== ''
            ? props.section.api
            : (typeof props.apiFallback === 'string' && props.apiFallback !== '' ? props.apiFallback : undefined),
          baseURL: isRecord(props.section) && typeof props.section.baseURL === 'string' ? props.section.baseURL : undefined,
          apiKeyEnv: isRecord(props.section) && typeof props.section.apiKeyEnv === 'string' ? props.section.apiKeyEnv : undefined,
          // Only a plain string dictionary is forwarded: a malformed `headers`
          // value is already a compiler diagnostic on this provider, and sending
          // it would only turn that into a less readable fetch error here.
          headers: isRecord(props.section) && isRecord(props.section.headers) ? props.section.headers : undefined,
        } }).then(function (response) {
          setBusy(false);
          if (response.ok && isRecord(response.payload) && response.payload.ok === true && Array.isArray(response.payload.models)) {
            setResult({ models: response.payload.models, url: typeof response.payload.url === 'string' ? response.payload.url : '' });
            // Fetched ids start selected, minus the ones the draft already has.
            select(response.payload.models.filter(function (model) { return existing[model.id] !== true; }).map(function (model) { return model.id; }));
            return;
          }
          setFailure({ code: upstreamError(response.payload), detail: messageOf(response.payload, '') });
        }, function () {
          setBusy(false);
          setFailure({ code: 'upstream-unreachable', detail: '' });
        });
      }

      if (!open) {
        return h('div', { className: 'ms-inline' },
          h(Button, { onClick: load, disabled: busy === true }, t('Fetch upstream models')));
      }

      var models = result === null ? [] : result.models;
      var text = query.trim().toLowerCase();
      var rows = models.filter(function (model) {
        if (existing[model.id] === true) return true;
        if (text === '') return true;
        return (typeof model.id === 'string' && model.id.toLowerCase().includes(text))
          || (typeof model.name === 'string' && model.name.toLowerCase().includes(text));
      });
      var newIds = models.filter(function (model) { return existing[model.id] !== true; }).map(function (model) { return model.id; });
      var chosen = 0;
      models.forEach(function (model) {
        if (selected !== null && selected[model.id] === true && existing[model.id] !== true) chosen += 1;
      });

      return h('div', { className: 'ms-upstream' },
        h('div', { className: 'ms-upstream-head' },
          h(Button, { onClick: load, disabled: busy === true }, busy ? t('Fetching models…') : t('Refresh')),
          h('input', {
            className: 'ms-input', type: 'search', value: query,
            placeholder: t('Search models'), 'aria-label': t('Search models'),
            onChange: function (event) { setQuery(event.target.value); },
          }),
          h(Button, { onClick: function () { setOpen(false); } }, t('Close')),
          result !== null ? h('span', { className: 'ms-note' },
            result.url !== '' ? t('Fetched from ') + result.url + ' · ' : '',
            models.length + t(' models found')) : null),
        busy && result === null ? h('span', { className: 'ms-note', role: 'status' }, t('Fetching models…')) : null,
        failure !== null
          ? h('div', { className: 'ms-banner ms-banner-error', role: 'alert' },
              t(failure.code),
              failure.detail !== '' ? h('div', { className: 'ms-mono', style: { fontWeight: 400 } }, failure.detail) : null)
          : null,
        !busy && result !== null && models.length === 0
          ? h('span', { className: 'ms-note', role: 'status' }, t('No models came back from the upstream endpoint.'))
          : null,
        result !== null && rows.length === 0 && models.length > 0
          ? h('span', { className: 'ms-note', role: 'status' }, t('No models match this search.'))
          : null,
        result === null ? null : h('div', { className: 'ms-upstream-list' }, rows.map(function (model) {
          var added = existing[model.id] === true;
          return h('label', { key: model.id, className: 'ms-upstream-row' + (model.name ? ' has-name' : '') },
            h('input', {
              type: 'checkbox',
              checked: added || (selected !== null && selected[model.id] === true),
              disabled: added,
              title: added ? t('already added') : undefined,
              onChange: function (event) {
                if (selected === null) { select([model.id]); return; }
                var next = {};
                Object.keys(selected).forEach(function (id) { next[id] = selected[id]; });
                if (event.target.checked) next[model.id] = true;
                else delete next[model.id];
                setSelected(next);
              },
            }),
            h('span', { className: 'ms-mono', title: model.id }, model.id),
            typeof model.name === 'string' && model.name !== '' && model.name !== model.id
              ? h('span', { className: 'ms-upstream-name' }, model.name)
              : null,
            added ? h('span', { className: 'ms-upstream-added' }, t('already added')) : null);
        })),
        result === null ? null : h('div', { className: 'ms-upstream-foot' },
          h(Button, { onClick: function () { select(newIds); } }, t('Select all new')),
          h(Button, { onClick: function () { select([]); } }, t('Clear selection')),
          h('span', { className: 'ms-grow' }),
          h(Button, {
            variant: 'primary',
            disabled: chosen === 0,
            onClick: function () {
              var ids = models.filter(function (model) {
                return existing[model.id] !== true && selected !== null && selected[model.id] === true;
              }).map(function (model) { return model.id; });
              if (ids.length === 0) return;
              props.onAdd(ids);
              // Those ids are now in the draft, so they move from selectable to
              // marked-already; the list itself stays for a second look.
              ids.forEach(function (id) { existing[id] = true; });
              select([]);
            },
          }, t('Add selected') + ' (' + chosen + ')')));
    }

    /** The provider's own fields: identity, credential, protocol, endpoint. */
    function ProviderFields(props) {
      var section = isRecord(props.section) ? props.section : {};
      var idState = useState(props.providerId);
      var id = idState[0];
      var setId = idState[1];
      useEffect(function () { setId(props.providerId); }, [props.providerId]);

      var reserved = ['models', 'displayName', 'apiKeyEnv', 'api', 'baseURL', 'disabled'];
      var extras = {};
      Object.keys(section).forEach(function (key) {
        if (reserved.indexOf(key) === -1) extras[key] = section[key];
      });
      // `api` can only be left out where something else supplies it, and which of
      // those applies is the compiler's answer, not this panel's guess. It
      // reports it per provider in `apiSources` as `{ source, api }`:
      //
      // - `derived` — the installed provider implies a protocol;
      // - `inherited` — exactly one protocol arrives through a model's `inherit`;
      // - `missing` — nothing supplies one, so the file has to state it.
      //
      // Offering "auto" where it cannot resolve would be a control that always
      // errors, so it is offered only for the two cases the compiler names — and
      // the label carries the protocol it resolved to, because the value of
      // "auto" is exactly what it resolves to. An already-empty value shows a
      // disabled placeholder rather than displaying a protocol the file does not
      // contain.
      var source = isRecord(props.apiSource) ? props.apiSource.source : undefined;
      var resolved = isRecord(props.apiSource) && typeof props.apiSource.api === 'string' ? props.apiSource.api : null;
      var autoWorks = source === 'derived' || source === 'inherited';
      var protocolOptions = [];
      if (autoWorks) {
        protocolOptions.push({
          value: '',
          label: t('auto')
            + (resolved === null ? '' : ' — ' + resolved)
            + (source === 'derived' ? t(" from the installed provider") : t(" from the inherited models")),
        });
      } else if (section.api === undefined) {
        protocolOptions.push({ value: '', label: t("required — choose a protocol"), disabled: true });
      }
      var protocols = protocolOptions.concat(
        asArray(props.protocols).map(function (protocol) { return { value: protocol, label: protocol }; }),
      );

      return h('div', { className: 'ms-card-body' },
        h(Section, { title: 'Connection' },
        h('div', { className: 'ms-fields' },
          h('div', { className: 'ms-field' },
            h('span', { className: 'ms-label' }, t("id")),
            h('div', { className: 'ms-inline', style: { flexWrap: 'nowrap' } },
              h('input', {
                className: 'ms-input',
                value: id,
                'aria-label': t('id'),
                spellCheck: false,
                onChange: function (event) { setId(event.target.value); },
              }),
              // Only offered once the id actually differs, so it never sits there inert.
              id.trim() !== props.providerId && id.trim() !== ''
                ? h(Button, {
                  onClick: function () { props.rename(id.trim()); },
                  title: t("Rewrite the document key"),
                }, t("Rename"))
                : null)),
          h(Field, {
            label: t("display name"),
            value: section.displayName,
            placeholder: props.providerId,
            explicit: isSet(section, 'displayName'),
            resetLabel: t("↺ default"),
            onReset: function () { props.update(function (s) { delete s.displayName; return s; }); },
            onChange: function (value) { props.update(function (s) { return setField(s, 'displayName', value); }); },
          }),
          // The protocol and its endpoint belong together, and pairing them
          // lets the credential field span the full width below instead of
          // leaving a hole in the grid.
          h('div', { className: 'ms-field' },
            h('span', { className: 'ms-label' },
              t("api protocol"),
              !autoWorks && section.api === undefined
                ? h('span', { className: 'ms-label-note' }, t("required"))
                : null),
            h(Select, {
              value: section.api,
              title: t('api protocol'),
              options: protocols,
              style: { width: '100%' },
              onChange: function (value) { props.update(function (s) { return setField(s, 'api', value); }); },
            })),
          h(Field, {
            label: t("base url"),
            value: section.baseURL,
            placeholder: t("e.g. https://gateway.example/v1"),
            explicit: isSet(section, 'baseURL'),
            resetLabel: t("↺ default"),
            onReset: function () { props.update(function (s) { delete s.baseURL; return s; }); },
            onChange: function (value) { props.update(function (s) { return setField(s, 'baseURL', value); }); },
          }),
          ),
        h('div', { className: 'ms-note' }, autoWorks
            ? t("The api protocol may be left on auto: ") + (source === 'derived'
              ? t("pi-ai ships this provider") + (resolved === null ? '.' : t(", and it speaks ") + resolved + '.')
              : t("a model inherits one") + (resolved === null ? '.' : ', ' + resolved + '.'))
            : t("The api protocol is required here: pi-ai ships no provider by this name, and no model inherits one."))),
        h(Section, { title: 'Credentials' },
          h(Field, {
            label: t("credential reference"),
            value: section.apiKeyEnv,
            placeholder: t("e.g. GATEWAY_API_KEY"),
            explicit: isSet(section, 'apiKeyEnv'),
            wide: true,
            resetLabel: t("↺ default"),
            onReset: function () { props.update(function (s) { delete s.apiKeyEnv; return s; }); },
            onChange: function (value) { props.update(function (s) { return setField(s, 'apiKeyEnv', value); }); },
          }),
        h(CredentialEditor, {
          key: section.apiKeyEnv || '',
          reference: section.apiKeyEnv,
          value: isRecord(props.pendingKeys) ? props.pendingKeys[props.providerId] : undefined,
          onChange: function (value) { props.setPendingKey(props.providerId, value); },
          refreshToken: typeof props.credentialRefresh === 'number' ? props.credentialRefresh : 0,
        })),
        h(AdvancedJson, {
          label: t("Advanced provider fields"),
          value: extras,
          hint: t("Any remaining pi-ai profile field: compat, headers, timeouts, retryPolicy, modelOverrides, …"),
          onChange: function (next) {
            props.update(function (s) {
              Object.keys(extras).forEach(function (key) { delete s[key]; });
              Object.keys(next).forEach(function (key) { s[key] = next[key]; });
              return s;
            });
          },
        }));
    }

    /** One model's fields, with inherited values shown as placeholders. */
    function ModelFields(props) {
      // A malformed entry stays in the document for repair, so every read below
      // asks for the shape it needs instead of trusting what it was handed.
      var entry = isRecord(props.entry) ? props.entry : {};
      var effective = isRecord(props.effective) ? props.effective : {};
      var idState = useState(props.modelId);
      var id = idState[0];
      var setId = idState[1];
      useEffect(function () { setId(props.modelId); }, [props.modelId]);

      var reserved = ['name', 'contextWindow', 'maxTokens', 'input', 'reasoningEfforts', 'disabled', 'inherit', 'aliasOf', 'samplingParams', 'compaction', 'inheritCompat', 'systemPrompt', 'compat'];
      var extras = {};
      Object.keys(entry).forEach(function (key) {
        if (reserved.indexOf(key) === -1) extras[key] = entry[key];
      });

      // Modalities: the checkboxes show what the model *effectively* has, which
      // may come from inheritance. Touching one materializes that set as an
      // override; ↺ returns the entry to inheriting.
      var inheritedInput = Array.isArray(effective.input) ? effective.input : null;
      var explicitInput = Array.isArray(entry.input) ? entry.input : null;
      var shownInput = explicitInput === null ? (inheritedInput === null ? ['text'] : inheritedInput) : explicitInput;
      function toggleInput(modality, on) {
        props.update(function (next) {
          var current = (Array.isArray(next.input) ? next.input : shownInput).slice();
          var at = current.indexOf(modality);
          if (on && at === -1) current.push(modality);
          if (!on && at !== -1) current.splice(at, 1);
          next.input = current.length > 0 ? current : ['text'];
          return next;
        });
      }

      // `reasoningEfforts: false` is a value, not an absent field: the entry is
      // saying this model has no effort levels at all, which is a different
      // statement from leaving the field out to inherit them. The rows cannot
      // express it — no rows is exactly how "inherit" looks — so it is carried as
      // its own case and gets its own control below.
      /**
       * Mid-conversation capabilities decide whether pi-ai lets the harness
       * restate the system prompt or change the tool list inside a transcript.
       * `entry.inheritCompat` names the pi-ai model to read them from; the
       * resolved block is what the route ends up carrying, and it is shown so a
       * user can see the effect of a reference without recompiling by hand.
       */
      var declaredCompat = isRecord(entry.compat) ? entry.compat : null;
      var effectiveCompat = isRecord(effective.compat) ? effective.compat : null;
      var inheritCompat = entry.inheritCompat;
      // What pi-ai will actually report for this route, spelled the way the
      // capability flags map onto the two update modes.
      var promptMode = effectiveCompat !== null && effectiveCompat.supportsMidConvoSystemMessages === true;
      var toolMode = effectiveCompat !== null
        && (effectiveCompat.supportsMidConvoToolChanges === true || effectiveCompat.supportsMidConvoToolAdditions === true
          || effectiveCompat.supportsAdditionalTools === true || effectiveCompat.supportsToolSearch === true);
      /** The switch: off writes `false`, on drops the field back to automatic. */
      function setInheritCompatFlag(on) {
        props.update(function (next) {
          if (on) delete next.inheritCompat;
          else next.inheritCompat = false;
          return next;
        });
      }

      var declaredEfforts = entry.reasoningEfforts;
      var explicitEfforts = isRecord(declaredEfforts) ? declaredEfforts : null;
      var declaredFalse = declaredEfforts === false;
      var inheritedEfforts = isRecord(effective.reasoningEfforts) ? effective.reasoningEfforts : null;
      var inheritedFalse = effective.reasoningEfforts === false;
      var shownEfforts = explicitEfforts === null ? inheritedEfforts : explicitEfforts;
      var effortRows = shownEfforts === null ? [] : Object.keys(shownEfforts).map(function (level) {
        return { level: level, wire: shownEfforts[level] };
      });

      // The inheritance picker, split so each select is short. The provider is
      // local browsing state seeded from the entry, so opening one provider's
      // models does not rewrite the document by itself.
      var catalogProviders = asArray(props.catalogProviders);
      var inheritValue = typeof entry.inherit === 'string' ? entry.inherit : '';
      var slash = inheritValue.indexOf('/');
      var declaredProvider = slash > 0 ? inheritValue.slice(0, slash) : '';
      var declaredModel = slash > 0 ? inheritValue.slice(slash + 1) : '';
      var providerState = useState(declaredProvider);
      var inheritProvider = providerState[0];
      var setInheritProvider = providerState[1];
      useEffect(function () {
        if (declaredProvider !== '') setInheritProvider(declaredProvider);
      }, [declaredProvider]);
      var inheritModel = declaredProvider === inheritProvider ? declaredModel : '';

      var providerOptions = [{ value: '', label: t("no inheritance") }].concat(
        catalogProviders.map(function (provider) {
          return { value: provider.id, label: provider.id + ' (' + asArray(provider.models).length + ')' };
        }),
      );
      var selectedProvider = catalogProviders.filter(function (provider) { return provider.id === inheritProvider; })[0];
      var modelOptions = selectedProvider === undefined
        ? [{ value: '', label: inheritProvider === '' ? t("choose a provider first") : t("no models") }]
        : [{ value: '', label: t("none — declare this model itself") }].concat(
          asArray(selectedProvider.models).map(function (model) { return { value: model.id, label: model.id }; }),
        );
      function setEfforts(rows) {
        props.update(function (next) {
          if (rows.length === 0) { delete next.reasoningEfforts; return next; }
          var value = {};
          rows.forEach(function (row) {
            if (row.level.trim() === '') return;
            value[row.level.trim()] = row.wire === '' ? null : row.wire;
          });
          next.reasoningEfforts = value;
          return next;
        });
      }
      function reset(field) {
        props.update(function (next) { delete next[field]; return next; });
      }

      return h('div', { className: 'ms-card-body' },
        h('div', { className: 'ms-note' },
          t("Leave a field empty to inherit it; the grey text is the value this model resolves to now.")),
        h(Section, { title: 'Basic settings' },
        h('div', { className: 'ms-fields ms-fields-basic' },
          h('div', { className: 'ms-field' },
            h('span', { className: 'ms-label' }, t("id")),
            h('div', { className: 'ms-inline', style: { flexWrap: 'nowrap' } },
              h('input', {
                className: 'ms-input',
                value: id,
                'aria-label': t('id'),
                spellCheck: false,
                onChange: function (event) { setId(event.target.value); },
              }),
              id.trim() !== props.modelId && id.trim() !== ''
                ? h(Button, {
                  onClick: function () { props.rename(id.trim()); },
                  title: t("Rewrite the document key; this is the id sent upstream"),
                }, t("Rename"))
                : null)),
          h(Field, {
            label: t("name"),
            value: entry.name,
            placeholder: showValue(effective.name) || t("shown in the picker"),
            explicit: isSet(entry, 'name'),
            onReset: function () { reset('name'); },
            onChange: function (value) { props.update(function (next) { return setField(next, 'name', value); }); },
          }),
          h(Field, {
            label: t("context window"),
            value: entry.contextWindow,
            placeholder: showValue(effective.contextWindow) || t("e.g. 200000"),
            explicit: isSet(entry, 'contextWindow'),
            onReset: function () { reset('contextWindow'); },
            onChange: function (value) {
              props.update(function (next) {
                return setField(next, 'contextWindow', value === '' ? undefined : Number(value));
              });
            },
          }),
          h(Field, {
            label: t("max output tokens"),
            value: entry.maxTokens,
            placeholder: showValue(effective.maxTokens) || t("e.g. 8192"),
            explicit: isSet(entry, 'maxTokens'),
            onReset: function () { reset('maxTokens'); },
            onChange: function (value) {
              props.update(function (next) { return setField(next, 'maxTokens', value === '' ? undefined : Number(value)); });
            },
          })),
        ),
        h(Section, { title: 'Model source' },
        // Inheritance reads as provider × model, not one list of every catalog
        // model — flat, that is over a thousand entries and unusable. The
        // provider selects whose models are offered; the model is the choice.
        h('div', { className: 'ms-field ms-field-wide' },
          h('span', { className: 'ms-label' }, t("inherit from")),
          h('div', { className: 'ms-inline' },
            h(Select, {
              style: { flex: '1 1 120px', minWidth: 0 },
              value: inheritProvider,
              title: t('inherit from'),
              options: providerOptions,
              onChange: function (value) {
                // Browsing another provider is navigation, not an edit: the
                // entry keeps whatever it inherited until a model is chosen.
                setInheritProvider(value);
              },
            }),
            h(Select, {
              style: { flex: '1 1 140px', minWidth: 0 },
              value: inheritModel,
              options: modelOptions,
              disabled: inheritProvider === '',
              title: inheritProvider === ''
                ? t("Choose a provider to see its models")
                : t("The catalog model this route takes its metadata from"),
              onChange: function (value) {
                if (value === '') {
                  props.update(function (next) { delete next.inherit; return next; });
                  return;
                }
                props.update(function (next) {
                  next.inherit = inheritProvider + '/' + value;
                  delete next.aliasOf;
                  return next;
                });
              },
            }))),
        // An alias is the other way to compose an entry, so it is its own field
        // rather than a third select crowding the same row.
        h('div', { className: 'ms-field' },
          h('span', { className: 'ms-label' }, t("or alias a sibling")),
          h(Select, {
            value: entry.aliasOf === undefined ? '' : entry.aliasOf,
            options: [{ value: '', label: t("not an alias") }].concat(asArray(props.siblings).map(function (sibling) {
              return { value: sibling, label: sibling };
            })),
            title: t("Compose another model of this provider"),
            onChange: function (value) {
              props.update(function (next) {
                if (value === '') delete next.aliasOf;
                else { next.aliasOf = value; delete next.inherit; }
                return next;
              });
            },
          })),
        ),
        h(Section, { title: 'Capabilities' },
        h('div', { className: 'ms-field' },
          h('span', { className: 'ms-label' },
            t("modalities"),
            explicitInput !== null
              ? h('button', {
                type: 'button',
                className: 'ms-reset',
                title: t("Stop overriding and inherit again"),
                onClick: function (event) { event.stopPropagation(); reset('input'); },
              }, t("↺ inherited"))
              : (inheritedInput !== null ? h('span', { className: 'ms-note' }, t("inherited")) : null)),
          h('div', { className: 'ms-inline' },
            h(Check, { label: t("text"), checked: shownInput.indexOf('text') !== -1, onChange: function (on) { toggleInput('text', on); } }),
            h(Check, { label: t("image"), checked: shownInput.indexOf('image') !== -1, onChange: function (on) { toggleInput('image', on); } }))),
        h('div', { className: 'ms-field ms-field-wide' },
          h('span', { className: 'ms-label' },
            t("reasoning efforts"),
            // `isSet` rather than `explicitEfforts !== null`: declaring `false` is
            // also an override, and it is the one a user most often wants to undo.
            isSet(entry, 'reasoningEfforts')
              ? h('button', {
                type: 'button',
                className: 'ms-reset',
                title: t("Stop overriding and inherit again"),
                onClick: function (event) { event.stopPropagation(); reset('reasoningEfforts'); },
              }, t("↺ inherited"))
              : (inheritedEfforts !== null || inheritedFalse ? h('span', { className: 'ms-note' }, t("inherited")) : null)),
          effortRows.length === 0
            ? h('span', { className: 'ms-note' }, declaredFalse
              ? t("Not a reasoning model — this entry says so itself.")
              : (inheritedFalse
                ? t("Not a reasoning model — inherited from its source.")
                : t("None. An inheriting model takes them from its source.")))
            : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5 } },
              effortRows.map(function (row, index) {
                return h('div', { className: 'ms-effort-row', key: String(index) },
                  h('input', {
                    className: 'ms-input',
                    value: row.level,
                    spellCheck: false,
                    placeholder: t("level"), 'aria-label': t('level'),
                    readOnly: explicitEfforts === null,
                    onChange: function (event) {
                      var rows = effortRows.slice();
                      rows[index] = { level: event.target.value, wire: row.wire };
                      setEfforts(rows);
                    },
                  }),
                  h('span', { className: 'ms-arrow' }, '→'),
                  h('input', {
                    className: 'ms-input',
                    value: row.wire === null || row.wire === undefined ? '' : row.wire,
                    spellCheck: false,
                    placeholder: t("(send nothing)"), 'aria-label': t('(send nothing)'),
                    readOnly: explicitEfforts === null,
                    onChange: function (event) {
                      var rows = effortRows.slice();
                      rows[index] = { level: row.level, wire: event.target.value };
                      setEfforts(rows);
                    },
                  }),
                  explicitEfforts === null
                    ? h('span')
                    : h(Button, {
                      variant: 'danger',
                      icon: true,
              title: t("Remove this level"),
                      onClick: function () {
                        var rows = effortRows.slice();
                        rows.splice(index, 1);
                        setEfforts(rows);
                      },
                    }, h(Icon, { name: 'trash' })));
              }),
              h('div', null, h(Button, {
                onClick: function () { setEfforts(effortRows.concat([{ level: 'high', wire: 'high' }])); },
              }, t("+ Add level")))),
          // The way back to `false`, and the only control that can write it: rows
          // can add a level or drop one, and dropping the last one means inheriting
          // again. Checking this writes the value the compiler accepts for a model
          // that has none; unchecking drops the field, which is the ↺ above.
          h('div', null, h(Check, {
            label: t("not a reasoning model"),
            title: t("Write reasoningEfforts: false — this entry declares the model has no effort levels to map"),
            checked: declaredFalse,
            onChange: function (on) {
              props.update(function (next) {
                if (on) next.reasoningEfforts = false;
                else delete next.reasoningEfforts;
                return next;
              });
            },
          }))),
        ),
        h(Section, { title: 'Appended system prompt' },
        h('div', { className: 'ms-field ms-field-wide' },
          h('label', { className: 'ms-label' },
            h('textarea', { className: 'ms-textarea ms-prompt',
              value: typeof entry.systemPrompt === 'string' ? entry.systemPrompt : '',
              placeholder: showValue(effective.systemPrompt) || t('Optional instructions appended for this model'),
              'aria-label': t('Appended system prompt'),
              onChange: function (event) {
                var value = event.target.value;
                props.update(function (next) { next.systemPrompt = value; return next; });
              } })),
          h('span', { className: 'ms-note' }, t('Appended after the session system prompt. An empty override clears the inherited prompt; reset inherits from an alias.')),
          Object.hasOwn(entry, 'systemPrompt') ? h(Button, { onClick: function () { reset('systemPrompt'); } }, t('↺ inherited')) : null),
        ),
        h(Section, { title: 'Advanced settings' },
        // Whether this route picks up the mid-conversation capabilities pi-ai's
        // own catalog records for the model it sends. Automatic, because the
        // document already named that model; the switch is here for a gateway
        // that does not really implement what the catalog claims, and the text
        // field is for a route that proxies a different model than the name says.
        h('div', { className: 'ms-capabilities' },
          h('span', { className: 'ms-label' },
            t("mid-conversation capabilities"),
            isSet(entry, 'compat')
              ? h('button', {
                type: 'button',
                className: 'ms-reset',
                title: t("Stop overriding individual capability switches"),
                onClick: function (event) { event.stopPropagation(); reset('compat'); },
              }, t("↺ inherited"))
              : null),
          h('div', { className: 'ms-capability-options' },
            h(Check, {
              label: t("inherit from pi-ai’s catalog"),
              title: t("Read the system-prompt and tool-list switches from the pi-ai model this entry sends. Unchecking writes inheritCompat: false."),
              checked: inheritCompat !== false,
              onChange: function (on) { setInheritCompatFlag(on); },
            }),
            inheritCompat === false ? h(AdvancedJson, {
              inline: true,
              label: t('Custom capabilities (compat)'),
              value: declaredCompat || {},
              hint: t('Set the capability flags accepted by this model. Empty leaves its system prompt and tool list fixed.'),
              onChange: function (value) {
                props.update(function (next) {
                  if (Object.keys(value).length === 0) delete next.compat; else next.compat = value;
                  return next;
                });
              },
            }) : null),
        h('div', { className: 'ms-note' },
          inheritCompat === false
            ? t("Capabilities are defined by the JSON above.")
            : t("pi-ai’s installed catalog is what records this. ")
              + (promptMode ? t("This route can update its system prompt in-history") : t("This route cannot update its system prompt mid-conversation"))
              + '; '
              + (toolMode ? t("tools may be added or removed between steps.") : t("its tool list is fixed for the conversation."))
             )),
        h(AdvancedJson, {
          label: t("Request body fields (samplingParams)"),
          // A `samplingParams` that is not an object is a diagnostic the compiler
          // already reports, so the editor opens empty for the user to repair
          // rather than refusing to render the entry.
          value: isRecord(entry.samplingParams) ? entry.samplingParams : {},
          hint: t("Extra fields written into the request body for this model, spelled as the provider expects them — e.g. service_tier. Applied by the plugin at request time."),
          onChange: function (next) {
            props.update(function (entryDraft) {
              if (Object.keys(next).length === 0) delete entryDraft.samplingParams;
              else entryDraft.samplingParams = next;
              return entryDraft;
            });
          },
        }),
        h(CompactionFields, {
          value: entry.compaction,
          onChange: function (next) {
            props.update(function (entryDraft) {
              if (Object.keys(next).length === 0) delete entryDraft.compaction;
              else entryDraft.compaction = next;
              return entryDraft;
            });
          },
        }),
        h(AdvancedJson, {
          label: t("Advanced model fields"),
          value: extras,
          hint: t("Anything else the pi-ai model profile accepts."),
          onChange: function (next) {
            props.update(function (entryDraft) {
              Object.keys(extras).forEach(function (key) { delete entryDraft[key]; });
              Object.keys(next).forEach(function (key) { entryDraft[key] = next[key]; });
              return entryDraft;
            });
          },
        }),
        ),
        h('div', null, h(Button, {
          variant: 'danger',
          onClick: props.onRemove,
        }, t("Delete model"))));
    }
    //#endregion

    //#region panel
    /**
     * The Models-page panel. Owns the whole editor: it loads the document and
     * the installed catalog, stages edits in a local draft, validates the draft
     * against the host compiler while typing, and commits one fenced save.
     */
    function ModelSplitPanel() {
      var openState = useState(false);
      var open = openState[0];
      var setOpen = openState[1];
      /**
       * How much to show. The panel's job is editing, not reporting, so the
       * default is `error`: the file path, the compiler's clean verdict, and
       * its route list are all available, but none of them should be in the
       * way on every visit. `verbose` brings them back.
       */
      var levelState = useState('error');
      var level = levelState[0];
      var setLevel = levelState[1];
      var phaseState = useState('loading');
      var phase = phaseState[0];
      var setPhase = phaseState[1];
      var fatalState = useState(null);
      var fatal = fatalState[0];
      var setFatal = fatalState[1];
      var snapshotState = useState(null);
      var snapshot = snapshotState[0];
      var setSnapshot = snapshotState[1];
      var draftState = useState(null);
      var draft = draftState[0];
      var setDraft = draftState[1];
      var catalogState = useState(null);
      var catalog = catalogState[0];
      var setCatalog = catalogState[1];
      var checkState = useState(null);
      var check = checkState[0];
      var setCheck = checkState[1];
      var messageState = useState(null);
      var message = messageState[0];
      var setMessage = messageState[1];
      var conflictState = useState(null);
      var conflict = conflictState[0];
      var setConflict = conflictState[1];
      var busyState = useState(false);
      var busy = busyState[0];
      var setBusy = busyState[1];
      var openProvidersState = useState({});
      var openProviders = openProvidersState[0];
      var setOpenProviders = openProvidersState[1];
      var openModelsState = useState({});
      var openModels = openModelsState[0];
      var setOpenModels = openModelsState[1];
      var newProviderState = useState('');
      var newProvider = newProviderState[0];
      var setNewProvider = newProviderState[1];
      var newModelState = useState({});
      var newModel = newModelState[0];
      var setNewModel = newModelState[1];
      var searchState = useState('');
      var search = searchState[0];
      var setSearch = searchState[1];
      // Typed api keys, keyed by provider id. Kept out of the draft on purpose:
      // a secret belongs in the credential store, never in the document the
      // draft is a copy of — and never in a validate or save payload, which are
      // both just the draft serialized. Only the final credential writes carry
      // the values, and they are posted by `save` itself.
      var pendingKeysState = useState({});
      var pendingKeys = pendingKeysState[0];
      var setPendingKeys = pendingKeysState[1];
      // Bumped after the credential writes of a save succeed, so every
      // credential editor re-describes its reference.
      var credentialRefreshState = useState(0);
      var credentialRefresh = credentialRefreshState[0];
      var setCredentialRefresh = credentialRefreshState[1];

      /**
       * Adopt a snapshot from the host.
       *
       * `force` replaces the draft outright — right for a load or an explicit
       * reload, where the draft has no standing. It is wrong for a save
       * response: the controls stay enabled while a save is in flight, so a
       * field edited in that window used to be silently reverted when the
       * response landed. `submitted` is the exact draft that was sent; the
       * response replaces the draft only when the user has not typed since.
       */
      function adopt(payload, force, submitted) {
        setSnapshot(payload);
        setDraft(function (current) {
          if (current === null) return clone(payload.document);
          if (force === true) {
            // A save's own response: keep anything typed after it was sent.
            if (submitted !== undefined && !sameDocument(current, submitted)) return current;
            return clone(payload.document);
          }
          return current;
        });
      }

      /** Whether two drafts are the same document, by value. */
      function sameDocument(left, right) {
        try {
          return JSON.stringify(left) === JSON.stringify(right);
        } catch (error) {
          // A cyclic or otherwise unserializable draft is not something a save
          // can have produced, so treat it as changed and keep the user's copy.
          return false;
        }
      }

      useEffect(function () {
        var live = true;
        Promise.all([request(DESCRIBE_ROUTE), request(CATALOG_ROUTE)]).then(function (results) {
          if (!live) return;
          var described = results[0];
          var catalogued = results[1];
          if (!described.ok) {
            setPhase('fatal');
            setFatal(messageOf(described.payload, t("the host did not describe the models document")));
            return;
          }
          // One place where the catalog reply becomes panel state: everything it
          // feeds — the inherit picker, the placeholder resolution — then reads a
          // shape it can walk.
          setCatalog(catalogued.ok
            ? normalizeCatalog(catalogued.payload)
            : { protocols: ['openai-completions', 'openai-responses', 'anthropic-messages'], providers: [] });
          adopt(described.payload.snapshot, true);
          setPhase('ready');
        }, function (error) {
          if (!live) return;
          setPhase('fatal');
          setFatal(String(error && error.message ? error.message : error));
        });
        return function () { live = false; };
      }, []);

      // Dirty includes the pending keys: they are unsaved state exactly like a
      // draft edit, and leaving this page with one typed must warn the same way.
      var keysPending = Object.keys(pendingKeys).some(function (id) { return typeof pendingKeys[id] === 'string' && pendingKeys[id] !== ''; });
      var dirty = dirtyOf(snapshot, draft) || keysPending;
      var draftKey = draft === null ? '' : JSON.stringify(draft);

      useEffect(function () {
        if (!dirty) return undefined;
        function warnBeforeUnload(event) {
          event.preventDefault();
          event.returnValue = '';
        }
        window.addEventListener('beforeunload', warnBeforeUnload);
        return function () { window.removeEventListener('beforeunload', warnBeforeUnload); };
      }, [dirty]);

      // Validate the staged draft against the host compiler while it changes.
      useEffect(function () {
        if (draft === null || phase !== 'ready') return undefined;
        var live = true;
        var timer = setTimeout(function () {
          request(VALIDATE_ROUTE, { method: 'POST', body: { document: draft } }).then(function (result) {
            if (!live) return;
            setCheck(result.payload);
          }, function () {});
        }, 350);
        return function () { live = false; clearTimeout(timer); };
      }, [draftKey, phase]);

      var diagnostics = useMemo(function () {
        if (!isRecord(check)) return [];
        if (check.ok === false) return [{ severity: 'error', path: check.path, message: check.message }];
        return asArray(check.diagnostics);
      }, [check]);
      var errorCount = diagnostics.filter(function (entry) { return entry.severity === 'error'; }).length;

      // The catalog as an index, so an `inherit` in the draft resolves without
      // walking the whole dataset per field.
      var catalogIndex = useMemo(function () { return indexCatalog(catalog === null ? {} : catalog); }, [catalog]);
      // The compiler's answer for this draft, as far as the browser can reach it.
      // Recomputed on every draft change, which is exactly when the placeholders
      // built from the saved snapshot stop being true.
      var draftAnswer = useMemo(function () { return draftEffective(draft, catalogIndex); }, [draftKey, catalogIndex]);

      /**
       * What to show for one model: the answer given for this draft first, the
       * saved snapshot behind it.
       *
       * The describe reply is the only route that carries per-model metadata, and
       * it answers for the file on disk — a placeholder taken from it alone
       * describes the saved document, which is stale from the first keystroke.
       * The validate reply answers for the draft, but what it carries is the
       * diagnostics, the routes, `apiSources`, and `outbound`; the per-model map
       * is not among them, so a host that starts sending one is preferred here
       * and the fields this browser can resolve by itself (see `draftEffective`)
       * cover the rest.
       */
      function effectiveOf(key) {
        var saved = isRecord(snapshot.effective) ? snapshot.effective[key] : undefined;
        var reported = isRecord(check) && isRecord(check.effective) ? check.effective[key] : undefined;
        var effective = effectiveFor(saved, reported, draftAnswer[key]);
        if (isRecord(check) && check.ok === true && isRecord(check.prompts)) {
          effective.systemPrompt = typeof check.prompts[key] === 'string' ? check.prompts[key] : '';
        }
        return effective;
      }

      /**
       * What a save actually did, in the words the header chip already uses.
       *
       * A save answers as soon as the file is written; the settings push that
       * follows settles on the host's own clock and the adapter can still refuse
       * it afterwards. Reporting the live routes as matching on the strength of
       * that 200 would be a claim the host has not made, so the message carries
       * the `applied` state instead — `applied` is the only one that means live,
       * `rejected` says the routes are unchanged, and anything still unsettled
       * says so rather than inventing a verdict.
       */
      function saveOutcome(applied) {
        var state = isRecord(applied) ? applied.state : undefined;
        var detail = isRecord(applied) && typeof applied.message === 'string' ? applied.message : null;
        if (state === 'applied') return { kind: 'ok', text: "Saved — the live routes match this document." };
        if (state === 'partial') {
          // Success, with the caveat the host named. Saying "matches this
          // document" here would be the one claim this state exists to deny.
          var partialDetail = detail ?? "some providers on the settings entry are not in this document and were left untouched.";
          return { kind: 'ok', text: "Saved and applied — " + partialDetail, prefix: "Saved and applied — ", detail: partialDetail };
        }
        if (state === 'rejected') {
          return { kind: 'error', text: "Saved, but the adapter rejected the compiled routes — the live routes are unchanged." };
        }
        if (state === 'invalid') {
          // The document itself is unusable, so nothing was pushed. Reporting
          // success here is the one thing that cannot be said.
          return { kind: 'error', text: "Saved to disk, but the document is unusable — the live routes are unchanged." };
        }
        // `diverged` and `absent` explain themselves, and the header chip and
        // banner repeat that state beside this line.
        if (detail !== null) return { kind: 'ok', text: "Saved — " + detail, prefix: "Saved — ", detail: detail };
        return { kind: 'ok', text: "Saved — the routes are still being applied." };
      }

      /**
       * Read the applied state back after a save, retrying while the push has not
       * settled.
       *
       * The save reply is read too early to carry a verdict: it is written before
       * the settings push resolves, so it says `pending`, and a refusal arrives
       * after that. Bounded, because a settings section that never appears is a
       * state the header already reports — waiting on it indefinitely is not a fix
       * for it, and the panel is not the only surface that has to stay usable.
       */
      function settleApplied(attempts) {
        return request(DESCRIBE_ROUTE).then(function (result) {
          if (!result.ok || !isRecord(result.payload) || !isRecord(result.payload.snapshot)) return null;
          var latest = result.payload.snapshot;
          // Only the snapshot: the draft is the user's, and a re-read must never
          // rewrite what they have typed since saving.
          setSnapshot(latest);
          var applied = isRecord(latest.applied) ? latest.applied : {};
          if ((applied.state === 'pending' || applied.state === 'waiting') && attempts > 1) {
            return new Promise(function (resolve) { setTimeout(resolve, APPLIED_DELAY_MS); })
              .then(function () { return settleApplied(attempts - 1); });
          }
          return applied;
        }, function () { return null; });
      }

      /**
       * The panel's one save. Two halves, in the order that cannot leave the
       * document naming a credential the store does not hold: the pending api
       * keys are written first, and the document only afterwards. A failed
       * credential write stops the whole save — the file must not gain a
       * reference whose value was never stored — and a revision conflict on the
       * document half leaves the conflict flow exactly as it was, because the
       * keys are already in the store and re-saving resolves it.
       *
       * The secret values travel only in these credential requests: never into
       * the draft, a validate or save payload, a URL, or an error message.
       */
      function save(overrideRevision) {
        if (draft === null) return;
        // Captured now, so the response can tell whether the user typed while it
        // was in flight. The controls are not disabled during a save, so they can.
        var submitted = clone(draft);
        // Whether the *document* changed, as opposed to the pending keys: the
        // save route is skipped when it did not, because there is nothing to
        // fence or re-apply.
        var documentDirty = dirtyOf(snapshot, draft);
        setBusy(true);
        setMessage(null);
        setConflict(null);
        writePendingKeys(submitted).then(function (outcome) {
          if (outcome.failed !== null) {
            // Stop before the document: a reference without its value would
            // break the provider on the next request.
            setBusy(false);
            setMessage({ kind: 'error', text: t('Save could not write one of the credentials; the document was not saved.'), detail: outcome.failed });
            return;
          }
          var wrote = outcome.wrote;
          // The keys are in the store now, whatever happens to the document
          // below: they stop being pending here, so Discard can never claim to
          // drop a key that is in fact stored. A staged key whose provider is
          // gone (an external reload replaced the draft) has nowhere to be
          // written, so it is dropped too rather than wedging the panel dirty.
          if (wrote || keysPending) clearPendingKeys();
          if (!documentDirty) {
            // Only keys were pending. The document is untouched, so the save
            // route is skipped — there is nothing to fence or re-apply.
            setBusy(false);
            if (wrote) setMessage({ kind: 'ok', text: 'Credential saved.' });
            return;
          }
          saveDocument(submitted, overrideRevision);
        });
      }

      /** POST one credential at a time, sequentially, never logging the value. */
      function writePendingKeys(submitted) {
        var ids = Object.keys(pendingKeys).filter(function (providerId) {
          if (typeof pendingKeys[providerId] !== 'string' || pendingKeys[providerId] === '') return false;
          // The provider must still exist and name a valid reference: a key typed
          // against a provider since deleted, or whose reference was cleared, is
          // not something the store can file.
          var section = isRecord(submitted.providers) ? submitted.providers[providerId] : undefined;
          return isRecord(section) && typeof section.apiKeyEnv === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(section.apiKeyEnv);
        });
        var wrote = false;
        var index = 0;
        function step() {
          if (index === ids.length) return Promise.resolve({ failed: null, wrote: wrote });
          var providerId = ids[index];
          index += 1;
          wrote = true;
          return request(CREDENTIAL_ROUTE, { method: 'POST', body: {
            action: 'set', ref: submitted.providers[providerId].apiKeyEnv, value: pendingKeys[providerId],
          } }).then(function (result) {
            if (!result.ok) return { failed: messageOf(result.payload, credentialError(result.payload)), wrote: wrote };
            return step();
          }, function (error) {
            return { failed: String(error && error.message ? error.message : error), wrote: wrote };
          });
        }
        return step();
      }

      /** The document half of a save, after the keys are in the store. */
      function saveDocument(submitted, overrideRevision) {
        request(SAVE_ROUTE, {
          method: 'POST',
          body: { revision: overrideRevision === undefined ? snapshot.revision : overrideRevision, document: submitted },
        }).then(function (result) {
          setBusy(false);
          var saved = isRecord(result.payload) && isRecord(result.payload.snapshot) ? result.payload.snapshot : null;
          if (result.ok && saved !== null) {
            adopt(saved, true, submitted);
            setCheck(null);
            settleApplied(APPLIED_ATTEMPTS).then(function (applied) {
              setMessage(saveOutcome(applied));
            });
            return;
          }
          var conflictSnapshot = isRecord(result.payload) ? result.payload.snapshot : undefined;
          if (result.status === 409 && isRecord(conflictSnapshot)) {
            setConflict(conflictSnapshot);
            return;
          }
          setMessage({ kind: 'error', text: messageOf(result.payload, 'save failed') });
        }, function (error) {
          setBusy(false);
          setMessage({ kind: 'error', text: String(error && error.message ? error.message : error) });
        });
      }

      /** Empty the pending-key table and tell the credential editors to re-describe. */
      function clearPendingKeys() {
        setPendingKeys({});
        setCredentialRefresh(function (value) { return value + 1; });
      }

      function reload() {
        setBusy(true);
        request(RELOAD_ROUTE, { method: 'POST', body: {} }).then(function (result) {
          setBusy(false);
          var reloaded = isRecord(result.payload) && isRecord(result.payload.snapshot) ? result.payload.snapshot : null;
          if (!result.ok || reloaded === null) {
            setMessage({ kind: 'error', text: messageOf(result.payload, 'reload failed') });
            return;
          }
          adopt(reloaded, true);
          setCheck(null);
          setConflict(null);
          setMessage({ kind: 'ok', text: "Re-read from disk." });
        }, function (error) {
          setBusy(false);
          setMessage({ kind: 'error', text: String(error && error.message ? error.message : error) });
        });
      }

      function updateDraft(next) {
        setDraft(next);
        setCheck(null);
        setMessage(null);
      }

      function toggle(map, setMap, key) {
        setMap(function (current) {
          var next = {};
          Object.keys(current).forEach(function (id) { next[id] = current[id]; });
          next[key] = current[key] === true ? false : true;
          return next;
        });
      }

      /** Stage one provider's typed api key; an empty string unstages it. */
      function setPendingKey(providerId, value) {
        setPendingKeys(function (current) {
          var next = {};
          Object.keys(current).forEach(function (id) { next[id] = current[id]; });
          next[providerId] = value;
          return next;
        });
      }

      /**
       * Carry a staged key across a provider rename.
       *
       * Pending keys are filed by provider id, so a rename that only rewrites the
       * document key would strand the value under an id that no longer exists: the
       * panel would stay dirty forever and Save would have nothing to write it to.
       */
      function movePendingKey(from, to) {
        if (from === to) return;
        setPendingKeys(function (current) {
          if (!Object.hasOwn(current, from)) return current;
          var next = {};
          Object.keys(current).forEach(function (id) {
            if (id !== from) next[id] = current[id];
          });
          next[to] = current[from];
          return next;
        });
      }

      /** Drop a staged key whose provider was deleted; there is nothing left to store it against. */
      function dropPendingKey(providerId) {
        setPendingKeys(function (current) {
          if (!Object.hasOwn(current, providerId)) return current;
          var next = {};
          Object.keys(current).forEach(function (id) { if (id !== providerId) next[id] = current[id]; });
          return next;
        });
      }

      if (phase === 'loading') {
        return h('div', { className: 'ms-panel' },
          h('div', { className: 'ms-head' },
            h('span', { className: 'ms-title' }, t("Oh My Model")),
            h('span', { className: 'ms-grow' }),
            h('span', { className: 'ms-note' }, t("Loading…"))));
      }
      if (phase === 'fatal') {
        return h('div', { className: 'ms-panel' },
          h('div', { className: 'ms-head' }, h('span', { className: 'ms-title' }, t("Oh My Model"))),
          h('div', { className: 'ms-body' },
            h('div', { className: 'ms-banner ms-banner-error' }, t("Oh My Model is unavailable: ") + t(fatal))));
      }

      var providers = Object.keys(isRecord(draft.providers) ? draft.providers : {});
      var modelCount = providers.reduce(function (total, id) {
        var models = isRecord(draft.providers[id]) ? draft.providers[id].models : undefined;
        return total + (isRecord(models) ? Object.keys(models).length : 0);
      }, 0);
      var catalogProviders = catalog === null ? [] : catalog.providers;
      var protocols = catalog === null ? [] : catalog.protocols;
      var applied = isRecord(snapshot.applied) ? snapshot.applied : { state: 'waiting', message: null };

      var header = h('div', {
        className: 'ms-head' + (open ? '' : ' ms-head-open'),
        role: 'button', tabIndex: 0, 'aria-expanded': open,
        onKeyDown: function (event) { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); setOpen(!open); } },
        onClick: function () { setOpen(!open); },
      },
        h('span', { className: 'ms-chevron' }, h(Icon, { name: 'chevron', open: open })),
        h('span', { className: 'ms-title' }, t("Oh My Model")),
        // Meta truncates as a group so the actions never wrap onto a second line.
        h('span', { className: 'ms-meta' },
          h(Chip, { count: true }, providers.length + (providers.length === 1 ? t(" provider") : t(" providers"))),
          h(Chip, { count: true }, modelCount + t(" models")),
          dirty ? h(Chip, null, t("unsaved")) : null,
          applied.state === 'rejected' ? h(Chip, { tone: 'bad', title: applied.message }, t("rejected")) : null,
          applied.state === 'diverged' ? h(Chip, { tone: 'warn', title: applied.message }, t("changed elsewhere")) : null,
          // The document is unusable, so nothing was applied. Without this chip
          // the panel reported a document-level error only in the details list,
          // while the live routes were untouched.
          applied.state === 'invalid' ? h(Chip, { tone: 'bad', title: applied.message }, t("invalid")) : null,
          // The configuration was accepted, but the shared settings entry also
          // holds providers this document does not mention — a hand edit, or a
          // route the built-in Models page owns. They are left untouched, and
          // said so rather than silently presented as ours.
          applied.state === 'partial' ? h(Chip, { tone: 'warn', title: applied.message }, t("partial")) : null,
          // A push in flight is a state, not nothing: without it the panel looked
          // settled between a save and whatever the adapter decided about it.
          applied.state === 'pending' ? h(Chip, { title: t("The settings push has not settled yet") }, t("applying…")) : null,
          // Problems are always reported, whatever the level; the health chip
          // is reassurance, so it waits for verbose.
          errorCount > 0
            ? h(Chip, { tone: 'bad' }, errorCount + (errorCount === 1 ? t(" error") : t(" errors")))
            : (level === 'verbose' && applied.state === 'applied'
              ? h(Chip, { tone: 'ok', title: t("The adapter accepted the compiled routes") }, t("live"))
              : null)),
        h('span', { className: 'ms-grow' }),
        !open ? null : h('span', { className: 'ms-actions' },

          h(Button, {
            onClick: function () {
              if (!window.confirm(t('Discard unsaved changes?'))) return;
              setDraft(clone(snapshot.document)); setCheck(null); setMessage(null); setConflict(null);
              // Typed keys are as unsaved as the draft: discarding drops both.
              setPendingKeys({});
            },
            disabled: !dirty || busy,
          }, t("Discard")),
          h(Button, {
            variant: 'primary',
            onClick: function () { save(undefined); },
            disabled: !dirty || busy || errorCount > 0,
            title: errorCount > 0 ? t("Fix the reported errors first") : t("Save the document, write any typed API keys, and update the live routes"),
          }, busy ? t("Saving…") : t("Save"))));

      if (!open) return h('div', { className: 'ms-panel' }, header);

      function banners() {
        var rows = [];
        if (typeof snapshot.error === 'string') {
          rows.push(h('div', { className: 'ms-banner ms-banner-error', key: 'disk' },
            h('span', null, t("This file could not be read, so the live routes are still the last good ones:")),
            h('span', { className: 'ms-mono' }, snapshot.error)));
        }
        if (conflict !== null) {
          rows.push(h('div', { className: 'ms-banner ms-banner-warn', key: 'conflict' },
            h('span', null, t("The document changed on disk since revision ") + snapshot.revision + '.'),
            h('div', { className: 'ms-inline' },
              h(Button, {
                onClick: function () {
                  if (dirty && !window.confirm(t('Load the newer revision and discard unsaved changes?'))) return;
                  adopt(conflict, true);
                  setConflict(null);
                  setMessage({ kind: 'ok', text: "Loaded the newer revision from disk." });
                },
              }, t("Reload the newer revision")),
              h(Button, { variant: 'danger', onClick: function () { save(conflict.revision); } }, t("Overwrite with my draft")))));
        }
        if (applied.state === 'rejected') {
          rows.push(h('div', { className: 'ms-banner ms-banner-error', key: 'applied' },
            h('span', null, t("Saved, but the adapter refused the compiled routes, so the live routes are unchanged:")),
            h('span', { className: 'ms-mono' }, applied.message)));
        } else if (applied.state === 'invalid') {
          // Not a refusal by the adapter: the document never got that far.
          rows.push(h('div', { className: 'ms-banner ms-banner-error', key: 'applied' },
            h('span', null, t("Saved to disk, but this document is unusable, so the live routes are unchanged:")),
            h('span', { className: 'ms-mono' }, applied.message)));
        } else if (applied.state === 'diverged' || applied.state === 'absent' || applied.state === 'partial') {
          rows.push(h('div', { className: 'ms-banner ms-banner-warn', key: 'applied' }, applied.message));
        }
        if (message !== null) {
          rows.push(h('div', {
            key: 'message',
            className: 'ms-banner ms-banner-' + (message.kind === 'ok' ? 'ok' : 'error'),
          },
            message.rename ? renameConflict(message.rename.kind, message.rename.from, message.rename.to)
              : message.prefix ? t(message.prefix) + t(message.detail) : t(message.text),
            // A host message rides under the localized sentence as a mono detail
            // whenever one was attached — the credential-write refusal is the
            // case that needs it, and the save outcomes above keep theirs.
            message.rename === undefined && message.prefix === undefined
              && typeof message.detail === 'string' && message.detail !== ''
              ? h('div', { className: 'ms-mono', style: { fontWeight: 400 } }, message.detail)
              : null));
        }
        return rows;
      }

      /**
       * Why a rename onto a taken key was refused.
       *
       * One key holds one entry, so there is nothing to merge: the document would
       * lose whichever entry was not already there, and a save would persist that
       * loss. The user is left with the typed id still in the field, which is the
       * only place the correction can be made.
       */
      function renameConflict(kind, from, to) {
        return t('There is already a {kind} named "{to}", so "{from}" was not renamed. Use a different id or remove the existing entry first.')
          .replace('{kind}', t(kind)).replace('{to}', to).replace('{from}', from);
      }

      var providerIssue = idIssue(newProvider, draft.providers, true);
      function addProvider() {
        var id = newProvider.trim();
        if (id === '' || providerIssue !== null) return;
        updateDraft(addProviderEntry(draft, id));
        setOpenProviders(function (current) { return setKey(Object.assign({}, current), id, true); });
        setNewProvider('');
        setSearch('');
      }

      var query = search.trim().toLowerCase();
      function matches(values) {
        return values.some(function (value) { return typeof value === 'string' && value.toLowerCase().includes(query); });
      }
      function providerMatches(providerId) {
        var section = draft.providers[providerId];
        return matches([providerId, isRecord(section) ? section.displayName : undefined]);
      }
      function modelMatches(providerId, modelId) {
        var entry = draft.providers[providerId].models[modelId];
        return matches([modelId, isRecord(entry) ? entry.name : undefined, effectiveOf(providerId + '/' + modelId).name]);
      }
      var visibleProviders = providers.filter(function (providerId) {
        if (providerMatches(providerId)) return true;
        var section = draft.providers[providerId];
        return isRecord(section) && isRecord(section.models) && Object.keys(section.models).some(function (modelId) { return modelMatches(providerId, modelId); });
      });

      function providerBlock(providerId) {
        var section = isRecord(draft.providers[providerId]) ? draft.providers[providerId] : {};
        var modelIds = isRecord(section.models) ? Object.keys(section.models) : [];
        var expanded = query !== '' || openProviders[providerId] === true;
        var visibleModels = query === '' || providerMatches(providerId) ? modelIds : modelIds.filter(function (modelId) { return modelMatches(providerId, modelId); });
        var modelIssue = idIssue(newModel[providerId] || '', section.models || {}, false);
        function addModel() {
          var id = (newModel[providerId] || '').trim();
          if (id === '' || modelIssue !== null) return;
          updateDraft(addModelEntry(draft, providerId, id));
          setSearch('');
          setOpenProviders(function (current) { return setKey(Object.assign({}, current), providerId, true); });
          setOpenModels(function (current) { return setKey(Object.assign({}, current), providerId + '/' + id, true); });
          setNewModel(function (current) { return setKey(Object.assign({}, current), providerId, ''); });
        }
        return h('div', { className: 'ms-card', key: providerId },
          h('div', {
            className: 'ms-card-head' + (section.disabled === true ? ' ms-disabled' : ''),
            role: query === '' ? 'button' : undefined, tabIndex: query === '' ? 0 : undefined,
            'aria-expanded': query === '' ? expanded : undefined,
            style: query === '' ? undefined : { cursor: 'default' },
            onKeyDown: function (event) { if (query === '' && event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); toggle(openProviders, setOpenProviders, providerId); } },
            onClick: function () { if (query === '') toggle(openProviders, setOpenProviders, providerId); },
          },
            query === '' ? h('span', { className: 'ms-chevron' }, h(Icon, { name: 'chevron', open: expanded })) : null,
            h('span', { className: 'ms-identity' },
              h('span', { className: 'ms-name', title: providerId }, section.displayName || providerId),
              section.displayName && section.displayName !== providerId ? h(Chip, null, providerId) : null,
              h(Chip, null, modelIds.length + t(" models")),
              typeof section.api === 'string' ? h(Chip, null, section.api) : null),
            h('span', { className: 'ms-grow' }),
            h(Check, {
              label: t("disabled"),
              title: t("Keep the definition but drop it from the compiled routes"),
              checked: section.disabled === true,
              onChange: function (value) {
                updateDraft(mutateProvider(draft, providerId, function (s) {
                  return setField(s, 'disabled', value ? true : undefined);
                }));
              },
            }),
            h(Button, {
              variant: 'danger',
              icon: true,
              title: t("Delete this provider and its models"),
              onClick: function () {
                dropPendingKey(providerId);
                updateDraft(removeProvider(draft, providerId));
              },
            }, h(Icon, { name: 'trash' }))),
          expanded ? h(ProviderFields, {
            providerId: providerId,
            section: section,
            protocols: protocols,
            apiSource: isRecord(check) && check.ok === true && isRecord(check.apiSources)
              ? check.apiSources[providerId]
              : undefined,
            pendingKeys: pendingKeys,
            setPendingKey: setPendingKey,
            credentialRefresh: credentialRefresh,
            update: function (mutate) { updateDraft(mutateProvider(draft, providerId, mutate)); },
            rename: function (next) {
              // A rename rewrites one key: a target that is already taken would
              // drop this provider instead. Refuse, and say why — the typed id is
              // local state, so it stays in the field for the user to correct.
              if (Object.hasOwn(draft.providers, next)) {
                setMessage({ kind: 'error', text: renameConflict('provider', providerId, next), rename: { kind: 'provider', from: providerId, to: next } });
                return;
              }
              updateDraft(renameProvider(draft, providerId, next));
              movePendingKey(providerId, next);
            },
          }) : null,
          expanded ? visibleModels.map(function (modelId) {
            var key = providerId + '/' + modelId;
            var isOpen = openModels[key] === true;
            var entry = isRecord(section.models[modelId]) ? section.models[modelId] : {};
            var wiring = entry.inherit !== undefined
              ? t("inherits ") + showValue(entry.inherit)
              : (entry.aliasOf !== undefined ? t("alias of ") + showValue(entry.aliasOf) : t("standalone"));
            // `samplingParams` may be null or spelled as something else: that is a
            // diagnostic on this entry, not a reason for the row to fail.
            var bodyFields = isRecord(entry.samplingParams) ? Object.keys(entry.samplingParams).map(function (name) {
              return name + '=' + JSON.stringify(entry.samplingParams[name]);
            }).join(' ') : null;
            return h('div', { key: key, className: isOpen ? 'ms-model-open' : 'ms-model' },
              h('div', { className: 'ms-row' + (entry.disabled === true ? ' ms-disabled' : ''), role: 'button', tabIndex: 0, 'aria-expanded': isOpen, onKeyDown: function (event) { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); toggle(openModels, setOpenModels, key); } }, onClick: function () { toggle(openModels, setOpenModels, key); } },
                h('span', { className: 'ms-chevron' }, h(Icon, { name: 'chevron', open: isOpen })),
                h('span', { className: 'ms-identity' },
                  h('span', { className: 'ms-name ms-mono', title: modelId }, modelId),
                  h('span', { className: 'ms-row-meta' },
                    h(Chip, { title: wiring }, wiring),
                    bodyFields !== null ? h(Chip, { title: t("Request body fields: ") + bodyFields }, bodyFields) : null)),
                h('span', { className: 'ms-grow' }),
                h(Check, {
                  label: t("disabled"),
              title: t("Keep the definition but drop it from the compiled routes"),
                  checked: entry.disabled === true,
                  onChange: function (value) {
                    updateDraft(mutateModel(draft, providerId, modelId, function (next) {
                      return setField(next, 'disabled', value ? true : undefined);
                    }));
                  },
                }),
                h(Button, {
                  variant: 'danger',
                  icon: true,
              title: t("Delete this model"),
                  onClick: function () { updateDraft(removeModel(draft, providerId, modelId)); },
                }, h(Icon, { name: 'trash' }))),
              isOpen ? h(ModelFields, {
                modelId: modelId,
                entry: entry,
                effective: effectiveOf(key),
                siblings: modelIds.filter(function (other) { return other !== modelId; }),
                catalogProviders: catalogProviders,
                update: function (mutate) { updateDraft(mutateModel(draft, providerId, modelId, mutate)); },
                rename: function (next) {
                  // Same refusal as the provider rename: an existing model key
                  // would be overwritten, so the entry — and its fields — would be
                  // gone from the next save with nothing said about it.
                  if (Object.hasOwn(section.models, next)) {
                    setMessage({ kind: 'error', text: renameConflict('model', modelId, next), rename: { kind: 'model', from: modelId, to: next } });
                    return;
                  }
                  updateDraft(renameModel(draft, providerId, modelId, next));
                },
                onRemove: function () { updateDraft(removeModel(draft, providerId, modelId)); },
              }) : null);
          }) : null,
          expanded ? h('div', { className: 'ms-card-body' },
            h('div', { className: 'ms-add' },
              h('input', {
                className: 'ms-input',
                value: newModel[providerId] || '',
                placeholder: t("new model id"), 'aria-label': t('new model id'),
                'aria-invalid': modelIssue !== null, 'aria-describedby': modelIssue ? 'ms-model-error-' + providerId : undefined,
                onKeyDown: function (event) { if (event.key === 'Enter') { event.preventDefault(); addModel(); } },
                spellCheck: false,
                onChange: function (event) {
                  var value = event.target.value;
                  setNewModel(function (current) {
                    var next = {};
                    Object.keys(current).forEach(function (id) { next[id] = current[id]; });
                    next[providerId] = value;
                    return next;
                  });
                },
              }),
              h(Button, {
                disabled: (newModel[providerId] || '').trim() === '' || modelIssue !== null,
                onClick: addModel,
              }, t("Add model")),
              modelIssue ? h('span', { id: 'ms-model-error-' + providerId, className: 'ms-diag-error', role: 'status' }, t(modelIssue)) : null),
            // The upstream picker sits directly under the add row: fetching the
            // endpoint's own model list is the other half of “add a model”, so it
            // belongs where the typing happens, not behind a disclosure.
            h(UpstreamModelPicker, {
              providerId: providerId,
              section: section,
              apiFallback: isRecord(check) && check.ok === true && isRecord(check.apiSources)
                && isRecord(check.apiSources[providerId]) && typeof check.apiSources[providerId].api === 'string'
                ? check.apiSources[providerId].api
                : undefined,
              existing: modelIds,
              onAdd: function (ids) { updateDraft(addModelEntries(draft, providerId, ids)); },
            })) : null);
      }

      return h('div', { className: 'ms-panel' },
        header,
        h('div', { className: 'ms-body' },
          level === 'verbose'
            ? h('div', { className: 'ms-note' },
              t("Source document "),
              h('code', null, snapshot.path),
              t(" — revision "),
              h('code', null, snapshot.revision),
              '. ', t('Independent provider definitions. Saving updates only the routes managed by this document.'))
            : null,
          banners(),
          providers.length === 0
            ? h('div', { className: 'ms-empty' },
                h('div', { style: { fontWeight: 500, marginBottom: 4 } }, t("No providers yet.")),
                h('div', { className: 'ms-note' }, t('Add providers below, then add models inside each provider. Model settings stay in the draft until Save.')))
            : null,
          providers.length > 0 ? h('div', { className: 'ms-inline' },
            h('input', {
              className: 'ms-input', type: 'search', value: search,
              placeholder: t('Search providers and models'), 'aria-label': t('Search providers and models'),
              onChange: function (event) { setSearch(event.target.value); },
              onKeyDown: function (event) { if (event.key === 'Escape') { event.preventDefault(); setSearch(''); } },
            }),
            search !== '' ? h(Button, { onClick: function () { setSearch(''); } }, t('Clear search')) : null) : null,
          query !== '' && visibleProviders.length === 0 ? h('div', { className: 'ms-empty', role: 'status' }, t('No matching providers or models. Try another name or ID.')) : null,
          visibleProviders.map(providerBlock),
          h('div', { className: 'ms-add' },
            h('input', {
              className: 'ms-input',
              value: newProvider,
              placeholder: t("new provider id"), 'aria-label': t('new provider id'),
              'aria-invalid': providerIssue !== null, 'aria-describedby': providerIssue ? 'ms-provider-error' : undefined,
              onKeyDown: function (event) { if (event.key === 'Enter') { event.preventDefault(); addProvider(); } },
              spellCheck: false,
              onChange: function (event) { setNewProvider(event.target.value); },
            }),
            h(Button, {
              disabled: newProvider.trim() === '' || providerIssue !== null,
              onClick: addProvider,
            }, t("Add")),
            providerIssue ? h('span', { id: 'ms-provider-error', className: 'ms-diag-error', role: 'status' }, t(providerIssue)) : null),
          h(CompilerOutput, {
            diagnostics: diagnostics,
            routed: isRecord(check) && check.ok === true ? asArray(check.routed) : null,
            level: level,
          })));
    }
    //#endregion

    function LocalizedPanel() {
      var revision = useState(0);
      useEffect(function () {
        return localeService ? localeService.subscribe(function () { revision[1](function (value) { return value + 1; }); }) : undefined;
      }, []);
      return h(ModelSplitPanel);
    }

    /** Register the panel in the Models page footer once that slot exists. */
    function apply(ctx) {
      ctx.effect(ensureStyles);
      var locale = ctx.get('locale');
      ctx.effect(function () {
        var cleanups = [locale.register('dsh-oh-my-model', 'en', EN), locale.register('dsh-oh-my-model', 'zh', ZH)];
        translator = locale.bind('dsh-oh-my-model');
        localeService = locale;
        return function () { cleanups.forEach(function (dispose) { dispose(); }); translator = null; localeService = null; };
      });
      ctx.slots.inject('settings.models.footer', function* () {
        yield ctx.slots.register({
          name: 'settings.models.footer',
          id: 'dsh-oh-my-model',
          order: 20,
        }, LocalizedPanel);
      });
    }

    exports.apply = apply;
    exports.inject = ['slots', 'locale'];
    // Exposed for this repository's tests only; not part of the plugin contract.
    exports.__internals = {
      LocalizedPanel: LocalizedPanel,
      CredentialEditor: CredentialEditor,
      UpstreamModelPicker: UpstreamModelPicker,
      credentialRef: credentialRef,
      idIssue: idIssue,
      credentialError: credentialError,
      translations: { en: EN, zh: ZH },
      translate: t,
      clone: clone,
      emptyDocument: emptyDocument,
      addProvider: addProviderEntry,
      removeProvider: removeProvider,
      renameProvider: renameProvider,
      mutateProvider: mutateProvider,
      addModel: addModelEntry,
      addModels: addModelEntries,
      removeModel: removeModel,
      renameModel: renameModel,
      mutateModel: mutateModel,
      setField: setField,
      dirtyOf: dirtyOf,
      isSet: isSet,
      showValue: showValue,
      ModelSplitPanel: ModelSplitPanel,
      CompilerOutput: CompilerOutput,
      ProviderFields: ProviderFields,
      ModelFields: ModelFields,
      AdvancedJson: AdvancedJson,
      CompactionFields: CompactionFields,
    };
    return module.exports;
  },
});
