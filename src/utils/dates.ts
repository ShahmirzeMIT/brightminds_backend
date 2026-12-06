// All calendar keys (days / months) are computed in the school's time zone, not the server's.
export const SCHOOL_TZ = process.env.SCHOOL_TIMEZONE || 'Asia/Baku';
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: SCHOOL_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
export const dayKey = (d: Date) => fmt.format(d); // YYYY-MM-DD
export const monthKey = (d: Date) => dayKey(d).slice(0, 7);
export const toIso = (v: any): string | null => v?.toDate?.().toISOString() ?? (typeof v === 'string' ? v : null);
