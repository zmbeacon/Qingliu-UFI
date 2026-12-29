// 仅供匿名化后的 CSV 使用。没有读取剪贴板、自动复制或把内容发送到宿主的路径。
export function clearAnonymous(box) {
  box.hidden = true;
  box.replaceChildren();
}
export async function copyAnonymous(box, kit, csv, description, valid) {
  const content = csv.replace(/^\uFEFF/, '');
  if (!content || /(?:^|[,\r\n])\s*[=+\-@]/.test(content)) {
    kit.toast('无法复制这些字段，请先核对本页数据。', 'warn');
    return;
  }
  if (!valid() || !await kit.confirm('复制匿名 CSV？',
    description + ' 只含重新编号后的用量及统计口径，不含名称、地址或备注。复制会覆盖剪贴板原有内容，其他应用可能读取。', '确认复制') || !valid()) return;
  clearAnonymous(box);
  try {
    if (typeof navigator.clipboard?.writeText === 'function') {
      await navigator.clipboard.writeText(content);
      if (valid()) kit.toast('已复制匿名 CSV。请妥善保管剪贴板内容。', 'ok');
      return;
    }
  } catch {}
  if (!valid()) return;
  const hint = document.createElement('p');
  hint.className = 'muted';
  hint.textContent = '浏览器未允许直接复制。下方已选中匿名文本，可按 Ctrl+C 或长按复制，也可使用上方的 CSV 导出。';
  const area = document.createElement('textarea');
  area.readOnly = true;
  area.spellcheck = false;
  area.autocomplete = 'off';
  area.setAttribute('aria-label','匿名 CSV 文本');
  area.value = content;
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '收起文本';
  close.addEventListener('click',() => clearAnonymous(box));
  box.replaceChildren(hint, area, close);
  box.hidden = false;
  area.focus();
  area.select();
  area.setSelectionRange(0, content.length);
}
