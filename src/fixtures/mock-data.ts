export interface MockOutlineItem {
  level: 1 | 2 | 3;
  text: string;
}

export interface MockPage {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  tags: string[];
  wordCount: number;
  outline: MockOutlineItem[];
}

export interface MockSection {
  id: string;
  name: string;
  pages: MockPage[];
}

export interface MockNotebook {
  id: string;
  name: string;
  icon: string;
  sections: MockSection[];
}

export interface PageLocation {
  notebook: MockNotebook;
  section: MockSection;
  page: MockPage;
}

function page(
  id: string,
  title: string,
  createdAt: string,
  updatedAt: string,
  tags: string[],
  wordCount: number,
  outline: MockOutlineItem[],
): MockPage {
  return { id, title, createdAt, updatedAt, tags, wordCount, outline };
}

export const INITIAL_PAGE_ID = "page-work-plan";

export const MOCK_NOTEBOOKS: MockNotebook[] = [
  {
    id: "notebook-work",
    name: "工作",
    icon: "📘",
    sections: [
      {
        id: "section-work-project",
        name: "项目",
        pages: [
          page(
            "page-work-plan",
            "素笺 v0.1 规划",
            "2026-11-12T09:24:00+08:00",
            "2026-12-01T16:40:00+08:00",
            ["规划", "v0.1"],
            1280,
            [
              { level: 1, text: "目标与边界" },
              { level: 2, text: "文件优先" },
              { level: 2, text: "键盘优先" },
              { level: 1, text: "里程碑" },
              { level: 2, text: "工程骨架" },
              { level: 2, text: "三栏导航" },
              { level: 1, text: "风险" },
            ],
          ),
          page(
            "page-work-review",
            "技术方案评审",
            "2026-11-18T14:10:00+08:00",
            "2026-11-29T18:05:00+08:00",
            ["技术"],
            960,
            [
              { level: 1, text: "背景" },
              { level: 1, text: "存储与索引" },
              { level: 2, text: "原子写入" },
              { level: 2, text: "索引可重建" },
              { level: 1, text: "IPC 契约" },
              { level: 1, text: "结论" },
            ],
          ),
          page(
            "page-work-weekly",
            "本周进度",
            "2026-11-25T09:00:00+08:00",
            "2026-12-01T10:20:00+08:00",
            ["周报"],
            640,
            [
              { level: 1, text: "已完成" },
              { level: 1, text: "进行中" },
              { level: 1, text: "下周" },
            ],
          ),
        ],
      },
      {
        id: "section-work-meeting",
        name: "会议",
        pages: [
          page(
            "page-work-standup",
            "周会纪要",
            "2026-11-04T10:35:00+08:00",
            "2026-11-25T11:05:00+08:00",
            ["会议"],
            720,
            [
              { level: 1, text: "参会" },
              { level: 1, text: "议题" },
              { level: 2, text: "搜索性能" },
              { level: 2, text: "主题切换" },
              { level: 1, text: "待办" },
            ],
          ),
          page(
            "page-work-alignment",
            "需求对齐",
            "2026-11-14T15:20:00+08:00",
            "2026-11-28T16:45:00+08:00",
            ["会议", "需求"],
            880,
            [
              { level: 1, text: "目标用户" },
              { level: 1, text: "本期范围" },
              { level: 2, text: "三栏布局" },
              { level: 2, text: "快捷键" },
              { level: 1, text: "待确认" },
            ],
          ),
          page(
            "page-work-retro",
            "复盘记录",
            "2026-11-21T17:30:00+08:00",
            "2026-11-30T19:12:00+08:00",
            ["复盘"],
            540,
            [
              { level: 1, text: "做得好" },
              { level: 1, text: "可改进" },
              { level: 1, text: "行动项" },
            ],
          ),
        ],
      },
    ],
  },
  {
    id: "notebook-life",
    name: "生活",
    icon: "🌱",
    sections: [
      {
        id: "section-life-reading",
        name: "读书",
        pages: [
          page(
            "page-life-design",
            "设计中的设计",
            "2026-10-09T21:15:00+08:00",
            "2026-11-27T22:40:00+08:00",
            ["读书", "设计"],
            1520,
            [
              { level: 1, text: "原研哉" },
              { level: 1, text: "空与留白" },
              { level: 2, text: "信息建筑" },
              { level: 1, text: "摘录" },
            ],
          ),
          page(
            "page-life-deep-work",
            "深度工作",
            "2026-10-22T20:05:00+08:00",
            "2026-11-19T23:10:00+08:00",
            ["读书", "方法"],
            1340,
            [
              { level: 1, text: "核心观点" },
              { level: 1, text: "时间块" },
              { level: 2, text: "仪式感" },
              { level: 1, text: "实践" },
            ],
          ),
          page(
            "page-life-reading-list",
            "阅读清单",
            "2026-09-30T08:45:00+08:00",
            "2026-12-01T08:15:00+08:00",
            ["清单"],
            430,
            [
              { level: 1, text: "已读" },
              { level: 1, text: "想读" },
              { level: 2, text: "技术" },
              { level: 2, text: "设计" },
              { level: 1, text: "放弃" },
            ],
          ),
        ],
      },
      {
        id: "section-life-daily",
        name: "日常",
        pages: [
          page(
            "page-life-december",
            "十二月的计划",
            "2026-11-30T22:00:00+08:00",
            "2026-12-01T07:50:00+08:00",
            ["计划"],
            510,
            [
              { level: 1, text: "工作" },
              { level: 1, text: "生活" },
              { level: 2, text: "运动" },
              { level: 2, text: "阅读" },
              { level: 1, text: "复盘" },
            ],
          ),
          page(
            "page-life-walk",
            "周末散步",
            "2026-11-16T16:25:00+08:00",
            "2026-11-16T18:30:00+08:00",
            ["生活"],
            360,
            [
              { level: 1, text: "路线" },
              { level: 1, text: "见闻" },
              { level: 2, text: "银杏" },
              { level: 1, text: "照片" },
            ],
          ),
          page(
            "page-life-errands",
            "购物与琐事",
            "2026-11-08T11:10:00+08:00",
            "2026-11-24T09:35:00+08:00",
            ["清单"],
            280,
            [
              { level: 1, text: "待买" },
              { level: 1, text: "待办" },
              { level: 1, text: "已完成" },
            ],
          ),
        ],
      },
    ],
  },
];

export function collectExpandableIds(notebooks: MockNotebook[]): string[] {
  return notebooks.flatMap((notebook) => [
    notebook.id,
    ...notebook.sections.map((section) => section.id),
  ]);
}

export function findPageLocation(
  notebooks: MockNotebook[],
  pageId: string,
): PageLocation | null {
  for (const notebook of notebooks) {
    for (const section of notebook.sections) {
      for (const page of section.pages) {
        if (page.id === pageId) {
          return { notebook, section, page };
        }
      }
    }
  }
  return null;
}
