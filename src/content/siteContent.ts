export interface ContentSection {
  heading: string;
  paragraphs: string[];
  items?: string[];
}

export interface CreditEntry {
  name: string;
  role: string;
  note?: string;
  href?: string;
}

export interface CreditGroup {
  heading: string;
  entries: CreditEntry[];
}

export interface ChangelogRelease {
  version: string;
  date: string;
  title: string;
  summary: string;
  changes: string[];
}

export const appVersion = "0.1.4";

export const privacyPolicy = {
  updatedAt: "2026-11-15",
  intro:
    "本页面说明《小蓝调度员》在当前版本中如何处理浏览器本地数据。请根据实际运营情况在发布前复核并更新本页。",
  sections: [
    {
      heading: "本地保存的信息",
      paragraphs: [
        "游戏会在当前浏览器中保存主题、声音、调试开关、关卡解锁与星级记录，以及地图编辑器草稿。",
        "这些信息用于恢复游戏设置和创作内容，当前版本不会将其上传到服务器。",
      ],
    },
    {
      heading: "不收集的信息",
      paragraphs: [
        "当前版本不要求注册账号，不收集姓名、联系方式、精确位置、支付信息或其他个人身份信息。",
      ],
    },
    {
      heading: "外部链接",
      paragraphs: [
        "主菜单中的作者署名链接会跳转至第三方网站。跳转后的信息处理方式以该网站公布的政策为准。",
      ],
    },
    {
      heading: "清除本地数据",
      paragraphs: [
        "你可以通过浏览器站点设置清除本地存储。清除后，游戏设置、关卡进度和未导出的编辑器草稿可能无法恢复。",
      ],
    },
  ] satisfies ContentSection[],
};

// 修改鸣谢内容和署名时，只需编辑下方数组。
export const creditGroups: CreditGroup[] = [
  {
    heading: "项目与制作",
    entries: [
      { name: "黄导", role: "游戏设计、运营逻辑与开发", href: "https://hd.berorg.com" },
      { name: "小蓝调度员项目组", role: "地图与玩法测试" },
    ],
  },
  {
    heading: "内容与支持",
    entries: [
      { name: "校园运营调研", role: "站点分类、客流场景与规则参考" },
      { name: "参与测试的同学", role: "体验反馈与问题复现" },
    ],
  },
  {
    heading: "技术与开源基础",
    entries: [
      { name: "React", role: "界面框架", href: "https://react.dev" },
      { name: "Vite", role: "开发与构建工具", href: "https://vite.dev" },
      { name: "TypeScript", role: "类型系统", href: "https://www.typescriptlang.org" },
    ],
  },
];

export const changelogReleases: ChangelogRelease[] = [
  {
    version: "0.1.4",
    date: "2026-11-16",
    title: "人员流动模型重构",
    summary:
      "客流不再依赖单一站点的固定权重，而是根据站点类型、区域人数和各时段的流向规则动态计算。",
    changes: [
      "新增宿舍、教学区、学院楼、自习区和生活区的人员流动属性。",
      "站点增加区域人数参数，同类型站点会按人数分摊客流。",
      "客流时段支持为每种来源类型单独配置教学楼、学院楼、生活区等目的比例。",
      "地图编辑器新增人员流动、时段和分类目的权重控件。",
      "旧地图继续兼容导入，并可按时间段套用新的分类流模板。",
      "多个客流时段重叠时，由开始时间更晚的时段接管重叠区间。",
      "补充人员流动、人口分摊、类别目的地和时段重叠测试。",
    ],
  },
  {
    version: "0.1.3",
    date: "2026-11-15",
    title: "正式运营与多媒体体验",
    summary:
      "完成六关运营流程、多起点调度、维修体系、新手引导和音频系统，确立首个正式发布基线。",
    changes: [
      "完成六关地图、顺序解锁、关卡目标卡、评分和五星结算。",
      "支持拖车与维修工人从多个站点开始，并在编辑器中按站点设置初始数量。",
      "新增拖车与工人跨站维修、自动补电和还车疏导。",
      "拖车托运数量支持 0–20 辆调节，载量越高装卸和行驶越慢。",
      "等待超时改为概率投诉，降低第一关需求并放缓实时时间流速。",
      "新增第一关分步新手引导，支持进度显示和随时跳过。",
      "加入主菜单与游戏独立背景音乐、交互音效和网站图标。",
      "优化地图情报、调度记录、通知横幅和响应式界面。",
    ],
  },
];
