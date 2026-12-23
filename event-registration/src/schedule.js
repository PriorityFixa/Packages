/* Kenya-time dates and the reminder timetable. Kenya is UTC+3 all year. */

const EAT = 3 * 3600 * 1000;
const UNIT = { m: 60e3, h: 3600e3, d: 86400e3 };
export const DAY = UNIT.d;

export function kenyaTime(text) {
    const m = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d)$/.exec(text || "");
    const t = m ? Date.parse(`${m[1]}T${m[2]}:00+03:00`) : NaN;
    if (Number.isNaN(t)) throw new Error(`Bad date "${text}" in events.js. Use "YYYY-MM-DD HH:MM".`);
    return t;
}

const fmt = (t, opts) => new Date(t).toLocaleString("en-GB", { timeZone: "Africa/Nairobi", ...opts });
export const longDate = (t) => fmt(t, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).replace(",", "");
export const shortDate = (t) => fmt(t, { day: "numeric", month: "short", year: "numeric" });
export const clock = (t) => fmt(t, { hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase();
export const stamp = (t) => (t ? `${shortDate(t)} ${clock(t)}` : "");
export const timeRange = (e) => clock(kenyaTime(e.starts)) + (e.ends ? " - " + clock(kenyaTime(e.ends)) : "");

const dayNumber = (t) => Math.floor((t + EAT) / DAY);
export const sameDay = (a, b) => dayNumber(a) === dayNumber(b);

export function howSoon(start, now) {
    const days = dayNumber(start) - dayNumber(now);
    return days <= 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
}

// Nobody wants a message at night: 9 PM - midnight moves back to 8 PM, and midnight - 7 AM moves
// to 7 AM, unless that would be less than an hour before the event.
function politeTime(due, start) {
    const midnight = dayNumber(due) * DAY - EAT;
    const hour = (due - midnight) / UNIT.h;
    if (hour >= 21) return midnight + 20 * UNIT.h;
    if (hour < 7) {
        const seven = midnight + 7 * UNIT.h;
        return start - seven >= UNIT.h ? seven : due;
    }
    return due;
}

/* [{ slot, due, until }], earliest first. A reminder may be sent from `due` until the next one is due,
   so nobody gets two at once if sending was interrupted. The slot includes the start time: if an
   event is moved to a new date, its reminders go out again for the new date. */
export function reminderTimes(event, defaults) {
    const start = kenyaTime(event.starts);
    const list = (event.reminders || defaults || []).map(text => {
        const m = /^(\d+)([mhd])$/.exec(text);
        if (!m) throw new Error(`Bad reminder "${text}" in events.js. Use e.g. "7d", "3h" or "30m".`);
        return { slot: `${text}@${event.starts}`, due: politeTime(start - Number(m[1]) * UNIT[m[2]], start) };
    }).sort((a, b) => a.due - b.due);
    return list.map((r, i) => ({ ...r, until: i + 1 < list.length ? list[i + 1].due : start }));
}
