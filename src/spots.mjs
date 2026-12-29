// Compare cache samples only. A window never straddles a technology/band change.
// Nothing here refreshes the host, starts a timer or infers actual bandwidth.
import {comparisonCsv,compareSpots,format} from './data.mjs'
const N=5
const changed=(a,b)=>a.network!==b.network||a.band!==b.band
export function summarizeSpot(points){
  if(!Array.isArray(points)||points.length!==N)return null
  if(points.some((p,i)=>!p||!['4G','5G'].includes(p.network)||!Number.isSafeInteger(p.time)||
    !Number.isFinite(p.power)||p.power< -156||p.power> -30||changed(points[0],p)||
    (i&&(p.time-points[i-1].time<1000||p.time-points[i-1].time>95000))))return null
  const median=k=>{
    const all=points.map(p=>p[k])
    return all.every(Number.isFinite)?all.sort((a,b)=>a-b)[2]:null
  }
  const vals=points.map(p=>p.power)
  return {...points[4],power:median('power'),snr:median('snr'),quality:median('quality'),
    firstTime:points[0].time,span:Math.max(...vals)-Math.min(...vals),points:points.map(p=>({...p}))}
}
export function spotWindow(){
  let active=null
  return {
    start(place,first){
      if(active||!['a','b'].includes(place)||!first||!Number.isFinite(first.power))return false
      active={place,points:[{...first}]}
      return true
    },
    status:()=>active?{place:active.place,count:active.points.length}:null,
    cancel(){active=null},
    push(sample){
      if(!active)return null
      const {points,place}=active
      const last=points.at(-1)
      if(!sample||changed(last,sample)||sample.time<last.time||sample.time-last.time>95000){
        active=null
        return {problem:'读数缺失、制式或频段改变、取样中断。本轮已停止，原记录保留。'}
      }
      if(sample.time-last.time<1000)return null
      points.push({...sample})
      if(points.length<N)return null
      active=null
      const point=summarizeSpot(points)
      return point?{place,point}:{problem:'本轮读数不完整，原记录保留。'}
    }
  }
}
export function spotLabel(a,b){
  if(!a||!b||a.network!==b.network)return compareSpots(a,b)
  if(!a.points&&!b.points)return compareSpots(a,b)
  const note=a.points&&b.points?'每处各取 5 次的中位数。':'一处为单次读数，另一处为 5 次中位数，建议用同一种方式重记。'
  const caveat=a.band===b.band?'页面可能重复旧值，信号不能代表网速。':'频段有变化，只作参考。'
  const reply=compareSpots(a,b).split('。')[0]
  return note+reply+'。'+caveat
}
export function spotStamp(p){
  return p?.points?' · 5 次中位数 · 波动 '+format(p.span)+' dB':''
}
export function spotsCsv(a,b){
  if(!a?.points&&!b?.points)return comparisonCsv(a,b)
  const rows=[]
  for(const [name,pt] of [['A',a],['B',b]])if(pt){
    for(const [i,p]of [pt,...(pt.points||[])].entries()){
      const [header,row]=comparisonCsv(p,null).slice(1).split('\r\n')
      if(!rows.length)rows.push(header+',记录类型')
      rows.push(name+row.slice(1)+','+(i?'第'+i+'次':pt.points?'五次中位数（末次时间）':'单次'))
    }
  }
  return '\uFEFF'+rows.join('\r\n')+'\r\n'
}
