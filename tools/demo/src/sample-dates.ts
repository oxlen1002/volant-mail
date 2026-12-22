/** 样例邮件的时间一律相对启动时刻推算，任何一天打开都像刚收到 */
export const HOUR = 60;
export const DAY = 24 * HOUR;

export function formatDay(minutesFromNow: number): string {
  const date = new Date(Date.now() + minutesFromNow * 60_000);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}
