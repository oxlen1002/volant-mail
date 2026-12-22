const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

const TIME_FORMAT = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
const WEEKDAY_FORMAT = new Intl.DateTimeFormat('zh-CN', { weekday: 'short' });
const MONTH_DAY_FORMAT = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' });
const YEAR_MONTH_DAY_FORMAT = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric' });
const FULL_FORMAT = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export interface DateGroup {
  key: string;
  label: string;
}

function startOfDay(timestamp: number): number {
  return new Date(timestamp).setHours(0, 0, 0, 0);
}

/** 按日历日计算相差天数；四舍五入用来抵消夏令时造成的一小时偏差 */
function countDaysBetween(earlier: number, later: number): number {
  return Math.round((startOfDay(later) - startOfDay(earlier)) / DAY_MS);
}

/** 一周从星期一开始 */
function startOfWeek(timestamp: number): number {
  const date = new Date(startOfDay(timestamp));
  const daysSinceMonday = (date.getDay() + 6) % 7;
  return date.setDate(date.getDate() - daysSinceMonday);
}

/** 列表按日期分组，越近分得越细 */
export function getDateGroup(timestamp: number, now: number): DateGroup {
  const elapsedDays = countDaysBetween(timestamp, now);
  if (elapsedDays <= 0) {
    return { key: 'today', label: '今天' };
  }
  if (elapsedDays === 1) {
    return { key: 'yesterday', label: '昨天' };
  }
  const currentWeek = startOfWeek(now);
  if (timestamp >= currentWeek) {
    return { key: 'this-week', label: '本周' };
  }
  if (timestamp >= startOfWeek(currentWeek - 1)) {
    return { key: 'last-week', label: '上周' };
  }
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const isCurrentYear = year === new Date(now).getFullYear();
  return { key: `${year}-${month}`, label: isCurrentYear ? `${month}月` : `${year}年${month}月` };
}

/** 列表里的时间：今明两天看钟点，近一周看星期，再早看日期 */
export function formatListTime(timestamp: number, now: number): string {
  const elapsedDays = countDaysBetween(timestamp, now);
  if (elapsedDays <= 1) {
    return TIME_FORMAT.format(timestamp);
  }
  if (elapsedDays < 7) {
    return WEEKDAY_FORMAT.format(timestamp);
  }
  const isCurrentYear = new Date(timestamp).getFullYear() === new Date(now).getFullYear();
  return (isCurrentYear ? MONTH_DAY_FORMAT : YEAR_MONTH_DAY_FORMAT).format(timestamp);
}

/** 只看钟点，用在航显牌这类位置固定的地方 */
export function formatClock(timestamp: number): string {
  return TIME_FORMAT.format(timestamp);
}

export function formatFullTime(timestamp: number): string {
  return FULL_FORMAT.format(timestamp);
}

export function formatRelativeTime(timestamp: number, now: number): string {
  const elapsedMs = Math.max(0, now - timestamp);
  if (elapsedMs < MINUTE_MS) {
    return '刚刚';
  }
  if (elapsedMs < HOUR_MS) {
    return `${Math.floor(elapsedMs / MINUTE_MS)} 分钟前`;
  }
  if (elapsedMs < DAY_MS) {
    return `${Math.floor(elapsedMs / HOUR_MS)} 小时前`;
  }
  return formatListTime(timestamp, now);
}
