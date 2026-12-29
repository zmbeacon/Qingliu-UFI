import {
  LEGACY_LIMIT, SOURCE_TITLES, HOST_SOURCES, LedgerError, localDay, calendarDays, datePreset,
  parseStations, parseUsage, parseLegacy, displayId, filterSnapshots, emptyEdits, editGroups,
  rankFrame, rankDays, dayTrend, compareGroup, stationCsv, daysCsv, groupsCsv, sampledMetric, orderGroups,
  snapshotTrend, snapshotCsv, rollupSnapshots, rollupCsv, parseCompanion, applyAliases, suggestGroups
} from './traffic-ledger.mjs';
import { clearAnonymous, copyAnonymous } from './traffic-copy.mjs';

export const trExtraMarkup = `
  <div class="stack" data-tr-screen="stations" hidden>
    <div class="panel tr-box">
      <div class="between">
        <span class="title">谁连着我的 Wi-Fi？</span>
        <button type="button" data-trx="stationsRead" class="primary">读取接入清单</button>
      </div>
      <p class="muted">读取一次有线和无线设备。再次读取可比较哪些设备新出现、哪些已不在清单中。地址可能随机变化，结果仅作参考。</p>
      <p class="tr-small tr-warn" data-trx="stationsNotice" hidden></p>
      <p class="tr-small" data-trx="stationsState" role="status"></p>
    </div>
    <div class="panel tr-box" data-trx="stationsOut" hidden>
      <div class="between"><span class="title" data-trx="stationsTime"></span>
        <div class="row">
          <button type="button" data-trx="stationsReveal">临时查看名称和地址</button>
          <button type="button" data-trx="stationsExport">匿名导出 CSV</button>
          <button type="button" data-trx="stationsClear" class="danger plain">清空本页清单</button>
        </div>
      </div>
      <div class="tr-kpis tr2-cells" data-trx="stationsStats"></div>
      <div class="tr2-controls">
        <label>接入方式<select data-trx="stationsLink"><option value="">全部方式</option><option value="wifi">Wi-Fi</option><option value="lan">有线</option></select></label>
        <label>对比上次<select data-trx="stationsChange"><option value="current">本次清单</option><option value="all">含本次未见</option><option value="new">本次新增</option><option value="kept">两次均见</option><option value="left">本次未见</option><option value="unknown">未能对比</option></select></label>
        <label>查找<input type="search" data-trx="stationsSearch" autocomplete="off" spellcheck="false" maxlength="96" placeholder="输入编号或本页备注"></label>
      </div>
      <div class="between"><span class="tr-small" data-trx="stationsPage"></span>
        <div class="row" data-trx="stationsPager"><button type="button" data-trx="stationsPrev">上一页</button><button type="button" data-trx="stationsNext">下一页</button></div>
      </div>
      <div data-trx="stationsRows" class="tr-rankRows"></div>
      <p data-trx="stationsNote" class="muted"></p>
    </div>
    <div class="hint">清单没有每台设备的网速或流量。要看各设备用量，请到“逐台分析”导入已有报表。这里的编号与报表独立，不能直接对应。</div>
  </div>
  <div class="stack" data-tr-screen="usage" hidden>
    <div class="panel tr-box">
      <div class="between"><span class="title">每天用了多少流量？</span>
        <button type="button" data-trx="usageRead" class="primary">读取整机日账</button>
      </div>
      <div class="tr2-controls">
        <label>选择时间<select data-trx="usagePreset">
          <option value="7">近 7 天</option><option value="today">今天</option><option value="week">本周</option>
          <option value="30">近 30 天</option><option value="month">本月</option><option value="previous">上月</option>
          <option value="90">近 90 天</option><option value="custom">自选日期</option>
        </select></label>
        <label>开始日期<input type="date" data-trx="usageStart"></label>
        <label>结束日期<input type="date" data-trx="usageEnd"></label>
      </div>
      <p class="muted">按本地日历查整机蜂窝网络用量，一次最多 90 天。上传和下载合计，不区分 SIM 卡。选好日期后请点读取。</p>
      <p class="tr-small tr-warn" data-trx="usageNotice" hidden></p>
      <p class="tr-small" data-trx="usageState" role="status"></p>
    </div>
    <div class="panel tr-box" data-trx="usageOut" hidden>
      <div class="between">
        <span class="title" data-trx="usageTitle"></span>
        <div class="row">
          <select data-trx="usageStyle" aria-label="整机日账图表类型"><option value="bar">柱形图</option><option value="line">折线图</option></select>
          <button type="button" data-trx="usageExport">导出日账 CSV</button><button type="button" data-trx="usageClear" class="danger plain">清空本页日账</button>
        </div>
      </div>
      <div class="tr-box" data-trx="usageChart"></div>
      <div data-trx="usageCaveat" class="hint"></div>
    </div>
    <div class="hint">今天的数字还会变。空白日期不计入平均值，零值也可能由统计权限不足造成。设备与浏览器的时区若不同，日界线可能错开。</div>
  </div>
  <div class="stack" data-tr-screen="legacy" hidden>
    <div class="panel tr-box">
      <div class="between"><span class="title">哪些设备用得多？</span><span class="chip">已有报表 · 单次分析</span></div>
      <div class="tr2-source">
        <div class="tr-box">
          <div><strong>有文件</strong><p class="muted">选择旧插件保存的 JSON 或原始数据文件，自动识别格式。本页处理，不上传。</p></div>
          <div class="row">
            <button type="button" class="primary" data-trx="legacyChoose">导入旧版 JSON</button>
            <input type="file" data-trx="legacyFile" hidden>
            <button type="button" data-trx="legacyCsv">我有 CSV</button>
          </div>
        </div>
        <div class="tr-box">
          <div><strong>旧插件留有记录</strong><p class="muted">用宿主普通应用权限读取同包已有文件。结果可能被宿主日志记录。没有文件或权限可跳过。</p></div>
          <div class="row">
            <select data-trx="legacyKind" aria-label="从宿主读取的旧报表">
              <option value="engine">引擎快照</option><option value="daily">逐台日账</option>
              <option value="snapshots">历史归档</option><option value="stats">设备统计</option>
            </select>
            <button type="button" data-trx="legacyRead">读取一份</button>
          </div>
        </div>
      </div>
      <details class="tr2-help"><summary>支持哪些文件？</summary>
        <p>单份 UTF-8 JSON 不超过 1 MiB，支持 kano_engine.json、traffic_daily、traffic_snapshots、traffic_device_stats。traffic_engine_stats 仅支持文件导入，单独查看，不补写。不接受压缩包、设置文件或诊断包。澄流整机档案请到“快照与归档”恢复。</p>
      </details>
      <p class="tr-small tr-warn" data-trx="legacyNotice" hidden></p>
      <p class="tr-small" data-trx="legacyState" role="status"></p>
    </div>
    <div class="stack" data-trx="legacyOut" hidden>
      <div class="panel tr-box">
        <div class="between">
          <span class="title" data-trx="legacyTitle"></span>
          <div class="row">
            <button type="button" data-trx="legacyReveal">临时查看名称和地址</button>
            <button type="button" data-trx="legacyClear" class="plain danger">移除本页报表</button>
          </div>
        </div>
        <p class="muted" data-trx="legacySource"></p>
        <p class="only-pro tr-small" data-trx="advancedSource"></p>
        <p class="tr-small tr-warn" data-trx="legacyWarnings" hidden></p>
        <details class="tr2-help" data-trx="companions">
          <summary>匹配旧名称、归并表或查找相似设备</summary>
          <div class="tr-box">
            <p>可选。只匹配这份报表。不用旧文件也可在下方手动合并。配套表只从本地导入，同样不超过 1 MiB。</p>
            <div class="row">
              <select data-trx="companionKind" aria-label="选择配套表类型">
                <option value="names">旧名称表</option><option value="aliases">旧地址归并表</option>
              </select>
              <button type="button" data-trx="companionPick">选择配套表</button>
              <input type="file" data-trx="companionFile" hidden>
              <button type="button" data-trx="companionClear" hidden>移除配套名称</button>
            </div>
            <p class="muted">名称表 traffic_device_names 用于临时查看设备名。归并表 kano_mac_aliases.json 用于找回以前合并过的地址。两个文件都是以硬件地址为键的 JSON。</p>
            <div class="row"><button type="button" data-trx="similar">查找可能相同的设备</button><span data-trx="similarState" role="status"></span></div>
            <div class="row" data-trx="similarOut" hidden>
              <select data-trx="similarSet" aria-label="可能相同的设备"></select>
              <button type="button" data-trx="similarMerge">核对并合并这组</button>
            </div>
            <p class="muted">同名或同一 IPv6 地址也可能属于不同设备。请先核实，系统不会自动合并。</p>
            <p class="tr-small" data-trx="companionState" role="status"></p>
          </div>
        </details>
        <div class="tr-box" data-trx="enginePanel" hidden>
          <strong>文件给出的整机归属</strong>
          <div data-trx="engineStats" class="tr-kpis tr2-cells"></div>
          <p class="muted">这些数字来自同一采集窗口的摘要，不随下面的筛选和合并变化。缺少分项就保留空白。累计读数不能与窗口量相加。</p>
        </div>
        <div class="tr-box" data-trx="snapshotPanel" hidden>
          <div class="tr2-controls">
            <label>按存档时间起<input type="date" data-trx="snapStart"></label>
            <label>按存档时间止<input type="date" data-trx="snapEnd"></label>
            <label>来源编号<select data-trx="snapAuthor"></select></label>
            <label>归档类型<select data-trx="snapCategory"></select></label>
            <label>原重计标志<select data-trx="snapReset"><option value="">全部</option><option value="true">是</option><option value="false">否</option><option value="null">未标明</option></select></label>
            <button type="button" data-trx="snapResetFilters">清除归档筛选</button>
          </div>
          <details class="tr2-help">
            <summary>按保留天数筛选</summary>
            <div class="tr2-controls tr2-two">
              <label>保留范围<select data-trx="snapAge"><option value="">不限</option><option value="recent">保留期内</option><option value="older">超过保留期</option></select></label>
              <label>天数（1 到 3,650）<input type="number" min="1" max="3650" step="1" value="90" data-trx="snapKeep"></label>
            </div>
            <p>从文件最新存档日向前数。只筛选已有记录，不清理设备文件。</p>
          </details>
          <p data-trx="snapCount" class="tr-small"></p>
          <div class="tr-box" data-trx="snapTrendPanel">
            <div class="between">
              <div class="row">
                <label class="tr2-trend">逐份趋势<select data-trx="snapWho"></select></label>
                <select data-trx="snapStyle" aria-label="逐份趋势图表类型"><option value="bar">柱形图</option><option value="line">折线图</option></select>
              </div>
              <button type="button" data-trx="snapExport">导出逐份趋势</button>
            </div>
            <div data-trx="snapChart" class="tr-box"></div>
            <p class="muted">每个点是一份存档，按存档时间排列。记录跨度可能不同或重叠，只作对照。缺失值留空。整机量取自原报表，单独查看。</p>
            <details class="tr2-help" data-trx="snapBrowse">
              <summary>按月浏览和勾选归档</summary>
              <div class="row">
                <button type="button" data-trx="snapMarkAll">勾选全部匹配</button>
                <button type="button" data-trx="snapUnmark">取消勾选</button>
                <button type="button" data-trx="snapHideMarked">排除勾选归档</button>
              </div>
              <div data-trx="snapMonths" class="tr2-months"></div>
              <div class="tr-box tr2-rollup">
                <div class="between"><strong>累计所选区间</strong><button type="button" data-trx="rollupExport">导出区间累计 CSV</button></div>
                <p>只看明确重计、未标记回添且日期互不重叠的区间。只累计勾选归档里的终端，不含当前活动窗口和整机量。缺失成员按未记录处理。无法确认旧记录是否完整。</p>
                <p class="tr-small" data-trx="rollupState" role="status"></p>
                <div class="tr-table" data-trx="rollupRows"></div>
              </div>
            </details>
          </div>
          <details class="tr2-help" data-trx="snapActions">
            <summary>仅在本页排除归档</summary>
            <p>排除整份归档后，该份不再进入下拉列表，可随时恢复。原文件及设备计数不变。</p>
            <div class="row">
              <button type="button" data-trx="snapHideOne">排除当前一份</button>
              <button type="button" data-trx="snapHideAll">排除全部匹配</button>
              <button type="button" data-trx="snapRestore">恢复已排除归档</button>
            </div>
          </details>
        </div>
        <div class="tr2-controls tr2-two" data-trx="framePanel" hidden>
          <label><span data-trx="frameLabel"></span><select data-trx="frame"></select></label>
          <label data-trx="compareLabel">与另一份归档对照<select data-trx="compare"></select></label>
        </div>
        <p class="tr-small" data-trx="frameInfo" hidden></p>
        <div data-trx="legacyDays" class="tr-box" hidden>
          <div class="tr2-controls">
            <label>按文件末日选择<select data-trx="dailyPreset">
              <option value="7">最后 7 天</option><option value="today">最后一天</option><option value="week">末日所在周</option>
              <option value="30">最后 30 天</option><option value="month">末日所在月</option><option value="previous">上一个月</option>
              <option value="90">最后 90 天</option><option value="custom">自选日期</option>
            </select></label>
            <label>开始日期<input type="date" data-trx="dailyStart"></label>
            <label>结束日期<input type="date" data-trx="dailyEnd"></label>
          </div>
          <div class="between">
            <p data-trx="dailyRange" class="tr-small"></p>
            <button type="button" data-trx="dailyApply">应用日期</button>
          </div>
          <div class="between">
            <div class="row">
              <label class="tr2-trend">每日趋势<select data-trx="dailyWho"></select></label>
              <select data-trx="dailyStyle" aria-label="逐台日账图表类型"><option value="bar">柱形图</option><option value="line">折线图</option></select>
            </div>
            <button type="button" data-trx="dailyExport">导出趋势 CSV</button>
          </div>
          <div data-trx="dailyChart" class="tr-box"></div>
          <p class="muted" data-trx="dailyNote"></p>
        </div>
      </div>
      <div class="panel tr-box" data-trx="legacyRank">
        <div class="between">
          <span class="title">逐台排行</span>
          <div class="row">
            <button type="button" data-trx="legacyExport">匿名导出当前排行</button>
            <button type="button" data-trx="legacyCopy">复制匿名 CSV</button>
            <button type="button" data-trx="legacyUndo">撤销上一步</button>
          </div>
        </div>
        <div class="tr-box" data-trx="legacyText" hidden></div>
        <div class="tr2-controls">
          <label>排序方式<select data-trx="legacyOrder"><option value="total">用量最多</option><option value="up">上传最多</option><option value="down">下载最多</option><option value="id">编号顺序</option></select></label>
          <label>筛选设备<select data-trx="legacyFilter"></select></label>
          <label>查找<input type="search" data-trx="legacySearch" maxlength="96" autocomplete="off" spellcheck="false" placeholder="输入编号或本页备注"></label>
        </div>
        <div class="tr-summary between">
          <div><div class="tr-small" data-trx="legacyCount"></div><strong data-trx="legacyTotal"></strong></div>
          <span class="tr-small" data-trx="legacyShare"></span>
        </div>
        <div class="row">
          <button type="button" data-trx="legacySelect">勾选全部筛选结果</button>
          <button type="button" data-trx="legacyUnselect" hidden>取消勾选</button>
          <button type="button" data-trx="legacyMerge">合并已选</button>
          <button type="button" data-trx="legacyExclude">排除已选</button>
          <button type="button" data-trx="legacyResetEdits" class="plain">还原分组与排除</button>
        </div>
        <p class="tr-small" data-trx="legacyEdits"></p>
        <div class="between">
          <span class="tr-small" data-trx="legacyPage"></span>
          <div class="row" data-trx="legacyPager"><button type="button" data-trx="legacyPrev">上一页</button><button type="button" data-trx="legacyNext">下一页</button></div>
        </div>
        <div class="tr-rankRows" data-trx="legacyRows"></div>
        <p class="muted" data-trx="legacyExplain"></p>
        <p class="muted">勾选可跨页，改筛选、切换归档或日期后会取消勾选。合并和排除影响本份文件的全部日期及归档，最多撤销 20 步。备注只保留在本页，不导出。编号按本份文件分配。</p>
      </div>
    </div>
    <div class="hint">本页不会启动旧引擎，也不定时读文件。没有逐台数据时，可在“接入设备”看清单，或用“快照与归档”比较整机变化。</div>
  </div>`;

const screenNames = ['stations', 'usage', 'legacy'];
const maxPage = 12;
const originalFiles = Object.freeze({
  engine: 'kano_engine.json · wUp / wDn 按窗口，txBytes / rxBytes 按累计，速率按 B/s',
  daily: 'traffic_daily · up / down 按日合计，__wan__ 单列',
  stats: 'traffic_device_stats · 标记 engWinUp 或 engWinDn 时不再叠加 curUp / curDown',
  snapshots: 'traffic_snapshots · devices 按份展示，sysDelta 为存档给出的整机口径',
  supplement: 'traffic_engine_stats · up / down 单独计量，不与设备统计相加'
});
const engineOrder = Object.freeze({speedUp:'采样上传速率',speedDown:'采样下载速率',tcp:'TCP 连接数',udp:'UDP 连接数'});
const on = (el, type, fn) => el.addEventListener(type, fn);
function elem(type, text = '', cls = '') {
  const e = document.createElement(type);
  if (cls) e.className = cls;
  if (text !== '') e.textContent = text;
  return e;
}
function makeOptions(select, values, chosen) {
  const options = values.map(([key, label]) => {
    const opt = elem('option', label);
    opt.value = String(key);
    return opt;
  });
  select.replaceChildren(...options);
  if (chosen != null && options.some(o => o.value === String(chosen))) select.value = String(chosen);
}
function metrics(box, items) {
  box.replaceChildren(...items.map(([label, value]) => {
    const card = elem('div');
    card.append(elem('span', label), elem('strong', value));
    return card;
  }));
}
function noteInput(id, value, set) {
  const e = elem('input', '', 'tr-note');
  e.type = 'text';
  e.autocomplete = 'off';
  e.maxLength = 24;
  e.spellcheck = false;
  e.placeholder = '备注（本页）';
  e.value = value;
  e.setAttribute('aria-label', displayId(id) + ' 备注');
  on(e, 'input', () => set(e.value.slice(0, 24)));
  return e;
}
function identity(row) {
  return [row.extraName !== row.name ? row.extraName : '', row.name, row.mac, ...row.addresses].filter(Boolean).join(' · ');
}
function searchMatch(search, id, note, members, shown) {
  const text = search.trim().toLowerCase();
  if (!text) return true;
  if ((displayId(id) + ' ' + note).toLowerCase().includes(text)) return true;
  if (members.some(r => displayId(r.id).toLowerCase().includes(text))) return true;
  return shown && members.some(r => identity(r).toLowerCase().includes(text));
}
function stationLink(row) {
  return row.links.length > 1 ? '有线及 Wi-Fi' : row.links[0] === 'lan' ? '有线' : 'Wi-Fi';
}
function lineGraph(graph, days, peak, ns) {
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox','0 0 720 112');
  svg.setAttribute('preserveAspectRatio','none');
  svg.setAttribute('aria-hidden','true');
  let d = '', run = false;
  const path = document.createElementNS(ns, 'path');
  svg.append(path);
  days.forEach((item, index) => {
    if (item.usage == null) { run = false; return; }
    const x = (720 * (index + 0.5) / days.length).toFixed(3);
    const y = (107 - item.usage * 101 / (peak?.usage || 1)).toFixed(3);
    d += (run ? 'L' : 'M') + x + ' ' + y;
    if (days.length <= 90 || !run && days[index + 1]?.usage == null) {
      const dot = document.createElementNS(ns,'circle');
      dot.setAttribute('cx',x);
      dot.setAttribute('cy',y);
      dot.setAttribute('r',days.length > 40 ? '2' : '3.2');
      svg.append(dot);
    }
    run = true;
  });
  path.setAttribute('d',d);
  graph.append(svg);
}
function dayChart(box, data, fmt, mode, ns, snapshots = false) {
  const { days, count, peak, sum, average } = data;
  const stats = elem('div', '', 'tr-kpis tr2-cells');
  const newest = days[days.length - 1];
  metrics(stats, snapshots ? [
    ['有记录的归档', count + ' / ' + days.length], ['单份最多', fmt(peak?.usage)],
    ['最早一份',fmt(days[0]?.usage)], ['最新一份',fmt(newest?.usage)]
  ] : [
    ['有记录的合计', fmt(sum)], ['日均用量', fmt(average)], ['单日最多', fmt(peak?.usage)],
    ['有记录的天数', count + ' / ' + days.length]
  ]);
  const graph = elem('div', '', 'tr2-days');
  const peakText = peak && peak.usage > 0 ? (snapshots ? '归档 #' + peak.id : peak.date) + ' 用量最高' : count ? '有记录的数值均为零' : '此范围没有记录';
  graph.setAttribute('role', 'img');
  graph.setAttribute('aria-label', (snapshots ? '每份存档用量。' : '每天的用量。') + peakText + '。具体数值可展开下表。');
  const detail = elem('details', '', 'tr2-help');
  detail.append(elem('summary', '展开逐日明细'));
  const tableBox = elem('div', '', 'tr-table'), table = elem('table');
  const head = table.createTHead().insertRow();
  for (const name of ['日期', '用量', '字节数']) {
    const th = elem('th', name);
    th.scope = 'col';
    head.append(th);
  }
  const rows = table.createTBody();
  if (mode === 'line') lineGraph(graph, days, peak, ns);
  for (const item of days) {
    const value = item.usage;
    if (mode !== 'line') {
      const bar = elem('div', '', 'tr2-day');
      const fill = elem('span');
      if (value == null) bar.classList.add('tr2-missing');
      else if (value > 0) fill.style.height = Math.max(1, value * 100 / peak.usage) + '%';
      else bar.classList.add('tr2-zero');
      bar.title = (snapshots ? '#' + item.id + ' · ' : '') + item.date + ' · ' + (value == null ? '缺少记录' : fmt(value));
      bar.append(fill);
      graph.append(bar);
    }
    if (snapshots) continue;
    const tr = rows.insertRow();
    for (const text of [item.date, value == null ? '缺少记录' : fmt(value), value ?? '—']) tr.insertCell().textContent = text;
  }
  const axis = elem('div', '', 'between tr-small');
  axis.append(elem('span', days[0]?.date), elem('span', peakText), elem('span', days[days.length - 1]?.date));
  tableBox.append(table);
  detail.append(tableBox);
  box.replaceChildren(stats, graph, axis);
  if (!snapshots) box.append(detail);
}
function rangeText(first, last) {
  return first === last ? first : first + ' 至 ' + last;
}
function deltaLabel(bytes, fmt) {
  if (bytes == null) return '成员不同，无法直接比较';
  return bytes === 0 ? '与对照相同' : '比对照' + (bytes > 0 ? '多 ' : '少 ') + fmt(Math.abs(bytes));
}
function frameLabel(item) {
  if (item.time == null) return item.category + ' · ' + item.rows.length + ' 台';
  return '#' + item.id + ' · ' + item.day + ' · ' + item.category + (item.author ? ' · 来源 ' + item.author : '');
}
function bookAdvice(kind) {
  if (kind === 'engine') return '引擎累计读数只取文件内的计数，不能代表当前加历次重计归档。速率与连接数只代表采样时刻，按这两项排序时需要全部组员都有对应读数，缺项排在最后。';
  if (kind === 'stats') return '有引擎窗口标志时采用原累计量，否则按累计量加当前量计算。首末出现和速率来自旧记录。';
  if (kind === 'supplement') return '这里只分析旧引擎补账文件。与其他统计可能重复，请勿相加。';
  if (kind === 'snapshots') return '每次只统计选中的一份。归档之间可能重叠，差异不代表新增流量。只对比成员相同的组。';
  return '仅累计所选日期有记录的终端，不把整机量、路由器或其他来源加入排行。';
}

function readFailure(page, error) {
  const known = [
    '普通应用权限读取失败，未用其他权限重试。', '当前进程不是预期的普通应用身份，已拒绝读取。',
    '文件读取失败或超过限制。', '未取得完整原件。请改用本地文件，勿修改文件权限。',
    '登录过期或接口拒绝访问。', '当前权限或接口不支持此次操作。', '返回内容过大。',
    '宿主没有提供接入列表。', '没有取得可核对的按日记录。', '日历记录重复或超出范围，请核对时区。',
    '未读到所需数据。可能未授权、接口不兼容或连接中断。', '会话已改变，已忽略返回结果。'
  ];
  if (known.includes(error?.message)) return error.message;
  if (page === 'legacy') return '无法读取完整文件。可能没有旧记录、权限不足或宿主不兼容。可改用本地副本。';
  if (page === 'usage') return '没有取得整机日账。请检查登录、日期和统计权限。';
  return '接入清单读取失败。请检查登录与宿主接口支持情况。';
}

/** 用户点击并确认才读取宿主。挂起请求和原始身份展示都在切换时失效。 */
export function mountTrafficExtras(root, kit, fmt, stamp, go) {
  const n = Object.fromEntries([...root.querySelectorAll('[data-trx]')].map(el => [el.dataset.trx, el]));
  if (!n.stationsRead) return null;
  const svgNamespace = root.querySelector('svg').namespaceURI;
  let alive = true, revision = 0, busy = '', here = '', hostTask = false;
  let shown = '', timer = null, lastAuth = false;
  let stations = null, usage = null, book = null, sourceHost = false;
  let stationPage = 0, groupsPage = 0, stationVisible = [], filtered = [], ranked = [], comparison = new Map();
  let frame = null, period = null, series = null, trend = null;
  let edits = emptyEdits(), history = [], notes = new Map();
  const checked = new Set();
  const hiddenFrames = new Set(), markedFrames = new Set();
  let matchingFrames = [], snapView = null, rollup = null;
  let importedNames = new Map(), suggestions = [];
  const access = () => {
    try { return kit.isLoggedIn?.() === true; }
    catch { return false; }
  };
  const synthetic = kit.simulation === true;
  const demoText = synthetic ? '演示数据 · ' : '';
  const belongs = (page, token) => alive && here === page && token === revision && !document.hidden && !root.closest('[hidden]');
  const methods = { stations: 'readStations', usage: 'readUsage', legacy: 'readTrafficFile' };
  function state(page, message = '', warn = false) {
    const e = n[page + 'State'];
    e.textContent = message;
    e.classList.toggle('tr-warn', warn);
    e.hidden = !message;
  }
  function buttons() {
    const loggedIn = access();
    lastAuth = loggedIn;
    for (const page of screenNames) {
      const can = typeof kit[methods[page]] === 'function';
      const btn = n[page + 'Read'];
      btn.disabled = !!busy || !can || !loggedIn;
      const reason = !can ? '当前宿主未提供这个读取接口。' : !loggedIn ? '请先在 UFI 登录，再手动读取。' : '';
      btn.title = reason;
      const e = n[page + 'State'];
      const notice = n[page + 'Notice'];
      notice.hidden = !reason;
      notice.textContent = reason + (reason && page === 'legacy' ? '仍可导入本地文件。' : '');
      if (!e.dataset.user) state(page, synthetic ? '演示环境，宿主只提供虚构数据。' : '');
    }
    n.legacyChoose.disabled = !!busy;
    n.companionPick.disabled = !!busy;
    n.stationsReveal.disabled = !loggedIn;
    n.legacyReveal.disabled = sourceHost && !loggedIn;
  }
  function info(page, message, warn = false) {
    n[page + 'State'].dataset.user = '1';
    state(page, message, warn);
  }
  function task(page, callback, host = false) {
    return async () => {
      if (busy || !belongs(page, revision)) return;
      if (host && (!access() || typeof kit[methods[page]] !== 'function')) {
        info(page, '当前未登录或宿主不支持。原有数据不变。', true);
        return;
      }
      const mark = revision;
      busy = page;
      hostTask = host;
      buttons();
      const valid = () => belongs(page, mark) && (!host || access());
      const ask = async (title, message, button) => valid() && !!(await kit.confirm(title, message, button)) && valid();
      try { await callback(valid, ask); }
      catch (error) {
        if (valid()) {
          const fallback = host ? readFailure(page, error) : '操作未完成，请重新选择完整文件或检查浏览器权限。';
          info(page, (error instanceof LedgerError ? error.message : fallback) + ' 原有数据不变。', true);
        }
      } finally {
        if (mark === revision && alive) {
          if (host && !access()) info(page, '登录状态已变，已丢弃返回结果。', true);
          busy = '';
          hostTask = false;
          buttons();
        }
      }
    };
  }
  const click = (id, page, fn, host = false) => on(n[id], 'click', task(page, fn, host));
  async function exportFile(page, ask, name, body, description) {
    const token = revision;
    if (!await ask('导出本地 CSV？', description + ' 不包含设备名称、备注、地址和文件标签。文件仅供查看，请私密保管。', '导出 CSV')) return;
    if (!belongs(page, token)) return;
    const ok = kit.download(name, body, 'text/csv;charset=utf-8');
    if (ok === false) {
      info(page, '下载未能发起，现有分析保留。', true);
      kit.toast('下载未能发起。', 'warn');
    } else info(page, '请在浏览器下载记录中核对 CSV。');
  }
  function revealButton(page) {
    const visible = shown === page;
    const e = n[page + 'Reveal'];
    e.textContent = visible ? '立即隐藏名称和地址' : '临时查看名称和地址';
    e.setAttribute('aria-pressed', String(visible));
    n[page + 'Search'].placeholder = visible ? '编号、备注、名称或地址' : '输入编号或本页备注';
  }
  function mask(redraw = true) {
    if (timer != null) clearTimeout(timer);
    timer = null;
    if (!shown) return;
    const page = shown;
    shown = '';
    n[page + 'Search'].value = '';
    revealButton(page);
    if (redraw) {
      if (page === 'stations') paintStations(stationPage);
      else {
        frameText();
        showRank(groupsPage);
      }
    }
  }
  for (const page of ['stations', 'legacy']) {
    click(page + 'Reveal', page, async (valid, ask) => {
      if (shown === page) { mask(); return; }
      if (!await ask('临时显示原始信息？', '设备名称、MAC、IP 或旧归档标签会直接出现在屏幕上。请避开旁观者和录屏。45 秒或切换页面后自动隐藏。', '显示 45 秒')) return;
      if (!valid() || (page === 'stations' || sourceHost) && !access()) return;
      shown = page;
      revealButton(page);
      if (page === 'stations') paintStations(stationPage);
      else { frameText(); showRank(groupsPage); }
      timer = setTimeout(() => { if (alive) mask(); }, 45000);
    });
  }
  function pageItems(page, items, requested) {
    const pages = Math.max(1, Math.ceil(items.length / maxPage));
    const index = Math.max(0, Math.min(requested, pages - 1));
    n[page + 'Page'].textContent = items.length + ' 条结果 · 第 ' + (index + 1) + ' / ' + pages + ' 页';
    n[page + 'Pager'].hidden = pages === 1;
    n[page + 'Prev'].disabled = index === 0;
    n[page + 'Next'].disabled = index + 1 >= pages;
    const start = index * maxPage;
    return { visible: items.slice(start, start + maxPage), index, start };
  }

  function stationControls() {
    n.stationsLink.value = '';
    n.stationsChange.value = 'current';
    n.stationsSearch.value = '';
  }
  function paintStations(page = 0) {
    n.stationsOut.hidden = !stations;
    n.stationsRows.replaceChildren();
    if (!stations) { stationVisible = []; return; }
    const reveal = shown === 'stations';
    const { rows, count, added, left, compared, complete, unidentified } = stations;
    metrics(n.stationsStats, [
      ['本次清单', count + ' 台'], ['本次新增', compared ? added + ' 台' : '—'],
      ['本次未见', compared ? left + ' 台' : '—'], ['缺少有效地址', unidentified + ' 台']
    ]);
    n.stationsNote.textContent = (complete ? '' : '宿主只给出部分接入类型，本次不比较。') +
      '同一硬件地址合并为一台，地址缺失时单列。新旧变化只比较连续两次完整清单的有效地址。备注仅在本页按地址沿用，离开后可能丢失。';
    const link = n.stationsLink.value, change = n.stationsChange.value;
    stationVisible = rows.filter(r => (!link || r.links.includes(link)) &&
      (change === 'all' || (change === 'current' ? r.change !== 'left' : r.change === change)) &&
      searchMatch(n.stationsSearch.value, r.id, r.note, [r], reveal));
    const { index, visible } = pageItems('stations', stationVisible, page);
    stationPage = index;
    n.stationsExport.disabled = !stationVisible.length;
    const changes = { kept: '两次均见', new: '本次新增', left: '本次未见', unknown: '未比较' };
    for (const row of visible) {
      const el = elem('div', '', 'tr-device tr2-station');
      const device = elem('strong', displayId(row.id));
      const desc = elem('div', '', 'tr-dev-body');
      const changeChip = elem('span', changes[row.change], 'chip');
      if (row.change === 'left') changeChip.classList.add('tr-warn');
      const top = elem('div', '', 'row');
      top.append(elem('strong', stationLink(row)), changeChip);
      desc.append(top);
      if (reveal) desc.append(elem('div', identity(row), 'tr2-private'));
      const note = noteInput(row.id, row.note, value => { row.note = value; });
      el.append(device, desc, note);
      n.stationsRows.append(el);
    }
    if (!visible.length) n.stationsRows.textContent = count || rows.length ? '没有符合筛选条件的设备。' : '本次清单为空。';
    n.stationsRows.scrollTop = 0;
  }
  click('stationsRead', 'stations', async (valid, ask) => {
    const msg = '将读取一次接入方式、设备名称、备注和网络地址。信息只在本页分析。' +
      (stations ? '本次会替换清单，以上次有效地址为对照。已不在上次清单中的备注会丢失。' : '');
    if (!await ask(demoText + '读取接入清单？', msg, '读取一次') || !valid()) return;
    info('stations', '正在读取本次清单…');
    const raw = await kit.readStations();
    if (!valid()) return;
    const next = parseStations(raw, stations);
    mask(false);
    stations = next;
    n.stationsTime.textContent = demoText + stamp(Date.now()) + ' 读取';
    stationControls();
    paintStations();
    info('stations', next.compared ? '已按有效硬件地址对比两次清单。' : '已读取。再次读取完整清单可比较变化。');
  }, true);
  click('stationsClear', 'stations', async (valid, ask) => {
    if (!await ask('移除接入清单？', '本页的清单、对照和备注会一起删除，无法撤销。不会让设备断网。', '清空清单') || !valid()) return;
    mask(false);
    stations = null;
    stationControls();
    paintStations();
    n.stationsStats.replaceChildren();
    n.stationsTime.textContent = '';
    info('stations', '已移除本页接入清单。');
  });
  click('stationsExport', 'stations', (_, ask) =>
    exportFile('stations', ask, 'traffic-connections.csv', stationCsv(stationVisible),
      '共 ' + stationVisible.length + ' 条筛选结果，包含重新编号、接入方式和变化。'));
  click('stationsPrev', 'stations', () => paintStations(stationPage - 1));
  click('stationsNext', 'stations', () => paintStations(stationPage + 1));
  for (const key of ['stationsLink', 'stationsChange']) on(n[key], 'change', () => paintStations());
  on(n.stationsSearch, 'input', () => paintStations());

  function dates(prefix, key, anchor) {
    n[prefix + 'Preset'].value = key;
    if (key === 'custom') return;
    const { start, end } = datePreset(key, anchor);
    n[prefix + 'Start'].value = start;
    n[prefix + 'End'].value = end;
  }
  function dailyAnchor() { return book?.kind === 'daily' ? book.frames[book.frames.length - 1].day : localDay(); }
  for (const prefix of ['usage', 'daily']) {
    on(n[prefix + 'Preset'], 'change', () => {
      dates(prefix, n[prefix + 'Preset'].value, prefix === 'daily' ? dailyAnchor() : localDay());
      if (prefix === 'daily' && n.dailyPreset.value !== 'custom') applyDates();
    });
    for (const side of ['Start', 'End']) on(n[prefix + side], 'input', () => { n[prefix + 'Preset'].value = 'custom'; });
  }
  function initUsage() {
    dates('usage', '7', localDay());
    n.usageStart.max = n.usageEnd.max = localDay();
  }
  function paintUsage() {
    n.usageOut.hidden = !usage;
    n.usageChart.replaceChildren();
    if (!usage) return;
    const { days, sum, count } = usage;
    n.usageTitle.textContent = demoText + rangeText(days[0].date, days[days.length - 1].date);
    dayChart(n.usageChart, usage, fmt, n.usageStyle.value, svgNamespace);
    const zeros = days.filter(x => x.usage === 0).length;
    n.usageCaveat.textContent = !count ? '宿主未返回此范围的日账。请核对日期和统计权限。' :
      sum === 0 ? '全部已报告日期的用量均为零。请核实宿主是否拥有统计权限。' :
      (days.length - count) + ' 天缺少记录，' + zeros + ' 天报告零用量。平均值按有记录的天数计算。';
    n.usageExport.disabled = !count;
  }
  click('usageRead', 'usage', async (valid, ask) => {
    const start = n.usageStart.value, end = n.usageEnd.value;
    const list = calendarDays(start, end);
    if (end > localDay()) { info('usage', '结束日期不能晚于今天。', true); return; }
    if (!await ask(demoText + '读取整机日账？', '查询 ' + rangeText(start, end) + ' 的 ' + list.length +
      ' 天蜂窝网络统计。' + (usage ? '成功后会替换本页已有日账。' : ''), '读取一次') || !valid()) return;
    info('usage', '正在读取整机日账…');
    const raw = await kit.readUsage(start, end);
    if (!valid()) return;
    const next = parseUsage(raw, start, end);
    if (!next.count && usage?.count) {
      info('usage', '这次查询没有任何记录，保留先前日账。', true);
      return;
    }
    usage = next;
    paintUsage();
    info('usage', '此结果来自 ' + stamp(Date.now()) + ' 的一次查询。');
  }, true);
  click('usageExport', 'usage', (_, ask) =>
    exportFile('usage', ask, 'traffic-days.csv', daysCsv(usage.days), '包含查询范围内的日期、字节数和缺失标记。'));
  on(n.usageStyle, 'change', paintUsage);
  click('usageClear', 'usage', async (valid, ask) => {
    if (!await ask('清空本页日账？', '删除这次查询结果，不会修改设备中的流量记录。', '清空日账') || !valid()) return;
    usage = null;
    paintUsage();
    n.usageTitle.textContent = '';
    n.usageCaveat.textContent = '';
    info('usage', '已清空本页查询。');
  });

  function resetAnalysis() {
    edits = emptyEdits();
    history = [];
    notes = new Map();
    checked.clear();
    hiddenFrames.clear();
    markedFrames.clear();
    snapView = null;
    rollup = null;
    importedNames = new Map();
    clearSuggestions();
    n.companionState.textContent = '';
    n.companions.open = false;
    n.companionKind.value = 'names';
    n.companionClear.hidden = true;
    n.companionFile.value = '';
    clearAnonymous(n.legacyText);
    matchingFrames = [];
    filtered = [];
    ranked = [];
    comparison = new Map();
    frame = period = series = trend = null;
    n.legacySearch.value = '';
    n.legacyOrder.value = 'total';
    n.legacyFilter.value = '';
    n.legacyRows.replaceChildren();
    n.dailyChart.replaceChildren();
    n.snapChart.replaceChildren();
    n.snapMonths.replaceChildren();
    n.rollupRows.replaceChildren();
    n.snapWho.replaceChildren();
    n.snapBrowse.open = false;
    n.frameInfo.textContent = '';
    n.legacyTitle.textContent = '';
    n.legacySource.textContent = '';
    n.advancedSource.textContent = '';
    n.legacyWarnings.textContent = '';
    n.engineStats.replaceChildren();
    n.legacyTotal.textContent = '';
    n.legacyShare.textContent = '';
    n.legacyCount.textContent = '';
    n.dailyNote.textContent = '';
    for (const key of ['dailyRange','snapCount','rollupState','legacyEdits','legacyPage','legacyExplain']) n[key].textContent = '';
    for (const key of ['dailyStart','dailyEnd','snapStart','snapEnd']) n[key].value = '';
    for (const key of ['snapAuthor','snapCategory','legacyOrder','legacyFilter']) n[key].replaceChildren();
    n.dailyWho.replaceChildren();
    n.frame.replaceChildren();
    n.compare.replaceChildren();
  }
  function clearSuggestions() {
    suggestions = [];
    n.similarSet.replaceChildren();
    n.similarState.textContent = '';
    n.similarOut.hidden = true;
  }
  function groupLabel(ids) {
    return ids.slice(0,6).map(i => displayId(i)).join('、') + (ids.length > 6 ? '等 ' + ids.length + ' 组' : '');
  }
  function setExtraNames(names) {
    mask(false);
    importedNames = names;
    for (const item of book.frames) for (const row of item.rows) row.extraName = names.get(row.id) || '';
    n.companionClear.hidden = !names.size;
    clearSuggestions();
    frameText();
    showRank(groupsPage);
  }
  function helperMsg(message, warn = false) {
    n.companionState.textContent = message;
    n.companionState.classList.toggle('tr-warn',warn);
  }
  on(n.companionPick, 'click', () => {
    if (book && !busy && belongs('legacy',revision)) n.companionFile.click();
  });
  on(n.companionFile, 'change', () => {
    const file = n.companionFile.files?.[0];
    n.companionFile.value = '';
    if (!file || !book || busy || !belongs('legacy',revision)) return;
    const kind = n.companionKind.value;
    return task('legacy',async (valid,ask) => {
      try {
        if (!file.size || file.size > LEGACY_LIMIT) throw new LedgerError('配套表应为 1 MiB 以内的完整 JSON。');
        const text = await file.text();
        if (!valid()) return;
        const proposal = parseCompanion(text,kind,book,edits);
        const summary = '匹配 ' + proposal.matched + ' 条，忽略 ' + proposal.ignored + ' 条。';
        if (kind === 'names') {
          const ok = await ask('载入旧名称表？', summary + '只在临时显示身份时展示。' +
            (importedNames.size ? '将替换上次导入的配套名称。' : '') + '本页手写备注不变。','载入名称');
          if (!valid()) return;
          if (!ok) { helperMsg('已取消，原名称不变。'); return; }
          setExtraNames(proposal.names);
          helperMsg(summary + '配套名称默认隐藏，未改动设备。');
        } else {
          const next = applyAliases(edits,proposal.groups);
          const preview = proposal.groups.slice(0,3).map(groupLabel).join(' / ');
          const extra = proposal.groups.length > 3 ? ' 等 ' + proposal.groups.length + ' 组' : '';
          const ok = await ask('应用旧地址归并表？', summary + '将按原映射合并 ' + preview + extra +
            '。请确认与当前报表来自同一设备。仅在本页应用，可整体撤销。' +
            (history.length >= 20 ? '将移除最早一步撤销记录。' : ''),'应用归并表');
          if (!valid()) return;
          if (!ok) { helperMsg('已取消，原分组不变。'); return; }
          revise(next);
          helperMsg(summary + '已在本页按归并表合并。');
        }
      } catch (error) {
        if (valid()) helperMsg((error instanceof LedgerError ? error.message : '配套表读取失败。') + ' 原分析未变。', true);
      }
    })();
  });
  click('companionClear','legacy',async (valid,ask) => {
    if (!await ask('移除本页配套名称？','仅移除额外导入的旧名称表。手写备注、原文件和分组不变。','移除配套名称') || !valid()) return;
    setExtraNames(new Map());
    helperMsg('已移除配套名称。');
  });
  click('similar','legacy',() => {
    suggestions = suggestGroups(book,edits,importedNames);
    n.similarState.textContent = suggestions.length ? '找到 ' + suggestions.length + ' 组线索。' : '未发现可核对的相同名称或 IPv6 记录。';
    n.similarOut.hidden = !suggestions.length;
    makeOptions(n.similarSet,suggestions.map((r,i) => [i,r.why + ' · ' + groupLabel(r.ids)]));
  });
  click('similarMerge','legacy',async (valid,ask) => {
    const item = suggestions[Number(n.similarSet.value)];
    if (!item) return;
    const next = editGroups(edits,item.ids,'merge');
    if (!await ask('这些编号确实是同一台设备？', groupLabel(item.ids) + '，' + item.why +
      '。不同设备也可能重名或共用地址。合并会影响报表全部日期，确认后才处理。' +
      (history.length >= 20 ? '将移除最早一步撤销记录。' : ''),'确认是同一台') || !valid()) return;
    revise(next);
    helperMsg('已按所选线索合并，可在逐台排行撤销。');
  });
  function customWarnings() {
    if (!book) return;
    const warnings = [...book.warnings];
    if (book.kind === 'engine' && book.sampled && Date.now() - book.sampled > 120000 &&
        !warnings.some(s => s.includes('2 分钟'))) warnings.push('采样已超过 2 分钟。');
    const message = warnings.join(' ');
    if (n.legacyWarnings.textContent !== message) n.legacyWarnings.textContent = message;
    n.legacyWarnings.hidden = !message;
  }
  function frameText() {
    if (!book || book.kind !== 'snapshots' || !frame) {
      n.frameInfo.textContent = '';
      n.frameInfo.hidden = true;
      return;
    }
    const a = ['存档 ' + stamp(frame.time)];
    if (frame.from) a.push('范围 ' + rangeText(frame.from, frame.to));
    a.push('原重计标志 ' + (frame.reset === true ? '是' : frame.reset === false ? '否' : '未标注'));
    if (frame.full) a.push('原完整归档标志');
    if (frame.merged != null) a.push('原回添标志 ' + (frame.merged ? '是' : '否'));
    a.push('整机 ' + fmt(frame.wan));
    if (frame.reportedDevices != null) a.push('原设备合计 ' + fmt(frame.reportedDevices));
    if (frame.reportedUnassigned != null) a.push('原未归属 ' + fmt(frame.reportedUnassigned));
    if (shown === 'legacy') {
      if (frame.label) a.push('原标签 ' + frame.label);
      if (frame.by) a.push('原来源 ' + frame.by);
    }
    n.frameInfo.textContent = a.join(' · ');
    n.frameInfo.hidden = false;
  }
  function resetSnapFilters() {
    for (const id of ['snapStart', 'snapEnd', 'snapCategory', 'snapAuthor', 'snapReset', 'snapAge']) n[id].value = '';
    n.snapKeep.value = '90';
  }
  function chooseFrames(initial = false) {
    let items = book.frames;
    if (book.kind === 'snapshots') {
      try {
        items = filterSnapshots(book, {
          start: n.snapStart.value, end: n.snapEnd.value, category: n.snapCategory.value,
          author: n.snapAuthor.value, reset: n.snapReset.value, age:n.snapAge.value, keepDays:Number(n.snapKeep.value)
        });
        items = items.filter(item => !hiddenFrames.has(item.id));
        n.snapCount.textContent = '匹配 ' + items.length + ' / ' + book.frames.length + ' 份归档，已排除 ' +
          hiddenFrames.size + ' 份。每次只看一份，不累计重叠区间。';
      } catch (error) {
        items = [];
        n.snapCount.textContent = error instanceof LedgerError ? error.message : '请核对筛选条件。';
      }
      matchingFrames = items;
      const visibleIds = new Set(items.map(item => item.id));
      for (const id of markedFrames) if (!visibleIds.has(id)) markedFrames.delete(id);
      n.snapHideOne.disabled = !items.length;
      n.snapHideAll.disabled = !items.length;
      n.snapRestore.disabled = !hiddenFrames.size;
    }
    const want = initial ? '' : n.frame.value;
    makeOptions(n.frame, items.map(f => [f.id, frameLabel(f)]), want);
    n.framePanel.hidden = !items.length || (book.kind !== 'snapshots' && items.length <= 1);
    n.frameLabel.textContent = book.kind === 'snapshots' ? '查看哪一份' : '统计口径';
    n.compareLabel.hidden = book.kind !== 'snapshots' || items.length < 2;
    const choices = book.kind === 'snapshots' ? items.filter(f => f.id !== Number(n.frame.value)) : [];
    makeOptions(n.compare, [['', '不对照'], ...choices.map(f => [f.id, frameLabel(f)])], initial ? '' : n.compare.value);
    frame = items.find(f => f.id === Number(n.frame.value)) || null;
    paintGroups();
  }
  function applyDates() {
    if (book?.kind !== 'daily') return;
    const start = n.dailyStart.value, end = n.dailyEnd.value;
    try { calendarDays(start, end, 366); }
    catch (error) {
      n.dailyRange.textContent = (error instanceof LedgerError ? error.message : '日期不正确。') +
        (period ? ' 仍显示 ' + rangeText(period.start, period.end) + '。' : '');
      n.dailyRange.classList.add('tr-warn');
      return;
    }
    n.dailyRange.classList.remove('tr-warn');
    period = { start, end };
    n.dailyRange.textContent = '已应用 ' + rangeText(start, end) + ' · 最多 366 天';
    paintGroups();
  }
  function paintTrend() {
    if (!series) return;
    const value = n.dailyWho.value;
    const id = Number(value);
    trend = value === 'wan' ? series.wan : dayTrend(series.days, id);
    dayChart(n.dailyChart, trend, fmt, n.dailyStyle.value, svgNamespace);
    n.dailyExport.disabled = !trend.count;
    n.dailyNote.textContent = '设备趋势跟随日期、合并与排除，不受下方搜索和排序影响。整机量单列，有记录 ' +
      series.wan.count + ' 天、合计 ' + fmt(series.wan.sum) + '。缺记录不按零计算。';
  }
  function frameCheckUI() {
    n.snapHideMarked.disabled = n.snapUnmark.disabled = markedFrames.size === 0;
    n.snapMarkAll.disabled = !matchingFrames.length || markedFrames.size === matchingFrames.length;
    n.snapHideMarked.textContent = '排除勾选归档 (' + markedFrames.size + ')';
    summarizeMarked();
  }
  function summarizeMarked() {
    n.rollupRows.replaceChildren();
    rollup = null;
    n.rollupExport.disabled = true;
    if (!n.snapBrowse.open) return;
    try {
      rollup = rollupSnapshots(matchingFrames.filter(f => markedFrames.has(f.id)), edits);
    } catch (error) {
      n.rollupState.textContent = error instanceof LedgerError ? error.message : '分组统计未完成。';
      return;
    }
    n.rollupExport.disabled = false;
    n.rollupState.textContent = '共 ' + rollup.records.length + ' 个区间，' + rollup.groups.length + ' 组设备，已记录 ' +
      fmt(rollup.total) + '。' + (rollup.gaps ? '区间之间存在未覆盖日期。' : '');
    const table = elem('table');
    const head = table.createTHead().insertRow();
    for (const label of ['设备或组', '有记录区间', '上传', '下载', '合计']) {
      const th = elem('th',label);
      th.scope = 'col';
      head.append(th);
    }
    const body = table.createTBody();
    for (const group of rollup.groups) {
      const row = body.insertRow();
      for (const item of [displayId(group.id),group.coverage + ' / ' + rollup.records.length,fmt(group.up),fmt(group.down),fmt(group.total)])
        row.insertCell().textContent = item;
    }
    n.rollupRows.append(table);
  }
  function browseMonths() {
    frameCheckUI();
    if (!n.snapBrowse.open || !snapView) { n.snapMonths.replaceChildren(); return; }
    const top = n.snapMonths.scrollTop;
    const openMonths = new Set([...n.snapMonths.querySelectorAll('details[open]')].map(e => e.dataset.month));
    const byId = new Map(snapView.days.map(d => [d.id,d]));
    const groups = new Map();
    for (const item of matchingFrames) {
      const key = item.day.slice(0,7);
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(item);
    }
    const frag = document.createDocumentFragment();
    let first = true;
    for (const [month, frames] of groups) {
      const group = elem('details','', 'tr2-month');
      group.dataset.month = month;
      group.open = openMonths.size ? openMonths.has(month) : first;
      first = false;
      group.append(elem('summary',month + ' · ' + frames.length + ' 份'));
      const makeRows = () => {
        if (!group.open || group.childElementCount > 1) return;
        for (const f of frames) {
          const row = elem('div','','tr2-month-row');
          const label = elem('label','','tr-choice'), box = elem('input');
          box.type = 'checkbox';
          box.dataset.snapId = String(f.id);
          box.checked = markedFrames.has(f.id);
          on(box,'change',() => {
            if (box.checked) markedFrames.add(f.id); else markedFrames.delete(f.id);
            frameCheckUI();
          });
          label.append(box, document.createTextNode('#' + f.id + ' · ' + stamp(f.time)));
          const value = byId.get(f.id)?.usage;
          const amount = value == null ? '缺少记录' : fmt(value) + '（' + value + ' B）';
          const details = elem('span',f.category + ' · ' + amount,'tr-small');
          const view = elem('button',frame?.id === f.id ? '正在查看' : '查看排行');
          view.type = 'button';
          view.setAttribute('aria-label','查看归档 ' + f.id + ' 的排行');
          on(view,'click',() => {
            if (busy || !belongs('legacy',revision)) return;
            n.frame.value = String(f.id);
            chooseFrames();
            n.frame.scrollIntoView({block:'center'});
            n.frame.focus({preventScroll:true});
          });
          row.append(label,details,view);
          group.append(row);
        }
      };
      on(group, 'toggle', makeRows);
      makeRows();
      frag.append(group);
    }
    n.snapMonths.replaceChildren(frag);
    n.snapMonths.scrollTop = top;
  }
  function paintSnapshots() {
    if (book?.kind !== 'snapshots') return;
    n.snapTrendPanel.hidden = !matchingFrames.length;
    if (!matchingFrames.length) {
      snapView = null;
      rollup = null;
      n.rollupRows.replaceChildren();
      n.snapMonths.replaceChildren();
      n.snapChart.replaceChildren();
      return;
    }
    const who = n.snapWho.value || 'all';
    snapView = snapshotTrend(matchingFrames, edits, who);
    const options = [['all','终端合计']];
    if (snapView.wanAvailable) options.push(['wan','整机量（单独）']);
    const merged = new Set(edits.links.values());
    for (const id of snapView.ids) options.push([id,displayId(id) + (merged.has(id) ? ' · 组' : '')]);
    makeOptions(n.snapWho, options, who);
    if (n.snapWho.value !== who) snapView = snapshotTrend(matchingFrames,edits,n.snapWho.value);
    dayChart(n.snapChart, snapView, fmt, n.snapStyle.value, svgNamespace, true);
    n.snapExport.disabled = !snapView.count;
    browseMonths();
  }
  function paintGroups() {
    checked.clear();
    frameText();
    comparison = new Map();
    if (book.kind === 'daily') {
      series = rankDays(book, period.start, period.end, edits);
      ranked = series.ranked;
      const opts = [['all', '终端合计']];
      if (series.wan.count) opts.push(['wan', '整机量（单独）']);
      const merged = new Set(edits.links.values());
      for (const g of ranked) opts.push([g.id, displayId(g.id) + (merged.has(g.id) ? ' · 合并组' : '')]);
      makeOptions(n.dailyWho, opts, n.dailyWho.value);
      paintTrend();
    } else {
      if (book.kind === 'snapshots') paintSnapshots();
      ranked = frame ? rankFrame(frame, edits) : [];
      if (book.kind === 'snapshots' && n.compare.value) {
        const against = book.frames.find(f => f.id === Number(n.compare.value));
        if (against) comparison = new Map(rankFrame(against, edits).map(g => [g.id, g]));
      }
    }
    showRank();
  }
  const groupNoteId = group => {
    if (!edits.links.size) return String(group.id);
    const all = [group.id];
    for (const [id, root] of edits.links) if (root === group.id) all.push(id);
    return all.sort((a, b) => a - b).join('.');
  };
  function editUI() {
    n.legacyMerge.disabled = checked.size < 2;
    n.legacyExclude.disabled = !checked.size;
    n.legacySelect.disabled = !filtered.length || checked.size === filtered.length;
    n.legacyUnselect.hidden = !checked.size;
    n.legacyUndo.disabled = !history.length;
    n.legacyResetEdits.disabled = !edits.links.size && !edits.excluded.size;
    n.legacyEdits.textContent = '已选 ' + checked.size + ' 组 · 已并入 ' + edits.links.size + ' 个编号 · 已排除 ' +
      edits.excluded.size + ' 组 · 可撤销 ' + history.length + ' 步';
  }
  function rowDetails(g, reveal) {
    const details = elem('details', '', 'tr2-help');
    details.append(elem('summary', g.members.length > 1 ? '查看成员和各自记录' : '查看采样细节'));
    for (const r of g.members) {
      const lines = [displayId(r.id)];
      if (r.link) lines.push(r.link);
      if (book.kind === 'engine') lines.push(r.online == null ? '状态未知' : r.online ? '采样时在线' : '采样时离线');
      if (g.members.length > 1 && book.kind !== 'daily') lines.push('上传 ' + fmt(r.up), '下载 ' + fmt(r.down));
      if (r.speedUp != null || r.speedDown != null) lines.push('上传 ' + fmt(r.speedUp, true), '下载 ' + fmt(r.speedDown, true));
      if (r.tcp != null || r.udp != null || r.other != null)
        lines.push('连接数 TCP ' + (r.tcp ?? '—') + ' / UDP ' + (r.udp ?? '—') + ' / 其他 ' + (r.other ?? '—'));
      if (r.first) lines.push('首见 ' + stamp(r.first));
      if (r.last) lines.push('末见 ' + stamp(r.last));
      if (book.kind === 'stats') lines.push(r.window ? '已含窗口量' : '累计加当前');
      details.append(elem('p', lines.join(' · '), 'tr-small'));
      if (reveal && g.members.length > 1) details.append(elem('div', identity(r), 'tr2-private'));
    }
    return details;
  }
  function groupView(g, position, total, reveal) {
    const label = elem('label', '', 'tr-choice');
    const check = elem('input');
    check.type = 'checkbox';
    check.checked = checked.has(g.id);
    on(check, 'change', () => {
      if (check.checked) checked.add(g.id);
      else checked.delete(g.id);
      editUI();
    });
    const isMerged = g.members.length > 1 || groupNoteId(g).includes('.');
    label.append(check, document.createTextNode(displayId(g.id) + (isMerged ? ' · 组' : '')));
    const box = elem('div', '', 'tr-dev-body');
    const head = elem('div', '', 'between');
    const fraction = total ? 100 * g.total / total : 0;
    const primary = n.legacyOrder.value;
    const numeric = Object.prototype.hasOwnProperty.call(engineOrder, primary);
    const score = numeric ? sampledMetric(g, primary) : null;
    const badge = primary === 'id' ? '第 ' + position + ' 行' : numeric && score == null ? '无可比读数' : '第 ' + position + ' 名';
    head.append(elem('span', badge + (isMerged ? ' · 本次 ' + g.members.length + ' 个成员' : '')),
      elem('strong', fmt(g.total) + ' · ' + fraction.toFixed(1) + '%'));
    const track = elem('div', '', 'tr-bar'), fill = elem('div');
    fill.style.width = fraction.toFixed(2) + '%';
    track.append(fill);
    box.append(head, track);
    const lines = ['下载 ' + fmt(g.down), '上传 ' + fmt(g.up)];
    if (numeric) lines.unshift(engineOrder[primary] + ' ' + (primary.startsWith('speed') ? fmt(score, true) : score ?? '—'));
    if (book.kind === 'daily') lines.push('有记录 ' + g.coverage + ' 天');
    if (book.kind === 'snapshots' && n.compare.value) lines.push(deltaLabel(compareGroup(g, comparison.get(g.id)), fmt));
    const r = g.members[0];
    if (isMerged && g.members.length === 1) lines.push('本份成员 ' + displayId(r.id));
    if (g.members.length === 1 && book.kind === 'engine') {
      if (r.online != null) lines.push(r.online ? '采样时在线' : '采样时离线');
      if (!numeric && (r.speedDown != null || r.speedUp != null))
        lines.push('采样下载 ' + fmt(r.speedDown, true) + ' / 上传 ' + fmt(r.speedUp, true));
    }
    box.append(elem('div', lines.join(' · '), 'tr-small'));
    box.append(elem('div', '上传 ' + g.up + ' B · 下载 ' + g.down + ' B · 共 ' + g.total + ' B', 'only-pro tr-small'));
    if (g.members.length === 1 && reveal) box.append(elem('div', identity(r), 'tr2-private'));
    if (g.members.length > 1 || book.kind === 'engine' || book.kind === 'stats') box.append(rowDetails(g, reveal));
    const key = groupNoteId(g);
    const note = noteInput(g.id, notes.get(key) || '', value => {
      if (value) notes.set(key, value); else notes.delete(key);
    });
    const el = elem('div', '', 'tr-device');
    el.append(label, box, note);
    return el;
  }
  function showRank(page = 0) {
    if (!book) return;
    clearAnonymous(n.legacyText);
    const mode = n.legacyFilter.value, order = n.legacyOrder.value;
    const reveal = shown === 'legacy';
    filtered = ranked.filter(g => {
      if (mode === 'used' && !g.total || mode === 'zero' && g.total) return false;
      if (mode === 'online' && !g.members.some(r => r.online === true)) return false;
      if (mode === 'offline' && !g.members.every(r => r.online === false)) return false;
      if (mode === 'unknown' && !g.members.some(r => r.online == null)) return false;
      if (mode === 'lan' && !g.members.some(r => r.link === '有线')) return false;
      if (mode === 'wifi' && !g.members.some(r => r.link === 'Wi-Fi')) return false;
      if (mode === 'merged' && !groupNoteId(g).includes('.')) return false;
      return searchMatch(n.legacySearch.value, g.id, notes.get(groupNoteId(g)) || '', g.members, reveal);
    });
    filtered = orderGroups(filtered, order);
    const available = new Set(filtered.map(g => g.id));
    for (const id of checked) if (!available.has(id)) checked.delete(id);
    const total = filtered.reduce((v, g) => v + g.total, 0);
    const uploaded = filtered.reduce((v, g) => v + g.up, 0);
    n.legacyCount.textContent = '筛选结果 ' + filtered.length + ' / ' + ranked.length + ' 组 · 上下行合计';
    n.legacyTotal.textContent = filtered.length ? fmt(total) : '—';
    n.legacyShare.textContent = filtered.length ? '下载 ' + fmt(total - uploaded) + ' · 上传 ' + fmt(uploaded) : '试试放宽筛选条件';
    n.legacyExplain.textContent = '横条表示占筛选结果总用量的比例。' + bookAdvice(book.kind);
    n.legacyExport.disabled = !filtered.length;
    n.legacyCopy.disabled = !filtered.length;
    const { visible, index, start } = pageItems('legacy', filtered, page);
    groupsPage = index;
    n.legacyRows.replaceChildren(...visible.map((g, i) => groupView(g, start + i + 1, total, reveal)));
    if (!visible.length) n.legacyRows.textContent = '没有匹配项。可清除筛选，或还原分组和排除。';
    n.legacyRows.scrollTop = 0;
    editUI();
  }
  function displayBook(next, host) {
    mask(false);
    resetAnalysis();
    book = next;
    sourceHost = host;
    n.legacyOut.hidden = !book;
    if (!book) return;
    n.legacyTitle.textContent = SOURCE_TITLES[book.kind] + ' · ' + book.identities + ' 个设备编号';
    const lines = [host ? demoText + '宿主已有文件' : '本地导入', '共 ' + book.entries + ' 条设备记录'];
    if (book.sampled) lines.push('采样 ' + stamp(book.sampled));
    if (book.changed) lines.push('写入 ' + stamp(book.changed));
    if (book.kind === 'daily') lines.push('覆盖 ' + rangeText(book.frames[0].day, dailyAnchor()));
    lines.push('静态记录，非实时监控');
    n.legacySource.textContent = lines.join(' · ');
    n.advancedSource.textContent = originalFiles[book.kind];
    customWarnings();
    n.enginePanel.hidden = book.kind !== 'engine';
    n.snapshotPanel.hidden = book.kind !== 'snapshots';
    n.legacyDays.hidden = book.kind !== 'daily';
    n.framePanel.hidden = true;
    const filters = [['', '全部设备'], ['used', '用量大于零'], ['zero', '用量为零'], ['merged', '已合并的组']];
    const orders = [['total','用量最多'], ['up','上传最多'], ['down','下载最多'], ['id','编号顺序']];
    if (book.kind === 'engine') {
      filters.push(['online', '有成员在线'], ['offline', '全部离线'], ['unknown', '含未知状态']);
      if (book.frames.some(f => f.rows.some(r => r.link === 'Wi-Fi'))) filters.push(['wifi', '含无线设备']);
      if (book.frames.some(f => f.rows.some(r => r.link === '有线'))) filters.push(['lan', '含有线设备']);
      for (const [key, label] of Object.entries(engineOrder)) {
        if (book.frames.some(f => f.rows.some(r => r[key] != null))) orders.push([key, label]);
      }
      const { wan, devices, local, gap } = book.summary;
      metrics(n.engineStats, [['整机', fmt(wan)], ['终端', fmt(devices)], ['路由器自身', fmt(local)],
        ['未归属差额', gap != null && gap < 0 ? '口径冲突' : fmt(gap)]]);
    }
    makeOptions(n.legacyFilter, filters);
    makeOptions(n.legacyOrder, orders);
    if (book.kind === 'snapshots') {
      const authors = [...new Set(book.frames.map(f => f.author))].sort((a, b) => a - b);
      const categories = [...new Set(book.frames.map(f => f.category))];
      makeOptions(n.snapAuthor, [['', '全部来源'], ...authors.map(a => [a, a ? '来源 ' + a : '未标明'])]);
      makeOptions(n.snapCategory, [['', '全部类型'], ...categories.map(c => [c, c])]);
      resetSnapFilters();
    }
    if (book.kind === 'daily') {
      dates('daily', '7', dailyAnchor());
      applyDates();
    } else chooseFrames(true);
  }

  async function replaceBook(next, host, valid, ask) {
    if (!valid()) return;
    if (book) {
      const approved = await ask('替换当前逐台分析？',
        '已校验' + SOURCE_TITLES[next.kind] + '，共 ' + next.entries + ' 条设备记录。旧分析的备注、合并、排除和撤销历史会清空，无法找回。原文件不会修改。',
        '替换分析');
      if (!valid()) return;
      if (!approved) { info('legacy', '已取消替换，原分析保留。'); return; }
    }
    displayBook(next, host);
    info('legacy', '已分析' + SOURCE_TITLES[next.kind] + '。默认隐藏名称和地址。' + (host ?
      '本次由宿主读取，UFI 可能记录完整原始内容，包括名称、MAC、IP 和用量。' :
      '选中的本地文件仅在本页分析，不上传。'), host);
  }
  click('legacyRead', 'legacy', async (valid, ask) => {
    const kind = n.legacyKind.value;
    if (!HOST_SOURCES.includes(kind)) return;
    const message = '只用同包普通应用权限读取一份已有的' + SOURCE_TITLES[kind] +
      '。UFI 可能记录完整原始内容，包括名称、MAC、IP 和用量。默认建议使用本地副本。没有文件或权限将停止，绝不提权。';
    if (!await ask(demoText + '授权读取这一份？', message, '仅本次读取') || !valid()) return;
    info('legacy', '正在单次读取' + SOURCE_TITLES[kind] + '…');
    const file = await kit.readTrafficFile(kind);
    if (!valid()) return;
    if (!file || !Number.isSafeInteger(file.mtime) || !file.text) throw new LedgerError('宿主未返回完整文件及写入时间。');
    const next = parseLegacy(file.text, kind, file.mtime);
    await replaceBook(next, true, valid, ask);
  }, true);
  on(n.legacyChoose, 'click', () => {
    if (!busy && belongs('legacy', revision)) n.legacyFile.click();
  });
  on(n.legacyCsv, 'click', () => { if (!busy && belongs('legacy', revision)) go('report'); });
  on(n.legacyFile, 'change', () => {
    const file = n.legacyFile.files?.[0];
    n.legacyFile.value = '';
    if (!file || busy || !belongs('legacy', revision)) return;
    return task('legacy', async (valid, ask) => {
      if (!file.size || file.size > LEGACY_LIMIT) throw new LedgerError('请选择非空、1 MiB 以内的旧版 JSON。');
      if (/(?:^|[._\s(-])traffic_device_limits(?:$|[._\s(-])/i.test(file.name))
        throw new LedgerError('这是旧限速文件，请到“支持范围”选择“旧限速核对”。');
      info('legacy', '正在本页校验文件…');
      const text = await file.text();
      if (!valid()) return;
      await replaceBook(parseLegacy(text), false, valid, ask);
    })();
  });
  click('legacyClear', 'legacy', async (valid, ask) => {
    if (!await ask('移除本页逐台分析？', '本份数据、备注、分组和排除记录会从本页移除。无法撤销，不会更改原文件。', '移除分析') || !valid()) return;
    displayBook(null, false);
    info('legacy', '已移除本页逐台分析。');
  });

  for (const key of ['snapCategory', 'snapAuthor', 'snapStart', 'snapEnd', 'snapReset', 'snapAge', 'snapKeep', 'frame'])
    on(n[key], 'change', () => { if (book) chooseFrames(); });
  click('snapResetFilters', 'legacy', () => { resetSnapFilters(); chooseFrames(); });
  for (const key of ['snapHideOne', 'snapHideAll','snapHideMarked']) {
    click(key, 'legacy', async (valid, ask) => {
      const remove = key === 'snapHideOne' ? [frame] : key === 'snapHideMarked' ?
        matchingFrames.filter(f => markedFrames.has(f.id)) : [...matchingFrames];
      if (!remove.length || !remove[0]) return;
      if (!await ask('排除 ' + remove.length + ' 份归档？', '仅在本页隐藏这些归档，可用“恢复已排除归档”全部恢复。原文件不变。', '排除归档') || !valid()) return;
      remove.forEach(f => hiddenFrames.add(f.id));
      chooseFrames();
    });
  }
  click('snapRestore', 'legacy', async (valid, ask) => {
    if (!hiddenFrames.size || !await ask('恢复已排除的归档？', '将 ' + hiddenFrames.size + ' 份归档放回本页列表。保留当前日期和来源筛选。', '恢复归档') || !valid()) return;
    hiddenFrames.clear();
    chooseFrames();
  });
  on(n.snapBrowse,'toggle',browseMonths);
  on(n.snapWho,'change',paintSnapshots);
  on(n.snapStyle,'change',paintSnapshots);
  click('snapMarkAll','legacy',() => {
    for (const item of matchingFrames) markedFrames.add(item.id);
    browseMonths();
  });
  click('snapUnmark','legacy',() => { markedFrames.clear(); browseMonths(); });
  click('snapExport','legacy',(_, ask) => exportFile('legacy',ask,'traffic-per-snapshot.csv',
    snapshotCsv(snapView.days),'导出逐份趋势，含存档日期、时间、类别及所选口径的字节数，不把各份记录合计。'));
  click('rollupExport','legacy',(_, ask) => exportFile('legacy',ask,'traffic-interval-totals.csv',
    rollupCsv(rollup),'仅导出勾选的互不重叠日期区间和终端累计字节，不包含当前活动窗口。'));
  on(n.compare, 'change', () => { if (book) paintGroups(); });
  on(n.dailyWho, 'change', paintTrend);
  on(n.dailyStyle, 'change', paintTrend);
  click('dailyApply', 'legacy', applyDates);
  click('dailyExport', 'legacy', (_, ask) => exportFile('legacy', ask, 'traffic-trend.csv', daysCsv(trend.days),
    '仅导出当前趋势的日期、字节数和缺失标记，不含整份报表。'));
  function currentRankingCsv() {
    const from = period?.start || frame?.from || frame?.day;
    const to = period?.end || frame?.to || frame?.day;
    return groupsCsv(filtered, book.kind, frame?.category || '日账', from, to);
  }
  function rankingNote() {
    return '包含当前筛选的 ' + filtered.length + ' 组、来源类别、日期和用量。按当前顺序重新编号，覆盖所有分页，不受勾选影响。';
  }
  click('legacyExport', 'legacy', (_, ask) => exportFile('legacy', ask, 'traffic-ranking.csv', currentRankingCsv(), rankingNote()));
  click('legacyCopy','legacy',valid => copyAnonymous(n.legacyText,kit,currentRankingCsv(),rankingNote(),valid));
  function filterChanged() {
    checked.clear();
    showRank();
  }
  on(n.legacyFilter, 'change', filterChanged);
  on(n.legacySearch, 'input', filterChanged);
  on(n.legacyOrder, 'change', () => showRank());
  click('legacyPrev', 'legacy', () => showRank(groupsPage - 1));
  click('legacyNext', 'legacy', () => showRank(groupsPage + 1));
  click('legacySelect', 'legacy', () => {
    for (const g of filtered) checked.add(g.id);
    showRank(groupsPage);
  });
  click('legacyUnselect', 'legacy', () => {
    checked.clear();
    showRank(groupsPage);
  });
  function revise(next) {
    clearSuggestions();
    helperMsg(importedNames.size ? '已载入 ' + importedNames.size + ' 项配套名称。' : '');
    history.push(edits);
    if (history.length > 20) history.shift();
    edits = next;
    paintGroups();
  }
  for (const operation of ['merge', 'exclude']) {
    const merge = operation === 'merge';
    click(merge ? 'legacyMerge' : 'legacyExclude', 'legacy', async (valid, ask) => {
      const next = editGroups(edits, checked, operation);
      const verb = merge ? '合并' : '排除';
      const consequence = merge ? '各成员将按同一设备合计，新组可单独备注。' : '所选组将从本页统计、排行和导出中移除。';
      const note = history.length === 20 ? ' 最早一步将不再能撤销。' : '';
      if (!await ask(verb + '已选 ' + checked.size + ' 组？', consequence + '影响当前报表的所有日期和归档，不修改原文件。' + note, verb) || !valid()) return;
      revise(next);
      info('legacy', '已在本页' + verb + '，可撤销。');
    });
  }
  click('legacyUndo', 'legacy', async (valid, ask) => {
    if (!history.length || !await ask('撤销上一步分组操作？', '仅撤销上一步合并、排除或还原。不撤销备注、筛选、读取与导出。', '撤销上一步') || !valid()) return;
    edits = history.pop();
    clearSuggestions();
    helperMsg('已撤销上一步分组操作。配套名称不受影响。');
    paintGroups();
    info('legacy', '已撤销上一步分组操作。');
  });
  click('legacyResetEdits', 'legacy', async (valid, ask) => {
    if (!await ask('还原分组与排除？', '恢复文件中的原始分组，重新计入所有已排除的设备。原组备注仍按编号保留。' +
        (history.length === 20 ? '最早一步将不再能撤销。' : ''), '还原') || !valid()) return;
    revise(emptyEdits());
    info('legacy', '已还原原始分组和被排除的设备。');
  });

  function conceal() {
    revision++;
    if (hostTask) kit.cancel?.();
    clearAnonymous(n.legacyText);
    if (busy) info(busy, '已结束待处理操作。未完成的结果不会应用。');
    busy = '';
    hostTask = false;
    mask();
    buttons();
  }
  function update() {
    const logged = access();
    if (!logged && (hostTask || shown && (lastAuth || shown === 'stations' || sourceHost))) conceal();
    if (logged !== lastAuth) buttons();
    if (here === 'legacy' && book?.kind === 'engine') customWarnings();
  }
  function reset() {
    conceal();
    n.usageStyle.value = n.dailyStyle.value = n.snapStyle.value = 'bar';
    initUsage();
    if (usage) paintUsage();
    stationControls();
    if (stations) paintStations();
    n.legacyKind.value = 'engine';
    if (book) {
      n.legacySearch.value = '';
      n.legacyFilter.value = '';
      n.legacyOrder.value = 'total';
      n.dailyWho.value = n.snapWho.value = 'all';
      markedFrames.clear();
      if (book.kind === 'daily') {
        dates('daily', '7', dailyAnchor());
        applyDates();
      } else {
        resetSnapFilters();
        chooseFrames(true);
      }
    }
  }
  // 由外围会话守卫在确认失效时调用。隐藏、折叠与模式切换都不会走这条路径。
  function logout() {
    if (!alive) return;
    const hadHostBook = sourceHost || busy === 'legacy' && hostTask;
    const notice = '宿主会话已失效，已清除本页从后台读取的记录。';
    conceal();
    stations = null;
    usage = null;
    stationPage = 0;
    stationControls();
    paintStations();
    paintUsage();
    n.stationsStats.replaceChildren();
    for (const key of ['stationsTime','stationsNote','stationsPage','usageTitle','usageCaveat']) n[key].textContent = '';
    info('stations',notice,true);
    info('usage',notice,true);
    if (sourceHost) displayBook(null,false);
    if (hadHostBook) info('legacy',notice + (book ? '已保留你自行导入的本地报表。' : ''),true);
    buttons();
  }
  initUsage();
  lastAuth = access();
  buttons();
  return {
    update, conceal, reset, logout,
    show(name) {
      here = name;
      if (name === 'usage') n.usageStart.max = n.usageEnd.max = localDay();
      update();
    },
    destroy() {
      alive = false;
      revision++;
      if (hostTask) kit.cancel?.();
      hostTask = false;
      mask(false);
      book = stations = usage = null;
      stationVisible = [];
      resetAnalysis();
      n.legacyFile.value = '';
      n.stationsRows.replaceChildren();
      n.stationsSearch.value = '';
      n.usageChart.replaceChildren();
    }
  };
}
