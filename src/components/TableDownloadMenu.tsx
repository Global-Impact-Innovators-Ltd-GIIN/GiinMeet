import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, FileSpreadsheet, FileText, FileType } from 'lucide-react';
import { exportTable, type TableExportData, type TableExportFormat } from '../utils/tableExport';

// Small clean download menu: PDF, Word or Excel. One button, three
// professional formats, solid navy menu readable over anything.
export const TableDownloadMenu: React.FC<{
  label: string;
  getData: () => TableExportData;
  onEmpty?: () => void;
  variant?: 'gold' | 'secondary';
}> = ({ label, getData, onEmpty, variant = 'gold' }) => {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [menuPos, setMenuPos] = useState<React.CSSProperties>({});
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const choose = async (format: TableExportFormat) => {
    const data = getData();
    setOpen(false);
    if (data.rows.length === 0) { onEmpty?.(); return; }
    setBusy(true);
    try { await exportTable(format, data); } finally { setBusy(false); }
  };

  const options: { format: TableExportFormat; name: string; hint: string; Icon: typeof FileText }[] = [
    { format: 'pdf', name: 'PDF', hint: 'Ready to share', Icon: FileText },
    { format: 'docx', name: 'Word', hint: 'Word document', Icon: FileType },
    { format: 'xlsx', name: 'Excel', hint: 'Excel spreadsheet', Icon: FileSpreadsheet },
  ];

  return (
    <div ref={wrapRef} style={{ position: 'relative', display: 'inline-block' }}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={busy}
        onClick={(e) => {
          if (!open) {
            const r = e.currentTarget.getBoundingClientRect();
            const menuH = 170;
            const below = window.innerHeight - r.bottom;
            const left = Math.max(8, Math.min(r.left, window.innerWidth - 246));
            setMenuPos(below >= menuH + 90 || below >= r.top
              ? { top: r.bottom + 6, left }
              : { bottom: window.innerHeight - r.top + 6, left });
          }
          setOpen(v => !v);
        }}
        style={variant === 'gold' ? {
          minHeight: '42px', padding: '0.5rem 0.9rem', borderRadius: '10px',
          border: '1px solid rgba(250,189,2,0.55)', backgroundColor: 'rgba(250,189,2,0.12)',
          color: '#FDE68A', fontWeight: 800, fontSize: '0.85rem', cursor: 'pointer',
          display: 'inline-flex', alignItems: 'center', gap: '6px',
        } : {
          minHeight: '36px', padding: '0.35rem 0.75rem', borderRadius: '8px',
          border: '1px solid var(--border-color)', backgroundColor: 'transparent',
          color: 'var(--text-main)', fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer',
          display: 'inline-flex', alignItems: 'center', gap: '6px',
        }}
      >
        <Download size={15} /> {busy ? 'Preparing...' : label} <ChevronDown size={14} />
      </button>
      {open && (
        <div
          role="menu"
          className="solid-popover"
          style={{
            position: 'fixed', ...menuPos, zIndex: 20000,
            minWidth: '230px', borderRadius: '12px', padding: '6px',
            display: 'flex', flexDirection: 'column', gap: '2px',
          }}
        >
          {options.map(({ format, name, hint, Icon }) => (
            <button
              key={format}
              type="button"
              role="menuitem"
              onClick={() => void choose(format)}
              style={{
                display: 'flex', alignItems: 'center', gap: '10px', textAlign: 'left',
                padding: '9px 10px', minHeight: '46px', borderRadius: '8px', border: 'none',
                backgroundColor: 'transparent', color: '#F1F5F9', cursor: 'pointer',
              }}
              onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.08)'; }}
              onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'transparent'; }}
            >
              <Icon size={18} color="#FABD02" style={{ flexShrink: 0 }} />
              <span>
                <span style={{ display: 'block', fontWeight: 800, fontSize: '0.88rem' }}>{name}</span>
                <span style={{ display: 'block', fontSize: '0.74rem', color: '#B6C2D6' }}>{hint}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
