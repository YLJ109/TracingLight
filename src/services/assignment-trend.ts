type Student = {id:number;level:string|null};
type Grade = {student_id:number;assignment_id:number;full_score:number|null;total_score:number|null};

export function assignmentTrend(students:Student[], grades:Grade[], assignments:{id:number;title:string}[]) {
  const levels=new Map(students.map(s=>[s.id,s.level]));
  const grouped=new Map<number,Grade[]>();
  for (const grade of grades) {
    if (!levels.has(grade.student_id) || grade.total_score==null || !grade.full_score) continue;
    const rows=grouped.get(grade.assignment_id) ?? [];
    rows.push(grade);
    grouped.set(grade.assignment_id,rows);
  }
  const points=assignments.flatMap(a=>{
    const rows=grouped.get(a.id);
    if (!rows) return [];
    function rate(level?:string) {
      let total=0,full=0;
      for (const row of rows ?? []) {
        if (level && levels.get(row.student_id)!==level) continue;
        total+=row.total_score ?? 0;
        full+=row.full_score ?? 0;
      }
      return full ? Math.round(total/full*1000)/10 : null;
    }
    return [{name:a.title,classAvg:rate(),top:rate('top'),medium:rate('medium'),weak:rate('weak')}];
  });
  return {
    weeks:points.map(p=>p.name), classAvg:points.map(p=>p.classAvg),
    topLayer:points.map(p=>p.top), mediumLayer:points.map(p=>p.medium), weakLayer:points.map(p=>p.weak),
  };
}
