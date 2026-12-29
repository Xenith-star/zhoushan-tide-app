# 舟山潮汐渔情 (Zhoushan Tide & Fishing PWA)

面向舟山海域的清爽海洋蓝极简风格潮汐、天气与海钓建议网页应用（PWA），支持**零自购服务器、免费域名托管（Vercel）**，开箱即用。

## 核心功能

1. **潮汐渔情主面板**
   - 舟山 7 大站点实时切换：定海、沈家门、岱山高亭、嵊泗泗礁、朱家尖、东极庙子湖、洋山港
   - 当前潮高、涨/落潮状态、距下次高/低潮倒计时、潮差与活汛/死汛标识
   - 24 小时交互式潮汐曲线图 + 今日高低潮汐表
   - 天气与海况双卡（气温、风向风力/阵风、气压及 24h 变化、浪高、浪周期、水温、日出日落、月相）
   - **精确到小时的黄金出钓时段**：24 小时逐小时评分时间轴、黄金窗口高亮、推荐钓法、当季目标鱼种
   - **安全红线硬约束**：大风（平均风 ≥ 6 级 / 阵风 ≥ 7 级）、大浪（≥ 2.0m）、低能见度（< 1km）或官方气象预警自动标红警示「不建议出海/下礁」
   - 页面每 5 分钟自动刷新，支持手动刷新
2. **舟山交互式钓点地图**
   - 内置 12 个舟山经典预置钓点（支持高德标准 / 高德卫星 / OSM 底图切换）
   - 支持**点击地图任意位置添加自定义钓点**，自由标记钓法（岸钓/矶钓/船钓/路亚/赶海）、目标鱼种与备注
   - 个人钓点保存在浏览器本地 `localStorage`，支持编辑、删除与 JSON 导出/导入备份
   - 点击任意钓点，自动匹配最近舟山站点并结合**当天实时天气、潮汐与季节**生成该钓点专属建议与黄金时段
3. **三层容错数据源**
   - **主源**：和风天气（QWeather）— 支持在网页「设置与数据源」页直接填写 API Key 与专属 Host，也支持服务端环境变量
   - **本地官方辅助**：尝试抓取舟山引航站/舟山海洋预报公开水位（4 秒超时保护，波动时自动降级不阻塞）
   - **免 Key 免费实况兜底**：未配置和风 Key 时自动调用 Open-Meteo 实时天气与海况 API + 舟山半日潮调和推算模型

---

## 本地运行（Windows 一键启动）

双击运行根目录的 `start-local.cmd`，或在终端分别启动前后端：

```cmd
:: 1. 启动后端 API (默认 http://localhost:3001)
cd backend
node server.js

:: 2. 新开一个终端启动前端 (默认 http://localhost:5173)
cd frontend
npm.cmd install
npm.cmd run dev
```

打开浏览器访问：`http://localhost:5173`

---

## 免服务器免费部署到 Vercel（送免费域名）

仓库根目录已预置 `vercel.json` 和 `api/[...route].js`，推送到 GitHub 后：

1. 登录 [Vercel](https://vercel.com/) 并导入本仓库，保持默认配置直接点击 **Deploy**。
2. 部署完成后即可获得免费 HTTPS 域名（如 `https://your-project.vercel.app`），手机浏览器打开即可「添加到主屏幕」作为 App 使用。
3. （可选）在 Vercel 项目设置 → `Environment Variables` 添加：
   - `QWEATHER_API_KEY`：你的和风天气 API Key
   - `QWEATHER_API_HOST`：你的和风专属 API Host（如 `xxx.re.qweatherapi.com`，不填默认 `devapi.qweather.com`）
   > 不配环境变量也没关系，也可以直接在网页里的「设置与数据源」页填自己的 Key，或直接使用内置免费实况兜底。

---

## 手机客户端（PWA + Capacitor 安卓 APK）

- **PWA 桌面安装**：内置 `manifest.json`、应用图标与 Service Worker（`frontend/public/sw.js`），手机浏览器访问后可直接「添加到主屏幕」作为全屏 App 使用。
- **Android APK 云端自动打包**：仓库内置 Capacitor 配置（`frontend/capacitor.config.ts`）与 GitHub Actions 工作流（`.github/workflows/build-android-apk.yml`）：
  - 每次推送到 `master` / `main` 自动构建可安装 APK 并上传到 **Actions Artifacts**；
  - 推送版本标签（如 `v1.0.0`）会自动创建 **GitHub Release** 并附上 `zhoushan-tide-v1.0.0.apk`；
  - 可在 GitHub 仓库 `Settings → Secrets and variables → Actions → Variables` 中设置 `VITE_API_BASE_URL` 将云端接口地址打进 APK，或在手机 App 内「设置 → 后端服务地址」随时填写。

---

## 自动化测试

```cmd
:: 后端单元测试 (21 项)
node backend/scripts/selftest.mjs

:: 全量接口契约、安全红线与容错验收 (32 项)
node tests/backend-audit.mjs

:: 前端类型检查与生产构建
cd frontend && npm.cmd run build
```

> **免责声明**：本应用提供的潮汐与海况数据仅供参考，不作为航海或下海安全依据，出钓前请以官方海洋预报及海事通告为准。
