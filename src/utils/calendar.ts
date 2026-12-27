// src/utils/calendar.ts
import type { ResolvedMusicTrack } from "../domain/music";

// 提取常量
export const DAY_NAMES = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

// 格式化日期为 YY-MM 格式
export function getMonthKey(date: Date): string {
  return `${date.getUTCFullYear().toString().slice(-2)}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

// 计算日历网格所需的关键数据
export function getCalendarGrid(year: number, monthIndex: number) {
  const firstDayOfWeek = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const totalCellsNeeded = firstDayOfWeek + daysInMonth;
  const totalGridCells = Math.ceil(totalCellsNeeded / 7) * 7;
  const trailingCellsCount = totalGridCells - totalCellsNeeded;

  return {
    firstDayOfWeek,
    daysInMonth,
    trailingCellsCount,
  };
}

// 将当月的音乐数组转换为以日期（日）为键的 Map。
// 同一天可以收录多首歌，不应由后一条覆盖前一条。
export function buildMusicMap(musicList: ResolvedMusicTrack[]) {
  const musicMap = new Map<number, ResolvedMusicTrack[]>();
  for (const post of musicList) {
    const day = post.data.recordedAt.getUTCDate();
    const tracks = musicMap.get(day) ?? [];
    tracks.push(post);
    musicMap.set(day, tracks);
  }
  return musicMap;
}
