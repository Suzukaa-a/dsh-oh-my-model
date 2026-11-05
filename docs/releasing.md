# 发布

包名：`dsh-oh-my-model`。版本：`0.1.0-1`，对应 0.1.0 的第 1 个预发布版本。

## 检查和打包

在插件目录运行，开发环境需能解析 DSH 的 SDK 依赖：

```sh
npm run release:check
mkdir -p dist
npm pack --pack-destination dist
```

`release:check` 检查 JavaScript 语法、运行测试并预览打包内容。
`prepublishOnly` 在 npm 发布前再次运行检查。

## 上传 npmjs

```sh
npm login --registry=https://registry.npmjs.org
npm publish --access public --tag next --registry=https://registry.npmjs.org
```

预发布版本使用 `next` 标签。在 DSH「插件」页面填写 `dsh-oh-my-model@0.1.0-1` 安装。

更换包名时，同步修改 `package.json` 的 `name`、`client.js` 的模块注册 ID、`cordis.patch.yml` 的插件 `name` 和文档。配置 Git 远程仓库后，再补充真实的 `repository`、`homepage` 和 `bugs` 地址。

发布包包含 MIT 许可证、图标、中英文介绍、更新日志、配置示例和技术参考。
