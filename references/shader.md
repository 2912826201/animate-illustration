# 独立着色器接口

用 UTF-8 保存 scene.glsl。仅写 GLSL ES 3.00 函数。构建命令的 --shader 指向该文件，会嵌入离线页面。旧计划仍可不带 --shader 构建。不要写 main、版本、脚本或重新定义已有名字。

```glsl
vec2 directPose(vec2 p) { return p; }
vec3 directLight(vec2 p, vec3 c) { return c; }
```

上述是接口签名。按原图实现函数内容。先列出希望看见的几种关键状态，写自己的周期曲线和局部采样，必要时写辅助函数。同一事件的次要动作应有明确的先后原因。坐标通过反向采样移动，原图左上为 (0,0)，右下为 size。颜色是 0 到 1 的 RGB。

- directPose 接收已应用身姿或默认视差的采样点，返回原画采样点，之后才取底图、保护区和部件。需要完全自主运镜时使用 uv*size 作为起点。保护区约束内置风动，自定义坐标仍需自己保护。对齐边界，检查关键区域和画面字符。关掉对应开关时回到原值。
- directLight 在姿态、风动和内置材质之后运行。关闭光效或仅风动时跳过。计划设 "exclusive":true 可关闭内置材质光照和粒子，只保留自写光照、通用视差和自动分层。只关闭粒子用 "particles":false。原图模式跳过整个自写阶段。
- 可用变量有 vec2 uv、size，float a、t、TAU、windGain、lightGain，vec4 flags、pivot，vec2 hinge，vec3 palette[2]。t 是 6 秒周期的弧度，a 在仅风动时归零。flags.xyzw 依次是风动、衣料、视差、光效，取值 0 或 1。用 t 或 a 的整数谐波或平滑周期函数避免循环跳变。自写动作响应 windGain，光照响应 lightGain，便于三档审查。
- 可用函数有 vec3 tex(vec2 p)，mat2 R(float radians)，float noise(vec2 p)、sq(float x)、spot(vec2 normalizedDelta)、fall(float lo,float hi,float x)。spot 返回 exp(-dot(v,v))。texture(bg,p/size).b 为保护遮罩。其他符号以 assets/player.html 的片元着色器为准。
- 保留 plan.json 所需字段，可将不需要的数组设为空。渲染后实际看图，保留第一版。重新构建时用不同的输出目录。构建只打包，浏览器脚本才会实际编译、运行和检查。


- 新计划可以用 beat(t) 与 gusts 同步。t 为弧度，延迟 d 秒使用 beat(t-d*TAU/6.)。身姿用 swayOn 控制，发丝与衣料分别使用 flags.x、flags.y，不能依赖仅在全效果才变化的 a。flags.z 是视差开关，cameraScale 表示内置镜头幅度。m2.b 可能用于发组相位，请使用 atlas.b 读取衣料权重。

保护图边缘较硬，直接把大位移乘以 1 减保护图，会在眉梢或发丝上形成折痕。让位移在到达保护椭圆前逐渐减到零。可乘以 outsideGuard(p, vec4(cx,cy,rx,ry), margin)，margin 用像素，先给足比位移大数倍的过渡带，再看峰值是否拉扯。眼前交叉线与眨眼必须检查全效果。粒子使用 fract 循环时，随机种子也要循环或在重生前淡出。

启用 sway 时保留 directPose 传入的 p，在其上叠加头颈转动。swayPose.xy 是平移像素，z 是弧度，w 是固定放大比例。swayFrame() 为带留边放大的统一镜头坐标，可在远景硬边渐变回这个值。parentPoint(swayFrame()) 是随身姿完整运动的刚性采样坐标。直接返回 rigidBase() 会抹去身姿和留边。

若使用 rigid，见 [刚性区域的着色和镜头](anatomy.md)。rigidBase() 提供统一取景坐标，可选的 rigidLight 仅对锁定区域调色。

启用 expression 或 radiance 时参见 [表情和光效的分层检查](performance.md)。表情使用姿态后的局部坐标，光影在刚性区域合成后仅调色。
