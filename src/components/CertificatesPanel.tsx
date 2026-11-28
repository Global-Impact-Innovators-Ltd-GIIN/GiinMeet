import React, { useEffect, useState } from 'react';
import { Award, Download, Printer, RotateCcw } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { giinApi } from '../supabaseClient';
import { parseDurationMinutes } from '../utils/tiers';
import { t } from '../i18n';

// Phase C2a (5), attendance certificates, extended in Phase 7 (E10).
//
// After a training session or class, every attendee automatically gets
// a certificate with their name, the topic and the date, built from the
// Phase C1 attendance events (feature 34) plus the Phase 1 attendance
// rows. The certificate is a branded PDF, drawn on this device with
// jsPDF, free and offline, no provider and no key. Downloading one
// also registers it in the library (feature 28), so certificates are
// downloadable from the library afterwards too.
//
// Phase 7 (E10) additions: the host can switch certificates on or off
// for one meeting (on by default, from the schedule form or here);
// the certificate now names the host and the meeting length in hours
// when known; and each certificate can be printed as well as
// downloaded (the PDF opens in a new tab for printing).
//
// States are all explicit: loading, off (host switch), empty when no
// attendance was recorded, error with a retry, and the attendee list
// when ready.
interface Props {
  meetingId: string;
  meetingTitle: string;
  meetingDate?: string;
  hostName?: string;
  duration?: string | null;
}

interface Attendee {
  name: string;
  joinedAt?: string | null;
}

export interface CertificateOptions {
  hostName?: string | null;
  hoursText?: string | null;
}

export function formatHoursText(duration?: string | null): string | null {
  const mins = parseDurationMinutes(duration);
  if (!mins || mins <= 0) return null;
  if (mins >= 60 && mins % 60 === 0) {
    const h = mins / 60;
    return `${h} ${h === 1 ? t('cert.hour') : t('cert.hours')}`;
  }
  if (mins >= 60) {
    const h = Math.round((mins / 60) * 10) / 10;
    return `${h} ${t('cert.hours')}`;
  }
  return `${mins} ${mins === 1 ? t('cert.minute') : t('cert.minutes')}`;
}

function buildCertificateDoc(
  attendeeName: string,
  meetingTitle: string,
  meetingDate: string,
  opts?: CertificateOptions,
): jsPDF {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = 297;
  const pageH = 210;
  // Gold double border, the GiinMeet premium frame.
  doc.setDrawColor(212, 175, 55);
  doc.setLineWidth(1.2);
  doc.rect(10, 10, pageW - 20, pageH - 20);
  doc.setLineWidth(0.4);
  doc.rect(13, 13, pageW - 26, pageH - 26);
  // Brand and heading.
  doc.setTextColor(0, 32, 91);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text('GIINMEET', pageW / 2, 34, { align: 'center' });
  doc.setFontSize(13);
  doc.setTextColor(90, 90, 90);
  doc.setFont('helvetica', 'normal');
  doc.text('Certificate of Attendance', pageW / 2, 46, { align: 'center' });
  doc.setDrawColor(212, 175, 55);
  doc.setLineWidth(0.6);
  doc.line(pageW / 2 - 30, 52, pageW / 2 + 30, 52);
  // Body.
  doc.setTextColor(60, 60, 60);
  doc.setFontSize(12);
  doc.text('This certificate is awarded to', pageW / 2, 72, { align: 'center' });
  doc.setTextColor(11, 15, 25);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(30);
  doc.text(attendeeName.slice(0, 60), pageW / 2, 92, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(12);
  doc.setTextColor(60, 60, 60);
  doc.text('for attending', pageW / 2, 108, { align: 'center' });
  doc.setTextColor(0, 32, 91);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  const topicLines = doc.splitTextToSize(meetingTitle.slice(0, 160), 220);
  doc.text(topicLines, pageW / 2, 122, { align: 'center' });
  const topicHeight = topicLines.length * 7;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(12);
  doc.setTextColor(60, 60, 60);
  const dateY = 122 + topicHeight + 8;
  doc.text(`on ${meetingDate}`, pageW / 2, dateY, { align: 'center' });
  // Host and length, when known, on one line under the date.
  const details: string[] = [];
  if (opts?.hostName) details.push(t('cert.hosted_by', { v1: opts.hostName.slice(0, 60) }));
  if (opts?.hoursText) details.push(t('cert.duration_hours', { v1: opts.hoursText }));
  if (details.length > 0 && dateY + 10 < 176) {
    doc.setFontSize(11);
    doc.text(details.join('  \u2022  '), pageW / 2, dateY + 10, { align: 'center' });
  }
  // Sign-off.
  doc.setFontSize(11);
  doc.text('GiinMeet', pageW / 2, 178, { align: 'center' });
  doc.setFontSize(9);
  doc.setTextColor(120, 120, 120);
  doc.text('Issued from the recorded attendance of this meeting.', pageW / 2, 186, { align: 'center' });
  return doc;
}

export function downloadCertificatePdf(
  attendeeName: string,
  meetingTitle: string,
  meetingDate: string,
  opts?: CertificateOptions,
): void {
  const doc = buildCertificateDoc(attendeeName, meetingTitle, meetingDate, opts);
  const safeName = attendeeName.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || 'attendee';
  doc.save(t('cert.giinmeet_certificate_pdf', { v1: safeName }));
}

export function printCertificatePdf(
  attendeeName: string,
  meetingTitle: string,
  meetingDate: string,
  opts?: CertificateOptions,
): boolean {
  const doc = buildCertificateDoc(attendeeName, meetingTitle, meetingDate, opts);
  const blob = doc.output('blob');
  const url = URL.createObjectURL(blob);
  const win = window.open(url, '_blank', 'noopener,noreferrer');
  if (!win) {
    // Pop-up blocked: fall back to a download, the PDF is printable
    // from any viewer, instead of losing the certificate silently.
    URL.revokeObjectURL(url);
    downloadCertificatePdf(attendeeName, meetingTitle, meetingDate, opts);
    return false;
  }
  win.addEventListener('load', () => {
    try { win.print(); } catch (e) { /* printing is best effort */ }
  });
  setTimeout(() => URL.revokeObjectURL(url), 60 * 1000);
  return true;
}

export const CertificatesPanel: React.FC<Props> = ({ meetingId, meetingTitle, meetingDate, hostName, duration }) => {
  const [attendees, setAttendees] = useState<Attendee[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [when, setWhen] = useState('');
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [isHost, setIsHost] = useState(false);
  const [serverHost, setServerHost] = useState<string | null>(null);
  const [serverDuration, setServerDuration] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const result: any = await giinApi.getCertificateAttendees(meetingId);
    setLoading(false);
    if (result?.ok) {
      setAttendees(result.attendees || []);
      setIsHost(result.isHost === true);
      setServerHost(result.meeting?.host || null);
      setServerDuration(result.meeting?.duration || null);
      const raw = result.meeting?.time || meetingDate || '';
      const d = raw ? new Date(raw) : null;
      setWhen(d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString([], { year: 'numeric', month: 'long', day: 'numeric' }) : '');
      // Until giinmeet_phase7_e10_certificates.sql runs, an off choice
      // made at scheduling lives only in this device's localStorage.
      let localOff = false;
      try { localOff = localStorage.getItem(`giin_cert_${meetingId}`) === 'false'; } catch (e) { /* storage is best effort */ }
      setEnabled(result.meeting?.certificatesEnabled === false || localOff ? false : true);
    } else if (result?.reason === 'CERTIFICATES_DISABLED') {
      setIsHost(result.isHost === true);
      setServerHost(result.meeting?.host || null);
      setServerDuration(result.meeting?.duration || null);
      setAttendees([]);
      setEnabled(false);
    } else if (result?.reason === 'NOT_CONFIGURED') {
      setError(t('cert.certificates_need_the_phase_c1'));
    } else {
      setError(result?.message || t('cert.unavailable'));
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId]);

  const toggleEnabled = async (next: boolean) => {
    setSaving(true);
    setSaveError(null);
    const res: any = await giinApi.setCertificatesEnabled(meetingId, next);
    setSaving(false);
    if (res?.ok) {
      setEnabled(next);
      try {
        if (next) localStorage.removeItem(`giin_cert_${meetingId}`);
        else localStorage.setItem(`giin_cert_${meetingId}`, 'false');
      } catch (e) { /* storage is best effort */ }
      if (next) void load();
      else setAttendees([]);
    } else if (res?.reason === 'NOT_CONFIGURED') {
      setSaveError(t('cert.save_failed'));
    } else {
      setSaveError(res?.message || t('cert.unavailable'));
    }
  };

  const certOpts = (): CertificateOptions => ({
    hostName: serverHost || hostName || null,
    hoursText: formatHoursText(serverDuration || duration || null),
  });

  const handleDownload = async (a: Attendee) => {
    const dateText = when || new Date().toLocaleDateString([], { year: 'numeric', month: 'long', day: 'numeric' });
    downloadCertificatePdf(a.name, meetingTitle, dateText, certOpts());
    // Register in the library, best effort: the PDF is already in the
    // person's downloads even if the register call fails.
    const res: any = await giinApi.registerCertificateFile(meetingId, `Certificate, ${a.name}`);
    if (res?.ok) setSavedNote(t('cert.registered'));
  };

  const handlePrint = (a: Attendee) => {
    const dateText = when || new Date().toLocaleDateString([], { year: 'numeric', month: 'long', day: 'numeric' });
    const opened = printCertificatePdf(a.name, meetingTitle, dateText, certOpts());
    if (!opened) setSavedNote(t('cert.registered'));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <Award size={16} color="var(--color-accent)" />
        <h4 style={{ fontSize: '0.9rem', fontWeight: 700, margin: 0 }}>{t('cert.title')}</h4>
      </div>
      <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('cert.hint')}</p>
      {isHost && enabled !== null && (
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={enabled}
            disabled={saving || loading}
            onChange={(e) => void toggleEnabled(e.target.checked)}
            aria-label={t('cert.enable_certificates')}
          />
          {t('cert.enable_certificates')}
        </label>
      )}
      {saveError && (
        <p role="alert" style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{saveError}</p>
      )}
      {loading && <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('cert.loading')}</p>}
      {error && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', alignItems: 'flex-start' }}>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{error}</p>
          <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.35rem 0.7rem', fontSize: '0.75rem' }} onClick={() => void load()}>
            <RotateCcw size={13} /> {t('common.retry')}
          </button>
        </div>
      )}
      {!loading && !error && enabled === false && (
        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('cert.certificates_off')}</p>
      )}
      {!loading && !error && enabled !== false && attendees && attendees.length === 0 && (
        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('cert.noAttendance')}</p>
      )}
      {!loading && !error && enabled !== false && attendees && attendees.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {attendees.map((a) => (
            <div
              key={a.name}
              style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', padding: '0.5rem 0.6rem', border: '1px solid var(--border-color)', borderRadius: '8px' }}
            >
              <span style={{ flex: '1 1 140px', minWidth: 0, fontSize: '0.85rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {a.name}
              </span>
              {when && <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{when}</span>}
              <button
                type="button"
                className="premium-btn premium-btn-secondary"
                style={{ padding: '0.35rem 0.7rem', fontSize: '0.75rem' }}
                onClick={() => void handleDownload(a)}
                aria-label={`${t('cert.download')}: ${a.name}`}
              >
                <Download size={13} /> {t('cert.download')}
              </button>
              <button
                type="button"
                className="premium-btn premium-btn-secondary"
                style={{ padding: '0.35rem 0.7rem', fontSize: '0.75rem' }}
                onClick={() => handlePrint(a)}
                aria-label={`${t('cert.print')}: ${a.name}`}
              >
                <Printer size={13} /> {t('cert.print')}
              </button>
            </div>
          ))}
          {savedNote && <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: 0 }}>{savedNote}</p>}
        </div>
      )}
    </div>
  );
};
