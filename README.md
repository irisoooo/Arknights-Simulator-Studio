# Arknights-Simulator-Studio

基于 [WardTrapXFog/Arknights-Simulator](https://github.com/WardTrapXFog/Arknights-Simulator) [`8388e30`](https://github.com/WardTrapXFog/Arknights-Simulator/commit/8388e30489eccf9a3ca4ed641b93fd7bc0d57652) 的非官方单机关卡创作与试玩工具。上游已有自由沙盒、自制关卡试玩、基础关卡编辑器和 AUE 战斗引擎。

本阶段的改动
- **剧情关卡**：编辑台词、立绘差分、明暗和位置。剧情可导出 HTML，可按系列导入、排序和更新。
- **干员数值页**：独立保存干员名单和改值。编队可选用本机数值页，关卡可绑定并携带指定配置。默认页使用原有数值。
- **战斗表现**：沙盒与关卡共用部署、手牌和详情交互。部署时切换侧视机位，场上选中靠边干员时平移。调整干员立足点与地面敌人锚点，按脚底深度排序模型和血条。同步部分落地、起手和命中时机，平滑显示技力变化。
- **战斗特效**：处理部署、首次攻击、技能起手及敌方异常状态的素材加载时序。启用本机特效时会校验清单与索引。
- **干员与关卡编辑器**：按星级和职业筛选干员，按地形刷材质。3D 预览支持切换照明，使用独立的飞行红门。

## 安装或升级

已有安装可更新源码并保留本机 `data/`、`public/assets/`、关卡和存档。首次安装须准备[运行数据](data/README.md)，再启动模拟器。运行数据与提取素材分开维护。

原项目链接：https://github.com/WardTrapXFog/Arknights-Simulator
（可查看原项目的使用教程）

## 本机素材

GitHub 源码不附带原游戏美术。已在当前安装中下载或提取过的素材可以继续使用。首次安装时按需要补齐以下两部分。

### 下载常用立绘、模型和界面图片

先运行一次 `启动模拟器.bat`，再关闭启动窗口。在项目文件夹的地址栏输入 `cmd` 并按回车，执行下列命令。`--art-only` 只下载图片和 Spine 模型。这一步无需安装《明日方舟》客户端。

```cmd
npm run assets -- --art-only
```

### 从本机客户端补地图材质和战斗特效

关卡编辑器的地块笔刷需要本机地图图集，部分技能特效也要从本机取得。装好 Python 后，在同一个命令窗口运行下面的命令。把引号里的示例换成客户端实际的 `Arknights_Data\StreamingAssets\AB\Windows` 文件夹路径。

```cmd
npm run setup -- --no-assets --local --game "D:\你的游戏目录\Arknights_Data\StreamingAssets\AB\Windows"
```

提取结果存到模拟器的 `public/assets/local/`。重启后可在「地形 → 地块美术」查找可用材质。剧情立绘和背景使用单独的本机 AVG 素材库，启动和以上两步都不会自动准备这部分。没有对应素材时会显示默认地块。


### 校验战斗素材

运行 `npm run assets:check` 可检查本机特效清单、技能映射、预制体依赖和已登记的音效。维护发布时可加 `-- --strict --json=battle-assets-report.json`，保留报告并让缺文件或索引错配以失败退出。未映射的技能和触发记录会单独列出。

更换客户端版本后，按上面的命令重新提取。迁移现有素材时，把同一次提取的 `public/assets/local/`、`data/local-assets.json` 和 `data/local-fx.json` 一起迁移。

## 许可与致谢
- 项目代码沿用 **GPL-3.0-or-later**。保留 `LICENSE`、`NOTICE.md`、原作者署名、上游基线和修改记录。
- AUE 随附自己的 `LICENSE` 和 `NOTICE.md`。PixiJS、three.js、Spine Runtimes 和其他依赖的许可见 `THIRD-PARTY-NOTICES.md`，Spine 的链接附加许可见 `NOTICE.md`。
- 本项目为非官方同人作品。原作名称、美术、音乐、音效和游戏数据归相应权利人，代码许可证不授予这些素材的使用权。
感谢 WardTrapXFog/Arknights-Simulator、sganggs/Stronghold-Protocol、ArknightsDevs/Arknights-Universal-Engine 及其贡献者。
