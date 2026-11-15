export function formatGameTime(gameMinute: number) {
  const totalMinutes = Math.max(0, Math.floor(gameMinute));
  const hours = Math.floor(totalMinutes / 60) % 24;
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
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
