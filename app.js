import {modes,categories,currencies,blank,isoMonth,isoDay,kuwaitDay,parseAmount,kwd,original,dateLabel,fullDateLabel,monthLabel,settingsFor,reportFor,validate,other,commitmentTypes,expenseName} from './model.js?v=2';
import {renderPages,buildPdf} from './pdf.js?v=2';

const $ = id => document.getElementById(id);
const key = 'meezaniyati.data.v1';
const rateKey = 'meezaniyati.rates.v1';
const today = () => kuwaitDay();
let data = blank();
let mode = 'local';
let editingExpense = null;
let expenseDefaults = {};
let rateCache, pendingRate, rateRequestTime = 0;
let noticeTimer, reportFile;
let readError = false;

function updateToday() {
  const date = today();
  $('todayDate').dateTime = date;
  $('todayDate').textContent = fullDateLabel(date);
}
updateToday();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) updateToday();
});

function element(tag,text,className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function notify(message) {
  const dialog = document.querySelector('dialog[open]');
  let status = $('notice');
  if (dialog) {
    status = dialog.querySelector('.dialog-status');
    if (!status) {
      status = element('p','','dialog-status');
      status.setAttribute('role','status');
      dialog.append(status);
    }
  }
  status.textContent = message;
  status.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(()=>{status.hidden=true;},5000);
}
function readStored() {
  const raw = localStorage.getItem(key);
  return raw ? validate(JSON.parse(raw)) : blank();
}
function reload() {
  try {
    data = readStored();
    readError = false;
  } catch {
    readError = true;
    notify('تعذّرت قراءة البيانات المحفوظة. تقدر تسترجعها من نسخة احتياطية.');
  }
}
reload();
function save(change,{replace=false}={}) {
  try {
    const next = replace ? change : readStored();
    if (!replace) change(next);
    localStorage.setItem(key,JSON.stringify(validate(next)));
    data=next;
    readError=false;
    return true;
  } catch {
    notify('تعذّر الحفظ. تأكد من مساحة التخزين وإعدادات المتصفح وحاول مرة ثانية.');
    return false;
  }
}
window.addEventListener('storage',event=>{
  if(event.key!==key) return;
  reload();
  renderSummary();
  if(!$('records').hidden) renderRecords();
});

function show(screen) {
  for(const id of ['home','budget','records']) $(id).hidden=id!==screen;
  window.scrollTo(0,0);
}
function setChoices(select,values) {
  select.replaceChildren(...values.map(([value,label])=>new Option(label,value)));
}
function openBudget(nextMode) {
  mode=nextMode;
  updateToday();
  $('modeTitle').textContent=modes[mode];
  $('budgetMonth').value=today().slice(0,7);
  for(const item of document.querySelectorAll('.foreign')) item.hidden=mode!=='travel';
  resetExpense();
  renderBudget();
  updateConversion();
  show('budget');
}
for(const button of document.querySelectorAll('[data-open]')) button.onclick=()=>openBudget(button.dataset.open);
$('homeButton').onclick=()=>show('home');
$('backToBudget').onclick=()=>show('budget');

function commitmentRow(item={name:'',fils:0}) {
  const row=element('div','','commitment');
  const type=element('select');
  type.setAttribute('aria-label','بند الالتزام');
  type.required=true;
  setChoices(type,[['','اختَر الالتزام'],...commitmentTypes.map(name=>[name,name])]);
  type.options[0].disabled=true;
  type.value=item.name && !commitmentTypes.slice(0,-1).includes(item.name) ? other : item.name;
  const customLabel=element('label','اسم الالتزام','custom-commitment');
  const custom=element('input');
  custom.placeholder='اكتب اسم الالتزام';
  custom.maxLength=80;
  custom.value=type.value===other ? item.name : '';
  customLabel.append(custom);
  type.onchange=()=>{
    customLabel.hidden=type.value!==other;
    custom.required=!customLabel.hidden;
  };
  type.onchange();
  const amountField=element('label','','commitment-amount');
  const amount=element('input');
  amount.inputMode='decimal';
  amount.setAttribute('aria-label','مبلغ الالتزام بالدينار الكويتي');
  amount.maxLength=20;
  amount.required=true;
  amount.value=item.name ? item.fils/1000 : '';
  const suffix=element('span','د.ك','commitment-currency');
  suffix.setAttribute('aria-hidden','true');
  amountField.append(amount,suffix);
  const remove=element('button','حذف','remove');
  remove.type='button';
  remove.setAttribute('aria-label','حذف الالتزام من النموذج');
  remove.onclick=()=>row.remove();
  row.append(type,amountField,remove,customLabel);
  $('commitments').append(row);
  return type;
}
function renderSummary() {
  const month=$('budgetMonth').value;
  if(!isoMonth(month)) return;
  const result=reportFor(data,month,mode);
  $('balanceValue').textContent=kwd(result.balance);
  $('balanceValue').dataset.negative=result.balance<0;
  $('spendValue').textContent=kwd(result.spent);
  $('commitmentTotal').textContent=kwd(result.fixed);
  renderExpenseTable(result.expenses);
}
function renderBudget() {
  const month=$('budgetMonth').value;
  if(!isoMonth(month)) return;
  const setup=settingsFor(data,month);
  $('salary').value=setup.salary ? setup.salary/1000 : '';
  $('commitments').replaceChildren();
  setup.items.forEach(commitmentRow);
  renderSummary();
}
$('budgetMonth').onchange=()=>{
  if(editingExpense) resetExpense();
  renderBudget();
};
$('addCommitment').onclick=()=>commitmentRow().focus();
$('settings').onsubmit=event=>{
  event.preventDefault();
  const month=$('budgetMonth').value;
  const salary=parseAmount($('salary').value);
  const items=[];
  for(const row of $('commitments').children) {
    const type=row.querySelector('select').value;
    const [amount,custom]=row.querySelectorAll('input');
    const name=type===other ? custom.value.trim() : type;
    const value=parseAmount(amount.value);
    if(!name || !Number.isFinite(value)) {
      notify('راجع اسم الالتزام والمبلغ. الدينار يقبل ثلاث خانات عشرية.');
      return;
    }
    items.push({name,fils:Math.round(value*1000)});
  }
  if(!isoMonth(month) || !Number.isFinite(salary)) {
    notify('راجع الشهر ومبلغ الراتب. مثلاً ١٥٠٠٫٥٠٠.');
    return;
  }
  if(save(next=>{next.months[month]={salary:Math.round(salary*1000),items};})) {
    renderBudget();
    notify('انحفظ الراتب والالتزامات للديرة والسفر.');
  }
};

try { rateCache=JSON.parse(localStorage.getItem(rateKey)); } catch { /* Exchange rates can be fetched again. */ }
function cachedRate(code) {
  if (code==='KWD') return 1;
  const rate=rateCache?.rates?.KWD / rateCache?.rates?.[code];
  return Number.isFinite(rate) && rate>0 ? rate : null;
}
function refreshRates() {
  if(pendingRate) return pendingRate;
  if(Date.now()<rateCache?.next*1000 || Date.now()-rateRequestTime<15000) return null;
  rateRequestTime=Date.now();
  pendingRate=(async()=>{
    try {
      const response=await fetch('https://open.er-api.com/v6/latest/USD',{signal:AbortSignal.timeout(9000)});
      if(!response.ok) throw Error();
      const exchange=await response.json();
      if(exchange.result!=='success' || !exchange.rates.KWD) throw Error();
      rateCache={updated:exchange.time_last_update_unix,next:exchange.time_next_update_unix,rates:exchange.rates};
      try { localStorage.setItem(rateKey,JSON.stringify(rateCache)); } catch { /* Keep rates in memory. */ }
    } catch { /* The last successful quote remains available. */ }
  })().finally(()=>{
    pendingRate=null;
    updateConversion(false);
  });
  return pendingRate;
}
function expenseRate(code) {
  return editingExpense?.currency===code ? editingExpense.rate : cachedRate(code);
}
const expenseFields = row => Object.fromEntries(
  Array.from(row.querySelectorAll('[name]'), field=>[field.name,field])
);

function updateConversion(request=true) {
  const codes=new Set();
  for(const row of $('expenseEditor').rows) {
    const fields=expenseFields(row);
    const code=mode==='travel' ? fields.currency.value : 'KWD';
    const rate=expenseRate(code);
    const amount=parseAmount(fields.amount.value);
    if(code!=='KWD') codes.add(code);
    fields.converted.textContent=rate && Number.isFinite(amount) ? kwd(Math.round(amount*rate*1000)) : '—';
  }
  const liveCodes=[...codes].filter(code=>code!==editingExpense?.currency);
  if(request && liveCodes.length) refreshRates();
  let message='';
  if(liveCodes.some(code=>!cachedRate(code))) {
    message=pendingRate ? 'جاري جلب سعر الصرف…' : 'سعر صرف بعض العملات غير متاح حالياً.';
  } else if(liveCodes.length) {
    const day=new Date(rateCache.updated*1000).toISOString().slice(0,10);
    message=(Date.now()>rateCache.next*1000 ? 'آخر سعر محفوظ · ' : 'سعر مرجعي · ')+dateLabel(day);
  } else if(codes.size) {
    message='سعر الصرف المحفوظ مع المصروف.';
  }
  $('rateStatus').textContent=message;
}

function addExpenseRow(values={}) {
  const row=$('expenseRowTemplate').content.firstElementChild.cloneNode(true);
  const fields=expenseFields(row);
  setChoices(fields.category,[['','اختَر البند'],...categories[mode].map(name=>[name,name])]);
  fields.category.options[0].disabled=true;
  setChoices(fields.currency,Object.entries(currencies).map(([code,label])=>[code,label+' · '+code]));
  fields.date.value=values.date || today();
  fields.category.value=values.category ?? '';
  fields.customCategory.value=values.customCategory ?? '';
  fields.amount.value=values.amount ?? '';
  fields.currency.value=values.currency ?? 'KWD';
  fields.notes.value=values.notes ?? '';
  const showCustom=()=>{fields.customCategory.closest('label').hidden=fields.category.value!==other;};
  showCustom();
  for(const cell of row.querySelectorAll('.foreign')) cell.hidden=mode!=='travel';
  fields.category.onchange=showCustom;
  row.oninput=()=>{row.classList.remove('invalid');updateConversion();};
  $('expenseEditor').append(row);
  $('saveExpense').hidden=false;
  return fields;
}

function resetExpense(values={}) {
  editingExpense=null;
  $('expenseEditor').replaceChildren();
  expenseDefaults=values;
  $('saveExpense').hidden=true;
  $('addExpense').hidden=false;
  $('cancelExpense').hidden=true;
  $('saveExpense').textContent='حفظ المصاريف';
  updateConversion(false);
}
$('addExpense').onclick=()=>{
  const lastRow=$('expenseEditor').lastElementChild;
  const last=lastRow ? expenseFields(lastRow) : null;
  const defaults=last ? {date:last.date.value,currency:last.currency.value} : expenseDefaults;
  addExpenseRow(defaults).category.focus();
};
$('cancelExpense').onclick=()=>resetExpense();

function hasExpenseInput(fields) {
  return Boolean(fields.category.value || fields.amount.value.trim() || fields.notes.value.trim());
}
function editExpense(item) {
  const hasDrafts=!editingExpense && [...$('expenseEditor').rows].some(row=>hasExpenseInput(expenseFields(row)));
  if(hasDrafts && !confirm('عندك مصاريف ما حفظتها. تبي تتركها وتفتح المصروف للتعديل؟')) return;
  if(mode!==item.mode) openBudget(item.mode);
  $('budgetMonth').value=item.date.slice(0,7);
  renderBudget();
  show('budget');
  editingExpense=item;
  $('expenseEditor').replaceChildren();
  const fields=addExpenseRow(item);
  $('addExpense').hidden=true;
  $('cancelExpense').hidden=false;
  $('saveExpense').textContent='حفظ التعديل';
  updateConversion(false);
  fields.date.focus();
}

function renderExpenseTable(expenses) {
  const rows=$('expenseRows');
  rows.replaceChildren();
  if(!expenses.length) {
    const row=element('tr');
    const cell=element('td','ما فيه مصاريف مسجّلة لهالشهر.','no-expenses');
    cell.colSpan=mode==='travel' ? 6 : 4;
    row.append(cell);
    rows.append(row);
    return;
  }
  const displayed=new Set(expenses.map(item=>item.id));
  for(const item of data.expenses) {
    if(!displayed.has(item.id)) continue;
    const row=element('tr');
    row.append(element('td',dateLabel(item.date),'date-cell'),element('td',expenseName(item)),
      element('td',mode==='travel' ? original(item.amount,'').trim() : kwd(item.fils),'money-cell'));
    if(mode==='travel') row.append(element('td',item.currency),element('td',kwd(item.fils),'money-cell'));
    row.append(element('td',item.notes || '—','note-cell'));
    rows.append(row);
  }
}

function deleteExpense(item) {
  if(!confirm('تحذف هالمصروف من السجل؟')) return;
  if(save(next=>{next.expenses=next.expenses.filter(entry=>entry.id!==item.id);})) {
    if(editingExpense?.id===item.id) resetExpense();
    renderSummary();
    if(!$('records').hidden) renderRecords();
    notify('انحذف المصروف.');
  }
}

$('expense').onsubmit=async event=>{
  event.preventDefault();
  const editor=$('expenseEditor');
  const saveButton=$('saveExpense');
  if(saveButton.disabled) return;
  const activeMode=mode, editing=editingExpense;
  const firstRow=editor.firstElementChild;
  const drafts=[];
  for(const [index,row] of [...editor.rows].entries()) {
    const fields=expenseFields(row);
    row.classList.remove('invalid');
    if(!editing && !hasExpenseInput(fields)) continue;
    const date=fields.date.value, category=fields.category.value;
    const amount=parseAmount(fields.amount.value), notes=fields.notes.value.trim();
    const customCategory=category===other ? fields.customCategory.value.trim() : '';
    const invalidField=!isoDay(date) || !fields.date.validity.valid ? fields.date
      : !categories[activeMode].includes(category) ? fields.category
        : category===other && !customCategory ? fields.customCategory
          : !Number.isFinite(amount) || amount<=0 ? fields.amount : null;
    if(invalidField) {
      row.classList.add('invalid');
      invalidField.focus();
      notify('راجع التاريخ والبند والمبلغ في صف المصروف رقم '+(index+1)+'.');
      return;
    }
    const currency=activeMode==='travel' ? fields.currency.value : 'KWD';
    drafts.push({date,category,amount,currency,notes,...(customCategory ? {customCategory} : {})});
  }
  if(!drafts.length) {
    notify('اختَر بند المصروف واكتب المبلغ أول.');
    return;
  }
  if(drafts.some(item=>item.currency!=='KWD' && item.currency!==editing?.currency)) {
    saveButton.disabled=true;
    $('addExpense').disabled=true;
    editor.inert=true;
    try {await refreshRates();} finally {
      saveButton.disabled=false;
      $('addExpense').disabled=false;
      editor.inert=false;
    }
  }
  if(activeMode!==mode || $('budget').hidden || firstRow!==editor.firstElementChild || editing!==editingExpense) return;
  const entries=[];
  for(const [index,draft] of drafts.entries()) {
    const rate=expenseRate(draft.currency);
    if(!rate) {
      notify('ما توفر سعر صرف '+draft.currency+'. تأكد من اتصالك وجرب مرة ثانية.');
      return;
    }
    entries.push({...draft,id:editing?.id ?? crypto.randomUUID(),mode:activeMode,rate,
      fils:Math.round(draft.amount*rate*1000),created:editing?.created ?? Date.now()+index});
  }
  if(!save(next=>{
    if(editing) {
      const index=next.expenses.findIndex(item=>item.id===editing.id);
      if(index<0) throw Error('Expense was removed');
      next.expenses[index]=entries[0];
    } else {
      next.expenses.push(...entries);
    }
    for(const item of entries) {
      const month=item.date.slice(0,7);
      next.months[month] ??= settingsFor(next,month);
    }
  })) return;
  const last=entries.at(-1);
  resetExpense({date:last.date,currency:last.currency});
  $('budgetMonth').value=last.date.slice(0,7);
  renderBudget();
  $('addExpense').focus({preventScroll:true});
  notify(editing ? 'انحفظ التعديل.' : 'انحفظت المصاريف بالسجل.');
};

function openRecords() {
  $('filterMonth').value=$('budgetMonth').value || today().slice(0,7);
  $('filterDate').value='';
  $('filterMode').value='all';
  renderRecords();
  show('records');
}
function renderRecords() {
  const date=$('filterDate').value;
  const month=isoDay(date) ? date.slice(0,7) : $('filterMonth').value;
  if(!isoMonth(month)) return;
  const result=reportFor(data,month,$('filterMode').value,isoDay(date) ? date : '');
  $('resetDay').hidden=!date;
  $('recordTotal').textContent='مجموع المصاريف '+kwd(result.spent);
  const list=$('recordList');
  list.replaceChildren();
  if(!result.expenses.length) {
    list.append(element('p','ما فيه مصاريف مسجّلة لهالفترة.','empty'));
    return;
  }
  let groupDate, items;
  for(const item of result.expenses) {
    if(groupDate!==item.date) {
      groupDate=item.date;
      const group=element('section','','record-day');
      items=element('ul','','panel entry-list');
      group.append(element('h2',dateLabel(item.date)),items);
      list.append(group);
    }
    const row=element('li','','entry');
    const description=element('div');
    description.append(element('strong',expenseName(item)),element('small',modes[item.mode]));
    if(item.notes) description.append(element('p',item.notes));
    const price=element('div');
    price.append(element('strong',kwd(item.fils)));
    if(item.currency!=='KWD') price.append(element('small',original(item.amount,item.currency)));
    const remove=element('button','حذف','subtle');
    remove.setAttribute('aria-label','حذف مصروف '+expenseName(item));
    remove.onclick=()=>deleteExpense(item);
    const edit=element('button','تعديل','subtle');
    edit.setAttribute('aria-label','تعديل مصروف '+expenseName(item));
    edit.onclick=()=>editExpense(item);
    price.append(edit,remove);
    row.append(description,price);
    items.append(row);
  }
}
$('recordsButton').onclick=openRecords;
$('filterMonth').onchange=()=>{$('filterDate').value='';renderRecords();};
$('filterDate').onchange=()=>{
  if(isoDay($('filterDate').value)) $('filterMonth').value=$('filterDate').value.slice(0,7);
  renderRecords();
};
$('filterMode').onchange=renderRecords;
$('resetDay').onclick=()=>{$('filterDate').value='';renderRecords();};

function download(file,name) {
  const url=URL.createObjectURL(file);
  const anchor=element('a');
  anchor.href=url;
  anchor.download=name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
for(const button of document.querySelectorAll('[data-backup]')) button.onclick=()=>$('backup').showModal();
for(const button of document.querySelectorAll('[data-close]')) button.onclick=()=>$(button.dataset.close).close();
$('exportBackup').onclick=()=>{
  if(readError) {notify('تعذّر فتح السجل عشان نصدّر النسخة.');return;}
  const file=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
  download(file,'meezaniyati-backup-'+today()+'.json');
};
$('importBackup').onchange=async event=>{
  const file=event.target.files[0];
  event.target.value='';
  if(!file) return;
  try {
    const incoming=validate(JSON.parse(await file.text()));
    if(!confirm('استرجاع النسخة يستبدل السجل الحالي على هالتلفون. تبي تكمل؟')) return;
    if(save(incoming,{replace:true})) {
      renderBudget();
      if(!$('records').hidden) renderRecords();
      notify('تم استرجاع النسخة الاحتياطية.');
    }
  } catch { notify('الملف غير صالح. اختَر نسخة ميزانيتي بصيغة JSON.'); }
};

function openReport(month,reportMode) {
  if(!isoMonth(month)) {notify('اختَر الشهر أول.');return;}
  try {
    const result=reportFor(data,month,reportMode);
    const pdf=buildPdf(renderPages(result));
    reportFile=new File([pdf],'meezaniyati-'+month+'-'+reportMode+'.pdf',{type:'application/pdf'});
    $('reportTitle').textContent='تقرير '+monthLabel(month);
    $('reportInfo').textContent=(modes[reportMode] ?? 'الديرة والسفر')+' · مجموع المصاريف '+kwd(result.spent);
    $('report').showModal();
  } catch { notify('تعذّر تجهيز تقرير الشهر.'); }
}
$('currentReport').onclick=()=>openReport($('budgetMonth').value,mode);
$('recordsReport').onclick=()=>openReport($('filterMonth').value,$('filterMode').value);
$('downloadPdf').onclick=()=>download(reportFile,reportFile.name);
$('sharePdf').onclick=async()=>{
  try {
    if(navigator.canShare?.({files:[reportFile]})) await navigator.share({files:[reportFile],title:'تقرير ميزانيتي'});
    else {download(reportFile,reportFile.name);notify('انحفظ ملف PDF. تقدر تشاركه من الملفات.');}
  } catch(error) {
    if(error.name!=='AbortError') notify('تعذّرت المشاركة. تقدر تضغط حفظ PDF وترسل الملف.');
  }
};
$('printPdf').onclick=()=>{
  const url=URL.createObjectURL(reportFile);
  const viewer=window.open(url,'_blank');
  if(viewer) {
    viewer.opener=null;
    setTimeout(()=>URL.revokeObjectURL(url),5*60*1000);
    notify('فتح التقرير في تبويب جديد. اضغط زر الطباعة من عارض PDF.');
    return;
  }
  URL.revokeObjectURL(url);
  download(reportFile,reportFile.name);
  notify('المتصفح منع فتح تبويب جديد. اطبع ملف PDF من التنزيلات.');
};
