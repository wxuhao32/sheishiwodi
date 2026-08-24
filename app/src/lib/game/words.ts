import type { WordPair } from "./types";

export const WORD_PAIRS: WordPair[] = [
  {
    id: "milk",
    civilian: "牛奶",
    undercover: "豆浆",
    hints: {
      civilian: [
        "早餐桌上很常见，白色的，配麦片刚刚好。",
        "从牧场来的，热一热喝很香。",
        "小孩子也爱喝，冰的热的都行。",
      ],
      undercover: [
        "早上喝一杯很健康，隐约有点豆香。",
        "可以加糖，很多人当早餐。",
        "白色的饮品，配油条也不错。",
      ],
    },
  },
  {
    id: "melon",
    civilian: "西瓜",
    undercover: "哈密瓜",
    hints: {
      civilian: [
        "夏天切开，红瓤黑籽，特别解渴。",
        "拍一拍听声音，就能大概知道甜不甜。",
        "一整个抱回家，通常要切成块分享。",
      ],
      undercover: [
        "夏天的水果，外皮有网纹，里面很甜。",
        "香气比较浓，一口下去水分也足。",
        "常被切成块装盘，是饭后常见的水果。",
      ],
    },
  },
  {
    id: "metro",
    civilian: "地铁",
    undercover: "公交",
    hints: {
      civilian: [
        "在城市地下跑，到站会有提示音。",
        "高峰期很挤，但一般不会堵在路上。",
        "刷卡进站，沿着固定线路一站一站走。",
      ],
      undercover: [
        "城市里通勤常用，沿路会停很多站。",
        "要看站牌，有时候会等比较久。",
        "车上能看到街景，票价通常不贵。",
      ],
    },
  },
  {
    id: "coffee",
    civilian: "咖啡",
    undercover: "奶茶",
    hints: {
      civilian: [
        "提神用的，苦香，很多人早上必须来一杯。",
        "可以加奶加糖，店里常听到“美式”之类的说法。",
        "深色的液体，香气很醒脑。",
      ],
      undercover: [
        "甜口的人更爱，珍珠或奶盖都常见。",
        "下午茶时间点一杯，边走边喝。",
        "颜色偏浅，甜香比苦味更明显。",
      ],
    },
  },
  {
    id: "dumpling",
    civilian: "饺子",
    undercover: "包子",
    hints: {
      civilian: [
        "过年几乎家家都会包，煮熟后蘸醋吃。",
        "皮薄馅多，形状像元宝。",
        "可以水煮也可以煎，馅有荤有素。",
      ],
      undercover: [
        "蒸笼里热气腾腾，皮是发面的。",
        "早餐摊上很常见，一口下去有馅。",
        "可以是肉馅也可以是甜的，要趁热吃。",
      ],
    },
  },
  {
    id: "piano",
    civilian: "钢琴",
    undercover: "吉他",
    hints: {
      civilian: [
        "黑白琴键，坐着弹，声音很庄重。",
        "体积很大，一般放在房间里不能随身带。",
        "练习要从音阶开始，十指都要动。",
      ],
      undercover: [
        "有弦，抱在怀里弹，出门也能带。",
        "可以弹伴奏，篝火旁也常见。",
        "拨一下就有声音，左右手分工不太一样。",
      ],
    },
  },
  {
    id: "hotpot",
    civilian: "火锅",
    undercover: "烧烤",
    hints: {
      civilian: [
        "大家围着一锅，边烫边吃，冬天特别合适。",
        "汤底很重要，辣的清淡的都行。",
        "蔬菜肉类自己下，熟了再捞上来。",
      ],
      undercover: [
        "炭火或电烤，滋滋作响，烟火气很重。",
        "串起来的食物，蘸料自己选。",
        "晚上摊位上很热闹，手拿着吃。",
      ],
    },
  },
  {
    id: "moon",
    civilian: "月亮",
    undercover: "太阳",
    hints: {
      civilian: [
        "夜里抬头能看见，有圆有缺。",
        "中秋会特别提到它，光线偏冷。",
        "本身不发光，但能把夜色照亮一点。",
      ],
      undercover: [
        "白天的主角，不能盯着看太久。",
        "带来温度和影子，东升西落。",
        "没有它的话，植物也难生长。",
      ],
    },
  },
  {
    id: "berry",
    civilian: "草莓",
    undercover: "樱桃",
    hints: {
      civilian: [
        "表面有小籽，红彤彤的，蛋糕上很常见。",
        "一颗颗的，酸甜，夏天特别想吃。",
        "叶子在头顶，形状有点像心。",
      ],
      undercover: [
        "小小一颗，有核，颜色很红。",
        "常被做成罐头或放在甜品上。",
        "成双成对出现时，看起来很喜庆。",
      ],
    },
  },
  {
    id: "umbrella",
    civilian: "雨伞",
    undercover: "遮阳伞",
    hints: {
      civilian: [
        "出门看天，湿了衣服就晚了。",
        "收起来能进包，撑开头顶就干了。",
        "下雨天地铁口最容易忘。",
      ],
      undercover: [
        "大热天撑着走，主要是为了凉快。",
        "沙滩或露台上也常见，面积通常更大。",
        "挡的是光，不是水。",
      ],
    },
  },
];

export function pickWordPair(): WordPair {
  const i = Math.floor(Math.random() * WORD_PAIRS.length);
  return WORD_PAIRS[i] ?? WORD_PAIRS[0]!;
}

export function pickHint(pair: WordPair, role: "civilian" | "undercover"): string {
  const list = pair.hints[role];
  return list[Math.floor(Math.random() * list.length)] ?? list[0]!;
}
