// Batch 6 tools (Suku approved features 46 to 80, 2026-12-11):
// verified badge, watermark overlay, applause meter, on-device
// backdrop generator, and the ImpactHive task export. Navy and
// gold throughout, matching the broadcast stage.
import React, { useState } from 'react';
import { BadgeCheck } from 'lucide-react';

// Feature 64: signed-in verified account badge. Shown only when the
// participant has a real account userId; guests never get it. It
// says exactly what it means and claims nothing more.
export const VerifiedBadge: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <span
    title="Signed-in verified account"
    aria-label="Signed-in verified account"
    style={{ display: 'inline-flex', flexShrink: 0, verticalAlign: 'middle' }}
  >
    <BadgeCheck size={size} color="#FABD02" fill="rgba(250,189,2,0.25)" />
  </span>
);

// Feature 68: faint tiled name watermark over the broadcast stage
// and shared content. Pointer events pass through, so it never
// blocks a control.
export const WatermarkOverlay: React.FC<{ text: string }> = ({ text }) => {
  if (!text) return null;
  const rows = 5;
  const cols = 3;
  return (
    <div
      aria-hidden="true"
      style={{
        position: 'absolute', inset: 0, zIndex: 40, overflow: 'hidden',
        pointerEvents: 'none', display: 'flex', flexDirection: 'column',
        justifyContent: 'space-around',
      }}
    >
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} style={{ display: 'flex', justifyContent: 'space-around', transform: 'rotate(-18deg) scale(1.25)' }}>
          {Array.from({ length: cols }).map((_, c) => (
            <span
              key={c}
              style={{
                color: 'rgba(255,255,255,0.13)', fontWeight: 800, fontSize: '0.95rem',
                letterSpacing: '0.06em', whiteSpace: 'nowrap',
                textShadow: '0 1px 2px rgba(0,0,0,0.35)',
              }}
            >
              {text}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
};

// Feature 61: audience energy meter. Level is 0 to 100, fed by real
// reaction events in MeetingRoom and decaying there over time.
export const ApplauseMeter: React.FC<{ level: number; compact?: boolean }> = ({ level, compact }) => {
  const pct = Math.max(0, Math.min(100, Math.round(level)));
  const label = pct >= 75 ? 'The room is on fire' : pct >= 45 ? 'Strong energy' : pct >= 18 ? 'Energy building' : pct > 0 ? 'A little energy' : 'Quiet for now';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', minWidth: compact ? '150px' : undefined }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.6rem' }}>
        <span style={{ fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.08em', color: '#FDE68A' }}>APPLAUSE METER</span>
        <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#E2E8F0' }}>{label}</span>
      </div>
      <div
        role="meter"
        aria-label="Applause meter, audience energy from reactions"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        style={{ height: '12px', borderRadius: '999px', backgroundColor: 'rgba(255,255,255,0.08)', border: '1px solid rgba(250,189,2,0.35)', overflow: 'hidden' }}
      >
        <div
          style={{
            height: '100%', width: `${pct}%`, borderRadius: '999px',
            background: 'linear-gradient(90deg, #6A5BA4, #F07D2B, #FABD02)',
            transition: 'width 0.45s ease',
          }}
        />
      </div>
      {!compact && (
        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
          Fed by real reactions from the room. It rises as people react and settles back down on its own.
        </span>
      )}
    </div>
  );
};

// Feature 49: backdrop generated on this device from the prompt
// words. Keyword scenes drawn on a canvas in the navy and gold
// family, seeded by the prompt so the same words give the same
// backdrop. No external AI service is called and none is claimed.
export function generateBackdropFromPrompt(prompt: string): string {
  const W = 1280;
  const H = 720;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const words = prompt.toLowerCase();
  // Deterministic seed from the prompt.
  let seed = 2166136261;
  for (let i = 0; i < words.length; i++) {
    seed ^= words.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  const rand = () => {
    seed = Math.imul(seed ^ (seed >>> 15), 2246822519);
    seed ^= seed >>> 13;
    return ((seed >>> 0) % 10000) / 10000;
  };
  const has = (...keys: string[]) => keys.some(k => words.includes(k));
  const sunset = has('sunset', 'sunrise', 'dawn', 'dusk', 'evening', 'golden');
  const ocean = has('beach', 'ocean', 'sea', 'water', 'river', 'lake', 'island');
  const mountain = has('mountain', 'hill', 'peak', 'valley', 'cliff');
  const city = has('city', 'town', 'skyline', 'building', 'street', 'monrovia', 'kigali');
  const forest = has('forest', 'garden', 'farm', 'tree', 'nature', 'green', 'field');
  const space = has('space', 'star', 'galaxy', 'moon', 'night', 'sky');
  const office = has('office', 'studio', 'classroom', 'school', 'church', 'stage', 'conference');

  // Sky, navy family, warmer when the prompt asks for sunset.
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  if (sunset) {
    sky.addColorStop(0, '#1B2A52');
    sky.addColorStop(0.45, '#5B3A6E');
    sky.addColorStop(0.75, '#C96A2B');
    sky.addColorStop(1, '#FABD02');
  } else if (forest) {
    sky.addColorStop(0, '#0B1E3A');
    sky.addColorStop(0.6, '#123B3A');
    sky.addColorStop(1, '#1E5B4A');
  } else {
    sky.addColorStop(0, '#050F20');
    sky.addColorStop(0.55, '#0B1E3A');
    sky.addColorStop(1, '#1D3A6E');
  }
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // Stars or drifting light dots.
  const dotCount = space ? 260 : 90;
  for (let i = 0; i < dotCount; i++) {
    const x = rand() * W;
    const y = rand() * H * 0.72;
    const r = 0.6 + rand() * (space ? 2.2 : 1.4);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(253,230,138,${0.25 + rand() * 0.65})`;
    ctx.fill();
  }

  // Sun or moon, gold.
  const sunX = W * (0.22 + rand() * 0.56);
  const sunY = sunset ? H * 0.62 : H * (0.2 + rand() * 0.18);
  const sunR = sunset ? 92 : 58;
  const glow = ctx.createRadialGradient(sunX, sunY, sunR * 0.3, sunX, sunY, sunR * 3.4);
  glow.addColorStop(0, 'rgba(250,189,2,0.55)');
  glow.addColorStop(1, 'rgba(250,189,2,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sunX - sunR * 3.4, sunY - sunR * 3.4, sunR * 6.8, sunR * 6.8);
  ctx.beginPath();
  ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
  ctx.fillStyle = sunset ? '#FDE68A' : '#FABD02';
  ctx.fill();
  if (space && !sunset) {
    // Crescent shadow for a moon.
    ctx.beginPath();
    ctx.arc(sunX + sunR * 0.45, sunY - sunR * 0.25, sunR * 0.85, 0, Math.PI * 2);
    ctx.fillStyle = '#0B1E3A';
    ctx.fill();
  }

  const ridge = (baseY: number, amp: number, color: string, jagged: boolean) => {
    ctx.beginPath();
    ctx.moveTo(0, H);
    const steps = jagged ? 9 : 26;
    for (let i = 0; i <= steps; i++) {
      const x = (W / steps) * i;
      const y = baseY - rand() * amp - (jagged && i % 2 === 0 ? amp * 0.55 : 0);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };

  if (city || office) {
    // Skyline silhouettes with lit gold windows.
    let x = -20;
    while (x < W + 40) {
      const bw = 60 + rand() * 110;
      const bh = H * (0.24 + rand() * 0.34);
      ctx.fillStyle = rand() > 0.5 ? '#081831' : '#0A2148';
      ctx.fillRect(x, H - bh, bw, bh);
      for (let wy = H - bh + 16; wy < H - 18; wy += 24) {
        for (let wx = x + 10; wx < x + bw - 12; wx += 20) {
          if (rand() > 0.45) {
            ctx.fillStyle = `rgba(250,189,2,${0.5 + rand() * 0.5})`;
            ctx.fillRect(wx, wy, 8, 11);
          }
        }
      }
      x += bw + 6 + rand() * 22;
    }
  } else if (mountain) {
    ridge(H * 0.78, H * 0.3, '#12294D', true);
    ridge(H * 0.9, H * 0.22, '#081831', true);
  } else if (forest) {
    ridge(H * 0.82, H * 0.12, '#0E3A2E', false);
    for (let i = 0; i < 42; i++) {
      const tx = rand() * W;
      const th = 60 + rand() * 150;
      const ty = H - rand() * H * 0.16;
      ctx.fillStyle = '#06231B';
      ctx.beginPath();
      ctx.moveTo(tx, ty - th);
      ctx.lineTo(tx - th * 0.26, ty);
      ctx.lineTo(tx + th * 0.26, ty);
      ctx.closePath();
      ctx.fill();
    }
  } else if (ocean) {
    // Water band with a gold light path under the sun.
    const water = ctx.createLinearGradient(0, H * 0.62, 0, H);
    water.addColorStop(0, sunset ? '#8A4A2B' : '#123B6E');
    water.addColorStop(1, '#050F20');
    ctx.fillStyle = water;
    ctx.fillRect(0, H * 0.62, W, H * 0.38);
    for (let i = 0; i < 130; i++) {
      const wy = H * 0.64 + rand() * H * 0.34;
      const spread = 30 + (wy - H * 0.62) * 0.55;
      const wx = sunX + (rand() - 0.5) * 2 * spread;
      ctx.fillStyle = `rgba(250,189,2,${0.25 + rand() * 0.6})`;
      ctx.fillRect(wx, wy, 14 + rand() * 42, 3);
    }
    ridge(H * 0.64, H * 0.05, 'rgba(8,24,49,0.85)', false);
  } else {
    // Abstract GIIN arcs, the default scene.
    ridge(H * 0.86, H * 0.14, '#0A2148', false);
    ridge(H * 0.95, H * 0.1, '#050F20', false);
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.arc(W * (0.15 + rand() * 0.7), H * (0.25 + rand() * 0.45), 70 + rand() * 190, rand() * Math.PI, rand() * Math.PI + Math.PI * 1.1);
      ctx.strokeStyle = `rgba(250,189,2,${0.16 + rand() * 0.3})`;
      ctx.lineWidth = 3 + rand() * 6;
      ctx.stroke();
    }
  }

  // Gold ground line and a quiet brand mark.
  ctx.fillStyle = 'rgba(250,189,2,0.85)';
  ctx.fillRect(0, H - 6, W, 6);
  ctx.font = '800 30px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillText('GIIN', 44, H - 40);
  ctx.font = '700 19px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(250,189,2,0.9)';
  ctx.fillText('M E E T', 126, H - 40);

  return canvas.toDataURL('image/jpeg', 0.88);
}

// Feature 57: follow-up tasks for ImpactHive. A clear task file
// the host downloads or copies and imports there. There is no live
// API connection behind this and the copy says so.
export interface ImpactHiveTask {
  title: string;
  assignee: string;
  status: string;
}

export const ImpactHiveExport: React.FC<{
  items: ImpactHiveTask[];
  meetingTitle: string;
  meetingId: string;
}> = ({ items, meetingTitle, meetingId }) => {
  const [note, setNote] = useState('');
  if (items.length === 0) return null;

  const payload = () => ({
    source: 'GiinMeet',
    destination: 'ImpactHive',
    format: 'impacthive-task-import-v1',
    exportedAt: new Date().toISOString(),
    meeting: { id: meetingId, title: meetingTitle },
    tasks: items.map(item => ({
      title: item.title,
      assignee: item.assignee || 'Unassigned',
      status: item.status || 'open',
      source: 'GiinMeet action item',
      meetingTitle,
    })),
  });

  const download = (content: string, type: string, ext: string) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `giinmeet-impacthive-tasks-${meetingId.slice(0, 8)}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
    setNote(`Downloaded ${items.length} task${items.length === 1 ? '' : 's'} for ImpactHive import.`);
  };

  const csvCell = (v: string) => `"${String(v || '').replace(/"/g, '""')}"`;
  const toCsv = () => [
    'title,assignee,status,source,meeting',
    ...items.map(item => [item.title, item.assignee || 'Unassigned', item.status || 'open', 'GiinMeet action item', meetingTitle].map(csvCell).join(',')),
  ].join('\n');

  const btn: React.CSSProperties = {
    padding: '0.45rem 0.75rem', borderRadius: '8px', minHeight: '40px',
    border: '1px solid rgba(250,189,2,0.55)', backgroundColor: 'rgba(250,189,2,0.1)',
    color: '#FDE68A', fontWeight: 800, fontSize: '0.78rem', cursor: 'pointer',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
      <span style={{ fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
        FOLLOW-UP TASKS FOR IMPACTHIVE
      </span>
      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
        <button type="button" style={btn} onClick={() => download(JSON.stringify(payload(), null, 2), 'application/json;charset=utf-8', 'json')}>
          Download JSON
        </button>
        <button type="button" style={btn} onClick={() => download(toCsv(), 'text/csv;charset=utf-8', 'csv')}>
          Download CSV
        </button>
        <button
          type="button"
          style={btn}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(JSON.stringify(payload(), null, 2));
              setNote('Copied. Paste it into ImpactHive import.');
            } catch (e) {
              setNote('Copy was blocked by the browser. Use the JSON download instead.');
            }
          }}
        >
          Copy for ImpactHive
        </button>
      </div>
      <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
        {note || 'A task file labelled for ImpactHive import. GiinMeet is not connected to ImpactHive yet, so import the file there.'}
      </span>
    </div>
  );
};
