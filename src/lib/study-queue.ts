type Task = { status: string; is_submitted: boolean; end_time?: string | null };

export function upcomingWork<T extends Task>(tasks: T[], now: number) {
  return tasks.filter(a => {
    if (a.status === 'returned') return true;
    if (a.is_submitted || a.status !== 'pending' || !a.end_time) return false;
    const deadline = Date.parse(a.end_time);
    return deadline >= now && deadline <= now + 48 * 3600 * 1000;
  }).sort((a,b) => Number(b.status === 'returned') - Number(a.status === 'returned') ||
    Date.parse(a.end_time ?? '') - Date.parse(b.end_time ?? ''));
}

export function reviewQueue<T extends {id:number}>(rows: T[], outcomes: Record<number,string>) {
  const remaining = rows.filter(row => !Object.hasOwn(outcomes, row.id));
  const done = Object.keys(outcomes).length;
  return { remaining, done, total: remaining.length + done };
}
