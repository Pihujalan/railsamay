// A small SVG card of one real run, for embedding on a GitHub profile (like a "now playing" card).
export type CardInput = {
  live: boolean;            // true = today's run
  runDate?: string;         // YYYY-MM-DD of the run shown
  today?: string;           // YYYY-MM-DD in IST
  train: string;            // "12015"
  name: string;             // "New Delhi - Daurai Shatabdi Express"
  delay: number | null;     // minutes, null if unknown
  where: string;            // "Arrived at Daurai"
  stations: { name: string; passed: boolean }[];
  checkedAt: string;        // "15:10 IST"
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const F = "'Segoe UI','SF Pro Display',Inter,system-ui,sans-serif";
const M = "'JetBrains Mono','Cascadia Code',Consolas,ui-monospace,monospace";

const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
// Older runs say which day they are from, so a paused feed never looks live.
export function dayLabel(runDate?: string, today?: string): string {
  if (!runDate || !today) return "YESTERDAY ON RAILSAMAY";
  const days = Math.round((Date.parse(today) - Date.parse(runDate)) / 86400000);
  if (days === 1) return "YESTERDAY ON RAILSAMAY";
  const [, m, d] = runDate.split("-").map(Number);
  return `LAST REAL RUN ON RAILSAMAY · ${MON[m - 1]} ${d}`;
}

export function cardSvg(c: CardInput): string {
  const W = 920, H = 210, x0 = 40, x1 = 880, y = 150;
  const late = (c.delay ?? 0) > 5;
  const status = c.delay === null ? "No live data" : c.delay > 0 ? `${c.delay} min late` : c.delay < 0 ? `${-c.delay} min early` : "On time";
  const col = c.delay === null ? "#8A8AA3" : late ? "#FF5A5F" : "#10B981";
  const n = Math.max(c.stations.length, 2);
  const xs = (i: number) => x0 + ((x1 - x0) * i) / (n - 1);
  const lastPassed = c.stations.reduce((k, s, i) => (s.passed ? i : k), -1);
  let dots = `<line x1="${x0}" y1="${y}" x2="${x1}" y2="${y}" stroke="#2A2A36" stroke-width="4" stroke-linecap="round"/>`;
  if (lastPassed > 0) dots += `<line x1="${x0}" y1="${y}" x2="${xs(lastPassed)}" y2="${y}" stroke="${col}" stroke-width="4" stroke-linecap="round"/>`;
  c.stations.forEach((s, i) => {
    dots += `<circle cx="${xs(i)}" cy="${y}" r="6" fill="${s.passed ? col : "#0F0F17"}" stroke="${s.passed ? col : "#4A4A5C"}" stroke-width="2"/>`;
  });
  const title = (c.train + " · " + c.name).length > 46 ? (c.train + " · " + c.name).slice(0, 45) + "…" : c.train + " · " + c.name;
  const head = c.stations.length === 0 ? "RAILSAMAY" : c.live ? "LIVE FROM RAILSAMAY" : dayLabel(c.runDate, c.today);
  const first = c.stations[0]?.name ?? "", last = c.stations.at(-1)?.name ?? "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${c.train} ${c.name}: ${status}. ${c.where}.`)}">
<style>.p{animation:p 1.6s ease-out infinite;transform-box:fill-box;transform-origin:center}@keyframes p{0%{opacity:.8;transform:scale(1)}100%{opacity:0;transform:scale(2.6)}}</style>
<rect width="${W}" height="${H}" rx="18" fill="#0F0F17"/>
${c.live ? `<circle class="p" cx="${x0 + 5}" cy="34" r="5" fill="#10B981"/>` : ""}<circle cx="${x0 + 5}" cy="34" r="5" fill="${c.live ? "#10B981" : "#8A8AA3"}"/>
<text x="${x0 + 18}" y="39" font-family="${M}" font-size="13" font-weight="700" fill="#8A8AA3" letter-spacing="1">${head} · CHECKED ${esc(c.checkedAt)}</text>
<text x="${x0}" y="78" font-family="${F}" font-size="24" font-weight="800" fill="#F0F0F6">${esc(title)}</text>
<text x="${x1}" y="78" text-anchor="end" font-family="${F}" font-size="24" font-weight="800" fill="${col}">${esc(status)}</text>
<text x="${x0}" y="108" font-family="${F}" font-size="16" fill="#C9C9DA">${esc(c.where)}</text>
${dots}
<text x="${x0}" y="186" font-family="${M}" font-size="12" fill="#8A8AA3">${esc(first)}</text>
<text x="${x1}" y="186" text-anchor="end" font-family="${M}" font-size="12" fill="#8A8AA3">${esc(last)}</text>
</svg>`;
}
