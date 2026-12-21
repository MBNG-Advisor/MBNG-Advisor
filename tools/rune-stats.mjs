#!/usr/bin/env node
/* 룬 사용 순위·룬 경합 자동 갱신 (2026-12-17 사용자 승인)
   - 출처: 황산갈매기 자료실 대시보드(https://erinndata.pages.dev/dashboard/, robots.txt 전체 허용)의 주간 채용률
     페이지 안 `const DATA = {주 키:[{part,rune,grade,cls,rate,pending}]}`를 정규식으로 잘라 JSON.parse로 읽는다(eval 금지)
   - 커뮤니티 자료라 공개 API(api/v1)에는 넣지 않고 앱 HTML의 표시 구간만 바꾼다
       /*@rune:raw*\/ … /*@end:rune:raw*\/  DATA_DATE와 RAW(직업별 부위 상위 10개, 장신구 9개)
       /*@rune:rc*\/  … /*@end:rune:rc*\/   RC_DATE·RC_W·RC(최근 7주 경합 세 룬)
   - 이름: 대시보드는 '+'를 빼고 적으므로 지금 RAW에 있는 이름표로 되돌린다. 태그(용/빛/어/특)도 RAW에서 가져오고, 신화 등급은 '특'
     처음 보는 룬은 대시보드 표기 그대로 넣고(태그 없음) 기록에 남긴다
   - 최신 주가 지금 DATA_DATE보다 새로울 때만 고친다(--force면 항상). 형식이 이상하면 아무것도 고치지 않고 경고만 낸다
   사용: node tools/rune-stats.mjs [--file 대시보드.html] [--stamp 파일(하루 한 번만)] [--force] */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(ROOT, 'MBNG Advisor.html');
const URL = 'https://erinndata.pages.dev/dashboard/';
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null };
const FORCE = process.argv.includes('--force');
const PART = { w: '무기', e: '엠블럼', a: '장신구', r: '방어구' }, TOP = { w: 10, e: 10, a: 9, r: 10 }, RC_N = { w: 1, e: 1, a: 3, r: 5 };
const kst = () => new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
const warn = m => { console.log('룬 통계: ' + m); process.exit(0) };

const stamp = arg('--stamp');
if (stamp && !FORCE && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8').trim() === kst()) process.exit(0);

let html;
if (arg('--file')) html = fs.readFileSync(arg('--file'), 'utf8');
else {
  const r = await fetch(URL, { headers: { 'User-Agent': 'MBNG-Advisor-watch (+https://mbng-advisor.github.io/MBNG-Advisor/)' } }).catch(() => null);
  if (!r || !r.ok) warn(`대시보드를 읽지 못함 (${r ? r.status : '연결 실패'})`);
  html = await r.text();
}
if (stamp) fs.writeFileSync(stamp, kst());
const m = html.match(/const DATA\s*=\s*(\{[\s\S]*?\});\s*\n/);
if (!m) warn('대시보드에서 DATA를 찾지 못함(형식이 바뀌었을 수 있음)');
let D; try { D = JSON.parse(m[1]) } catch { warn('DATA를 JSON으로 읽지 못함') }
const weeks = Object.keys(D).filter(k => /^\d{8}$/.test(k) && Array.isArray(D[k])).sort();
if (weeks.length < 7) warn(`주 자료가 ${weeks.length}개뿐`);

let app = fs.readFileSync(APP, 'utf8');
const blk = id => { const a = `/*@rune:${id}*/`, b = `/*@end:rune:${id}*/`, i = app.indexOf(a), j = app.indexOf(b); if (i < 0 || j < i || app.indexOf(a, i + 1) >= 0) warn(`앱에서 구간 ${id}를 찾지 못함`); return { i: i + a.length, j } };
const R = blk('raw'), rawText = app.slice(R.i, R.j);
const curDate = (rawText.match(/DATA_DATE='(\d{4}-\d{2}-\d{2})'/) || [])[1] || '';
// 지금 RAW에서 이름표·태그·직업 순서를 읽는다
const RAW = {};
for (const [, c, body] of rawText.matchAll(/'([^']+)':\{([^}]*)\}/g)) { RAW[c] = {}; for (const [, pk, v] of body.matchAll(/'?([wear])'?:'([^']*)'/g)) RAW[c][pk] = v }
if (Object.keys(RAW).length !== 21 || Object.values(RAW).some(v => Object.keys(v).length !== 4)) warn('앱 RAW를 읽지 못함');
const CLS = Object.keys(RAW), base = n => n.replace(/\+$/, '');
const dict = {}; // part|기본이름 → [이름, 태그]
for (const c of CLS) for (const pk of Object.keys(PART)) for (const x of RAW[c][pk].split(',')) { const p = x.split(':'), n = p[0], t = p.length === 3 ? p[1] : ''; dict[pk + '|' + base(n)] = dict[pk + '|' + base(n)] || [n, t] }

// 최신 주: 21개 직업 모두 확정 자료가 있는 마지막 주
const ok = k => CLS.every(c => D[k].some(x => x.cls === c && !x.pending));
const latest = [...weeks].reverse().find(ok);
if (!latest) warn('직업 21개가 모두 있는 주가 없음');
const iso = k => `${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6, 8)}`;
if (!FORCE && iso(latest) <= curDate) process.exit(0);

const unknown = new Set();
// 장신구: 시즌 2 장신구 룬은 모두 이름 끝에 '+'가 붙는다. 12/17에 나온 ★10 전설 장신구 룬(앱 S3CLS)은 '+' 없이 쓴다
const S3ACC = new Set([...((app.match(/const S3CLS=\[([\s\S]*?)\]\];/) || [])[1] || '').matchAll(/\['[^']+','([^']+)',/g)].map(x => x[1]));
const nameOf = (pk, x) => { const d = dict[pk + '|' + x.rune]; if (d) return d;
  if (pk === 'a' && !S3ACC.has(x.rune)) { unknown.add(`장신구 ${x.rune}(→${x.rune}+)`); return [x.rune + '+', ''] }
  if (x.grade !== '신화' && !(pk === 'a' && S3ACC.has(x.rune))) unknown.add(`${PART[pk]} ${x.rune}`); return [x.rune, x.grade === '신화' ? '특' : ''] };
const rows = (k, c, pk) => D[k].filter(x => x.cls === c && x.part === PART[pk] && !x.pending).sort((a, b) => b.rate - a.rate || a.rune.localeCompare(b.rune));
const num = v => Math.round(v * 10) / 10;

// RAW
const outRaw = {};
for (const c of CLS) { outRaw[c] = {}; for (const pk of Object.keys(PART)) {
  const L = rows(latest, c, pk).slice(0, TOP[pk]);
  if (L.length < 3) warn(`${c} ${PART[pk]} 룬이 ${L.length}개뿐(${latest})`);
  const out = L.map(x => { const [n, t] = nameOf(pk, x); return [n, t, num(x.rate)] });
  // 대시보드는 채용률 0인 룬을 빼므로, 모자라면 지금 목록의 나머지 룬을 0으로 채운다
  for (const s of RAW[c][pk].split(',')) { if (out.length >= TOP[pk]) break; const p = s.split(':'), n = p[0]; if (!out.some(o => base(o[0]) === base(n))) out.push([n, p.length === 3 ? p[1] : '', 0]) }
  outRaw[c][pk] = out.map(([n, t, v]) => t ? `${n}:${t}:${v}` : `${n}:${v}`).join(',');
} }
const q = s => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const rawSrc = `const DATA_DATE='${iso(latest)}',RUNE_SRC='황산갈매기 자료실';\nconst RAW={\n${CLS.map(c => `${q(c)}:{${Object.keys(PART).map(pk => `${pk}:${q(outRaw[c][pk])}`).join(',')}}`).join(',\n')}};\n`;

// RC: 최신 주 순위의 n·n+1·n+2, 최근 7주 채용률
const W7 = weeks.slice(weeks.indexOf(latest) - 6, weeks.indexOf(latest) + 1);
const rate = (k, c, pk, rune) => { const x = D[k].find(y => y.cls === c && y.part === PART[pk] && y.rune === rune && !y.pending); return x ? num(x.rate) : 0 };
const outRc = {};
for (const c of CLS) { outRc[c] = {}; for (const pk of Object.keys(PART)) {
  const L = rows(latest, c, pk), n = RC_N[pk];
  outRc[c][pk] = L.slice(n - 1, n + 2).flatMap(x => [nameOf(pk, x)[0], W7.map(k => rate(k, c, pk, x.rune))]);
} }
const md = k => `${k.slice(4, 6)}-${k.slice(6, 8)}`;
const rcSrc = `const RC_DATE='${iso(latest)}',RC_W=[${W7.map(k => `'${md(k)}'`).join(',')}],RC_URL='${URL}';\nconst RC={${CLS.map(c => `${q(c)}:{${Object.keys(PART).map(pk => `${q(pk)}:[${outRc[c][pk].map(v => Array.isArray(v) ? `[${v.join(',')}]` : q(v)).join(',')}]`).join(',')}}`).join(',')}};\n`;

const C = blk('rc');
app = app.slice(0, R.i) + '\n' + rawSrc + app.slice(R.j, C.i) + '\n' + rcSrc + app.slice(C.j);
fs.writeFileSync(APP, app);
console.log(`룬 통계 갱신: ${curDate || '?'} → ${iso(latest)} 주 (경합 ${md(W7[0])}~${md(latest)})${unknown.size ? ' · 이름표에 없던 룬: ' + [...unknown].join(', ') : ''}`);
