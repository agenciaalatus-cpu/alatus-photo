import { useRef, useState } from 'react'
import { GripHorizontal, GripVertical } from 'lucide-react'
import { clampLayoutSize,resizeFromKey,resizeFromPointer,RESIZE_HANDLE_SIZE,type ResizeBounds } from '../services/studioLayout'

interface Props {
  orientation:'vertical'|'horizontal'
  label:string
  controls:string
  value:number
  bounds:ResizeBounds
  defaultSize:number
  onResize:(n:number)=>void
  direction?:1|-1
  onDragging?:(dragging:boolean)=>void
}

/** Accessible, two-way pointer and keyboard splitter. Values are persisted by the parent. */
export function StudioResizeHandle({orientation,label,controls,value,bounds,defaultSize,onResize,direction=-1,onDragging}:Props){
  const drag=useRef<{id:number;coordinate:number;size:number}|null>(null)
  const [active,setActive]=useState(false)
  const vertical=orientation==='vertical'
  const enabled=bounds.max>bounds.min
  const stop=(pointerId:number)=>{
    if(drag.current?.id!==pointerId)return
    drag.current=null;setActive(false);onDragging?.(false)
  }
  const Icon=vertical?GripVertical:GripHorizontal
  return <div role="separator" tabIndex={enabled?0:-1} aria-disabled={!enabled} aria-orientation={orientation}
    aria-label={label} aria-controls={controls} aria-valuenow={value} aria-valuemin={bounds.min} aria-valuemax={bounds.max} aria-valuetext={value+' pixels'}
    title={label+' · Arraste para redimensionar; duplo clique restaura; setas ajustam'}
    className={'studio-resize-handle shrink-0 relative flex items-center justify-center touch-none select-none '+(vertical?'cursor-col-resize':'cursor-row-resize')+(active?' is-dragging':'')+(!enabled?' is-disabled':'')}
    style={vertical?{width:RESIZE_HANDLE_SIZE}:{height:RESIZE_HANDLE_SIZE}}
    onPointerDown={e=>{
      if(!enabled||!e.isPrimary||e.button!==0)return
      e.preventDefault();e.currentTarget.focus()
      drag.current={id:e.pointerId,coordinate:vertical?e.clientX:e.clientY,size:value}
      e.currentTarget.setPointerCapture(e.pointerId);setActive(true);onDragging?.(true)
    }}
    onPointerMove={e=>{
      const start=drag.current;if(start?.id!==e.pointerId)return
      onResize(resizeFromPointer(start.size,start.coordinate,vertical?e.clientX:e.clientY,bounds,direction))
    }}
    onPointerUp={e=>{stop(e.pointerId);if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)}}
    onPointerCancel={e=>stop(e.pointerId)} onLostPointerCapture={e=>stop(e.pointerId)}
    onDoubleClick={()=>{if(enabled)onResize(clampLayoutSize(defaultSize,bounds))}}
    onKeyDown={e=>{
      if(!enabled)return
      const next=resizeFromKey(e.key,value,bounds,orientation,direction,e.shiftKey)
      if(next===undefined)return
      e.stopPropagation();e.preventDefault();onResize(next)
    }}>
    <Icon className="w-4 h-4 shrink-0 pointer-events-none" aria-hidden="true"/>
  </div>
}
