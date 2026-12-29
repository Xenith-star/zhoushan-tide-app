# 舟山潮汐渔情 Web App (PWA) 技术规格与接口契约

> 版本：v1.0 MVP  
> 仓库目录：`D:\orca\潮汐app`  
> 负责人：总管（统筹）、后端工程师（`backend/`）、前端统筹（`frontend/`）、Bug管理员（`tests/` & 审查 `backend/`）

---

## 1. 产品定位与核心目标

面向个人及舟山海钓爱好者的**轻量级无服务器网页应用（PWA）**：
- **视觉风格**：以干净清爽的**海洋蓝**为主色调，浅色干净背景（`#F4F8FB` + 纯白卡片 `#FFFFFF`），信息层级清晰，不花哨，移动端优先且兼容桌面端。
- **无服务器 & 免自购域名**：
  - 支持直接部署到 **Vercel** 或 **Cloudflare Pages**（自带免费域名，如 `*.vercel.app` / `*.pages.dev`）。
  - 后端设计为轻量级 Node.js API（同时兼容本地 `http://localhost:3001` 运行与 Serverless Functions 导出），**无数据库依赖**；用户的自定义钓点、偏好设置和可选 API Key 存储在浏览器 `localStorage`（支持 JSON 导入/导出备份）。
- **实时更新**：前端默认每 5 分钟自动拉取最新数据并支持手动刷新；后端对上游外部接口做 15 分钟内存缓存。

---

## 2. 目录分工（严格遵守，避免文件冲突）

```text
D:\orca\潮汐app\
├── docs/
│   └── SPEC.md                  # 本规格文档（总管维护，前后端唯一契约）
├── backend/                     # 【后端工程师负责，Bug管理员审查/微调】
│   ├── package.json             # type: "module", scripts: dev / start / test
│   ├── server.js                # 本地 HTTP 服务入口（默认端口 3001）
│   ├── api/                     # Serverless 路由处理器（可直接适配 Vercel）
│   ├── src/
│   │   ├── stations.js          # 舟山 7 大潮汐站点元数据
│   │   ├── presets.js           # 舟山经典预置钓点 + 四季鱼种知识库
│   │   ├── providers/
│   │   │   ├── qweather.js      # 和风天气（潮汐/实况/24h/预警/日月）
│   │   │   ├── zhoushanOfficial.js # 舟山本地官方水位/预报抓取与容错
│   │   │   └── fallback.js      # Open-Meteo 免费真实天气海况 + 舟山调和潮汐推算兜底
│   │   ├── fishingEngine.js     # 精确到小时的出钓打分引擎 + 安全红线 + 钓点定制建议
│   │   ├── cache.js             # 轻量内存缓存（TTL 15 分钟）
│   │   └── router.js            # 统一请求分发（供 server.js 和 Serverless 复用）
│   └── .env.example             # QWEATHER_API_KEY / QWEATHER_API_HOST / PORT
├── frontend/                    # 【前端统筹负责】
│   ├── package.json             # Vite + React + TypeScript + Tailwind CSS + Leaflet
│   ├── public/
│   │   └── manifest.json        # PWA 清单
│   ├── vite.config.ts           # 配置 /api 代理到 http://localhost:3001
│   └── src/
│       ├── types/api.ts         # 严格匹配本文件第 5 节的 TypeScript 类型
│       ├── services/            # API 请求、localStorage 自定义钓点存储、离线/兜底处理
│       ├── components/          # 潮汐主卡、24h曲线、潮汐表、天气海况、逐小时黄金时段、钓点地图、设置面板
│       └── App.tsx
└── tests/                       # 【Bug管理员负责】
    └── backend-audit.mjs        # 自动化接口契约、安全红线、降级容错验收脚本
```

> **Windows 环境注意**：本机 PowerShell 禁用了 `.ps1` 脚本执行策略，命令行执行 npm/npx 请使用 **`npm.cmd`** 和 **`npx.cmd`**（Node 版本 v26.15.1，npm 11.21.3）。

---

## 3. 舟山 7 大核心潮汐站点

| stationId | 名称 | 区域 | 纬度 (lat) | 经度 (lng) | 潮时偏移参考(分钟, 相对定海) |
|---|---|---|---|---|---|
| `dinghai` | 定海 | 舟山本岛 | 30.008 | 122.106 | 0 |
| `shenjiamen` | 沈家门 | 普陀 | 29.946 | 122.301 | -18 |
| `daishan` | 岱山高亭 | 岱山 | 30.244 | 122.204 | +22 |
| `shengsi` | 嵊泗泗礁 | 嵊泗 | 30.727 | 122.457 | +35 |
| `zhujiajian` | 朱家尖 | 普陀东沙 | 29.882 | 122.415 | -25 |
| `dongji` | 东极庙子湖 | 东极列岛 | 30.193 | 122.685 | -40 |
| `yangshan` | 洋山港 | 小洋山 | 30.625 | 122.065 | +55 |

---

## 4. 数据源与容错策略

1. **和风天气（主源，可选配置）**
   - 读取顺序：请求头 `X-QWeather-Key` / `X-QWeather-Host` → 环境变量 `QWEATHER_API_KEY` / `QWEATHER_API_HOST`（默认 host `devapi.qweather.com`，新版专属 host 由用户配置）。
   - 使用接口：潮汐 `/v7/ocean/tide`、天气实况 `/v7/weather/now`、逐小时 `/v7/weather/24h`、灾害预警 `/v7/warning/now`、日出日落/月相。
2. **舟山本地官方信息（辅助校验/实况补充）**
   - 尝试拉取舟山引航站公开实时水位（`http://hai.tsphp.com/index.php`）等本地信息，设置 **4 秒硬超时**。
   - 若不可达或页面结构解析失败，绝不报错阻塞，返回 `official: { available: false, source: "舟山引航站/舟山海洋预报", note: "..." }` 供前端展示状态。
3. **零 Key 免费真实兜底（开箱即用，绝不白屏）**
   - 当未配置和风 Key 或和风请求失败时：
     - 天气与海况调用 **Open-Meteo Weather API & Marine API**（免费免 Key，返回舟山真实气温、风速、风向、阵风、气压、降水、浪高、浪周期、海表温度）。
     - 潮汐使用**舟山正规半日潮调和推算模型**（结合农历大潮/小潮潮差系数 + 各站点潮时差），生成 24 小时逐小时潮高与高/低潮时刻表。
     - 若连 Open-Meteo 也因网络异常超时，最后一层回退到内置合理季节默认模型，并在响应的 `meta.sourceMode` 明确标注（`"qweather"` / `"fallback-live"` / `"fallback-offline"`）。

---

## 5. 前后端 REST API 契约

所有接口统一返回 JSON，CORS 允许任意来源（含 `X-QWeather-Key`, `X-QWeather-Host` 请求头）。

### 5.1 `GET /api/health`
健康检查与运行模式。
```json
{
  "ok": true,
  "service": "zhoushan-tide-api",
  "hasServerQWeatherKey": false,
  "timestamp": "2026-12-25T15:00:00+08:00"
}
```

### 5.2 `GET /api/stations`
返回舟山 7 个潮汐站点列表。
```json
{
  "stations": [
    { "id": "dinghai", "name": "定海", "area": "舟山本岛", "lat": 30.008, "lng": 122.106 }
  ]
}
```

### 5.3 `GET /api/dashboard?station=dinghai&date=YYYY-MM-DD`
一次性返回主面板所需的全部数据（潮汐 + 天气 + 海况 + 逐小时黄金出钓时段 + 钓鱼建议 + 官方校验状态）。`date` 省略时默认今天（北京时间 UTC+8）。

```json
{
  "meta": {
    "stationId": "dinghai",
    "stationName": "定海",
    "date": "2026-12-25",
    "updatedAt": "2026-12-25T15:00:00+08:00",
    "sourceMode": "fallback-live",
    "sources": {
      "tide": "舟山半日潮推算模型",
      "weather": "Open-Meteo 实况",
      "official": {
        "available": false,
        "name": "舟山海洋预报 / 引航站",
        "realtimeWaterLevelCm": null,
        "note": "官方实况暂未连通，当前展示主模型数据"
      }
    }
  },
  "tide": {
    "currentHeight": 2.45,
    "unit": "m",
    "trend": "rising",
    "trendLabel": "涨潮中",
    "tideType": "活汛·大潮",
    "tidalRange": 3.12,
    "nextEvent": {
      "type": "high",
      "label": "下次高潮",
      "time": "17:42",
      "height": 3.82,
      "countdownMinutes": 162
    },
    "extremes": [
      { "type": "low", "time": "05:18", "height": 0.72 },
      { "type": "high", "time": "11:24", "height": 3.68 },
      { "type": "low", "time": "17:40", "height": 0.85 },
      { "type": "high", "time": "23:52", "height": 3.82 }
    ],
    "hourly": [
      { "hour": "00:00", "height": 3.21, "trend": "falling" }
    ]
  },
  "weather": {
    "temp": 12.4,
    "feelsLike": 10.1,
    "condition": "多云",
    "icon": "cloudy",
    "windDir": "东北风",
    "windSpeedMs": 5.8,
    "windGustMs": 8.4,
    "windScale": 4,
    "pressureHpa": 1021,
    "pressureChange24h": 2.5,
    "humidity": 68,
    "precipitationMm": 0,
    "visibilityKm": 14,
    "sunrise": "06:48",
    "sunset": "17:04",
    "moonPhase": "满月",
    "warnings": []
  },
  "marine": {
    "waveHeightM": 0.7,
    "wavePeriodS": 5.2,
    "waterTempC": 13.5
  },
  "fishing": {
    "overallScore": 78,
    "overallLevel": "good",
    "overallLabel": "较适合出钓",
    "safetyAlert": false,
    "safetyReasons": [],
    "season": "冬季",
    "goldenWindows": [
      { "start": "05:00", "end": "07:00", "peakScore": 86, "reason": "涨潮转流叠加晨昏窗口，风浪平稳" },
      { "start": "16:00", "end": "18:00", "peakScore": 84, "reason": "傍晚涨潮初流，鱼口活跃" }
    ],
    "recommendedMethods": [
      { "method": "岸钓", "suitability": "推荐", "tip": "避风港湾深水区作钓效果更佳" },
      { "method": "矶钓", "suitability": "适宜", "tip": "注意冬季北风阵风，选背风礁位" },
      { "method": "路亚", "suitability": "一般", "tip": "水温偏低，放慢收线节奏搜底" },
      { "method": "船钓", "suitability": "适宜", "tip": "近海浪高 0.7m，适合常规船钓" },
      { "method": "赶海", "suitability": "适宜", "tip": "低潮前 1 小时进滩，注意防滑保暖" }
    ],
    "targetFish": [
      { "name": "黑鲷", "activity": "高", "bait": "南极虾 / 红虫 / 活虾", "depth": "近礁底层" },
      { "name": "海鲈鱼", "activity": "中", "bait": "软虫 / 活虾", "depth": "桥墩/急流区" }
    ],
    "summaryTips": [
      "当前为活汛期，流水活跃，优先把握涨潮前1小时至满潮前后窗口。",
      "冬季水温偏低，鱼群偏底层，建议适当减轻线组、慢节奏诱钓。"
    ],
    "hourly": [
      {
        "hour": "00:00",
        "score": 62,
        "level": "fair",
        "tidePhase": "落潮",
        "tideHeight": 3.21,
        "windSpeedMs": 5.2,
        "windScale": 3,
        "waveHeightM": 0.6,
        "pressureHpa": 1020,
        "safetyBlocked": false,
        "reason": "夜间退潮中段，鱼口平稳"
      }
    ]
  },
  "disclaimer": "潮汐与海况数据仅供参考，不作为航海或下海安全依据，出钓前请以官方海洋预报及海事通告为准。"
}
```

### 5.4 `GET /api/spots/presets`
返回舟山 10–12 个经典预置钓点，用于地图初始标记。
```json
{
  "spots": [
    {
      "id": "preset-shenjiamen-breakwater",
      "name": "沈家门鲁家峙防波堤",
      "stationId": "shenjiamen",
      "lat": 29.9395,
      "lng": 122.2975,
      "terrain": "防波堤/码头",
      "methods": ["岸钓", "路亚", "矶钓"],
      "fishSpecies": ["黑鲷", "海鲈鱼", "虎头鱼", "带鱼"],
      "notes": "交通便利，涨潮半潮后鱼口明显，注意船只过往涌浪",
      "isPreset": true
    }
  ]
}
```

### 5.5 `POST /api/advice/spot`
针对地图上任意选中的钓点（无论是预置钓点还是用户自定义添加的钓点），结合当天实时天气、潮汐、季节与该钓点的钓法/目标鱼种生成专属建议。

**请求体**：
```json
{
  "name": "我的秘密礁石点",
  "lat": 29.91,
  "lng": 122.38,
  "stationId": "zhujiajian",
  "methods": ["矶钓", "路亚"],
  "fishSpecies": ["黑鲷", "海鲈鱼"],
  "date": "2026-12-25"
}
```
> 若前端未传 `stationId`，后端根据 `lat/lng` 自动匹配距离最近的舟山站点并返回。

**响应体**：
```json
{
  "spotName": "我的秘密礁石点",
  "matchedStation": { "id": "zhujiajian", "name": "朱家尖", "distanceKm": 4.2 },
  "date": "2026-12-25",
  "season": "冬季",
  "score": 81,
  "level": "good",
  "safetyAlert": false,
  "safetyReasons": [],
  "goldenWindows": [
    { "start": "05:00", "end": "07:00", "peakScore": 86, "reason": "涨潮转流+晨昏窗口" }
  ],
  "methodAdvice": [
    { "method": "矶钓", "verdict": "推荐", "detail": "结合当前东北风4级与0.7m浪，建议背风位钓底" }
  ],
  "speciesAdvice": [
    { "fish": "黑鲷", "seasonMatch": "当季主攻", "tip": "冬季大黑鲷活跃期，建议涨潮初流用南极虾打窝搜礁底" }
  ],
  "hourly": [ /* 与 dashboard.fishing.hourly 结构一致的 24 小时数组 */ ],
  "tips": ["..."]
}
```

---

## 6. 精确到小时的出钓打分与安全红线规则

### 6.1 逐小时评分维度（0–100）
- **潮汐与转流（30%）**：涨潮前 1h ~ 后 1h、落潮转流前后得分高；活汛（大潮/中潮）优于死汛（小潮）。
- **风力与阵风（20%）**：2–4 级微风/和风最优；0 级静风次之；5 级风扣分；≥ 6 级明显扣分。
- **浪高海况（15%）**：0.3–1.0m 最适宜；1.0–1.5m 扣分；> 1.5m 重度扣分。
- **气压与气压变化（15%）**：1005–1025 hPa 稳定或微升最优；骤降扣分。
- **水温与季节（10%）**：贴合舟山当季海温区间（15–26°C 最活跃，过冷/过热略降）。
- **晨昏与月相（10%）**：日出前后 1.5h、日落前后 1.5h 加分；初一/十五前后潮水活跃加分。

### 6.2 安全红线（硬约束，最高优先级）
满足以下任一条件，强制标记 `safetyAlert: true`、`safetyBlocked: true`、`level: "danger"`，且分数封顶 ≤ 20，明确提示**「不建议出海/下礁」**：
1. 阵风 ≥ 13.9 m/s（7 级及以上）或平均风速 ≥ 10.8 m/s（6 级及以上）
2. 浪高 ≥ 2.0 m
3. 存在台风、大风、雷电、大雾、暴雨等官方气象预警
4. 能见度 < 1.0 km

---

## 7. 前端页面与交互规范（海洋蓝极简风格）

- **色彩系统**：
  - 页面底色：`#F4F8FB`（极浅干净海雾蓝）
  - 卡片背景：`#FFFFFF`，1px 边框 `#E2EEF6`，轻微阴影
  - 主品牌色：`#0284C7`（海洋蓝），悬停 `#0369A1`，深海文字 `#0F172A` / `#0C4A6E`
  - 辅助文字：`#64748B`
  - 黄金时段：`#0D9488`（海青）或 `#D97706`（琥珀金）
  - 安全红线：`#DC2626` / 背景 `#FEF2F2`
- **主导航（3 个清晰视图）**：
  1. **潮汐渔情（首页）**：
     - 顶部：舟山 7 站点切换 + 日期选择（今天/明天/后天）+ 手动刷新 + 更新时间与数据源标签
     - 安全红线警示横幅（仅在 `safetyAlert === true` 时醒目置顶）
     - 潮位主卡：大号当前潮高 + 涨/落潮标签 + 距下次高/低潮倒计时 + 今日大小潮/潮差
     - 24 小时潮汐曲线图（标出当前时间竖线、高潮/低潮极值点，悬停/点击查看任意整点潮高）
     - 今日潮汐表（2 高 2 低时刻与潮高）
     - 天气 & 海况双卡（气温、风向风速/阵风、气压及 24h 变化、浪高、浪周期、水温、日出日落、月相）
     - **精确到小时的黄金出钓时段卡**：综合评分环/数字 + 今日黄金时段胶囊 + **24 小时逐小时渔情柱状/热力时间轴**（点击任意小时可查看该小时分数、潮相、风浪与一句话建议）+ 推荐钓法 + 当季目标鱼种
     - 底部免责声明
  2. **舟山钓点图（交互地图）**：
     - 全屏/大区域 Leaflet 地图（居中舟山群岛 `[30.08, 122.28]`，默认使用国内加载快的高德标准浅色瓦片，支持切换卫星图/OSM）
     - 展示预置钓点（蓝色标记）与用户自定义钓点（海青/橙色标记）
     - **「点击地图添加钓点」模式**：用户点地图任意位置，弹出简洁表单填写：钓点名称、钓法（多选：岸钓/矶钓/船钓/路亚/赶海）、目标鱼种（预设常见鱼种标签 + 自定义输入）、备注，保存到 `localStorage`
     - 点击任意钓点标记，滑出/展开「钓点专属渔情建议」面板，调用 `POST /api/advice/spot` 展示当天结合天气、潮汐与季节的针对性建议与黄金时段，支持编辑/删除自定义钓点，支持 JSON 导出/导入备份
  3. **设置与数据源**：
     - 可选填写和风天气 `API Key` 与 `API Host`（存 `localStorage`，请求后端时通过 Header 透传，随时可清空恢复免 Key 兜底模式）
     - 展示后端健康状态、当前数据源详情与官方水位连通状态
     - 展示无服务器一键部署说明（Vercel / Cloudflare Pages）


---

## 8. v1.1 升级规格（参考「全球潮汐」分页架构 + 岱山置顶 + 丰富视觉图片）

### 8.1 站点顺序与默认站点调整
- 将 **岱山高亭 (`daishan`)** 置为舟山 7 大站点的**第 1 位**，且设为前后端默认站点（`DEFAULT_STATION_ID = 'daishan'`）。
- 最新站点顺序：`daishan`（岱山高亭）→ `dinghai`（定海）→ `shenjiamen`（沈家门）→ `shengsi`（嵊泗泗礁）→ `zhujiajian`（朱家尖）→ `dongji`（东极庙子湖）→ `yangshan`（洋山港）。

### 8.2 后端增量字段与新接口（完全向后兼容 v1.0）
1. **`GET /api/dashboard?station=daishan&date=YYYY-MM-DD`** 在保留全部 v1.0 字段的基础上，新增：
   - `weather.windDirDeg` (number, 0–359)
   - `weather.astronomy`:
     `{ lunarDate, lunarDayShort, moonAgeDays, moonIlluminationPct, moonDistanceKm, moonrise, moonset, dawn, sunrise, solarNoon, sunset, dusk, daylightMinutes, nightMinutes }`
   - `hourlyDetail`: 长度 24 的逐小时风浪与海况明细数组，每项包含：
     `{ hour, temp, humidity, condition, icon, pressureHpa, pressureDelta, windDir, windDirDeg, windSpeedMs, windSpeedKmh, windGustMs, windGustKmh, windScale, precipitationMm, waveHeightM, wavePeriodS, waveLabel, waterTempC, tideHeight, tideRateMh, tideTrend, isExtreme }`
     （若该小时含高/低潮极值点，`isExtreme` 为 `{ type: "high"|"low", time: "HH:MM", height: number }`，否则为 `null`）
   - `fishing.speciesForecast`: 6 种舟山典型海鱼分鱼种逐小时渔情卡片数组：
     - `black-bream`（黑鲷，`/images/fish/black-bream.png`）
     - `sea-bass`（海鲈鱼，`/images/fish/sea-bass.png`）
     - `rockfish`（虎头鱼，`/images/fish/rockfish.png`）
     - `hairtail`（带鱼，`/images/fish/hairtail.png`）
     - `red-bream`（真鲷，`/images/fish/red-bream.png`）
     - `croaker`（黄姑鱼，`/images/fish/croaker.png`）
     每项字段：`{ id, name, image, category, score, activity, bait, depth, reason, hourlyScores }`（`hourlyScores` 为长度 24 的 0–100 整数数组；若安全红线生效则封顶 ≤ 20）。
   - `weekSummary`: 7 天概览数组（从当前日期起 7 天），每项：
     `{ date, label, weekday, shortDate, lunarDay, icon, condition, tideType, score }`
2. **新增 `GET /api/calendar?station=daishan&month=YYYY-MM`**（`month` 省略时默认北京时间当月）：
   返回整月潮汐日历：
   ```json
   {
     "stationId": "daishan",
     "stationName": "岱山高亭",
     "month": "2026-12",
     "days": [
       {
         "date": "2026-12-01",
         "day": 1,
         "weekday": 2,
         "lunarDay": "廿二",
         "tideClass": "小潮",
         "tidalRange": 2.15,
         "maxHigh": 3.25,
         "minLow": 1.10
       }
     ]
   }
   ```
   其中 `tideClass` 严格取值为 `"大潮" | "中潮" | "小潮"`。

### 8.3 前端分页架构（6 个清爽子页面 + 悬浮浅蓝玻璃底栏）
- 顶部吸顶：站点选择器（岱山高亭排第一 + 坐标小字）+ 刷新 + 右上角设置按钮 + 7 天日期与天气/评分横向选择条。
- 底部悬浮浅蓝毛玻璃导航栏（选中高亮海洋蓝圆角按钮）：
  1. **潮汐**：舟山海景横幅头图 + 当前潮位/涨落倒计时主卡 + 24h 交互潮汐曲线 + 今日高低潮汐表
  2. **风浪**：风力罗盘仪表盘 + 逐小时风速/阵风色阶条 + 逐小时温湿/浪/潮/风紧凑明细表
  3. **天气**：海水/气温双卡 + 写实月亮月相卡片与月出月落轨迹 + 太阳昼夜半圆弧线图 + 气压/湿度/能见度
  4. **鱼情**：综合指数卡 + 黄金窗口胶囊 + 「分鱼种图鉴（带高清海鱼插图 + 24h 柱状图 + 查看原因展开）」与「逐小时明细表（含小鱼图标与黄金窗口标记）」切换 + 推荐钓法
  5. **日历**：整月潮汐日历（农历 + 红大潮 / 蓝中潮 / 绿小潮标签 + 潮差视图切换，点击任意天直达该日潮汐）
  6. **钓点**：舟山交互式钓点地图（高德/卫星/OSM + 预置点 + 自定义标记 + 专属渔情建议）
- 图片资源路径（位于 `frontend/public/images/`）：
  - `/images/zhoushan-hero.png`
  - `/images/moon-photo.png`
  - `/images/fish/black-bream.png`
  - `/images/fish/sea-bass.png`
  - `/images/fish/rockfish.png`
  - `/images/fish/hairtail.png`
  - `/images/fish/red-bream.png`
  - `/images/fish/croaker.png`


---

## 9. v1.2 升级规格（天气置顶 + 丝滑逐小时矩阵 + 精细大潮汐曲线 + 鲫鱼默认与多鱼种联动 + 钓点默认高德卫星图）

### 9.1 导航顺序与默认项变更
- **底部悬浮导航顺序（6 页）**：`天气（默认首页）` → `潮汐` → `风浪` → `鱼情` → `日历` → `钓点`
- **默认鱼种**：新增 **鲫鱼 (`crucian-carp`)** 并设为全局默认鱼种（台钓默认第一）。
- **钓点地图默认底图**：默认为 **高德卫星图（含路网地名标注）**，支持切换高德标准 / OSM。

### 9.2 后端 v1.2 增量扩展（完全向后兼容 v1.0 & v1.1）
1. **`hourlyDetail`（24 小时逐小时明细）补充以下字段**：
   - `feelsLike` (number, 体感温度 °C)
   - `precipProb` (number, 0–100 降水概率 %)
   - `dissolvedOxygenMgL` (number, 溶氧量 mg/L，基于水温、气压、风速做物理合理估算，如 3.2–9.5 mg/L)
   - `dissolvedOxygenDelta` (number, 相对上一小时溶氧变化，00:00 为 0)
   - `waterTempDelta` (number, 相对上一小时水温变化，00:00 为 0)
   - `tempComfort` (string, 如 `"很冷" | "偏冷" | "凉爽" | "舒适" | "偏热"`)
2. **`fishing.speciesForecast` 扩充并区分钓法分类（`台钓` / `路亚` / `海钓`），将「鲫鱼」置于首位**：
   - 必须包含以下 9 种鱼（**鲫鱼排第 1**，且保留原有 6 种海鱼与对应 `/images/fish/*.png` 路径）：
     1. `crucian-carp` — **鲫鱼**（`category: "台钓"`, `methods: ["台钓"]`, `image: "/images/fish/crucian-carp.png"`）
     2. `carp` — **鲤鱼**（`category: "台钓"`, `methods: ["台钓"]`, `image: "/images/fish/carp.png"`）
     3. `culter` — **翘嘴**（`category: "路亚"`, `methods: ["台钓", "路亚"]`, `image: "/images/fish/culter.png"`）
     4. `black-bream` — **黑鲷**（`category: "海钓"`, `methods: ["海钓", "路亚"]`, `image: "/images/fish/black-bream.png"`）
     5. `sea-bass` — **海鲈鱼**（`category: "海钓"`, `methods: ["海钓", "路亚"]`, `image: "/images/fish/sea-bass.png"`）
     6. `rockfish` — **虎头鱼**（`category: "海钓"`, `methods: ["海钓"]`, `image: "/images/fish/rockfish.png"`）
     7. `hairtail` — **带鱼**（`category: "海钓"`, `methods: ["海钓", "路亚"]`, `image: "/images/fish/hairtail.png"`）
     8. `red-bream` — **真鲷**（`category: "海钓"`, `methods: ["海钓"]`, `image: "/images/fish/red-bream.png"`）
     9. `croaker` — **黄姑鱼**（`category: "海钓"`, `methods: ["海钓"]`, `image: "/images/fish/croaker.png"`）
   - **差异化真实打分与安全约束**：
     - 不同鱼种对水温、气压、风力、潮汐、晨昏/夜钓敏感度不同（例如：鲫鱼耐低温、在稳定气压和晴天浅水午后升温窗口表现更佳；海鲈/黑鲷强依赖涨落潮转流；带鱼偏爱傍晚至夜间窗口），确保切换不同鱼种时 `score`、`hourlyScores[24]`、`goldenWindows`、`reason` 有真实合理的明显变化！
     - **海钓 vs 淡水台钓安全红线区分**：
       - 海钓鱼种（`category === "海钓"`）严格沿用海上安全红线（大风/阵风/浪高 >= 2.0m/预警/低能见度 → `hourlyScores <= 20`）；
       - 淡水台钓鱼种（如鲫鱼/鲤鱼）不受“海浪高 >= 2.0m”红线封顶，仅受极端大风（阵风 >= 17.2m/s 八级及以上或雷电/台风预警）封顶，普通海风海浪仅做合理扣分，保证内陆台钓指数贴近真实作钓体验！
   - 每项新增可选字段：`methods` (string[]), `goldenWindows` (`GoldenWindow[]`), `ratingLabel` (`"爆护" | "有口" | "一般" | "偏弱" | "谨慎"`), `fishIcons` (1 | 2 | 3)。
3. **`weather.rainNotice`** (string)：简洁降水提示语，例如 `"未来两小时不会下雨，放心出门吧"` 或 `"未来两小时预计有降水，建议携带雨具"`。

### 9.3 前端 v1.2 精细化升级要点
1. **默认首页 =「天气」页（放在底栏第 1 位）**：
   - 保持清爽干净的海洋蓝浅色风格，融合精细化钓鱼天气布局：
     - 预警横幅（若有大风/台风等预警，醒目显示级别）
     - 今日日期 + 农历 + **当前钓法与鱼种下拉/快捷切换（默认「台钓 · 鲫鱼」）+ 右侧弧形渐变评分表盘 + 黄金时段高亮 + 一句话实操钓鱼建议**
     - **横向可轻滑 4–5 格实况仪表卡片**：当前天气 / 气温弧形表（含今日最低最高）/ 风向指南针小罗盘 / 气压弧形表（含 24h 升降）/ 海温与湿度
     - 未来两小时降水提示胶囊条
     - **丝滑横向滚动 24 小时天气明细矩阵**（左侧冻结字段列：小时、天气、气温、体感、气压、降水、概率、湿度、风速、风向、阵风、浪高；右侧 24 小时列支持手指/鼠标顺滑横向滚动、顶部含气温走势曲线与「回到当前」定位按钮、风速与湿度带直观色阶）
     - 下方保留精简版「写实月亮月相卡 + 太阳昼夜弧线图」
2. **「潮汐」页（更大、更细节的 24 小时潮汐曲线）**：
   - 明显放大潮汐曲线高度（手机 270px+，桌面 340px+），增加每 0.5m 细网格、每 2 小时时间刻度、日出/日落竖向标记、涨潮/落潮区间底色提示
   - 支持手指/鼠标在曲线上**连续丝滑滑动（精确到 15 分钟插值）**，实时浮窗展示精确时刻、潮高（m / cm）、涨落速率（m/h）、距下一次满/干潮倒计时与当前潮段作钓提示
   - 下方潮汐表补充高/低潮潮差、赶海/作钓黄金潮段标注，并可展开逐小时潮位速率清单
3. **「鱼情」页（上方切换钓法与鱼种，右侧逐小时鱼情指数实时联动变化）**：
   - 顶部钓法分类：`台钓` / `路亚` / `海钓` / `全部`（默认选中 `台钓` + **默认鱼种「鲫鱼」**）
   - 下方横向鱼种切换胶囊条（鲫鱼排第一，展示鱼名与小图标）
   - 标题动态显示：`{钓法} · {鱼种}逐小时钓鱼指数` + 宜钓指数色阶 + 「鱼种对比图鉴」快捷切换（可随时看全部 9 种鱼的高清图鉴卡片与 24h 柱状对比）
   - 核心逐小时表：列为 `时间`（带黄金窗口星标 & 日出日落图标）| `天气` | `气温`（含冷暖标签）| `气压`（含升降箭头）| `风`（km/h + 彩色风级风向胶囊）| `水温`（含变化）| `水氧`（mg/L 含变化）| **`指数（鱼情）`**（右侧大号分值 + 爆护/有口/一般 + 1~3 条小鱼图标；**切换上方任意鱼种时，右侧整列指数、黄金窗口、饵料与建议即时动态变化！**）
4. **「钓点」页**：
   - 地图默认图层改为 **高德卫星图 + 路网地名标注**，依然保留切换「高德标准」与「OSM」按钮。


---

## 10. v1.3 升级规格（深海蓝高对比多彩主题 + 横向可滑动大潮汐图 + 有口绿色 + 全局字体调节 + 地图更高放大倍率）

1. **全站深海蓝高对比多彩主题**：
   - 主背景采用深海午夜蓝渐变（`#091526` → `#0F233F`），卡片采用深海蓝灰（`#132946` / `#163254`）配清晰微亮蓝边（`#244973`）；底部悬浮导航为深海毛玻璃配亮天蓝高亮胶囊。
   - 文字严格高对比度：主标题/核心数值纯白 `#FFFFFF` / `#F8FAFC`，正文 `#E2E8F0`，次级标签 `#93C5FD` / `#CBD5E1`（拒绝暗灰模糊字）。
   - 丰富语义色彩：潮汐冰青蓝、黄金窗口琥珀金、风速绿/蓝/黄/红多阶、温湿暖橙/冷蓝、大中小潮红/蓝/绿胶囊、预警醒目红橙。
   - 鱼类白底图放入精致浅冰白圆角图鉴徽章框内；月球图以圆形裁剪配柔和月晕无缝融入深蓝夜空卡片；海景横幅叠加深蓝渐变蒙版保证前景白字清晰可读。
2. **鱼情页「有口」改为鲜明绿色**：
   - 「爆护」与「有口」均采用鲜明翠绿/翡翠绿色系（绿色分值 + 绿色状态标签 + 绿色小鱼图标 + 柔和绿底框），与「一般（琥珀黄）」「偏弱（暖橙/灰蓝）」「谨慎（珊瑚红）」清晰区隔。
3. **全局字体大小调节功能**：
   - 支持 4 档全局字号：`标准 (100%)` / `偏大 (112%)` / `大字 (125%)` / `超大 (138%)`，持久化保存至 `localStorage`，通过动态调整根元素 `html` 的 `fontSize` 实现全站文字流畅缩放不乱版。
   - 顶部栏提供便捷 `Aa` 快捷字号按钮（点击弹窗或快速切换），同时在「设置」页提供完整 4 档字号选择器与实时预览示例。
4. **潮汐曲线图升级为大尺寸可横向滑动视图**：
   - 不再把 24 小时挤压在一屏内：将 24 小时 SVG 画布拉宽至 `1320px+`（约每小时 55px），高度放大至手机 `320px` / 桌面 `380px`，支持手指与鼠标顺滑横向滑动浏览全天；打开默认自动平滑定位到「现在」所在时段，并提供「回到现在」快捷按钮。
   - 左侧固定 Y 轴潮高刻度列，曲线保留 0.5m 细网格、每小时清晰刻度、日出/日落标记、满/干潮大胶囊、点击/拖动任意位置查看精确到 15 分钟的潮高、涨落速率与作钓建议。
5. **舟山钓点地图提高最大放大倍率**：
   - 地图 `maxZoom` 提升至 `21`（高德卫星与注记瓦片配置 `maxNativeZoom: 18, maxZoom: 21`，支持超清无缝放大看清礁石、堤坝与港湾细节，不出现灰屏/空白瓦片）；点击具体钓点定位缩放级别提升至 `17`，初始视图缩放更聚焦清晰。


---

## 11. v1.4 升级规格（舟山引航站实测水位真解析 + 科学多因子渔情算法 + 原生级手机端适配）

### 11.1 舟山本地官方实测水位真解析（`backend/src/providers/zhoushanOfficial.js`）
- 解析公开页面 `http://hai.tsphp.com/index.php` 中内嵌的 `var MENUS={...};` 实时站点 JSON：
  - `daishan` → 站点 `27`（高亭港区）
  - `dinghai` → 站点 `28`（定海港区）
  - `shenjiamen` → 站点 `30`（沈家门港区）
  - `yangshan` → 站点 `34`（洋山港区）
  - 其余站点（`zhujiajian`、`shengsi`、`dongji`）自动按经纬度匹配 `MENUS` 中有实测水位的最近港区，并标注实测站名与观测时间（如 `高亭港区 · 2026-12-26 18:55`）。
- 4 秒硬超时 + 5 分钟内存缓存；解析成功时返回：
  `official: { available: true, name: "舟山引航站实测", portName: "高亭港区", realtimeWaterLevelCm: 113, observedAt: "2026-12-26 18:55", note: "已接入高亭港区实时实测水位 1.13m（18:55）" }`。
- 当 `isToday` 且官方实测站点与当前站点直接对应（`daishan`/`dinghai`/`shenjiamen`/`yangshan`）且读数新鲜合理时，可将潮汐主卡的 `currentHeight` 与实测水位进行温和误差展示（或在 `sources.official` 中提供对比值，保持 24h 曲线连续无跳变）。

### 11.2 科学溶氧量与双模型渔情指数算法升级（`backend/src/fishingEngine.js` & `dataService.js`）
参考主流专业钓鱼算法（Solunar 日月引力理论 + 气压 3h 变化趋势 + 昼夜温差 + 饱和溶氧修正 + 海钓“涨三落四”潮流与转流高斯峰）：
1. **真实物理溶氧量公式**：
   - 采用标准淡水/海水饱和溶氧多项式 $DO_{sat}(T) = 14.62 - 0.3898T + 0.006969T^2 - 0.00005897T^3$，乘以实际水体溶氧饱和率（受风速复氧、气压、日照光合作用调节，落在 `0.58 ~ 0.86` 区间），使冬季 5–12°C 水体溶氧自然落在贴近实测的 **`5.0 ~ 8.2 mg/L`**（不再出现不合理的 9.5+ 满饱和值）。
2. **双模型多因子加权打分（0–100）**：
   - **气压与 3 小时变化趋势（核心开关）**：结合过去 3 小时 $\Delta P_{3h}$ 与 24h 趋势——稳升或锋面前微降（$-1.5 \sim -0.3\text{ hPa/3h}$）高分，骤降（$< -2.5\text{ hPa/3h}$）或极端冷高压压制扣分。
   - **水温适口曲线 + 日温差惩罚**：每种鱼配置专属 `[optMin, optMax]` 平滑适口曲线；全天温差 $< 5^\circ\text{C}$ 加分，$> 10^\circ\text{C}$ 扣分；冬季晴天午后 12:00–16:00 浅水升温窗口对鲫鱼/鲤鱼加分。
   - **溶氧量得分**：5.5–8.0 mg/L 优良，< 4.0 mg/L 缺氧扣分。
   - **海钓潮流速率（涨三落四）+ 转流高斯峰**：中速活流（`0.25–0.65 m/h`）最高分；满/干潮转流前后 ±45 分钟叠加高斯活跃峰（掠食鱼海鲈/黑鲷/带鱼权重更高）。
   - **Solunar 日月引力生物钟**：计算月亮中天（Major 活跃期 ±1h）与月出/月落、日出/日落（Minor 活跃期 ±1h）加成。
   - **风力风向修正 + 严格安全红线**：保留全部既有海钓/台钓安全红线规则不变。
3. **新增算法透明字段（可选向后兼容）**：
   - 在 `fishing.speciesForecast[i]` 中新增 `factorBreakdown`: `{ pressure, temp, oxygen, tideFlow, solunar, wind }`（各项 0–100 子分）与 `algorithmNote`（简明说明主控因子）。

### 11.3 原生级手机端适配升级（`frontend/`）
1. **手机端优先视口与安全区**：`viewport-fit=cover` + `safe-area-inset-top/bottom` 适配全面屏刘海与底部横条；桌面端居中呈现类移动端精致布局或自适应宽屏，手机端（360px–430px）零横向溢出、零文字裁切、所有主交互热区 ≥ 44px。
2. **手机端精简首屏**：顶部站点切换改为**点击展开底部弹出站点选择器（Bottom Sheet）**，大幅节省手机首屏高度；右上角保留 `Aa` 字号 + 刷新 + 设置图标。
3. **数据源透明度与官方实测水位展示**：
   - 潮汐主卡与数据源弹窗中醒目展示**舟山引航站实时实测水位**（当 `official.available === true` 时显示如 `高亭港区实测 1.13m · 18:55`）及清晰的数据来源说明（区分免费 Open-Meteo 模型 vs 调和潮汐推算 vs 和风官方预报）。
4. **鱼情表与因子拆解移动端优化**：
   - 375px 手机屏幕下 8 列鱼情明细表紧凑对齐、不折行不挤爆；点击任意小时或点击「算法依据」可展开该鱼种 6 维因子得分条（气压趋势 / 水温温差 / 溶氧 / 潮流转流 / Solunar日月 / 风力），让评分透明可解释。
5. **地图手机单手操控优化**：钓点详情使用手机底部抽屉（Bottom Sheet），图层切换/添加钓点/比例尺均避开底部悬浮导航与手势区。


---

## 12. v1.4.1 升级：连续 3 天（72 小时）无缝潮汐变化图 + Y 轴防裁切修复

1. **后端 `GET /api/dashboard` 在 `tide` 中新增可选字段 `multiDay`（向后兼容，不改原有 `tide.hourly` 24 点与 `tide.extremes`）**：
   ```json
   "multiDay": {
     "days": [
       { "dayIndex": 0, "date": "2026-12-26", "label": "今天", "shortDate": "12/26", "sunrise": "06:48", "sunset": "17:04", "tideType": "活汛·中潮" },
       { "dayIndex": 1, "date": "2026-12-27", "label": "明天", "shortDate": "12/27", "sunrise": "06:49", "sunset": "17:05", "tideType": "活汛·中潮" },
       { "dayIndex": 2, "date": "2026-12-28", "label": "后天", "shortDate": "12/28", "sunrise": "06:49", "sunset": "17:05", "tideType": "活汛·小潮" }
     ],
     "hourly": [
       { "index": 0, "dayIndex": 0, "date": "2026-12-26", "hour": "00:00", "height": 3.10, "trend": "rising" }
     ],
     "extremes": [
       { "dayIndex": 0, "date": "2026-12-26", "type": "high", "time": "01:15", "hourFloat": 1.25, "height": 3.38 }
     ]
   }
   ```
   - `multiDay.hourly` 包含连续 72 小时（`index` `0..71`，覆盖所选日期当天 + 后 2 天）及第 `72` 点（第 4 天 `00:00` 边界锚点，共 73 个点）确保 72 小时尾端平滑无折平！
   - `multiDay.extremes` 包含连续 3 天全部满/干潮极值点（`hourFloat` 为 `dayIndex * 24 + hour + minute/60`）。
2. **前端 `TideChart.tsx` 无缝渲染连续 72 小时可滑动潮汐曲线**：
   - 将画布无缝扩展为 3 天连续曲线（约 `3600px` 宽），每天午夜（`24:00` / `48:00`）绘制清晰日期分界虚线与顶部日期标签（`今天 12/26`、`明天 12/27`、`后天 12/28`），每天均标注日出/日落与全部满/干潮胶囊；
   - 精确 15 分钟探针与底部滑块覆盖完整 72 小时（`0 ~ 71.75h`），选中信息卡显示对应日期与时刻（如 `明天 02:15`）；
   - **修复左侧固定 Y 轴潮高刻度裁切问题**：加宽左侧 Y 轴固定列并留足内边距，确保 `4.5m / 4.0m / 3.5m` 完整显示绝不裁切。


---

## 13. v1.5 升级规格（天气逐小时矩阵扩展至连续 7 天 168h + 潮汐曲线扩展至连续 7 天 168h）

### 13.1 后端扩展（100% 向后兼容已有 24h 字段）
1. **`GET /api/dashboard` 新增 `hourlyDetail7d`（连续 7 天 168 小时逐小时天气明细）**：
   - Open-Meteo 请求 `forecast_days` 提升至 `9`（保证查询今/明/后天时都能覆盖连续 7 天真实逐小时预报；超出部分平滑衔接季节规律，无断层）。
   - `hourlyDetail7d` 为长度 **168** 的数组（`index: 0..167`，对应 `[date, date+1, ..., date+6]` 共 7 整天），每项在包含 `hourlyDetail` 全部字段的基础上增加：
     `{ index, dayIndex, date, dayLabel, shortDate, weekday }`（例如 `dayLabel: "今天"|"明天"|"后天"|"周二"`, `shortDate: "12/26"`）。
   - 原有 `hourlyDetail`（24 项）保持不变，且 `hourlyDetail7d.slice(0, 24)` 的核心数值与 `hourlyDetail` 完全一致。
2. **`GET /api/dashboard` 的 `tide.multiDay` 扩展为连续 7 天（168 小时）**：
   - `days`: 长度 **7**（`dayIndex: 0..6`，对应 `date` 起连续 7 天，每天含 `date, label, shortDate, weekday, sunrise, sunset, tideType`）
   - `hourly`: 长度 **169**（`index: 0..168`，包含 7 天完整 168 小时 + 第 8 天 `00:00` 平滑边界锚点），跨 6 个午夜（24h/48h/72h/96h/120h/144h）连续平滑无跳变
   - `extremes`: 连续 7 天全部满/干潮极值点（`dayIndex: 0..6`，`hourFloat` 覆盖 `0..168` 且严格递增）
   - 原有 `tide.hourly`（24 项）与 `tide.extremes`（当日极值）保持不变。

### 13.2 前端升级
1. **天气页 `HourlyWeatherMatrix.tsx` 升级为连续 7 天（168 小时）丝滑横向滚动矩阵**：
   - 左侧冻结 12 项字段标签列不变，右侧无缝衔接 7 天共 168 小时列，在每个 00:00 处绘制柔和跨日分界线与顶部日期横幅标头；
   - 顶部提供 7 天快捷跳转胶囊（`今天 / 明天 / 后天 / 周X...` + `回到当前`），点选即平滑滚动至该日对应时段，初次加载自动定位到当前小时；
   - 顶部 SVG 气温折线色带覆盖连续 7 天走势，轻量高效保证手机端 60fps 流畅横滑。
2. **潮汐页 `TideChart.tsx` 升级为连续 7 天（168 小时）无缝潮汐长卷**：
   - 标题更新为「未来 7 天潮汐曲线（168h）」，画布按每小时约 `42px` 布局（总宽约 `7100px`，手机高 320px / 桌面高 380px，保持轻量 SVG 无重滤镜确保手机端顺滑滚动）；
   - 左侧 64px 固定 Y 轴刻度零裁切；每天午夜（24h/48h/.../144h）绘制日期分界虚线与顶部日期胶囊，每天标注日出/日落虚线及全部满潮/干潮标签；
   - 顶部提供 7 天快捷定位胶囊（横向轻滑，含「回到现在」），15 分钟精确探针与滑块无缝覆盖全部 168 小时（`0..671` 格），顶部读数卡显示对应日期+时刻、潮高、涨落速率、跨日倒计时与作钓提示。


---

## 14. v1.5.1 修复规格（消除逐小时一刀切死板 20 分 + 顶部与表格鱼情指数严格对齐）

1. **消除悬崖式硬封顶与死板 `20, 20, 20`**：
   - **淡水鱼种（`crucian-carp` / `carp` / `culter`）**：内陆避风水域不再因海面 10m 瞬时阵风 17.2m/s 被硬锁死成 20；改为仅在 **雷电/台风预警** 或 **持续平均风速 ≥ 17.2 m/s（8 级大风）** 或 **极端阵风 ≥ 24.5 m/s（10 级狂风）** 时触发极端安全封顶；常规大风与阵风使用平滑连续衰减，确保全天 24 小时呈现清晰自然的梯度变化。
   - **海钓鱼种（`black-bream` 等 6 种）**：按每个小时自身海况独立判定安全封顶（不因其他小时连坐），且触发安全封顶（仍严格 `<= 20`）时，将原始 0–100 分比例平滑映射到 **`8 ~ 20`**（如 `Math.round(8 + (rawScore / 100) * 12)`），既守住 `<= 20` 安全警示红线，又保留各小时潮汐/转流/溶氧的细微区分度，绝不出现 24 行一模一样的 `20`。
2. **顶部鱼种卡片分值与下方逐小时表格严格对齐**：
   - 后端在 `speciesForecast[i]` 中新增 `currentHourScore`（查看今天时为北京时间当前小时 `hourlyScores[nowHour]`，非今天为 `null`）、`dayAvgScore`（24h 均分）、`peakScore`（24h 最高分）；查看今天时 `score` 与 `currentHourScore` 保持严格一致（非今天取白天核心时段 06:00–20:00 均分），`ratingLabel` 与 `fishIcons` 严格匹配 `score`。
   - 前端在 `FishingPage.tsx` 与 `WeatherPage.tsx` 顶部大号分数处明确标注 `当前 HH:00 指数`（非今天标注 `全天综合指数`），并展示 `日均 XX · 峰值 XX`；下方逐小时明细表高亮标注当前小时「当前」行，确保上下读数一眼 100% 一致。
