// DairiQ follows the calendar date in Kenya, independently of the viewer's timezone.
const kenyaClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Nairobi', month: 'numeric', day: 'numeric',
  hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23',
});
function kenyaParts(now: Date) {
  const parts = kenyaClock.formatToParts(now);
  const part = (type: string) => Number(parts.find(p => p.type === type)?.value);
  return { month: part('month'), day: part('day'), hour: part('hour'), minute: part('minute'), second: part('second') };
}
export function isChristmasSeason(now = new Date()) {
  const { month, day } = kenyaParts(now);
  return month === 12 || (month === 1 && day <= 6);
}
export function msUntilNextKenyaDay(now = new Date()) {
  const { hour, minute, second } = kenyaParts(now);
  // A small margin crosses midnight safely; this timer never uses the network.
  return 86_400_000 - ((hour * 3600 + minute * 60 + second) * 1000 + now.getMilliseconds()) + 100;
}
