# 运行数据

将与上游 `8388e30` 对应且你有权使用的运行数据目录放在这里。已有可运行安装可保留它的 `data/`。本项目还读取 `operator-library.json` 和 `aue-operators.json`。若旧安装缺这两份牌库，可参照[维护工具](../tools/README.md)使用本机数据表生成。

本机导入或提取后也会在这里生成 `local-assets.json` 和 `local-fx.json`。迁移它们时请一并迁移对应的 `public/assets/local/`。
