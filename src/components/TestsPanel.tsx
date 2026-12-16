// GiinMeet Online Tests — host hub (parity build, Wave A).
//
// The Tests side-panel home: my tests, create flow (basics, questions,
// settings, people), question bank, templates, import, preview, test
// dashboard entry, invitations and company technical tests, student
// history and certificates. Taking a test lives in TestsTake.tsx,
// teacher tools in TestsTeacher.tsx.
//
// Data is local-first (src/utils/testsStore.ts) with a best-effort
// server mirror. Paid tests go through the payments abstraction in
// src/utils/payments.ts: until a provider is connected every paid
// test is a reservation, never a charge.

import React, { useEffect, useMemo, useState } from 'react';
import {
  Award, BookOpen, Building2, CalendarDays, ChevronLeft, Copy,
  Download, Eye, FileText, Flag, GraduationCap, History, Mail, Plus, Search,
  Send, Share2, ShieldCheck, Timer, Upload, Users, X,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import { giinApi } from '../supabaseClient';
import { t } from '../i18n';
import {
  TEST_TEMPLATES, gradeAttempt, isTestOpen, newId, newPasscode, parseImportedQuestions,
  resultsToCsv, scorePercent, totalMarks, QUESTION_TYPES,
} from '../utils/tests';
import type {
  TestAttempt, TestCertificate, TestDef, TestInvitation, TestQuestion,
  QuestionType, TestTemplateKind,
} from '../utils/tests';
import { loadTestsData, saveTestsData, syncToServer, testInviteLink, testPost } from '../utils/testsStore';
import type { TestsData } from '../utils/testsStore';
import { TestsTake } from './TestsTake';
import { TestsTeacher } from './TestsTeacher';
import { formatMoney, getPaymentProvider, PAYMENT_CURRENCIES } from '../utils/payments';

type Screen =
  | 'list' | 'create' | 'bank' | 'preview' | 'teacher' | 'invites'
  | 'history' | 'certificates' | 'take';

const btnPrimary: React.CSSProperties = {
  height: '40px', padding: '0 1.1rem', borderRadius: '8px', border: 'none',
  background: 'var(--color-primary, #1a2a4a)', color: '#fff', fontWeight: 600,
  cursor: 'pointer', fontSize: '0.9rem',
};
const btnSecondary: React.CSSProperties = {
  height: '40px', padding: '0 1rem', borderRadius: '8px',
  border: '1px solid var(--hatch-widget-border, #ccc)', background: 'transparent',
  color: 'inherit', fontWeight: 600, cursor: 'pointer', fontSize: '0.9rem',
};
const inputStyle: React.CSSProperties = {
  width: '100%', padding: '0.6rem 0.75rem', borderRadius: '8px',
  border: '1px solid var(--hatch-widget-border, #ccc)', background: 'transparent',
  color: 'inherit', fontSize: '0.95rem', boxSizing: 'border-box',
};
const cardStyle: React.CSSProperties = {
  border: '1px solid var(--hatch-widget-border, #ddd)', borderRadius: '12px',
  padding: '1rem', background: 'var(--hatch-widget-surface, transparent)',
};
const labelStyle: React.CSSProperties = { display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.3rem' };

function emptyDraft(kind: 'class' | 'company', template: TestTemplateKind): TestDef {
  const tpl = TEST_TEMPLATES.find((x) => x.kind === template)?.defaults || {};
  const now = new Date();
  const close = new Date(now.getTime() + 7 * 24 * 3600 * 1000);
  return {
    id: newId('test'),
    title: '', subject: '', description: '',
    instructions: 'Answer every question. The timer cannot be paused. Your paper is unique to you.',
    kind, template, lessonLink: '',
    timeLimitMinutes: tpl.timeLimitMinutes ?? 45,
    perQuestionSeconds: tpl.perQuestionSeconds ?? 0,
    passMark: tpl.passMark ?? 50,
    randomiseQuestions: true, randomiseOptions: true,
    drawFromBank: kind === 'company', drawCount: 10,
    opensAt: now.toISOString().slice(0, 16), closesAt: close.toISOString().slice(0, 16),
    attemptsAllowed: tpl.attemptsAllowed ?? 1,
    allowFlag: tpl.allowFlag ?? true,
    allowCalculator: tpl.allowCalculator ?? true,
    allowNotepad: tpl.allowNotepad ?? true,
    allowScratch: tpl.allowScratch ?? true,
    showReviewBeforeSubmit: tpl.showReviewBeforeSubmit ?? true,
    allowResume: tpl.allowResume ?? true,
    largeTextDefault: false, extraTimeMinutes: 0,
    releaseMode: tpl.releaseMode ?? 'instant',
    showAnswers: tpl.showAnswers ?? 'after_submit',
    practice: false, feeCents: 0, currency: 'RWF', certificateOn: true,
    seats: kind === 'company' ? 40 : 30,
    passcode: newPasscode(),
    linkExpiry: close.toISOString().slice(0, 16),
    retakeMax: tpl.retakeMax ?? 0,
    retakeWaitHours: tpl.retakeWaitHours ?? 0,
    retakeCounts: tpl.retakeCounts ?? 'highest',
    status: 'draft', createdBy: '', createdAt: new Date().toISOString(),
    questionIds: [],
  };
}

function emptyQuestion(): TestQuestion {
  return {
    id: newId('q'), text: '', type: 'mcq', marks: 1, category: 'General',
    topic: '', section: 'General', options: ['', '', '', ''], correctIndex: 0,
    explanation: '', rubric: '',
  };
}

export function buildTestCertificatePdf(cert: TestCertificate): jsPDF {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setFillColor(26, 42, 74);
  doc.rect(0, 0, 297, 210, 'F');
  doc.setFillColor(255, 255, 255);
  doc.rect(8, 8, 281, 194, 'F');
  doc.setDrawColor(201, 162, 39);
  doc.setLineWidth(1.2);
  doc.rect(12, 12, 273, 186, 'S');
  doc.setTextColor(26, 42, 74);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(26);
  doc.text('CERTIFICATE OF ACHIEVEMENT', 148.5, 45, { align: 'center' });
  doc.setFontSize(13);
  doc.setFont('helvetica', 'normal');
  doc.text('GiinMeet Online Tests', 148.5, 58, { align: 'center' });
  doc.setFontSize(20);
  doc.setFont('helvetica', 'bold');
  doc.text(cert.candidateName, 148.5, 85, { align: 'center' });
  doc.setFontSize(13);
  doc.setFont('helvetica', 'normal');
  doc.text(`passed ${cert.testTitle} with ${cert.scorePercent}%.`, 148.5, 102, { align: 'center' });
  doc.setFontSize(11);
  doc.setTextColor(90, 90, 90);
  doc.text(`GiinMeet  |  ${new Date(cert.issuedAt).toLocaleDateString()}  |  ${cert.code}`, 148.5, 125, { align: 'center' });
  doc.text('Issued automatically on passing. Verify with the certificate code.', 148.5, 140, { align: 'center' });
  return doc;
}

export type TestsMode = 'online' | 'company' | 'trust';

const TESTS_MODE_META: Record<TestsMode, {
  title: string;
  createLabel: string;
  kind: 'class' | 'company';
  template: TestTemplateKind;
  matches: (test: TestDef) => boolean;
}> = {
  online: {
    title: 'Online Test',
    createLabel: 'New online test',
    kind: 'class',
    template: 'class_test',
    matches: (test) => test.kind === 'class' && test.template !== 'certification',
  },
  company: {
    title: 'Company Technical Test',
    createLabel: 'New company test',
    kind: 'company',
    template: 'job_screening',
    matches: (test) => test.kind === 'company' && test.template !== 'certification',
  },
  trust: {
    title: 'GIIN Trust Test',
    createLabel: 'New Trust Test',
    kind: 'company',
    template: 'certification',
    matches: (test) => test.template === 'certification',
  },
};

export const TestsPanel: React.FC<{ mode?: TestsMode }> = ({ mode = 'online' }) => {
  const modeMeta = TESTS_MODE_META[mode];
  const [data, setData] = useState<TestsData>(() => loadTestsData());
  const [screen, setScreen] = useState<Screen>('list');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');
  const [syncNote, setSyncNote] = useState('');
  const [takeToken, setTakeToken] = useState<string | null>(null);
  const [draft, setDraft] = useState<TestDef | null>(null);
  const [step, setStep] = useState(1);
  const [qDraft, setQDraft] = useState<TestQuestion>(emptyQuestion());
  const [importText, setImportText] = useState('');
  const [importResult, setImportResult] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [historyFilter, setHistoryFilter] = useState('');

  useEffect(() => { saveTestsData(data); }, [data]);

  // A candidate link is #/test?token=... : open the take flow.
  useEffect(() => {
    const hash = window.location.hash;
    const m = hash.match(/#\/test\?token=([^&]+)/);
    if (m) {
      setTakeToken(decodeURIComponent(m[1]));
      setScreen('take');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selected = useMemo(
    () => data.tests.find((x) => x.id === selectedId) || null,
    [data.tests, selectedId],
  );

  const filteredTests = useMemo(() => {
    const inMode = data.tests.filter((x) => modeMeta.matches(x));
    const q = search.trim().toLowerCase();
    if (!q) return inMode;
    return inMode.filter((x) =>
      (x.title + ' ' + x.subject + ' ' + x.description).toLowerCase().includes(q),
    );
    // modeMeta is fixed for the life of this mount, App remounts per mode.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.tests, search, mode]);

  const updateDraft = (patch: Partial<TestDef>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
  };

  const startCreate = (kind: 'class' | 'company', template: TestTemplateKind) => {
    setDraft(emptyDraft(kind, template));
    setStep(1);
    setScreen('create');
  };

  const saveDraft = (publish: boolean) => {
    if (!draft) return;
    if (!draft.title.trim()) {
      setNotice(t('tests.need_title'));
      return;
    }
    const finalDraft: TestDef = { ...draft, status: publish ? 'published' : 'draft' };
    setData((d) => {
      const exists = d.tests.some((x) => x.id === finalDraft.id);
      return {
        ...d,
        tests: exists ? d.tests.map((x) => (x.id === finalDraft.id ? finalDraft : x)) : [...d.tests, finalDraft],
      };
    });
    setSelectedId(finalDraft.id);
    setNotice(publish ? t('tests.published') : t('tests.saved_draft'));
    void syncToServer('create', { test: finalDraft }).then((ok) => {
      setSyncNote(ok ? '' : t('tests.local_only_note'));
    });
    setScreen('list');
  };

  const addQuestionToBank = () => {
    if (!qDraft.text.trim()) {
      setNotice(t('tests.need_question_text'));
      return;
    }
    if (qDraft.type === 'mcq' && (qDraft.options || []).filter((o) => o.trim()).length < 2) {
      setNotice(t('tests.need_two_options'));
      return;
    }
    const q: TestQuestion = { ...qDraft, options: (qDraft.options || []).filter((o) => o.trim()) };
    setData((d) => ({ ...d, bank: [...d.bank, q] }));
    if (draft) updateDraft({ questionIds: [...draft.questionIds, q.id] });
    setQDraft(emptyQuestion());
    setNotice(t('tests.question_added'));
  };

  const runImport = () => {
    const { questions, errors } = parseImportedQuestions(importText);
    if (questions.length > 0) {
      setData((d) => ({ ...d, bank: [...d.bank, ...questions] }));
      if (draft) {
        updateDraft({ questionIds: [...draft.questionIds, ...questions.map((q) => q.id)] });
      }
    }
    setImportResult(
      (questions.length > 0 ? t('tests.imported_count').replace('{v1}', String(questions.length)) + ' ' : '') +
      errors.join(' '),
    );
  };

  const addInvite = () => {
    if (!selected || !inviteEmail.trim() || !inviteName.trim()) {
      setNotice(t('tests.need_invite_name_email'));
      return;
    }
    const inv: TestInvitation = {
      id: newId('inv'), testId: selected.id, name: inviteName.trim(),
      email: inviteEmail.trim().toLowerCase(), token: newId('tk'),
      linkExpiry: selected.linkExpiry, sentAt: null, openedAt: null,
      startedAt: null, finishedAt: null, status: 'pending', mailError: '',
    };
    setData((d) => ({ ...d, invitations: [...d.invitations, inv] }));
    setInviteName('');
    setInviteEmail('');
    setNotice(t('tests.invite_added'));
  };

  const sendBulkInvites = async () => {
    if (!selected) return;
    const pending = data.invitations.filter((i) => i.testId === selected.id && (i.status === 'pending' || i.status === 'failed'));
    if (pending.length === 0) {
      setNotice(t('tests.no_pending_invites'));
      return;
    }
    let token: string | undefined;
    try {
      token = await giinApi.interviewSessionToken();
    } catch (e) {
      token = undefined;
    }
    if (!token) {
      setNotice(t('tests.sign_in_to_email'));
      return;
    }
    try {
      const res: any = await testPost('invite-bulk', {
        accessToken: token,
        testId: selected.id,
        people: pending.map((p) => ({ name: p.name, email: p.email, token: p.token })),
      });
      const results: { email: string; sent: boolean; error?: string }[] = res.results || [];
      setData((d) => ({
        ...d,
        invitations: d.invitations.map((inv) => {
          const r = results.find((x) => x.email === inv.email);
          if (!r) return inv;
          return { ...inv, status: r.sent ? 'sent' : 'failed', sentAt: r.sent ? new Date().toISOString() : inv.sentAt, mailError: r.sent ? '' : (r.error || '') };
        }),
      }));
      const sentCount = results.filter((r) => r.sent).length;
      setNotice(
        sentCount === pending.length
          ? t('tests.bulk_sent').replace('{v1}', String(sentCount))
          : t('tests.bulk_partial').replace('{v1}', String(sentCount)).replace('{v2}', String(pending.length)),
      );
    } catch (e: any) {
      setNotice(e?.message || t('tests.bulk_failed'));
    }
  };

  const exportResultsCsv = (test: TestDef) => {
    const attempts = data.attempts.filter((a) => a.testId === test.id && a.status !== 'in_progress');
    const rows = attempts.map((a) => {
      const g = gradeAttempt(a.paper, a.answers);
      const earned = (a.totalScore ?? g.autoScore) || 0;
      return {
        candidate: a.candidateName, email: a.candidateEmail, paper_id: a.paperId,
        score: earned, possible: g.possible, percent: scorePercent(earned, g.possible),
        passed: a.passed === null ? '' : a.passed ? 'Pass' : 'Fail',
        flags: a.flags.length, time_away_seconds: a.timeAwaySeconds,
        submitted: a.submittedAt || '',
      };
    });
    const blob = new Blob([resultsToCsv(rows)], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const aEl = document.createElement('a');
    aEl.href = url;
    aEl.download = `${test.title.replace(/[^a-z0-9]+/gi, '_')}_results.csv`;
    aEl.click();
    URL.revokeObjectURL(url);
  };

  const exportResultsPdf = (test: TestDef) => {
    const attempts = data.attempts.filter((a) => a.testId === test.id && a.status !== 'in_progress');
    const doc = new jsPDF();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text(`Test results: ${test.title}`, 14, 18);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    let y = 30;
    doc.text(`Subject: ${test.subject}  |  Pass mark: ${test.passMark}%  |  Candidates: ${attempts.length}`, 14, y);
    y += 10;
    attempts.forEach((a) => {
      const g = gradeAttempt(a.paper, a.answers);
      const earned = (a.totalScore ?? g.autoScore) || 0;
      doc.text(`${a.candidateName} (${a.candidateEmail})  ${a.paperId}  ${scorePercent(earned, g.possible)}%  ${a.passed ? 'Pass' : a.passed === false ? 'Fail' : 'Not graded'}  Flags: ${a.flags.length}`, 14, y);
      y += 8;
      if (y > 270) { doc.addPage(); y = 20; }
    });
    if (attempts.length === 0) doc.text('No finished attempts yet.', 14, y);
    doc.save(`${test.title.replace(/[^a-z0-9]+/gi, '_')}_results.pdf`);
  };

  const downloadCertificate = (cert: TestCertificate) => {
    buildTestCertificatePdf(cert).save(`GiinMeet_Certificate_${cert.code}.pdf`);
  };

  const emailCertificate = async (cert: TestCertificate) => {
    let token: string | undefined;
    try { token = await giinApi.interviewSessionToken(); } catch (e) { token = undefined; }
    if (!token) {
      setNotice(t('tests.sign_in_to_email'));
      return;
    }
    try {
      const res: any = await testPost('email-certificate', { accessToken: token, certificate: cert });
      if (res.emailed) {
        setData((d) => ({ ...d, certificates: d.certificates.map((c) => (c.id === cert.id ? { ...c, emailed: true } : c)) }));
        setNotice(t('tests.certificate_emailed'));
      } else {
        setNotice(res.message || t('tests.certificate_email_failed'));
      }
    } catch (e: any) {
      setNotice(e?.message || t('tests.certificate_email_failed'));
    }
  };

  const shareResult = async (attempt: TestAttempt) => {
    const test = data.tests.find((x) => x.id === attempt.testId);
    const g = gradeAttempt(attempt.paper, attempt.answers);
    const earned = (attempt.totalScore ?? g.autoScore) || 0;
    const text = `I scored ${scorePercent(earned, g.possible)}% on "${test?.title || 'a GiinMeet test'}" (${attempt.paperId}).`;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'GiinMeet test result', text });
        return;
      }
      throw new Error('no share');
    } catch (e) {
      try {
        await navigator.clipboard.writeText(text);
        setNotice(t('tests.share_copied'));
      } catch (err) {
        setNotice(text);
      }
    }
  };

  const openTakeForToken = (token: string) => {
    setTakeToken(token);
    setScreen('take');
  };

  // ---- take flow (candidate link or preview) ----
  if (screen === 'take') {
    const inv = takeToken ? data.invitations.find((i) => i.token === takeToken) : null;
    const test = inv ? data.tests.find((x) => x.id === inv.testId) : selected;
    if (!test) {
      return (
        <div style={{ maxWidth: '880px', margin: '0 auto' }}>
          <p>{t('tests.invalid_link')}</p>
          <button type="button" style={btnSecondary} onClick={() => { setScreen('list'); setTakeToken(null); }}>{t('tests.back_to_tests')}</button>
        </div>
      );
    }
    return (
      <TestsTake
        data={data}
        setData={setData}
        test={test}
        invitation={inv || null}
        preview={!inv}
        onExit={() => { setScreen('list'); setTakeToken(null); window.location.hash = '#/tests'; }}
      />
    );
  }

  if (screen === 'teacher' && selected) {
    return (
      <TestsTeacher
        data={data}
        setData={setData}
        test={selected}
        onBack={() => setScreen('list')}
        onExportCsv={() => exportResultsCsv(selected)}
        onExportPdf={() => exportResultsPdf(selected)}
      />
    );
  }

  // ---- create wizard ----
  if (screen === 'create' && draft) {
    const draftQuestions = data.bank.filter((q) => draft.questionIds.includes(q.id));
    const marks = totalMarks(draftQuestions);
    return (
      <div style={{ maxWidth: '880px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <button type="button" style={{ ...btnSecondary, alignSelf: 'flex-start' }} onClick={() => setScreen('list')}>
          <ChevronLeft size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.back_to_tests')}
        </button>
        <h2 style={{ margin: 0 }}>{t('tests.create_test')}</h2>
        <p style={{ margin: 0, color: 'var(--text-muted)' }}>
          {t('tests.step_of').replace('{v1}', String(step)).replace('{v2}', '4')}
          {step === 1 ? ' ' + t('tests.step_basics') : step === 2 ? ' ' + t('tests.step_questions') : step === 3 ? ' ' + t('tests.step_settings') : ' ' + t('tests.step_people')}
        </p>
        {notice && <p style={{ background: 'var(--hatch-widget-surface-muted)', padding: '0.75rem', borderRadius: '8px' }}>{notice}</p>}

        {step === 1 && (
          <div style={cardStyle}>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
              <button type="button" style={draft.kind === 'class' ? btnPrimary : btnSecondary} onClick={() => updateDraft({ kind: 'class' })}>{t('tests.kind_class')}</button>
              <button type="button" style={draft.kind === 'company' ? btnPrimary : btnSecondary} onClick={() => updateDraft({ kind: 'company', drawFromBank: true })}>{t('tests.kind_company')}</button>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
              {(['class_test', 'entrance_exam', 'certification', 'job_screening'] as TestTemplateKind[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  style={draft.template === k ? btnPrimary : btnSecondary}
                  onClick={() => {
                    const tpl = TEST_TEMPLATES.find((x) => x.kind === k)?.defaults || {};
                    updateDraft({ template: k, ...tpl });
                  }}
                >
                  {t('tests.template_' + k)}
                </button>
              ))}
            </div>
            <label style={labelStyle}>{t('tests.title')}</label>
            <input style={inputStyle} value={draft.title} onChange={(e) => updateDraft({ title: e.target.value })} placeholder={t('tests.title_placeholder')} />
            <div style={{ height: '0.75rem' }} />
            <label style={labelStyle}>{t('tests.subject')}</label>
            <input style={inputStyle} value={draft.subject} onChange={(e) => updateDraft({ subject: e.target.value })} />
            <div style={{ height: '0.75rem' }} />
            <label style={labelStyle}>{t('tests.description')}</label>
            <textarea style={{ ...inputStyle, minHeight: '70px' }} value={draft.description} onChange={(e) => updateDraft({ description: e.target.value })} />
            <div style={{ height: '0.75rem' }} />
            <label style={labelStyle}>{t('tests.instructions')}</label>
            <textarea style={{ ...inputStyle, minHeight: '70px' }} value={draft.instructions} onChange={(e) => updateDraft({ instructions: e.target.value })} />
            <div style={{ height: '0.75rem' }} />
            <label style={labelStyle}>{t('tests.lesson_link')}</label>
            <input style={inputStyle} value={draft.lessonLink} onChange={(e) => updateDraft({ lessonLink: e.target.value })} placeholder={t('tests.lesson_link_placeholder')} />
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem' }}>
              <button type="button" style={btnPrimary} onClick={() => setStep(2)}>{t('tests.next_questions')}</button>
              <button type="button" style={btnSecondary} onClick={() => saveDraft(false)}>{t('tests.save_draft')}</button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={cardStyle}>
              <h3 style={{ marginTop: 0 }}>{t('tests.add_question')}</h3>
              <label style={labelStyle}>{t('tests.question_type')}</label>
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
                {QUESTION_TYPES.map((qt) => (
                  <button key={qt.value} type="button" style={qDraft.type === qt.value ? btnPrimary : btnSecondary}
                    onClick={() => setQDraft((q) => ({ ...q, type: qt.value as QuestionType }))}>
                    {t(qt.labelKey)}
                  </button>
                ))}
              </div>
              <label style={labelStyle}>{t('tests.question_text')}</label>
              <textarea style={{ ...inputStyle, minHeight: '60px' }} value={qDraft.text} onChange={(e) => setQDraft((q) => ({ ...q, text: e.target.value }))} />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.75rem', marginTop: '0.75rem' }}>
                <div><label style={labelStyle}>{t('tests.marks')}</label>
                  <input style={inputStyle} type="number" min={1} value={qDraft.marks} onChange={(e) => setQDraft((q) => ({ ...q, marks: Number(e.target.value) || 1 }))} /></div>
                <div><label style={labelStyle}>{t('tests.category')}</label>
                  <input style={inputStyle} value={qDraft.category} onChange={(e) => setQDraft((q) => ({ ...q, category: e.target.value }))} /></div>
                <div><label style={labelStyle}>{t('tests.section')}</label>
                  <input style={inputStyle} value={qDraft.section} onChange={(e) => setQDraft((q) => ({ ...q, section: e.target.value }))} /></div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginTop: '0.75rem' }}>
                <div><label style={labelStyle}>{t('tests.topic')}</label>
                  <input style={inputStyle} value={qDraft.topic} onChange={(e) => setQDraft((q) => ({ ...q, topic: e.target.value }))} /></div>
                <div><label style={labelStyle}>{t('tests.explanation')}</label>
                  <input style={inputStyle} value={qDraft.explanation || ''} onChange={(e) => setQDraft((q) => ({ ...q, explanation: e.target.value }))} /></div>
              </div>
              {qDraft.type === 'mcq' && (
                <div style={{ marginTop: '0.75rem' }}>
                  <label style={labelStyle}>{t('tests.options')}</label>
                  {(qDraft.options || []).map((opt, i) => (
                    <div key={i} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '0.4rem' }}>
                      <input type="radio" name="correct-option" checked={qDraft.correctIndex === i} onChange={() => setQDraft((q) => ({ ...q, correctIndex: i }))} aria-label={t('tests.mark_correct')} />
                      <input style={inputStyle} value={opt} onChange={(e) => setQDraft((q) => ({ ...q, options: (q.options || []).map((o, j) => (j === i ? e.target.value : o)) }))} placeholder={`${t('tests.option')} ${String.fromCharCode(65 + i)}`} />
                    </div>
                  ))}
                  <button type="button" style={btnSecondary} onClick={() => setQDraft((q) => ({ ...q, options: [...(q.options || []), ''] }))}>{t('tests.add_option')}</button>
                </div>
              )}
              {qDraft.type === 'true_false' && (
                <div style={{ marginTop: '0.75rem', display: 'flex', gap: '0.5rem' }}>
                  <button type="button" style={qDraft.correctBoolean === true ? btnPrimary : btnSecondary} onClick={() => setQDraft((q) => ({ ...q, correctBoolean: true }))}>{t('tests.true')}</button>
                  <button type="button" style={qDraft.correctBoolean === false ? btnPrimary : btnSecondary} onClick={() => setQDraft((q) => ({ ...q, correctBoolean: false }))}>{t('tests.false')}</button>
                </div>
              )}
              {qDraft.type === 'fill_blank' && (
                <div style={{ marginTop: '0.75rem' }}>
                  <label style={labelStyle}>{t('tests.correct_answers_hint')}</label>
                  <input style={inputStyle} value={(qDraft.blanks || []).join('|')} onChange={(e) => setQDraft((q) => ({ ...q, blanks: e.target.value.split('|').map((s) => s.trim()).filter(Boolean) }))} placeholder="answer one | answer two" />
                </div>
              )}
              {qDraft.type === 'matching' && (
                <div style={{ marginTop: '0.75rem' }}>
                  <label style={labelStyle}>{t('tests.matching_hint')}</label>
                  <textarea style={{ ...inputStyle, minHeight: '60px' }} value={(qDraft.pairs || []).map((p) => `${p.left}=${p.right}`).join('\n')}
                    onChange={(e) => setQDraft((q) => ({ ...q, pairs: e.target.value.split('\n').map((l) => { const parts = l.split('='); return { left: (parts[0] || '').trim(), right: (parts[1] || '').trim() }; }).filter((p) => p.left && p.right) }))} placeholder={'TCP=reliable delivery\nUDP=fast, no guarantee'} />
                </div>
              )}
              {qDraft.type === 'code' && (
                <div style={{ marginTop: '0.75rem' }}>
                  <label style={labelStyle}>{t('tests.code_language')}</label>
                  <input style={inputStyle} value={qDraft.codeLanguage || 'javascript'} onChange={(e) => setQDraft((q) => ({ ...q, codeLanguage: e.target.value }))} />
                  <div style={{ height: '0.5rem' }} />
                  <label style={labelStyle}>{t('tests.expected_keywords_hint')}</label>
                  <input style={inputStyle} value={(qDraft.expectedKeywords || []).join('|')} onChange={(e) => setQDraft((q) => ({ ...q, expectedKeywords: e.target.value.split('|').map((s) => s.trim()).filter(Boolean) }))} placeholder="function | return" />
                </div>
              )}
              {(qDraft.type === 'short_answer' || qDraft.type === 'essay') && (
                <div style={{ marginTop: '0.75rem' }}>
                  <label style={labelStyle}>{t('tests.rubric')}</label>
                  <textarea style={{ ...inputStyle, minHeight: '50px' }} value={qDraft.rubric || ''} onChange={(e) => setQDraft((q) => ({ ...q, rubric: e.target.value }))} placeholder={t('tests.rubric_placeholder')} />
                </div>
              )}
              <div style={{ marginTop: '0.75rem' }}>
                <button type="button" style={btnPrimary} onClick={addQuestionToBank}>{t('tests.add_to_bank')}</button>
              </div>
            </div>

            <div style={cardStyle}>
              <h3 style={{ marginTop: 0 }}>{t('tests.import_questions')}</h3>
              <p style={{ marginTop: 0, color: 'var(--text-muted)' }}>{t('tests.import_help')}</p>
              <textarea style={{ ...inputStyle, minHeight: '90px' }} value={importText} onChange={(e) => setImportText(e.target.value)} placeholder={'mcq,What is 2 + 2?,2|3|4|5,D,1,Maths,Arithmetic,Section A'} />
              <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
                <button type="button" style={btnSecondary} onClick={runImport}><Upload size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.import')}</button>
                <label style={{ ...btnSecondary, display: 'inline-flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer' }}>
                  <Upload size={16} /> {t('tests.choose_file')}
                  <input type="file" accept=".csv,.json,.txt" style={{ display: 'none' }} onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    void f.text().then((txt) => setImportText(txt));
                  }} />
                </label>
              </div>
              {importResult && <p>{importResult}</p>}
            </div>

            <div style={cardStyle}>
              <h3 style={{ marginTop: 0 }}>{t('tests.questions_in_test').replace('{v1}', String(draftQuestions.length)).replace('{v2}', String(marks))}</h3>
              {draft.drawFromBank && (
                <p style={{ color: 'var(--text-muted)' }}>
                  {t('tests.draw_from_bank_note')}
                  <input style={{ ...inputStyle, width: '90px', marginLeft: '0.5rem' }} type="number" min={1} value={draft.drawCount} onChange={(e) => updateDraft({ drawCount: Number(e.target.value) || 1 })} />
                </p>
              )}
              {draftQuestions.length === 0 && <p style={{ color: 'var(--text-muted)' }}>{t('tests.no_questions_yet')}</p>}
              {draftQuestions.map((q) => (
                <div key={q.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', padding: '0.5rem 0', borderTop: '1px solid var(--hatch-widget-border, #eee)' }}>
                  <span>{q.text} <small>({t('tests.qtype_' + q.type)} · {q.marks} {t('tests.marks_short')})</small></span>
                  <button type="button" style={btnSecondary} onClick={() => updateDraft({ questionIds: draft.questionIds.filter((id) => id !== q.id) })}><X size={14} /></button>
                </div>
              ))}
              <div style={{ marginTop: '0.75rem' }}>
                <h4>{t('tests.pick_from_bank')}</h4>
                {data.bank.filter((q) => !draft.questionIds.includes(q.id)).slice(0, 10).map((q) => (
                  <div key={q.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', padding: '0.4rem 0' }}>
                    <span>{q.text} <small>({q.category} · {q.marks})</small></span>
                    <button type="button" style={btnSecondary} onClick={() => updateDraft({ questionIds: [...draft.questionIds, q.id] })}><Plus size={14} /></button>
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem' }}>
                <button type="button" style={btnSecondary} onClick={() => setStep(1)}>{t('tests.back')}</button>
                <button type="button" style={btnPrimary} onClick={() => setStep(3)}>{t('tests.next_settings')}</button>
              </div>
            </div>
          </div>
        )}

        {step === 3 && (
          <div style={cardStyle}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <div><label style={labelStyle}>{t('tests.time_limit_minutes')}</label>
                <input style={inputStyle} type="number" min={1} value={draft.timeLimitMinutes} onChange={(e) => updateDraft({ timeLimitMinutes: Number(e.target.value) || 1 })} /></div>
              <div><label style={labelStyle}>{t('tests.per_question_seconds')}</label>
                <input style={inputStyle} type="number" min={0} value={draft.perQuestionSeconds} onChange={(e) => updateDraft({ perQuestionSeconds: Number(e.target.value) || 0 })} /></div>
              <div><label style={labelStyle}>{t('tests.pass_mark')}</label>
                <input style={inputStyle} type="number" min={0} max={100} value={draft.passMark} onChange={(e) => updateDraft({ passMark: Number(e.target.value) || 0 })} /></div>
              <div><label style={labelStyle}>{t('tests.attempts_allowed')}</label>
                <input style={inputStyle} type="number" min={1} value={draft.attemptsAllowed} onChange={(e) => updateDraft({ attemptsAllowed: Number(e.target.value) || 1 })} /></div>
              <div><label style={labelStyle}>{t('tests.opens_at')}</label>
                <input style={inputStyle} type="datetime-local" value={draft.opensAt} onChange={(e) => updateDraft({ opensAt: e.target.value })} /></div>
              <div><label style={labelStyle}>{t('tests.closes_at')}</label>
                <input style={inputStyle} type="datetime-local" value={draft.closesAt} onChange={(e) => updateDraft({ closesAt: e.target.value })} /></div>
              <div><label style={labelStyle}>{t('tests.seats')}</label>
                <input style={inputStyle} type="number" min={1} value={draft.seats} onChange={(e) => updateDraft({ seats: Number(e.target.value) || 1 })} /></div>
              <div><label style={labelStyle}>{t('tests.passcode')}</label>
                <input style={inputStyle} value={draft.passcode} onChange={(e) => updateDraft({ passcode: e.target.value })} /></div>
              <div><label style={labelStyle}>{t('tests.link_expiry')}</label>
                <input style={inputStyle} type="datetime-local" value={draft.linkExpiry} onChange={(e) => updateDraft({ linkExpiry: e.target.value })} /></div>
              <div><label style={labelStyle}>{t('tests.extra_time_minutes')}</label>
                <input style={inputStyle} type="number" min={0} value={draft.extraTimeMinutes} onChange={(e) => updateDraft({ extraTimeMinutes: Number(e.target.value) || 0 })} /></div>
              <div><label style={labelStyle}>{t('tests.retake_max')}</label>
                <input style={inputStyle} type="number" min={0} value={draft.retakeMax} onChange={(e) => updateDraft({ retakeMax: Number(e.target.value) || 0 })} /></div>
              <div><label style={labelStyle}>{t('tests.retake_wait_hours')}</label>
                <input style={inputStyle} type="number" min={0} value={draft.retakeWaitHours} onChange={(e) => updateDraft({ retakeWaitHours: Number(e.target.value) || 0 })} /></div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', marginTop: '1rem' }}>
              {([
                ['randomiseQuestions', 'tests.randomise_questions'],
                ['randomiseOptions', 'tests.randomise_options'],
                ['drawFromBank', 'tests.draw_from_bank'],
                ['allowFlag', 'tests.allow_flag'],
                ['allowCalculator', 'tests.allow_calculator'],
                ['allowNotepad', 'tests.allow_notepad'],
                ['allowScratch', 'tests.allow_scratch'],
                ['showReviewBeforeSubmit', 'tests.show_review'],
                ['allowResume', 'tests.allow_resume'],
                ['largeTextDefault', 'tests.large_text_default'],
                ['practice', 'tests.practice_mode'],
                ['certificateOn', 'tests.certificate_on'],
              ] as [keyof TestDef, string][]).map(([key, labelKey]) => (
                <label key={key} style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', fontSize: '0.9rem' }}>
                  <input type="checkbox" checked={Boolean(draft[key])} onChange={(e) => updateDraft({ [key]: e.target.checked } as Partial<TestDef>)} />
                  {t(labelKey)}
                </label>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginTop: '1rem' }}>
              <div><label style={labelStyle}>{t('tests.release_mode')}</label>
                <select style={inputStyle} value={draft.releaseMode} onChange={(e) => updateDraft({ releaseMode: e.target.value as TestDef['releaseMode'] })}>
                  <option value="instant">{t('tests.release_instant')}</option>
                  <option value="held">{t('tests.release_held')}</option>
                </select></div>
              <div><label style={labelStyle}>{t('tests.show_answers')}</label>
                <select style={inputStyle} value={draft.showAnswers} onChange={(e) => updateDraft({ showAnswers: e.target.value as TestDef['showAnswers'] })}>
                  <option value="never">{t('tests.answers_never')}</option>
                  <option value="after_submit">{t('tests.answers_after_submit')}</option>
                  <option value="after_release">{t('tests.answers_after_release')}</option>
                </select></div>
              <div><label style={labelStyle}>{t('tests.retake_counts')}</label>
                <select style={inputStyle} value={draft.retakeCounts} onChange={(e) => updateDraft({ retakeCounts: e.target.value as TestDef['retakeCounts'] })}>
                  <option value="highest">{t('tests.counts_highest')}</option>
                  <option value="latest">{t('tests.counts_latest')}</option>
                </select></div>
              <div><label style={labelStyle}>{t('tests.fee')}</label>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input style={inputStyle} type="number" min={0} value={Math.round(draft.feeCents / 100)} onChange={(e) => updateDraft({ feeCents: Math.round((Number(e.target.value) || 0) * 100) })} />
                  <select style={inputStyle} value={draft.currency} onChange={(e) => updateDraft({ currency: e.target.value })}>
                    {PAYMENT_CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <small style={{ color: 'var(--text-muted)' }}>
                  {getPaymentProvider().connected
                    ? t('tests.fee_live')
                    : t('tests.fee_reserved')}
                </small></div>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem' }}>
              <button type="button" style={btnSecondary} onClick={() => setStep(2)}>{t('tests.back')}</button>
              <button type="button" style={btnPrimary} onClick={() => setStep(4)}>{t('tests.next_people')}</button>
              <button type="button" style={btnSecondary} onClick={() => {
                if (!draft.title.trim()) { setNotice(t('tests.need_title')); return; }
                const saved: TestDef = { ...draft, status: 'draft' };
                setData((d) => {
                  const exists = d.tests.some((x) => x.id === saved.id);
                  return { ...d, tests: exists ? d.tests.map((x) => (x.id === saved.id ? saved : x)) : [...d.tests, saved] };
                });
                setSelectedId(saved.id);
                setScreen('preview');
              }}>{t('tests.preview')}</button>
            </div>
          </div>
        )}

        {step === 4 && (
          <div style={cardStyle}>
            <h3 style={{ marginTop: 0 }}>{t('tests.step_people')}</h3>
            <p style={{ color: 'var(--text-muted)' }}>{t('tests.people_help')}</p>
            <p>
              {t('tests.total_marks_preview').replace('{v1}', String(marks))} · {t('tests.questions_count').replace('{v1}', String(draftQuestions.length))}
              {draft.feeCents > 0 ? ` · ${t('tests.fee_label')}: ${formatMoney(draft.feeCents, draft.currency)}` : ''}
            </p>
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem', flexWrap: 'wrap' }}>
              <button type="button" style={btnSecondary} onClick={() => setStep(3)}>{t('tests.back')}</button>
              <button type="button" style={btnSecondary} onClick={() => saveDraft(false)}>{t('tests.save_draft')}</button>
              <button type="button" style={btnPrimary} onClick={() => saveDraft(true)}>{t('tests.publish_test')}</button>
            </div>
            <p style={{ color: 'var(--text-muted)' }}>{t('tests.publish_note')}</p>
            {syncNote && <p>{syncNote}</p>}
          </div>
        )}
      </div>
    );
  }

  // ---- question bank ----
  if (screen === 'bank') {
    const cats = Array.from(new Set(data.bank.map((q) => q.category)));
    return (
      <div style={{ maxWidth: '880px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <button type="button" style={{ ...btnSecondary, alignSelf: 'flex-start' }} onClick={() => setScreen('list')}>
          <ChevronLeft size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.back_to_tests')}
        </button>
        <h2 style={{ margin: 0 }}>{t('tests.question_bank')}</h2>
        <p style={{ margin: 0, color: 'var(--text-muted)' }}>{t('tests.bank_help')}</p>
        {cats.map((cat) => (
          <div key={cat} style={cardStyle}>
            <h3 style={{ marginTop: 0 }}>{cat} ({data.bank.filter((q) => q.category === cat).length})</h3>
            {data.bank.filter((q) => q.category === cat).map((q) => (
              <div key={q.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', padding: '0.4rem 0', borderTop: '1px solid var(--hatch-widget-border, #eee)' }}>
                <span>{q.text} <small>({t('tests.qtype_' + q.type)} · {q.marks} {t('tests.marks_short')} · {q.topic || q.section})</small></span>
                <button type="button" style={btnSecondary} onClick={() => setData((d) => ({ ...d, bank: d.bank.filter((x) => x.id !== q.id) }))}><X size={14} /></button>
              </div>
            ))}
          </div>
        ))}
        {data.bank.length === 0 && <p style={{ color: 'var(--text-muted)' }}>{t('tests.bank_empty')}</p>}
        <button type="button" style={btnPrimary} onClick={() => startCreate('class', 'class_test')}>{t('tests.create_with_bank')}</button>
      </div>
    );
  }

  // ---- preview: exactly as the student will see it ----
  if (screen === 'preview' && selected) {
    return (
      <TestsTake
        data={data}
        setData={setData}
        test={selected}
        invitation={null}
        preview
        onExit={() => setScreen('list')}
      />
    );
  }

  // ---- invitations and company seats ----
  if (screen === 'invites' && selected) {
    const invs = data.invitations.filter((i) => i.testId === selected.id);
    const attempts = data.attempts.filter((a) => a.testId === selected.id);
    const started = new Set(attempts.map((a) => a.candidateEmail.toLowerCase()));
    const finished = new Set(attempts.filter((a) => a.status !== 'in_progress').map((a) => a.candidateEmail.toLowerCase()));
    return (
      <div style={{ maxWidth: '880px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <button type="button" style={{ ...btnSecondary, alignSelf: 'flex-start' }} onClick={() => setScreen('list')}>
          <ChevronLeft size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.back_to_tests')}
        </button>
        <h2 style={{ margin: 0 }}>{t('tests.people_invitations')}</h2>
        <p style={{ margin: 0, color: 'var(--text-muted)' }}>{t('tests.invites_help')}</p>
        {notice && <p style={{ background: 'var(--hatch-widget-surface-muted)', padding: '0.75rem', borderRadius: '8px' }}>{notice}</p>}
        <div style={cardStyle}>
          <p style={{ marginTop: 0 }}>
            {t('tests.seats')}: {selected.seats} · {t('tests.invited_count').replace('{v1}', String(invs.length))} · {t('tests.started_count').replace('{v1}', String(started.size))} · {t('tests.finished_count').replace('{v1}', String(finished.size))}
          </p>
          <p style={{ color: 'var(--text-muted)' }}>
            {t('tests.passcode')}: <strong>{selected.passcode}</strong> · {t('tests.link_expiry')}: {new Date(selected.linkExpiry).toLocaleString()}
          </p>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <input style={{ ...inputStyle, flex: 1, minWidth: '140px' }} value={inviteName} onChange={(e) => setInviteName(e.target.value)} placeholder={t('tests.person_name')} />
            <input style={{ ...inputStyle, flex: 1, minWidth: '180px' }} value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder={t('tests.person_email')} />
            <button type="button" style={btnPrimary} onClick={addInvite}><Plus size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.add_person')}</button>
          </div>
          <div style={{ marginTop: '0.75rem' }}>
            <button type="button" style={btnPrimary} onClick={() => void sendBulkInvites()}><Send size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.send_bulk')}</button>
          </div>
        </div>
        <div style={cardStyle}>
          <h3 style={{ marginTop: 0 }}>{t('tests.invitation_tracking')}</h3>
          {invs.length === 0 && <p style={{ color: 'var(--text-muted)' }}>{t('tests.no_invites_yet')}</p>}
          {invs.map((inv) => {
            const st = finished.has(inv.email) ? 'finished' : started.has(inv.email) ? 'started' : inv.openedAt ? 'opened' : inv.status;
            return (
              <div key={inv.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', padding: '0.5rem 0', borderTop: '1px solid var(--hatch-widget-border, #eee)', flexWrap: 'wrap' }}>
                <span>{inv.name} · {inv.email} · <strong>{t('tests.invite_' + st)}</strong>{inv.mailError ? ` · ${inv.mailError}` : ''}</span>
                <span style={{ display: 'flex', gap: '0.4rem' }}>
                  <button type="button" style={btnSecondary} onClick={() => { void navigator.clipboard.writeText(testInviteLink(inv.token)); setNotice(t('tests.link_copied')); }}>
                    <Copy size={14} /> {t('tests.copy_link')}
                  </button>
                  <button type="button" style={btnSecondary} onClick={() => openTakeForToken(inv.token)}>{t('tests.open_as_candidate')}</button>
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ---- student history ----
  if (screen === 'history') {
    const rows = data.attempts
      .filter((a) => {
        if (!historyFilter.trim()) return true;
        const q = historyFilter.toLowerCase();
        return (a.candidateName + ' ' + a.candidateEmail).toLowerCase().includes(q);
      })
      .sort((a, b) => (b.startedAt || '').localeCompare(a.startedAt || ''));
    return (
      <div style={{ maxWidth: '880px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <button type="button" style={{ ...btnSecondary, alignSelf: 'flex-start' }} onClick={() => setScreen('list')}>
          <ChevronLeft size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.back_to_tests')}
        </button>
        <h2 style={{ margin: 0 }}>{t('tests.test_history')}</h2>
        <p style={{ margin: 0, color: 'var(--text-muted)' }}>{t('tests.history_help')}</p>
        <div style={{ position: 'relative' }}>
          <Search size={16} style={{ position: 'absolute', left: '0.7rem', top: '0.8rem' }} />
          <input style={{ ...inputStyle, paddingLeft: '2.2rem' }} value={historyFilter} onChange={(e) => setHistoryFilter(e.target.value)} placeholder={t('tests.history_filter')} />
        </div>
        {rows.length === 0 && <p style={{ color: 'var(--text-muted)' }}>{t('tests.history_empty')}</p>}
        {rows.map((a) => {
          const test = data.tests.find((x) => x.id === a.testId);
          const g = gradeAttempt(a.paper, a.answers);
          const earned = (a.totalScore ?? g.autoScore) || 0;
          return (
            <div key={a.id} style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
              <div>
                <strong>{test?.title || a.testId}</strong> · {a.candidateName} · {new Date(a.startedAt).toLocaleDateString()}
                <div style={{ color: 'var(--text-muted)' }}>
                  {a.status === 'in_progress' ? t('tests.still_writing') : `${scorePercent(earned, g.possible)}% · ${a.passed === null ? t('tests.not_graded') : a.passed ? t('tests.passed') : t('tests.failed')}`} · {a.paperId}
                </div>
              </div>
              {a.status !== 'in_progress' && (
                <button type="button" style={btnSecondary} onClick={() => void shareResult(a)}><Share2 size={14} /> {t('tests.share_result')}</button>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  // ---- certificates ----
  if (screen === 'certificates') {
    return (
      <div style={{ maxWidth: '880px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <button type="button" style={{ ...btnSecondary, alignSelf: 'flex-start' }} onClick={() => setScreen('list')}>
          <ChevronLeft size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.back_to_tests')}
        </button>
        <h2 style={{ margin: 0 }}>{t('tests.certificates')}</h2>
        <p style={{ margin: 0, color: 'var(--text-muted)' }}>{t('tests.certificates_help')}</p>
        {notice && <p style={{ background: 'var(--hatch-widget-surface-muted)', padding: '0.75rem', borderRadius: '8px' }}>{notice}</p>}
        {data.certificates.length === 0 && <p style={{ color: 'var(--text-muted)' }}>{t('tests.certificates_empty')}</p>}
        {data.certificates.map((cert) => (
          <div key={cert.id} style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
            <div>
              <strong>{cert.candidateName}</strong> · {cert.testTitle} · {cert.scorePercent}% · {new Date(cert.issuedAt).toLocaleDateString()} · {cert.code}
              {cert.emailed ? ` · ${t('tests.emailed')}` : ''}
            </div>
            <span style={{ display: 'flex', gap: '0.4rem' }}>
              <button type="button" style={btnSecondary} onClick={() => downloadCertificate(cert)}><Download size={14} /> {t('tests.download_certificate')}</button>
              <button type="button" style={btnSecondary} onClick={() => void emailCertificate(cert)}><Mail size={14} /> {t('tests.email_certificate')}</button>
            </span>
          </div>
        ))}
      </div>
    );
  }

  // ---- hub list (default) ----
  return (
    <div style={{ maxWidth: '880px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        {mode === 'company' ? <Building2 size={24} /> : mode === 'trust' ? <ShieldCheck size={24} /> : <GraduationCap size={24} />}
        {modeMeta.title}
      </h2>
      {notice && <p style={{ background: 'var(--hatch-widget-surface-muted)', padding: '0.75rem', borderRadius: '8px', margin: 0 }}>{notice}</p>}
      {syncNote && <p style={{ color: 'var(--text-muted)', margin: 0 }}>{syncNote}</p>}
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <button type="button" style={btnPrimary} onClick={() => startCreate(modeMeta.kind, modeMeta.template)}><Plus size={16} style={{ verticalAlign: '-3px' }} /> {modeMeta.createLabel}</button>
        <button type="button" style={btnSecondary} onClick={() => setScreen('bank')}><BookOpen size={16} style={{ verticalAlign: '-3px' }} /> Questions</button>
        <button type="button" style={btnSecondary} onClick={() => setScreen('history')}><History size={16} style={{ verticalAlign: '-3px' }} /> History</button>
        <button type="button" style={btnSecondary} onClick={() => setScreen('certificates')}><Award size={16} style={{ verticalAlign: '-3px' }} /> Certificates</button>
      </div>
      <div style={{ position: 'relative' }}>
        <Search size={16} style={{ position: 'absolute', left: '0.7rem', top: '0.8rem' }} />
        <input style={{ ...inputStyle, paddingLeft: '2.2rem' }} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('tests.search_tests')} />
      </div>
      {filteredTests.length === 0 && (
        <p style={{ color: 'var(--text-muted)' }}>{t('tests.no_tests_yet')}</p>
      )}
      {filteredTests.map((test) => {
        const attempts = data.attempts.filter((a) => a.testId === test.id);
        const finished = attempts.filter((a) => a.status !== 'in_progress').length;
        const invs = data.invitations.filter((i) => i.testId === test.id).length;
        const open = isTestOpen(test);
        return (
          <div key={test.id} style={cardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
              <div>
                <strong>{test.title}</strong>{' '}
                <small style={{ color: 'var(--text-muted)' }}>
                  {t('tests.template_' + test.template)} · {test.subject} · {test.questionIds.length} {t('tests.questions_short')}
                  {test.drawFromBank ? ` · ${t('tests.draw_count').replace('{v1}', String(test.drawCount))}` : ''}
                </small>
                <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                  <Timer size={14} style={{ verticalAlign: '-2px' }} /> {test.timeLimitMinutes} {t('tests.minutes')} · {t('tests.pass_mark')}: {test.passMark}% ·{' '}
                  <Users size={14} style={{ verticalAlign: '-2px' }} /> {invs} {t('tests.invited_short')} · {finished} {t('tests.finished_short')} ·{' '}
                  {test.status === 'published' ? (open ? t('tests.live_now') : t('tests.not_open')) : t('tests.draft')}
                  {test.feeCents > 0 ? ` · ${t('tests.fee_label')}: ${formatMoney(test.feeCents, test.currency)}` : ''}
                  {test.lessonLink ? ` · ${t('tests.lesson')}: ${test.lessonLink}` : ''}
                </div>
                {test.description && <div style={{ fontSize: '0.9rem', marginTop: '0.3rem' }}>{test.description}</div>}
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
              <button type="button" style={btnSecondary} onClick={() => { setSelectedId(test.id); setScreen('preview'); }}><Eye size={14} /> {t('tests.preview')}</button>
              <button type="button" style={btnSecondary} onClick={() => { setSelectedId(test.id); setScreen('teacher'); }}><FileText size={14} /> {t('tests.dashboard')}</button>
              <button type="button" style={btnSecondary} onClick={() => { setSelectedId(test.id); setScreen('invites'); }}><Mail size={14} /> {t('tests.people_invitations')}</button>
              <button type="button" style={btnSecondary} onClick={() => { setSelectedId(test.id); setDraft({ ...test }); setStep(1); setScreen('create'); }}>{t('tests.edit')}</button>
              <button type="button" style={btnSecondary} onClick={() => exportResultsCsv(test)}><Download size={14} /> {t('tests.export_csv')}</button>
              <button type="button" style={btnSecondary} onClick={() => { setSelectedId(test.id); setTakeToken(null); setScreen('take'); }}><Flag size={14} /> {t('tests.take_as_student')}</button>
              {test.status === 'draft' && (
                <button type="button" style={btnPrimary} onClick={() => {
                  setData((d) => ({ ...d, tests: d.tests.map((x) => (x.id === test.id ? { ...x, status: 'published' } : x)) }));
                  setNotice(t('tests.published'));
                }}>{t('tests.publish_test')}</button>
              )}
              {test.status === 'published' && (
                <button type="button" style={btnSecondary} onClick={() => {
                  setData((d) => ({ ...d, tests: d.tests.map((x) => (x.id === test.id ? { ...x, status: 'closed' } : x)) }));
                  setNotice(t('tests.closed'));
                }}>{t('tests.close_test')}</button>
              )}
              <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', alignSelf: 'center' }}>
                <CalendarDays size={14} style={{ verticalAlign: '-2px' }} /> {new Date(test.opensAt).toLocaleDateString()} - {new Date(test.closesAt).toLocaleDateString()}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
};
