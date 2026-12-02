// Refresh data.json from named public sources. Any source that fails keeps its previous value and old timestamp.
import fs from 'node:fs';
const OUT = new URL('../data.json', import.meta.url);
const SEED_REPORTS = [{"name": "غاز الطبخ", "category": "وقود وغاز", "groups": [{"context": "السعر المعلن للأسطوانة", "status": "آخر سعر معروف", "reports": [{"source": "alaraby.co.uk", "url": "https://www.alaraby.co.uk/economy/%D8%A7%D9%84%D8%B3%D9%88%D8%AF%D8%A7%D9%86%D9%8A%D9%88%D9%86-%D9%81%D9%8A-%D9%82%D8%A8%D8%B6%D8%A9-%D9%81%D9%88%D8%B6%D9%89-%D8%A7%D9%84%D8%A3%D8%B3%D8%B9%D8%A7%D8%B1", "price_text": "بيع 216,000", "date_text": "23 نوفمبر في 11:13 م", "quote": "عقب صدور قرارات رسمية تحدد سعر الأسطوانة بـ 216 ألف جنيه"}]}]}]; // last published values, kept until a newer report appears
const GREETING = { text: "مع تحيات عثمان مبروك شكاك", until: "2026-12-03T16:55:00.000Z" };
const MANUAL_REPORTS = [{ name: "غاز الطبخ", category: "وقود وغاز", groups: [
 { context: "سعر تعبئة أسطوانة 12.5 كغم في الخرطوم، المتداول في بعض المناطق", status: "تقرير أحدث", manual: true, reports: [{ source: "الحياة اليوم (alhayapress.com)", url: "https://alhayapress.com/74262/", price_text: "يقترب من 270,000", date_text: "1 ديسمبر 2026", quote: "اقترب سعر تعبئة أسطوانة الغاز المنزلية زنة 12.5 كيلوغرام من 270 ألف جنيه، وفق الأسعار المتداولة في بعض المناطق" }] },
 { context: "الأسعار المعلنة لتعبئة الأسطوانة في الخرطوم", status: "تقرير أحدث", manual: true, reports: [{ source: "الحياة اليوم (alhayapress.com)", url: "https://alhayapress.com/74262/", price_text: "207,000 – 230,000", date_text: "1 ديسمبر 2026", quote: "تراوحت الأسعار المعلنة لاحقاً ما بين 207 – 230 ألف جنيه، ووصلت في بعض الأسواق إلى 250 ألف جنيه" }] }
] }]; // hand-added from a published report; stays until a newer report replaces it
let old = {}; try { old = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch {}
const now = new Date().toISOString();
const data = { generated_at: now, errors: [], parallel: old.parallel || [], official: old.official || [], cross: old.cross || [], goods: old.goods || null };
const get = async (u) => { const r = await fetch(u, { headers: { 'user-agent': 'sudan-prices-pwa/1.0 (+non-commercial)' } }); if (!r.ok) throw new Error(u + ' ' + r.status); return r.text(); };
const strip = (h) => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const num = (s) => Number(String(s).replace(/,/g, ''));

// 1) bazaar.sd parallel USD
try {
  const t = strip(await get('https://bazaar.sd/exchange-rate'));
  const m = t.match(/1 دولار أمريكي = ([\d,]+) جنيه سوداني/);
  if (!m) throw new Error('bazaar pattern');
  const p = data.parallel.filter((x) => x.id !== 'bazaar');
  p.push({ id: 'bazaar', name: 'بازار (السوق الموازي)', url: 'https://bazaar.sd/exchange-rate', sell: num(m[1]), buy: null, fetched_at: now, note: 'يتحدث كل 5 دقائق حسب الموقع' });
  data.parallel = p;
  const egp = t.match(/EGP جنيه مصري ([\d,]+) جنيه/);
  if (egp) data.cross_extra = [{ code: 'EGP', name: 'الجنيه المصري', rate: num(egp[1]), src: 'بازار', url: 'https://bazaar.sd/exchange-rate', fetched_at: now }];
} catch (e) { data.errors.push('bazaar: ' + e.message); }

// 1b) etcurrency.com parallel USD (P2P indicative, hourly)
try {
  const t = strip(await get('https://etcurrency.com/usd-to-sdg-black-market'));
  const m = t.match(/Buy Rate ([\d,.]+) SDG\/USD Sell Rate ([\d,.]+) SDG\/USD/);
  if (!m) throw new Error('etcurrency pattern');
  const obs = t.match(/Observed (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) UTC/);
  const p = data.parallel.filter((x) => x.id !== 'etcurrency');
  p.push({ id: 'etcurrency', name: 'إي تي كارنسي (مؤشر P2P)', url: 'https://etcurrency.com/usd-to-sdg-black-market', sell: num(m[2]), buy: num(m[1]), fetched_at: now, note: obs ? 'رصدهم ' + obs[1] + ' UTC · يتحدث كل ساعة' : 'يتحدث كل ساعة' });
  data.parallel = p;
} catch (e) { data.errors.push('etcurrency: ' + e.message); }

// 2) elhasel parallel + official + other currencies
try {
  const t = strip(await get('https://elhasel.com/prices'));
  const sellM = t.match(/السوق الموازي \(الأسود\) · سعر البيع ([\d,]+)(?:[\s,]*–\s*([\d,]+))?/), buyM = t.match(/سعر الشراء ([\d,]+)(?:\s*–\s*([\d,]+))?/);
  const sell = sellM && { lo: sellM[1], hi: sellM[2] }, buy = buyM && { lo: buyM[1], hi: buyM[2] };
  const off = t.match(/السعر الرسمي · البنك المركزي كما نُقل ([\d,]+)/), medM = t.match(/وسيط (\d+) بنكاً? ([\d,]+) فرق/);
  const bankak = t.match(/الموازي بالتحويل \(بنكك\) ([\d,]+)/);
  const when = t.match(/آخر سعر قبل ([^ ]+ [^ ]+)/);
  if (!sell) throw new Error('elhasel pattern');
  const p = data.parallel.filter((x) => x.id !== 'elhasel');
  p.push({ id: 'elhasel', name: 'الحاصل (تقرير مجمّع)', url: 'https://elhasel.com/prices', sell: num(sell.lo), sell_hi: sell.hi ? num(sell.hi) : null, buy: buy ? num(buy.lo) : null, buy_hi: buy && buy.hi ? num(buy.hi) : null, fetched_at: now, note: when ? 'آخر سعر عندهم قبل ' + when[1] : '' });
  data.parallel = p;
  const o = [];
  if (off) o.push({ id: 'cbos-quoted', name: 'السعر الرسمي (بنك السودان المركزي، كما نقله الحاصل)', url: 'https://elhasel.com/prices', rate: num(off[1]), fetched_at: now });
  if (medM) o.push({ id: 'banks-median', name: 'وسيط أسعار ' + medM[1] + ' بنكاً (كما نقله الحاصل)', url: 'https://elhasel.com/prices', rate: num(medM[2]), fetched_at: now });
  if (bankak) o.push({ id: 'bankak-transfer', name: 'الموازي بالتحويل عبر بنكك (كما نقله الحاصل)', url: 'https://elhasel.com/prices', rate: num(bankak[1]), fetched_at: now });
  if (o.length) data.official = o;
  const names = { 'الريال السعودي': 'SAR', 'الدرهم الإماراتي': 'AED', 'الجنيه المصري': 'EGP', 'اليورو': 'EUR', 'الريال القطري': 'QAR', 'الدينار الكويتي': 'KWD', 'الريال العماني': 'OMR', 'الدينار الليبي': 'LYD' };
  const head = t.slice(t.indexOf('الدولار'), t.indexOf('سعر الدولار اليوم في السودان السوق'));
  const cross = [];
  for (const [ar, code] of Object.entries(names)) { const m = head.match(new RegExp(ar + ' ([\\d,.]+)')); if (m) cross.push({ code, name: ar, rate: num(m[1]), url: 'https://elhasel.com/prices', fetched_at: now }); }
  if (cross.length) data.cross = cross;
} catch (e) { data.errors.push('elhasel: ' + e.message); }

// 3) WFP food prices via HDX: latest month per commodity, per-market prices, change vs previous month
const CAT = { 'cereals and tubers': 'حبوب ودقيق', 'meat, fish and eggs': 'لحوم', 'milk and dairy': 'ألبان', 'oil and fats': 'زيوت', 'pulses and nuts': 'بقوليات', 'vegetables and fruits': 'خضروات', 'miscellaneous food': 'سكر وملح' };
function parseCsv(t) { const out = []; let row = [], f = '', q = false; for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; } else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') { row.push(f.replace(/\r$/, '')); out.push(row); row = []; f = ''; } else f += c; } if (f || row.length) { row.push(f); out.push(row); } return out; }
try {
  const pkg = JSON.parse(await get('https://data.humdata.org/api/3/action/package_show?id=wfp-food-prices-for-sudan')).result;
  const res = pkg.resources.find((r) => /food_prices_sdn\.csv$/.test(r.url));
  const rows = parseCsv(await get(res.url)); const head = rows[0]; const ix = (n) => head.indexOf(n);
  const recs = [];
  for (const c of rows.slice(2)) { if (c.length < head.length) continue; recs.push({ date: c[ix('date')], admin1: c[ix('admin1')], market: c[ix('market')], cat: c[ix('category')], commodity: c[ix('commodity')], unit: c[ix('unit')], pricetype: c[ix('pricetype')], cur: c[ix('currency')], price: Number(c[ix('price')]) }); }
  const ok = recs.filter((r) => r.cur === 'SDG' && r.pricetype === 'Retail' && r.cat !== 'non-food' && r.price > 0);
  const groups = {};
  for (const r of ok) (groups[r.commodity + '|' + r.unit] ||= []).push(r);
  const med = (a) => { a = [...a].sort((x, y) => x - y); return a.length % 2 ? a[Math.floor(a.length / 2)] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2; };
  const items = []; let lastAll = '';
  for (const [k, g] of Object.entries(groups)) {
    const dates = [...new Set(g.map((r) => r.date))].sort(); const last = dates[dates.length - 1]; if (last > lastAll) lastAll = last;
    if (dates.length === 0 || last < '2026-01-01') continue;
    const cur = g.filter((r) => r.date === last); const prev = dates.length > 1 ? g.filter((r) => r.date === dates[dates.length - 2]) : [];
    const [commodity, unit] = k.split('|');
    const prices = cur.map((r) => r.price);
    const last6 = dates.slice(-6);
    const hist = last6.map((d) => ({ month: d.slice(0, 7), median: med(g.filter((r) => r.date === d).map((r) => r.price)) }));
    const mkHist = {};
    for (const r of cur) {
      if (mkHist[r.market]) continue;
      const mh = last6.map((d) => { const vs = g.filter((x) => x.date === d && x.market === r.market).map((x) => x.price); return vs.length ? { month: d.slice(0, 7), price: med(vs) } : null; }).filter(Boolean);
      if (mh.length) mkHist[r.market] = mh;
    }
    items.push({ commodity, unit, category: CAT[cur[0].cat] || 'أخرى', month: last, median: med(prices), min: Math.min(...prices), max: Math.max(...prices), markets: cur.length, prev_median: prev.length ? med(prev.map((r) => r.price)) : null, prev_month: prev.length ? dates[dates.length - 2].slice(0, 7) : null, by_market: cur.map((r) => ({ market: r.market, state: r.admin1, price: r.price })).sort((a, b) => a.price - b.price), history: hist, market_history: mkHist });
  }
  data.goods = { source: 'برنامج الأغذية العالمي (WFP) عبر HDX', url: 'https://data.humdata.org/dataset/wfp-food-prices-for-sudan', month: lastAll, dataset_modified: pkg.last_modified, license: 'CC BY-IGO', fetched_at: now, items };
} catch (e) { data.errors.push('wfp: ' + e.message); }

// Recent commodity reports. Preserve each report, its unit/context and original date.
try {
  const html = await get('https://elhasel.com/prices');
  const section = html.match(/<section[^>]*id="p-goods"[\s\S]*?<\/section>/)?.[0];
  if (!section) throw new Error('goods section missing');
  const clean = t => strip(t).replace(/&amp;/g, '&').replace(/&quot;/g, '"').trim();
  const items = [];
  for (const a of section.matchAll(/<article\b[\s\S]*?<\/article>/g)) {
    const name = clean(a[0].match(/<h3[^>]*>([\s\S]*?)<\/h3>/)?.[1] || '');
    const groups = [];
    for (const group of a[0].matchAll(/<span class="pcard__what">([\s\S]*?)<\/details>/g)) {
      const context = clean(group[1].split('</span>')[0]);
      const status = clean(group[1].match(/<span class="pstatus[^>]*>([\s\S]*?)<\/span>/)?.[1] || '');
      const reports = [];
      for (const r of group[1].matchAll(/<li><a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>([\s\S]*?)<\/li>/g)) {
        const nums = clean(r[3].match(/class="preports__nums">([\s\S]*?)<\/span>/)?.[1] || '');
        const date = clean(r[3].match(/class="preports__when">([\s\S]*?)<\/span>/)?.[1] || '');
        const quote = clean(r[3].match(/<q[^>]*>([\s\S]*?)<\/q>/)?.[1] || '');
        if (nums && /^https:\/\//.test(r[1])) reports.push({ source: clean(r[2]), url: r[1].replace(/&amp;/g, '&'), price_text: nums, date_text: date, quote });
      }
      if (reports.length) groups.push({ context, status, reports });
    }
    if (groups.length) items.push({name, category: /البنزين|الجازولين|غاز/.test(name) ? 'وقود وغاز' : 'خبز وسلع', groups});
  }
  for (const m of MANUAL_REPORTS) {
    const cur = items.find(i => i.name === m.name);
    if (!cur) items.push({ ...m, groups: [...m.groups] });
    else for (const g of m.groups) if (!cur.groups.some(x => x.context === g.context)) cur.groups.unshift(g);
  }
  // Standing rule: never hide a published price. Items/groups that vanished from the source stay, flagged carried, with their original date.
  const prior = [...(old.reports?.items || []), ...SEED_REPORTS];
  const byName = new Map(items.map(i => [i.name, i]));
  for (const p of prior) {
    const cur = byName.get(p.name);
    if (!cur) { const c = { ...p, groups: p.groups.map(g => ({ ...g, carried: true })), carried: true }; items.push(c); byName.set(p.name, c); }
    else for (const g of p.groups) if (!cur.groups.some(x => x.context === g.context)) cur.groups.push({ ...g, carried: true });
  }
  if (!items.length) throw new Error('no commodity reports');
  data.reports = { source: 'الحاصل، نقلاً عن التقارير الأصلية', url: 'https://elhasel.com/prices', fetched_at: now, items };
} catch(e) { data.reports = old.reports || null; data.errors.push('reports: ' + e.message); }

// Local gold price (elhasel p-gold section, with its named report)
try {
  const cleanG = t => strip(t).replace(/&amp;/g, '&').replace(/&quot;/g, '"').trim();
  const html = await get('https://elhasel.com/prices');
  const g = html.match(/<section[^>]*id="p-gold"[\s\S]*?<\/section>/)?.[0];
  if (!g) throw new Error('gold section missing');
  const nm = g.match(/<h3[^>]*>([^<]+)<\/h3>/)?.[1];
  const unit = g.match(/pcard__code">([^<]+)</)?.[1];
  const fig = g.match(/pcard__fig">([\d,]+)/)?.[1];
  const src = g.match(/<li><a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>\s*<span class="preports__nums">([\s\S]*?)<\/span>\s*<span class="preports__when">([\s\S]*?)<\/span>/);
  if (!fig || !src) throw new Error('gold pattern');
  data.gold_local = { name: cleanG(nm || 'الذهب'), unit: unit ? cleanG(unit) : '', sell: num(fig), report: { source: cleanG(src[2]), url: src[1].replace(/&amp;/g, '&'), price_text: cleanG(src[3]), date_text: cleanG(src[4]) }, page: 'https://elhasel.com/prices', fetched_at: now };
} catch (e) { data.gold_local = old.gold_local || null; data.errors.push('gold: ' + e.message); }

// Per-city dollar (p-cities) + crop exchange prices (p-crops) from elhasel
try {
  const html = await get('https://elhasel.com/prices');
  const cs = html.match(/<section[^>]*id="p-cities"[\s\S]*?<\/section>/)?.[0] || '';
  const cities = [];
  for (const m of cs.matchAll(/class="pmap__town"[^>]*aria-label="([^":]+): ([\d,]+)(?: · تحويل ([\d,]+))?"/g))
    cities.push({ city: m[1], cash: num(m[2]), transfer: m[3] ? num(m[3]) : null });
  if (!cities.length) throw new Error('cities pattern');
  data.cities = { source: 'الحاصل، نقلاً عن تقارير تذكر كل مدينة بالاسم', url: 'https://elhasel.com/prices', fetched_at: now, items: cities };
} catch (e) { data.cities = old.cities || null; data.errors.push('cities: ' + e.message); }
try {
  const html = await get('https://elhasel.com/prices');
  const u = html.replace(/\\"/g, '"');
  const heads = [...u.matchAll(/"item":"([a-z-]+)","name":"([^"]+)","markets":(\d+),"ago":"([^"]*)","groups":\[/g)];
  if (!heads.length) throw new Error('crops pattern');
  const crops = [];
  for (let hi = 0; hi < heads.length; hi++) {
    const start = heads[hi].index;
    const end = hi + 1 < heads.length ? heads[hi + 1].index : start + 120000;
    const region = u.slice(start, end);
    const item = { item: heads[hi][1], name: heads[hi][2], markets: num(heads[hi][3]), ago: heads[hi][4], groups: [] };
    const seen = new Set();
    const units = [...region.matchAll(/"unit":"([a-z]+)","unitName":"([^"]+)"/g)];
    const lineRe = /"town":("(?:[^"]*)"|null),"state":("(?:[^"]*)"|null),[^{]*?"variety":("(?:[^"]*)"|null),"transfer":(true|false),"price":\{"lo":(\d+),"hi":(\d+)\},"day":"([^"]*)","ago":"([^"]*)","stale":(true|false)/g;
    const unq = (x) => (x === null || x === 'null') ? null : JSON.parse(x);
    for (const lm of region.matchAll(lineRe)) {
      let unitName = '';
      for (const um of units) { if (um.index < lm.index) unitName = um[2]; else break; }
      const seg = region.slice(lm.index, lm.index + 3000);
      const rm = seg.match(/"reports":\[\{"source":"([^"]*)","url":"([^"]*)","when":"([^"]*)"/);
      const line = { town: unq(lm[1]), state: unq(lm[2]), variety: unq(lm[3]), transfer: lm[4] === 'true', lo: num(lm[5]), hi: num(lm[6]), day: lm[7], ago: lm[8], stale: lm[9] === 'true', src: rm ? rm[1] : '', src_url: rm ? rm[2] : '', src_when: rm ? rm[3] : '' };
      const dk = [line.town, line.variety, line.lo, line.hi, line.day].join('|');
      if (seen.has(dk)) continue;
      seen.add(dk);
      let g = item.groups.find((x) => x.unitName === unitName);
      if (!g) { g = { unitName, lines: [] }; item.groups.push(g); }
      g.lines.push(line);
    }
    if (item.groups.length) crops.push(item);
  }
  if (!crops.length) throw new Error('crops lines missing');
  data.crops = { source: 'الحاصل، نقلاً عن الصحف الأصلية', url: 'https://elhasel.com/prices', fetched_at: now, items: crops };
} catch (e) { data.crops = old.crops || null; data.errors.push('crops: ' + e.message); }

// Rate history: one point per run, only from values read in this run (no backfill, nothing invented).
{
  const h = Array.isArray(old.history) ? old.history.slice() : [];
  const bz = data.parallel.find((x) => x.id === 'bazaar'), eh = data.parallel.find((x) => x.id === 'elhasel');
  const et = data.parallel.find((x) => x.id === 'etcurrency');
  const of = data.official.find((x) => x.id === 'cbos-quoted'), bm = data.official.find((x) => x.id === 'banks-median');
  const pt = { t: now, bazaar: bz && bz.fetched_at === now ? bz.sell : null, elhasel: eh && eh.fetched_at === now ? eh.sell : null, etcurrency: et && et.fetched_at === now ? et.sell : null, official: of && of.fetched_at === now ? of.rate : null, banks: bm && bm.fetched_at === now ? bm.rate : null };
  const last = h[h.length - 1];
  if (pt.bazaar || pt.elhasel || pt.etcurrency) { if (!last || Date.parse(now) - Date.parse(last.t) > 20 * 60 * 1000) h.push(pt); }
  data.history = h.slice(-700);
}

if (Date.now() < Date.parse(GREETING.until)) data.greeting = GREETING;
fs.writeFileSync(OUT, JSON.stringify(data, null, 1));
console.log(JSON.stringify({ errors: data.errors, parallel: data.parallel, official: data.official, cross: data.cross, goodsMonth: data.goods?.month, n: data.goods?.items.length }, null, 1));
