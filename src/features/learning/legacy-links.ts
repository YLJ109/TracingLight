type Query = Record<string, string | string[] | undefined>;

export function learningDestination(query:Query, announcements=false) {
  const params = new URLSearchParams();
  for (const [key,values] of Object.entries(query)) {
    if (values===undefined) continue;
    for (const value of Array.isArray(values)?values:[values]) params.append(key,value);
  }
  if (announcements) params.set('tab','announcement');
  const path = announcements?'/student/notifications':'/student/learn';
  return params.size ? path+'?'+params : path;
}
