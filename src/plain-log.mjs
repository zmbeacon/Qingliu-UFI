export const LOG_LIMIT=2097152
const problem=message=>({ok:false,message})
// 仅解释已保存的纯文本。不会执行正文、保留设备身份或推断当前状态。
export const trafficLogTags = new Map([
  ['ACTION','操作记录'],['CHECK','检查记录'],['CMD','命令记录'],['DIAG','诊断记录'],
  ['ENGINE','引擎记录'],['ERR','异常记录'],['INIT','启动记录'],['LIMIT','限速记录'],
  ['MAINT','维护记录'],['STATS','统计记录'],['SYNC','同步记录'],['WARN','提醒记录']
])
function logTag(raw){
  const tag=/^\s*(?:\[[0-9][^\]\r\n]{0,62}\][ \t]+)?\[([A-Z]{3,6})\](?=[ \t]|$)/.exec(raw)?.[1]
  return trafficLogTags.has(tag)?tag:''
}
function isReport(text){
  // 识别原导出标题、截断提示、内页分段、收尾、九列明细表头等已知标记。
  return /设备流量监控[ \t·•\-]*诊断包|诊断包(?:超限|结束)|^[\uFEFF \t]*[-=]{3,}[ \t]*(?:[⓪①②③④⑤⑥⑦⑧⑨⑩][ \t]|限速专项诊断)|KANO_TRAFFIC[ \t]+CSV[ \t]*导出|名称[", \t]+MAC[", \t]+IP[", \t]+周期上行\(B\)|周期下行\(B\)[", \t]+周期合计\(B\)/im.test(text.replace(/^[\s\uFEFF]+/,''))
}
export function parseLog(text) {
  if(typeof text!=='string'||text.length>LOG_LIMIT||new TextEncoder().encode(text).length>LOG_LIMIT)return problem('日志超过 2 MiB，请先截取其中一段。')
  if(!text.trim()||text.includes('\u0000'))return problem('请选择非空的 UTF-8 文本日志。')
  if(isReport(text))return problem('这看起来是诊断包或流量报表。这里只接收纯文本日志。请另选单独保存的日志文件。')
  const rows=text.split(/\r\n?|\n/,50001)
  if(rows.length>50000)return problem('一次最多读取 50,000 行日志，请分段读取。')
  if(!rows[rows.length-1])rows.pop()
  const totals={error:0,warn:0,info:0}
  const samples=rows.map((raw,index)=>{
    const tag=logTag(raw)
    const body=raw.replace(/(?:失败|错误|异常)(?:次数|数量|数|计数)?[ \t=：:]{0,12}0(?!\d)/g,'')
    const level=tag==='ERR'?'error':tag==='WARN'?'warn':
      /\b(?:fatal|error|panic|fail(?:ed|ure)?)\b|错误|失败|报错|故障|假死/i.test(body)?'error':
      /\b(?:warn(?:ing)?|timeout|timed out)\b|超时|警告|⚠/i.test(body)?'warn':'info'
    const category=tag?trafficLogTags.get(tag):/timeout|timed out|超时/i.test(raw)?'等待超时':
      /\bdns\b|解析/i.test(raw)?'域名解析':
      /permission|denied|权限/i.test(raw)?'权限提示':
      /start|initializ|启动/i.test(raw)?'启动信息':
      /tcp|udp|dial|连接/i.test(raw)?'网络连接':'其他记录'
    totals[level]++
    return {number:index+1,category,level,tag}
  })
  return {ok:true,samples,totals}
}
export const levels = new Map([['info','一般'],['warn','提醒'],['error','异常']])
const explanations=new Map([
  ['限速记录','日志只反映当时记录，无法证明现在存在限速或规则已生效。'],
  ['引擎记录','对照前后记录的时间与类别。日志不能核实当前引擎是否在运行。'],
  ['异常记录','按行号到自己保存的文件中查看上下文，请勿公开原文。'],
  ['提醒记录','请核对当时的统计时段和前后记录。单条提醒不能证明发生流量损失。'],
  ['同步记录','可检查相邻记录的时间，不能用离线日志补齐遗漏的用量。'],
  ['等待超时','先看相邻日志，确认失败是否集中在同一时段。'],
  ['域名解析','先对照文件中的 DNS 设置，检查上游地址是否拼写正确。'],
  ['权限提示','不要为消除提示而扩大权限。先确认是哪个文件或功能受限。'],
  ['启动信息','请核对更早的日志。不根据一条启动消息判断服务在线。'],
  ['网络连接','请对照连接发生的时段和相邻记录，确认是否是同一时段的中断。']
])
export function logHint(info){
  if(!info?.ok)return ''
  const counts=new Map()
  for(const {level,category} of info.samples){
    if(level==='info'||!explanations.has(category))continue
    counts.set(category,(counts.get(category)||0)+1)
  }
  if(!counts.size)return info.totals.warn+info.totals.error
    ?'有提醒或异常，但关键词不足以归类。请按行号在原始日志中核对。'
    :'未发现常见的异常关键词。静态日志不能证明当前服务正常。'
  const [label,count]=[...counts.entries()].sort((a,b)=>b[1]-a[1])[0]
  return '整份日志的提醒与异常中，“'+label+'”相关记录有 '+count+' 条。'+explanations.get(label)
}
export function logSummary(info){
  if(!info?.ok)return ''
  return ['原文行号\t级别（关键词估计）\t类别',...info.samples.map(x=>x.number+'\t'+levels.get(x.level)+'\t'+x.category)].join('\n')
}
