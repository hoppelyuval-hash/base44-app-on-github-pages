// Navigation links. Exact locations are sent as coordinates. Approximate ones are sent as
// text, because Waze and Google know house numbers that the free map does not.
const where = s => s.lat != null && !s.approx ? null : [s.addr || s.name, s.city].filter(Boolean).filter((x, i, a) => i === 0 || !a[0].includes(x)).join(', ');
export function navLinks(s) {
  const text = where(s), ll = `${s.lat},${s.lng}`, dest = encodeURIComponent(text ?? ll);
  return {
    waze: text ? `https://waze.com/ul?q=${dest}&navigate=yes` : `https://waze.com/ul?ll=${ll}&navigate=yes`,
    google: `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving&dir_action=navigate`,
    apple: `https://maps.apple.com/?daddr=${dest}&dirflg=d`,
  };
}
/** Whole route in Google Maps, in parts of up to 10 stops. Starts from the live location, so "Start" is offered. */
export function googleParts(stops, size = 10) {
  const parts = [], pt = s => where(s) ?? `${s.lat},${s.lng}`;
  for (let i = 0; i < stops.length; i += size) {
    const p = stops.slice(i, i + size), way = p.slice(0, -1).map(pt).map(encodeURIComponent).join('%7C');
    parts.push({ from: i + 1, to: i + p.length, url: `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(pt(p[p.length - 1]))}${way ? '&waypoints=' + way : ''}` });
  }
  return parts;
}
