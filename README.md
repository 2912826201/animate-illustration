# Animate Illustration · 单图动态立绘

给多模态 Agent 一张插画，让它根据画面设计动作和光效，生成一份可以离线播放的 **WebGL 2 动态立绘**。成品是一个自包含的 HTML 文件，浏览器实时渲染，默认每 6 秒循环一次。

## 效果对比

左侧为制作时使用的原图，右侧为 Skill 4 复查版的完整循环。点击图片可放大查看。

### 夜航剑士

| 原图 | Skill 4 · 复查版 |
| :---: | :---: |
| <img src="assets/night-swordswoman.jpg" width="440" alt="夜航剑士原图"> | <img src="assets/night-swordswoman.webp" width="440" alt="长发迎风扬起，红色光芒沿刀刃掠过"> |

风从发根传到回卷的发梢，握刀的手与刀柄保持贴合。眼睛、肩甲和刀刃依次亮起。

### 雪中侧颜

| 原图 | Skill 4 · 复查版 |
| :---: | :---: |
| <img src="assets/snow-portrait.jpg" width="440" alt="雪中侧颜原图"> | <img src="assets/snow-portrait.webp" width="440" alt="人物垂眸轻眨，发簪随之摆动，雪花从前景飘过"> |

人物微微垂头，缓慢眨眼。鬓发和簪坠稍后摆回，远近两层雪花以不同速度飘落。

以上动图从实际渲染画面导出。打开生成的 `index.html`，可以暂停、切回原图，或单独开关风动、衣料、视差与光效。

## 快速开始

需要一个能**看图、读写文件并运行命令**的 Agent。以下以 macOS 或 Linux 上的 Codex 为例。在希望使用这个 Skill 的项目根目录运行以下命令。

```sh
git clone https://github.com/2912826201/animate-illustration.git .agents/skills/animate-illustration
```

制作需要 Python 3、NumPy 和 OpenCV。自动审片还需要 Node.js、Playwright 和本机的 Google Chrome。用下面的命令准备依赖。

```sh
SKILL=.agents/skills/animate-illustration
python3 -m venv "$SKILL/.venv"
. "$SKILL/.venv/bin/activate"
python -m pip install -r "$SKILL/scripts/requirements.txt"
npm install --prefix "$SKILL" --no-save --no-package-lock playwright
```

在项目里新开会话，附上一张不透明的 PNG 或 JPEG，然后发送下面的请求。

> 用 $animate-illustration 把这张图做成动态立绘。根据画面决定哪里该动、哪里应该保持稳定。生成后检查完整循环和遮挡细节，修正穿帮，交付可以离线打开的 HTML。制作时使用 Skill 目录下的 .venv。

其他 Agent 可以直接读取 [SKILL.md](SKILL.md) 执行同一流程。观看成品只需支持 WebGL 2 的浏览器。

## 单张图如何动起来

1. **读图与设计**。Agent 找出主体、受力方向、光源和遮挡关系，写出一轮动作的时间线，并为当前画面编写 GLSL 着色器。
2. **拆层与补底**。脚本沿引导线寻找轮廓，检查运动时是否碰到邻近部件。边界清晰的部件可单独拆层，交叠的发束可共用连续形变。移开前景后露出的小块背景用邻域像素修补。
3. **渲染与复查**。Agent 查看不同风力和光强的试片，放大检查发梢、遮挡交界和循环接缝，再调整动作。首版和复查版分开保存。

单图无法提供被遮住的真实纹理。发丝缠绕、手持武器或精细图案相互遮挡时，保留部分静止区域通常更自然。自动检查只覆盖指定区域，仍需查看完整画面。

## 自定义制作

[动作计划](references/plan.md) · [拆层与遮挡](references/occlusion.md) · [着色器接口](references/shader.md)

已有原图、`plan.json` 和 `scene.glsl` 时，可以直接重建。以下命令从 Skill 根目录运行，假设 Python 环境已激活，输入文件放在同级的 `artwork` 目录。

```sh
python scripts/fit.py ../artwork/input.png ../artwork/plan.json ../artwork/out --shader ../artwork/scene.glsl
node scripts/check.cjs ../artwork/out ../artwork/out/qa
node scripts/audition.cjs ../artwork/out ../artwork/out/review
```

打开 `out/index.html` 播放。查看 `out/fit.json` 了解拆层决策，查看 `out/qa/crossings.jpg` 检查交界，查看 `out/review/cycle.jpg` 检查整轮动作。

## 许可

Skill 代码与文档采用 [MIT License](LICENSE)。示例插画及其动态预览不包含在此许可中，原画权利归原作者所有。

原图来源为 Wallhaven 的[夜航剑士](https://wallhaven.cc/w/0qw8y5)和[雪中侧颜](https://wallhaven.cc/w/r2lgyj)。
