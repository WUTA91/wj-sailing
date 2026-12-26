# 逐风·浮山湾 · Godot 版（P1 海上效果切片）

主线（`main` 分支）是已经能玩的网页架构 v0.1.2（Three.js + Electron + Capacitor）。
本目录是**换原生引擎（Godot 4.5，Vulkan Forward+ / Mobile）重写**的工作现场，目标是电脑和手机都能稳帧、且画面超过网页版。

当前阶段：**P1 切片**——一条能自己开的 Optimist，真实海面 + 天空 + 风浪物理 + 操舵 / 调帆 / 换舷 + HUD。
还没有菜单、码头、其他三条船、音效。
**Windows 单文件 exe 与 Android APK 均已导出**：副本见 `deliverables/逐风浮山湾-Godot切片-win64.exe`（约 100 MB）与 `deliverables/逐风浮山湾-Godot切片-android.apk`（约 77.6 MB，arm64-v8a，release 签名，包名 `cn.fushanbay.godot`）；Android 尚未真机实测。

| 迎风航段（追尾） | 换舷后（追尾） |
| --- | --- |
| ![reach](docs/p2-reach-chase.jpg) | ![tack](docs/p2-tack-chase.jpg) |
| **俯视战术机位**（借鉴 Virtual Regatta Inshore） | **舵手视角** |
| ![top](docs/p2-reach-top.jpg) | ![helm](docs/p2-tack-helm.jpg) |

## 跑起来

环境：本目录用 Godot **4.5.1 stable**（Windows 版编辑器即可，位于 `D:/WorkBuddy/_godot/bin/`，引擎本体不入库）。

```bash
# 第一次：导入贴图（新克隆后执行一次）
Godot_v4.5.1-stable_win64_console.exe --headless --path godot --import

# 玩（本机核显 Vulkan 正常，实测 Intel UHD + Forward+）
Godot_v4.5.1-stable_win64_console.exe --path godot --resolution 1280x720 --windowed

# 自动试航 + 自动截图（用于验收，不弹交互）
Godot_v4.5.1-stable_win64_console.exe --path godot --resolution 1280x720 --windowed -- --capture
```

截图写到 `../shots/godot_p2_*.png`（脚本里 `SHOT_DIR` 常量，可改）。

## 操作

| 按键 | 作用 |
| --- | --- |
| `A` / `D`（或 ← →） | 左 / 右操舵；松开 1.2 秒后自动“保持当前航向” |
| `W` / `S`（或 ↑ ↓） | 手动模式收紧 / 放松帆（`F` 关掉自动调帆后生效） |
| `Space` | 换舷辅助（自动带过风向、回舵、压回新航向，三阶段） |
| `F` / `G` | 自动调帆 / 自动压舷 开关 |
| `Q` / `E` | 手动压舷 / 放松（`G` 关掉自动后生效） |
| `C` | 视角循环：追尾 → 俯视战术 → 舵手 → 低机位电影镜头 |
| `1` / `2` / `3` | 画质档：高（泛光+阴影+全分辨率）/ 中（关泛光，移动端 0.88 倍 3D 分辨率）/ 低（关阴影，0.75 倍分辨率） |

## 性能（实测，本机 i5-12450H + Intel UHD 核显，Vulkan）

基准模式：`-- --bench`（关闭垂直同步，预热 60 帧后统计 300 帧；`--quality=high|medium|low`、`--scale=0.8`、`--no-glow` 等可叠加）：

| 分辨率 | HIGH | MEDIUM | LOW |
| --- | --- | --- | --- |
| 1280×720 | 152 fps | 223 fps | 329 fps |
| 1920×1080 | 78 fps | 122 fps | 179 fps |

- 1920×1080 + Forward Mobile 渲染器 + MEDIUM：137 fps。
- 已做的优化：
  - 海面网格从 300×300 均匀平面（18 万三角）换成**以船为中心的径向 LOD 网格**（96 环 × 128 段 ≈ 2.4 万三角，船底约 1 m 网格、远处逐渐变疏），并跟随船移动；同时修掉了「船开出 380 m 后没有海面」的潜在问题。
  - 三档画质：MEDIUM/LOW 关闭泛光（单泛光就占 1080p 约 3.5 ms）、LOW 再关阴影并把 3D 渲染分辨率降到 0.75；移动设备默认 MEDIUM。
  - 海面片元着色器加 `quality` 分支：MEDIUM/LOW 用 1 层 3 抽头噪声梯度 + 4 个解析微浪（省掉约 4 次噪声采样），HIGH 保持原双层噪声观感。
  - 平行光阴影贴图 2048、柔和阴影过滤降为 low（`project.godot`）。

## 安卓导出备忘（本机环境专属，模板不入库）

1. 项目需要 `rendering/textures/vram_compression/import_etc2_astc=true`、`config/icon`、`rendering/renderer/rendering_method.mobile="mobile"`（均已在 `project.godot`）。
2. 在编辑器中安装 Android Build Template，或把导出模板里的 `android_source.zip` 解压到 `godot/android/build/`，并在 **`godot/android/.build_version`** 写入 `4.5.1.stable`（注意在 `android/` 下，不是 `android/build/` 下）。
3. `godot/android/build/gradle/wrapper/gradle-wrapper.properties` 的 `distributionUrl` 可指向本机已下载的 Gradle 8.11.1 压缩包；`~/.gradle/init.d/aliyun.gradle` 把 Maven Central / Google / Plugin Portal 重定向到阿里云镜像（本机直连极慢）。
4. 导出命令：`Godot_v4.5.1-stable_win64_console.exe --headless --path godot --export-release "Android" build/android/FushanBaySailing.apk`（`APPDATA` 指向 D 盘下的 Godot 用户目录，`JAVA_HOME`=JDK21，`ANDROID_HOME`=SDK 35）。本机该命令在出包后会挂住不退出，但 APK 已写完，可用 `apksigner verify` 校验。

## 已移植的内容（与网页版同源）

- **波场**：`waves.ts` 的 6 分量 Gerstner + 默认「奥帆好风 4 级」（风 6.8 m/s 来自 42°、涌 0.5 m、海况 0.55）。
  - 颜色/反射/白浪/船体泡沫/断线 V 形尾迹/地平线雾化都在 `ocean.gdshader`（片元细浪梯度补短波，避免 2.5 m 网格走样）。
- **风场**：`environment.ts` WindField 的慢振荡风向 + 时间阵风包络 + 顺风移动阵风团，`sailing_sim.gd::_wind_at`。
- **帆船物理**：`physics.ts` SailingPhysics（OP 参数）整段移植到 `sailing_sim.gd`：
  帆面 CL/CD 随攻角失速、横倾回正与压舷、四处浮力采样（升沉 / 纵摇 / 横摇）、船体阻力 / 稳向板侧阻、换舷辅助三阶段。
  换舷后段做了加强（近风时满舵 + 提速），避免慢船卡在风眼里。
- **OP 模型**：`op_model.gd`，按 `BoatModel.ts` 的船壳放样（2.36 m / 1.13 m / 排水截面幂 2.6）、开敞座舱、红浮袋、蓝压舷带、木稳向板 / 舵、Ø45 铝桅、2.1 m 横杆、Ø27.5 斜撑；
  帆按 IODA 规则几何：luff 1.73 / foot 2.08 / leech 2.80 / head 1.24，帆顶高 2.554 m、桅后 0.93 m。
- **帆面贴图**：`scripts/export_sail_textures.mjs` 用无头浏览器跑网页版 `makeSailTexture()` 导出 PNG（IO 徽标、放射拼缝、帆骨、角补强…），
  Godot 侧直接用贴图（构建期预生成，手机启动更快）。四款船贴图都已导出，目前只有 OP 接了模型。
- **HUD**：`hud.gd` 自绘——风向卡（实时 TWS/TWD + 帆桁方位）、航速 / 航向 / AWA / BOOM、状态胶囊（TACKING / LUFFING / IN IRONS / GUST）。

## 目录

```
godot/
├─ project.godot          # 4.5，Forward+（移动端用 Mobile 渲染器）、ETC2/ASTC、阴影 2048
├─ main.tscn / main.gd    # 场景、输入、自动驾驶、四机位、三档画质、--capture 自动试航、--bench 基准
├─ icon.png               # 应用图标（导出必需）
├─ sailing_sim.gd         # 风场 + 帆船物理 + 换舷辅助（无渲染依赖）
├─ op_model.gd            # 参数化 Optimist（船壳/甲板/座舱/帆装/舵/水手）
├─ ocean.gdshader         # 海面（顶点 Gerstner + 片元反射/高光/白浪/尾迹/雾化）
├─ hud.gd                 # Godot 侧 HUD
├─ textures/              # 帆面 / 贴花 PNG（导出自网页版绘制代码）
└─ docs/                  # 截图
```

## 下一步（按顺序）

1. **Android 真机实测**：装 `逐风浮山湾-Godot切片-android.apk`，用 `--bench`（或帧率显示）核对中端机帧率，按数据调 MEDIUM/LOW 默认。
2. 海面近景继续磨（瓣状高光 / 豆花感）、远处海天过渡。
3. 补另外三条船（船壳放样参数已在 `specs.ts`，帆贴已导出）。
4. 菜单 / 暂停 / 教学、音效、单位设置。
5. 码头与浮山湾岸线（从网页版 `Marina.ts` 的参数化几何搬过来，改用 MultiMesh + 烘焙贴图）。
6. 竞赛模式雏形：起航读秒（80/60 s）、起航线、绕标、终点，参照 Virtual Regatta Inshore 的简化流程。

## 许可

代码默认保留所有权利（同主线 README）；素材许可见 `../docs/CREDITS_素材与许可.md`（天空 HDR 为 Poly Haven CC0，字体 OFL）。
