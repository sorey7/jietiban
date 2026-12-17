// 新建文本框时用哪个字号：设置面板里有一项「文本框默认字号」，没设过就按工具的 14 点。
// 单独一个小文件，好让 dead-settings 扫得到这个 key 真的有人在读。
import { TEXT_SIZES } from "../objects/types";
import { settingText, useSettings } from "./settings";

export function defaultTextSize(): number {
  const raw = Number(settingText(useSettings.getState().values, "textDefaultSize", "14"));
  return TEXT_SIZES.find((one) => one === raw) ?? 14;
}
