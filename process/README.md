# 中间产物索引（process/）

这里收录了从草稿到成片的关键中间文件，全部由仓库代码生成。更大的、重复的草稿与调试截图留在本地 `preview/`，未纳入 Git。

## 目录

| 路径 | 内容 |
|---|---|
| `stills/` | 从最终 4K 成片抽出的关键帧（JPEG，每幕至少一张）：墨滴、水花、墨海、山河仙鹤、墨龙腾空、云中金瞳、盘绕龙首、11.5 s 龙吟、贴身穿行、游龙入画、成圆、落印定格；另有 Act I 1080p 水花静帧和 Act V 透云红日静帧 |
| `contact-sheets/final_qa_A.jpg`、`final_qa_B.jpg` | 最终 4K 成片 36 个抽查时间点的联系表 |
| `contact-sheets/act2_ink_to_mountain.jpg` | 第二幕墨迹从水滴扩散为群山的连续变化 |
| `contact-sheets/act9_calligraphy_seal.jpg` | “墨”“龙”逐笔书写与印章下压过程 |
| `contact-sheets/motion_blur_tests.jpg` | 引入 FBO 运动模糊后的关键帧测试：径向变焦模糊 / 方向运动模糊 |
| `contact-sheets/acts6-9_development.jpg` | 成片定稿前的第六至九幕开发期抽帧（保留当时状态） |
| `development/dragon_iterations.jpg` | 龙身、侧视龙首、正面龙首从初版到定稿的对比 |
| `development/ring_iterations.jpg` | 墨环从“绳股状”到底层实墨 + 分叉笔毛的对比 |
| `development/yellow_frame_bug_before.jpg` / `after.jpg` | 12.55 s 整帧亮黄 bug 修复前后（Canvas save/restore 状态泄漏） |
| `fonts/brush_font_contact_sheet.png`、`seal_font_contact_sheet.png` | 8 款开源毛笔字与 6 款印章候选字的选型样张 |
| `audio_soundtrack_spec.png` | 配乐波形、对数频谱与瞬时/短期响度曲线 |
| `logs/draft_v4_render.log` | 720p 草稿 v4 的逐批渲染日志 |
| `logs/final_render_v2_transport_crash.log` | 4K 直接整包上传时 Playwright/CDP 传输崩溃的原始日志（问题记录） |
| `logs/final_render_clean.log` | 改为 4 MB 分片上传后的最终 4K 完整渲染日志（1200 帧，8 个关键帧，无错误） |
| `logs/qa_summary.txt` | 最终成片 ffprobe / ebur128 / 定格验证摘要 |
| `drafts/draft_720_v4_with_audio.mp4` | 720p 后期草稿 + 配乐（正式成片前的版本，用于对比最终微调） |

## 视觉迭代摘要

1. **群山**：纯片元着色器的 FBM 山体 → 程序化 Canvas 四层宣纸山脉（皴法笔触、飞白、松树、山脚入雾）+ Shader 流雾。见 `contact-sheets/` 与 `stills/` 中的山景。
2. **龙**：初版鳞片是均匀平铺的网格、腿像球节机械；定稿改为叠压盾鳞、随机金边亮度、锥形腿、毛簇遮关节、弯刀爪、长吻怒眉与厚鬃。见 `development/dragon_iterations.jpg`。
3. **墨环**：初版是均匀平行线带，像黑绳；定稿改为实墨底 + 只让后段分叉的笔毛 + 飞白擦除 + 落笔按压。见 `development/ring_iterations.jpg`。
4. **镜头**：4.8 s 镜头硬推、8.0 s 白场闪回、12.3 s 机位跳变、12.55 s 黄帧问题均已修复并复测；最终帧差检查记录见 `docs/验证记录.md`。
5. **输出链路**：720p WebCodecs → 4K 整包上传 CDP 崩溃 → 4 MB 分片上传，`final_render_clean.log` 显示最终一次 4K 渲染无错误完成。

> 注：`contact-sheets/acts6-9_development.jpg` 等部分中间联系表使用的字体渲染/调色状态早于最终版，仅用于记录迭代，不代表成片最终画面。以 `stills/` 与 `contact-sheets/final_qa_*.jpg` 为准。
