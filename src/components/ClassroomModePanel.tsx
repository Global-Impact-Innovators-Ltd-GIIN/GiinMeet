// Parity Wave D, New 7: Classroom mode.
// One mode combining teacher controls, automatic attendance marking
// and the hand raise queue. It does NOT rebuild the hand raise queue
// or the attendance report: the queue comes from MeetingRoom state
// (sorted first-come order, with reasons) and the attendance rows come
// from the same local attendance record the existing attendance report
// already sends at the end of a meeting. Ending classroom mode saves
// that record through the existing attendance report route.
import React, { useState } from 'react';
import { ChevronLeft, ClipboardList, GraduationCap, MicOff, UserCheck, X } from 'lucide-react';
import { t } from '../i18n';
import { TableDownloadMenu } from './TableDownloadMenu';
import { attendanceExportData } from '../utils/tableExport';

export interface ClassroomAttendanceRow {
  key: string;
  name: string;
  joinedAt: number;
  leftAt: number | null;
}

export interface ClassroomHandRaise {
  userId: string;
  name: string;
  timestamp: number;
  reason?: string | null;
}

export interface ClassroomWaiting {
  id: string;
  name: string;
}

export interface ClassroomSpotlightPerson {
  key: string;
  name: string;
}

interface ClassroomModePanelProps {
  meetingTitle: string;
  className: string;
  attendance: ClassroomAttendanceRow[];
  handRaises: ClassroomHandRaise[];
  participants: ClassroomSpotlightPerson[];
  spotlightKey: string | null;
  waiting: ClassroomWaiting[];
  onMuteAll: () => void;
  onAdmitAll: () => void;
  onAdmitOne: (id: string) => void;
  onCallOnNext: () => void;
  onLowerHand: (userId: string) => void;
  onSpotlight: (key: string) => void;
  onClearSpotlight: () => void;
  onSaveAttendance: () => Promise<void>;
  onOpenAssignments: () => void;
  onClose: () => void;
}

const fmtTime = (ms: number): string => {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

export const ClassroomModePanel: React.FC<ClassroomModePanelProps> = ({
  meetingTitle, className, attendance, handRaises, participants, spotlightKey, waiting,
  onMuteAll, onAdmitAll, onAdmitOne, onCallOnNext, onLowerHand, onSpotlight, onClearSpotlight,
  onSaveAttendance, onOpenAssignments, onClose,
}) => {
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const present = attendance.filter((r) => !r.leftAt);
  const sortedAttendance = [...attendance].sort((a, b) => a.joinedAt - b.joinedAt);

  const endClassroomMode = async () => {
    setSaving(true);
    await onSaveAttendance();
    setSaving(false);
    setSaved(true);
  };

  return (
    <div className="solid-mode-panel" style={{ position: 'fixed', inset: 0, zIndex: 300, overflowY: 'auto' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', padding: '1.5rem 2rem', maxWidth: '960px', margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px',
              minHeight: '44px', padding: '0.55rem 1rem', borderRadius: '10px',
              border: '1px solid rgba(250,189,2,0.6)', backgroundColor: 'rgba(250,189,2,0.14)',
              color: '#FDE68A', fontWeight: 800, fontSize: '0.9rem', cursor: 'pointer',
            }}
          >
            <ChevronLeft size={17} /> Back to meeting
          </button>
          <GraduationCap size={20} color="var(--color-accent)" />
          <h2 style={{ fontSize: '1.35rem', fontFamily: 'var(--font-heading)', margin: 0 }}>{t('classroom.title')}</h2>
        </div>
        <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>
          {t('classroom.hint')} {meetingTitle} {className ? `, ${className}` : ''}
        </p>

        <div className="glass-panel" style={{ padding: '1.25rem 1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: '0.5rem' }}>
            <strong style={{ fontSize: '1rem' }}>{t('classroom.attendance')}</strong>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#6EE7B7' }}>{t('classroom.marked_auto')}</span>
              <TableDownloadMenu
                label="Download attendance"
                variant="secondary"
                getData={() => attendanceExportData(meetingTitle, 'giinmeet-attendance', attendance)}
              />
            </span>
          </div>
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: '0.5rem 0 0' }}>
            {present.length} / {attendance.length} {t('classroom.present')}
          </p>
          {sortedAttendance.length === 0 ? (
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0.5rem 0 0' }}>{t('classroom.no_attendance')}</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', marginTop: '0.5rem' }}>
              {sortedAttendance.map((r) => (
                <div key={r.key} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.5rem 0', borderBottom: '1px solid var(--border-color)', fontSize: '0.9rem' }}>
                  <span style={{ flex: 1, fontWeight: 600 }}>{r.name}</span>
                  <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{fmtTime(r.joinedAt)}</span>
                  {r.leftAt ? (
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('classroom.left_at', { v1: fmtTime(r.leftAt) })}</span>
                  ) : (
                    <span style={{ fontSize: '0.8rem', color: '#6EE7B7', fontWeight: 700 }}>{t('classroom.present')}</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="glass-panel" style={{ padding: '1.25rem 1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <strong style={{ fontSize: '1rem' }}>{t('classroom.hand_queue')} ({handRaises.length})</strong>
            {handRaises.length > 0 && (
              <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }} onClick={onCallOnNext}>
                {t('room.call_on_next')}
              </button>
            )}
          </div>
          {handRaises.length === 0 ? (
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0.5rem 0 0' }}>{t('classroom.no_hands')}</p>
          ) : (
            handRaises.map((hr, index) => (
              <div key={hr.userId} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.6rem 0', borderBottom: '1px solid var(--border-color)', fontSize: '0.9rem' }}>
                <span style={{ fontWeight: 800, color: 'var(--color-accent)' }}>#{index + 1}</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontWeight: 600 }}>{hr.name}</span>
                  {hr.reason && <span style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>{hr.reason}</span>}
                </span>
                <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.35rem 0.7rem', fontSize: '0.8rem' }} onClick={() => onLowerHand(hr.userId)}>
                  {t('room.lower')}
                </button>
              </div>
            ))
          )}
        </div>

        <div className="glass-panel" style={{ padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <strong style={{ fontSize: '1rem' }}>{t('classroom.teacher_controls')}</strong>
          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
            <button type="button" className="premium-btn premium-btn-primary" onClick={onMuteAll}>
              <MicOff size={15} /> {t('classroom.mute_all')}
            </button>
            <button type="button" className="premium-btn premium-btn-secondary" disabled={waiting.length === 0} onClick={onAdmitAll}>
              <UserCheck size={15} /> {t('classroom.admit_all', { v1: String(waiting.length) })}
            </button>
            <button type="button" className="premium-btn premium-btn-secondary" onClick={onOpenAssignments}>
              <ClipboardList size={15} /> {t('lessons.assignments')}
            </button>
          </div>
          {waiting.length > 0 && (
            <div>
              <p style={{ fontSize: '0.85rem', fontWeight: 700, margin: '0 0 0.5rem' }}>{t('classroom.waiting')}</p>
              {waiting.map((w) => (
                <div key={w.id} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.4rem 0', fontSize: '0.9rem' }}>
                  <span style={{ flex: 1 }}>{w.name}</span>
                  <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.35rem 0.7rem', fontSize: '0.8rem' }} onClick={() => onAdmitOne(w.id)}>
                    {t('classroom.admit')}
                  </button>
                </div>
              ))}
            </div>
          )}
          <div>
            <p style={{ fontSize: '0.85rem', fontWeight: 700, margin: '0 0 0.5rem' }}>{t('classroom.spotlight')}</p>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              {participants.map((p) => (
                <button
                  key={p.key} type="button"
                  className={spotlightKey === p.key ? 'premium-btn premium-btn-primary' : 'premium-btn premium-btn-secondary'}
                  style={{ padding: '0.4rem 0.8rem', fontSize: '0.85rem' }}
                  onClick={() => onSpotlight(p.key)}
                >
                  {p.name}
                </button>
              ))}
              {spotlightKey && (
                <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.4rem 0.8rem', fontSize: '0.85rem' }} onClick={onClearSpotlight}>
                  <X size={14} /> {t('classroom.clear_spotlight')}
                </button>
              )}
            </div>
            {participants.length === 0 && <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('classroom.no_participants')}</p>}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" className="premium-btn premium-btn-primary" disabled={saving} onClick={() => void endClassroomMode()}>
            {saving ? t('common.loading') : t('classroom.end_and_save')}
          </button>
          {saved && <span style={{ fontSize: '0.85rem', color: '#6EE7B7', fontWeight: 700 }}>{t('classroom.attendance_saved')}</span>}
        </div>
      </div>
    </div>
  );
};
