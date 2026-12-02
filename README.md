# Make a Wish · 手势生日体验

用电脑/手机摄像头识别手势的生日互动网页：捏合手指拼出告白与生日祝福，食指点亮蜡烛，五指前推吹灭蜡烛，逆时针画圈触发许愿烟花。漫画风 Three.js 蛋糕 + MediaPipe 手势识别，**纯前端、零构建、可离线部署**。

**在线体验**： https://rxingaa.github.io/make-a-wish/

## 功能

| 手势 | 效果 |
| --- | --- |
| 左手 拇指 + 食指 / 中指 / 无名指 / 小拇指 捏合 | 依次显示 `I` / `love 🩷` / `you` / `so much` |
| 右手 拇指 + 食指 / 中指 / 无名指 / 小拇指 捏合 | 依次显示 `Happy` / `Birthday` / `to` / `you` |
| 食指指向蜡烛并稳定悬停约 0.3s | 点亮对应蜡烛 |
| 五指张开、掌心朝镜头向前推 | 吹灭全部蜡烛 |
| 单手逆时针画圈 | 许愿成功，礼花 + 星火绽放 |
| 右下角按钮 | 开关摄像头、重置蛋糕 |

手感优化：21 关键点 EMA 平滑、捏合进入/退出双阈值迟滞、保持时间（dwell）与冷却（cooldown）、捏合手指切换、指向姿势与捏合互斥、画圈轨迹闭合校验。

## 本地运行

需要通过 `localhost` 访问（`file://` 无法使用摄像头）：

```bash
python3 serve.py 8000        # 自带 gzip，推荐
# 或者
python3 -m http.server 8000
```

然后打开 http://localhost:8000 ，允许摄像头权限。

## 部署（GitHub Pages）

本仓库已开启 Pages：`Settings → Pages → main 分支 / 根目录`，推送后约 1 分钟自动更新。

```bash
git add -u && git commit -m "更新说明"
git push
```

注意事项：

- 资源一律使用**相对路径**（`./src/...`），因为站点部署在 `/make-a-wish/` 子路径下。
- 仓库根目录的 `.nojekyll` 用于关闭 Jekyll 处理。
- Pages 默认缓存 10 分钟。改了 JS 后如果客户端没生效，提升 `index.html` 和 `src/main.js` 里的 `?v=` 版本号，并用带参数的链接（如 `/?v=3`）打开一次强制刷新。
- wasm 与模型均使用仓库内文件，不依赖 jsDelivr / Google CDN，避免微信等环境拦截。

## 调试

在 URL 后加 `?debug=1`，左下角显示：

- 每只手的 `pinch`（拇指与最近指尖的距离比，捏紧时 < 0.28 必触发）、`facing`、`turn`（画圈累计转角）
- `fps`（识别帧率）、`w`（当前送检画面宽度）、`lit`（已点亮蜡烛数）

常用调参位置：

- `src/gestures.js` → `GESTURE_CONFIG`：捏合阈值、指向/前推/画圈的判定参数
- `src/handTracking.js` → `DETECT_WIDTHS`：送检分辨率档位，检测耗时 > 45ms 自动降档，保证手机帧率

## 目录结构

```
index.html            页面结构（相对路径引入资源）
serve.py              带 gzip 的本地静态服务器
src/
  main.js             主循环：检测 → 手势事件 → UI/场景联动
  handTracking.js     HandLandmarker 封装：镜像输入、EMA 平滑、自适应分辨率
  gestures.js         手势状态机与文字映射（WORD_MAP / GESTURE_CONFIG）
  scene.js            Three.js 漫画风蛋糕、蜡烛、礼花/星火/烟雾粒子
  overlay.js          手部骨骼与瞄准圈的 2D 绘制、屏幕坐标投影
  style.css           玻璃拟态 UI、居中文字、移动端适配
vendor/               three.module.js (r169)、@mediapipe/tasks-vision 0.10.14 及 wasm
models/               hand_landmarker.task（约 7.5MB）
PROMPTS.md            本项目的需求提示词集
```

## 浏览器要求

- 需要 **HTTPS 或 localhost** 环境 + 摄像头权限（手机首次加载需下载约 16MB 模型，请稍候）。
- 推荐 Chrome / Edge / Safari；**微信内置浏览器可能无法调用摄像头**，请用 ··· → 在默认浏览器打开。
- 手机上保持光线充足、手离镜头 30–60cm；iPhone 建议关闭低电量模式以获得更高识别帧率。
