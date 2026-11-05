# 更新日志 / Changelog

## 0.1.0-1（待发布）

- 重写中英文 README，并把详细配置与技术参考拆到 `docs/`。
- 使用新的插件图标 `icon.svg`，随包提供并可通过 `./icon` 导出。
- 采用 MIT 许可证，补充 `LICENSE` 文件。
- 设置面板新增搜索框，可按服务商或模型的名称、ID 筛选。
- 草稿保护：有未保存修改时，刷新或关闭页面会先提示；点击「放弃更改」和加载外部新版本前会确认。
- 修复保存因版本冲突遭拒后，刷新模型目录意外采用未保存草稿的问题。

npm 安装标识：`dsh-oh-my-model@0.1.0-1`。

## 0.1.0-1 (pending release)

- Rewrote the Chinese and English README, and moved the detailed configuration
  and technical reference into `docs/`.
- New plugin icon `icon.svg`, shipped with the package and exported as `./icon`.
- Adopted the MIT license and added a `LICENSE` file.
- Added a search box to the settings panel, filtering providers and models by
  name or ID.
- Draft protection: refreshing or closing the page with unsaved changes now
  warns first, and **Discard** and loading an external revision ask for
  confirmation.
- Fixed a catalog refresh activating an unsaved draft after its save was rejected
  because of a revision conflict.

npm package specifier: `dsh-oh-my-model@0.1.0-1`.
