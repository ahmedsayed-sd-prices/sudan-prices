// Refresh data.json from named public sources. Any source that fails keeps its previous value and old timestamp.
import fs from 'node:fs';
const OUT = new URL('../data.json', import.meta.url);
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
} catch (e) { data.errors.push('bazaar: ' + e.message); }

// 2) elhasel parallel + official + other currencies
try {
  const t = strip(await get('https://elhasel.com/prices'));
  const sell = t.match(/السوق الموازي \(الأسود\) · سعر البيع ([\d,]+)/), buy = t.match(/سعر الشراء ([\d,]+)/);
  const off = t.match(/السعر الرسمي · البنك المركزي كما نُقل ([\d,]+)/), med = t.match(/وسيط \d+ بنكاً ([\d,]+) فرق/);
  const when = t.match(/آخر سعر قبل ([^ ]+ [^ ]+)/);
  if (!sell) throw new Error('elhasel pattern');
  const p = data.parallel.filter((x) => x.id !== 'elhasel');
  p.push({ id: 'elhasel', name: 'الحاصل (تقرير مجمّع)', url: 'https://elhasel.com/prices', sell: num(sell[1]), buy: buy ? num(buy[1]) : null, fetched_at: now, note: when ? 'آخر سعر عندهم قبل ' + when[1] : '' });
  data.parallel = p;
  const o = [];
  if (off) o.push({ id: 'cbos-quoted', name: 'السعر الرسمي (بنك السودان المركزي، كما نقله الحاصل)', url: 'https://elhasel.com/prices', rate: num(off[1]), fetched_at: now });
  if (med) o.push({ id: 'banks-median', name: 'وسيط أسعار 12 بنكاً (كما نقله الحاصل)', url: 'https://elhasel.com/prices', rate: num(med[1]), fetched_at: now });
  if (o.length) data.official = o;
  const names = { 'الريال السعودي': 'SAR', 'الدرهم الإماراتي': 'AED', 'الجنيه المصري': 'EGP', 'اليورو': 'EUR', 'الريال القطري': 'QAR', 'الدينار الكويتي': 'KWD', 'الريال العماني': 'OMR', 'الدينار الليبي': 'LYD' };
  const head = t.slice(t.indexOf('الدولار'), t.indexOf('سعر الدولار اليوم في السودان السوق'));
  const cross = [];
  for (const [ar, code] of Object.entries(names)) { const m = head.match(new RegExp(ar + ' ([\\d,.]+)')); if (m) cross.push({ code, name: ar, rate: num(m[1]), url: 'https://elhasel.com/prices', fetched_at: now }); }
  if (cross.length) data.cross = cross;
} catch (e) { data.errors.push('elhasel: ' + e.message); }

// 3) WFP food prices via HDX (latest month, median across markets)
try {
  const pkg = JSON.parse(await get('https://data.humdata.org/api/3/action/package_show?id=wfp-food-prices-for-sudan')).result;
  const res = pkg.resources.find((r) => /food_prices_sdn\.csv$/.test(r.url));
  const csv = await get(res.url);
  const rows = csv.trim().split('\n'); const head = rows[0].split(',');
  const ix = (n) => head.indexOf(n);
  const recs = [];
  for (const line of rows.slice(2)) { // row 1 is HXL tags
    const c = line.split(',');
    if (c.length < head.length) continue;
    recs.push({ date: c[ix('date')], market: c[ix('market')], commodity: c[ix('commodity')], unit: c[ix('unit')], pricetype: c[ix('pricetype')], cur: c[ix('currency')], price: Number(c[ix('price')]) });
  }
  const dates = [...new Set(recs.map((r) => r.date))].sort(); const last = dates[dates.length - 1];
  const by = {};
  for (const r of recs.filter((r) => r.date === last && r.cur === 'SDG' && !/Exchange|food aid/.test(r.commodity) && r.pricetype === 'Retail')) (by[r.commodity + '|' + r.unit] ||= []).push(r.price);
  const items = Object.entries(by).filter(([, v]) => v.length >= 3).map(([k, v]) => { v.sort((a, b) => a - b); const [commodity, unit] = k.split('|'); return { commodity, unit, median: v[Math.floor(v.length / 2)], min: v[0], max: v[v.length - 1], markets: v.length }; });
  data.goods = { source: 'برنامج الأغذية العالمي (WFP) عبر HDX', url: 'https://data.humdata.org/dataset/wfp-food-prices-for-sudan', month: last, dataset_modified: pkg.last_modified, license: 'CC BY-IGO', fetched_at: now, items };
} catch (e) { data.errors.push('wfp: ' + e.message); }

fs.writeFileSync(OUT, JSON.stringify(data, null, 1));
console.log(JSON.stringify({ errors: data.errors, parallel: data.parallel, official: data.official, cross: data.cross, goodsMonth: data.goods?.month, n: data.goods?.items.length }, null, 1));
