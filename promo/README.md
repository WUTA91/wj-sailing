# 《逐风 · 浮山湾》宣传片（Apple 风，45 秒 1080p）

成片：`deliverables/逐风浮山湾-宣传片-1080p.mp4`（1920×1080 / 30 fps / H.264 High / AAC 320 kbps，44.93 秒，约 53 MB）
母版：`promo/film.mp4`（CRF 15，约 204 MB，从母版转码得到发布版）
封面：`deliverables/逐风浮山湾-宣传片-封面.png`（取自成片 27.8 s 的无字幕画面）

## 素材来源

- **画面 100% 为 Godot 4.5 引擎实机渲染**：`godot/` 工程新增了 `--film=<take>` 影片模式（黄金时刻布光、六条脚本化镜头轨迹、1839 帧 1080p60 原始录制）。原计划插入的 2 段 AI 海面氛围镜头因视频生成工具权限被拒而未使用，整片不含任何外部素材或 AI 生成画面。
- **配乐 100% 原创合成**：`promo/make_score.py` 用 numpy 纯合成（D 大调暖色 pad、毛毡钢琴式主题、玻璃钟音、海浪环境噪声、转场 whoosh 与片尾低频），无采样、无第三方版权音乐。
- **字体**：中文用系统自带 Noto Sans SC 可变字重（Light/Regular/Medium），英文小标用 Segoe UI；仅用于画面内文字排版。

## 时间线（30 fps，共 1348 帧 = 44.93 s）

| 时间 | 镜头 | 画面/字幕 |
| --- | --- | --- |
| 0.00–3.20 | 黑底片头 | 逐风 · 浮山湾 / 写实 3D 无动力帆船模拟 / 把浮山湾的风，装进屏幕。 |
| 3.20–7.27 | 环绕慢镜（片头） | 海，从不重复。 |
| 7.27–11.93 | 侧舷掠过 | 六道涌浪，叠成一片海。 |
| 11.93–16.40 | 低机位追尾 · 落日 | 升力、横倾、压舷，每一度都算数。 |
| 16.40–21.27 | 迎风换舷 | 迎风换舷，一气呵成。 |
| 21.27–26.00 | 舵手视角 + 俯视战术 | 四个机位，四种看海方式。 |
| 26.00–30.47 | 环绕近景 | （无字幕，画面留白） |
| 30.47–34.53 | 慢动作离场 | 电脑与手机，都能乘风。 |
| 34.53–39.13 | 环绕收束 → 淡黑 | （无字幕） |
| 39.73–44.93 | 黑底片尾 | 下一阵风，海上看。 |

镜头之间为 0.53 s 叠化（16 帧），片头片尾黑场呼吸；画面套用统一电影调色（S 曲线、冷暗部/暖高光、暗角、胶片颗粒、字幕区黑色渐变）。

## 重新生成

```bash
# 1) 录制引擎镜头（需 Godot 4.5.1；在仓库根目录）
Godot_v4.5.1-stable_win64_console.exe --path godot --resolution 1920x1080 --windowed \
  --write-movie promo/raw/hero.avi --fixed-fps 60 -- --film=hero --film-secs=8.5
# 其余 take：pass 9.0 / tack 9.0 --film-tack=1.0 / helm 5.0 / cinema 9.0 / top 7.0 --film-tack=2.0

# 2) 合成配乐（numpy + 标准库）
python promo/make_score.py            # -> promo/score.wav

# 3) 剪辑、调色、字幕与编码（需要 ffmpeg，脚本里 FF 为 ffmpeg 路径）
python promo/edit_film.py             # -> promo/film.mp4
python promo/edit_film.py --preview 9.8 19.0   # 单独出某秒的静帧检查
```

## 文件

```
promo/
├─ make_score.py    # 配乐合成
├─ edit_film.py     # 调色 / 转场 / 字幕 / 片头片尾卡 / H.264 编码
├─ score.wav        # 配乐 48 kHz 立体声（44.95 s）
├─ film.mp4         # 母版（CRF 15）
├─ raw/             # 6 条引擎原始录制（1080p60 MJPEG AVI，约 680 MB，不入库）
└─ preview/ check/  # 制作期静帧检查（不入库）
```

## v2 发布会风配乐版（2026-12-27 追加）

- `deliverables/逐风浮山湾-宣传片-1080p-v2.mp4`（44.93 s，1920×1080，约 53 MB）：画面与 v1 完全相同，只换配乐。
- 配乐 `promo/make_score_v2.py` → `promo/score_v2.wav`：90 BPM / F 大调 / 17 小节，原创的"发布会产品片"风格——毛毡钢琴八分音符分解和弦、16 分滤波拨弦脉冲、正弦 bass 脉冲、心跳式低频 kick、大/小调色彩铺底（Fmaj9–Bb–Dm9–Cadd9–Gm9）、高频玻璃钟音与 tick、转场 riser/downlifter，40.2 s 处落回 Fmaj9 主和弦并配 sub boom。无采样、无既有旋律，不含任何第三方音乐。
- 复现：`python promo/make_score_v2.py`，再用 ffmpeg 以 `-c:v copy` 方式把 `promo/score_v2.wav` 混入成片即可（v1 配乐仍保留在 `promo/score.wav`）。

## v3：Apple 广告风 32 秒版（2026-12-27 追加）

- `deliverables/逐风浮山湾-宣传片-v3-Apple广告风-1080p.mp4`（32.0 秒，1920×1080，30 fps，约 23.9 MB）
- 封面 `deliverables/逐风浮山湾-宣传片-v3-封面.png`
- 参考的是 Apple 产品广告（iMac M1 / Meet iPhone X 那种）的语法：亮白/高饱和彩底、棚拍产品旋转、粗黑大字与色块快切、设备样机、每拍一切；不是 v1 那版日落电影感。
- 画面仍 **100% 引擎实机渲染**，两种新素材：
  - **亮棚产品镜头**：`godot/main.gd --studio=<blue|coral|yellow|mint|white|lilac> --studio-secs=6`，纯色影棚背景 + 三灯 + 假接触阴影 + 无边际背景 + 转台旋转，水手隐藏，只留 OP 船体（`promo/raw/s_*.avi`，1080p60）。
  - **晴天实景**：`--film=<take> --look=day`（明亮饱和的日间海面与天空，`promo/raw/d_*.avi`）。
- **配乐 `promo/make_score_v3.py`**：120 BPM、D 大调、32 秒原创合成——木琴固定音型、弹跳拨弦贝斯、软四踩底鼓、拍手、沙锤、清亮主旋律拨弦、钟琴闪光、切片音效与转场 swish；**没有任何 Apple 原声素材或既有旋律**（Apple 广告原配乐不能扒录/搬运，即使只自己看）。
- 剪辑 `promo/edit_ad.py`：纯 PIL/numpy 逐帧合成——白底动态大字、四色棚拍卡片、晴天快剪、数字卡、圆角胶囊标签、2×2 彩色功能瓷砖、笔记本+手机样机内嵌实机画面、四视角角标、品牌蓝卡、白底片尾卡。
- 时间线（30 fps，960 帧）：0–3 白底钩子「没有发动机。只有风。」→ 3–7 四色棚拍卡 → 7–10 晴天快剪每 0.5 s 一切 → 10–12 数字卡「6 道涌浪」→ 12–14 晴天实拍 + 自动调帆/压舷/全手动胶囊 → 14–16 四色功能瓷砖 → 16–19.5 电脑+手机样机 → 19.5–23.5 四视角快剪 → 23.5–27 品牌蓝卡 → 27–32 白底片尾卡。
