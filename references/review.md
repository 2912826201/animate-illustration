# 运行与报告

入口只使用本地文件。studio 将每轮计划、可选着色器和蒙版保存在 OUT/inputs，源图沿用项目原件。若定制额外贴图、模板或脚本，另行保留对应副本。相对素材路径从调用者当前目录解析。路径有空格时用引号。先定位包含 SKILL.md 的目录，无须猜测代理的安装位置。在此目录创建独立环境的示例：

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r scripts/requirements.txt
npm install --no-save --no-package-lock playwright
python3 scripts/studio.py --doctor
```

Windows 下用 py -3 及 .venv/Scripts/python.exe。也可在任务工作区安装依赖，使用该 Python，并将 NODE_PATH 指向包含 playwright 的 node_modules。浏览器优先本地 Chrome，再尝试 Playwright Chromium。也可指定 CHROME_PATH 或 CHROME_CHANNEL。无浏览器时 --build-only 仅制作未验证草稿。不能看图的代理应交付待审材料，不能签署视觉结论。

## 读取结果

- report.json 列出该页哈希、分层统计、警告和要打开的图片。technical 为 pass 仅说明技术检查通过，visual 为 pending 等待代理在 review.md 独立记录。生成后若手工修改过页面，运行 `python3 scripts/studio.py --review "OUT"`，只刷新该页的检查和三档试片。之前的对照不再代表新页面。对定制模板也应对候选做同样修改后再比较。
- qa/motion.json 每 0.1 秒抽样，等比缩进 390 × 844。full、pose、wind、cloth、fx、camera 分别为默认、仅主体、仅风、仅衣料、仅特效、仅默认镜头通道。有 sway 或 expression 时另测身姿或表情通道。用 draw(seconds,{solo:true,wind:false,cloth:false,expression:false,sway:true}) 只看身姿，比较蓄力与回摆帧。NO_SWAY 提醒已填计划但未测到身姿变化。保护区固定检查会暂关表情和身姿以隔离风和衣料。自定义 shader 需正确处理开关，否则可能串入另一层。相对各自第 0 秒，RGB 绝对差均值大于 8/255 的像素占比为 area，单位 %。leadArea 在主动作框内统计。peakTime 为变化面积最大时刻。它不能衡量美感，也不能证明位移大小。
- LEAD_UNDECLARED 提醒旧计划缺主动作通道。WEAK_LEAD、LITTLE_POSE、NO_POSE 提醒框内或主体变化稀少。CAMERA_DOMINATES、FX_DOMINATES 提醒镜头或特效覆盖范围远大于主体。先核对选框和通道，再按图决定是否修改。刻意静止的画面保留理由，避免追求像素比例。
- qa/mobile.jpg 按主动作局部峰值展示原图、主通道、全效果。qa/crossings.jpg 从左到右为原图、仅主体峰值、全效果峰值、主体峰值时的全效果、其后 0.6 秒。最多八个盒子，重要 inspect 放前面。qa/map.jpg 中独立层橙红，衣料青绿，保护区蓝，共用位移紫，自定义补底黄。
- review/tips.jpg 只在有可对比候选时生成。逐行看原图、同刻仅风的 Split / Shared、两种局部峰值时的全效果配对。时间从实际渲染的局部取样得到。selected 是默认处理方式。混合方案仍须看最终页，不能以候选图代替。review/takes.jpg 上排按各档近白峰值选帧，下排同一时刻的仅风特写。cycle.jpg 为每半秒的实际默认画面。
- 低层入口保留。按需运行 `python3 scripts/fit.py IMAGE PLAN OUT --shader SCENE`、`node scripts/check.cjs OUT OUT/qa`、`node scripts/audition.cjs OUT OUT/review`。对有同样定制的两个候选可以执行 `node scripts/compare.cjs OUT SPLIT_DIR SHARED_DIR`。模板使用 window.draw、window.plan 和 externalClock，保护区只检查 solo 开关，不检查所有自写光效。

## 最终复看

- review/playback.jpg 另开实际播放器，不传外部时钟，在约一个循环内按播放时钟每四分之一秒采样主动作局部，共 24 帧。查看这张图的连续动作与 review/playback.json 的实际取样时间。PLAYBACK_UNVERIFIED 表示未取完一个循环或定制播放器没有 playbackTime。浏览器取样不等于代理已观看，也不代表手机实机帧率。
- fit.json 的 hold 只说明内置部件未动，另写的 directPose、directLight 可能仍会移动它。报告的 next 为 revise-motion 时请检查主通道开关、坐标和形变。NO_LEAD_MOTION 表示声明通道在采样中完全静止。inspect-warnings 时逐项核对，inspect-frames 仍需审片。交付时以最后一次检查的 HTML 校验值为准。

rigid 与 track 区域额外执行 [全效果肢体跟踪](anatomy.md)。report.json 的 rigid 按 rigid 在前、track 在后的顺序给出各区域的行程和最坏时刻，inspect-anatomy 要求复核漂移、尺度变化或跟踪不足。技术通过与视觉结论分开记录。

启用 expression 或 radiance 时参见 [表情和光效的分层检查](performance.md)。表情使用姿态后的局部坐标，光影在刚性区域合成后仅调色。
