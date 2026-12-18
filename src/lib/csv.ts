export function csvText(rows:unknown[][]) {
  return '\uFEFF'+rows.map(row=>row.map(raw=>{
    const value=String(raw??'');
    const prefix=/^\s*[=+@-]/.test(value)?"'":"";
    return '"'+prefix+value.replaceAll('"','""')+'"';
  }).join(',')).join('\r\n');
}

export function downloadCsv(filename:string, rows:unknown[][]) {
  const url=URL.createObjectURL(new Blob([csvText(rows)],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=url;
  link.download=filename;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
