/**
 * 舟山经典预置钓点（12 个）+ 四季鱼种/钓法知识库
 */

export const PRESET_SPOTS = [
  {
    id: 'preset-shenjiamen-breakwater',
    name: '沈家门鲁家峙防波堤',
    stationId: 'shenjiamen',
    lat: 29.9395,
    lng: 122.2975,
    terrain: '防波堤/码头',
    methods: ['岸钓', '路亚', '矶钓'],
    fishSpecies: ['黑鲷', '海鲈鱼', '虎头鱼', '带鱼'],
    notes: '交通便利，涨潮半潮后鱼口明显，注意船只过往涌浪',
    isPreset: true,
  },
  {
    id: 'preset-putuoshan-qianbu',
    name: '普陀山千步沙礁岩',
    stationId: 'shenjiamen',
    lat: 30.017,
    lng: 122.3905,
    terrain: '沙滩/礁岩',
    methods: ['岸钓', '矶钓', '赶海'],
    fishSpecies: ['黑鲷', '虎头鱼', '海鲈鱼', '梭子蟹'],
    notes: '景区内需遵守管理规定，礁石湿滑且涨潮迅速，务必关注潮位',
    isPreset: true,
  },
  {
    id: 'preset-taohua-tawan',
    name: '桃花岛塔湾金沙',
    stationId: 'shenjiamen',
    lat: 29.8125,
    lng: 122.2715,
    terrain: '沙滩/礁石',
    methods: ['岸钓', '矶钓', '赶海', '船钓'],
    fishSpecies: ['黑鲷', '鲳鱼', '海鲈鱼', '虎头鱼'],
    notes: '离岛水质清澈，出钓请预留轮渡班次时间，注意海况变化',
    isPreset: true,
  },
  {
    id: 'preset-zhujiajian-dongsha',
    name: '朱家尖东沙海滩',
    stationId: 'zhujiajian',
    lat: 29.8785,
    lng: 122.4185,
    terrain: '沙滩/礁石',
    methods: ['岸钓', '路亚', '赶海'],
    fishSpecies: ['黑鲷', '虎头鱼', '海鲈鱼', '梭子蟹'],
    notes: '沙滩缓坡适合低潮赶海，涨潮时注意回流与湿滑礁石',
    isPreset: true,
  },
  {
    id: 'preset-zhujiajian-daqingshan',
    name: '朱家尖大青山情人岛',
    stationId: 'zhujiajian',
    lat: 29.8645,
    lng: 122.4045,
    terrain: '礁岩/岬角',
    methods: ['矶钓', '路亚', '岸钓'],
    fishSpecies: ['黑鲷', '海鲈鱼', '石斑鱼', '虎头鱼'],
    notes: '外海礁岩视野开阔，风浪较大时切勿下礁，结伴出钓',
    isPreset: true,
  },
  {
    id: 'preset-dinghai-changzhi',
    name: '定海长峙岛东堤',
    stationId: 'dinghai',
    lat: 29.9855,
    lng: 122.1465,
    terrain: '防波堤/岸线',
    methods: ['岸钓', '路亚', '矶钓'],
    fishSpecies: ['黑鲷', '海鲈鱼', '虎头鱼'],
    notes: '本岛近郊交通方便，堤坝护岸注意防滑，涨潮初流海鲈活跃',
    isPreset: true,
  },
  {
    id: 'preset-daishan-lulan',
    name: '岱山鹿栏晴沙',
    stationId: 'daishan',
    lat: 30.2755,
    lng: 122.2445,
    terrain: '沙滩/礁石',
    methods: ['岸钓', '赶海', '路亚'],
    fishSpecies: ['黑鲷', '海鲈鱼', '虎头鱼', '梭子蟹'],
    notes: '沙滩浅水区适合低潮赶海，夏季注意防晒与涨潮时间',
    isPreset: true,
  },
  {
    id: 'preset-daishan-gaoting',
    name: '岱山高亭中心渔港防波堤',
    stationId: 'daishan',
    lat: 30.2455,
    lng: 122.2095,
    terrain: '防波堤/码头',
    methods: ['岸钓', '矶钓', '路亚'],
    fishSpecies: ['黑鲷', '海鲈鱼', '鲳鱼', '带鱼'],
    notes: '渔港内侧相对避风，夜间灯光区诱鱼，注意航道船只与缆绳',
    isPreset: true,
  },
  {
    id: 'preset-shengsi-jihu',
    name: '嵊泗基湖沙滩',
    stationId: 'shengsi',
    lat: 30.7165,
    lng: 122.4625,
    terrain: '沙滩/礁岩',
    methods: ['岸钓', '赶海', '路亚'],
    fishSpecies: ['黑鲷', '鲳鱼', '虎头鱼', '梭子蟹'],
    notes: '东海渔场近岸潮差较大，赶海请提前查看满潮线',
    isPreset: true,
  },
  {
    id: 'preset-shengsi-liujingtan',
    name: '嵊泗六井潭礁岩',
    stationId: 'shengsi',
    lat: 30.7545,
    lng: 122.4705,
    terrain: '礁岩/岬角',
    methods: ['矶钓', '岸钓', '路亚'],
    fishSpecies: ['黑鲷', '石斑鱼', '海鲈鱼', '虎头鱼'],
    notes: '外礁深水区，涌浪较强时严禁下礁，务必结伴并穿救生衣',
    isPreset: true,
  },
  {
    id: 'preset-dongji-miaozihu',
    name: '东极庙子湖码头',
    stationId: 'dongji',
    lat: 30.1935,
    lng: 122.6825,
    terrain: '码头/礁岩',
    methods: ['矶钓', '岸钓', '路亚', '船钓'],
    fishSpecies: ['黑鲷', '海鲈鱼', '石斑鱼', '带鱼'],
    notes: '东极列岛清水区，船钓资源好，注意班船时间与风浪变化',
    isPreset: true,
  },
  {
    id: 'preset-yangshan-xiaoyangshan',
    name: '洋山港小洋山礁岸',
    stationId: 'yangshan',
    lat: 30.6285,
    lng: 122.0585,
    terrain: '礁岸/防波堤',
    methods: ['矶钓', '岸钓', '船钓'],
    fishSpecies: ['黑鲷', '海鲈鱼', '鲳鱼', '带鱼'],
    notes: '港区需遵守通行规定，不要进入作业码头与主航道',
    isPreset: true,
  },
];

const ALL_SEASONS = ['春季', '夏季', '秋季', '冬季'];

/**
 * 四季鱼种知识库。activity: 高/中/低
 */
export const SEASON_KNOWLEDGE = {
  春季: {
    fish: [
      {
        name: '海鲈鱼',
        activity: '高',
        bait: '米诺 / 软虫 / 活虾',
        depth: '河口/急流中上层',
        tip: '春季海鲈进入近岸产卵前旺食期，晨昏涨潮用米诺沿礁边搜索',
      },
      {
        name: '黑鲷',
        activity: '中',
        bait: '南极虾 / 红虫 / 沙蚕',
        depth: '近礁底层',
        tip: '春季黑鲷逐渐向浅礁靠拢，选晴朗涨潮初流打窝守钓',
      },
      {
        name: '马鲛鱼',
        activity: '高',
        bait: '铁板 / 米诺 / 活饵',
        depth: '中上层水域',
        tip: '春季马鲛鱼群洄游经过舟山外海，船钓铁板收线要快',
      },
      {
        name: '虎头鱼',
        activity: '中',
        bait: '活虾 / 沙蚕 / 小杂鱼',
        depth: '礁石缝隙/底层',
        tip: '春季礁石边虎头鱼开口积极，贴底轻逗效果更好',
      },
      {
        name: '鲳鱼',
        activity: '中',
        bait: '虾肉 / 鲳鱼专用饵',
        depth: '中层水域',
        tip: '春季鲳鱼群尚在近岸外围，船钓浮游饵更易开口',
      },
      {
        name: '石斑鱼',
        activity: '中',
        bait: '活虾 / 小活鱼',
        depth: '深礁底层',
        tip: '春季水温回升，深礁区石斑开始活动，注意慢收慢逗',
      },
    ],
    summary: '春季水温回升，海鲈、马鲛陆续活跃，优先把握晨昏涨潮窗口。',
  },
  夏季: {
    fish: [
      {
        name: '石斑鱼',
        activity: '高',
        bait: '活虾 / 小活鱼 / 假饵',
        depth: '深礁底层',
        tip: '夏季石斑活跃于深水礁缝，夜间与清晨用活虾贴底作钓',
      },
      {
        name: '海鳗',
        activity: '高',
        bait: '小杂鱼 / 鱿鱼块',
        depth: '近礁底层',
        tip: '夏季夜钓海鳗效果好，铅坠贴底并注意摘钩防咬',
      },
      {
        name: '鱿鱼',
        activity: '高',
        bait: '木虾 / 荧光假饵',
        depth: '中上层灯光区',
        tip: '夏季夜间港湾灯光下用木虾抽逗，是路亚好选择',
      },
      {
        name: '海鲈鱼',
        activity: '中',
        bait: '软虫 / 活虾 / 小胖',
        depth: '桥墩/急流区',
        tip: '夏季海鲈多躲入阴凉桥墩与流沟，清晨黄昏路亚更佳',
      },
      {
        name: '黑鲷',
        activity: '中',
        bait: '南极虾 / 红虫 / 活虾',
        depth: '近礁底层',
        tip: '夏季黑鲷偏夜行，夜钓浅礁与港湾内缘收获更稳',
      },
      {
        name: '鲳鱼',
        activity: '中',
        bait: '虾肉 / 浮游饵',
        depth: '中层水域',
        tip: '夏季鲳鱼群随暖流靠近，船钓中层浮游饵效果稳定',
      },
    ],
    summary: '夏季高温多台风，夜钓与清晨黄金窗口更安全高效，留意官方预警。',
  },
  秋季: {
    fish: [
      {
        name: '带鱼',
        activity: '高',
        bait: '带鱼钩 / 秋刀鱼块 / 荧光假饵',
        depth: '近海中下层',
        tip: '秋季带鱼汛期来临，船钓夜钓使用荧光假饵与鱼块串钩',
      },
      {
        name: '鲳鱼',
        activity: '高',
        bait: '虾肉 / 鲳鱼专用饵',
        depth: '中层水域',
        tip: '秋季鲳鱼群肥美活跃，船钓中层浮游饵并注意及时换饵',
      },
      {
        name: '海鲈鱼',
        activity: '高',
        bait: '米诺 / 软虫 / 活虾',
        depth: '河口/急流区',
        tip: '秋季海鲈追食凶猛，晨昏涨潮用米诺快速搜索' ,
      },
      {
        name: '黑鲷',
        activity: '中',
        bait: '南极虾 / 红虫 / 活虾',
        depth: '近礁底层',
        tip: '秋季黑鲷为越冬积蓄能量，礁边打窝守底效果好',
      },
      {
        name: '虎头鱼',
        activity: '中',
        bait: '活虾 / 沙蚕 / 小杂鱼',
        depth: '礁石缝隙/底层',
        tip: '秋季虎头鱼口好，矶钓贴底轻逗即可',
      },
      {
        name: '梭子蟹',
        activity: '高',
        bait: '蟹笼 / 鸡肠 / 小杂鱼',
        depth: '沙滩浅水/泥底',
        tip: '秋季梭子蟹肥美，低潮前后赶海下笼收获多，注意防夹',
      },
    ],
    summary: '秋季鱼情最旺，带鱼、鲳鱼汛期叠加海鲈旺食，大风天注意安全。',
  },
  冬季: {
    fish: [
      {
        name: '黑鲷',
        activity: '高',
        bait: '南极虾 / 红虫 / 活虾',
        depth: '近礁底层',
        tip: '冬季大黑鲷活跃期，建议涨潮初流用南极虾打窝搜礁底',
      },
      {
        name: '海鲈鱼',
        activity: '中',
        bait: '软虫 / 活虾 / 慢收米诺',
        depth: '桥墩/急流区',
        tip: '冬季海鲈活性降低，选背风深水区慢收搜底',
      },
      {
        name: '带鱼',
        activity: '中',
        bait: '带鱼钩 / 秋刀鱼块',
        depth: '近海中下层',
        tip: '冬汛带鱼仍可船钓，风浪偏大时选近岸避风航线',
      },
      {
        name: '虎头鱼',
        activity: '中',
        bait: '活虾 / 沙蚕 / 小杂鱼',
        depth: '礁石缝隙/底层',
        tip: '冬季虎头鱼躲入深缝，矶钓贴底慢逗',
      },
      {
        name: '鲳鱼',
        activity: '低',
        bait: '虾肉 / 浮游饵',
        depth: '中层水域',
        tip: '冬季鲳鱼群外移，近岸偶见，不建议作为主攻鱼种',
      },
    ],
    summary: '冬季水温偏低，鱼群偏底层，黑鲷为主攻；注意北风阵风与保暖防滑。',
  },
};

export function getSeasonFish(season) {
  return SEASON_KNOWLEDGE[season]?.fish || SEASON_KNOWLEDGE['冬季'].fish;
}

export function getSeasonSummary(season) {
  return SEASON_KNOWLEDGE[season]?.summary || '';
}

/** 在当前季节鱼种表中查找 */
export function findFishInSeason(fishName, season) {
  const list = getSeasonFish(season);
  return list.find((f) => f.name === fishName) || null;
}

/** 在所有季节中查找鱼种（用于非当季判断） */
export function findFishAnySeason(fishName) {
  const found = [];
  for (const season of ALL_SEASONS) {
    const item = SEASON_KNOWLEDGE[season].fish.find((f) => f.name === fishName);
    if (item) found.push({ season, ...item });
  }
  return found;
}

export const METHOD_NAMES = ['岸钓', '矶钓', '船钓', '路亚', '赶海'];

/**
 * v1.2 分鱼种渔情卡片元数据（9 种，鲫鱼置顶为默认第 1 位）
 * category: 台钓 | 路亚 | 海钓
 * seasons[season] = { activity: '高'|'中'|'低', tip: '...' }
 */
export const SPECIES_FORECAST_META = [
  {
    id: 'crucian-carp',
    name: '鲫鱼',
    image: '/images/fish/crucian-carp.png',
    category: '台钓',
    methods: ['台钓'],
    bait: '红虫 / 蚯蚓 / 商品鲫鱼饵',
    depth: '浅水草边/1-2米',
    seasons: {
      春季: { activity: '高', tip: '春季鲫鱼产卵前旺食，浅滩草边红虫逗钓效果最好' },
      夏季: { activity: '中', tip: '夏季鲫鱼避高温，选早晚凉爽窗口与阴凉草洞' },
      秋季: { activity: '高', tip: '秋季鲫鱼贴膘期全天有口，午后升温浅水更佳' },
      冬季: { activity: '中', tip: '冬季鲫鱼耐低温，向阳深水草窝小钩细线慢守' },
    },
  },
  {
    id: 'carp',
    name: '鲤鱼',
    image: '/images/fish/carp.png',
    category: '台钓',
    methods: ['台钓'],
    bait: '玉米 / 商品鲤鱼饵 / 螺肉',
    depth: '底层深水/3-6米',
    seasons: {
      春季: { activity: '中', tip: '春季鲤鱼靠岸觅食，选深浅交界处底钓' },
      夏季: { activity: '高', tip: '夏季鲤鱼夜钓活跃，傍晚至前半夜守底效果佳' },
      秋季: { activity: '高', tip: '秋季鲤鱼进食积极，玉米打窝守底更稳' },
      冬季: { activity: '低', tip: '冬季鲤鱼活性低，选背风向阳深水区慢守' },
    },
  },
  {
    id: 'culter',
    name: '翘嘴',
    image: '/images/fish/culter.png',
    category: '路亚',
    methods: ['台钓', '路亚'],
    bait: '亮片 / 米诺 / 活饵',
    depth: '中上层/水面系',
    seasons: {
      春季: { activity: '中', tip: '春季翘嘴在浅滩追食，晨昏亮片慢收搜索' },
      夏季: { activity: '高', tip: '夏季翘嘴晨昏水面炸水，波爬与米诺路亚效果佳' },
      秋季: { activity: '高', tip: '秋季翘嘴集群捕食，晨昏窗口米诺快速搜索' },
      冬季: { activity: '低', tip: '冬季翘嘴外移深水，近岸窗口较难稳定开口' },
    },
  },
  {
    id: 'black-bream',
    name: '黑鲷',
    image: '/images/fish/black-bream.png',
    category: '海钓',
    methods: ['海钓', '路亚'],
    bait: '南极虾 / 红虫 / 活虾',
    depth: '近礁底层',
    seasons: {
      春季: { activity: '中', tip: '春季黑鲷向浅礁靠拢，涨潮初流打窝守钓' },
      夏季: { activity: '中', tip: '夏季黑鲷偏夜行，夜钓浅礁与港湾内缘更稳' },
      秋季: { activity: '中', tip: '秋季黑鲷为越冬积蓄能量，礁边打窝守底效果好' },
      冬季: { activity: '高', tip: '冬季大黑鲷活跃期，建议涨潮初流用南极虾打窝搜礁底' },
    },
  },
  {
    id: 'sea-bass',
    name: '海鲈鱼',
    image: '/images/fish/sea-bass.png',
    category: '海钓',
    methods: ['海钓', '路亚'],
    bait: '米诺 / 软虫 / 活虾',
    depth: '河口/桥墩/急流中上层',
    seasons: {
      春季: { activity: '高', tip: '春季海鲈进入近岸旺食期，晨昏涨潮用米诺沿礁边搜索' },
      夏季: { activity: '中', tip: '夏季海鲈多躲入阴凉桥墩与流沟，清晨黄昏路亚更佳' },
      秋季: { activity: '高', tip: '秋季海鲈追食凶猛，晨昏涨潮用米诺快速搜索' },
      冬季: { activity: '中', tip: '冬季海鲈活性降低，选背风深水区慢收搜底' },
    },
  },
  {
    id: 'rockfish',
    name: '虎头鱼',
    image: '/images/fish/rockfish.png',
    category: '海钓',
    methods: ['海钓'],
    bait: '活虾 / 沙蚕 / 小杂鱼',
    depth: '礁石缝隙/底层',
    seasons: {
      春季: { activity: '中', tip: '春季礁石边虎头鱼开口积极，贴底轻逗效果更好' },
      夏季: { activity: '中', tip: '夏季虎头鱼躲入深礁缝，清晨与夜钓贴底更稳' },
      秋季: { activity: '中', tip: '秋季虎头鱼口好，矶钓贴底轻逗即可' },
      冬季: { activity: '中', tip: '冬季虎头鱼躲入深缝，矶钓贴底慢逗' },
    },
  },
  {
    id: 'hairtail',
    name: '带鱼',
    image: '/images/fish/hairtail.png',
    category: '海钓',
    methods: ['海钓', '路亚'],
    bait: '带鱼钩 / 秋刀鱼块 / 荧光假饵',
    depth: '近海中下层',
    seasons: {
      春季: { activity: '低', tip: '春季带鱼群多在较远外海，近岸偶见' },
      夏季: { activity: '低', tip: '夏季带鱼非近岸主攻鱼种，船钓外海偶有收获' },
      秋季: { activity: '高', tip: '秋季带鱼汛期来临，船钓夜钓使用荧光假饵与鱼块串钩' },
      冬季: { activity: '中', tip: '冬汛带鱼仍可船钓，风浪偏大时选近岸避风航线' },
    },
  },
  {
    id: 'red-bream',
    name: '真鲷',
    image: '/images/fish/red-bream.png',
    category: '海钓',
    methods: ['海钓'],
    bait: '南极虾 / 活虾 / 沙蚕',
    depth: '礁石底层/中层',
    seasons: {
      春季: { activity: '中', tip: '春季真鲷随水温回升靠礁，选深水礁位钓底' },
      夏季: { activity: '中', tip: '夏季真鲷早晚活跃，夜钓深礁用活虾效果佳' },
      秋季: { activity: '高', tip: '秋季真鲷肥美旺食，涨潮初流用南极虾打窝守礁底' },
      冬季: { activity: '中', tip: '冬季真鲷偏深水，选避风深礁位慢节奏守钓' },
    },
  },
  {
    id: 'croaker',
    name: '黄姑鱼',
    image: '/images/fish/croaker.png',
    category: '海钓',
    methods: ['海钓'],
    bait: '沙蚕 / 虾肉 / 小鱼块',
    depth: '近岸沙泥底/中下层',
    seasons: {
      春季: { activity: '中', tip: '春季黄姑鱼沿岸索饵，沙滩与泥底岸段守钓' },
      夏季: { activity: '高', tip: '夏季黄姑鱼活跃，夜间近岸沙泥底用沙蚕守钓' },
      秋季: { activity: '中', tip: '秋季黄姑鱼群聚近岸，转流窗口底钓效果佳' },
      冬季: { activity: '低', tip: '冬季黄姑鱼外移深水，近岸较难有稳定鱼口' },
    },
  },
];

export function getSpeciesForecastMeta() {
  return SPECIES_FORECAST_META;
}

export function publicPresetSpots() {
  return PRESET_SPOTS.map((s) => ({ ...s }));
}
