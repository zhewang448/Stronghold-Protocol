# 部署指南

目标：在一台家用 Windows 小主机上长期开服，让朋友通过局域网或公网来玩。macOS / Linux / Docker 放在后面。
所有命令都在项目根目录执行。遇到问题先运行 `node tools/doctor.mjs`（只读诊断）。

## 0. 资源需求

| 项目 | 说明 |
|---|---|
| 服务器 CPU | 战斗在各玩家浏览器里模拟（DESIGN §14），服务器只负责回合、经济和校验：**每个房间每个作战回合约 1 ms CPU**。AI 队友 / 掉线玩家的战场由服务器模拟：作战开始时 3 个 AI 战场在开发机上约 0.2–0.5 s CPU，小主机上可能要几秒（分成 8 ms 小片执行，不会卡住其他房间）。`SP_VERIFY=all` 会复算每个真人战场，CPU 明显增加，小主机建议保持 `off` 或 `sample`。AI 布阵的试算也会消耗 CPU；原版房间可设 `SP_BOT_REHEARSAL=host`，让房主浏览器代算（见下面）。 |
| 服务器内存 | 空闲约 100 MB，每个进行中的对局再增加几 MB。 |
| 网络 | 4 人对局中服务器每回合下行约 0.25 MB（DESIGN §14 实测；0.2.6 起 1 KB 以上的 WebSocket 消息用 permessage-deflate 压缩，实测一局单人对局的服务器消息从 173 KB 降到 60 KB，约为原来的三分之一）。首次进入游戏时浏览器要从主机下载所需的图片 / Spine 模型 / 音频（按需加载，之后走浏览器缓存），公网隧道带宽小时第一次会慢一些。0.2.6 起服务器启动后在后台给素材算内容哈希（第一次约 1–20 秒，看机器和硬盘；之后只检查大小和修改时间），下发的素材清单里每个地址带上哈希：浏览器把图片、模型和音频缓存一年，服务器更新、重新解压或 Docker 重建之后，玩家只重新下载内容真的变了的文件。哈希存在 `.cache/asset-hashes.json`，删掉会重新计算；目录不可写（例如只读的容器）时只在内存里算。 |
| 磁盘 | 素材约 720 MB（`public/assets`，含中文约 65 MB、日文约 85 MB、英文约 71 MB、韩文约 80 MB、本土语言约 18 MB 的干员语音）+ 依赖约 125 MB（`node_modules`；整合包只带运行依赖，约 65 MB）；可选的本地提取约 40 MB（`.venv-extract`）+ 约 330 MB（贴图、各战场官方场景和官方战斗特效，见第 6 节）。完整包解压后约 1.16 GB。 |
| 玩家设备 | 支持 WebGL 的现代浏览器（Chrome / Edge / Firefox / Safari 最新版），电脑或手机平板（横屏）。老旧设备可在设置里调低画质或访问 `/?board=2d`。 |

正常开服默认在 `logs/recovery/` 保存最近一次休整期开始时的对局，作战中重启需要重打本回合。恢复要求发行版本、服务端规则和本局玩法内容一致。首个休整期之前、测试房和沙箱脚本插件房没有自动存档。恢复文件包含重连令牌，请勿公开分享。备份时同时保留 `plugins/` 下的插件、配置和工作台钥匙。

若恢复失败，主机控制台的恢复设置会列出文件和原因。原档继续占用对应房间号，避免新局覆盖。修复版本或插件问题后重启重试。确定放弃时可单独删除该文件。关闭恢复会删除全部恢复快照。

**房主帮 AI 试算布阵（可选）：**环境变量 `SP_BOT_REHEARSAL` 不设或设为 `server` 时，AI 布阵试算仍在服务器上（默认）。设为 `host` 后，当前房主的浏览器在整备阶段用同源的模块 Worker（`/js/battle/rehearsalWorker.js`，不绘图、不用 `eval`）比较 AI 队友的几种布阵，只把选中的序号发回；服务器直接采用，不再重算。房主掉线、换人、报错、答案不合法或超时（默认 3 秒）时，服务器用同一批候选自己算。整备先结束则取消试算、保留默认布阵，不延长回合。正式战斗和真人「AI 托管」不受影响。开了玩法插件的房间不走这条路：对局在内容组合自己的进程里，仍由服务器试算，避免浏览器用错数据包或绕过脚本额度。没有可用房主时也不会减少服务器负担。浏览器会多算一些，耗时取决于房主设备和局面。这个接口（任务、答案序号、超时、回退到服务器）以后可以换成本机或外部计算，当前版本不会对外发起网络请求。

**外部 AI：**本扩展分支不接入外部大模型执行器。旧配置中的 `SP_BOT_STRATEGY=external` 回退到内置机器人；没有外部模型请求。


## 1. Windows 小主机：一步步

### 1.1 安装与首次启动

安装目录建议使用固定、简短的路径，例如 `C:\Stronghold-Protocol`，并避开 OneDrive 同步目录。以下方式任选一种。

1. **Windows 启动器（推荐）**。下载并解压 [StrongholdProtocolLauncher-v1.4.3-win-x64.zip](https://github.com/zhewang448/Stronghold-Protocol/releases/download/v0.4.2-extended.10/StrongholdProtocolLauncher-v1.4.3-win-x64.zip)，双击 EXE，在「新建实例」选择空目录并点击「下载并安装」。启动器会下载和验证所需分包，缺少 Node.js 时也会准备便携版本。选择开服方式后点击「启动服务器」。关闭启动器窗口会保留后台服务。 [Windows 启动器说明](../launcher/README.md)
2. **手动组装分包**。安装 Node.js 22 或更高版本，从[游戏正式发布页](https://github.com/zhewang448/Stronghold-Protocol/releases/latest)下载同版 `*-lite.zip`、`*-common-art.zip`、`*-local-art.zip` 和 `*-fx-art.zip`。将四个 ZIP 中的 `Stronghold-Protocol` 文件夹合并到同一安装目录。需要动态立绘时，再合并同版 `*-dynamic-art.zip`。双击实例内的 `scripts\start-windows.bat` 开服。
3. **从源码运行**。安装 Node.js 22 或更高版本和 Git，再执行下面的命令。启动脚本会检查依赖和素材，缺失时会准备所需文件。下载中断后可再次运行以续传。

   ```powershell
   git clone https://github.com/zhewang448/Stronghold-Protocol.git C:\Stronghold-Protocol
   cd C:\Stronghold-Protocol
   npm ci
   .\scripts\start-windows.bat
   ```

脚本启动后，窗口会打印朋友可用的地址，例如 `http://192.168.1.23:3000`。从另一台设备打开该地址可以验证局域网连接。手动停服或更新见[本节更新说明](#15-更新)。素材版权与使用条件见 [NOTICE.md](../NOTICE.md)。

**插件需要的官方数据表（0.3.1）：**完整包和精简包都不内置官方 excel 缓存。只有 Forge 导入要推导名单外官方干员，
或 setup（包括启动、更新前的缺项检查）发现已安装插件引用这类干员时，才补齐
`.cache/gamedata/excel/` 的 `character_table.json`、`skill_table.json`、`range_table.json`、
`uniequip_table.json`、`battle_equip_table.json`、`activity_table.json`（约 50 MB，未压缩估算；日志列出本次缺的表、大小与原因）。
来源与语音表相同：Kengxxiao/ArknightsGameData 的 zh_CN 官方数据镜像，原始源 → jsDelivr，沿用下方的源与代理选项。
已有表不再下载，只有 `--refresh-index` 会重新获取；JSON、表结构和大小校验通过才原子写入。
`--check`、`--no-assets` 不下载这些表；新增 `--offline` / `--no-network` 等价于只读 `--check`，整个 setup 不联网。
下载失败或拒绝不会阻断 setup / 导入：导入报告仍写明跳过的干员和原因，缺表的美术 / 特效发现保持原来的回退。
表下载不等于同意提取美术，客户端素材提取仍按第 6 节单独选择。大厅、对局与游戏客户端不会获取这些表。
规则与限制见 [§34.33](history/0.3.1.md#3433-official-tables-for-plugin-operators-outside-the-roster-downloaded-when-needed)（维护者 2026-10-17 决定）。

#### 国内镜像下载

Setup 默认使用「GitHub 原始源 → jsDelivr」，不查询公网 IP，也不请求 gh-proxy.com。GitHub 下载失败时会提示如何手动开启镜像；仅添加提示，不自动切换到第三方代理。

镜像方法是在完整 GitHub 链接前加 `https://gh-proxy.com/`，例如：

```text
https://gh-proxy.com/https://raw.githubusercontent.com/OWNER/REPO/BRANCH/file.png
```

手动开启后顺序为「前缀镜像 → 原始源 → jsDelivr」。索引、图片、Spine、音频和字体都使用此规则（音频 voice 分支跳过 jsDelivr）。镜像是第三方代理；当前只校验格式和大小，没有内容哈希校验，请自行决定是否信任并启用。npm / pip 依赖不使用 GitHub 前缀。

```powershell
node tools/setup.mjs --asset-source=mirror  # 手动优先国内镜像
node tools/setup.mjs --asset-source=direct  # 默认：仅原始源和 jsDelivr，不使用前缀代理
$env:SP_ASSET_SOURCE = 'mirror'             # 也可用环境变量显式启用
```

`node tools/fetch-assets.mjs` 同样支持 `--asset-source=direct|mirror`。命令行优先于 `SP_ASSET_SOURCE`。默认镜像前缀为 `https://gh-proxy.com/`，可通过 `SP_GITHUB_PROXY` 指定其他 HTTPS 前缀；仅配置前缀不会启用镜像。将 `SP_GITHUB_PROXY` 设为空字符串（或全空格）可彻底禁用前缀代理，即使选择了 `mirror` 模式；未设置此变量与显式设空不同，前者使用默认前缀。Windows PowerShell 的某些版本会将空值视为删除变量，可设置 `$env:SP_GITHUB_PROXY = ' '` 或使用 `--asset-source=direct` 来明确禁用。前缀只处理 GitHub 下载链接，不重复添加。

镜像请求每个 URL 只尝试一次，响应头超时 8 秒，响应体有独立的空闲超时，失败即尝试原始源。连续 3 次网络错误、HTTP 错误或无效内容会在本次运行中关闭镜像，后续索引、素材和字体共享该状态；正在进行的镜像请求也会中止并回退。成功会清零连续失败次数；404 / 410 是资源不存在，不触发熔断。再次运行脚本会重新尝试手动启用的镜像。原始源的重试、已有文件跳过和 0.1.1 的清单缩减保护保持不变。

从历史下载记录派生的 Spine 补充贴图也按本次设置重新选择来源，禁用后不会沿用旧代理地址。

### 1.2 防火墙

- 第一次启动时 Windows 会弹出「Windows 安全中心警报」：勾选**专用网络**并点「允许访问」。
- 没弹窗或点错了，用**管理员** PowerShell 添加规则（下面的开机自启脚本也会自动添加）：
  ```powershell
  netsh advfirewall firewall add rule name="Stronghold Protocol" dir=in action=allow protocol=TCP localport=3000 profile=private,domain
  ```
- 家里的网络要是「公用网络」，Windows 会拦截入站连接。改成专用（管理员 PowerShell；网卡名用 `Get-NetConnectionProfile` 查看）：
  ```powershell
  Set-NetConnectionProfile -InterfaceAlias "以太网" -NetworkCategory Private
  ```
- `node tools/doctor.mjs` 会显示规则是否存在、每个网络的类型，以及朋友可用的地址。

### 1.3 固定局域网 IP（推荐）

主机 IP 变了，朋友收藏的地址就失效。推荐在**路由器**后台的「DHCP 静态分配 / 地址保留」里把小主机的 MAC 地址绑定到固定 IP（如 `192.168.1.50`）。也可以在 Windows「设置 → 网络和 Internet → 属性 → IP 分配 → 编辑」里手动设置（IP、子网掩码、网关、DNS 与路由器一致，且不要与别的设备冲突）。

### 1.4 开机自动在后台运行

先关闭 `start-windows.bat` 的窗口（否则端口冲突），然后在项目目录运行（会自动请求管理员权限）：

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-service-windows.ps1
```

它会：运行一次 `tools/setup.mjs` → 把设置写入 `scripts\service.env.cmd`（node.exe 路径、端口等）→ 注册计划任务 **StrongholdProtocol**（开机 20 秒后以 SYSTEM 身份运行 `scripts\run-server.cmd`，无需登录；服务器退出后 5 秒自动重启）→ 添加防火墙规则 → 立即启动并显示状态。日志在 `logs\server.log`（超过 10 MB 自动轮换）。

| 需求 | 命令（都加在 `powershell -ExecutionPolicy Bypass -File scripts\install-service-windows.ps1` 之后） |
|---|---|
| 换端口 / 其他设置 | `-Port 8080`、`-Verify sample`、`-Combat server`、`-BindHost 127.0.0.1`（只给反向代理用） |
| 公用网络也放行 | `-AllowPublicNetwork`（一般不需要；Tailscale 网卡被识别为公用网络时可能需要） |
| 查看状态和最近日志 | `-Status` |
| 重启（更新代码后） | `-Restart` |
| 停止 | `-Stop`（下次开机仍会自动启动） |
| 卸载 | `-Uninstall`（删除计划任务、防火墙规则和 `service.env.cmd`） |

建议同时关闭睡眠，否则小主机会在无人操作时休眠：`powercfg /change standby-timeout-ac 0`。

<details>
<summary>替代方案：用 NSSM 注册成真正的 Windows 服务</summary>

```powershell
winget install NSSM.NSSM            # 或从 https://nssm.cc 下载
nssm install StrongholdProtocol "C:\Program Files\nodejs\node.exe" server\index.js
nssm set StrongholdProtocol AppDirectory C:\Stronghold-Protocol
nssm set StrongholdProtocol AppEnvironmentExtra PORT=3000 HOST=::
nssm set StrongholdProtocol AppStdout C:\Stronghold-Protocol\logs\server.log
nssm set StrongholdProtocol AppStderr C:\Stronghold-Protocol\logs\server.log
nssm start StrongholdProtocol
```

防火墙规则仍需按 1.2 手动添加。两种方式只选一种。
</details>

### 1.5 更新

#### 本库控制台的增量链与素材分包

较新的更新器会检查签名的增量索引，比较当前安装到目标版本的可用路径；若要跨过多个版本，在暂存区依次合成并核对每一步，完成后只安装和重启一次。索引缺失的历史版本需要先下载增量包才能读取其适用版本；查询与探测有上限，找不到可用路径时改用分包或完整包。中间版本标记了必须启动的数据迁移时，不自动跳过：先单独安装该版本。

发布提供素材索引与分包时，更新器还会比较 lite 和缺失素材的预计下载量，复用哈希相同的本地素材。普通素材有签名索引中可用的公开源时先逐文件校验并获取，否则下载普通素材分包；本地提取素材和官方特效分别有独立分包。全部目标文件校验通过才安装；公开源、分包或签名验证失败时按情况使用完整包或报告错误。旧 Release 没有这些新附件，继续使用原有更新方式。首次使用本能力前，旧安装仍需先升级到包含新更新器的版本。

从 1.3.0 起，Windows 启动器新建实例时会比较完整包和 Lite 加素材分包的下载量，核验发布签名和各文件。现有实例通过游戏控制台升级。启动器与游戏分别编号，游戏更新不一定附带新启动器。

`v0.4.2-extended.10` 的增量包仅支持从 `v0.4.2-extended.9` 直接升级。更早的安装按控制台提示选择升级路径，直接升级范围以签名索引的 `fromTags` 为准。升级前请结束对局并备份安装目录和存档。按新版战斗时序重新推演旧回放时，结果可能与原局有出入，休整期快照也可能无法跨版本恢复。更新后重启服务并请所有玩家刷新页面。

从源码启动时，第三期下半的莫菲丝中日语音及战斗音效可用同版素材分包补齐，或用官方 Windows 客户端按[提取记录](history/0.4.0.md)准备。

**旧版跨赛季升级**　从五季版（例如 `v0.4.1-extended.1`）首次升到六季版时，旧安装器可能把第三期下半判成未知版本并回滚。先备份，记录原来的 `SP_VERSIONS`。在启动服务的同一环境临时设置 `SP_VERSIONS=act2autochess,act2autochess@V2_1,act1autochess,act1autochess@V1_1,act3autochess@V3_1`，重启旧服务后再更新。原本只启用部分旧季的主机可保留原列表。服务守护器也须沿用同一设置。确认已安装后，恢复原环境设置并再次重启。新版安装器会在独立进程中按目标程序的版本表和算法核对构建指纹。

**同版修复**　“修复素材并重启”只写入校验过的素材、字体及其索引。即使下载包含程序的 Lite 或完整包，也保留本地程序、依赖、安装清单、版本记录和启动器。解压过手动更新包时先完成该更新。要重新安装程序，请先备份，按首次安装步骤在单独目录安装。

维护者先按[打包说明](#7-打包发布维护者)制作同一标签的完整包、Lite 包和增量包。完整包可只供拆分与验证使用。在独立附件目录中放好要分发的 Lite 包、增量包与增量索引，再生成素材分包，统一签名并复核。

```powershell
node tools/split-release.mjs <完整包.zip> <Release标签> <附件目录> .cache/assets-ledger.json
node tools/release-sign.mjs sign <Release标签> <附件目录>
node tools/release-sign.mjs verify <Release标签> <附件目录>
```

最后一个参数是可选的素材下载记录；不提供时更新器使用签名分包，不从公开源逐文件下载。生成的 `*-art-index.json`、`*-common-art.zip`、`*-local-art.zip`、`*-fx-art.zip`、可选的 `*-dynamic-art.zip` 与打包增量时生成的 `*-update-index.json` 均须与目标 Release 的校验文件和签名一起发布。空分组不生成附件。

需要启动一次才能完成迁移的版本，打包时设置 `SP_UPDATE_REQUIRES_STARTUP=1`。后续各版本设置 `SP_UPDATE_REQUIRED_TAG` 为最近一次必须启动的较早发行标签。同一标签的完整包、Lite、增量包使用相同设置，将生成的 `*-migration.json` 随包签名和发布。即使旧版列表不全，目标索引仍可阻止跳过这个节点。历史发行缺少迁移索引时，更新器会检查列表内已签名的中间增量索引。若迁移要求只写在旧增量 ZIP 内，需要先下载并校验该 ZIP。超过探测上限时，请按提示分步升级。先安装并启动提示的版本，再继续升级。下载动态立绘的选项不改变迁移要求。

#### 从源码安装的实例

在源码目录运行 `git status --short --branch`，核对当前分支和本地改动。扩展版的素材清单也可能包含本机安装的皮肤和可选素材。更新前先保留需要的改动并结束对局。未配置开机自启的实例请手动停服，跳过示例中两条 `powershell` 命令。

```powershell
cd C:\Stronghold-Protocol
powershell -ExecutionPolicy Bypass -File scripts\install-service-windows.ps1 -Stop   # 装了开机自启时
git pull --ff-only
if ($LASTEXITCODE -ne 0) { throw '请先处理分支或工作区差异' }
npm ci
if ($LASTEXITCODE -ne 0) { throw '依赖安装失败' }
node tools/setup.mjs                # 补下载新增的素材（已有文件会跳过）
if ($LASTEXITCODE -ne 0) { throw '请先检查安装日志' }
powershell -ExecutionPolicy Bypass -File scripts\install-service-windows.ps1 -Restart
```

没装开机自启的话，最后一步改成重新双击 `start-windows.bat`。

#### 用整合包安装的：更新包

更新包 `Stronghold-Protocol-v<版本>-update.zip` 包含相对于指定旧版变动的程序、数据、运行依赖和素材。动手前先核对目标发布的增量索引或说明，确认当前安装是支持的版本。全新安装或没有可用增量路径时，按[首次安装](#11-安装与首次启动)组装分包或使用启动器。通过 `git clone` 安装的实例使用上面的 `git pull` 流程。

```powershell
cd C:\Stronghold-Protocol
powershell -ExecutionPolicy Bypass -File scripts\install-service-windows.ps1 -Stop   # 装了开机自启时；没装就关掉服务器窗口
Expand-Archive -Force <下载目录>\Stronghold-Protocol-v<版本>-update.zip C:\       # 解压到安装文件夹的上一层，合并进 C:\Stronghold-Protocol、覆盖同名文件
powershell -ExecutionPolicy Bypass -File scripts\install-service-windows.ps1 -Restart
```

没装开机自启的，最后一步改成双击 `start-windows.bat`。也可以在资源管理器里打开 zip，把其中 `Stronghold-Protocol` 文件夹的全部内容复制到安装文件夹，选「替换目标中的文件」。macOS / Linux：停止服务器后运行 `unzip -o Stronghold-Protocol-v<版本>-update.zip -d <安装文件夹的上一层>`（安装文件夹名为 `Stronghold-Protocol`）；不要用访达拖放，它会把同名文件夹整个替换掉。

启动时（双击启动、`npm start`、开机自启的计划任务、NSSM / systemd 都一样）服务器先完成更新：按 `MANIFEST.json` 核对全部程序文件（代码、数据、运行依赖、前端库和说明文档；素材归 setup 管，不在其中），删除 `UPDATE.json` 列出的、新版本不再使用的旧文件（只删内容与旧版本发布时完全一样的文件：自己改过的文件、自己装的内容包、`logs`、`.cache` 都不会动），再把 `UPDATE.json` 改名为 `.update-applied.json`，然后照常启动，日志里有一行「已更新到 v<版本>」。

- **文件夹不是更新包对应的版本**（例如 0.1.x、只解压了一部分、程序文件被改过）：服务器**不启动**，提示「这个更新包只能覆盖在 v0.2.0 … 的整合包安装上（检测到 N 个文件与 v<版本> 不一致或缺失）」并举出几个文件（开机自启的，`-Status` 显示的日志里能看到）。新旧文件混在一起运行，容易出现看起来像游戏 bug 的错误，所以宁可不启动。下载完整包重新安装，或把更新包重新完整解压一遍再启动（`UPDATE.json` 还在，会重新检查；在此之前什么都不删）。
- 只有说明文档、许可或非运行必需的辅助工具不一致时，服务器照常启动并列出差异。服务依赖的工具模块和更新、恢复脚本缺失或校验不通过时会阻止启动，保留 `UPDATE.json` 供补齐后重试。`UPDATE.json` 本身损坏时仍按原有规则提示并跳过。
- **精简包装的也能用**：程序部分与完整包完全相同；更新包带着完整包里改动过的素材，其余素材仍由 setup 补齐。如果更新包带来了新的本地客户端素材清单（`data/local-assets.json`）而这台电脑没有对应的素材，启动时会提示：从同一版本的完整包复制 `public/assets/local/`（第 6 节），或运行 `node tools/setup.mjs --local` 提取，不需要时删掉 `data/local-assets.json` 即可。
- 更新包不联网、不会自动更新，和完整包一样从 Releases 手动下载。`npm run doctor` 的「文件校验 MANIFEST.json」一行随时显示全部程序文件是否与这个版本一致（源码目录没有这个文件，不做校验）。

不用更新包也可以：停止服务器，把新版本的整合包解压到新目录后从那里启动（完整包已含素材；装了开机自启的，在新目录重新运行一次 `install-service-windows.ps1`）。用精简包或 GitHub「Download ZIP」源码包的：解压新版本后，把旧目录里的 `public\assets`、`public\fonts`、`.cache` 和 `data\local-assets.json`（若有）复制过去，可避免重新下载（setup 只补下新增的素材）。

### 主机控制台登录与非本机访问

控制台继续使用独立端口，默认是游戏端口加 100（例如 `http://127.0.0.1:3100`）；`SP_ADMIN_PORT`
可指定端口，`SP_ADMIN=0` 仍可关闭整个控制台。默认只监听本机，并直接进入控制台。

在「设置 → 访问与登录」可开启登录界面。本机登录页提供「跳过密码」和「设置／重置密码」，
设置或修改密码无需旧密码；非本机始终需要密码，修改密码还需验证旧密码。密码为 8–128 个字符，
无用户名或多账号。改密后当前会话保留，其他浏览器会话退出；启动器的本机停服／重启通道不受影响。

取消「启用登录界面」时会同时取消「允许非本机访问」；保存后，本机直接打开登录地址、退出或会话到期均自动返回控制台。重新开启登录界面后恢复密码页。

「允许非本机访问」默认关闭。先开启登录界面并保存密码，再保存访问设置；风险弹窗的确认按钮在
5 秒后解锁，服务端也校验等待时间。取消不改变配置。开启后可访问 `http://主机IP:控制台端口`，
可用时同时监听 IPv4 和 IPv6；关闭立即拒绝远程请求并清除远程会话。只切换控制台监听，不重启游戏，
切换或写入失败恢复原设置。此操作与服务控制及程序更新互斥。

远程登录拥有完整管理权限。HTTP 不加密密码和会话，公网应为**控制台端口**单独配置 HTTPS 反向代理或隧道。
游戏端口的隧道不会自动暴露控制台；此设置也不修改系统防火墙、路由器或隧道。本机代理转发的外部请求
不能使用本机免密权限；代理应保留真实 Host 和转发来源，不得把外部请求伪装成直接的回环请求。
无来源元数据的透明 TCP 转发无法与本机连接区分，不要将其指向免密入口。

访问配置独立保存在 `logs/admin-access.json`，只保存加盐 scrypt 哈希，勿公开或提交该文件。
损坏配置或缺少密码的远程配置会退回仅本机访问，可在本机登录页修复。浏览器会话 12 小时到期，
服务重启即失效；同一连接来源连续 5 次密码失败暂停尝试 15 分钟。反向代理后的访客共享代理来源限额。

## 2. 让不在同一网络的朋友加入

### 2.1 Tailscale / ZeroTier（推荐给家用小主机）

组一个虚拟局域网：不需要公网 IP、不需要改路由器、不暴露到互联网。

- **Tailscale**：主机和朋友都安装 <https://tailscale.com/download>（Windows：`winget install Tailscale.Tailscale`）并登录。朋友用自己的账号时，在 Tailscale 管理后台把这台主机「Share」给他们，或邀请他们加入你的 tailnet。朋友访问 `http://<主机的 100.x.y.z 地址>:3000`（`tailscale ip -4` 查看；开了 MagicDNS 也可以用 `http://<主机名>:3000`）。
- **ZeroTier**：在 <https://my.zerotier.com> 创建网络，主机和朋友安装客户端并加入同一个 Network ID，在后台勾选授权成员；访问 `http://<主机的 ZeroTier IP>:3000`。
- 连不上时运行 `node tools/doctor.mjs`：看 VPN 网卡是否被 Windows 识别为「公用网络」，是的话按 1.2 改为专用，或安装自启时加 `-AllowPublicNetwork`。

### 2.2 cloudflared 临时隧道（朋友什么都不用装）

```powershell
winget install --id Cloudflare.cloudflared      # macOS: brew install cloudflared
cloudflared tunnel --url http://localhost:3000
```

把输出的 `https://xxxx.trycloudflare.com` 发给朋友。页面是 https 时客户端自动改用 `wss://`，不需要任何配置；服务器会通过隧道转发的 `CF-Connecting-IP` 识别真实来源（`TRUST_PROXY=auto`）。临时隧道每次启动地址都不同，且没有可用性保证；需要固定地址请使用 Cloudflare 账号 + 自己域名的「命名隧道」。

**固定访问地址能省很多流量**：浏览器的缓存、设置、统计和断线令牌都按地址（域名或 IP + 端口）分开保存。地址一换，对玩家来说就是一个新网站：每个人进游戏都要把图片、模型和音频重新下载一遍（第一局约 20–50 MB），设置和本机统计也看不到了。临时隧道每次重启都换域名，所以固定朋友圈子长期开服时，建议用命名隧道、Tailscale（2.1）或固定的公网 IP / 局域网 IP（1.3），让大家一直用同一个地址。

### 2.3 路由器端口转发

仅当你有**公网 IPv4**（很多宽带是运营商级 NAT，没有公网 IP，此时请用 2.1 / 2.2）：

1. 先按 1.3 固定主机的局域网 IP。
2. 路由器「虚拟服务器 / 端口转发」：外部端口 3000（或任意端口）→ 内部 `主机IP:3000`，TCP。
3. 朋友访问 `http://<你的公网 IP>:外部端口`。

注意：游戏没有账号系统，知道地址的人都能进来。服务器对来自互联网的连接有按网络的数量限制（每个网络最多 64 个连接，房间 / 对局数量也有上限），但仍建议不玩时关掉转发，或优先用 Tailscale。

### 2.4 反向代理与 HTTPS（有域名时）

必须部署在**域名根路径**（客户端使用 `/data/`、`/vendor/`、`/ws` 等绝对路径，不支持挂在子路径下）。

**原生 HTTPS/WSS**：已有证书时，可在启动前同时设置以下两个环境变量，服务器在原来的 `PORT` 上直接提供 HTTPS 和 WSS。路径可用绝对路径，也可相对于项目根目录；填写文件路径，不要粘贴 PEM 内容。

- `SP_TLS_CERT`：PEM 完整证书链，叶证书在前，后接中间证书，例如 Let's Encrypt 的 `fullchain.pem`。
- `SP_TLS_KEY`：与叶证书匹配的未加密 PEM 私钥，例如 `privkey.pem`。请放在公开资源目录之外。

两个变量都不设置时使用 HTTP/WS；只设置一个、值为空或证书与私钥无法加载时拒绝启动，不回退到 HTTP。
此配置只影响游戏端口。主机控制台继续使用独立端口和原有的访问设置，默认仅在本机通过 HTTP 提供服务。

原生 HTTPS 请使用 **Node.js 22.9.0 或更高版本**：启动器和 `doctor` 的证书探测依赖 `allowPartialTrustChain`，22.0–22.8 可能导致 CA 签发的证书探测失败、启动器等待超时。

证书只在启动时加载，续期后请重启服务器。运行 `doctor` 时使用与服务器相同的 `HOST`、`PORT` 和 TLS 环境变量。启动器和 `doctor` 用配置的叶证书核对 `/healthz` 探测连接；探测成功不代表浏览器信任该证书或访问地址与证书匹配。指定具体 `HOST` 时，探测和自动打开页面都使用该地址；绑定 `::` 或 `0.0.0.0` 时，探测使用 `127.0.0.1`，浏览器打开 `localhost`。

仓库的 Docker 健康检查和 Windows 服务安装脚本仍通过 HTTP 探测。使用这些默认检查时，请让后端保持 HTTP，由反向代理提供 HTTPS。

请用证书覆盖的域名访问。若证书不包含 `localhost` 或局域网 IP，用启动横幅中的这些地址打开时浏览器会提示证书错误。`cloudflared tunnel --url` 指向 HTTPS 源站时也会校验证书；若本机源站地址与证书不匹配，优先改用证书覆盖的名称。仅在可信的本机回环连接上，可用 `cloudflared tunnel --url https://localhost:3000 --no-tls-verify` 跳过源站证书验证。

**反向代理**：原生 HTTPS 仍使用 HTTP/1.1。公网有大量资源请求时，仍建议用 Caddy / Nginx 提供 HTTP/2。下列示例由代理负责证书，后端不设上述两个变量。代理需要转发 WebSocket 升级（路径 `/ws`）。建议让服务器只监听本机：`HOST=127.0.0.1`（Windows 自启：`-BindHost 127.0.0.1`）。

**Caddy**（自动申请 HTTPS 证书，WebSocket 无需额外配置）：

```caddy
game.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

**Nginx**：

```nginx
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}
server {
    listen 443 ssl http2;   # 新版 Nginx（1.25.1 起）写成 listen 443 ssl; 加一行 http2 on;
    server_name game.example.com;
    ssl_certificate     /etc/letsencrypt/live/game.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/game.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 1h;      # WebSocket 长连接
    }
}
```

**HTTP/2**：客户端由数百个小脚本模块组成（0.2.0 起进入对局时约 340 个），隔着公网时建议让代理以 HTTP/2 提供页面：所有模块走同一条连接，远距离玩家首次进入对局明显更快。Caddy 默认就是 HTTP/2；Nginx 见上面的 `http2`。服务器本身只说 HTTP/1.1，局域网或本机游玩不受影响。HTTP/2 省的是往返等待，不减少字节数。

**压缩**：服务器自己压缩脚本、样式、数据和 Spine 的 `.skel` / `.atlas`：浏览器支持 brotli 时用 brotli（0.2.6 起，质量 5，比 gzip 快且更小：实测 `.skel` 小约 27%、游戏数据 JSON 小约 26%、前端库小约 14%、脚本小约 5%），否则用 gzip；图片和音频本来就是压缩格式，原样发送。浏览器只在 HTTPS 页面（以及 `localhost`）上声明支持 brotli，所以通过代理或隧道的 https 地址访问时用 brotli，局域网里的 `http://192.168.x.x:3000` 这类地址用 gzip。代理不需要另开压缩（Caddy 的 `encode`、Nginx 的 `gzip` 遇到已经压缩的响应会跳过）。

**Cloudflare 缓存**（命名隧道或自己的域名经过 Cloudflare 时）：Cloudflare 默认只缓存常见扩展名，`.skel`、`.atlas` 和没有扩展名的音频地址 `/media/…` 都不在其中，每个请求都会回到开服的电脑。在 Cloudflare 控制台的「缓存规则」里加一条：主机名是你的游戏域名、且 URI 路径以 `/assets/`、`/fonts/` 或 `/media/` 开头时「符合缓存条件」，边缘 TTL 选「使用源站的 Cache-Control」。0.2.6 起素材清单里的地址带内容哈希（`/assets/~<哈希>/…`），服务器给这类地址一年的 `immutable`，换了内容的文件会换地址，所以长期缓存是安全的；`/data/`、页面和脚本不要加进规则（它们要随服务器更新）。注意：边缘公开缓存官方素材会增加被投诉的风险，大量媒体文件也要留意 Cloudflare 的服务条款；只给自己人玩时不加这条规则也可以。

https / wss 说明：页面通过 https 打开时客户端自动连接 `wss://同一域名/ws`；http 时用 `ws://`。代理与服务器在同一台机器或内网时，`TRUST_PROXY=auto` 会信任它的 `X-Forwarded-For` / `X-Real-IP`；代理在公网另一台机器上时设 `TRUST_PROXY=1`（同时确保游戏端口只对代理开放）。

### 2.5 玩家导入已有素材（需要 HTTPS）

项目提供[资源完整性检查接口](ASSETS.md#client-resource-completeness-api)，方便希望节省服务器流量、让玩家自备素材包的站点定制资源检查流程。

- 只有 **HTTPS** 或 **localhost** 能导入。浏览器只在安全上下文里提供 Service Worker 和可用的 Cache Storage。`http://局域网IP:3000` 可以正常玩游戏，也可以用「下载完整素材」，但不能导入；按钮下面和导入窗口里都会说明原因，而不是报错。
- 玩家导入的是自己已经有的文件：维护者另外提供的素材包 `Stronghold-Protocol-v<版本>-import.zip`（见第 7 节，不在 GitHub Releases 里），setup 得到的 `public/assets`，或完整发布包 zip。校验通过的文件存在这台浏览器里，并且按地址分开：换了域名或端口就要重新导入。整套素材包约 3.1 万个文件，桌面版 Chrome 导入约 1–2 分钟；zip 分段读取，不会整个读进内存。
- 和服务器清单里 SHA-256 一致的文件不再向这台服务器请求。整套美术大约 1 GB（下载的约 720 MB，加本地提取的场景和官方战斗特效）；玩家第一局真正用到的通常约 20–50 MB。导入能省下的，是这些本来会从你的机器发出去的字节。哈希对不上的旧版本文件会被拒绝，仍走下载。
- 导入不经过服务器，服务器日志里看不到这些文件。Service Worker 只回答带内容哈希的 `/assets/`、`/fonts/`、`/media/`。页面、脚本、`/data/`、`/sim/` 和 `/ws` 仍每次走网络。

## 3. Docker

```bash
# A) 构建时下载素材（需要联网，约 720 MB）
docker build -t stronghold-protocol --build-arg FETCH_ASSETS=1 .
docker run -d --name stronghold -p 3000:3000 --restart unless-stopped stronghold-protocol

# B) 不把素材打进镜像：先在宿主机运行 node tools/setup.mjs，然后挂载
docker build -t stronghold-protocol .
docker run -d --name stronghold -p 3000:3000 --restart unless-stopped \
  -v "$PWD/public/assets:/app/public/assets:ro" stronghold-protocol
```

镜像从源码（`git clone`）构建，Releases 的整合包不含 `Dockerfile`。镜像基于 `node:22-alpine`，多阶段构建，只含生产依赖（包括 `ses@2.3.0` 和 `acorn@8.18.0`）；`public/vendor`（含 `ses.umd.js` / `acorn.mjs`）在构建时生成。构建阶段会删掉外部 AI / 语言模型集成的文件并写入 `server/release-without-llm`，与发布包同一道门（§35.66）：镜像里的服务器忽略 `SP_BOT_STRATEGY=external` 及相关变量，用内置 AI。`node_modules` 是镜像安装目录里的实际文件，不是指向镜像外的符号链接，脚本沙箱子进程可以在 `--allow-fs-read` 范围内读取。`.dockerignore` 排除了 `public/assets`（不会把宿主机素材打进构建上下文）；`public/fonts`、`data/assets.json` 和 `data/local-assets.json` 若存在会被复制进去。环境变量同 README（`-e SP_VERIFY=sample` 等）。健康检查：`GET /healthz`。

要在容器内显示本库更新记录，在 `docker run` 的镜像名前加 `-v "$PWD/docs/LOCAL-CHANGELOG.md:/app/docs/LOCAL-CHANGELOG.md:ro"`。使用与镜像版本对应的源码目录。未挂载时，扩展记录只显示版本号。

**持久化插件**：把命名卷或宿主机目录挂到 `/app/plugins`，例如加 `-v stronghold-plugins:/app/plugins`。
镜像在 `/app/plugin-resources` 保留只读的 `_template/`、`README.md` 和 `AGENTS.md`，用
`SP_PLUGIN_RESOURCES=/app/plugin-resources` 让工作台读取模板；不要把卷挂到这个资源目录。
即使 `/app/plugins` 是空的，界面和脚本模板仍可用。CLI、Schemas、作者文档和测试助手也在镜像里。
命名卷首次使用继承目录的 `node` 用户权限；宿主机绑定目录须允许容器里的 `node` 用户写入（工作台钥匙和草稿也写在这里）。
镜像不会复制构建机器自己的插件、插件打包产物或备份。

脚本模式用 `-e SP_PLUGIN_SCRIPTS=sandbox` 显式开启；默认仍关闭。容器默认监听 `0.0.0.0`，
原生受信任执行因此必须选择 `trusted-force` 并按第 10 节审查与固定哈希。需要工作台时从本机或局域网地址访问。

Docker Compose 示例（插件命名卷与只读模板分开；脚本默认关闭）：

```yaml
services:
  stronghold:
    build:
      context: .
      args: { FETCH_ASSETS: "1" }
    ports: ["3000:3000"]
    restart: unless-stopped
    environment:
      SP_VERIFY: "off"
      # SP_PLUGIN_SCRIPTS: sandbox
    volumes:
      - stronghold-plugins:/app/plugins
volumes:
  stronghold-plugins:
```

## 4. macOS / Linux 常驻

- 临时开服：`scripts/start.sh`（或 `npm start`），保持终端窗口打开。macOS 首次会询问是否允许 node 接受传入连接，选「允许」。
- Linux systemd（`/etc/systemd/system/stronghold.service`，路径与用户按实际修改）：

  ```ini
  [Unit]
  Description=Stronghold Protocol game server
  After=network-online.target
  Wants=network-online.target

  [Service]
  WorkingDirectory=/opt/Stronghold-Protocol
  ExecStart=/usr/bin/node server/index.js
  Environment=PORT=3000 HOST=::
  Restart=always
  RestartSec=5
  User=stronghold

  [Install]
  WantedBy=multi-user.target
  ```

  `sudo systemctl daemon-reload && sudo systemctl enable --now stronghold`；日志 `journalctl -u stronghold -f`；防火墙 `sudo ufw allow 3000/tcp`。

## 5. 排错

| 现象 | 处理 |
|---|---|
| 任何问题 | `node tools/doctor.mjs`：Node 版本、依赖、素材完整性、端口、局域网地址、防火墙、网络类型 |
| `端口已被占用 / EADDRINUSE` | 已经有一个服务器在运行（自启任务？）或其他程序占用 3000：换端口 `scripts\start-windows.bat --port 3001` |
| 朋友打不开页面 | 防火墙规则 / 网络类型（1.2）；确认用的是 `LAN` 地址而不是 `localhost`；访客 Wi-Fi 常开启「AP 隔离」；不在同一网络请看第 2 节 |
| 画面是占位图、没有声音 | 素材没下完：重新运行 `node tools/setup.mjs`（会续传）；缺失明细在 `.cache/assets-report.json`。默认仅原始源和 jsDelivr；可用 `--asset-source=mirror` 手动开启前缀镜像（见上文） |
| 素材下载很慢 / 失败 | 网络问题可随时中断，重新运行会跳过已完成的文件；`node tools/fetch-assets.mjs --concurrency=4` 降低并发。有文件没下载成功时，素材清单 `data/assets.json` 保持不变（脚本列出缺少的条目并以非零状态结束；游戏里缺的图片用占位图，缺的声音不播放），重新运行即可补齐 |
| 表情显示成默认图标、「玩法说明」只有文字要点 | 素材没下载完整：重新运行 `node tools/setup.mjs`（表情和教程图随其他素材一起从公开镜像下载，不需要客户端）；缺失明细在 `.cache/assets-report.json` |
| 本地提取失败 | 游戏照常运行，只是第 6 节表格里的几样换成替代样式。确认客户端已下载全部资源；Python 版本太新导致依赖安装失败时，安装 Python 3.12 后删除 `.venv-extract` 再运行 `node tools/setup.mjs --local` |
| 3D 棋盘没出现 | 需要本地提取的棋盘贴图（`node tools/doctor.mjs` 会显示「3D 棋盘可用」），以及支持 WebGL2 的浏览器。没有客户端的服务器可以从同一版本的整合包复制本地素材（第 6 节） |
| 素材地址里的 `~` 加一串字母数字 | `/assets/~<哈希>/…` 是 0.2.6 起的带版本地址（见第 0 节「网络」），浏览器可以长期缓存，属于正常现象。怀疑它导致问题时，可以用 `SP_ASSET_INDEX=0` 启动服务器临时关闭（清单改回普通地址），并请在 issue 里说明 |
| 想知道开服电脑上传了多少流量 | 浏览器打开 `http://localhost:3000/healthz?traffic=1`（换成你的端口）：`traffic.http` 是服务器启动以来各类内容（`assets` 图片和模型、`audio` 音频、`code` 页面和脚本、`data` 游戏数据和素材清单）发出的字节数和请求数（压缩后的实际字节，`notModified` 是只回了「没变」的 304），`traffic.ws` 是 WebSocket 的线上字节（`wireOut` / `wireIn`，压缩后）和压缩前的消息字节（`payloadOut` / `payloadIn`）。数字只在内存里，重启后从 0 开始；只有本机和局域网（含虚拟局域网地址）的访问能看到，公网访问者（包括经隧道 / 反代转发来的）只拿到普通的 `/healthz`。玩家那边：设置 →「问题反馈」复制的诊断里有一行 `traffic:`，是这个页面从打开起下载的字节数（`cached` 是浏览器缓存直接给的，不占流量；`external` 是其他网站，例如 Google 字体） |
| 断线 | 同盟模拟 10 分钟内、独立模拟 24 小时内（`config.constants.singleReconnectTime`；第一期数据没有这项，24 小时是沿用的便利 [ASSUMED]）用同一浏览器重新打开页面，自动回到原座位。同盟掉线期间按原阵容自动作战、到时自动准备（不会代为购买；想让 AI 代打请用「离开模拟 → 暂离（AI 托管）」）；第二期独立模拟不计时，等你回来。第一期独立模拟的休整与机变按每轮计时，断线后仍可在这 24 小时内回来 |

## 6. 本地客户端素材（可选）

`public/assets/local/` 和 `data/local-assets.json` 来自《明日方舟》客户端（`tools/local-extract`，DESIGN §13）。`node tools/setup.mjs` 检测到客户端时会询问是否提取，之后可以用 `node tools/setup.mjs --local` 重新提取。用 `--game "<安装目录或 …/StreamingAssets/AB/Windows>"` 可指定客户端目录，成功后会记住解析出的资源目录。本库的 `local` 素材分包已提供这类资源。

没有本地素材时游戏照常运行，只是下面几样换成替代样式：

| 内容 | 没有本地素材时 |
|---|---|
| 官方 3D 棋盘（贴图、模型、地图特效） | 2D 棋盘，地块由程序绘制 |
| 各战场的官方场景（沙地等 11 个战场；完整包在提取后带上，精简包和源码可在本机下载并提取，见下） | 3D 棋盘用程序生成的金属地块 |
| 部分官方界面图标与底板：交流按钮和表情面板的边框、暂停面板、装备替换窗口、干员调配界面、队友状态与漏怪标记、模组类型图标等 | 样式相近的替代图形、图标或文字 |
| 灼热 / 炽焰源石虫的官方模型 | 染成橙色 / 红橙色的普通源石虫 |
| 43 个召唤物的官方模型（含第三期下半莫菲丝的卡尔顿） | 召唤物头像（菱形底板） |
| 官方战斗特效（0.3.0「官方特效」：普攻、弹道、命中、状态、阵亡、部署和技能；`extract.py --only fx --fx-set used` 单独提取，约 8800 个文件、磁盘约 190 MB，清单是 `data/local-fx.json`；完整包附带一份，精简包和源码需要本机提取） | 本作自己绘制的特效，设置里不显示「官方特效」 |

表情（6 套 × 6 个）和「玩法说明」的 19 页教程图公开镜像也有：`node tools/setup.mjs` 会和其他素材一起下载（约 21 MB），不需要客户端；有本地素材时优先显示本地的。

**没有客户端的服务器**可从[本库发布页](https://github.com/zhewang448/Stronghold-Protocol/releases)取与服务器代码同版的 `*-local-art.zip` 和 `*-fx-art.zip`，将其中的素材和清单按原路径合并到实例目录。前者包含 `data/local-assets.json`，后者包含 `data/local-fx.json`。停服合并后重新开服并刷新页面。运行 `node tools/doctor.mjs` 可检查本地素材分组、条目数和 3D 棋盘可用性。

**分组对不上这一版提取器的**：`node tools/setup.mjs` 对照当前提取器会写出的分组（`tools/local-extract/extract.py --print-jobs` 里的 `expectedGroups`，不需要客户端）。少了分组，或清单写的条目数和分组里列出的不一致，会提示已有多少个分组、多少项，这一版期望多少个分组（`expectedGroups` 在本库是 88 个，包含独立的 `ui/ep` 分组；字体 `fonts` 和商店图标 `item` 是可选分组，和 `ui/cursor` 一样全量提取会尝试，缺客户端字体或没有匹配到图标时不写这一组，不算提取不完整，`--print-jobs` 也把 `fonts` 标为 `optional`）。缺的不是战场场景时，请用 `node tools/setup.mjs --local` 重新提取。缺的分组如果全是 `scene/`（某个战场，或共用贴图 `scene/tex`），有客户端时改为 `node tools/setup.mjs --scenes`，没有客户端时改为从同一版本的完整包复制 `public/assets/local` 和 `data/local-assets.json`：`--local` 不会下载战场场景。召唤物模型是 0.2.0 新增的提取项（`spine/token/<id>`）；只想补这一项也可以在提取用的 Python 环境里运行 `tools/local-extract/extract.py --only spine/token`（新文件写入 `public/assets/local/spine/token/`，清单里其他条目保持不变）。官方特效清单 `data/local-fx.json` 是另一步，用项目里的 `.venv-extract/bin/python`（Windows 是 `.venv-extract\Scripts\python.exe`）运行 `tools/local-extract/extract.py --only fx --fx-set used`：没有它只记一行「未提取」，不把本地美术算成失败；有了但分组、条目数或版本不对会单独警告。

**各战场的官方场景**（维护者 2026-10-12 起随完整包提供；精简包和源码安装可以在本机下载）：官方棋盘是每个战场一个做好的场景（11 个战场，其中 9 个是沙地）。提取不全（少了某个战场，或少了共用贴图 `scene/tex`）时，setup 不会把它报成已完成，而是提示已有多少个战场、这一版期望多少。分组都在、但每个战场清单里的 `scene` 记录（kind 为 Scene）不是这一版 `--print-jobs` 的 `scenes.version` 时，同样不算完成：有客户端请重新运行 `node tools/setup.mjs --scenes` 一次，没有客户端则从同一版本的完整包复制。`scene.json` 的网格版本不变，旧场景在重新提取前仍能显示。有客户端时请用 `--scenes` 补；没有客户端时改为从完整包复制，不提示 `--scenes`。已经有一部分战场时，直接回车或等待不会从客户端提取，回答「是」也不会；只有 `--scenes` 或 `--yes` 会。分组都在、只是清单里的场景版本旧了时，仍是这一句提问（默认否，回车和等待不提取）。回答「是」会像第一次一样下载并运行 `extract.py --only scene`；回答「否」会记住，之后不再问。场景包只在赛季开放期间随客户端分发，赛季外的客户端里没有。仓库不存放这些官方文件。有客户端的电脑可以 `node tools/setup.mjs --scenes`（询问或强制下载并提取；`--no-scenes` 跳过）。也可以分两步：`python3 tools/local-extract/fetch_scenes.py`（从官方 CDN 下载赛季版本 `26-04-13-12-31-42_e9b560` 的 33 个场景包，共 22,801,308 字节，放进 `.cache/official-scenes/`；`--list` 只看清单不下载），再用提取环境的 Python 运行 `tools/local-extract/extract.py --only scene`（材质和贴图仍取自本机客户端；`--game` 可指定客户端目录）。没有 Python 3.8+，或 UnityPy / lz4 / Pillow 没装好时，setup 只提示并继续，3D 棋盘用金属地块。没有客户端时贴图取不出来，从同一版本的完整包复制 `public/assets/local/` 和 `data/local-assets.json`。作者估计每个场景在进对局时另下载约 2–7 MB，各场景共用贴图约 3 MB；本机没有跑过提取，完整包因此增加的解压体积没有实测。

**场景文件分段**（提取时，默认不分段）：发布包允许单个文件到 256 MiB，所以默认每个战场仍是一个 `scene.bin`。资源包把单个文件卡在大约 16 MB 时，提取前设置 `SP_SCENE_PART_BYTES`（建议 `15000000`）。它必须是整数，且 `0 < n ≤ 15000000`；空着或不设置就是一个文件。设了之后，超过这个大小的场景写成 `scene.bin`、`scene1.bin` …，`scene.json` 里用 `binParts` 列出各段长度。分段时整份场景不超过 60,000,000 字节、不超过 256 段；写错（不是整数、超出上限、场景装不下）会直接报错，不会悄悄退回一个文件。旧页面只读 `scene.bin`，分段后的场景要配同一版页面。重新提取、段数变少时，多出来的 `sceneN.bin` 会删掉。

**3D 棋盘贴图的下载量**：每位玩家进入对局时都要从开服的电脑下载 3D 棋盘的 12 张贴图。提取时会给这 12 张各写一份 WebP（颜色贴图有损、质量 95，法线和数据贴图无损），清单里列的是 WebP，同名 PNG 留在旁边给裁切工具和 setup 用。这部分下载量从约 6.7 MB 降到约 2 MB，网速慢的远程联机最明显。只有 PNG 的本地素材（例如在这一改动之前提取的）可以用提取时的 Python 环境运行 `tools/local-extract/extract.py --webp` 就地补上，只需要 Pillow，不需要客户端。

**「玩法说明」教程图的下载量**（0.2.6 起）：本地提取的 19 页教程图每页 1.2–1.5 MB，玩家每翻一页都要从开服的电脑下载。提取时同样给每页写一份 WebP（有损，质量 90，放大两倍对比看不出差别），清单列 WebP，PNG 留在旁边；19 页合计从约 25.6 MB 降到约 4.2 MB。看说明时只预载下一页（以前前后两页都预载）。已经提取过的同样用 `tools/local-extract/extract.py --webp` 补上。

## 7. 打包发布（维护者）

在源码仓库中用 `tools/package.mjs` 构建。先核对 `package.json` 中的基础游戏版本和 `server/release-version.js` 中的扩展标签。源码目录与输出目录必须互不包含。工具用 Git 索引选择玩家文件，`--allow-dirty` 只放宽已跟踪文件的检查，无法自动纳入新增的未跟踪模块。

完整包和 Lite 构建后会解压到临时目录并启动本地服务，检查健康页、首页、Pixi 和扩展版本号。增量包会对每个 `--from` 基线单独验证。日志在压缩包旁，后缀为 `.smoke.log` 或 `.base-1.smoke.log` 等。可用 `node tools/package-smoke.mjs <发行包.zip> [旧包.zip或旧版目录]` 复查。`--dry-run` 和 `--no-install` 不启动服务。

完整包用于生成独立素材分包和比对更新。扩展版完整包、Lite、增量包与更新索引均直接按完整发行标签命名，无需手动改名。将要发布的附件集中到独立目录，按[分包流程](#本库控制台的增量链与素材分包)生成素材分包，签名后在同一目录复核。检查会拒绝空清单、重复名称、缺件、未签名的目标附件和内容不符的文件。标题页导入示例单独存放。

从 `v0.4.2-extended.7` 起，common-art 和素材索引需包含 `data/assets.json` 的 `audio.sfx.ui` 中 `teamUpgrade`、`teamPerfect`、`teamOut` 对应的三条头像原音。制作增量包时按基线核对新增和变更的文件。

发布完整包和增量包时加上 `--require-local-art`，核对 `data/assets.json` 声明的召唤物模型能否从 `data/local-assets.json` 解析。旧版 `v0.4.2-extended.1` 至 `.5` 的本地素材分包缺少卡尔顿（#32）。制作修复包时需重新生成 `local` 分包和素材索引，并确认增量包也包含更新后的清单和 `spine/token/token_10073_morphs_ghost/` 下的三个文件。

从 `v0.4.2-extended.5` 的素材目录准备发布时，请先按[上游完整包核对步骤](ASSETS.md#checking-an-extended-installation-against-upstream-v042)补齐界面图、音频和特效。重新生成 `common`、`local`、`fx` 分包和素材索引，检查更新包包含相应清单、特效索引和新增文件。仅更新程序无法补齐旧安装的素材。

```bash
npm run package -- --dry-run --list   # 只检查：列出每个文件和大小，不写任何文件（精简包加 --lite）
npm run package -- --require-local-art --out <目录>        # 完整包 Stronghold-Protocol-<发行标签>-assets.zip
npm run package:lite -- --out <目录>   # 精简包 Stronghold-Protocol-<发行标签>-lite.zip
npm run package -- --require-local-art --update --from <旧版本的完整包>[,<…>] --out <目录>   # 更新包 Stronghold-Protocol-<发行标签>-update.zip
node tools/package.mjs --assets --out <目录>   # 素材包 Stronghold-Protocol-v<版本>-import.zip（给「导入素材包」用，不放进 Releases）
node tools/package.mjs --theme-packs --out <目录>   # 主题包 Stronghold-Protocol-v<版本>-theme-ac_s_closur.zip（给「界面主题 → 导入主题包」用，不放进 Releases）
```

完整包在打包机已经提取战场场景时带上 `public/assets/local/scene/`（`--dry-run` 摘要里的 `battlefield scenes` 一行）。还没有提取时完整包仍能打，棋盘用金属地块。要带上 11 个官方场景，先运行 `python3 tools/local-extract/fetch_scenes.py`，再用提取环境的 Python 运行 `tools/local-extract/extract.py --only scene`（或 `node tools/setup.mjs --scenes`），然后再 `npm run package`。精简包不带场景。`.cache/official-scenes/` 在拒绝名单里，不会打进任何包。`tools/local-extract/scenes.py` 和 `fetch_scenes.py` 必须先提交：打包读的是 `git ls-files`，未提交的脚本不会进玩家包。

- **打进去的**：`git ls-files` 里的 `server/`、`shared/`、`data/`、`public/`（`public/dev/` 仅允许 `isDevToolResource` 列出的项目）、`packs/`（随仓库提交的内容包；只在本机安装、没提交的不打进去）、`plugins/`（只允许 `README.md`、`AGENTS.md` 与 `_template/`，即使误跟踪服主插件也不打进去；服务器自己放进去的插件不会提交，也不打进去，见 [PLUGINS.md](PLUGINS.md)）、启动脚本、玩家会运行的工具（setup、vendor、fetch-assets 与 `tools/assets/`、doctor，以及 setup 调用的 `tools/local-extract/` 和 `crop-board-atlas.mjs`）、`tools/plugin.mjs`、`schemas/`、插件作者文档（`docs/PLUGINS.md`、`docs/PLUGIN-GUIDE.md`、`docs/PLUGIN-DSL.md`、`docs/PLUGIN-API.md` 与目录示例）、`test/helpers/battleHarness.js`（作者测试使用，只依赖包内的 server/shared）、`RUNTIME_RESEARCH` 指定的运行时数据表（干员、敌人、地图、素材、皮肤、海报、动态立绘和新增干员语音等）、`package.json` / `package-lock.json`、许可证与说明（`LICENSE`、`NOTICE.md`、`THIRD-PARTY-NOTICES.md`、`README.md`、`CHANGELOG.md`）、`PLAYER_DOCS` 指定的玩家文档、`docs/img/features/` 功能截图、`docs/img/theme-guide/` 主题配图和 `docs/examples/ui-theme-demo/` 主题示例。然后在临时目录里生成 `packs/index.json`（打进去的语言包和内容包的列表，供纯静态托管使用；服务器自己会实时列出，见 [PACKS.md](PACKS.md)），再 `npm ci --omit=dev` 装上运行依赖和 `public/vendor`（含沙箱必需的 SES / Acorn 及其浏览器文件，玩家无需另装）。完整包再加上 `data/assets.json` 列出的素材、`public/fonts`，以及本地提取的 `public/assets/local/` 和 `data/local-assets.json`——但 `public/assets/local/fonts/`（`tools/local-extract/fonts.py` 提取的官方字体）和暂存 `data/local-assets.json` 里的 `fonts` 组都不进任何包（`FONT_ART_PREFIX` / `dropStagedFonts`），发布机做过本地提取也不会随包带出，运行端缺这些字体时退回系统字体。磁盘上有、清单却没列出的文件不打进去（例如 0.2.0 移出自选的焰狐龙梓兰的旧素材）。日文干员语音（`audio.voiceJp`，`public/assets/audio/voice/jp/` 的 2674 个文件，约 85 MB，zip 后约 76 MB）默认也打进完整包；`tools/package.mjs` 里的开关 `FULL_ZIP_JP_VOICE` 改成 `false` 时，完整包（以及由它比较出的更新包）不带这些文件：玩家首次启动时 setup 会像精简包那样下载它们，下载完成前选「日本語」会播中文语音，更新包也不会删除玩家已有的日文语音。英语、韩语和本土语言配音（`audio.voiceEn` / `audio.voiceKr` / `audio.voiceNative`）同样默认打进完整包（5712 个文件，约 169 MB，zip 后约 157 MB）；开关是 `FULL_ZIP_OPTIONAL_VOICE`（`tools/package.mjs`，默认 `true`）。改成 `false` 时完整包不带这些文件，玩家首次启动时 setup 再下载，下载完成前缺的那一句播中文，更新包也不会删除玩家已有的这些配音。
- **不打进去的**：`test/` 除上述作者助手外的文件、维护用的工具（数据构建、golden、botbench、i18n、导入检查、本工具等）、`scripts/make-windows-bundle.mjs`（Windows 便携包，见 [WINDOWS.md](WINDOWS.md)）、其他文档、研究笔记、`docs/img/features/` 和 `docs/img/theme-guide/` 之外的文档配图、`handoff/`、`.github/`、`types/`、lint / 编辑器 / Docker 配置。和 0.1.x 的整树打包（全部跟踪文件加上 `public/assets` 的全部内容）相比，0.2.0 的完整包少了约 640 个文件、解压后小约 26 MB，zip 小约 8 MB。
- **打包前的检查**（`--dry-run` 也全部做一遍）：拒绝名单（`pv`、`review`、`.cache`、`.claude`、`.git`、`logs`、`.env`、`scripts/service.env.cmd`、`handoff`、`test` 除精确允许的作者助手外、服主自己的插件、`plugins/_dist/` / `_moved/` 等）；每个打进去的模块的相对导入、玩家用的 npm 脚本（start / setup / doctor / launch / postinstall / vendor / assets）都指向包里的文件；完整包里 `data/assets.json` 和 `data/local-assets.json` 列出的文件都在（本地提取的字体除外：它们不进包，见上一条；缺了先运行 `node tools/fetch-assets.mjs`）；没有只差大小写的两个路径；包里的文件（二进制素材也查）不含个人目录路径（`/Users/…`、`C:\Users\…`、`/home/…`）或本机的账户名（运行时从系统读取；`SP_PACKAGE_SCAN_USER=0` 跳过这个账户名，`SP_PACKAGE_SCAN_NAMES=a,b` 可以再加名字）；打进去的已跟踪文件没有未提交的改动（重新生成的 `data/assets.json` 要先提交）。有任何问题都会列出原因、以非零状态结束，不写 zip；正式打包时还会核对临时目录里的文件和计划完全一致。
- **玩家包里的脚本和文档链接**：临时目录里的 `package.json` 只留下每条 `node <文件>` 都指向包内文件、并且至少指出一个文件的脚本（`start`、`dev`、`setup`、`doctor`、`launch`、`postinstall`、`vendor`、`assets`）。`test`、`golden`、数据构建、lint、本工具等不留，避免玩家运行 `npm test` 时在没有测试文件的情况下得到「0 个测试、成功退出」。`README.md`、`CHANGELOG.md`、`NOTICE.md`、`THIRD-PARTY-NOTICES.md`、`docs/PLAYING.md`、本文、插件参考和作者指南里，指向包内没有的文件的相对链接改成该版本 GitHub 标签上的同一路径（基础游戏版本匹配时使用当前扩展标签。图片用 `raw`，其余用 `blob`）；`../../releases/latest` 改为仓库的 Releases 地址。源码仓库里的这些文件仍是相对链接。
- **MANIFEST.json**：三种包的根目录都有（`npm ci` 之后写入）：除素材（`public/assets/`、`public/fonts/`、`data/assets.json`、`data/local-assets.json`、`data/local-fx.json`，归 setup 管）以外每个文件的大小和 sha256，同一版本的三种包内容相同。`npm run doctor` 和更新包的启动检查（`server/update.js`）用它核对安装。 `runtimeTools` 列出服务入口、插件校验进程和安装、恢复助手依赖的工具与脚本。预检会在加载应用前核对这些文件。旧清单缺少该字段时，使用已知运行依赖列表。
- **增量更新包**：`--from` 后面列出**此次支持升级的每个旧版本完整包**（完整 ZIP 或未修改的解压目录，可用逗号分隔或写多个 `--from`。只有 Lite 和分包时，先在新目录合并同版程序与全部素材，不要混用其他版本或已运行的实例），例如发布 0.2.2 时 `--from Stronghold-Protocol-v0.2.0.zip,Stronghold-Protocol-v0.2.1.zip`。工具照常构建完整包的临时目录（`npm ci` 等），逐个文件（大小 + sha256）和每个旧版本比较：和任何一个旧版本不同、或旧版本没有的文件都打进去，所以一个更新包能覆盖在列出的每个版本上；旧版本有、新版本没有的文件记进 `UPDATE.json` 的 `removed`（连同各旧版本里的 sha256，玩家那边只删内容一致的文件；只差大小写的同名文件和 `.env` 之类的本机文件名不删，摘要里会列出）。旧版本必须比当前版本旧、带素材（不能是精简包或更新包）、每个版本只给一次，`--dry-run` 只读取并检查旧版本。更新包里还有新版本的 `MANIFEST.json` 和 `UPDATE.json`（适用的旧版本、文件数、字节数、文件列表和 `removed`），同样经过拒绝名单和个人信息检查；摘要列出和每个旧版本相比改动 / 新增 / 删除的文件数和更新包里各类文件的数量。发布时在 Releases 说明里写明更新包适用的版本（即 `--from` 列出的版本）。0.3.0 至少以 0.2.6 完整包为基线；新增的插件模块、Schemas、作者工具、模板、SES / Acorn 与前端库都会作为新增或改变的文件进入更新包。删除列表以实际基线比较为准，不要凭开发过程里曾出现过的页面名手写。`--keep-stage` 保留更新包目录和完整包的临时目录（`<目录>/Stronghold-Protocol-v<版本>-update/` 里的 `Stronghold-Protocol/` 和 `.full/`）。
- **素材包**（`--assets`，0.3.0 起，可选）：给标题画面「导入素材包」用的范例，只含这个版本导入时能收下的美术——`data/assets.json`、`data/local-assets.json`、`data/local-fx.json` 列出的文件（本机提取的官方字体留在本机），按打包机上的语音和官方特效开关取舍，和完整包一致；不含清单本身（浏览器读的是服务器上的清单）、清单没有列出的本地提取残留文件，也不含任何代码。zip 里只有一个文件夹 `Stronghold-Protocol-v<版本>-import/`，里面是 `public/assets/…`、`public/fonts/…` 和中英文说明 `README.txt`（是什么、对应哪个版本的清单、怎么导入；其他版本的服务器上，内容变了的文件校验不符、不会收下）。每个路径都带 `public/`，导入时整包按同一个前缀识别；说明文件是导入结果里唯一「跳过」的文件。打包前做和完整包相同的检查：清单列出的文件都在、没有只差大小写的路径、个人信息扫描（素材也查）、`data/assets.json` 已提交（`--allow-dirty` 跳过这一项）、开发版本要加 `--allow-dev`；`--dry-run [--list]` 只检查、不写文件。不运行 `npm ci`，也没有 `MANIFEST.json`。素材包要和发布的完整包用同一份素材来打：打包后又重新提取过本地素材（例如官方特效）就要重打，改过的文件在别人的服务器上会校验不符；本地提取的那部分（场景、官方特效等）也只对提供同一份提取结果的服务器（这个版本的完整包）有效，自己从其他客户端版本提取的服务器会拒收这些文件，其余照常导入。0.3.0 的素材包是 30936 个文件、990 MB，zip 约 711 MB。素材包**不附在 GitHub Release 上，也不提交到仓库**：维护者可以把它放到网盘等处另行提供下载。
本库的完整包与素材包继续保留打包机已安装的可露希尔主题。另可运行 `node tools/package.mjs --theme-packs` 生成独立导入包，在「设置 → 界面主题」导入，供未安装主题的服务器使用。导入只保存在当前站点的浏览器；服务端同名主题优先。此处与上游默认扣除可露希尔的发行安排不同，具体取舍见 [0.4.0 增量适配](UPSTREAM-V0.4.0-20261115.md)。
- **需要**：已下载素材的仓库（完整包）——打包前先联网运行一次 `node tools/fetch-assets.mjs`，补齐清单计划但本机还没有的素材（清单只列出磁盘上有的文件，打包工具看不出缺了哪些；`data/assets.json` 有变化就先提交）；能访问 npm 的网络（`npm ci`）；`zip`（或 bsdtar 的 `tar`，Windows 10 起自带）；更新包还要之前各版本的完整包（工具自己读 zip，不需要 `unzip`；Releases 上可以重新下载）。`--out` 默认是系统临时目录下的 `stronghold-protocol-release`，不能在仓库里面；`--force` 覆盖已有的 zip，`--keep-stage` 保留打包用的目录供检查。

## 8. 插件：服主策略文件（0.3.0 起）

插件放在 `plugins/<id>/`（见 [PLUGINS.md](PLUGINS.md) §2）。房主在房间的「插件」面板里开关：外观插件只换画面和声音，对局仍是原版；**改变玩法的插件**（数据 / DSL，以及显式启用的脚本）让这个房间玩一套自己的内容组合，每位博士的页面都会下载并逐字节校验，对局标为「非官方」，默认不计入统计总览（PLUGINS.md §11）。

房间能用哪些插件由服主决定：在 `plugins/` 里放一个可选的 `config.json`（和服务器自己的插件一样不会提交、不会被更新覆盖）。没有这个文件、且未开启脚本执行时，就是下面的默认值：

```json
{
  "rooms": "host",
  "default": [],
  "allow": ["*"],
  "classes": { "cosmetic": true, "content": true },
  "limits": { "maxSets": 4 },
  "allowIncompatible": false
}
```

| 字段 | 含义 |
|---|---|
| `rooms` | `"host"`：房主自己选插件（默认）；`"fixed"`：每个房间都固定用 `default` 里的插件，房主不能改；`"off"`：房间只玩原版（玩家在「设置」里给自己开的外观插件不受影响，它们不会进房间） |
| `default` | 新房间一开始就开着的插件 id（默认没有：原版） |
| `allow` | 房间可以用的插件：`["*"]` 全部，或列出 id |
| `classes` | 关掉某一类：例如 `{ "content": false }` 只允许外观插件；`classes` 按项覆盖默认值：默认允许 cosmetic/content；开启 sandbox 时再默认允许 script，trusted 模式再默认允许 trusted。其他未列出的类别不允许。ui 只供个人开启，不进房间组合 |
| `limits.maxSets` | 同时运行的「改变玩法」内容组合上限（0–64，默认 4）；超过时房主会看到「本服务器同时运行的插件组合已达上限，请稍后再试」 |
| `allowIncompatible` | 为其他游戏版本制作的改变玩法插件默认不能启用；设成 `true` 时大厅放行（房间里会提示）——但目前内容组合的构建本身仍会拒绝这类插件，所以暂时还开不了（DESIGN §32.6 待办）。外观插件只提示，不拦 |
| `allowDownloadHosts` | 按地址安装时额外允许的主机（字符串数组，默认没有）。一项是主机名（任意端口），或 `主机:端口`，IPv6 写成 `[地址]` 或 `[地址]:端口`。没有通配符。点名的主机才可以不是公网地址、才可以用 443 以外的端口。目录文件自己不能往这份名单里加。这个字段不参与房间策略；写错或文件坏了就当作没有额外主机，公网 https 下载不受影响。也可以用环境变量 `SP_PLUGIN_DOWNLOAD_ALLOW`（逗号分隔），和文件里的名单一起生效 |

- 环境变量 `SP_PLUGINS=off|host|fixed` 优先于文件里的 `rooms`，例如 `SP_PLUGINS=off npm start` 临时让所有房间只玩原版。
- 文件改了不用重启：房主下一次操作时（最多每秒检查一次）按新内容生效。写错的字段保持默认值，并在服务器日志里提示一次（`[plugins] …`）。
- 用了改变玩法插件的房间，对局在单独的子进程里运行（每套内容组合一个，同一组合的房间共用）：开发机实测子进程启动约 0.2 秒，载入数据和对局代码后约占 117 MB 内存（RSS），每个的堆上限 768 MB，最多同时 4 个，空闲 10 分钟后自动结束。子进程卡死（10 秒没有心跳）、崩溃或内存用尽时，只结束这套组合的对局，房间回到大厅并提示原因，服务器和其他房间不受影响。
- `SP_MATCH_HOST=worker` 改用 worker 线程（在服务器进程里运行，不另起 Node 进程）。**公网服务器不要用**：在 Node 22 上实测，worker 线程里一次性的超大分配用尽内存时，会让**整个服务器进程**退出（`FATAL ERROR: … Allocation failed`，退出码 134），原版房间也一起断开；子进程同样的情况只结束子进程。默认就是子进程（DESIGN §32.6）。
- `http://localhost:3000/healthz` 的 `content.sets` 是当前在用的改变玩法内容组合数。
- 按地址安装（[PLUGINS.md](PLUGINS.md) §17）只接受公网 https 的 443 端口，并且必须校验 zip 的 SHA-256；服务器下载后先检查再放入 `plugins/`，不执行包里的任何代码。内网、本机、链路本地和 `.local` 默认拒绝，重定向到这些地址或离开 https 也会拒绝。一次等待包含正文，不是每一跳重新计时。服主要放行某个主机，写在上面的 `allowDownloadHosts` 或 `SP_PLUGIN_DOWNLOAD_ALLOW` 里。
- 有人反馈问题时，诊断信息里的 `content:` 一行写着房间用的内容（`MODDED cs=… plugins=…` 表示开了改变玩法的插件），问题模板也会问「是否开了插件」。插件房间的问题请先找插件作者，并尽量在原版里复现。


### 测试控制台（0.3.1）

从本机或局域网打开插件工作台，使用启动窗口里的同一把钥匙，点击顶栏「测试控制台」；也可访问
`/studio/console.html`。它沿用工作台的访问限制，不新增端口。`SP_STUDIO` 默认是局域网（`lan`：本机和局域网都能开工作台；写了认不出的值也按局域网）。`local` 或 `loopback` 只允许本机回环。`off`、`0`、`false`、`no` 关掉工作台（不区分大小写）。`SP_STUDIO_HOSTS` 是额外允许的 Host 名，逗号分隔，会转成小写；用来放行本机上的名字（例如内网域名），不放行公网地址。
场景在服务器校验，战斗在浏览器运行，不创建对局、不记战绩，也不修改普通房间。场景只保存在浏览器，
需长期保存或迁移时下载 JSON。操作见 [插件新手指南](PLUGIN-GUIDE.md#测试控制台)。

战斗沙盒只跑一场战斗，不创建房间。完整对局的测试房间默认关闭。

开启：环境变量 `SP_TEST_MODE=1`，或启动脚本 `scripts/start.sh --test-mode 1`（`scripts\start-windows.bat` 同样）。
不带取值的 `--test-mode` 等同于 `--test-mode 1`。取值 `off` / `1` / `force`。`off` 会去掉继承来的变量。`1`（以及 `true` / `yes` / `on` / `local`）在明确的本机或局域网地址上生效。默认绑定 `::` / `0.0.0.0` 时，看这台机器的网卡：非内部地址都是回环、私网（含 CGNAT `100.64.0.0/10`）、链路本地或 IPv6 ULA 时，按局域网接受 `1`（[ASSUMED] 路由器上的端口转发和写明局域网地址一样，由服主自己负责）。任一公网地址，或监听地址本身是公网，则 `1` 不开启，启动脚本和服务器日志用中文说明：仅本机用 `--host 127.0.0.1`，局域网用 `--host <局域网IP>`，要在公网监听上开则用 `--test-mode force`（或 `SP_TEST_MODE=force`）。`force` 在公网监听上仍会警告。写了认不出的值（例如 `forced`）保持关闭，并在启动时警告。
经公网反代转到本机回环的，仍按公网部署处理：进程只看自己绑定的地址和本机网卡。地址还不知道时（还没绑定）一律不开。没写这个变量就是关闭，欢迎消息里没有 `testMode`，大厅不显示「测试房间」，任何测试请求都拒绝。
服务器已经在运行时，`--test-mode` 不会改它，要先停掉再开。

谁能用：只有房主能建测试房，也只有当时的房主能下测试指令。同盟测试房可以有其他人，加入或观战前必须确认「测试」提示，最近房间入口和房间卡保留标记，指令仍只有房主能发。普通房间不能在开局前或对局中改成测试房。观战席不能发。

指令走对局自己的操作（加资金、获得棋子和装备、开回合、商店刷新、升级、悬赏、选策略、休整倒计时），不另写一套规则。可以改资金、把内容里有的棋子 / 装备 / 所属召唤物拿到手牌、改自己的目标生命、改领袖池生命和队伍生命、跳到某一回合或阶段、指定下一次商店、关掉或恢复阶段计时、设置盟约额外人数来激活盟约并叠到指定层数、换策略、升一级调度中心、加一条悬赏、替自己选一张机变。数量和 id 不对就拒绝，不会悄悄改成合法值。过长的 id 或字符串同样直接拒绝，不会裁短，也不会写进输入日志。每种指令 10 秒内最多 8 条，房客和观战席的尝试也计入，并且先计数再记审计。目标生命已经是 0 时，跳回合会按结算同样的方式淘汰；场上没有存活玩家就结束对局，不再进入新回合。生命写成 0 本身不立刻淘汰，下一场战斗仍会进入结算。跳进隐藏首领回合时，如果队伍生命还没合并过，会按决战开始时的方式合并。

记下什么：每一条送达测试对局的指令（包括拒绝）都进 `[test-audit ROOM]` 日志（谁、哪条、调度器时间、成功或错误码），局内面板能看到最近的记录。结算和回放带「测试」以及成功执行了几次。测试结果和退出都不保存到本地对局记录。服务端不授予称号、奖杯或奖励，统计、成就、徽章和卫戍认证也不算它；没有「含测试对局」开关。标记由服务端创建，不接受客户端更改。

此外，`[test-input ROOM]` JSON 日志记录初始配置、平台输入和实际触发的计时回调。被时间片切开的回调额外记下走了多少步，重演按这个步数停下，不再读墙钟。一局日志最多 4096 行；写满后该局标成不能重演，日志以一条 capped 记录结束，而不是悄悄截断。保留同一局从 init 开始的完整日志，使用同版本和同内容集的 `server/match/testReplay.js` 离线重演；它不是客户端接口。日志由原有服务端 logger 输出，不单独开文件。房间可复用，按 init 行区分局次。真实调度器上的测试局仍用 8 毫秒的机器人休整和服务器战斗时间片，虚拟时间才不限。

测试指令只改当前房间里房主自己的席位，不到别的房间、别人的私人状态、服务器文件或插件脚本。战斗沙盒仍只在浏览器里跑，不写服务器对局。官方 3D 场景和特效仍依赖第 6 节的本地素材。

## 9. 脚本沙箱与 CSP（0.3.0 起）

`SP_PLUGIN_SCRIPTS=sandbox` 开启 script 类的 SES 沙箱执行，默认关闭；trusted 类遵循第 10 节的原生执行门槛，永远
不进入此沙箱。用启动脚本开服时也可以不设环境变量，直接加参数：`scripts/start.sh --scripts sandbox`、
`scripts\start-windows.bat --scripts sandbox`；Windows 上双击 `scripts\start-windows-sandbox.bat` 等于后者（参数取
`off` / `sandbox` / `trusted` / `trusted-force`，`off` 会去掉继承来的环境变量；服务器已经在运行时参数不生效，要先停止它）。此开关允许公网部署，要求有效 lock 和全部文件字节一致，但不要求 trusted pin，也不要求逐人同意
（维护者 2026-10-14 确认）。房间标「脚本（沙箱）」；同一 SDK、描述符与预算已接通，不降级执行。所有玩法插件的浏览器战斗都在专用 Worker 中，卡死看门狗默认 2 秒。
首次应用未缓存的脚本时，每个插件的注册探测默认最多 5 秒，大厅（含原版房间）可能短暂停顿；`SP_SCRIPT_PROBE_MS` 可设为 500–60000 毫秒，慢机器可提高。成功与失败都会缓存，文件或设置变了需重新探测。
沙箱脚本服务器宿主强制子进程，忽略 `SP_MATCH_HOST=worker`；Node 22 `--permission` 只开放安装目录读取，没有写文件、
起子进程、起线程或原生扩展权限，通过 JSON IPC 收取内容，保留现有内存上限和心跳看门狗。

Node 22 权限模型不是恶意代码安全边界，且不限制网络。SES/V8 逃逸后仍可能访问内网、安装目录和已打开的文件描述符；
安装目录内指向外部的符号链接可能扩大可见范围，也可能被 Node 的真实路径权限检查拒绝。`node_modules` 必须实际装在安装目录里，不要链接到外部目录，否则沙箱可能无法加载 SES / Acorn。建议用低权限用户，最好部署在限制出站/内网访问、内存与 CPU 的容器中
[ASSUMED]。不要把启用沙箱等同于可以安全运行任何来源的插件。官方说明见
[Node 22 permissions](https://nodejs.org/docs/latest-v22.x/api/permissions.html)。

整站默认发送 CSP，覆盖主页、开发页面和 `/studio/`；importmap 用精确内容的 SHA-256 放行，页面没有 unsafe-eval。
字体保留 Google Fonts 域名，样式允许 unsafe-inline，图片允许 data/blob，媒体允许 'self' 和 blob:（玩家在本机选的大厅视频背景和
大厅音乐的时长检查，不加远程来源；反向代理不要拦截 blob: 媒体），WebSocket 与同源连接以及 blob Worker 保留。
Pixi 使用无动态求值的 uniform 适配器。服主可设 `SP_CSP=off` 关闭整站策略 [ASSUMED]；界面插件 `/p/` 和
模拟 Worker 自己的 CSP 不随此开关关闭。整站 connect-src 仅保留 'self'，现有同源 WebSocket 仍可连接。反向代理应保留 CSP 响应头，不要额外叠加会阻断 importmap 或 Worker 的策略。
Worker 响应单独允许 unsafe-eval 供 SES evaluate 使用，并设 `connect-src 'none'`。
受信任页面脚本从同源 `/cs/<cs16>/scripts/<id>/<entry>` 下发，先校验描述符与响应字节，再原生 import；
无需给页面 script-src 加 data:、blob: 或 unsafe-eval。script 与 trusted 混合组合整体按受信任处理，逐人同意。

CSP 和沙箱在 Chrome 里有浏览器测试（`SP_E2E=1 node --test test/ui/sandbox.e2e.test.js` 及 DESIGN §32.11 列出的套件）；
Firefox 和 Safari 还没有专门测过，遇到问题请附浏览器版本反馈。

## 10. Trusted script plugins（原生受信任执行，实验接口）

Scripts are off by default. After reviewing every file, pack the plugin and set `SP_PLUGIN_SCRIPTS=trusted`.
In `plugins/config.json`, add `"trusted": { "<id>": "<SHA-256 of plugin.lock.json>" }`. The exact lock and every
file must match; repack and repin after edits. The catalogue still lists disabled scripts with a refusal reason.

Bind to an explicit loopback or private LAN IP. Public addresses and wildcard listeners (`0.0.0.0`, `::`) refuse
trusted code; `SP_PLUGIN_SCRIPTS=trusted-force` explicitly overrides this [ASSUMED name]. The check uses the listening
address, never a request's address. If a public reverse proxy fronts the server, make the same public-deployment
`trusted-force` decision even when the listener is on a loopback address. Existing room class/allow policy still applies.
All numeric spellings of IPv6 zero, IPv4 0/8 and IPv4-mapped equivalents are refused;
the actual address returned after binding is checked again, and any refused trusted service is killed and reaped.

This executes native third-party code: it can control a player's whole game page, and server code can access the
server account's files and network. The lexical “sandboxable” label is not isolation. Every seated player must accept
the current content hash before starting; a red banner stays visible. Unconsenting spectators receive data/snapshots
only. Infinite loops in the page are not stopped by P3a's action budget. Use only code all participants trust.

Gameplay code always runs in a match child, including bots and SP_VERIFY; it never runs in the main server.
Experimental trusted server entries use a separate child and become active at startup. Restart to change/revoke those
entries; end an active match to revoke its already pinned snapshot. Activation/request timeouts (5 s), startup failures
and shutdown use SIGKILL and wait for that child to exit. Its 128 MB old-space heap limit is not a total memory or
subprocess sandbox. Health extensions are limited to 16 KiB of UTF-8 JSON per plugin.

Composition keeps the synchronous C1 interface: an uncached registration probe pauses the lobby for up to 5 s per
plugin (`SP_SCRIPT_PROBE_MS`, 500–60000: raise it on a slow machine, where starting the engine and SES takes longer),
including vanilla rooms — once per plugin version and settings, since results are cached. Probes use SIGKILL and cache successes/failures by plugin, lock, source descriptor and
settings (256 recent results). The explicit local `node tools/plugin.mjs test <id>` command authorizes execution
without server mode or trusted-pin checks; it is not evidence that those files match the production pin.
Full SDK, pinning, consent and limitations:
[PLUGINS §13](PLUGINS.md#13-scripts-p3a).

Node 22 的 `--permission` **不限制网络**（TCP/UDP/DNS/监听均可能可用）。安装根内指向外部的符号链接也会
扩大可读范围：不要在安装根中放此类链接，包括外链 node_modules、npm link 和配置/存储链接。建议使用容器或
网络命名空间限制出站与内网访问，并设置 OS 内存/CPU 限额。父进程已对日志、启动错误、发送帧、RPC 回复等 IPC
做形态和长度复核（DESIGN §32.11），但 Node 在复核前已解码 IPC，不能据此声称免疫内存炸弹或消息洪泛。

## 11. 六版本开放与部署配置

本扩展分支默认开放第一期、第二期、第三期各自的上半和下半，共六个玩法版本。大厅默认选中第三期下半（`act3autochess@V3_1_1`）。省略版本字段的旧对局仍表示第二期下半（`act2autochess`）。大厅可自行选择，已有房间仍通过房主提案与真人一致投票切换，不会因默认启用列表改变而强制切版。`SP_VERSIONS=act2autochess` 可恢复单版部署，也可指定版本 id 的逗号列表；`SP_VERSIONS=all` 与当前默认一致。`SP_VERSION_DEFAULT` 必须属于启用列表，`startServer({ versions })` 显式选项优先于环境变量。历史版使用隔离宿主，仅首次开局启动，受 `SP_MAX_VERSION_HOSTS` 限制。六个玩法版本均支持七名联动干员的 5 阶和 6 阶自选编队。旧安装快照不承诺跨升级恢复。外部 LLM 仍禁用，观战接替 AI 可由主机控制台“对局设置 → 观战接替 AI”保存放行，未保存时默认允许，可用 `SP_AI_TAKEOVER=0` 显式关闭，保存值优先；额外策略、Worker 和事件循环采样默认关闭。

启动脚本支持直接指定启用版本与默认选中项，无需先修改终端环境变量：

```powershell
# 默认开放六版，大厅预选第三期下半
node scripts/launch.mjs --port 3001 --host 127.0.0.1 --no-open
# 仅开放第二期下半与第一期下半，默认选第一期下半
node scripts/launch.mjs --port 3001 --host 127.0.0.1 --versions act2autochess,act1autochess --version-default act1autochess --no-open
# 单版部署
node scripts/host-launcher.mjs --port 3001 --host 127.0.0.1 --versions act2autochess --no-open
```

显式命令行版本参数覆盖当前进程继承的对应环境变量；不写参数则沿用环境变量或服务器默认。配置仅在新进程启动时生效，已有服务不会因再次打开启动器而切版。

### 固定同盟密钥

私服或局域网可用 `node scripts/launch.mjs --room-code ARK1`。密钥由四位英文字母或数字组成，同一实例一次只能使用这个密钥开一个房间。已有服务须先停止再用新参数启动。下次启动不带 `--room-code` 就恢复随机分配。固定密钥更容易被猜到，公开服务器建议沿用随机分配。

## 12. 容量与调优（服务端配额）

以下配额默认写死在代码里，都能用环境变量覆盖；显式传给 `startServer()` 的选项仍然优先，所以测试完全可控。
启动时会打一行日志，写明实际生效的值：

```
[http] limits: rooms 1000 (16/network), matches 8/network, sockets 2000 (64/network)
```

`0` 在两类配额上含义不同：**全局配额**（`SP_MAX_ROOMS`、`SP_MAX_CONNECTIONS`）取 `0` 是全部拒绝；**按网络配额**
（带 `_PER_ADDR` 的三个）取 `0` 才是不限制。

| 变量 | 默认 | 含义 |
| --- | --- | --- |
| `SP_MAX_ROOMS` | 1000 | 全局房间数上限（`0` = 全部拒绝）。满员后新建房间返回「服务器内部错误」 |
| `SP_MAX_ROOMS_PER_ADDR` | 16 | 单个客户端网络同时存在的房间数（`0` = 不限） |
| `SP_MAX_MATCHES_PER_ADDR` | 8 | 单个客户端网络同时进行的对局数（`0` = 不限） |
| `SP_MAX_CONNECTIONS` | 2000 | 并发 WebSocket 连接数（`0` = 全部拒绝）。全局满员时新连接在升级阶段返回 **503** |
| `SP_MAX_CONNECTIONS_PER_ADDR` | 64 | 单个客户端网络的并发连接数（`0` = 不限）。单个网络超限时在升级阶段返回 **429** |
| `SP_MAX_ONLINE` | 0 | 同时在线的**已认证玩家**上限（`0` = 不限）。满了只拒绝新会话（玩家看到「服务器已满」），重新连回来的 token 照常放行（只限在线人数这一层，见下面「重连不会被拒」的两条前提） |
| `SP_MAX_SPECTATORS` | 2 | 同盟房观战席默认数，整数 2–20。无效值沿用 2，房主可在服主权限允许时于开局前修改本房人数 |

几点运维提醒：

- **503 / 429 只描述连接数配额。** 全局连接数满了是 **503**，只有单个网络连接数超限才是 **429**；两者都在升级阶段就结束，
  socket 根本建不起来，也不会进入游戏协议。另外两个配额不在这一层，别混着排查：**在线人数**（`SP_MAX_ONLINE`）满了是
  `hello` 之后才回的一帧「服务器已满」（已经带着 token 在玩的人不受影响），**房间数**上限满了是游戏内的错误回包。
- 「按网络」的口径来自 `clientAddress()`：只有在 `TRUST_PROXY` 允许时才会信任 `CF-Connecting-IP` / `X-Real-IP` /
  `X-Forwarded-For`，否则整条 NAT / CGNAT 后面的玩家会共用一个配额 —— 家里直连、没有反代时不要打开 `TRUST_PROXY=1`。
- 写了非法值（非整数、负数）会**告警并保持默认**，不会因为一个拼写错误把保护悄悄去掉。`SP_MAX_SPECTATORS` 的有效范围是 2–20。
- 「重连不会被拒」只在**在线人数**这一层成立，另外两个前提照样生效：**连接数**上限（`SP_MAX_CONNECTIONS`）满了，
  带 token 的连接同样在升级阶段被 **503** 挡住；会话还在另一条 socket 上活着时，`noReplace`（或更旧的 `claimAt`）
  会让这个 `hello` 回「会话已在别处使用」而不是接管，拿不回原来的身份。
- 房间要等它被真正从大厅移除（`disposeRoom`）才归还配额，玩家掉线不算：大厅断线宽限（`lobbyGraceMs`）和对局中的会话重连窗口是两只独立的时钟。
  前者管理未开局房间中的断线成员，后者管理对局重连；不能用其中一个期限推断另一个期限或整个房间的销毁时间。
  排查「明明没人了还开不出房」时，先看房间是否仍存在、是否正在等待断线成员。

### 控制台同时更新 Windows 启动器（2026-10-26）

同版修复素材会保留启动器。Windows 控制台升级或回退程序时，若 Release 包含启动器附件，在游戏包准备后核验发布签名和 ZIP 哈希。成功安装或自更新后在 EXE 旁记录 ZIP 哈希、版本、文件大小和修改时间；匹配时跳过下载，已自行更新到更高版本的启动器不会被旧附件覆盖。记录缺失或文件变化时重新下载验证。非 Windows 不下载，旧 Release 无附件保留原版。

安装目标为游戏根目录 StrongholdProtocolLauncher.exe，以及新版启动器在所选实例 logs/launcher-location.json 自行登记的绝对路径和精确哈希；不扫描任意 EXE。游戏和启动器共用更新备份，失败及手动回滚同时恢复；原先不存在的根目录 EXE 回滚时移除。

EXE 占用或暂不可写时保留已验签载荷和受保护备份，控制台显示等待关闭。独立后台进程重试最多30分钟；服务器下次启动恢复未完成队列。不会强杀启动器或为此停止玩家服务。超时、权限、路径移动及目标被改写等情况不冒充成功，应检查状态、关闭启动器并正常重启服务后重试。

独立位置登记需要新版启动器实际运行一次。旧版1.1.0不含此登记逻辑，已发布 v0.3.3-extended.1 的旧更新器不会凭空获得此能力；首次先升级更新器代码，根目录 EXE 从后续控制台更新开始同步。放在其他位置的旧 EXE 首次需换用支持登记的新版启动器。现有 Release 标签和附件不覆盖，本节功能随 v0.3.3-extended.2 发布。

### 启动器独立自更新（1.2.0，2026-10-26）

顶部「启动器更新」不依赖游戏实例、Node或控制台运行；启动器启动时只自动检查正式Release，不自动下载安装。按启动器附件的独立版本比较，仅提示更高版本。用户点击下载并确认后，以同一游戏Release标签绑定的Ed25519公钥验证SHA256SUMS和签名，再核对ZIP哈希、路径、EXE格式。使用NSec.Cryptography 25.4.0/libsodium实现验签，相关许可随启动器附件提供。

准备完成后从临时目录启动同版辅助进程，辅助进程重新验签并确认就绪，等待原启动器退出后替换原EXE并重新打开；仅重启启动器，不停止任何游戏服务器。目标字节被其他进程改变、验签失败或重启失败时拒绝覆盖或恢复旧EXE，结果和previous.exe保留在本用户StrongholdProtocol/launcher-updates/update-*目录。权限失败不会静默提权。取消下载保持原EXE不变。与控制台更新共用目标EXE.update.lock避免同时替换。

目录关系：控制台更新总能处理游戏根目录启动器；实例外启动器只有在新版实际运行并将自身绝对路径/哈希登记到实例logs/launcher-location.json后才可由该实例控制台同步更新。同目录不是必要条件。独立自更新直接以当前运行EXE为目标，放在其他文件夹也可用，不依赖任何实例位置。

旧版1.1.0不具备自更新和位置登记能力，需首次手动换用包含此功能的新版本；之后使用启动器自更新。现有已发布v0.3.3-extended.1和1.1.0附件不覆盖。本轮功能随 v0.3.3-extended.2 和启动器1.2.0发布；旧版本附件不覆盖。


### 可选动态下载（v0.3.3-extended.12）

浏览器 `settings.preloadDynamic` 默认 false，独立控制动态预载及兼容下载，沿用客户端偏好与备份策略；播放开关独立。发布分包新增 dynamic，仅容纳 `public/assets/dynamic/` 下的动画与依赖；同目录 avatar、portrait、illust/illust-client 静态图片仍必需。素材索引/分包保留签名校验，显式可选清单只豁免动画引用，不豁免静态或其他素材。

控制台持久化 `logs/release-download-options.json` 的 `includeDynamic`；新装默认关闭，旧实例检测到已装动画首次默认开启。关掉时只走 lite＋缺失基础分包，保留已有动态文件；开关变化使已准备的不同范围暂存失效。之后勾选并修复当前版补装。原 v9/v10 更新器经全素材增量首次升级，之后才获得下载选择；旧版无独立分包时需完整素材。启动器新建实例时默认不选动画包，已有实例可用控制台补装。开服检查和补装沿用同一选择。关闭时跳过动画，静态头像、半身像和立绘仍会检查。未安装动画的服务端清单视图省略不完整动态记录，静态皮肤图保留，生成源数据不变。

详细步骤与图示见 [特色图鉴](FORK-FEATURES.md)。


## 13. 其余环境变量

监听、战斗模式、人机表情和启动脚本的短说明在 [README](../README.md) 的「端口与配置」。配额见 §12，版本见 §11，插件和测试房间见 §8–§10，场景分段见 §6。下表把 README 里那几项的接受范围写全，并补上前面没有单独列出的变量。只在自动化测试里读取的变量（例如 `SP_E2E`、`SP_PLUGIN_TEST_SET`）不在这里列。写错整数时，下面凡是写了「非法则默认」的，都回到默认，不会夹到最近的合法值。

本分支由服务器通过 WebSocket 向每位在线成员直接发送公共对局状态（`m.public`）。上游的 WebRTC 转发功能未接入本分支，设置 `SP_P2P` 不生效。反向代理需转发 `/ws`，配置见 §2.4。

| 变量 | 默认 | 取值 |
|---|---|---|
| `PORT` | `3000` | 不设置或空字符串是 3000。服务器只接受整数 0–65535（`server/http/config.js` 的 `listenAddress`）；不是整数，或超出这段，启动抛出 `RangeError`，不会夹到最近的合法端口。启动脚本和 `node tools/doctor.mjs` 先做 `Number(PORT) \|\| 3000`，所以空字符串、非数字和 `0` 在进服务器之前就变成 3000 |
| `HOST` | `::` | 不设置或空字符串是 `::`（双栈）。`0.0.0.0` 只 IPv4，`127.0.0.1` 只本机 |
| `SP_COMBAT` | 客户端演算 | 只有 `server`（不区分大小写）改成服务器演算并推流。不设置或其他值都是各玩家浏览器演算自己的战斗 |
| `SP_NO_BROWSER` | 会打开浏览器 | `1`、`true` 或 `yes`（不区分大小写）时，启动脚本不打开浏览器。其他值仍打开 |
| `DEBUG` | 关 | 任意非空值打开 `console.debug`。不设置或空字符串是关（`0` 也算非空，会打开） |
| `SP_BOT_EMOTES` | 开 | 只有正好是 `0` 时关掉 AI 队友的对局表情。不设置或其他值都开 |
| `SP_SHUTDOWN_TIMEOUT_MS` | `5000` | 收到 SIGINT / SIGTERM 后，优雅退出最多等这么多毫秒，超时进程以 1 退出。只接受整数 1000–300000，非法则 5000 |
| `SP_WORKERS` | 不设（无线程池） | 整数 1–32 才启动这么多个演算线程。不设置、空、`0`、非法或大于 32 都是不启动（回到 0，不会夹到 32） |
| `SP_WORKER_QUEUE` | `256` | 线程池的排队上限，整数 0–10000。只在 `SP_WORKERS` 打开时有意义。非法则 256 |
| `SP_WORKER_TIMEOUT_MS` | `120000` | 线程池里单个任务的超时，整数 1–3600000。非法则 120000 |
| `SP_LOOP_SAMPLE` | 关 | 只有正好是 `1` 时，在本机日志里按窗口记下主线程事件循环延迟、CPU、内存和房间人数。不写进 `/healthz`。`0`、`off` 和其他值都是关 |
| `SP_LOOP_WINDOW_MS` | `60000` | 上面那个采样窗口，整数 100–3600000 毫秒。非法则 60000 |
| `SP_ASSETS_STRICT` | 关 | `node tools/fetch-assets.mjs` 的严格模式，和 `--strict` 相同：有素材叶子在磁盘上没有文件时以退出码 1 结束。不设置、空、`0`、`false`、`no`、`off`（不区分大小写）是关；其他非空值是开 |
| `SP_LANG` | `zh` | `node tools/plugin.mjs` 报错用的语言。以 `zh` 开头（不区分大小写，含 `zh-TW`）是中文，其他值是英文。命令行 `--lang` 优先 |
| `SP_NO_AB_DEPS` | 解析依赖 | 本地提取用。空、`0`、`false`、`no`、`off`（不区分大小写）仍解析 AssetBundle 依赖。其他非空值关掉解析：外部对象的名字会缺，而不是写错 |
| `SP_AB_CAB_INDEX` | `.cache/` 下的默认索引 | 本地提取用。设成一个路径就改 CAB 索引缓存的位置 |

`SP_FX_INDEX` 只给维护者的特效缺漏工具用，玩家包里没有那个工具，这里不列。

## 14. 客户端偏好与同盟房规

控制台的客户端设置可下发默认值并锁定玩家修改权限。锁定解除后恢复玩家保存的值。除左下角工具、表情与标点栏、商店余量位置等已有设置外，从 `v0.4.2-extended.5` 起还支持以下选项。

| 客户端偏好 | 初始默认值 |
| --- | --- |
| 自动保存战斗回放 | 开，保存到玩家浏览器。服务器录制由管理端单独控制 |
| 商店心愿单、商店星标、刷新保护、命中提示 | 开 |
| 心愿单提示音、休整期覆盖热力图 | 关 |

局内才显示心愿单、热力图、部署缩放、按格吸附、商店标记、左下角工具和表情与标点栏。局外才显示主页弹窗主题色、经典界面、更新提醒和存储管理。搜索遵循相同的显示条件。关闭心愿单会收起相关选项，关闭作战统计会收起工具栏对应的子项，已保存的偏好都会保留。快捷键使用同一组控件，服主锁定后不可改键。

玩家的战斗回放按浏览器和站点保存在本机，默认最多 50 局、合计 64 MiB。更换域名或端口前，可在「统计数据 → 对局记录」打开要保留的回放并导出。主机备份不包含玩家的浏览器数据。详细范围见[数据与隐私](PRIVACY.md)。

房主可在「同盟设置 → 便利设置」中调整手动卡池分组和联机投票加速，默认都关闭。手动分组沿用独立卡池的房主修改权限，两种分池方式互斥。联机投票加速有独立的服主默认值和修改权限。开启任意一项后，房间不能公开搜寻队友。详细操作见[同盟协作说明](RELEASE-V0.4.2-EXTENDED.5.md)。
