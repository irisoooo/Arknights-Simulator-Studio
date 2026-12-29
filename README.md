# Arknights-Simulator-Studio

基于 [WardTrapXFog/Arknights-Simulator](https://github.com/WardTrapXFog/Arknights-Simulator) [`8388e30`](https://github.com/WardTrapXFog/Arknights-Simulator/commit/8388e30489eccf9a3ca4ed641b93fd7bc0d57652) 的非官方单机关卡创作与试玩工具。上游已有自由沙盒、自制关卡试玩、基础关卡编辑器和 AUE 战斗引擎。

本阶段的改动
- **剧情关卡**：编辑台词、立绘差分、明暗和位置，插入本机关卡作战节点。剧情可导出 HTML，可按系列导入、排序和更新。
- **干员数值页**：独立保存干员名单和改值。编队可选用本机数值页，关卡可绑定并携带指定配置。默认页使用原有数值。
- **战斗表现**：沙盒与关卡共用部署、手牌和详情交互。部署时切换侧视机位，场上选中靠边干员时平移。调整干员立足点与地面敌人锚点，按脚底深度排序模型和血条。同步部分落地、起手和命中时机，平滑显示技力变化。
- **特效接入**：修复了若干特效不显示的问题。

原项目链接：https://github.com/WardTrapXFog/Arknights-Simulator
（也可查看原项目的使用教程）

在 Windows 上运行
1. 安装 Node.js 22 或以上，保留 npm。下载源码 ZIP 并解压，或克隆仓库。
2. 把与基线 `8388e30` 匹配、模拟器运行 JSON 放入项目根目录的 `data/`。运行数据包含干员、敌人、配置、波次及索引，例如 `chess.json`、`enemies.json`、`config.json`、`waves.json`、`assets.json`。服务器会列出未找到的基础表。官方客户端或社区提供的原始表可能需要转换为模拟器格式。
3. 双击 `启动模拟器.bat`。首次运行需要联网安装 npm 依赖。也可在项目目录运行以下命令。

   ```powershell
   npm ci
   npm run launch -- --host 127.0.0.1
   ```
4. 保留启动窗口。在浏览器打开 [本机模拟器](http://localhost:3100/)，进入「战场模拟」。可从「游玩」进入自由沙盒或关卡，也可从「创作工具」编辑关卡、剧情或干员数值页。

许可与致谢
- 项目代码沿用 **GPL-3.0-or-later**。保留 `LICENSE`、`NOTICE.md`、原作者署名、上游基线和修改记录。
- AUE 随附自己的 `LICENSE` 和 `NOTICE.md`。PixiJS、three.js、Spine Runtimes 和其他依赖的许可见 `THIRD-PARTY-NOTICES.md`，Spine 的链接附加许可见 `NOTICE.md`。
- 本项目为非官方同人作品。原作名称、美术、音乐、音效和游戏数据归相应权利人，代码许可证不授予这些素材的使用权。
感谢 WardTrapXFog/Arknights-Simulator、sganggs/Stronghold-Protocol、ArknightsDevs/Arknights-Universal-Engine 及其贡献者。

