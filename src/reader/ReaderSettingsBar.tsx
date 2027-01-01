import {ReaderFontPicker} from './ReaderFontPicker';
import {weights} from './readerFonts';
import { BG_STYLES, type ReaderSettings } from './readerSettings';

interface Props {
  settings: ReaderSettings;
  fixed?: boolean;
  onChange: (patch: Partial<ReaderSettings>) => void;
}

/** 阅读排版设置条：分栏 · 字体 · 字号 · 行距 · 底色 */
export function ReaderSettingsBar({ settings, onChange, fixed }: Props) {
  return (
    <div className="reader-settings-bar">
      <div className="reader-mode">
        {(['scroll','pages'] as const).map(mode => <button key={mode}
          aria-pressed={mode === settings.mode} onClick={() => onChange({ mode })}>
          {mode === 'scroll' ? '滚动' : '翻页'}
        </button>)}
      </div>
      {!fixed && <>
      <div className="reader-field" role="group" aria-label="分栏">
      <span className="rs-label">分栏</span>
      {([1, 2, 3] as const).map((c) => (
        <button
          key={c}
          title={`${c} 栏`}
          aria-pressed={settings.columns===c}
          className={`tool-btn${settings.columns === c ? ' is-active' : ''}`}
          onClick={() => onChange({ columns: c, columnsChosen:true })}
        >
          {c}
        </button>
      ))}
      </div>
      {/* 字体 */}
      <ReaderFontPicker font={settings.font} choose={font=>
        onChange({font,weight:weights(font).includes(settings.weight)?settings.weight:400})}/>
      {weights(settings.font).length>1&&<select className="tool-select" aria-label="字重" title="字重" value={settings.weight}
        onChange={e=>onChange({weight:Number(e.target.value)})}>
        {weights(settings.font).map(w=><option value={w} key={w}>{({300:'细',400:'常规',500:'中等',600:'半粗',700:'粗体'} as Record<number,string>)[w]}</option>)}
      </select>}
      <div className="reader-field">
      <button className="tool-btn" aria-label="减小字号" onClick={() => onChange({ fontSize: Math.max(12, settings.fontSize - 2) })}>
        A−
      </button>
      <span className="rs-value">{settings.fontSize}</span>
      <button className="tool-btn" aria-label="增大字号" onClick={() => onChange({ fontSize: Math.min(36, settings.fontSize + 2) })}>
        A+
      </button>
      </div>
      <div className="reader-field">
      <span className="rs-label">行距</span>
      <select
        className="tool-select"
        aria-label="行距" value={settings.lineHeight}
        onChange={(e) => onChange({ lineHeight: Number(e.target.value) })}
      >
        {[1.4, 1.6, 1.8, 2.0, 2.4].map((v) => (
          <option key={v} value={v}>
            {v.toFixed(1)}
          </option>
        ))}
      </select>
      </div>
      </>}
      <div className="reader-field reader-themes">
      {(Object.keys(BG_STYLES) as Array<ReaderSettings['bg']>).map((k) => (
        <button
          key={k}
          className={`swatch${settings.bg === k ? ' is-active' : ''}`}
          title={BG_STYLES[k].label}
          style={{ background: BG_STYLES[k].bg }}
          onClick={() => onChange({ bg: k })}
        />
      ))}
      </div>
    </div>
  );
}
