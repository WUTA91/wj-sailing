# 逐风·浮山湾 · Fushan Bay Sailing

一款写实风格的无动力帆船自由航行游戏：地点设定在**青岛奥帆中心 / 浮山湾**，视角以追尾为主，实时计算风、浪、涌对船的作用。技术栈为 **Three.js + TypeScript + Vite**，同一套网页产物既可跑在浏览器里，也封装成 **Windows 桌面安装包（Electron）** 与 **Android APK（Capacitor）**。

> 当前版本：**v0.1.2**（自由模式先行版）。写实向渲染，不做卡通化；船型参数、帆面与帆装按 IODA / 级别规则与真船资料核对制作。

![主菜单](docs/screenshots/01-main-menu.jpg)
![Optimist 航行](docs/screenshots/02-optimist-reach.jpg)

## 特性

- **四款无动力单人艇**：Optimist（OP）、Topper、ILCA 6、ILCA 7，参数集中在 `src/game/boats/specs.ts`，外形为参数化放样（船壳、甲板、座舱、稳向板、舵、桅、帆、索具、水手）。
- **实时海况**：6 分量 Gerstner 波（长周期涌浪 + 风浪 + 细波），JS 物理与 GLSL 着色器共用同一套 `WaveField`；4 个海况预设（轻风 / 奥帆好风 4 级 / 强风 / 阵风）。
- **风场**：全局时间起伏 + 顺风移动的阵风团（`environment.ts`），HUD 有阵风提示。
- **帆船动力学**（`physics.ts`）：帆面升阻力随攻角变化、横倾与回正力矩、压舷配重、稳向板侧向阻力、四点浮力采样产生升沉 / 纵摇 / 横摇、换舷辅助（三阶段状态机）、NaN 与限速保护。
- **画面**：HDR 天空环境反射、海面太阳反射带与碎光、白浪、船体泡沫、航迹、飞沫粒子、大气雾与奥帆中心岸线（码头、登船坡道、会所、灯塔、防波堤、航标、停泊帆船与游艇、城市天际线、山体、岛屿、海鸥）。
- **界面与交互**：主菜单公海实航演示、船型选择、海况选择、自由模式 HUD（航速 / 航向 / 真风 / 视风 / 帆角 / 横倾 / 阵风）、速度单位切换（默认**节 kn**，可切 km/h、m/s）、拍照模式（P）、操作教学。
- **触屏**：浮动虚拟摇杆（手指按下处出现）负责操舵 / 调帆，支持在暂停菜单里**自定义摇杆区域**并保存；触屏专用紧凑风向罗盘。
- **声音**：全程序化 Web Audio 环境声（风、浪、船体破浪、帆面抖动），无外部音频素材。

| 追尾视角 | 手机横屏 |
| --- | --- |
| ![chase](docs/screenshots/03-chase-camera.jpg) | ![mobile](docs/screenshots/04-mobile.jpg) |

![Optimist 近景](docs/screenshots/05-optimist-close.jpg)

## 操作

| 动作 | 键盘 / 鼠标 | 触屏 |
| --- | --- | --- |
| 操舵 | `A` / `D` 或 `←` / `→` | 左侧浮动摇杆「舵」 |
| 调帆（手动时有效） | `W` / `S` | 右侧浮动摇杆「帆」 |
| 自动调帆 开/关 | `F` 或点 HUD「自动调帆」 | 点 HUD 开关 |
| 自动压舷 开/关 | `G` 或点 HUD「自动压舷」 | 点 HUD 开关 |
| 手动压舷 / 放松 | `Q` / `E` | — |
| 换舷辅助 | `Space` 或点「换舷」 | 右下「换舷」按钮 |
| 切换视角（追尾 / 近景 / 舵手 / 航拍） | `C` | 视角按钮 |
| 环视 / 缩放 | 拖动画面 / 滚轮 | 拖动画面 / 双指 |
| 拍照模式（隐藏界面） | `P` | 拍照按钮 |
| 救援重置 | `R` | 暂停菜单 |

> 默认开启「自动调帆」和「自动压舷」；按 `F` / `G` 切换为全手动。

## 快速上手

环境：Node.js ≥ 20，npm。桌面打包需要 Electron 37（`npm install` 时自动下载）；Android 另需 JDK 21 + Android SDK 35。

```bash
npm install

# 网页开发（http://localhost:5173）
npm run dev

# 类型检查 + 生产构建 → dist/
npm run build

# 桌面端开发（Vite + Electron）
npm run electron:dev

# Windows 安装包（NSIS，输出到 out/windows/）
npm run electron:build
```

国内网络下 `electron-builder` 下载 Electron 分发包可能超时，可先把 `electron-v<版本>-win32-x64.zip` 解压到本地目录再指定：

```bash
npx electron-builder --win nsis --x64 -c.electronDist=D:/path/to/electron-dist
```

### Android

```bash
npm run build
npx cap sync android          # 把 dist/ 同步到 android/app/src/main/assets/public
cd android
./gradlew assembleRelease     # 或 gradlew.bat assembleRelease
```

- APK 包名 `cn.fushanbay.sailing`，应用名「逐风·浮山湾」。
- Release 签名读取 `android/keystore.properties`（**已被 .gitignore 忽略，不要提交**）。格式见 `android/keystore.properties.example`；没有该文件时 release 构建不会使用 release 签名配置。
- `android/capacitor-cordova-android-plugins/` 与 `android/app/src/main/assets/public/` 均由 `npx cap sync android` 生成，不入库。

### 开发辅助脚本（`scripts/`）

用 `playwright-core` + 本机 Edge（SwiftShader 软件 WebGL）做无头验证与截图，产物写入 `shots/`（已被忽略）：

- `scene.mjs` / `final_shots.mjs`：主菜单、开船、各视角、各海况截图
- `boats.mjs`：四款船型逐一试航 + 截图
- `op_view.mjs`：Optimist 多角度近景（核对 OP 造型用）
- `mobile.mjs`：手机横屏 / 触屏 UI
- `sailtex.mjs`：帆面纹理平铺检查
- `render_icon.mjs` / `render_nsis_assets.mjs`：生成图标与 NSIS 安装界面位图
- `desktopcheck.mjs`：连上已启动的桌面版（`--remote-debugging-port=9333`）检查 HUD、单位切换等
- `presetsim.ts` / `sim_entry.ts` / `windcheck.ts` / `tackdebug.ts`：离线物理 / 风场 / 换舷仿真小工具

## 目录结构

```
.
├─ index.html               # 单页界面：主菜单、HUD、暂停菜单、教学、摇杆区域编辑器
├─ src/
│  ├─ main.ts
│  ├─ style.css
│  ├─ config/venue.ts       # 场地与岸线配置（青岛奥帆中心 / 浮山湾）
│  └─ game/
│     ├─ Game.ts            # 主循环、状态机、渲染调度
│     ├─ Ocean.ts           # 海面网格与 GLSL（Gerstner、反射、泡沫、白浪）
│     ├─ waves.ts           # WaveField：JS 侧波场采样，与着色器一致
│     ├─ environment.ts     # 风场（全局起伏 + 阵风团）、海况预设
│     ├─ physics.ts         # 帆船动力学、浮力、换舷辅助
│     ├─ CameraRig.ts       # 追尾 / 近景 / 舵手 / 航拍 / 菜单演示机位
│     ├─ Input.ts           # 键鼠与触屏输入
│     ├─ UI.ts              # HUD、菜单、摇杆、风向罗盘、单位
│     ├─ Audio.ts           # 程序化环境声
│     ├─ settings.ts        # 本地设置（单位、摇杆布局等）
│     ├─ units.ts           # 速度单位换算
│     ├─ boats/
│     │  ├─ specs.ts        # 四款船型参数与配色（单一数据源）
│     │  ├─ BoatModel.ts    # 参数化船体 / 甲板 / 桅帆 / 舵 / 贴花
│     │  ├─ Sailor.ts       # 水手模型与姿态
│     │  └─ boatTextures.ts # 帆面、船体贴花、法线 / 噪声贴图（Canvas 程序化绘制）
│     └─ world/
│        ├─ Marina.ts       # 奥帆中心：码头、会所、灯塔、防波堤、停泊船…
│        └─ textures.ts     # 建筑 / 地面等程序化贴图
├─ electron/                # Windows 桌面壳（main.cjs 内置 127.0.0.1 静态服务器）
├─ public/                  # favicon 与 4K HDR 天空
├─ build/                   # 应用图标、NSIS 安装界面（HTML/BMP）与 installer.nsh
├─ android/                 # Capacitor Android 工程（签名密钥不入库）
├─ scripts/                 # 无头验证 / 截图 / 资源生成脚本
├─ docs/                    # 素材来源与许可（CREDITS）
└─ package.json             # 含 electron-builder 打包配置
```

## 船型数据

| 船型 | 船长 | 船宽 | 帆面积 | 帆装 | 备注 |
| --- | --- | --- | --- | --- | --- |
| Optimist (OP) | 2.36 m | 1.13 m | 3.50 m² | 斜撑四角帆（sprit） | 平头船艏、全开式座舱、红浮袋、木稳向板与舵；按 IODA 规则几何：luff 1.73 m / foot 2.08 m / leech 2.80 m / head 1.24 m，峰值点距横杆 2.554 m、桅后 0.93 m；桅杆 2.0 m（甲板以上）、Ø45 mm 铝管 |
| Topper | 3.40 m | 1.42 m | 5.30 m² | 单帆、铝合金桅杆 | 红色滚塑船体 |
| ILCA 6 | 4.70 m | 1.34 m | 5.76 m² | 单帆、玻纤桅 | 与 ILCA 7 共用船体，短下桅，帆面红色菱形（6）标识 |
| ILCA 7 | 4.70 m | 1.34 m | 7.06 m² | 单帆、玻纤桅 | 满帆，3 根帆骨 |

- 帆面只做**标准帆面**（级别徽标、拼缝、帆骨、角补强、帆眼等），**不做帆号与省市贴条**——俱乐部各自有帆号归属，玩家船面保持干净。
- 所有船型参数集中在 `src/game/boats/specs.ts`；物理用同一份数据，改参数不需要动 `physics.ts`。

## 工程约定（改代码前先看）

- 世界坐标：`+X` 东、`+Z` 南、`-Z` 北（城市在内陆北侧），`1 单位 = 1 米`；`heading = 180 - yaw°`。
- 船体本地：船头 `-Z`、右舷 `+X`；`root.rotation.y = yaw + π`，Euler 顺序 `YXZ`。
- 物理与渲染共用 `WaveField` 六分量 Gerstner + `harborAttenuation(x, z)`；**改浪参数必须同时保持 JS 与 GLSL 一致**。
- 海面是绕玩家的径向网格，三角形绕序须朝上（`(a, b2, c, b2, d, c)`），否则整片海因背面剔除不可见。
- 桌面生产版加载：Electron 主进程起一个监听 `127.0.0.1` 随机端口的静态 HTTP 服务器，加载 `dist/index.html`（不要改成 `app://` 或 `file://`——HDR / 字体 / 模块加载都会踩坑）。
- 默认海况「奥帆好风 4 级」：base wind 6.8 m/s，from 42°，swell 0.5 m，seaState 0.55。
- 换舷辅助三阶段：过风（toward wind）→ 回舵止转（`|yawRate| < 0.1`）→ 压回新航向（`awaAbs > 0.78 rad`）；状态字段 `assistFlipped` / `assistBearing`。

## 素材与许可

详见 [`docs/CREDITS_素材与许可.md`](docs/CREDITS_素材与许可.md)。

- **天空 HDR**：`public/assets/sky/qingdao_day_4k.hdr`，原始素材为 Poly Haven 的 *Kloofendal 48d Partly Cloudy (Pure Sky)*，作者 Greg Zaal，**CC0 1.0**。
- **字体**：Noto Sans SC / Noto Serif SC / Barlow Condensed，均为 **SIL OFL 1.1**，经 Fontsource 随 npm 依赖分发。
- **运行库**：Three.js（MIT）、Electron（MIT）、Capacitor（MIT）、Vite（MIT）、TypeScript（Apache-2.0）。
- **本项目原创**：四款船的三维参数化模型与帆面 / 贴花绘制、水手、奥帆中心岸线与城市、全部 UI、海面与航迹着色器、物理与风浪逻辑、程序化音频。
- **级别名称**：Optimist / Topper / ILCA 6 / ILCA 7 为国际通行的船级名称，仅作事实性指代；船体与帆面的图案为独立绘制，不代表任何协会、商标持有人或官方授权、认证。
- **代码许可**：本仓库目前未声明开源许可（默认保留所有权利）。如需以 MIT 等许可开源，请在仓库中加入 `LICENSE` 并更新本节。

## 已知限制与路线

- 目前只有**自由航行模式**；竞赛模式（起航线、浮标、规则、计时排名）后续开发。
- 下水点固定为 A 码头 1 号下水岸线；后续按岸线清单扩展多起航点（配置集中在 `src/config/venue.ts`）。
- 水手服装目前为基础配色，后续做专项开发。
- Android 端未在真机上做过完整验收（桌面端与网页端已跑自动化验证）。
- 安装包未做代码签名（Windows 会提示未知发布者；Android 为自签名 release 包）。
- 岸线、建筑与地形为艺术化写实重建，不是测绘级地理信息；物理为游戏级实时近似，不建议用于真实航海训练、导航或安全决策。
