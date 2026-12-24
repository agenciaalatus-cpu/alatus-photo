import { PHOTO_PROFILES, getPhotoProfile } from '../../shared/photoProfiles.js'
import type { AppSettings, StyleProfile } from '../types/photo'
import { useId } from 'react'

type Preferences = Pick<AppSettings, 'styleProfile' | 'autoEditStrength' | 'batchConsistency' | 'autoSelectiveMasks'>

export function AnalysisPreferences({ settings, onChange }: { settings: Preferences; onChange: (update: Partial<Preferences>) => void }) {
  const id = useId()
  return (
    <div className="space-y-4">
      <div>
        <label htmlFor={id+'-profile'} className="block text-xs font-bold text-[var(--text-primary)] mb-1.5">Perfil de fotografia</label>
        <select id={id+'-profile'} value={settings.styleProfile} onChange={e=>onChange({styleProfile:e.target.value as StyleProfile})}
          className="w-full bg-[var(--bg-app)] text-[var(--text-primary)] border border-[var(--border-color)] rounded-xl px-3 py-2.5 text-sm font-semibold">
          {Object.entries(PHOTO_PROFILES).map(([value,profile]) => <option key={value} value={value}>{profile.name}</option>)}
        </select>
        <p className="mt-1.5 text-xs text-[var(--text-secondary)]">{getPhotoProfile(settings.styleProfile).desc}</p>
      </div>
      <div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={id+'-strength'} className="text-xs font-bold text-[var(--text-primary)]">Intensidade do ajuste automático</label>
          <output htmlFor={id+'-strength'} className="text-xs font-mono font-bold text-[var(--text-primary)]">{settings.autoEditStrength}%</output>
        </div>
        <input id={id+'-strength'} type="range" min={0} max={100} step={5} value={settings.autoEditStrength} onChange={e=>onChange({autoEditStrength:Number(e.target.value)})}
          className="w-full mt-2 accent-[#1A6DC2]" />
        <div className="flex justify-between text-[10px] text-[var(--text-muted)]"><span>Original</span><span>Ajuste completo</span></div>
      </div>
      <label className="flex items-start gap-3 cursor-pointer rounded-xl border border-[var(--border-color)] p-3 bg-[var(--bg-subtle)]">
        <input type="checkbox" checked={settings.batchConsistency} onChange={e=>onChange({batchConsistency:e.target.checked})} className="mt-0.5 w-4 h-4 accent-[#00509E] shrink-0" />
        <span>
          <span className="block text-xs font-bold text-[var(--text-primary)]">Harmonizar fotos semelhantes no lote</span>
          <span className="block text-[11px] text-[var(--text-secondary)] mt-1">Suaviza diferenças de contraste e cor entre cenas parecidas. Mantém exposição individual e não copia ajustes de cenários diferentes.</span>
        </span>
      </label>
      <label className="flex items-start gap-3 cursor-pointer rounded-xl border border-[var(--border-color)] p-3 bg-[var(--bg-subtle)]">
        <input type="checkbox" checked={settings.autoSelectiveMasks===true} onChange={e=>onChange({autoSelectiveMasks:e.target.checked})} className="mt-0.5 w-4 h-4 accent-[#00509E] shrink-0"/>
        <span><span className="block text-xs font-bold">Aplicar máscaras sugeridas pelo Gemini no lote</span><span className="block text-[11px] text-[var(--text-secondary)] mt-1">Opcional. Usa regiões aproximadas do assunto e fundo, com ajustes suaves. Revise na aba Máscaras. No modo somente análise, não aplica.</span></span>
      </label>
    </div>
  )
}
