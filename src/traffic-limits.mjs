// 只解释本地旧限速副本，不向设备读取、写入或核验任何规则。
// 旧 09 的输入换算基数是 1024 和 8，四种单位沿用它的拼写。
import { LEGACY_LIMIT, LIMIT_LABELS, LIMIT_MAX_KB, LedgerError, parseLimitBackup, displayId } from './traffic-ledger.mjs';

const factors = Object.freeze({ 'KB/s':1, 'MB/s':1024, Kbps:1/8, Mbps:128 });
const sizeFactors = Object.freeze({ MiB:1024, GiB:1024 * 1024 });
const initial = Object.freeze({ up:'1', down:'8', upUnit:'Mbps', downUnit:'Mbps', size:'100', sizeUnit:'MiB' });
const pageSize = 10;
const validSaved = n => Number.isSafeInteger(n) && n >= 0 && n <= LIMIT_MAX_KB;
const check = (ok, msg) => { if (!ok) throw new LedgerError(msg); };

function decimal(input) {
  const str = typeof input === 'string' || typeof input === 'number' ? String(input).trim() : '';
  check(/^(?:\d{1,16}(?:\.\d{0,6})?|\.\d{1,6})$/.test(str),
    '请填非负数字，使用小数点，最多 6 位小数。');
  check(Number.isSafeInteger(Number(str.replace('.',''))), '数字过大或精度过高，请缩小数值。');
  return Number(str);
}

export function convertLimit(value, unit) {
  check(LIMIT_LABELS.includes(unit),'请选择旧版支持的速率单位。');
  const raw = decimal(value) * factors[unit];
  const saved = Math.round(raw);
  check(validSaved(saved), '速率过大，无法安全换算。');
  const values = LIMIT_LABELS.map(name => ({ unit:name, value:raw / factors[name] }));
  return { raw, saved, rounded:raw !== saved, values };
}

export function limitSize(value, unit) {
  check(unit === 'MiB' || unit === 'GiB','请核对文件大小单位。');
  const size = decimal(value) * sizeFactors[unit];
  check(size <= Number.MAX_SAFE_INTEGER,'文件过大，无法安全估算。');
  return size;
}

export function limitSeconds(sizeInKB, saved) {
  check(Number.isFinite(sizeInKB) && sizeInKB >= 0 && sizeInKB <= Number.MAX_SAFE_INTEGER && validSaved(saved),
    '请核对速度和文件大小。');
  if (!sizeInKB) return 0;
  return saved ? sizeInKB / saved : null;
}

export function durationLabel(seconds) {
  if (seconds == null) return '未设上限，无法估时';
  check(Number.isFinite(seconds) && seconds >= 0 && seconds <= Number.MAX_SAFE_INTEGER,'无法估算时长。');
  if (!seconds) return '0 秒（空文件）';
  if (seconds < 1) return '不到 1 秒';
  const t = Math.round(seconds);
  const parts = [[Math.floor(t/86400),'天'],[Math.floor(t/3600)%24,'小时'],[Math.floor(t/60)%60,'分'],[t%60,'秒']];
  return '约 ' + parts.filter(([n]) => n).map(([n,u]) => n + ' ' + u).join(' ');
}

// 文件中只剩保存后的整数。按旧界面的小数位还原回显，不把回显当成当时的准确输入。
export function limitDisplay(kb, unit) {
  check(validSaved(kb) && LIMIT_LABELS.includes(unit),'限速值或单位无效。');
  if (kb === 0) return { saved:'未设', asInput:'0 KB/s · 原单位 ' + unit };
  const value = kb / factors[unit];
  const old = value.toFixed(unit === 'KB/s' ? 0 : 2).replace(/\.00$/,'');
  const approximate = value !== Number(old);
  return {
    saved:kb + ' KB/s',
    asInput:unit === 'KB/s' ? '原单位 KB/s' :
      '旧版回显' + (approximate ? '约 ' : ' ') + old + ' ' + unit + (old === '0' ? '（实际保存值非零）' : '')
  };
}

export function selectLimits(rows, filter) {
  return rows.filter(r => {
    if (filter === 'up') return r.up > 0;
    if (filter === 'down') return r.down > 0;
    if (filter === 'both') return r.up > 0 && r.down > 0;
    if (filter === 'none') return !r.up && !r.down;
    return true;
  });
}

export function limitCsv(rows) {
  const lines = ['匿名编号,上传保存值(KB/s),原上传单位,下载保存值(KB/s),原下载单位,记录情况'];
  for (const row of rows) {
    check(validSaved(row.up) && validSaved(row.down) && LIMIT_LABELS.includes(row.upUnit) &&
      LIMIT_LABELS.includes(row.downUnit),'导出数据不完整。');
    const state = row.up ? row.down ? '双向有值' : '仅上传' : row.down ? '仅下载' : '双向未设';
    lines.push([displayId(lines.length),row.up,row.upUnit,row.down,row.downUnit,state].join(','));
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

function decimalLabel(value) {
  if (value > 0 && value < 0.000001) return '<0.000001';
  const rounded = Number(value.toFixed(6));
  return (rounded === value ? '' : '≈ ') + rounded;
}

function speedPanel(side, label) {
  const units = LIMIT_LABELS.map(u => '<option value="' + u + '">' + u + '</option>').join('');
  return `<div class="tr-box trc-speed">
    <strong>${label}速度</strong>
    <div class="trc-input">
      <input type="text" data-trc="${side}" aria-label="${label}速度" inputmode="decimal" maxlength="23" autocomplete="off" spellcheck="false">
      <select data-trc="${side}Unit" aria-label="${label}速率单位">${units}</select>
    </div>
    <div class="trc-values" data-trc="${side}Values"></div>
    <div role="status"><div class="tr-small" data-trc="${side}Saved"></div>
      <strong class="trc-time" data-trc="${side}Time"></strong>
    </div>
  </div>`;
}

export const limitMarkup = `
  <section class="tr-box trc-tools" data-trc="box" aria-label="旧限速核对和网速换算">
    <div class="between"><strong>旧限速核对</strong><span class="chip">本地工具</span></div>
    <p class="muted">选择以前保存的 traffic_device_limits 副本，核对上传和下载值。请勿选择流量底稿或诊断包。只用编号，不保留地址。无法核验规则是否生效，不能下发或解除限速。</p>
    <div class="row">
      <button type="button" class="primary" data-trc="pick">选择旧限速副本</button>
      <input type="file" data-trc="file" hidden>
      <span class="tr-small">UTF-8 JSON · 最多 1 MiB、1,000 台</span>
    </div>
    <p class="tr-small" data-trc="notice" role="status" hidden></p>
    <div class="tr-box" data-trc="result" hidden>
      <div class="tr-kpis tr2-cells" data-trc="metrics"></div>
      <p class="tr-small tr-warn" data-trc="unitHint" hidden></p>
      <div class="between">
        <select data-trc="filter" aria-label="按限速记录方向筛选">
          <option value="">全部编号</option><option value="up">有上传值</option><option value="down">有下载值</option>
          <option value="both">双向有值</option><option value="none">双向未设</option>
        </select>
        <div class="row">
          <button type="button" data-trc="export">匿名导出 CSV</button>
          <button type="button" class="plain danger" data-trc="clear">清除本页副本</button>
        </div>
      </div>
      <p class="tr-small">编号按原文件的记录次序排列。0 代表该方向未设。上传和下载都已按旧版 KB/s 保存，原输入单位只用于回显。旧版回显可能四舍五入，无法反推输入原文。</p>
      <p class="only-pro tr-small">旧格式以硬件地址为键。up、down 是整数 KB/s，upUnit、downUnit 可选，缺省为 KB/s。</p>
      <div class="between">
        <span class="tr-small" data-trc="pageText"></span>
        <div class="row" data-trc="pager">
          <button type="button" data-trc="prev">上一页</button>
          <button type="button" data-trc="next">下一页</button>
        </div>
      </div>
      <div data-trc="rows" class="trc-list"></div>
    </div>
    <details class="tr2-help" data-trc="calc">
      <summary><strong>网速换算</strong> · 估算传输时间，无需文件</summary>
      <div class="tr-box trc-sim">
        <p>输入速度即可换算。旧版用 1 MB/s 等于 1,024 KB/s、1 Mbps 等于 128 KB/s 的口径。大写 B 是字节，小写 b 是比特。与运营商的十进制标法可能不同。</p>
        <div class="between">
          <div class="trc-input trc-size">
            <label>文件大小<input type="text" data-trc="size" inputmode="decimal" maxlength="23" autocomplete="off" spellcheck="false"></label>
            <select data-trc="sizeUnit" aria-label="文件大小单位"><option value="MiB">MiB</option><option value="GiB">GiB</option></select>
          </div>
          <button type="button" data-trc="defaults">恢复换算示例</button>
        </div>
        <p class="tr-small tr-warn" data-trc="sizeError" role="status" hidden></p>
        <p class="tr-small" data-trc="fromRow" hidden></p>
        <div class="trc-pair">${speedPanel('up','上传')}${speedPanel('down','下载')}</div>
        <p class="tr-small">四项换算基于输入值，显示最多 6 位小数。估时先把速度按旧版四舍五入到整数 KB/s，取整为 0 表示未设，无法估算非空文件。按持续跑满计算，不含网络波动、协议开销，不会真的传输文件。</p>
      </div>
    </details>
  </section>`;

function el(type, text, cls) {
  const node = document.createElement(type);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

export function mountTrafficLimits(root, kit) {
  const n = Object.fromEntries([...root.querySelectorAll('[data-trc]')].map(v=>[v.dataset.trc,v]));
  if (!n.box) return null;
  let alive = true, revision = 0, busy = false;
  let report = null, page = 0, visible = [], copiedId = 0;
  const linked = new Set();
  const current = mark => alive && revision === mark && !document.hidden && !n.box.closest('[hidden]');
  const notice = (message, warn = false) => {
    n.notice.hidden = !message;
    n.notice.classList.toggle('tr-warn',warn);
    n.notice.textContent = message;
  };
  function enabled() {
    n.pick.disabled = n.clear.disabled = n.filter.disabled = busy;
    n.export.disabled = busy || !visible.length;
    n.prev.disabled = busy || !page;
    n.next.disabled = busy || (page+1)*pageSize >= visible.length;
  }
  async function handle(run) {
    if (busy || !current(revision)) return;
    const mark = revision;
    const valid = () => current(mark);
    busy = true;
    enabled();
    try {
      await run(valid);
    } catch (error) {
      if (valid()) notice((error instanceof LedgerError ? error.message : '操作未完成，请检查文件格式和浏览器权限。') +
        (report ? ' 上次限速副本仍在。' : ''),true);
    } finally {
      if (alive && mark === revision) {
        busy = false;
        enabled();
      }
    }
  }

  function calculate() {
    let size = null;
    try {
      size = limitSize(n.size.value,n.sizeUnit.value);
      n.sizeError.textContent = '';
    } catch (e) { n.sizeError.textContent = e.message; }
    n.sizeError.hidden = size != null;
    n.size.setAttribute('aria-invalid',String(size == null));
    for (const side of ['up','down']) {
      const box = n[side + 'Values'], hint = n[side + 'Saved'], time = n[side + 'Time'];
      box.replaceChildren();
      try {
        const result = convertLimit(n[side].value,n[side + 'Unit'].value);
        for (const part of result.values) {
          const cell = el('div');
          cell.append(el('strong',decimalLabel(part.value)),el('span',part.unit));
          box.append(cell);
        }
        hint.textContent = (result.rounded ? '旧版四舍五入为 ' : '旧版等效 ') + result.saved + ' KB/s' +
          (!result.saved ? ' · 未设' : '');
        hint.classList.toggle('tr-warn',!result.saved && result.rounded);
        time.textContent = size == null ? '待填文件大小' :
          (side === 'up' ? '上传 · ' : '下载 · ') + durationLabel(limitSeconds(size,result.saved));
        n[side].setAttribute('aria-invalid','false');
      } catch (e) {
        hint.textContent = e.message;
        hint.classList.add('tr-warn');
        time.textContent = '';
        n[side].setAttribute('aria-invalid','true');
      }
    }
    n.fromRow.hidden = !linked.size;
    n.fromRow.textContent = linked.size ? [linked.has('up')?'上传':'',linked.has('down')?'下载':''].filter(Boolean).join('、') +
      '已带入' + displayId(copiedId) + ' 的整数保存值，仅用于估算。' : '';
    n.defaults.disabled = !linked.size && Object.keys(initial).every(key => n[key].value === initial[key]);
  }
  function resetCalculator() {
    linked.clear();
    copiedId = 0;
    for (const [key,value] of Object.entries(initial)) n[key].value = value;
    calculate();
  }
  function clearLinked() {
    for (const side of linked) {
      n[side].value = initial[side];
      n[side + 'Unit'].value = initial[side + 'Unit'];
    }
    linked.clear();
    copiedId = 0;
    calculate();
  }
  for (const key of Object.keys(initial)) {
    n[key].addEventListener(key.endsWith('Unit') ? 'change' : 'input', () => {
      if (key.startsWith('up')) linked.delete('up');
      if (key.startsWith('down')) linked.delete('down');
      calculate();
    });
  }
  n.defaults.addEventListener('click',resetCalculator);

  function simulate(row) {
    if (busy || !current(revision)) return;
    copiedId = row.id;
    for (const side of ['up','down']) {
      linked.add(side);
      n[side].value = String(row[side]);
      n[side + 'Unit'].value = 'KB/s';
    }
    n.calc.open = true;
    calculate();
    n.calc.scrollIntoView({block:'nearest'});
    n.up.focus({ preventScroll:true });
  }
  function renderRows(nextPage) {
    visible = report ? selectLimits(report.rows,n.filter.value) : [];
    const count = Math.max(1,Math.ceil(visible.length/pageSize));
    page = Math.max(0,Math.min(nextPage,count-1));
    n.rows.replaceChildren();
    n.pager.hidden = count < 2;
    n.pageText.textContent = visible.length + ' 条匹配' + (count > 1 ? ' · 第 ' + (page+1) + ' / ' + count + ' 页' : '');
    if (report && !visible.length) n.rows.textContent = '没有匹配的记录，请试试其他筛选条件。';
    for (const row of visible.slice(page*pageSize,(page+1)*pageSize)) {
      const item = el('div',undefined,'trc-entry');
      item.append(el('strong',displayId(row.id)));
      for (const side of ['up','down']) {
        const value = limitDisplay(row[side],row[side + 'Unit']);
        const cell = el('div',undefined,'trc-direction');
        cell.append(el('small',side === 'up' ? '上传' : '下载'),el('strong',value.saved),el('div',value.asInput,'tr-small'));
        item.append(cell);
      }
      const use = el('button','带入换算');
      use.type = 'button';
      use.dataset.trcRow = String(row.id);
      use.setAttribute('aria-label', '带入' + displayId(row.id) + ' 的上传和下载值进行换算');
      use.addEventListener('click',()=>simulate(row));
      item.append(use);
      n.rows.append(item);
    }
    n.rows.scrollTop = 0;
    enabled();
  }
  function replace(next) {
    clearLinked();
    report = next;
    n.metrics.replaceChildren();
    n.result.hidden = !next;
    n.filter.value = '';
    n.unitHint.hidden = !next?.missingUnits;
    n.unitHint.textContent = next?.missingUnits ?
      next.missingUnits + ' 个方向未标明原单位，按旧版缺省 KB/s 回显。请确认这是限速副本。' : '';
    if (next) {
      const total = next.rows.length;
      const fields = [['记录总数',total], ['上传有值',selectLimits(next.rows,'up').length],
        ['下载有值',selectLimits(next.rows,'down').length], ['双向未设',selectLimits(next.rows,'none').length]];
      for (const [label,count] of fields) {
        const cell = el('div');
        cell.append(el('span',label),el('strong',count + ' 台'));
        n.metrics.append(cell);
      }
    }
    renderRows(0);
  }
  n.filter.addEventListener('change',()=>renderRows(0));
  n.prev.addEventListener('click',()=>renderRows(page-1));
  n.next.addEventListener('click',()=>renderRows(page+1));
  n.pick.addEventListener('click',()=>{
    if (!busy && current(revision)) n.file.click();
  });
  n.file.addEventListener('change',()=>{
    const file = n.file.files?.[0];
    n.file.value = '';
    if (!file) return;
    return handle(async valid => {
      check(file.size > 0 && file.size <= LEGACY_LIMIT,'请选非空且不超过 1 MiB 的 JSON 副本。');
      check(!/(?:^|[._\s(-])traffic_engine_stats(?:$|[._\s(-])/i.test(file.name),'这是流量补账底稿，不能当作限速值。');
      check(!/诊断包|(?:^|[._\s(-])diag(?:nostic|pack)?(?:$|[._\s(-])/i.test(file.name),'不接受诊断包。请选择旧限速副本。');
      notice('正在本地核对，未向设备发送请求。');
      let raw = await file.text();
      if (!valid()) return;
      const next = parseLimitBackup(raw);
      raw = '';
      const fallback = next.missingUnits ?
        '有 ' + next.missingUnits + ' 个方向未标单位，将按 KB/s 解释。只有 up 和 down 的补账底稿也可能结构相同，请核实来源。' : '';
      const replacement = report ? '确认后替换当前限速副本，并清除由它带入的换算值。' : '';
      const approved = await kit.confirm(report ? '替换本页限速副本？' : '核对这份限速副本？',
        '读到 ' + next.rows.length + ' 台设备的旧记录。' + fallback + replacement +
        '只保留匿名编号、数值和单位，不会更改设备限速。','确认载入');
      if (!valid()) return;
      if (!approved) { notice(report ? '已取消替换，上次副本仍在。' : '已取消载入。'); return; }
      replace(next);
      notice('已载入本地副本。旧值只供核对，无法判断当前是否生效。');
    });
  });
  n.export.addEventListener('click',()=>handle(async valid => {
    if (!visible.length) return;
    const content = limitCsv(visible);
    const approved = await kit.confirm('导出匿名限速清单？','导出筛选后的全部 ' + visible.length +
      ' 条记录，重新编号。只含旧上传、下载保存值和输入单位，不含名称或地址。请妥善保管。','导出 CSV');
    if (!approved || !valid()) return;
    const ok = kit.download('traffic-limits-anonymous.csv',content,'text/csv;charset=utf-8');
    if (ok === false) notice('下载未能发起。本页限速副本仍在。',true);
    else notice('请到浏览器下载记录中核对 CSV。该文件仅供查看。');
  }));
  n.clear.addEventListener('click',()=>handle(async valid => {
    if (!report) return;
    if (!await kit.confirm('清除本页限速副本？','将清除全部 ' + report.rows.length +
      ' 项，包括筛选隐藏的记录和带入换算的数值。原文件不变，也不会解除任何限速。','清除副本') || !valid()) return;
    replace(null);
    notice('已清除本页副本。设备设置未变。');
  }));
  function conceal() {
    revision++;
    if (busy) notice('已取消未完成的操作，原有副本不变。');
    busy = false;
    enabled();
  }
  resetCalculator();
  enabled();
  return {
    conceal,
    reset() {
      conceal();
      resetCalculator();
      n.filter.value = '';
      renderRows(0);
    },
    destroy() {
      revision++;
      alive = false;
      n.file.value = '';
      replace(null);
      n.notice.textContent = '';
    }
  };
}
