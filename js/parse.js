// Turns pasted text into a list of stops. Two kinds of list are understood:
//  1. Bus-stop work lists: "name   מס. 12345" followed by "כתובת: ..."
//  2. Any other list: one address per line, optionally with a phone number
const NOISE = /^(דיווח|דווח|סוג קריאה.*|מתחלף.*|קבוע.*|תאריך.*|לביצוע.*|סטטוס.*|שאלון.*|כתובת:?)$/;
const CODE = /(?:מס['׳.]?|מק["״']{0,2}ט|מספר תחנה|קוד תחנה|תחנה מס['׳.]?)\s*[:.]?\s*(\d{4,6})(?!\d)/;
const DATE = /(\d{1,2})[./](\d{1,2})[./](\d{4})/;
const PHONE = /(?:\+972[-\s]?|0)(?:5\d|7\d|[23489])[-\s]?\d{3}[-\s]?\d{4}(?!\d)/;

export const cleanLine = s => String(s ?? '')
  .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
  .replace(/[\u00a0\t]+/g, ' ').replace(/''/g, '"').replace(/\s+/g, ' ').trim();

export function parseList(text) {
  const lines = String(text ?? '').split(/\r?\n/).map(cleanLine).filter(Boolean);
  return lines.some(l => CODE.test(l)) ? parseWorkList(lines) : parseAddresses(lines);
}

function parseWorkList(lines) {
  const items = [];
  let prev = '', cur = null;
  for (const line of lines) {
    const m = line.match(CODE);
    if (m) {
      const before = line.slice(0, m.index).replace(/[-–|,:]+\s*$/, '').trim();
      cur = { name: before || prev, code: m[1], addr: '', date: '' };
      items.push(cur);
      prev = '';
      continue;
    }
    const addr = line.match(/^כתובת\s*:\s*(.+)$/);
    const date = /^תאריך/.test(line) && line.match(DATE);
    if (addr && cur && !cur.addr) cur.addr = addr[1];
    else if (date && cur) cur.date = [date[1].padStart(2, '0'), date[2].padStart(2, '0'), date[3]].join('.');
    else if (!addr && !NOISE.test(line)) prev = line;
  }
  return dedupe(items, i => i.code + '|' + i.date);
}

function parseAddresses(lines) {
  const items = [];
  for (let line of lines) {
    if (NOISE.test(line)) continue;
    let phone = '';
    const p = line.match(PHONE);
    if (p) { phone = p[0].replace(/[^\d+]/g, ''); line = line.replace(p[0], ' '); }
    line = line.replace(/^\s*(?:\d{1,3}\s*[.)]|[-–•*·])\s*/, '').replace(/^כתובת\s*:\s*/, '');
    line = cleanLine(line).replace(/^[\s,;|–-]+|[\s,;|–-]+$/g, '');
    if (/^\d{5}$/.test(line)) items.push({ name: '', code: line, addr: '', date: '', phone });
    else if (/[\u05d0-\u05eaA-Za-z]{2}/.test(line)) items.push({ name: line, code: '', addr: line, date: '', phone });
    else if (phone && items.length && !items[items.length - 1].phone) items[items.length - 1].phone = phone;
  }
  return dedupe(items, i => i.code || i.addr + '|' + i.phone);
}

function dedupe(items, key) {
  const seen = new Set();
  return items.filter(i => { const k = key(i); if (seen.has(k)) return false; seen.add(k); return true; });
}
