import { z } from "astro/zod";
import { parseContentDate } from "../utils/siteDate.mjs";

export const contentDate = z.preprocess(parseContentDate, z.date({
  invalid_type_error: "请使用有效的 YYYY-MM-DD 日期（兼容 MM DD YYYY）",
}));
