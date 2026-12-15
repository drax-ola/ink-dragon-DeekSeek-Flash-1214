# 《墨龙》 — 程序化中国水墨巨龙动画

[![GitHub repo](https://img.shields.io/badge/GitHub-drax--ola%2Fink--dragon--DeekSeek--Flash--1214-181717?logo=github)](https://github.com/drax-ola/ink-dragon-DeekSeek-Flash-1214) · [制作过程与思路](docs/制作过程与思路.md) · [验证记录](docs/验证记录.md) · [中间产物索引](process/README.md)

> 20 秒 · 3840×2160（16:9）· 60 FPS · H.264 High@L5.2 + AAC 48 kHz 立体声

《墨龙》是一部完全由代码生成的水墨风格短片：宣纸、群山、流雾、朱砂红日、墨滴、波涛、巨龙、仙鹤、龙鳞、书法、印章与原创配乐全部通过数学函数、Shader、Canvas 2D 与程序化音频合成实现，**未使用任何 AI 图片生成、AI 视频生成或现成音视频素材**。

![《墨龙》结尾定格海报](out/墨龙_4K60fps_poster.jpg)

## 成片

> **GitHub LFS 提示**：`*.mp4` 存放在 Git LFS，克隆后如未自动拉取请先 `git lfs install && git lfs pull`。工作区本地还保留一份根目录快捷副本（不纳入仓库）：`/Users/ola/code/墨龙_4K60fps.mp4`。

| 文件 | 说明 |
|---|---|
| [out/墨龙_4K60fps.mp4](out/墨龙_4K60fps.mp4) | **最终成片**（Git LFS）：3840×2160、60 FPS、1200 帧、20.000 s、H.264 High@L5.2 + AAC 48 kHz 立体声，完整音画同步 |
| [out/墨龙_4K60fps_poster.jpg](out/墨龙_4K60fps_poster.jpg) | 4K 定格海报（结尾“墨龙”落印定格帧，3840×2160） |
| [out/墨龙_720p_preview.mp4](out/墨龙_720p_preview.mp4) | 720p 轻量预览版（Git LFS），带完整配乐 |
| [process/drafts/draft_720_v4_with_audio.mp4](process/drafts/draft_720_v4_with_audio.mp4) | 720p 中期草稿（Git LFS），展示最终微调前的状态 |
| [audio/molong_soundtrack.wav](audio/molong_soundtrack.wav) | 24-bit / 48 kHz / 立体声原创配乐母带（20.000 s） |
| [audio/analysis.md](audio/analysis.md) | 配乐响度、频谱、逐段动态与音画同步点分析 |
| [audio/soundtrack_spec.png](audio/soundtrack_spec.png) | 配乐波形 + 频谱 + 响度曲线 |
| [audio/make_audio.py](audio/make_audio.py) | 配乐生成脚本（numpy/scipy 程序化合成） |
| `out/final_video_4k.mp4` | 无音轨 4K 纯视频流中间产物（仅本地保留，`.gitignore` 排除，可由 README 命令重建；不在 GitHub 仓库中） |

> 制作过程一瞥：下面是过程文档与中间产物的入口，包含失败的尝试和定位过程。
>
> | 龙造型迭代 | 墨环迭代 |
> |---|---|
> | ![龙造型迭代](process/development/dragon_iterations.jpg) | ![墨环迭代](process/development/ring_iterations.jpg) |
>
> 更多关键帧、联系表、草稿和日志见 [process/README.md](process/README.md)；完整复盘见 [docs/制作过程与思路.md](docs/制作过程与思路.md) 与 [docs/验证记录.md](docs/验证记录.md)。

## 分镜与实现

| 时间 | 幕 | 画面实现 |
|---|---|---|
| 0.00–1.20 | 一、墨落无声 | 空白宣纸（GLSL 纸纤维/云母纹理）+ Canvas 2D 微距墨滴、金色反光、皇冠水花、飞溅墨珠 + Shader 水面反光与扩散涟漪 |
| 1.20–3.00 | 二、墨化天地 | 域扭曲 FBM 墨海、旋涡云气、墨尘粒子；水影与墨云连续演化为 Canvas 绘制的宣纸群山层 |
| 3.00–4.80 | 三、山河初现 | 四层视差远中近山（远山淡墨、近山浓墨、前景松石）、流动雾带、朱砂红日、右→左飞掠的仙鹤（近景主鹤 + 远鹤） |
| 4.80–7.70 | 四、墨龙腾空 | 墨柱喷涌；样条轨迹飞行的程序化墨龙（S 形扭动、逐片金鳞浮现、鹿角、鬃毛、龙须、四爪、背鳍、墨尾），镜头由低机位推进拉远横移 |
| 7.70–9.20 | 五、穿云入雾 | 全屏白雾转场 + 体积云内部；雾中两点金色龙瞳 → 龙首轮廓若隐若现 |
| 9.20–12.30 | 六、神龙迎面 | 正面对称龙首 + 盘绕龙身；龙首由远及近占满画面、龙瞳点亮、龙口渐张、龙吟时墨浪冲击波、放射变焦模糊与暖金闪光，11.5 s 视觉与配乐同步高潮 |
| 12.30–13.80 | 七、贴身穿行 | 镜头侧闪，贴身掠过龙瞳、金角、鬃毛；随后沿巨型龙颈/龙身高速穿行，金鳞依次闪过；最后浓墨横扫转场 |
| 13.80–16.90 | 八、游龙成圆 | 巨龙自左下入画，顺时针盘旋一周；身体经过处化为厚重墨环（笔刷分叉、飞白收锋、墨点飞溅），龙尾与金鳞逐渐化作墨尘消散 |
| 16.90–20.00 | 九、墨龙落印 | 山脉云雾淡去；行楷"墨""龙"按笔顺逐笔显现；朱砂篆刻印章（朱底白文，印泥斑驳）；18.5 s 后完全定格约 1.5 s |

## 技术栈

- **WebGL2 / GLSL ES 3.00**
  - 程序化宣纸纤维与色斑、积墨山水的渲染与合成
  - 域扭曲 FBM 墨云、水波涟漪、墨烟、浮尘粒子、山间流雾、体积云与云海
  - 渲染到 FBO + 后处理通道：方向运动模糊（按速度方向 7 采样）与变焦/推拉径向模糊（9 采样）
  - 由 Canvas 前景层生成 mipmap，用于墨迹渗化光晕（ink bleed）与暖金辉光
- **Canvas 2D（在 4K 合成前以设计坐标绘制）**
  - 巨龙：Catmull-Rom 样条身体、连续法线坐标系、动态宽度曲线、交叠盾形金鳞（逐片出现/闪光/溶解）、腹甲节片、火焰状背鳍、鹿角、金瞳、獠牙、舌、面部金饰、双侧龙须、鬃毛/龙须/胡须的惯性波动模拟、四足利爪、尾部墨丝
  - 正面龙首：轴对称巨型龙面（鹿角、竖立金瞳、额心金印、张口龙吟、须髯）
  - 墨环：粗细变化笔触、笔刷分叉、飞白擦除、落笔按压、墨点
  - 书法：Ma Shan Zheng 毛笔字形，按 13 画/5 画笔顺路径以移动笔肚遮罩逐笔显现，叠加飞白
  - 印章：朱砂底、白文篆刻、做旧缺损、下压动画
- **离线渲染**：Chrome Headless（ANGLE Metal GPU）+ WebCodecs 硬件 H.264 编码 + mp4-muxer，Node 脚本逐帧驱动并汇总为 MP4
- **配乐**：numpy/scipy 程序化合成（古琴、箫、二胡、中国大鼓、弦乐/铜管/合唱、钟磬、仙鹤、龙吟、水滴、风、金属鳞片、毛笔、印章与卷积混响）

## 目录结构

```
.
├── index.html                 # 渲染页
├── src/
│   ├── shaders.js             # GLSL：水墨世界、纸/山/雾/云/墨迹 + 后处理模糊
│   ├── landscape.js           # 程序化宣纸群山图层生成（皴法、积墨、松树）
│   ├── dragon.js              # 龙、正面龙首、龙鳞、墨环、书法、印章、仙鹤、墨滴等
│   ├── timeline.js            # 九幕分镜、轨迹、镜头、转场、镜头运动
│   └── main.js                # WebGL2 管线、FBO 模糊后处理、WebCodecs 离线导出
├── tools/render.js            # Playwright + 本地服务 + 离线渲染/导出工具（4 MB 分片上传最终 MP4）
├── audio/                     # 配乐母带、分析、生成脚本
├── assets/fonts/              # OFL 开源字体与授权文件（Apple 专有系统字体已排除）
├── docs/                      # 制作过程与思路、验证记录
├── process/                   # 精选过程资料：4K 关键帧、联系表、草稿、开发迭代图、日志
├── out/                       # 成片、海报、720p 预览、SHA256SUMS（*.mp4 走 Git LFS）
├── preview/                   # 本地草稿联系表与调试截图（不纳入仓库）
└── LICENSE                    # 代码 MIT；字体为各自 OFL；成片/配乐/文档版权归作者所有
```

## 复现

依赖：Git LFS、Node.js ≥ 20、Chrome（含 WebCodecs、Metal 加速）、FFmpeg、macOS（Apple Silicon 推荐）。本项目在 Apple M5 上以 Headless Chrome 158 / ANGLE Metal 完成 4K 离线渲染。

```bash
git lfs install
git clone https://github.com/drax-ola/ink-dragon-DeekSeek-Flash-1214.git
cd ink-dragon-DeekSeek-Flash-1214
```

```bash
cd /Users/ola/code/molong
npm install                       # playwright-core, mp4-muxer
node tools/render.js video --w 3840 --h 2160 --start 0 --end 1200 --fps 60 \
     --bitrate 80000000 --name final_video_4k.mp4 --latency realtime --batch 30

ffmpeg -y -i out/final_video_4k.mp4 -i audio/molong_soundtrack.wav \
  -map 0:v:0 -map 1:a:0 -c:v copy -c:a aac -b:a 320k -ar 48000 -ac 2 \
  -shortest -movflags +faststart -metadata title="墨龙" out/墨龙_4K60fps.mp4
```

生成静帧/联系表：`node tools/render.js stills --times 3.8,11.5,18.5 --w 1920 --h 1080 --out preview/f_ --type image/jpeg`

重新合成配乐（需要 Python 3.10+；`audio/.venv-audio` 未入库）：

```bash
python3 -m venv audio/.venv-audio
audio/.venv-audio/bin/pip install "numpy>=2" "scipy>=1.11" matplotlib soundfile
cd audio && .venv-audio/bin/python make_audio.py
```

## 声画同步设计

| 时间 | 配乐/音效 | 画面事件 |
|---|---|---|
| 0.35 / 0.856 s | 古琴泛音 / 墨滴入水 | 墨滴与高光下坠 / 0.86 s 击中水面、皇冠水花 |
| 3.0–4.8 s | 箫、鹤鸣（右→左）、古琴 | 山河展开、仙鹤飞过山谷 |
| 5.25 / 6.40 s | 大鼓起势 | 墨龙破雾腾空、龙身横贯画面 |
| 7.7–9.2 s | 风声/云雾收束、双钟声 | 云雾覆盖镜头、雾中金瞳亮起 |
| 10.8–11.85 s（峰 11.50 s） | 管弦+战鼓+东方龙吟 | 龙口全张、冲击波、变焦模糊、金色闪光 |
| 12.35 / 12.90 s，12.9–13.55 s | 低频冲击、金属鳞片由左向右掠过 | 镜头侧闪、贴身鳞片穿行 |
| 13.80 s，13.8–16.9 s | 恢宏展开，随后收束 | 巨龙入画盘旋、墨环成形、鳞片消散 |
| 17.15 / 17.70 / 18.12 s | 毛笔摩擦宣纸（三组笔触） | "墨""龙"逐笔书写 |
| 18.45 s | 印章落纸 | 朱红印章压下并落定 |
| 18.55–20.00 s | 古琴余音与混响尾音 | 18.5 s 起画面定格约 1.5 s |

## 字体与授权

- **Ma Shan Zheng（马善政毛笔楷书）** — SIL OFL 1.1，用于片尾"墨龙"书法。
- **JFZSK Seal Script（敬峰中山王篆）** — SIL OFL 1.1，用于印章白文。
- 其余下载的候选字体（Zhi Mang Xing、Liu Jian Mao Cao、Long Cang、LXGW WenKai、ZCOOL XiaoWei、Noto Serif SC 等）及授权文本保存在 `assets/fonts/`，仅用于字体选型对比，未出现在成片中。
- 系统字体 Xingkai SC / Kaiti SC 来自 macOS 本机，属 Apple 专有字体，仅作本地对比；仓库中已通过 `.gitignore` 排除 `assets/fonts/system/`，不再分发。

## 成片验证（最终文件）

- 分辨率 3840×2160（16:9）；H.264 High@L5.2，yuv420p，BT.709；恒定 60 fps；1200 帧；时长 20.000 s；平均码率约 54 Mbps。
- 音轨：AAC-LC，48 kHz，立体声，20.000 s，AAC 码率约 314 kbps；整体响度 -16.0 LUFS，真峰值 -1.2 dBFS。
- 音画同步：成片 AAC 解码后与配乐母带逐样本对齐（互相关峰值偏移 0 样本）。
- 结尾定格：18.5 s 至 20.0 s 逐帧画面静止（4K 首尾定格帧平均绝对差约 0.004/255，仅编码噪声）。
- 完整解码测试通过（ffmpeg 无错误）；8 个关键帧均匀分布在 2.5 s 间隔。
- 视觉抽查：8.0 s 云海白场过渡平滑；12.3–13.6 s 贴身穿行、13.8–16.9 s 游龙成圆与 17.0–18.5 s 书法/落印均按分镜时间点发生。

### 文件校验值（SHA-256）

- `墨龙_4K60fps.mp4`：`1d154b5f10bab4302d7e208b7bd1a0862b0c411f6d8f7da14c9e7b060221e40f`
- `墨龙_4K60fps_poster.jpg`：`a191202cc57c4fb78307a3c45086e4aedeba98546297dab3ac8cdb001643c63b`
- `墨龙_720p_preview.mp4`：`6ad1338219bcf9df52ab7ec736774ae0b6378800f996f5cc11bcc34de5b4e160`
- 配乐母带：`36c5332d22dbbe60cd8aa9a3269178ebe3eb2cce9d6dbf1c91374b0083be15ed`
- 更多校验值见 `out/SHA256SUMS.txt`，验证方法见 [docs/验证记录.md](docs/验证记录.md)。

## 说明

- 本片为写意水墨与 2.5D 立体空间融合的风格化程序动画：巨龙/仙鹤/书法/印章由 Canvas 2D 矢量与笔触算法绘制，山河、纸、雾、云、水、墨云、粒子、光效与后处理由 GLSL 完成；不含外部图片、视频或音频素材。
- 视频编码为 H.264 High@L5.2、BT.709、60 fps 恒定帧率，1200 帧严格 20.000 s；结尾 18.5–20.0 s 为逐帧一致的定格画面。
- 4K 渲染速度约 16–22 fps（M5，最终记录 16.6 fps / 1200 帧约 72 s）；720p 约 70 fps。
