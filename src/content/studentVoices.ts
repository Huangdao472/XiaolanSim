import type { StudentVoiceMood } from "../types/game";

export interface StudentVoiceLine {
  text: string;
  emoji: string;
}

export const studentVoiceLines: Record<StudentVoiceMood, StudentVoiceLine[]> = {
  positive: [
    { text: "这波调度可以，今天居然有车！", emoji: "😊" },
    { text: "小蓝，今天你是我的神。", emoji: "🥹" },
    { text: "一路骑到教学楼，通畅！", emoji: "🚲" },
    { text: "宿舍门口终于不是空桩了。", emoji: "👍" },
    { text: "是谁提前补了车？加鸡腿！", emoji: "🤩" },
  ],
  neutral: [
    { text: "车来了，但怎么都挤在这一站？", emoji: "🤔" },
    { text: "有车，就是停车位有点难找。", emoji: "😐" },
    { text: "希望下一波下课别突然没车。", emoji: "🙂" },
    { text: "现在还行，等会儿就不好说了。", emoji: "👀" },
  ],
  negative: [
    { text: "车又跑哪去了？", emoji: "😤" },
    { text: "我从宿舍走到教学楼，车还没来。", emoji: "😫" },
    { text: "上课要迟到了，求补车！", emoji: "💢" },
    { text: "这一站已经一辆都不剩了。", emoji: "😭" },
    { text: "别只盯着远处，这里还有人等。", emoji: "🙃" },
    { text: "还车还不上，停车位去哪了？", emoji: "😑" },
  ],
};
