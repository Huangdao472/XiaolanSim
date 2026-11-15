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
