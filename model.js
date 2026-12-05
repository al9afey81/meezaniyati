export const modes = { local: 'الديرة', travel: 'السفر' };
export const categories = {
  local: ['بانزين', 'مطعم', 'عانية', 'جمعية', 'سيرفس السيارة', 'صيانة للبيت', 'أجرة عامل', 'أخرى'],
  travel: ['تذاكر', 'تحويل', 'فنادق', 'إيجار سيارة', 'بانزين', 'مطعم', 'جمعية أو بقالة', 'قهوة أو كوفي', 'مزارات سياحية', 'أخرى']
};
export const other = 'أخرى';
export const commitmentTypes = ['معاش الخدامة', 'الإيجار الشهري', 'أقساط البنك', 'فواتير التلفون', 'فواتير الإنترنت', 'الكهرباء والماء', 'اشتراكات شهرية', other];
export const expenseName = item => item.customCategory || item.category;
export const currencies = {
  KWD: 'دينار كويتي', SAR: 'ريال سعودي', AED: 'درهم إماراتي', QAR: 'ريال قطري',
  BHD: 'دينار بحريني', OMR: 'ريال عُماني', EGP: 'جنيه مصري', TRY: 'ليرة تركية',
  EUR: 'يورو', USD: 'دولار أمريكي', IQD: 'دينار عراقي', JOD: 'دينار أردني',
  SYP: 'ليرة سورية', LBP: 'ليرة لبنانية', THB: 'بات تايلندي', MYR: 'رينغيت ماليزي',
  CNY: 'يوان صيني', SGD: 'دولار سنغافوري', IDR: 'روبية إندونيسية',
  PHP: 'بيزو فلبيني', VND: 'دونغ فيتنامي', JPY: 'ين ياباني', KRW: 'وون كوري'
};
export const blank = () => ({ version: 1, months: {}, expenses: [] });
export const isoMonth = value => typeof value === 'string' && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value);
export function isoDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !isoMonth(value.slice(0, 7))) return false;
  const date = new Date(value);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}
export function kuwaitDay() {
  return new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Kuwait',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
}
export function parseAmount(input) {
  const value = input.trim().replace(/[٠-٩۰-۹]/g, char => String(char.charCodeAt(0) % 16))
    .replace(/[٬,]/g, '').replace('٫', '.');
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(value) || (value.split('.')[1]?.length ?? 0) > 3) return NaN;
  const amount = Number(value);
  return amount <= 1e9 ? amount : NaN;
}
const kwdFormat = new Intl.NumberFormat('ar-KW', {minimumFractionDigits:3, maximumFractionDigits:3});
const amountFormat = new Intl.NumberFormat('ar-KW', {maximumFractionDigits:3});
export const kwd = fils => kwdFormat.format(fils / 1000) + ' د.ك';
export const original = (value, currency) => amountFormat.format(value) + ' ' + currency;
export const dateLabel = date => new Intl.DateTimeFormat('ar-KW',{dateStyle:'long',timeZone:'UTC'}).format(new Date(date));
export const fullDateLabel = date => new Intl.DateTimeFormat('ar-KW',{dateStyle:'full',timeZone:'UTC'}).format(new Date(date));
export const monthLabel = month => new Intl.DateTimeFormat('ar-KW',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01'));
export function settingsFor(data, month) {
  const key = Object.keys(data.months).sort().findLast(key => key <= month);
  return key ? data.months[key] : { salary: 0, items: [] };
}
export function reportFor(data, month, mode, day = '') {
  const budget = settingsFor(data, month);
  const fixed = budget.items.reduce((sum, item) => sum + item.fils, 0);
  const expenses = data.expenses.filter(item => (day ? item.date === day : item.date.startsWith(month + '-'))
    && (mode === 'all' || item.mode === mode)).sort((a,b) => b.date.localeCompare(a.date) || b.created-a.created);
  const spent = expenses.reduce((sum, item) => sum + item.fils, 0);
  return {month, mode, budget, fixed, expenses, spent, balance: budget.salary-fixed-spent};
}
const isMoney = value => Number.isSafeInteger(value) && value >= 0 && value <= 1e15;
export function validate(data) {
  if (data?.version !== 1 || !data.months || typeof data.months !== 'object' || Array.isArray(data.months) || !Array.isArray(data.expenses)) throw Error('صيغة النسخة الاحتياطية غير صالحة.');
  for (const [month, budget] of Object.entries(data.months)) {
    if (!isoMonth(month) || !isMoney(budget?.salary) || !Array.isArray(budget.items) || !budget.items.every(item =>
      typeof item?.name === 'string' && item.name.trim() && item.name.length <= 80 && isMoney(item.fils))) throw Error('بيانات الراتب أو الالتزامات غير صالحة.');
  }
  const ids = new Set();
  for (const item of data.expenses) {
    if (!item || typeof item.id !== 'string' || !item.id || ids.has(item.id) || !isoDay(item.date)
      || !Object.hasOwn(modes,item.mode) || !categories[item.mode].includes(item.category)
      || (item.customCategory !== undefined && (item.category !== other || typeof item.customCategory !== 'string'
        || !item.customCategory.trim() || item.customCategory.length > 80))
      || !Object.hasOwn(currencies,item.currency) || (item.mode === 'local' && item.currency !== 'KWD')
      || !Number.isFinite(item.amount) || item.amount <= 0 || item.amount > 1e9
      || !Number.isFinite(item.rate) || item.rate <= 0 || !isMoney(item.fils)
      || item.fils !== Math.round(item.amount * item.rate * 1000)
      || (item.currency === 'KWD' && item.rate !== 1)
      || !Number.isFinite(item.created) || typeof item.notes !== 'string' || item.notes.length > 350) throw Error('بيانات المصاريف غير صالحة.');
    ids.add(item.id);
  }
  return data;
}
