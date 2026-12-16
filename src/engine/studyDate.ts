// Local-timezone study day with 04:00 AM rollover (same convention as Maimemo / Anki)

const ROLLOVER_HOUR = 4;

export function getStudyDate(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() - ROLLOVER_HOUR * 60 * 60 * 1000);
  const y = shifted.getFullYear();
  const m = String(shifted.getMonth() + 1).padStart(2, '0');
  const d = String(shifted.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function endOfStudyDay(studyDateStr: string): number {
  const [y, m, d] = studyDateStr.split('-').map(Number);
  // End of study day is next calendar day at 03:59:59.999 local time
  const nextDayCutoff = new Date(y, m - 1, d + 1, ROLLOVER_HOUR, 0, 0, 0);
  return nextDayCutoff.getTime() - 1;
}

export function normalizeWordId(word: string): string {
  return word.trim().toLowerCase();
}
