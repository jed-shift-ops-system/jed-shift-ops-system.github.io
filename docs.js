/* Export templates shared by the app and the sample generator. Every value is escaped. */
(function (root) {
  const e = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nl = s => e(s).replace(/\n/g, '<br>');
  const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const DAY = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
  const dmy = iso => { const [y, m, d] = iso.split('-').map(Number); return String(d).padStart(2, '0') + MON[m - 1] + String(y).slice(2); };
  const dayName = iso => { const [y, m, d] = iso.split('-').map(Number); return DAY[new Date(y, m - 1, d).getDay()]; };
  const SH = { A: 'Morning (A)', B: 'Afternoon (B)', C: 'Night (C)' };

  const CSS = `
.doc{font:12px/1.45 'Rubik',Arial,sans-serif;color:#1d2a30;background:#fff;max-width:900px;margin:0 auto;padding:28px 34px}
.doc .hd{display:flex;align-items:center;justify-content:space-between;gap:16px;border-bottom:3px solid #0E4B64;padding-bottom:12px}
.doc .hd img{height:34px}
.doc .hd .t{text-align:end}
.doc .hd h1{margin:0;font-size:19px;color:#0E4B64;line-height:1.15}
.doc .hd p{margin:2px 0 0;color:#5c6b72;font-size:11.5px}
.doc .meta{display:flex;flex-wrap:wrap;gap:6px 22px;margin:12px 0 4px;padding:8px 12px;background:#eef5f7;border-inline-start:4px solid #61B947}
.doc .meta b{color:#0E4B64}
.doc h2{font-size:13.5px;color:#fff;background:#0E4B64;margin:18px 0 0;padding:6px 10px}
.doc h3{font-size:12.5px;color:#0E4B64;margin:14px 0 4px;border-bottom:1px solid #61B947;padding-bottom:2px}
.doc table{width:100%;border-collapse:collapse;margin:0 0 6px}
.doc th{background:#dfeef2;color:#0E4B64;text-align:start;font-weight:600;padding:5px 7px;border:1px solid #b9c9cf;font-size:11.5px}
.doc td{padding:5px 7px;border:1px solid #c9d3d7;vertical-align:top}
.doc tr:nth-child(even) td{background:#f7fafb}
.doc table.lg td:nth-child(1){width:70px}.doc table.lg td:nth-child(2){width:80px}
.doc .box{border:1px solid #c9d3d7;border-top:0;padding:8px 10px;min-height:24px}
.doc .muted{color:#7b878c}
.doc .ok{color:#2f7d1f;font-weight:600}.doc .bad{color:#b3261e;font-weight:600}
.doc .sig{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin-top:26px}
.doc .sig div{border-top:1px solid #828282;padding-top:4px;color:#5c6b72;font-size:11px}
.doc .ft{margin-top:20px;padding-top:6px;border-top:1px solid #d5dde0;color:#828282;font-size:10px;display:flex;justify-content:space-between}
.doc .part{color:#fff;font-size:16px;font-weight:600;padding:9px 12px;margin:22px 0 0;display:flex;justify-content:space-between;align-items:baseline;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.doc .part small{font-weight:400;font-size:11px;opacity:.9}
.doc .p-lc{background:#1f5fa8}.doc .p-fic{background:#1f8a5b}.doc .p-rmp{background:#d9761e}.doc .p-bsm{background:#7a4cb3}
.doc .u-lc h2,.doc .u-lc h3{border-color:#1f5fa8}.doc .u-lc h2{background:#1f5fa8}.doc .u-lc h3{color:#1f5fa8}.doc .u-lc th{background:#e3edf8;color:#1f5fa8}
.doc .u-fic h2{background:#1f8a5b}.doc .u-fic h3{color:#1f8a5b;border-color:#1f8a5b}.doc .u-fic th{background:#e2f3ea;color:#16683f}
.doc .u-lc,.doc .u-fic{border-inline-start:4px solid;padding-inline-start:10px}.doc .u-lc{border-color:#1f5fa8}.doc .u-fic{border-color:#1f8a5b}
.doc .shh{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;background:#f1f4f6;padding:5px 8px;margin:12px 0 4px;font-weight:600}
.doc .shh span{font-weight:400;color:#5c6b72}
.doc .toc{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 0}.doc .toc span{color:#fff;border-radius:4px;padding:3px 9px;font-weight:600;font-size:11px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.doc th.c-lc{color:#1f5fa8}.doc th.c-fic{color:#16683f}
.doc .pbreak{break-before:page}
.doc .shh{border-inline-start:5px solid #1f5fa8;background:#eef3f9;font-size:13px;padding:7px 10px;margin:16px 0 6px}.doc .u-fic .shh{border-color:#1f8a5b;background:#edf7f1}
.doc .shh .chk{display:block;font-size:11px;margin-top:2px;color:#33434b;font-weight:400}
.doc .cols2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:18px;margin:0 0 6px}.doc .cols2>div{break-inside:avoid;page-break-inside:avoid;padding:3px 0;border-bottom:1px dotted #c9d3d7;display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:8px;row-gap:1px;align-items:baseline}.doc .cols2>div>b{min-width:0;overflow-wrap:anywhere}.doc .cols2 .cd{color:#5c6b72;font-size:11px;white-space:nowrap;text-align:end}.doc .cols2>div>span:last-child{grid-column:1/-1;padding-inline-start:10px;font-size:12.5px;line-height:1.35;overflow-wrap:anywhere;word-break:break-word}@media (max-width:640px){.doc .cols2{grid-template-columns:minmax(0,1fr)}}
.doc .lbl{font-size:11px;font-weight:600;color:#5c6b72;margin:8px 0 2px}
.doc .pos td{font-size:13px;font-weight:600;text-align:center}.doc .pos th{text-align:center}
.doc .chips{display:flex;flex-wrap:wrap;gap:4px;margin:2px 0 6px}.doc .chips span{border:1px solid #c9d3d7;border-radius:10px;padding:1px 8px;font-size:10.5px;color:#33434b}
.doc [dir=rtl]{font-family:'Tajawal','Rubik',Arial,sans-serif}
@media (max-width:640px){.doc{padding:12px 10px}.doc .hd{flex-direction:column;align-items:flex-start;gap:6px}.doc .hd .t{text-align:start}.doc .hd h1{font-size:17px}.doc table{font-size:12px}.doc th,.doc td{padding:4px 5px!important;overflow-wrap:break-word;hyphens:auto}.doc table:has(th:nth-child(5)){display:block;overflow-x:auto;-webkit-overflow-scrolling:touch}.doc table:has(th:nth-child(5)) th,.doc table:has(th:nth-child(5)) td{min-width:72px}.doc .pos td,.doc .pos th{min-width:0!important}.doc .shh{font-size:12.5px}.doc .chips span{font-size:11px}}
@media print{.doc{padding:0;max-width:none}.doc h2{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
@page{size:A4;margin:12mm}`;

  const head = (logo, title, sub) => `<div class="hd"><img src="${logo}" alt="SGS Saudi Ground Services Company"><div class="t"><h1>${e(title)}</h1><p>${e(sub)}</p></div></div>`;
  const foot = (ref, gen) => `<div class="tz" style="font-size:10.5px;color:#607d8b;margin:8px 0 0">Times: flight STD / ETD / STA and event times in UTC (Z). "Entered" times (✎ name · time) are Saudi local time (LT, UTC+3).</div><div class="ft"><span>${e(ref)}</span><span>Generated ${e(gen)} LT · LC &amp; FIC Shift System · JED</span></div>`;
  const TZH = { STD: 'STD (UTC)', ETD: 'ETD (UTC)', STA: 'STA (UTC)', At: 'At (LT)', When: 'When (LT)', Entered: 'Entered (LT)' };
  const tbl = (cols, rows, empty) => rows.length
    ? `<table><thead><tr>${cols.map(c => `<th>${e(TZH[c] || c)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c && c.__html ? c.__html : nl(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    : `<div class="box muted">${e(empty || 'Nil')}</div>`;
  const H = s => ({ __html: s });
  const txtTable = (cols, rows) => [cols.join(' | '), ...rows.map(r => r.map(c => (c && c.__text) || (c && c.__html ? '' : c) || '-').join(' | '))].join('\n');

  function wrap(title, body, logo) {
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(title)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Rubik:wght@400;500;600&family=Tajawal:wght@400;700&display=swap"><style>body{margin:0;background:#fff}${CSS}</style></head><body><div class="doc">${body}</div></body></html>`;
  }

  /* 1. LC daily shift report */
  function lcReport(c) {
    const shifts = ['A', 'B', 'C'].filter(s => c.lc.shifts[s]);
    let b = head(c.logo, 'Load Control Daily Shift Report', 'FAL Load Control (T.C.C) · Jeddah · ' + dayName(c.date) + ' ' + dmy(c.date));
    b += `<div class="meta"><span><b>Date</b> ${e(dmy(c.date))}</span><span><b>Flights in DFS</b> ${e(c.flightsTotal)}</span><span><b>Staff on duty</b> ${e(c.lc.onDuty)}</span><span><b>Roster deviations</b> ${e(c.lc.deviations.length)}</span><span><b>OT entries</b> ${e(c.ot.length)}</span></div>`;
    b += '<h2>Station delays</h2>' + tbl(['Flight', 'Code', 'Time', 'Reason', 'Delay informed by / notify'], c.lc.delays.map(d => [d.flt, d.code, d.time, d.reason, d.notify]), 'No delays recorded');
    let text = `LOAD CONTROL DAILY SHIFT REPORT - ${dmy(c.date)}\n\nDELAYS\n` + (c.lc.delays.length ? txtTable(['FLT', 'CODE', 'TIME', 'REASON'], c.lc.delays.map(d => [d.flt, d.code, d.time, d.reason])) : 'NIL') + '\n';
    for (const s of shifts) {
      const x = c.lc.shifts[s];
      b += `<h2>Shift events · ${e(x.code || SH[s])}</h2><div class="box"><b>Supervisor:</b> ${e(x.sup || '-')}<br>${nl(x.events || 'All ops normal')}</div>`;
      b += `<h3>Shift briefing</h3><div class="box" style="border-top:1px solid #c9d3d7">${nl(x.briefing || '-')}</div>`;
      b += '<h3>Staff allocation</h3>' + tbl(['Name', 'Shift code', 'Flight assignment / notes'], x.rows.map(r => [r.name, r.code, r.assign]));
      text += `\nSHIFT ${x.code || s} - SUP ${x.sup || '-'}\nEVENTS: ${x.events || 'ALL OPS NORMAL'}\nBRIEFING: ${x.briefing || '-'}\n` + x.rows.map(r => `${r.name} (${r.code}): ${r.assign}`).join('\n') + '\n';
    }
    b += '<h2>Roster deviations</h2>' + tbl(['Name', 'PRN', 'Shift', 'Status', 'Remarks'], c.lc.deviations.map(d => [d.name, d.prn, d.shift, d.status, d.remarks]), 'No deviations');
    b += '<h2>Vehicles, radios and equipment</h2>' + tbl(['Item', 'Status', 'Remarks'], c.lc.vehicles.map(v => [v.item, H(`<span class="${/ok/i.test(v.status) ? 'ok' : 'bad'}">${e(v.status)}</span>`), v.remarks]), 'Not updated');
    text += '\nROSTER DEVIATIONS\n' + (c.lc.deviations.map(d => `${d.name} - ${d.status}`).join('\n') || 'NIL');
    b += `<div class="sig"><div>Shift supervisor A</div><div>Shift supervisor B</div><div>Shift supervisor C</div></div>` + foot('LC-SR-' + dmy(c.date), c.generated);
    const sheets = [{ name: 'Delays', rows: [['Flight', 'Code', 'Time', 'Reason', 'Notify'], ...c.lc.delays.map(d => [d.flt, d.code, d.time, d.reason, d.notify])] }];
    for (const s of shifts) sheets.push({ name: 'Shift ' + s, rows: [['Name', 'Shift code', 'Assignment'], ...c.lc.shifts[s].rows.map(r => [r.name, r.code, r.assign])] });
    sheets.push({ name: 'Deviations', rows: [['Name', 'PRN', 'Shift', 'Status', 'Remarks'], ...c.lc.deviations.map(d => [d.name, d.prn, d.shift, d.status, d.remarks])] });
    return { title: 'LC Shift Report ' + dmy(c.date), file: 'LC_Shift_Report_' + dmy(c.date), body: b, text, sheets };
  }

  /* 2. LC staff allocation (one shift) with personal lines */
  function lcAllocation(c) {
    const a = c.alloc, FST = { CANX: 'CANCELLED', CGO: 'CARGO ONLY', XXLD: 'NOT HANDLED', DIV: 'DIVERTED', DONE: 'DONE BY PREVIOUS SHIFT' }, fOn = x => !x.status || x.status === 'DLY', dT = x => x.status === 'DLY' ? ' DLY' + (x.etd ? ' ETD ' + x.etd : '') : '';
    const ops = a.flights.filter(fOn), open = ops.filter(f => !f.staff), cx = a.flights.filter(f => !fOn(f));
    const cnum = x => (String(x).charCodeAt(0) * 1000) + (parseInt(String(x).slice(1)) || 0);
    const ppl = a.staff.slice().sort((x, y) => (y.sup - x.sup) || cnum(x.code) - cnum(y.code) || x.name.localeCompare(y.name));
    let b = `<div class="al-h"><img src="${c.logo}" alt="SGS"><div><div class="al-t">LC ALLOCATION · ${e(a.code || a.shift)}</div><div class="al-d">${e(dayName(c.date))} ${e(dmy(c.date))}</div></div></div>`;
    const ctc = a.contacts || [], ctT = null;
    b += ctc.length ? `<div class="al-w al-c"><b>Your contacts this shift</b>${ctc.map(k => `<span>${e(k.role)}: <b>${e(k.name)}</b>${k.mob ? ` · ${k.lbl ? e(k.lbl) + ' ' : ''}<a href="tel:${e(k.mob.replace(/[^+\d]/g, ''))}">☎ ${e(k.mob)}</a>` : ''}</span>`).join('')}</div>` : `<div class="al-w">LC sup <b>${e(a.sup || '-')}</b> · FIC sup <b>${e(a.ficSup || '-')}</b> · Duty manager <b>${e(a.dm || '-')}</b></div>`;
    b += (a.brief || []).length ? `<div class="al-b"><div class="bk">📣 Shift briefing · read before you start</div>${a.brief.map(x => `<div><b>${e(x.kind).toUpperCase()}</b> · ${e(x.msg)}</div>`).join('')}</div>` : '';
    const brG = s => { const m = new Map(); s.flightsDetail.filter(x => fOn(x) && (x.brief || []).length).forEach(x => x.brief.forEach(t => { const k = String(t); if (!m.has(k)) m.set(k, []); m.get(k).push(x.flt); })); return [...m].map(([t, f]) => ({ t, f })); };
    const brL = s => [...brG(s).map(x => `<div class="bf"><span class="bk">📣 Briefing · ${e(x.f.join(' · '))}</span>${e(x.t)}</div>`), ...(s.area || []).map(x => `<div class="bf ar">📍 <b>In your area${x.loc ? ' (' + e(x.loc) + ')' : ''}</b>: ${e(x.msg)}</div>`)].join('');
    b += `<table class="al"><tbody>${ppl.map(s => { const fl = s.flightsDetail.filter(fOn); return `<tr><td class="nm">${e(s.name)}<span>${e(s.code)}</span></td><td>${s.duty ? `<div class="dt">${e(s.duty)}</div>` : ''}${fl.map(x => `<span class="f${x.type === 'UMRAH' ? ' u' : ''}"><i>${e(x.std)}</i> ${e(x.flt)}${e(dT(x))}${x.role ? ` <em>${e(x.role)}</em>` : ''}</span>`).join('')}${!fl.length && !s.duty ? '<span class="no">No flights yet</span>' : ''}${brL(s)}</td></tr>`; }).join('')}</tbody></table>`;
    b += `<div class="al-n">Times are STD UTC · <span class="f u" style="padding:0 6px">green</span> = Umrah · H/O hand over · T/O take over · PRE prepare only · OJT trainee${cx.length ? `<br>Not operating: ${cx.map(f => `${e(f.flt)} ${FST[f.status]}`).join(' · ')}` : ''}${open.length ? `<br><b class="bad">Not allocated yet: ${open.map(f => `${/^TASK/.test(f.key || '') || (+f.std === 0 && !/^\d/.test(String(f.flt).slice(2))) ? '' : e(f.std) + ' '}${e(f.flt)}`).join(' · ')}</b>` : ''}</div>`;
    b = `<style>.doc .al-c{display:flex;flex-wrap:wrap;gap:4px 16px;align-items:baseline}.doc .al-c>b:first-child{flex-basis:100%}.doc{font-size:15px}.doc .al-h{display:flex;align-items:center;gap:14px;border-bottom:4px solid #0E4B64;padding-bottom:8px}.doc .al-h img{height:30px}.doc .al-t{font:700 26px/1.1 Rubik,Arial;color:#0E4B64}.doc .al-d{font-size:16px;color:#3d4b52;font-weight:500}.doc .al-w{margin:10px 0 12px;font-size:15px;line-height:1.6;color:#26343b}.doc table.al td{border:0;border-bottom:1px solid #dfe6e9;padding:7px 8px;vertical-align:middle}.doc table.al tr:nth-child(even) td{background:#f4f8f9}.doc table.al td.nm{width:150px;font:700 17px/1.2 Rubik,Arial;color:#0E4B64;white-space:nowrap}.doc table.al td.nm span{display:block;font:500 13px Rubik,Arial;color:#4d5c63}.doc .f{display:inline-block;margin:2px 6px 2px 0;padding:3px 9px;border-radius:6px;background:#e6eef1;font:600 16px/1.3 Rubik,Arial;color:#10242c;white-space:nowrap}.doc .f i{font-style:normal;font-weight:600;color:#33434b;font-size:14px}.doc .f.u{background:#dff1d4}.doc .f em{font-style:normal;font-size:12.5px;background:#ffcf7a;color:#5a3700;border-radius:4px;padding:0 4px;margin-left:2px}.doc .dt{font:700 13px Rubik,Arial;color:#2f7d1f;text-transform:uppercase;margin-bottom:2px}.doc .no{color:#7b878c;font-size:14px}.doc .al-b{margin:0 0 12px;padding:10px 14px;border-radius:8px;background:#fff1c7;border:2px solid #e0a100;color:#2b2000;font-size:16px;line-height:1.5}.doc .al-b>div+div{margin-top:4px}.doc .bk{display:block;font:700 13px/1.3 Rubik,Arial;text-transform:uppercase;letter-spacing:.3px;color:#8a5a00;margin-bottom:3px}.doc .bf{margin-top:6px;font-size:15.5px;line-height:1.5;font-weight:500;color:#2b2000;background:#fff3cf;border-left:5px solid #e0a100;padding:6px 10px;border-radius:4px}.doc .bf.ar{color:#0b3a4e;background:#eaf3f7;border-left-color:#0E4B64}.doc .al-n{margin-top:12px;font-size:14px;color:#4d5c63;line-height:1.6}</style>` + `<style>@media (max-width:640px){.doc .al-h{flex-wrap:wrap}.doc .al-t{font-size:22px}.doc table.al td.nm{width:96px;white-space:normal;font-size:16px}.doc table.al td{padding:7px 5px}.doc .f{font-size:15.5px}}</style>` + b;
    const brT = s => [...brG(s).map(x => `\n📣 *BRIEFING ${x.f.join(' · ')}*: ${x.t}`), ...(s.area || []).map(x => `\n📍 *IN YOUR AREA${x.loc ? ' (' + x.loc + ')' : ''}*: ${x.msg}`)].join('');
    let text = `LC ALLOCATION ${a.code || a.shift} · ${dayName(c.date)} ${dmy(c.date)}\n${(a.contacts || []).length ? 'CONTACTS: ' + a.contacts.map(k => `${k.role} ${k.name}${k.mob ? ' · ' + (k.lbl ? k.lbl + ' ' : '') + k.mob : ''}`).join(' | ') : `LC SUP ${a.sup || '-'} | FIC SUP ${a.ficSup || '-'} | DUTY MANAGER ${a.dm || '-'}`}\n(STD UTC)\n${(a.brief || []).map(x => `📣 *${x.kind.toUpperCase()}*: ${x.msg}\n`).join('')}\n` + ppl.map(s => { const fl = s.flightsDetail.filter(fOn); return `*${s.name}* (${s.code})${s.duty ? ' ' + s.duty.toUpperCase() : ''}\n${fl.map(x => `${x.std} ${x.flt}${dT(x)}${x.role ? ' ' + x.role : ''}`).join(' · ') || 'No flights'}${brT(s)}`; }).join('\n\n') + (cx.length ? `\n\nNOT OPERATING: ${cx.map(f => f.flt + ' ' + FST[f.status]).join(', ')}` : '');
    const personal = a.staff.map(s => { const fl = s.flightsDetail.filter(fOn); return { id: s.id, name: s.name, email: s.email || '', mobile: s.mobile || '', flights: fl.map(x => `${x.std} ${x.flt}${dT(x)}${x.role ? ' ' + x.role : ''}`).join(', ') || (s.duty || '-'), subject: `Your LC allocation ${dmy(c.date)} shift ${s.code}`, body: `Dear ${s.full || s.name},\n\nYour allocation for ${dayName(c.date)} ${dmy(c.date)}, shift ${s.code}:\n\n${fl.map(x => `${x.std}Z (${x.lt} LT)  ${x.flt}${x.type === 'UMRAH' ? ' UMRAH' : ''}${x.role ? '  ' + x.role : ''}`).join('\n') || '(no flights)'}${s.duty ? `\n\nDuty: ${s.duty}` : ''}${(a.brief || []).length || brT(s) ? `\n\n*** BRIEFING · PLEASE READ ***${(a.brief || []).map(x => `\n📣 ${x.kind.toUpperCase()}: ${x.msg}`).join('')}${brT(s).replace(/\*/g, '')}` : ''}\n\nYOUR CONTACTS THIS SHIFT\n${(a.contacts || []).map(k => `${k.role}: ${k.name}${k.mob ? '  (' + (k.lbl ? k.lbl + ' ' : '') + k.mob + ')' : ''}`).join('\n') || 'LC supervisor: ' + (a.sup || '-')}\n` }; });
    const sheets = [
      { name: 'By time', rows: [['STD (UTC)', 'LT', 'Flight', 'Type', 'Dest', 'Status', 'Load controller'], ...a.flights.map(f => [f.std, f.lt, f.flt, f.type === 'UMRAH' ? 'UMRAH' : 'SKD', f.dest || '', f.status === 'DLY' ? 'DELAYED' + (f.etd ? ' ETD ' + f.etd : '') : f.status ? FST[f.status] : '', f.staff || (f.status ? '' : 'NOT ALLOCATED')])] },
      { name: 'By staff', rows: [['Staff', 'Shift code', 'Duty', 'Flights (STD UTC)', 'Count', 'Briefing', 'Email'], ...a.staff.map(s => { const fl = s.flightsDetail.filter(fOn); return [s.name, s.code, s.duty || '', fl.map(x => `${x.std} ${x.flt}${dT(x)}${x.role ? ' (' + x.role + ')' : ''}`).join('\n'), fl.length, [...brG(s).map(x => x.f.join(' · ') + ': ' + x.t), ...(s.area || []).map(x => 'In your area: ' + x.msg)].join('\n'), s.email || '']; })] }];
    return { title: `LC Allocation ${dmy(c.date)} ${a.code || a.shift}`, file: `LC_Allocation_${dmy(c.date)}_${a.code || a.shift}`, body: b, text, sheets, personal };
  }

  /* 3. FIC OAL shift report (Arabic headings, as today) */
  function ficReport(c) {
    const f = c.fic, AR = { A: 'أحداث نوبة الصباح', B: 'أحداث نوبة العصر', C: 'أحداث نوبة الليل' };
    let b = head(c.logo, 'FIC OAL Shift Report', 'Flight Information Center · Foreign Airlines · Jeddah');
    b += `<table><tr><th dir="rtl">اليوم</th><td>${e(dayName(c.date))}</td><th dir="rtl">التاريخ</th><td>${e(c.date.split('-').reverse().join('/'))}</td></tr></table>`;
    let text = `FIC OAL SHIFT REPORT ${dmy(c.date)}\n`;
    for (const s of ['A', 'B', 'C']) {
      const x = f.shifts[s] || {};
      b += `<h2 dir="rtl" style="text-align:right">${AR[s]} · ${e(SH[s])}</h2><div class="box"><div dir="rtl">تم الإستلام من المشرف / ${e(x.handover || '-')}</div>${nl(x.events || 'لا يوجد أحداث / No events')}</div><h3>Shift briefing</h3><div class="box" style="border-top:1px solid #c9d3d7">${nl(x.briefing || '-')}</div>`;
      const sup = ((c.shifts || []).find(y => y.sh === s) || {}).support || [];
      if (sup.length) b += `<h3>Added staff · موظفون مضافون</h3><div class="box">${sup.map(l => `<div>${e(l)}</div>`).join('')}</div>`;
      text += `\n${SH[s]} - received from ${x.handover || '-'}\n${x.events || 'NO EVENTS'}\nBRIEFING: ${x.briefing || '-'}\n`;
      if (sup.length) text += `ADDED STAFF: ${sup.join(' | ')}\n`;
    }
    b += '<h2 dir="rtl" style="text-align:right">تأخيرات المحطة · Station delays</h2>' + tbl(['رقم الرحلة Flight', 'مدة التأخير Duration', 'كود Code', 'سبب التأخير Reason', 'TRC PRN', 'TC1'], f.delays.map(d => [d.flt, d.dur, d.code, d.reason, d.prn, d.tc1]), 'No station delays');
    b += '<h2>Aircraft reposition</h2>' + tbl(['A/C registration', 'From', 'To', 'Taxi / tow'], f.repos.map(r => [r.reg, r.from, r.to, r.taxi]), 'No repositions');
    b += `<div class="sig"><div>Morning supervisor</div><div>Afternoon supervisor</div><div>Night supervisor</div></div>` + foot('FIC-SR-' + dmy(c.date), c.generated);
    text += '\nDELAYS\n' + (f.delays.map(d => `${d.flt} ${d.dur} DL${d.code} ${d.reason}`).join('\n') || 'NIL');
    const sheets = [{ name: 'Delays', rows: [['Flight', 'Duration', 'Code', 'Reason', 'TRC PRN', 'TC1'], ...f.delays.map(d => [d.flt, d.dur, d.code, d.reason, d.prn, d.tc1])] }, { name: 'Repositions', rows: [['Reg', 'From', 'To', 'Taxi'], ...f.repos.map(r => [r.reg, r.from, r.to, r.taxi])] }];
    return { title: 'FIC OAL Shift Report ' + dmy(c.date), file: 'FIC_OAL_Shift_Report_' + dmy(c.date), body: b, text, sheets };
  }


  /* 0. Unified LC + FIC shift report (each function feeds its own part) */
  /* Daily report layout A (27DEC): shared page 1, then one coloured part per department (LC, FIC; Ramp and Basement later) */
  function partsBody(c, k) {
    const { st, amdH, yes, hov, dev } = k, U = [['lc', 'LC', 'Load Control', 'p-lc'], ['fic', 'FIC', 'FIC OAL', 'p-fic']];
    let b = head(c.logo, 'Daily Shift Report', 'FAL Load Control (T.C.C) and FIC OAL · Jeddah · ' + dayName(c.date) + ' ' + dmy(c.date));
    const ev = c.shifts.reduce((n, x) => n + x.lc.events.length + x.fic.events.length, 0), devN = c.shifts.reduce((n, x) => n + x.lc.equip.filter(dev).length + x.fic.equip.filter(dev).length, 0);
    b += `<div class="meta"><span><b>Flights in DFS</b> ${e(c.flightsTotal)}</span><span><b>Delays</b> ${c.delays.length}</span><span><b>Shift events</b> ${ev}</span><span><b>LC audits</b> ${(c.audits || []).length}</span><span><b>Device issues</b> ${devN}</span><span><b>Repositions</b> ${(c.repos || []).length}</span><span><b>Overtime</b> ${c.ot.length}</span><span><b>Attendance issues</b> ${c.att.length}</span></div>`;
    const ho = p => hov(p) ? '<span class="ok">✓</span>' : '<span class="bad">✗</span>';
    b += '<h2>Day at a glance · all departments</h2><table><thead><tr><th>Shift</th><th class="c-lc">Load Control supervisor</th><th class="c-fic">FIC supervisor</th><th>TRC duty manager</th><th>Delays</th><th>Handed over</th></tr></thead><tbody>' +
      c.shifts.map(x => `<tr><td><b>${e(x.name)}</b> ${e(x.code)}</td><td>${e(x.lcSup || '-')}</td><td>${e(x.ficSup || '-')}</td><td>${e(x.dm.join(' / ') || '-')}</td><td>${c.delays.filter(d => d.shift === x.sh).length}</td><td>LC ${ho(x.lc)} · FIC ${ho(x.fic)}</td></tr>`).join('') + '</tbody></table>';
    const dRows = c.delays.map(d => { const l = d.lc, f = d.fic; return [H(`<b>${e(d.flt)}</b>`), d.shift || '-',
      l ? H(`<b>${e(l.code)}</b> · ${e(l.time)} · ${e(l.reason)}<div class="muted">Airline: ${e(l.given || '-')} · SGS confirmed: ${e(l.conf || '-')} · MVT ${l.mvt ? '<span class="ok">sent</span>' : '<span class="bad">not ticked</span>'}</div><div class="muted">✎ ${e(st(l))}</div>${amdH(l, 'lc')}`) : H('<span class="muted">waiting for LC</span>'),
      f ? H(`<b>${e(f.code)}</b> · ${e(f.time)} · ${nl(f.text)}<div>${f.chg ? '<span class="bad">SGS chargeable' + ((f.chgC || []).length ? ' (code ' + e(f.chgC.join(', ')) + ')' : '') + '</span>' : '<span class="muted">not SGS chargeable</span>'}${f.atd ? ' · ATD ' + e(f.atd) + 'z' : ''}</div><div class="muted">✎ ${e(st(f))}</div>${amdH(f, 'fic')}`) : H('<span class="muted">waiting for FIC</span>')]; });
    b += '<h2>Delays · one record per flight</h2>' + (dRows.length ? `<table><thead><tr><th>Flight</th><th>Shift</th><th class="c-lc">Load Control part</th><th class="c-fic">FIC part (final in FIDS)</th></tr></thead><tbody>${dRows.map(r => `<tr>${r.map(x => `<td>${x && x.__html ? x.__html : nl(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<div class="box muted">No delays recorded</div>');
    if ((c.standing || []).length) b += `<div class="box" style="border-top:1px solid #c9d3d7;margin-top:8px"><b>📌 Standing items (still open)</b>${c.standing.map(l => `<div>${e(l)}</div>`).join('')}</div>`;
    const cnt = (k, f) => ({ ev: c.shifts.reduce((n, x) => n + x[k].events.length, 0), dev: c.shifts.reduce((n, x) => n + x[k].equip.filter(dev).length, 0), ho: c.shifts.filter(x => hov(x[k])).length, att: c.att.filter(a => a.func === f).length, ot: c.ot.filter(o => o.func === f).length });
    const lcN = cnt('lc', 'LC'), fiN = cnt('fic', 'FIC');
    b += `<h2>By department</h2><table><thead><tr><th>Department</th><th>Shifts handed over</th><th>Events</th><th>Device issues</th><th>Delay parts missing</th><th>Attendance issues</th><th>Overtime</th><th>Other</th></tr></thead><tbody>
      <tr><td><b style="color:#1f5fa8">Load Control</b></td><td>${lcN.ho} of 3</td><td>${lcN.ev}</td><td>${lcN.dev}</td><td>${c.delays.filter(d => !d.lc).length}</td><td>${lcN.att}</td><td>${lcN.ot}</td><td>${(c.audits || []).length} audit(s)</td></tr>
      <tr><td><b style="color:#1f8a5b">FIC OAL</b></td><td>${fiN.ho} of 3</td><td>${fiN.ev}</td><td>${fiN.dev}</td><td>${c.delays.filter(d => !d.fic).length}</td><td>${fiN.att}</td><td>${fiN.ot}</td><td>${(c.repos || []).filter(r => r.kind !== 'standing').length} reposition(s)</td></tr></tbody></table>`;
    b += `<div class="toc">${U.map((u, i) => `<span class="${u[3]}">Part ${i + 1} · ${e(u[2])}</span>`).join('')}</div>`;
    const logRows = p => { const r = [];
      if (!p.events.length) r.push(['Events', 'All ops normal']);
      p.events.forEach(v => r.push(['Event', H(`${nl(v.t)}<div class="muted">✎ ${e(v.by || '-')}${v.at ? ' · ' + e(v.at) : ''}</div>`)]));
      p.equip.filter(dev).forEach(q => r.push(['Device', H(`<b>${e(q.item)}</b> · <span class="${q.status === 'OK' ? '' : 'bad'}">${e(q.status)}</span>${q.remarks ? ' · ' + e(q.remarks) : ''}`)]));
      if (p.notes) r.push(['Handover', H(nl(p.notes))]); if (p.pending) r.push(['Pending', H(nl(p.pending))]); return r; };
    const shh = (x, sup, p) => `<div class="shh">${e(x.name)} · ${e(x.code)}<span>Supervisor: <b>${e(sup || '-')}</b> · TRC DM: ${e(x.dm.join(' / ') || '-')}</span>${p ? `<span class="chk">${yes(p.takeover, 'Taken over')} &nbsp; ${yes(p.equipChk, 'Devices checked')} &nbsp; ${yes(hov(p), 'Handed over')}</span>` : ''}</div>`;
    const active = p => p.takeover || p.equipChk || hov(p) || p.events.length || p.notes || p.pending;
    const people = (f) => [tbl(['Shift', 'Name (PRN)', 'Duty', 'Status', 'Remarks', 'Entered by'], c.att.filter(a => a.func === f).map(a => [a.shift || '-', `${a.name} (${a.prn})`, a.duty, a.status, a.remarks, a.by]), 'No attendance issues'),
      tbl(['Shift', 'Name (PRN)', 'From–To', 'Flight // reason', 'Entered by · status'], c.ot.filter(o => o.func === f).map(o => [o.shift || '-', `${o.name} (${o.prn})`, `${o.from}–${o.to}`, `${o.flight || ''}${o.flight ? ' // ' : ''}${o.reason}`, `${o.sup} · ${o.status}`]), 'No overtime recorded')];
    const eqEnd = fn => { const q = c.equipEnd.find(z => z.func === fn); if (!q) return '<h3>Devices and vehicles · end of day</h3><div class="box muted">No list kept yet</div>';
      const bad = q.items.filter(i => i.status !== 'OK' || (i.remarks || '').trim()), ok = q.items.filter(i => !bad.includes(i));
      return `<h3>Devices and vehicles · end of day <span class="muted">(last checked ${q.chk ? e(st(q.chk)) : 'not confirmed'}, shift ${e(q.sh)})</span></h3>` + (bad.length ? tbl(['Item', 'Status', 'Remarks'], bad.map(i => [i.item, H(`<span class="${i.status === 'OK' ? 'ok' : 'bad'}">${e(i.status)}</span>`), i.remarks || ''])) : '<div class="ok" style="margin:2px 0">No device issues</div>') +
        (ok.length ? `<div class="lbl">${ok.length} item${ok.length === 1 ? '' : 's'} OK</div><div class="chips">${ok.map(i => `<span>${e(i.item)}</span>`).join('')}</div>` : ''); };
    /* Part 1 · LC */
    b += `<div class="pbreak"></div><div class="part p-lc">Part 1 · Load Control <small>FAL Load Control (T.C.C)</small></div><div class="u-lc">`;
    for (const x of c.shifts) {
      b += shh(x, x.lcSup, x.lc);
      if (!active(x.lc) && !x.rows.length) { b += '<div class="box muted" style="border-top:1px solid #c9d3d7">Nothing entered for this shift</div>'; continue; }
      if ((x.supportLC || []).length) b += `<div class="muted">Added staff: ${x.supportLC.map(e).join(' · ')}</div>`;
      b += '<div class="lbl">Shift log</div>' + tbl(['Type', 'Entry'], logRows(x.lc)).replace('<table>', '<table class="lg">');
      const au = (c.audits || []).filter(a => a.shift === x.sh);
      if (au.length) b += tbl(['Shift audit', 'Staff', 'Flight', 'Findings'], au.map(a => ['Audit', `${a.name} (${a.prn || ''})`, a.flight, H(`${Object.values(a.items || {}).filter(i => i.r === 'Finding').length ? '<span class="bad">' + Object.values(a.items || {}).filter(i => i.r === 'Finding').length + ' finding(s)</span>' : '<span class="ok">none</span>'} · by ${e(a.sup)}`)]));
      if (x.rows.length) b += `<div class="lbl">Staff allocation (${x.rows.length})</div><div class="cols2">${x.rows.map(r => `<div><b>${e(r.name)}</b><span class="cd">${e(r.code)}</span><span>${r.assign && r.assign !== '****' ? e(r.assign) : '<span class="muted">no flight</span>'}</span></div>`).join('')}</div>`;
    }
    b += eqEnd('Load Control') + '<h3>Attendance</h3>' + people('LC')[0] + '<h3>Overtime</h3>' + people('LC')[1] + '</div>';
    /* Part 2 · FIC */
    b += `<div class="pbreak"></div><div class="part p-fic">Part 2 · FIC OAL <small>Flight Information Control</small></div><div class="u-fic">`;
    const POS = ['SITA', 'RADIO', 'FLYNAS', 'O.C.C'];
    for (const x of c.shifts) {
      b += shh(x, x.ficSup, x.fic);
      const fr = x.ficRows || [], hasPos = Object.keys(x.pos || {}).length;
      if (!active(x.fic) && !fr.length && !hasPos) { b += '<div class="box muted" style="border-top:1px solid #c9d3d7">Nothing entered for this shift</div>'; continue; }
      b += '<div class="lbl">FIC positions</div>' + `<table class="pos"><thead><tr>${[...POS, ...Object.keys(x.pos || {}).filter(p => !POS.includes(p))].map(p => `<th>${e(p)}</th>`).join('')}</tr></thead><tbody><tr>${[...POS, ...Object.keys(x.pos || {}).filter(p => !POS.includes(p))].map(p => `<td>${(x.pos[p] || []).length ? x.pos[p].map(e).join('<br>') : '<span class="muted">-</span>'}</td>`).join('')}</tr></tbody></table>`;
      const noPos = fr.filter(r => !r.pos && !r.att), attX = fr.filter(r => r.att);
      if (fr.length) b += `<div class="lbl">Team on shift (${fr.length})</div><div class="chips">${fr.filter(r => r.pos && !r.att).map(r => `<span>${e(r.name)} · ${e(r.pos)}</span>`).join('')}${noPos.map(r => `<span>${e(r.name)} · <i>no position</i></span>`).join('')}${attX.map(r => `<span class="bad">${e(r.name)} · ${e(r.att)}</span>`).join('')}</div>`;
      if ((x.support || []).length) b += `<div class="muted">Added staff: ${x.support.map(e).join(' · ')}</div>`;
      b += '<div class="lbl">Shift log</div>' + tbl(['Type', 'Entry'], logRows(x.fic)).replace('<table>', '<table class="lg">');
      const rp = (c.repos || []).filter(r => r.shift === x.sh && r.kind !== 'standing');
      if (rp.length) b += '<div class="lbl">Aircraft repositions</div>' + tbl(['Time (UTC)', 'Flight / aircraft', 'Old parking', 'New parking', 'Tow / taxi', 'Info from'], rp.map(r => [r.time || '-', [r.flt, r.reg].filter(Boolean).join(' · ') || '-', r.from, H(`<b>${e(r.to)}</b>`), r.how || '', r.inf || '']));
    }
    b += eqEnd('FIC') + '<h3>Attendance</h3>' + people('FIC')[0] + '<h3>Overtime</h3>' + people('FIC')[1] + '</div>';
    b += `<div class="sig"><div>LC supervisor</div><div>FIC supervisor</div><div>TRC duty manager</div></div>` + foot('DSR-' + dmy(c.date), c.generated);
    return b;
  }
  function shiftReport(c) {
    const st = o => o ? `${o.by || '-'}${o.at ? ' · ' + o.at : ''}` : '';
    const amdS = (x, k) => `${x.code || '-'} ${x.time || '-'} ${(k === 'lc' ? x.reason : x.text) || ''}`.trim();
    const amdH = (x, k) => { if (!x || !x.amd || !(x.hist || []).length) return ''; return `<div class="muted"><span class="bad">${x.amd.fix ? 'Corrected' : 'Amended'}${x.hist.length > 1 ? ' ×' + x.hist.length : ''}</span>${x.amd.inf ? ' · informed by <b>' + e(x.amd.inf) + '</b>' : ''}${x.amd.note ? ' · ' + e(x.amd.note) : ''}</div>` + x.hist.map((v, i) => `<div class="muted">Earlier ${i + 1}: ${e(amdS(v, k))} · ✎ ${e(st(v))}</div>`).join(''); };
    const amdT = (x, k) => (x && x.amd && (x.hist || []).length) ? ` | ${x.amd.fix ? 'CORRECTED' : 'AMENDED'}${x.amd.inf ? ' info from ' + x.amd.inf : ''}${x.amd.note ? ' (' + x.amd.note + ')' : ''}; earlier: ${x.hist.map(v => amdS(v, k)).join(' / ')}` : '';
    const yes = (o, lbl) => o ? `<span class="ok">✓</span> ${e(lbl)} <span class="muted">(${e(o.by || '-')})</span>` : `<span class="bad">✗</span> <span class="muted">${e(lbl)}</span>`;
    const hov = p => p.handover && p.handover.done ? p.handover : null;
    const dev = q => q.status !== 'OK' || (q.remarks || '').trim();
    let b = head(c.logo, 'LC & FIC Daily Shift Report', 'FAL Load Control (T.C.C) and FIC OAL · Jeddah · ' + dayName(c.date) + ' ' + dmy(c.date));
    const shown = c.shifts.filter(x => x.has);
    const ev = c.shifts.reduce((n, x) => n + x.lc.events.length + x.fic.events.length, 0);
    const devN = c.shifts.reduce((n, x) => n + x.lc.equip.filter(dev).length + x.fic.equip.filter(dev).length, 0);
    b += `<div class="meta"><span><b>Flights in DFS</b> ${e(c.flightsTotal)}</span><span><b>Delays</b> ${c.delays.length}</span><span><b>Shift events</b> ${ev}</span><span><b>Device issues</b> ${devN}</span><span><b>Overtime</b> ${c.ot.length}</span><span><b>Attendance issues</b> ${c.att.length}</span></div>`;
    let text = `LC & FIC DAILY SHIFT REPORT - ${dmy(c.date)}\n`;
    // 1. day at a glance
    b += '<h2>1 · Day at a glance</h2>' + tbl(['Shift', 'LC supervisor', 'FIC supervisor', 'TRC duty manager', 'Events', 'Delays', 'Handed over'],
      c.shifts.map(x => [x.name + ' ' + x.code, x.lcSup || '-', x.ficSup || '-', x.dm.join(' / ') || '-', String(x.lc.events.length + x.fic.events.length), String(c.delays.filter(d => d.shift === x.sh).length),
        H(`LC ${hov(x.lc) ? '<span class="ok">✓</span>' : '<span class="bad">✗</span>'} · FIC ${hov(x.fic) ? '<span class="ok">✓</span>' : '<span class="bad">✗</span>'}`)]));
    text += '\nSHIFTS\n' + c.shifts.map(x => `${x.name} (${x.code}): LC ${x.lcSup || '-'} | FIC ${x.ficSup || '-'} | TRC DM ${x.dm.join(' / ') || '-'}`).join('\n') + '\n';
    // 2. delays
    const dRows = c.delays.map(d => { const l = d.lc, f = d.fic; return [H(`<b>${e(d.flt)}</b>`), d.shift || '-',
      l ? H(`<b>${e(l.code)}</b> · ${e(l.time)} · ${e(l.reason)}<div class="muted">Airline: ${e(l.given || '-')} · SGS confirmed: ${e(l.conf || '-')} · MVT ${l.mvt ? '<span class="ok">sent</span>' : '<span class="bad">not ticked</span>'}</div><div class="muted">✎ ${e(st(l))}</div>${amdH(l, 'lc')}`) : H('<span class="muted">waiting for LC</span>'),
      f ? H(`<b>${e(f.code)}</b> · ${e(f.time)} · ${nl(f.text)}<div>${f.chg ? '<span class="bad">SGS chargeable</span>' : '<span class="muted">not SGS chargeable</span>'}</div><div class="muted">✎ ${e(st(f))}</div>${amdH(f, 'fic')}`) : H('<span class="muted">waiting for FIC</span>')]; });
    b += '<h2>2 · Delays</h2>' + tbl(['Flight', 'Shift', 'Load Control part', 'FIC part (final in FIDS)'], dRows, 'No delays recorded');
    text += '\nDELAYS\n' + (c.delays.length ? c.delays.map(d => `${d.flt} (${d.shift || '-'})\n  LC: ${d.lc ? `${d.lc.code} ${d.lc.time} ${d.lc.reason} | airline ${d.lc.given || '-'} | SGS ${d.lc.conf || '-'} | MVT ${d.lc.mvt ? 'sent' : 'NOT ticked'} [${d.lc.by}]${amdT(d.lc, 'lc')}` : 'pending'}\n  FIC: ${d.fic ? `${d.fic.code} ${d.fic.time} ${d.fic.text} | ${d.fic.chg ? 'SGS chargeable' : 'not SGS chargeable'} [${d.fic.by}]${amdT(d.fic, 'fic')}` : 'pending'}`).join('\n') : 'NIL') + '\n';
    // 3. aircraft repositions (FIC)
    const rp = c.repos || [];
    b += '<h2>3 · Aircraft repositions (FIC)</h2>' + tbl(['Shift', 'Time (UTC)', 'Flight / aircraft', 'Old parking', 'New parking', 'Tow / taxi', 'Information received from', 'Entered by'], rp.map(r => [r.shift || '-', r.time || '-', [r.flt, r.reg].filter(Boolean).join(' · ') || '-', r.from, H(`<b>${e(r.to)}</b>`), r.how || '', H(`${e(r.inf || '-')}${r.note ? `<div class="muted">${nl(r.note)}</div>` : ''}`), st(r) + (r.edBy ? ` · edited by ${r.edBy}` : '')]), 'No repositions');
    text += '\nAIRCRAFT REPOSITIONS\n' + (rp.map(r => `${r.shift || '-'} ${r.time || ''} ${[r.flt, r.reg].filter(Boolean).join(' ')} ${r.from} > ${r.to} (${r.how || ''}) info from ${r.inf || '-'}${r.note ? ' - ' + r.note : ''} [${r.by || '-'}]`).join('\n') || 'NIL') + '\n';
    // 3. per-shift log
    const evSh = [['Shift', 'Function', 'Type', 'Entry', 'Entered by', 'Time']], alSh = [['Shift', 'Name', 'Code', 'Assignment']];
    b += '<h2>4 · Shift logs</h2>';
    if ((c.standing || []).length) b += `<div class="box"><b>📌 Standing items (still open)</b>${c.standing.map(l => `<div>${e(l)}</div>`).join('')}</div>`;
    if (!shown.length) b += '<div class="box muted">Nothing entered yet</div>';
    for (const x of shown) {
      const posTxt = ['SITA', 'RADIO', 'FLYNAS', 'O.C.C'].filter(p => (x.pos[p] || []).length).map(p => `${p}: ${x.pos[p].join(' / ')}`).join(' · ');
      b += `<h3>${e(x.name)} · ${e(x.code)}</h3><div class="muted" style="margin:-2px 0 6px">LC ${e(x.lcSup || '-')} · FIC ${e(x.ficSup || '-')} · TRC DM ${e(x.dm.join(' / ') || '-')}${posTxt ? ' · ' + e(posTxt) : ''}</div>`;
      if ((x.support || []).length) b += `<div class="box"><b>Added staff (FIC)</b>${x.support.map(l => `<div>${e(l)}</div>`).join('')}</div>`;
      if ((x.supportLC || []).length) b += `<div class="box"><b>Added staff (LC)</b>${x.supportLC.map(l => `<div>${e(l)}</div>`).join('')}</div>`;
      const rows = [];
      for (const [k, lbl] of [['lc', 'LC'], ['fic', 'FIC']]) {
        const p = x[k];
        const active = p.takeover || p.equipChk || hov(p) || p.events.length || p.notes || p.pending;
        if (!active) { rows.push([lbl, '-', H('<span class="muted">Nothing entered for this shift</span>')]); text += `${x.name.toUpperCase()} ${lbl}: nothing entered\n`; continue; }
        rows.push([lbl, 'Checks', H(`${yes(p.takeover, 'Taken over')} &nbsp;·&nbsp; ${yes(p.equipChk, 'Devices checked')} &nbsp;·&nbsp; ${yes(hov(p), 'Handed over')}`)]);
        if (!p.events.length) rows.push([lbl, 'Events', 'All ops normal']);
        p.events.forEach(v => { rows.push([lbl, 'Event', H(`${nl(v.t)}<div class="muted">✎ ${e(v.by || '-')}${v.at ? ' · ' + e(v.at) : ''}</div>`)]); evSh.push([x.sh, lbl, 'Event', v.t, v.by || '', v.at || '']); });
        p.equip.filter(dev).forEach(q => { const who = p.equipChk ? p.equipChk.by : (hov(p) || {}).by; rows.push([lbl, 'Device', H(`<b>${e(q.item)}</b> · <span class="${q.status === 'OK' ? '' : 'bad'}">${e(q.status)}</span>${q.remarks ? ' · ' + e(q.remarks) : ''}<div class="muted">✎ ${e(who || '-')}</div>`)]); evSh.push([x.sh, lbl, 'Device', `${q.item}: ${q.status}${q.remarks ? ' - ' + q.remarks : ''}`, who || '', '']); });
        const hb = (hov(p) || {}).by || '';
        if (p.notes) { rows.push([lbl, 'Handover', H(`${nl(p.notes)}<div class="muted">✎ ${e(hb || '-')}</div>`)]); evSh.push([x.sh, lbl, 'Handover note', p.notes, hb, '']); }
        if (p.pending) { rows.push([lbl, 'Pending', H(`${nl(p.pending)}<div class="muted">✎ ${e(hb || '-')}</div>`)]); evSh.push([x.sh, lbl, 'Pending', p.pending, hb, '']); }
        text += `${x.name.toUpperCase()} ${lbl}: ` + (p.events.length ? p.events.map(v => `\n- ${v.t} [${v.by || '-'}]`).join('') : 'ALL OPS NORMAL') + (p.equip.filter(dev).length ? '\n  DEVICES: ' + p.equip.filter(dev).map(q => `${q.item} ${q.status}${q.remarks ? ' (' + q.remarks + ')' : ''}`).join('; ') : '') + (p.pending ? `\n  PENDING: ${p.pending}` : '') + '\n';
      }
      b += tbl(['Function', 'Type', 'Entry'], rows).replace('<table>', '<table class="lg">');
      x.rows.forEach(r => alSh.push([x.sh, r.name, r.code, r.assign]));
    }
    // 4. devices once
    b += '<h2>5 · Devices and vehicles · end of day</h2>';
    if (!c.equipEnd.length) b += '<div class="box muted">No list kept yet</div>';
    c.equipEnd.forEach(q => { b += `<h3>${e(q.func)} · last checked ${q.chk ? e(st(q.chk)) : 'not confirmed'} (shift ${e(q.sh)})</h3>` + tbl(['Item', 'Status', 'Remarks'], q.items.map(i => [i.item, H(`<span class="${i.status === 'OK' ? 'ok' : 'bad'}">${e(i.status)}</span>`), i.remarks || ''])); });
    const eqSh = [['Function', 'Item', 'Status', 'Remarks', 'Last checked by']]; c.equipEnd.forEach(q => q.items.forEach(i => eqSh.push([q.func, i.item, i.status, i.remarks || '', q.chk ? st(q.chk) : ''])));
    // 5. people
    b += '<h2>6 · Attendance</h2>' + tbl(['Shift', 'Function', 'Name (PRN)', 'Duty', 'Status', 'Remarks', 'Entered by'], c.att.map(a => [a.shift || '-', a.func, `${a.name} (${a.prn})`, a.duty, a.status, a.remarks, a.by]), 'No attendance issues');
    b += '<h2>7 · Overtime</h2>' + tbl(['Shift', 'Function', 'Name (PRN)', 'From–To', 'Flight // reason', 'Entered by · status'], c.ot.map(o => [o.shift || '-', o.func, `${o.name} (${o.prn})`, `${o.from}–${o.to}`, `${o.flight || ''}${o.flight ? ' // ' : ''}${o.reason}`, `${o.sup} · ${o.status}`]), 'No overtime recorded');
    const alloc = shown.filter(x => x.rows.length);
    if (alloc.length) { b += '<h2>8 · Load Control staff allocation</h2>'; alloc.forEach(x => { b += `<h3>${e(x.name)} · ${e(x.code)}</h3>` + tbl(['Name', 'Code', 'Flights / duty'], x.rows.map(r => [r.name, r.code, r.assign])); }); }
    text += '\nATTENDANCE\n' + (c.att.map(a => `${a.shift || '-'} ${a.func} ${a.name} (${a.prn}) - ${a.status}${a.remarks ? ' - ' + a.remarks : ''} [${a.by || '-'}]`).join('\n') || 'NIL');
    text += '\n\nOVERTIME\n' + (c.ot.map(o => `${o.shift || '-'} ${o.func} ${o.name} (${o.prn}) ${o.from}-${o.to} ${o.flight || ''} ${o.reason} [${o.sup}]`).join('\n') || 'NIL');
    b += `<div class="sig"><div>LC supervisor</div><div>FIC supervisor</div><div>TRC duty manager</div></div>` + foot('LC-FIC-' + dmy(c.date), c.generated);
    b = partsBody(c, { st, amdH, yes, hov, dev, shown });
    const sheets = [
      { name: 'Day at a glance', rows: [['Shift', 'LC supervisor', 'FIC supervisor', 'TRC duty manager', 'Events', 'Delays', 'LC handed over', 'FIC handed over'], ...c.shifts.map(x => [x.name + ' ' + x.code, x.lcSup, x.ficSup, x.dm.join(' / '), x.lc.events.length + x.fic.events.length, c.delays.filter(d => d.shift === x.sh).length, hov(x.lc) ? st(hov(x.lc)) : 'No', hov(x.fic) ? st(hov(x.fic)) : 'No'])] },
      { name: 'Delays', rows: [['Flight', 'Shift', 'LC code', 'LC time', 'LC reason', 'Given by (airline)', 'Confirmed by (SGS)', 'MVT sent', 'LC entered by', 'FIDS code', 'FIDS time', 'FIDS text', 'SGS chargeable', 'FIC entered by'], ...c.delays.map(d => { const l = d.lc || {}, f = d.fic || {}; return [d.flt, d.shift, l.code, l.time, l.reason, l.given, l.conf, d.lc ? (l.mvt ? 'Yes' : 'No') : '', d.lc ? st(l) : '', f.code, f.time, f.text, d.fic ? (f.chg ? 'Yes' : 'No') : '', d.fic ? st(f) : '']; })] },
      { name: 'Repositions', rows: [['Shift', 'Time UTC', 'Flight', 'Registration', 'Old parking', 'New parking', 'Tow / taxi', 'Information received from', 'Remarks', 'Entered by', 'Edited by'], ...(c.repos || []).map(r => [r.shift, r.time, r.flt, r.reg, r.from, r.to, r.how, r.inf, r.note, st(r), r.edBy ? r.edBy + ' · ' + (r.edAt || '') : ''])] },
      { name: 'Delay amendments', rows: [['Flight', 'Shift', 'Part', 'Version', 'Code', 'Time', 'Reason / FIDS text', 'Entered by', 'Change informed by', 'Comment'], ...c.delays.flatMap(d => [['lc', 'LC'], ['fic', 'FIC']].flatMap(([k, lb]) => { const x = d[k]; if (!x || !x.hist || !x.hist.length) return []; const all = [...x.hist, x]; return all.map((v, i) => [d.flt, d.shift, lb, i === all.length - 1 ? 'Current' : 'Earlier ' + (i + 1), v.code, v.time, k === 'lc' ? v.reason : v.text, st(v), v.amd ? (v.amd.fix ? 'Typing correction' : v.amd.inf) : '', v.amd ? v.amd.note : '']); }))] },
      { name: 'Shift logs', rows: evSh }, { name: 'Devices end of day', rows: eqSh },
      { name: 'Attendance', rows: [['Shift', 'Function', 'PRN', 'Name', 'Duty', 'Status', 'Remarks', 'Entered by'], ...c.att.map(a => [a.shift, a.func, a.prn, a.name, a.duty, a.status, a.remarks, a.by])] },
      { name: 'Overtime', rows: [['Shift', 'Function', 'Name', 'PRN', 'From', 'To', 'Minutes', 'Flight', 'Reason', 'Entered by', 'Status'], ...c.ot.map(o => [o.shift, o.func, o.name, o.prn, o.from, o.to, +o.mins, o.flight, o.reason, o.sup, o.status])] },
      { name: 'LC allocation', rows: alSh }];
    return { title: 'LC & FIC Shift Report ' + dmy(c.date), file: 'LC_FIC_Shift_Report_' + dmy(c.date), body: b, text, sheets };
  }

  /* 4. Overtime form */
  function otForm(c) {
    let b = head(c.logo, 'Overtime Form · نموذج بقاء الموظفين بعد إنتهاء النوبة', 'All functions · ' + dayName(c.date) + ' ' + dmy(c.date));
    const tot = c.ot.reduce((s, o) => s + (+o.mins || 0), 0);
    b += `<div class="meta"><span><b>Entries</b> ${c.ot.length}</span><span><b>Total OT</b> ${Math.floor(tot / 60)}h ${String(tot % 60).padStart(2, '0')}m</span><span><b>Approved</b> ${c.ot.filter(o => o.status === 'Approved').length}</span></div>`;
    const rows = c.ot.map(o => [o.shift || '-', o.name, o.prn, o.func, `${o.duty} · ${dmy(o.date)}`, `${o.flight || ''}${o.flight ? ' // ' : ''}${o.reason}`, `${o.from}–${o.to} (${Math.floor(o.mins / 60)}:${String(o.mins % 60).padStart(2, '0')})`, `${o.sup} · ${o.status}`]);
    b += '<h2>Overtime entries</h2>' + tbl(['Shift', 'Name', 'PRN', 'Function', 'Staff duty and date', 'Flight // reason', 'O/time', 'Entered by · status'], rows, 'No overtime recorded');
    b += `<div class="sig"><div>Duty manager</div><div>Management review · تدقيق الإدارة</div><div>HR / timekeeping</div></div>` + foot('OT-' + dmy(c.date), c.generated);
    const text = `OVERTIME ${dmy(c.date)}\n` + (c.ot.map(o => `${o.name} (${o.prn}) ${o.duty} ${o.from}-${o.to} ${o.flight || ''} ${o.reason} - ${o.sup} [${o.status}]`).join('\n') || 'NIL');
    return { title: 'Overtime ' + dmy(c.date), file: 'Overtime_' + dmy(c.date), body: b, text, sheets: [{ name: 'Overtime', rows: [['Date', 'Shift', 'Name', 'PRN', 'Function', 'Duty', 'Flight', 'Reason', 'From', 'To', 'Minutes', 'Entered by', 'Status'], ...c.ot.map(o => [o.date, o.shift, o.name, o.prn, o.func, o.duty, o.flight, o.reason, o.from, o.to, +o.mins, o.sup, o.status])] }] };
  }

  /* 5. Attendance duty report */
  function attendance(c) {
    let b = head(c.logo, 'Attendance Duty Report', 'All functions · ' + dayName(c.date) + ' ' + dmy(c.date));
    b += '<h2>Duty managers / supervisors on shift</h2>' + tbl(['Shift', 'Function', 'Supervisor', 'PRN'], c.sups.map(s => [s.shift, s.func, s.name, s.prn]), 'Not set');
    const cnt = {}; c.att.forEach(a => cnt[a.status] = (cnt[a.status] || 0) + 1);
    b += `<div class="meta">${Object.keys(cnt).map(k => `<span><b>${e(k)}</b> ${cnt[k]}</span>`).join('') || '<span>No attendance issues</span>'}</div>`;
    b += '<h2>Attendance issues</h2>' + tbl(['Shift', 'PRN', 'Name', 'Function', 'Duty', 'Status', 'Remarks', 'Entered by'], c.att.map(a => [a.shift || '-', a.prn, a.name, a.func, a.duty, a.status, a.remarks, a.by]), 'No attendance issues');
    b += foot('ATT-' + dmy(c.date), c.generated);
    const text = `ATTENDANCE DUTY REPORT ${dmy(c.date)}\n` + (c.att.map(a => `${a.prn} ${a.name} (${a.func} ${a.duty}) - ${a.status}${a.remarks ? ' - ' + a.remarks : ''}`).join('\n') || 'NIL');
    return { title: 'Attendance ' + dmy(c.date), file: 'Attendance_Duty_Report_' + dmy(c.date), body: b, text, sheets: [{ name: 'Attendance', rows: [['Date', 'Shift', 'PRN', 'Name', 'Function', 'Duty', 'Status', 'Remarks', 'Entered by'], ...c.att.map(a => [a.date, a.shift, a.prn, a.name, a.func, a.duty, a.status, a.remarks, a.by])] }] };
  }

  /* 6. Shift audit record */
  const AUDIT = [
    { k: 'k', t: '1. Staff knowledge (GOM, manual, SOP, procedures)', items: ['GOM Load Control chapter and latest revision', 'Airline-specific procedure (AHM / airline manual)'] },
    { k: 'f', t: '2. Check staff flight', items: ['Loadsheet / LIR figures match actual load (bags, cargo, mail)', 'Messages on time (LDM, CPM, MVT) and to the right addresses'] },
    { k: 't', t: '3. Check staff trip file', items: ['Documents complete (loadsheet, LIR, NOTOC, FLIR)', 'Signatures, times and last-minute changes recorded', 'Filed and archived as per GOM'] }];
  function auditRecord(c) {
    let b = head(c.logo, 'LC Shift Audit', 'Once per shift · ' + dayName(c.date) + ' ' + dmy(c.date));
    let text = `LC SHIFT AUDIT ${dmy(c.date)}\n`;
    if (!c.audits.length) b += '<div class="box muted">No audits recorded for this date</div>';
    for (const a of c.audits) {
      const fails = AUDIT.reduce((n, s) => n + s.items.filter((_, i) => (a.items[s.k + i] || {}).r === 'Finding').length, 0);
      b += `<h2>Shift ${e(a.shift)} · audited by ${e(a.sup)}</h2><table><tr><th>Staff name</th><td>${e(a.name)} (${e(a.prn)})</td><th>Flight number</th><td>${e(a.flight)}</td></tr></table>`;
      for (const s of AUDIT) b += `<h3>${e(s.t)}</h3>` + tbl(['', 'Check', 'Result', 'Notes'], s.items.map((it, i) => { const r = a.items[s.k + i] || {}; return [String.fromCharCode(65 + i), it, H(`<span class="${r.r === 'Finding' ? 'bad' : r.r === 'OK' ? 'ok' : 'muted'}">${e(r.r || 'N/A')}</span>`), r.n || '']; }));
      b += `<div class="meta"><span><b>Result</b> ${fails ? fails + ' finding(s)' : 'No findings'}</span><span><b>Action</b> ${e(a.action || '-')}</span></div>`;
      text += `\nSHIFT ${a.shift} - ${a.sup}: ${a.name} on ${a.flight} - ${fails ? fails + ' finding(s)' : 'no findings'}${a.action ? ' - action: ' + a.action : ''}`;
    }
    b += `<div class="sig"><div>Auditor (shift supervisor)</div><div>Staff acknowledgement</div><div>Duty manager review</div></div>` + foot('LC-AUD-' + dmy(c.date), c.generated);
    const rows = [['Date', 'Shift', 'Auditor', 'Staff', 'PRN', 'Flight', 'Check', 'Result', 'Notes']];
    c.audits.forEach(a => AUDIT.forEach(s => s.items.forEach((it, i) => { const r = a.items[s.k + i] || {}; rows.push([a.date, a.shift, a.sup, a.name, a.prn, a.flight, it, r.r || 'N/A', r.n || '']); })));
    return { title: 'LC Shift Audit ' + dmy(c.date), file: 'LC_Shift_Audit_' + dmy(c.date), body: b, text, sheets: [{ name: 'Audit', rows }] };
  }


  /* 7. ULD / basement baggage plans (one flight or all flights of a day) */
  function uldReport(c) {
    const one = c.plans.length === 1, P = c.plans;
    let b = head(c.logo, 'ULD / Basement Baggage Plan', (one ? P[0].flt + ' · ' : '') + dayName(c.date) + ' ' + dmy(c.date));
    let text = `ULD BAGGAGE PLAN ${dmy(c.date)}\n`;
    const mism = P.filter(u => u.check && u.check.length).length;
    if (!one) b += `<div class="meta"><span><b>Flights</b> ${P.length}</span><span><b>With LC plan</b> ${P.filter(u => u.plan).length}</span><span><b>With basement final</b> ${P.filter(u => u.fin).length}</span><span><b>Plan ≠ final</b> ${mism}</span></div>`;
    const S1 = [['Flight', 'STD', 'Dest', 'A/C', 'Booked', 'Plan ULDs', 'Final ULDs', 'Bags', 'Zamzam', 'Total pcs', 'Plan vs final', 'Parking', 'Belt', 'First pcs', 'Last pcs', 'Plan by', 'Final by']];
    const S2 = [['Flight', 'No.', 'ULD type', 'Category', 'Note']], S3 = [['Flight', 'Released', 'Type', 'ULD no.', 'Baggage', 'Zamzam', 'Total pcs', 'Category']], S4 = [['Flight', 'Note', 'By', 'At']];
    const std = v => v == null ? '' : String(v).padStart(4, '0');
    for (const u of P) {
      const p = u.plan, f = u.fin, ck = u.check, pn = p ? p.lines.reduce((n, l) => n + (+l.n || 0), 0) : 0;
      const ckT = ck == null ? '-' : ck.length ? ck.map(r => `${r.cat}: plan ${r.plan} / final ${r.fin}`).join(' · ') : 'Matches';
      b += `<h2>${e(u.flt)} · STD ${e(std(u.std))} · ${e(u.dest || '')}${u.ac ? ' · ' + e(u.ac) : ''}</h2>`;
      b += `<div class="meta"><span><b>Plan</b> ${p ? pn + ' ULD' : 'not entered'}</span><span><b>Final</b> ${f ? f.ulds.length + ' ULD · ' + u.tot.pcs + ' pcs' : 'not entered'}</span><span><b>Plan vs final</b> ${ck == null ? '-' : ck.length ? '<span class="bad">' + e(ckT) + '</span>' : '<span class="ok">Matches</span>'}</span>${f ? `<span><b>Parking</b> ${e(f.park || '-')}</span><span><b>Belt</b> ${e(f.belt || '-')}</span><span><b>First / last pcs</b> ${e(f.first || '-')} / ${e(f.last || '-')}</span>` : ''}${u.scans ? `<span><b>Photo of final sheet</b> ${u.scans}</span>` : ''}</div>`;
      b += '<h3>Load Control plan</h3>' + (p ? tbl(['No.', 'ULD type', 'Category', 'Note'], p.lines.map(l => [l.n, l.type, H(`<b>${e(l.cat)}</b>`), l.note || ''])) + `<div class="muted">${p.booked ? 'Booked / conx: ' + e(p.booked) + ' · ' : ''}${p.note ? e(p.note) + ' · ' : ''}✎ ${e(p.by)} · ${e(p.at)}${p.edBy ? ' · edited by ' + e(p.edBy) + ' · ' + e(p.edAt) : ''}</div>` : '<div class="box muted">No plan entered</div>');
      b += '<h3>Basement final</h3>' + (f ? tbl(['#', 'Released', 'Type', 'ULD no.', 'Baggage', 'Zamzam', 'Total pcs', 'Category'], [...f.ulds.map((x, i) => [String(i + 1), x.rel || '', x.type, x.no || '', x.bags || '', x.zam || '', x.pcs || '', H(`<b>${e(x.cat)}</b>`)]), ['', '', '', H('<b>Total</b>'), String(u.tot.bags), String(u.tot.zam), H(`<b>${u.tot.pcs}</b>`), '']]) + `<div class="muted">${f.staff ? 'Staff: ' + e(f.staff) + ' · ' : ''}${f.note ? e(f.note) + ' · ' : ''}✎ ${e(f.by)} · ${e(f.at)}${f.edBy ? ' · edited by ' + e(f.edBy) + ' · ' + e(f.edAt) : ''}</div>` : '<div class="box muted">Waiting for the basement final</div>');
      if ((u.com || []).length) b += '<h3>Notes and issues</h3>' + tbl(['Note', 'By', 'At'], u.com.map(x => [H(nl(x.t)), x.by, x.at]));
      text += `\n${u.flt} STD ${std(u.std)} ${u.dest || ''}\n  PLAN: ${p ? p.lines.map(l => `${l.n} ${l.type} ${l.cat}${l.note ? ' (' + l.note + ')' : ''}`).join(', ') : 'none'}\n  FINAL: ${f ? f.ulds.map(x => `${x.type}${x.no} ${x.cat} ${x.pcs || ''}`).join(', ') + ` | ${u.tot.pcs} pcs` : 'none'}\n  CHECK: ${ckT}` + ((u.com || []).length ? '\n  NOTES: ' + u.com.map(x => `${x.t} [${x.by}]`).join(' / ') : '') + '\n';
      S1.push([u.flt, std(u.std), u.dest || '', u.ac || '', p ? p.booked || '' : '', p ? pn : '', f ? f.ulds.length : '', f ? u.tot.bags : '', f ? u.tot.zam : '', f ? u.tot.pcs : '', ckT, f ? f.park : '', f ? f.belt : '', f ? f.first : '', f ? f.last : '', p ? p.by : '', f ? f.by : '']);
      (p ? p.lines : []).forEach(l => S2.push([u.flt, +l.n || 0, l.type, l.cat, l.note || '']));
      (f ? f.ulds : []).forEach(x => S3.push([u.flt, x.rel || '', x.type, x.no || '', +x.bags || 0, +x.zam || 0, +x.pcs || 0, x.cat]));
      (u.com || []).forEach(x => S4.push([u.flt, x.t, x.by, x.at]));
    }
    b += `<div class="sig"><div>LC agent / supervisor</div><div>Basement group leader</div><div>Basement supervisor</div></div>` + foot('ULD-' + dmy(c.date), c.generated);
    const file = (one ? 'ULD_Plan_' + P[0].flt + '_' : 'ULD_Plans_') + dmy(c.date);
    return { title: 'ULD Plans ' + dmy(c.date), file, body: b, text, sheets: [{ name: 'Summary', rows: S1 }, { name: 'LC plan lines', rows: S2 }, { name: 'Basement final ULDs', rows: S3 }, { name: 'Notes', rows: S4 }] };
  }

  const api = { CSS, wrap, dmy, dayName, AUDIT, uldReport, shiftReport, lcReport, lcAllocation, ficReport, otForm, attendance, auditRecord };
  if (typeof module !== 'undefined') module.exports = api; else root.DOCS = api;
})(this);
