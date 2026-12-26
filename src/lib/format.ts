export const MINUTES_PER_DAY = 1440;

export function getDayNumber(gameMinute: number) {
  return Math.floor(Math.max(0, gameMinute) / MINUTES_PER_DAY) + 1;
}

export function getMinuteOfDay(gameMinute: number) {
  return ((gameMinute % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

export function isOvernightRange(startMinute: number, endMinute: number) {
  return getDayNumber(Math.max(startMinute, endMinute - 0.001)) > getDayNumber(startMinute);
}

export function formatGameTime(gameMinute: number) {
  const totalMinutes = Math.max(0, Math.floor(gameMinute));
  const hours = Math.floor(totalMinutes / 60) % 24;
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function formatDayPrefix(gameMinute: number, referenceStartMinute = 0, endless = false) {
  const startDay = getDayNumber(referenceStartMinute);
  const currentDay = getDayNumber(gameMinute);
  if (endless) return `第${currentDay}天 `;
  const offset = currentDay - startDay;
  if (offset <= 0) return "";
  if (offset === 1) return "次日 ";
  return `第${offset + 1}天 `;
}

export function formatDayTime(gameMinute: number, referenceStartMinute = 0, endless = false) {
  return `${formatDayPrefix(gameMinute, referenceStartMinute, endless)}${formatGameTime(gameMinute)}`;
}

export function formatShiftRange(startMinute: number, endMinute: number, separator = " — ") {
  const startText = formatGameTime(startMinute);
  const endText = formatDayTime(endMinute, startMinute);
  return `${startText}${separator}${endText}`;
}

export function formatDuration(minutes: number) {
  const value = Math.max(0, Math.round(minutes));
  if (value < 60) return `${value} 分钟`;
  const hours = Math.floor(value / 60);
  const remainder = value % 60;
  return remainder > 0 ? `${hours} 小时 ${remainder} 分` : `${hours} 小时`;
}

export function formatCurrency(value: number) {
  const rounded = Math.round(value);
  return `${rounded < 0 ? "-" : ""}¥${Math.abs(rounded).toLocaleString("zh-CN")}`;
}

export function formatMinuteLabel(minute: number) {
  return formatGameTime(minute);
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}
