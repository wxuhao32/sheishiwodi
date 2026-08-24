import type { AvatarId } from "@/lib/game/types";
import type { Friend, UserProfile } from "./types";

/**
 * 本阶段全部为本地模拟数据：
 * 下一阶段接入真实后端时，将这里替换为账号/好友接口的返回值即可。
 */

export const MOCK_FRIENDS: Friend[] = [
  { id: "f-lin", name: "林深", avatar: "lin", status: "online" },
  { id: "f-man", name: "小满", avatar: "man", status: "online" },
  { id: "f-bei", name: "北川", avatar: "bei", status: "online" },
  { id: "f-ye", name: "苏叶", avatar: "lin", status: "in-game" },
  { id: "f-che", name: "阿澈", avatar: "man", status: "offline" },
  { id: "f-jiang", name: "江离", avatar: "bei", status: "offline" },
];

/** 加入房间时的模拟房主与房客 */
export const MOCK_HOST: { id: string; name: string; avatar: AvatarId } = {
  id: "f-lin",
  name: "林深",
  avatar: "lin",
};

export const MOCK_ROOMMATE: { id: string; name: string; avatar: AvatarId } = {
  id: "f-man",
  name: "小满",
  avatar: "man",
};

export const MOCK_JOINER: { id: string; name: string; avatar: AvatarId } = {
  id: "f-bei",
  name: "北川",
  avatar: "bei",
};

/** 好友聊天里的模拟回复 */
export const CHAT_REPLIES = [
  "这个词有点难描述啊……",
  "我先想想怎么形容。",
  "刚刚那句话有点可疑哦。",
  "大家别慌，慢慢说。",
  "我大概有思路了。",
  "这局稳了，信我。",
  "等等，我先笑一会儿。",
];

/** 用户资料默认文案 */
export function makeMockProfile(name: string): UserProfile {
  return {
    id: "102486",
    name,
    avatar: "ning",
    bio: "喜欢推理游戏，卧底局胜率高于平均水平。",
  };
}
