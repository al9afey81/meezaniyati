import {kwd, original, dateLabel, monthLabel, modes, expenseName} from './model.js?v=2';

const width = 1120, height = 1584, edge = 65;
const printable = width - 2*edge;

function write(ctx, line, x, y, size=25, direction='rtl', bold=false) {
  ctx.font = (bold ? '700 ' : '') + size + 'px "Geeza Pro", Tahoma, Arial, sans-serif';
  ctx.fillStyle = bold ? '#805a23' : '#302c2b';
  ctx.direction = direction;
  ctx.textAlign = direction === 'rtl' ? 'right' : 'left';
  ctx.fillText(line, x, y, printable);
}
function wrap(ctx, value) {
  const lines = [];
  ctx.font = '24px "Geeza Pro", Tahoma, Arial, sans-serif';
  for (const paragraph of value.split(/\n/)) {
    let line = '';
    for (const ch of paragraph) {
      if (line && ctx.measureText(line + ch).width > printable - 32) {
        const space = line.lastIndexOf(' ');
        if (space > line.length / 2) {
          lines.push(line.slice(0, space));
          line = line.slice(space + 1);
        } else {
          lines.push(line);
          line = '';
        }
      }
      line+=ch;
    }
    if (line) lines.push(line);
  }
  return lines;
}
export function renderPages(report) {
  const pages = [];
  const right = width-edge;
  let canvas, ctx, y;
  function next() {
    if (canvas) pages.push(canvas.toDataURL('image/jpeg',.88));
    canvas=document.createElement('canvas');
    canvas.width=width;
    canvas.height=height;
    ctx=canvas.getContext('2d');
    ctx.fillStyle='#fffdf9';
    ctx.fillRect(0,0,width,height);
    ctx.fillStyle='#ae8033';
    ctx.fillRect(edge,62,printable,5);
    write(ctx,'ميزانيتي',right,123,55,'rtl',true);
    write(ctx,'تقرير '+monthLabel(report.month)+' · '+(modes[report.mode] ?? 'الديرة والسفر'),right,181,31);
    write(ctx,String(pages.length+1),edge,height-48,22,'ltr',true);
    y=244;
  }
  function row(label,value,shaded=false) {
    if (y+43>height-100) next();
    if (shaded) {
      ctx.fillStyle='#f7eddb';
      ctx.fillRect(edge,y-30,printable,40);
    }
    write(ctx,label,right-12,y,24,'rtl',shaded);
    write(ctx,value,edge+12,y,24,'ltr');
    y+=46;
  }
  next();
  row('الراتب الشهري',kwd(report.budget.salary),true);
  row('الالتزامات الشهرية الثابتة',kwd(report.fixed),true);
  for (const item of report.budget.items) row(item.name,kwd(item.fils));
  row('مجموع المصاريف',kwd(report.spent),true);
  row('المتبقي من الراتب',kwd(report.balance),true);
  y+=18;
  if (!report.expenses.length) row('ما فيه مصاريف مسجّلة لهالشهر','');
  for (const item of report.expenses) {
    const lines=wrap(ctx,item.notes);
    if (y+100+lines.length*32>height-100) next();
    row(dateLabel(item.date)+' · '+expenseName(item)+' · '+modes[item.mode],kwd(item.fils),true);
    if (item.currency!=='KWD') row('بالعملة الأصلية',original(item.amount,item.currency));
    for (const line of lines) {
      if(y+35>height-100) next();
      write(ctx,line,right-12,y,23);
      y+=32;
    }
    y+=10;
  }
  pages.push(canvas.toDataURL('image/jpeg',.88));
  return pages;
}

export function buildPdf(pages) {
  const encoder=new TextEncoder();
  const chunks=[], offsets=[0];
  let length=0;
  function add(chunk) {
    const bytes=typeof chunk==='string' ? encoder.encode(chunk) : chunk;
    chunks.push(bytes);
    length+=bytes.length;
  }
  function object(id,...parts) {
    offsets[id]=length;
    add(id+' 0 obj\n');
    for (const part of parts) add(part);
    add('\nendobj\n');
  }
  add('%PDF-1.4\n%âãÏÓ\n');
  object(1,'<< /Type /Catalog /Pages 2 0 R >>');
  const kids=pages.map((_,i)=>(3+3*i)+' 0 R').join(' ');
  object(2,'<< /Type /Pages /Count '+pages.length+' /Kids ['+kids+'] >>');
  pages.forEach((url,i)=>{
    const id=3+3*i;
    const image=Uint8Array.from(atob(url.split(',')[1]),char=>char.charCodeAt(0));
    const stream='q 595 0 0 842 0 0 cm /Im0 Do Q';
    object(id,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 '+(id+1)+' 0 R >> >> /Contents '+(id+2)+' 0 R >>');
    object(id+1,'<< /Type /XObject /Subtype /Image /Width '+width+' /Height '+height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+image.length+' >>\nstream\n',image,'\nendstream');
    object(id+2,'<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream');
  });
  const start=length;
  add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
  for (const offset of offsets.slice(1)) add(String(offset).padStart(10,'0')+' 00000 n \n');
  add('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
  return new Blob(chunks,{type:'application/pdf'});
}
