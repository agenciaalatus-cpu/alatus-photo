import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, RotateCcw, RotateCw, Undo2, Redo2, Sliders, Download, Copy, Check, Flag, X, Sparkles, Loader2, Keyboard, Trash2, Sun, Palette, Aperture, CircleDashed } from 'lucide-react'
import type { AIAnalysisResult, PhotoAdjustments, PhotoItem } from '../types/photo'
import { DEFAULT_ADJUSTMENTS, SAFE_BOUNDS } from '../types/photo'
import { ImageEditingService } from '../services/imageEditingService'
import { ADJUSTMENT_GROUPS, buildHistogram, getReview, isReady, type AdjustmentGroup } from '../services/workspaceFlow'
import { WorkspaceToolbar, type WorkspaceActions, buttonClass, primaryClass } from './WorkspaceToolbar'
import { PhotoStatus, AnalysisOrigin, ReviewMarkBadge } from './PhotoStatus'
import { samplePhotoPixels } from '../services/photoDiagnostics'
import { Histogram, type HistogramData } from './Histogram'
import { MaskPanel } from './MaskPanel'
import { normalizeMasks, suggestTonalMasks } from '../services/localMasks'
import { renderMaskOverlay } from '../services/maskOverlay'
import type { LocalMask } from '../types/photo'
import { SyncAdjustmentsDialog } from './SyncAdjustmentsDialog'

type Tab='light'|'color'|'detail'|'geometry'|'analysis'|'masks'
type CompareMode='edited'|'split'|'original'
type NumericKey=keyof typeof SAFE_BOUNDS
const controlLabels: Record<NumericKey,string>={
  exposure:'Exposição',contrast:'Contraste',highlights:'Realces',shadows:'Sombras',whites:'Brancos',blacks:'Pretos',
  temperature:'Temperatura',tint:'Matiz',saturation:'Saturação',vibrance:'Vibrância',sharpness:'Nitidez',noise_reduction:'Redução de ruído',rotation:'Rotação'
}
const tabs=[['light','Luz',Sun],['color','Cor',Palette],['detail','Detalhe',Aperture],['geometry','Giro',RotateCw],['masks','Máscaras',CircleDashed],['analysis','IA',Sparkles]] as const
const tabKeys:Record<Exclude<Tab,'analysis'|'masks'>,readonly NumericKey[]>=Object.fromEntries(Object.entries(ADJUSTMENT_GROUPS).map(([k,g])=>[k,g.keys])) as any

interface StudioEditorProps extends WorkspaceActions {
  selectedPhoto:PhotoItem
  onSelectPhoto:(photo:PhotoItem)=>void
  onUpdatePhotoAdjustments:(id:string,adjustments:PhotoAdjustments,newAnalysis?:AIAnalysisResult,mergeKey?:string)=>void
  onSyncAdjustments:(source:PhotoItem,ids:string[],groups:AdjustmentGroup[])=>void
  onReanalyze:(photo:PhotoItem,adjustments:PhotoAdjustments,feedback:string)=>Promise<AIAnalysisResult|null>
  onExportSinglePhoto:(photo:PhotoItem)=>void
  onRetryPhoto:(id:string)=>void
  onRemovePhoto:(id:string)=>void
  onUndo:()=>void;onRedo:()=>void;canUndo:boolean;canRedo:boolean;keyboardEnabled:boolean
}

function AdjustmentControl({name,value,disabled,onChange}: {name:NumericKey;value:number;disabled:boolean;onChange:(n:number)=>void}) {
  const bounds=SAFE_BOUNDS[name]
  const [draft,setDraft]=useState<string|null>(null)
  const shown=name==='exposure'?value.toFixed(2):String(Math.round(value*10)/10)
  const commit=()=>{if(draft!==null){const n=Number(draft.replace(',','.'));if(draft.trim()&&Number.isFinite(n))onChange(Math.max(bounds.min,Math.min(bounds.max,n)))}setDraft(null)}
  return <div className="space-y-2">
    <div className="flex items-center justify-between gap-2">
      <label htmlFor={'adj-'+name} className="text-xs font-medium text-[var(--text-primary)]">{controlLabels[name]}</label>
      <div className="flex items-center gap-1">
        <input aria-label={controlLabels[name]+' valor'} inputMode="decimal" value={draft??shown} disabled={disabled} onFocus={()=>setDraft(shown)} onChange={e=>setDraft(e.target.value)} onBlur={commit} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();if(e.key==='Escape'){setDraft(null);e.preventDefault()}}} className="w-[60px] rounded-md border border-[var(--border-color)] bg-[var(--bg-app)] text-[11px] font-mono text-right px-1.5 py-1"/>
        {bounds.unit&&<span className="w-4 text-[10px] text-[var(--text-secondary)]">{bounds.unit}</span>}
        <button aria-label={'Zerar '+controlLabels[name]} title="Zerar" disabled={disabled||value===0} onClick={()=>onChange(0)} className="p-1 rounded text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] disabled:opacity-30"><RotateCcw className="w-3 h-3"/></button>
      </div>
    </div>
    <input id={'adj-'+name} type="range" min={bounds.min} max={bounds.max} step={bounds.step} value={value} disabled={disabled} onChange={e=>onChange(Number(e.target.value))} className="w-full phase3-range"/>
  </div>
}

export function StudioEditor(props:StudioEditorProps) {
  const {selectedPhoto:photo,photos,isProcessing}=props
  const adjustments=photo.userAdjustments
  const [tab,setTab]=useState<Tab>('light')
  const [maskId,setMaskId]=useState('')
  const [regionIndex,setRegionIndex]=useState(0)
  const [showMask,setShowMask]=useState(true)
  const [positioning,setPositioning]=useState(false)
  const overlayRef=useRef<HTMLCanvasElement>(null)
  const masks=useMemo(()=>normalizeMasks(adjustments.masks),[adjustments.masks])
  const activeMask=masks.find(m=>m.id===maskId)??masks[0]
  const tonalSuggestions=useMemo(()=>suggestTonalMasks(photo.analysis?.diagnostics,photo.analysis?.style),[photo.analysis])
  const suggestions=useMemo(()=>photo.analysis?.simulated?[]:normalizeMasks(photo.analysis?.suggestedMasks),[photo.analysis])
  const changeMasks=(value:LocalMask[],key?:string)=>props.onUpdatePhotoAdjustments(photo.id,{...adjustments,masks:normalizeMasks(value)},undefined,key?'mask-'+key:undefined)
  const [mode,setMode]=useState<CompareMode>('edited')
  const [split,setSplit]=useState(50)
  const [zoom,setZoom]=useState(1)
  const [hold,setHold]=useState(false)
  const [mobilePanel,setMobilePanel]=useState(false)
  const [showSync,setShowSync]=useState(false)
  const [shortcuts,setShortcuts]=useState(false)
  const [prompt,setPrompt]=useState('')
  const [reanalyzing,setReanalyzing]=useState(false)
  const [analysisError,setAnalysisError]=useState('')
  const [source,setSource]=useState<{id:string;img:HTMLImageElement}|null>(null)
  const [rendered,setRendered]=useState<{id:string;width:number;height:number;histogram:HistogramData}|null>(null)
  const [loadError,setLoadError]=useState('')
  const [size,setSize]=useState({width:640,height:480})
  const canvasRef=useRef<HTMLCanvasElement>(null)
  const viewportRef=useRef<HTMLDivElement>(null)
  const frameRef=useRef<HTMLDivElement>(null)
  const filmRef=useRef<HTMLDivElement>(null)
  const index=photos.findIndex(p=>p.id===photo.id)
  const canSplit=Math.abs(adjustments.rotation||0)<.01&&!adjustments.crop
  const originalHistogram=useMemo(()=>{
    if(source?.id!==photo.id)return null
    try{return buildHistogram(samplePhotoPixels(source.img,180))}catch{return null}
  },[source,photo.id])
  const effective:CompareMode=hold?'original':mode==='split'&&!canSplit?'edited':mode
  const busy=isProcessing
  const activePreview=rendered?.id===photo.id
  const original=effective==='original'
  const maskVisible=tab==='masks'&&Boolean(activeMask)&&showMask&&(original||canSplit)&&!hold
  const width=original?photo.originalWidth:activePreview?rendered.width:photo.originalWidth
  const height=original?photo.originalHeight:activePreview?rendered.height:photo.originalHeight
  const fit=Math.max(.0001,Math.min((size.width-28)/Math.max(1,width),(size.height-28)/Math.max(1,height)))
  const frameWidth=Math.max(1,Math.round(width*fit*zoom)),frameHeight=Math.max(1,Math.round(height*fit*zoom))
  useEffect(()=>{
    if(!maskVisible||source?.id!==photo.id||!activeMask||!overlayRef.current)return
    renderMaskOverlay(source.img,overlayRef.current,activeMask)
  },[maskVisible,source,photo.id,activeMask])
  const navigate=(offset:number)=>{if(photos[index+offset])props.onSelectPhoto(photos[index+offset])}
  useEffect(()=>{
    setSource(null);setLoadError('');setRendered(null)
    const img=new Image();img.onload=()=>setSource({id:photo.id,img});img.onerror=()=>setLoadError('Não foi possível carregar esta fotografia.')
    img.src=photo.originalUrl
    return()=>{img.onload=null;img.onerror=null}
  },[photo.id,photo.originalUrl])
  useEffect(()=>{
    if(source?.id!==photo.id||!canvasRef.current)return
    const token=requestAnimationFrame(()=>{
      try {
        const canvas=canvasRef.current!
        ImageEditingService.renderToCanvas(source.img,canvas,adjustments,{maxDimension:masks.some(m=>m.enabled&&m.opacity>0&&Object.values(m.edits).some(v=>v!==0))?1050:1300})
        const sample=document.createElement('canvas')
        const scale=Math.min(1,180/Math.max(canvas.width,canvas.height))
        sample.width=Math.max(1,Math.round(canvas.width*scale));sample.height=Math.max(1,Math.round(canvas.height*scale))
        const ctx=sample.getContext('2d',{willReadFrequently:true})!
        ctx.drawImage(canvas,0,0,sample.width,sample.height)
        setRendered({id:photo.id,width:canvas.width,height:canvas.height,histogram:buildHistogram(ctx.getImageData(0,0,sample.width,sample.height).data)})
      } catch {setLoadError('Não foi possível renderizar a prévia.')}
    })
    return()=>cancelAnimationFrame(token)
  },[source,photo.id,adjustments,masks])
  useEffect(()=>{
    const el=viewportRef.current;if(!el)return
    const observer=new ResizeObserver(entries=>{const r=entries[0].contentRect;setSize({width:r.width,height:r.height})})
    observer.observe(el);return()=>observer.disconnect()
  },[])
  useEffect(()=>{
    filmRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({inline:'nearest',block:'nearest',behavior:'smooth'})
    setHold(false);setPrompt('');setAnalysisError('');setMaskId('');setRegionIndex(0);setPositioning(false)
  },[photo.id])
  useEffect(()=>{
    const editTarget=(target:EventTarget|null)=>target instanceof HTMLElement && Boolean(target.closest('input, textarea, select, button, [contenteditable], dialog'))
    const down=(event:KeyboardEvent)=>{
      if(!props.keyboardEnabled||showSync||shortcuts||editTarget(event.target))return
      const key=event.key.toLowerCase()
      if((event.ctrlKey||event.metaKey)&&key==='z'){if(!busy){event.preventDefault();event.shiftKey?props.onRedo():props.onUndo()}return}
      if((event.ctrlKey||event.metaKey)&&key==='y'){if(!busy){event.preventDefault();props.onRedo()}return}
      if(event.ctrlKey||event.metaKey||event.altKey)return
      if(key==='arrowleft'||key==='arrowright'){event.preventDefault();navigate(key==='arrowleft'?-1:1)}
      if(key===' '){event.preventDefault();setHold(true)}
      if(key==='z')setZoom(v=>v===1?2:1)
      if(key==='\\'){setPositioning(false);setMode(v=>v==='original'?'edited':'original')}
      if(key==='p'&&!busy)props.onReview([photo.id],getReview(photo)==='approved'?'none':'approved')
      if(key==='r'&&!busy)props.onReview([photo.id],getReview(photo)==='review'?'none':'review')
    }
    const up=(e:KeyboardEvent)=>{if(e.key===' ')setHold(false)}
    const blur=()=>setHold(false)
    window.addEventListener('keydown',down);window.addEventListener('keyup',up);window.addEventListener('blur',blur)
    return()=>{window.removeEventListener('keydown',down);window.removeEventListener('keyup',up);window.removeEventListener('blur',blur)}
  },[props.keyboardEnabled,showSync,shortcuts,photo,index,photos,busy,props.onUndo,props.onRedo,props.onReview])
  const update=(key:NumericKey,value:number)=>props.onUpdatePhotoAdjustments(photo.id,{...adjustments,[key]:value},undefined,key)
  const reanalyze=async()=>{
    if(!prompt.trim()||busy||reanalyzing)return
    setReanalyzing(true);setAnalysisError('')
    try{const result=await props.onReanalyze(photo,adjustments,prompt.trim());if(result){props.onUpdatePhotoAdjustments(photo.id,result.recommended_edit,result);setPrompt('')}}
    catch(e){setAnalysisError(e instanceof Error?e.message:'Não foi possível reanalisar a foto.')}
    finally{setReanalyzing(false)}
  }
  const moveSplit=(clientX:number)=>{
    const box=frameRef.current?.getBoundingClientRect()
    if(box&&box.width)setSplit(Math.max(0,Math.min(100,(clientX-box.left)/box.width*100)))
  }
  return <div className="flex flex-col flex-1 min-h-0 overflow-hidden bg-[var(--bg-app)]">
    <WorkspaceToolbar {...props}/>
    <div className="flex-1 min-h-0 flex relative overflow-hidden">
      <section className="min-w-0 flex-1 flex flex-col min-h-0 bg-[#10151c]">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[var(--bg-surface)] border-b border-[var(--border-color)] shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button className={buttonClass+' !px-1.5'} aria-label="Foto anterior" onClick={()=>navigate(-1)} disabled={index<=0}><ChevronLeft className="w-4 h-4"/></button>
            <span className="text-xs font-mono text-[var(--text-secondary)] whitespace-nowrap">{index+1}/{photos.length}</span>
            <button className={buttonClass+' !px-1.5'} aria-label="Próxima foto" onClick={()=>navigate(1)} disabled={index>=photos.length-1}><ChevronRight className="w-4 h-4"/></button>
            <div className="min-w-0 ml-1"><p className="text-xs font-semibold truncate" title={photo.filename}>{photo.filename}</p><div className="flex flex-wrap gap-x-2 items-center"><PhotoStatus photo={photo}/><ReviewMarkBadge photo={photo}/></div></div>
          </div>
          <div className="flex items-center gap-1">
            <button className={buttonClass+' !px-2'} aria-label="Desfazer último ajuste" title="Desfazer (Ctrl+Z)" onClick={props.onUndo} disabled={busy||!props.canUndo}><Undo2 className="w-4 h-4"/></button>
            <button className={buttonClass+' !px-2'} aria-label="Refazer último ajuste" title="Refazer (Ctrl+Shift+Z)" onClick={props.onRedo} disabled={busy||!props.canRedo}><Redo2 className="w-4 h-4"/></button>
            <button className={buttonClass+' !px-2 lg:hidden'} onClick={()=>setMobilePanel(v=>!v)} aria-label="Ajustes"><Sliders className="w-4 h-4"/>Ajustes</button>
          </div>
        </div>
        <div ref={viewportRef} className="relative flex-1 min-h-0 overflow-auto" style={{scrollbarColor:'#394653 #10151c'}}>
          <div className="flex items-center justify-center min-w-full min-h-full" style={{width:frameWidth+28,height:frameHeight+28}}>
            <div ref={frameRef} className="relative shrink-0 overflow-hidden bg-[#080c10] shadow-lg" style={{width:frameWidth,height:frameHeight}}>
              <img src={photo.originalUrl} alt={photo.filename+' original'} className="absolute inset-0 w-full h-full object-contain select-none" style={{visibility:effective==='edited'&&activePreview?'hidden':'visible'}} draggable={false}/>
              <div className="absolute inset-0 pointer-events-none" style={{visibility:original||!activePreview?'hidden':'visible',clipPath:effective==='split'?`inset(0 0 0 ${split}%)`:undefined}}>
                <canvas ref={canvasRef} className="w-full h-full object-contain" aria-label="Prévia editada"/>
              </div>
              {maskVisible&&<canvas ref={overlayRef} className="absolute inset-0 w-full h-full pointer-events-none" aria-label="Cobertura aproximada da máscara"/>}
              {positioning&&tab==='masks'&&activeMask?.kind==='region'&&!busy&&(original||canSplit)&&<button type="button" aria-label="Clique na foto para posicionar a região" className="absolute inset-0 cursor-crosshair touch-manipulation z-20 bg-transparent" onClick={e=>{
                if(e.detail===0)return
                const box=e.currentTarget.getBoundingClientRect()
                const cx=Math.max(0,Math.min(1,(e.clientX-box.left)/Math.max(1,box.width))),cy=Math.max(0,Math.min(1,(e.clientY-box.top)/Math.max(1,box.height)))
                changeMasks(masks.map(m=>m.id===activeMask.id?{...m,regions:m.regions.map((r,i)=>i===Math.min(regionIndex,m.regions.length-1)?{...r,cx,cy}:r)}:m))
                setPositioning(false);setMobilePanel(true)
              }}><span className="absolute top-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-black/80 text-white text-xs px-2 py-1">Clique para posicionar</span></button>}
              {effective==='split'&&activePreview&&<div role="slider" aria-label="Divisão antes e depois" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(split)} tabIndex={0} onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.stopPropagation();e.preventDefault();setSplit(v=>Math.min(100,Math.max(0,v+(e.key==='ArrowRight'?5:-5))))}}} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);moveSplit(e.clientX)}} onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))moveSplit(e.clientX)}} className="absolute top-0 bottom-0 w-7 -ml-3.5 flex justify-center items-center cursor-ew-resize touch-none" style={{left:split+'%'}}><span className="w-px h-full bg-white"/><span className="absolute rounded-full bg-white text-black font-bold text-xs px-1.5 py-1">↔</span></div>}
              {effective==='split'&&<><span className="absolute left-2 top-2 bg-black/70 text-white rounded px-2 py-1 text-[10px]">Original</span><span className="absolute right-2 top-2 bg-black/70 text-white rounded px-2 py-1 text-[10px]">Editada</span></>}
            </div>
          </div>
          {(!activePreview&&!loadError)&&<div className="absolute inset-0 grid place-items-center pointer-events-none"><span className="bg-black/70 rounded-lg px-3 py-2 text-white text-xs flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin"/>Carregando prévia</span></div>}
          {loadError&&<div className="absolute inset-0 grid place-items-center"><span className="bg-black/75 px-4 py-3 rounded-lg text-white text-sm">{loadError}</span></div>}
        </div>
        <div className="shrink-0 border-t border-[var(--border-color)] bg-[var(--bg-surface)] flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <div className="flex items-center gap-1 p-0.5 rounded-lg border border-[var(--border-color)]">
            {([['original','Original'],['split','Comparar'],['edited','Editada']] as const).map(([key,label])=><button key={key} type="button" disabled={key==='split'&&!canSplit} title={key==='split'&&!canSplit?'Comparação dividida indisponível após transformação geométrica':label} aria-pressed={effective===key} onClick={()=>{setMode(key);setHold(false);setPositioning(false)}} className={'px-2 py-1.5 text-[11px] font-semibold rounded-md disabled:opacity-30 '+(effective===key?'bg-[#00509E] text-white':'text-[var(--text-secondary)] hover:text-[var(--text-primary)]')}>{label}</button>)}
          </div>
          <div className="flex items-center gap-2">
            <button aria-label="Reduzir zoom" title="Reduzir zoom" className={buttonClass+' !px-2'} disabled={zoom<=1} onClick={()=>setZoom(z=>Math.max(1,z-.5))}><ZoomOut className="w-4 h-4"/></button>
            <button onClick={()=>setZoom(1)} title="Ajustar ao quadro" className="text-[11px] font-mono text-[var(--text-secondary)]">{zoom===1?'Ajustar':zoom+'×'}</button>
            <button aria-label="Aumentar zoom" className={buttonClass+' !px-2'} disabled={zoom>=3} onClick={()=>setZoom(z=>Math.min(3,z+.5))}><ZoomIn className="w-4 h-4"/></button>
            <button aria-label="Atalhos de teclado" title="Atalhos" className={buttonClass+' !px-2 hidden sm:inline-flex'} onClick={()=>setShortcuts(v=>!v)}><Keyboard className="w-4 h-4"/></button>
          </div>
        </div>
        {shortcuts&&<div role="dialog" aria-label="Atalhos de teclado" className="absolute bottom-16 left-3 z-40 max-w-xs rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-xl p-4 text-xs"><div className="flex justify-between items-center mb-2"><b>Atalhos</b><button onClick={()=>setShortcuts(false)} aria-label="Fechar atalhos"><X className="w-4 h-4"/></button></div><p className="leading-relaxed text-[var(--text-secondary)]">← → Navegar · Espaço: manter original · Z: zoom · P: aprovar · R: revisar · Ctrl+Z: desfazer · Ctrl+Shift+Z: refazer.</p></div>}
      </section>
      {mobilePanel&&<button className="fixed inset-0 z-40 lg:hidden bg-black/55" onClick={()=>setMobilePanel(false)} aria-label="Fechar ajustes"/>}
      <aside className={'w-full max-w-[360px] lg:w-[320px] xl:w-[350px] shrink-0 bg-[var(--bg-surface)] border-l border-[var(--border-color)] flex flex-col min-h-0 '+(mobilePanel?'fixed right-0 inset-y-0 z-50 shadow-xl lg:static lg:z-auto':'hidden lg:flex')}>
        <div className="px-3 py-2 border-b border-[var(--border-color)] flex items-center justify-between gap-2"><div><h2 className="text-sm font-bold">Revelação</h2><AnalysisOrigin photo={photo}/></div><button className={buttonClass+' !px-2 lg:hidden'} aria-label="Fechar ajustes" onClick={()=>setMobilePanel(false)}><X className="w-4 h-4"/></button><button disabled={busy||photos.length<2} className={buttonClass} onClick={()=>setShowSync(true)} title="Copiar grupos de ajustes"><Copy className="w-3.5 h-3.5"/>Sincronizar</button></div>
        <Histogram data={activePreview?rendered.histogram:null} original={canSplit?originalHistogram:null}/>
        <div role="tablist" aria-label="Grupos de edição" className="flex border-b border-[var(--border-color)] shrink-0 overflow-x-auto">{tabs.map(([key,label,Icon])=><button key={key} role="tab" aria-selected={tab===key} onClick={()=>{setTab(key);setPositioning(false);if(key==='masks')setMode(canSplit?'edited':'original')}} className={'flex-1 min-w-[45px] flex flex-col items-center gap-1 py-2 text-[10px] font-medium border-b-2 '+(tab===key?'text-[var(--text-primary)] border-[#FFC72C]':'text-[var(--text-secondary)] border-transparent hover:bg-[var(--bg-elevated)]')}><Icon className="w-4 h-4"/>{label}</button>)}</div>
        <div role="tabpanel" className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          {tab!=='analysis'&&tab!=='masks'&&<>
            <h3 className="text-xs font-semibold text-[var(--text-secondary)]">{ADJUSTMENT_GROUPS[tab].label}</h3>
            {tabKeys[tab].map(key=><AdjustmentControl key={photo.id+key} name={key} value={adjustments[key]??0} disabled={busy} onChange={n=>update(key,n)}/>)}
            {tab==='geometry'&&<div className="flex gap-2"><button className={buttonClass+' flex-1'} disabled={busy} onClick={()=>update('rotation',(((adjustments.rotation??0)-90+180)%360+360)%360-180)}><RotateCcw className="w-4 h-4"/>-90°</button><button className={buttonClass+' flex-1'} disabled={busy} onClick={()=>update('rotation',(((adjustments.rotation??0)+90+180)%360+360)%360-180)}><RotateCw className="w-4 h-4"/>+90°</button></div>}
          </>}
          {tab==='masks'&&<MaskPanel masks={masks} suggestions={suggestions} tonalSuggestions={tonalSuggestions} active={activeMask} regionIndex={regionIndex} shown={showMask} busy={busy} positioning={positioning}
            onSelect={id=>{setMaskId(id);setRegionIndex(0);setShowMask(true);setPositioning(false);setMode(canSplit?'edited':'original')}}
            onRegion={i=>{setRegionIndex(i);setShowMask(true)}} onShow={v=>{setShowMask(v);if(v&&!canSplit)setMode('original')}}
            onPosition={()=>{setPositioning(v=>!v);setMode(canSplit?'edited':'original');setShowMask(true);setMobilePanel(false)}}
            onChange={changeMasks}/>}
          {tab==='analysis'&&<div className="space-y-4">
            {photo.analysis?<div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-color)] p-3 space-y-2 text-xs"><AnalysisOrigin photo={photo}/>{!photo.analysis.simulated&&photo.analysis.geminiModel&&<p className="text-[var(--text-secondary)] text-[10px] break-all">Modelo: {photo.analysis.geminiModel}</p>}<p className="text-[var(--text-primary)] leading-relaxed">{photo.analysis.reasoning_summary}</p>{photo.analysis.harmonized&&<p className="text-emerald-500 flex gap-1"><Check className="w-3.5 h-3.5"/>Harmonização aplicada</p>}</div>:<p className="text-xs text-[var(--text-secondary)]">Ainda sem diagnóstico. Você pode editar manualmente ou iniciar a análise.</p>}
            {photo.status==='error'&&<div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs space-y-2"><p className="text-rose-400">{photo.errorMessage||'Falha na análise'}</p><button disabled={busy} className={buttonClass} onClick={()=>props.onRetryPhoto(photo.id)}>Tentar novamente</button></div>}
            <label className="block text-xs font-semibold">Refinar com instrução<textarea rows={3} value={prompt} disabled={busy} onChange={e=>setPrompt(e.target.value)} placeholder="Ex.: preserve as luzes do palco e reduza o amarelo" className="block w-full mt-2 p-2.5 resize-y text-xs rounded-lg bg-[var(--bg-app)] border border-[var(--border-color)]"/></label>
            <button className={primaryClass+' w-full'} disabled={busy||reanalyzing||!prompt.trim()} onClick={reanalyze}>{reanalyzing?<Loader2 className="w-4 h-4 animate-spin"/>:<Sparkles className="w-4 h-4"/>}Reanalisar foto</button>
            {analysisError&&<p role="alert" className="text-xs text-rose-400">{analysisError}</p>}
          </div>}
        </div>
        <div className="px-3 py-2 border-t border-[var(--border-color)] bg-[var(--bg-subtle)] flex gap-2">
          <button className={buttonClass+' flex-1'} disabled={busy} title="Restaurar todos os ajustes, incluindo máscaras" onClick={()=>props.onUpdatePhotoAdjustments(photo.id,{...DEFAULT_ADJUSTMENTS})}><RotateCcw className="w-3.5 h-3.5"/>Restaurar</button>
          <button className={buttonClass+' flex-1'} disabled={busy||!photo.analysis} onClick={()=>photo.analysis&&props.onUpdatePhotoAdjustments(photo.id,{...photo.analysis.recommended_edit,masks:adjustments.masks})}><Sparkles className="w-3.5 h-3.5"/>Revelação IA</button>
        </div>
      </aside>
    </div>
    <div className="shrink-0 bg-[var(--bg-surface)] border-t border-[var(--border-color)]">
      <div className="flex flex-wrap justify-between items-center gap-1.5 px-3 py-1.5">
        <div className="flex items-center gap-3 text-xs"><label className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={props.selection.has(photo.id)} onChange={e=>props.onToggleSelection([photo.id],e.target.checked)}/>Selecionar foto</label><button className="hidden sm:inline text-[var(--text-secondary)] hover:underline" onClick={()=>props.onToggleSelection(photos.map(p=>p.id),true)}>Selecionar todas</button></div>
        <div className="flex items-center gap-1.5">
          <button className={buttonClass+' !min-h-7 !py-1 !px-2'} disabled={busy} aria-pressed={getReview(photo)==='approved'} title="Aprovar (P)" onClick={()=>props.onReview([photo.id],getReview(photo)==='approved'?'none':'approved')}><Check className={'w-3.5 h-3.5 '+(getReview(photo)==='approved'?'text-emerald-500':'')}/><span className="hidden sm:inline">Aprovar</span></button>
          <button className={buttonClass+' !min-h-7 !py-1 !px-2'} disabled={busy} aria-pressed={getReview(photo)==='review'} title="Marcar para revisão (R)" onClick={()=>props.onReview([photo.id],getReview(photo)==='review'?'none':'review')}><Flag className={'w-3.5 h-3.5 '+(getReview(photo)==='review'?'text-amber-500':'')}/><span className="hidden sm:inline">Revisar</span></button>
          <button className={buttonClass+' !min-h-7 !py-1 !px-2'} disabled={busy||!isReady(photo)} onClick={()=>props.onExportSinglePhoto(photo)} title="Exportar foto atual"><Download className="w-3.5 h-3.5"/>Foto</button>
          <button className={buttonClass+' !min-h-7 !py-1 !px-2'} disabled={busy} onClick={()=>props.onRemovePhoto(photo.id)} aria-label="Remover foto atual"><Trash2 className="w-3.5 h-3.5"/></button>
        </div>
      </div>
      <div ref={filmRef} className="flex items-center gap-2 overflow-x-auto px-3 pb-2" aria-label="Miniaturas do lote">
        {photos.map(p=><div key={p.id} data-active={p.id===photo.id} className={'relative shrink-0 w-[88px] sm:w-[108px] h-[62px] sm:h-[73px] rounded-lg overflow-hidden border-2 '+(p.id===photo.id?'border-[#FFC72C]':'border-[var(--border-color)]')}>
          <button className="absolute inset-0 w-full h-full" onClick={()=>props.onSelectPhoto(p)} title={p.filename} aria-label={'Abrir '+p.filename}><img loading="lazy" decoding="async" src={p.editedUrl||p.originalUrl} alt="" className="w-full h-full object-contain bg-[#10151c]"/></button>
          <label className="absolute top-1 left-1 bg-black/65 rounded p-0.5 flex"><input aria-label={'Selecionar '+p.filename} type="checkbox" checked={props.selection.has(p.id)} onChange={e=>props.onToggleSelection([p.id],e.target.checked)}/></label>
          <div className="absolute bottom-0 inset-x-0 bg-black/70 text-white px-1.5 py-1 flex justify-between gap-1 items-center pointer-events-none"><span className="truncate text-[9px]">{p.filename}</span><PhotoStatus photo={p} compact/></div>
          {getReview(p)!=='none'&&<span className="absolute top-1 right-1 bg-black/75 rounded p-0.5 pointer-events-none">{getReview(p)==='approved'?<Check className="w-3 h-3 text-emerald-400"/>:<Flag className="w-3 h-3 text-amber-400"/>}</span>}
        </div>)}
      </div>
    </div>
    {showSync&&<SyncAdjustmentsDialog source={photo} photos={photos} selection={props.selection} onClose={()=>setShowSync(false)} onApply={(ids,groups)=>props.onSyncAdjustments(photo,ids,groups)}/>}
  </div>
}
