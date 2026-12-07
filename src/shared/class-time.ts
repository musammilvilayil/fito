/** "07:30" (+ 60 min) → "7:30 am – 8:30 am". */
export function timeLabel(hhmm: string, minutes?: number) {
  const fmt = (t: number) => {
    const h = Math.floor(t / 60) % 24;
    const m = t % 60;
    return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
  };
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  const start = h * 60 + m;
  return minutes ? `${fmt(start)} – ${fmt(start + minutes)}` : fmt(start);
}
