import { useEffect, useRef } from 'react'
import { buildHistogram } from '../services/workspaceFlow'
export type HistogramData=ReturnType<typeof buildHistogram>

export function Histogram({data,original}:{data:HistogramData|null;original?:HistogramData|null}) {
  const ref=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    const canvas=ref.current
    const ctx=canvas?.getContext('2d')
    if(!canvas||!ctx) return
    ctx.clearRect(0,0,canvas.width,canvas.height)
    if(!data||!data.pixels)return
    const w=canvas.width,h=canvas.height
    ctx.strokeStyle='#64748b40';ctx.lineWidth=1
    for(let i=1;i<4;i++){ctx.beginPath();ctx.moveTo(w*i/4,0);ctx.lineTo(w*i/4,h);ctx.stroke()}
    const max=Math.max(1,...data.red,...data.green,...data.blue,...data.luma)
    const channels=[['luma','#cbd5e140'],['red','#f8717199'],['green','#4ade8099'],['blue','#60a5fa99']] as const
    for(const [key,color] of channels){
      const bins=data[key];ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(0,h)
      bins.forEach((v,i)=>ctx.lineTo((i+.5)*w/bins.length,h-Math.sqrt(v/max)*(h-4)))
      ctx.lineTo(w,h);ctx.closePath();ctx.fill()
    }
  },[data])
  const pct=(n:number)=>(n*100).toFixed(1)+'%'
  return <div className="px-3 py-3 border-b border-[var(--border-color)]">
    <div className="flex items-center justify-between text-xs mb-2"><b>Histograma RGB</b><span className="text-[10px] text-[var(--text-secondary)]">Prévia editada</span></div>
    <canvas ref={ref} width={320} height={76} aria-label="Histograma RGB da prévia editada" className="w-full h-[70px] bg-[#10161e] rounded-lg"/>
    {data && <div className="flex justify-between text-[10px] text-[var(--text-secondary)] mt-1 font-mono"><span>Sombras {Math.round(data.shadows*1000)/10}%</span><span>Realces {Math.round(data.highlights*1000)/10}%</span></div>}
    {data&&original&&original.pixels>0&&<div className="mt-2 space-y-1 text-[10px] text-[var(--text-secondary)]">
      <div className="flex justify-between gap-1"><span>Canais quase saturados</span><span className="tabular-nums">{pct(original.channelHigh)} → {pct(data.channelHigh)}</span></div>
      {data.channelHigh-original.channelHigh>.02&&<p className="text-amber-400">Aumento de realces próximos da saturação. Revise exposição, realces e cores.</p>}
      <p>Estimativa da prévia; não é uma medição RAW.</p>
    </div>}
  </div>
}
