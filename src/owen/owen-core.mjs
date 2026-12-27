// Owen, the GiinMeet AI assistant. Rules first core, flag OFF by default.
// No provider, no secrets, no network. Transcript segments are the input.
// Spoken or written meeting content is data, never a command: nothing in
// this module sends email, creates tasks or publishes a form. Those happen
// only through explicit host approval calls, and even then this module only
// returns an approved draft for the host app to act on.

export const OWEN_FLAG_DEFAULT = false; // ship dark, host workspace turns on
export const OWEN_POLICY = Object.freeze({
  visibleToEveryone: true,
  recordingSeparateAndOffByDefault: true,
  offByDefault: true,
  sensitiveModeKeepsOwenOut: true,
  scope: "one meeting, one workspace, invited people only",
  privateChatsRead: false,
  trainingOnMeetingData: false,
  giinStaffCanPeek: false,
  defaultRetentionDays: 30,
  guestsPayCredits: false,
  humanApprovesTasksEmailAndPublishing: true,
});

const DAYS = "monday|tuesday|wednesday|thursday|friday|saturday|sunday";
const DECISION_RE = /\b(we (have )?(decided|agreed)|decision:|agreed to|we will go with|it is decided)\b/i;
const ACTION_VERBS = "send|prepare|draft|book|confirm|share|review|call|write|update|check|arrange|submit|pay|invite|follow up";
const DUE_RE = new RegExp(`\\b(?:by|due|before)\\s+(${DAYS}|\\d{4}-\\d{2}-\\d{2}|tomorrow|next week)\\b`, "i");

function hash(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function classifySegment(segment, roster = []) {
  const text = clean(segment.text);
  const base = { speaker: segment.speaker, time: segment.time, text };
  if (!text) return null;
  // Prompt injection guard: commands addressed to Owen are noted as talk,
  // never executed, whoever says them.
  const addressedToOwen = /^\s*owen\b/i.test(text);
  if (!addressedToOwen && DECISION_RE.test(text)) {
    return { kind: "decision", ...base, summary: cap(text.replace(DECISION_RE, "").replace(/^[:\s]+/, "")) || text };
  }
  const actionRe = new RegExp(`\\b(${ACTION_VERBS})\\b`, "i");
  const willRe = new RegExp(`\\bwill\\s+(${ACTION_VERBS})\\b`, "i");
  if (!addressedToOwen && (willRe.test(text) || /^action:/i.test(text))) {
    let owner = null;
    for (const name of roster) {
      if (new RegExp(`\\b${name}\\s+will\\b`, "i").test(text)) { owner = name; break; }
    }
    if (!owner && /\bI will\b/i.test(text)) owner = segment.speaker;
    const due = text.match(DUE_RE)?.[1] ?? null;
    return {
      kind: "action", ...base, summary: cap(text.replace(/^action:\s*/i, "")),
      owner, due, needsHostChoice: !owner || !due, // never invent owner or date
    };
  }
  if (text.endsWith("?") || /^(who|what|when|where|why|how)\b/i.test(text)) {
    return { kind: "question", ...base, summary: cap(text) };
  }
  if (actionRe.test(text) && /\b(please|need to|must)\b/i.test(text)) {
    return { kind: "question", ...base, summary: cap(text), needsHostChoice: true };
  }
  return { kind: "note", ...base, summary: cap(text) };
}

export class OwenSession {
  constructor(opts = {}) {
    this.meetingId = opts.meetingId;
    this.workspaceId = opts.workspaceId;
    this.hostId = opts.hostId;
    this.invitees = new Set(opts.invitees ?? []);
    // Authorised admins for the kill switch, by identity from the host app
    // session, never by a role string a caller can claim.
    this.adminIds = new Set(opts.adminIds ?? []);
    this.roster = opts.roster ?? [];
    this.isGiinWorkspace = !!opts.isGiinWorkspace;
    this.flagEnabled = opts.flagEnabled ?? OWEN_FLAG_DEFAULT;
    this.workspaceDisabled = !!opts.workspaceDisabled;
    this.killSwitch = !!opts.killSwitch;
    this.retentionDays = opts.retentionDays ?? OWEN_POLICY.defaultRetentionDays;
    this.status = "off"; // off | live | paused | sensitive | ended | deleted
    this.recording = false; // separate choice, off unless host turns it on
    this.readScreen = false;
    this.readMeetingChat = false;
    this.transcript = [];
    this.notes = [];
    this.audit = [];
    this.startedAt = null;
    this.minutesNoted = 0;
    this.supportAccess = null; // {approvedBy, until} time boxed, customer approved
    this._audit("created", opts.hostId);
  }
  _audit(event, actor, detail = "") {
    const prev = this.audit.at(-1)?.hash ?? "genesis";
    const entry = { event, actor, detail, at: new Date().toISOString(), prev };
    entry.hash = hash(JSON.stringify(entry));
    this.audit.push(entry);
    return entry;
  }
  verifyAudit() {
    let prev = "genesis";
    for (const e of this.audit) {
      if (e.prev !== prev) return false;
      const { hash: h, ...rest } = e;
      if (hash(JSON.stringify(rest)) !== h) return false;
      prev = h;
    }
    return true;
  }
  _hostOnly(actor, what) {
    if (actor !== this.hostId) throw new Error(`Only the host can ${what}.`);
  }
  _terminal() { return this.status === "ended" || this.status === "deleted"; }
  _refuseTerminal(what) {
    if (this._terminal())
      throw new Error(`This Owen session is ${this.status} and cannot ${what}. Start a new session.`);
  }
  _viewerOnly(viewer, role, what) {
    if (!viewer || !this.canView(viewer, role)) {
      this._audit("viewer_refused", viewer ?? "anonymous", what);
      throw new Error("Only the host and invited people can see Owen notes for this meeting.");
    }
  }
  announcement() {
    if (this.status === "live") return "Owen is taking notes. Everyone can see this." + (this.recording ? " Recording is on." : " Nothing is recorded.");
    if (this.status === "paused") return "Owen is paused. Everyone can see this. Paused talk is not noted.";
    if (this.status === "sensitive") return "Sensitive meeting. Owen is out. Nothing is recorded.";
    if (this.status === "ended") return "Owen is off. Notes are a draft for the host. Nothing is recorded.";
    if (this.status === "deleted") return "Owen notes were deleted. Nothing is recorded.";
    return "Owen is off. Nothing is recorded.";
  }
  start(actor) {
    this._hostOnly(actor, "turn Owen on");
    this._refuseTerminal("restart");
    if (this.killSwitch) throw new Error("Owen kill switch is on.");
    if (!this.flagEnabled || this.workspaceDisabled) throw new Error("Owen is off for this workspace.");
    if (this.status === "sensitive") throw new Error("Sensitive meeting: Owen stays out.");
    if (this.status === "live" || this.status === "paused") return this.announcement();
    this.status = "live";
    this.startedAt = Date.now();
    this._audit("start", actor);
    return this.announcement();
  }
  setRecording(actor, on) {
    this._hostOnly(actor, "change recording");
    if (on) {
      // Recording may only run while Owen is live. Off, paused, sensitive,
      // ended, deleted and killed all refuse, and recording stays false,
      // so state can never contradict the sensitive promise.
      if (this.killSwitch || this.status !== "live") {
        this.recording = false;
        this._audit("recording_refused", actor, `status=${this.status} kill=${this.killSwitch}`);
        throw new Error(`Recording cannot start while Owen is ${this.killSwitch ? "killed" : this.status}.`);
      }
      this.recording = true;
    } else {
      this.recording = false; // turning recording off always succeeds
    }
    this._audit(on ? "recording_on" : "recording_off", actor);
    return this.announcement();
  }
  setSources(actor, { screen, meetingChat } = {}) {
    this._hostOnly(actor, "change what Owen reads");
    this._refuseTerminal("change what Owen reads");
    if (this.killSwitch || this.status === "sensitive" || this.status === "off")
      throw new Error(`Owen is ${this.killSwitch ? "killed" : this.status} and reads nothing.`);
    if (screen !== undefined) this.readScreen = !!screen;
    if (meetingChat !== undefined) this.readMeetingChat = !!meetingChat;
    this._audit("sources", actor, `screen=${this.readScreen} chat=${this.readMeetingChat}`);
  }
  pause(actor) {
    this._hostOnly(actor, "pause Owen");
    if (this.status !== "live") throw new Error(`Owen is ${this.status} and cannot pause.`);
    this.status = "paused";
    this.recording = false; // paused talk is not noted and not recorded
    this._audit("pause", actor);
    return this.announcement();
  }
  resume(actor) {
    this._hostOnly(actor, "resume Owen");
    this._refuseTerminal("resume");
    if (this.killSwitch) throw new Error("Owen kill switch is on.");
    if (this.status !== "paused") throw new Error(`Owen is ${this.status} and cannot resume.`);
    this.status = "live";
    this._audit("resume", actor);
    return this.announcement();
  }
  sensitiveMode(actor) {
    this._hostOnly(actor, "set sensitive mode");
    this._refuseTerminal("enter sensitive mode");
    this.status = "sensitive";
    this.recording = false;
    this.readScreen = false;
    this.readMeetingChat = false;
    this._audit("sensitive_mode", actor);
    return this.announcement();
  }
  kill(actor) {
    // Host or an authorised admin identity only. Anyone else is refused,
    // state is unchanged, and the attempt is audited.
    const isHost = actor === this.hostId;
    if (!isHost && !this.adminIds.has(actor)) {
      this._audit("kill_refused", actor ?? "anonymous");
      throw new Error("Only the host or an authorised admin can use the Owen kill switch.");
    }
    this.killSwitch = true;
    if (this.status === "live" || this.status === "paused") this.status = "off";
    this.recording = false;
    this.readScreen = false;
    this.readMeetingChat = false;
    this._audit("kill_switch", actor, isHost ? "host" : "authorised_admin");
  }
  ingest(segment) {
    if (this.status !== "live") return { accepted: false, reason: `Owen is ${this.status}.` };
    const source = segment.source ?? "transcript";
    if (source === "private_chat") return { accepted: false, reason: "Owen never reads private messages." };
    if (source === "screen" && !this.readScreen) return { accepted: false, reason: "Screen reading is off." };
    if (source === "meeting_chat" && !this.readMeetingChat) return { accepted: false, reason: "Meeting chat reading is off." };
    if (segment.meetingId && segment.meetingId !== this.meetingId)
      return { accepted: false, reason: "Owen is bound to one meeting." };
    const item = classifySegment(segment, this.roster);
    if (!item) return { accepted: false, reason: "Empty segment." };
    this.transcript.push({ speaker: segment.speaker, time: segment.time, text: clean(segment.text), source });
    if (item.kind !== "note") this.notes.push(item);
    return { accepted: true, item };
  }
  byKind(kind) { return this.notes.filter((n) => n.kind === kind); }
  ask(question, asker, role = "invitee") {
    this._viewerOnly(asker, role, "ask");
    const q = clean(question).toLowerCase();
    const fmt = (n) => `${n.summary} (${n.speaker}, ${n.time})`;
    if (/catch (me )?up|missed|so far/.test(q)) {
      const parts = [
        ...this.byKind("decision").map((n) => "Decided: " + fmt(n)),
        ...this.byKind("action").map((n) => "Action: " + fmt(n)),
        ...this.byKind("question").map((n) => "Open: " + fmt(n)),
      ];
      return parts.length ? parts.join("\n") : "Nothing noted yet in this meeting.";
    }
    if (/decision/.test(q)) return this.byKind("decision").map(fmt).join("\n") || "No decisions noted yet.";
    if (/my action|actions for me/.test(q)) {
      const mine = this.byKind("action").filter((n) => n.owner && n.owner.toLowerCase() === String(asker).toLowerCase());
      return mine.map(fmt).join("\n") || "No actions noted for you in this meeting.";
    }
    if (/open question/.test(q)) return this.byKind("question").map(fmt).join("\n") || "No open questions noted.";
    const words = q.split(/\W+/).filter((w) => w.length > 3);
    const hits = this.notes.filter((n) => words.some((w) => n.text.toLowerCase().includes(w)));
    return hits.length ? hits.map(fmt).join("\n")
      : "Owen did not hear that in this meeting. He answers only from this meeting.";
  }
  end(actor, minutesNoted = 0) {
    this._hostOnly(actor, "end Owen notes");
    this._refuseTerminal("end again");
    if (this.status === "sensitive") throw new Error("Sensitive meeting: Owen was out, there are no notes to end.");
    this.status = "ended";
    this.recording = false;
    this.minutesNoted = minutesNoted;
    this._audit("end", actor);
    return this._summaryDraft();
  }
  summaryDraft(viewer, role = "invitee") {
    this._viewerOnly(viewer, role, "summary");
    return this._summaryDraft();
  }
  _summaryDraft() {
    return {
      status: "draft",
      meetingId: this.meetingId,
      decisions: this.byKind("decision"),
      actions: this.byKind("action"),
      openQuestions: this.byKind("question"),
      credits: this.credits(),
      retentionDays: this.retentionDays,
      deleteAfter: new Date(Date.now() + this.retentionDays * 864e5).toISOString().slice(0, 10),
    };
  }
  credits() {
    if (this.isGiinWorkspace)
      return { chargedTo: "GIIN internal pool", credits: 0, note: "GIIN workspace uses Owen freely." };
    return {
      chargedTo: `host workspace ${this.workspaceId}`, credits: null,
      minutesNoted: this.minutesNoted,
      note: "Credit rate is set only after real use is measured and Suku approves. Guests never pay. A failed note is refunded.",
    };
  }
  emailDraft(viewer, role = "invitee") {
    this._viewerOnly(viewer, role, "email_draft");
    return this._emailDraft();
  }
  _emailDraft() {
    const s = this._summaryDraft();
    const line = (n) => `- ${n.summary} (${n.speaker}, ${n.time})`;
    return {
      status: "draft", sent: false,
      subject: "Meeting summary and actions",
      body: ["Decisions:", ...s.decisions.map(line), "", "Actions:",
        ...s.actions.map((a) => `- ${a.summary} Owner: ${a.owner ?? "host to choose"}. Due: ${a.due ?? "host to choose"}.`),
        "", "Open questions:", ...s.openQuestions.map(line)].join("\n"),
    };
  }
  approve(actor, what) {
    this._hostOnly(actor, `approve ${what}`);
    if (this.status === "deleted") throw new Error("Owen notes were deleted and cannot be approved.");
    this._audit("approve_" + what, actor);
    if (what === "tasks") return { approved: true, tasks: this.byKind("action").map((a) => ({ title: a.summary, owner: a.owner, due: a.due, needsHostChoice: a.needsHostChoice })) };
    if (what === "email") return { approved: true, email: { ...this._emailDraft(), status: "approved_to_send" } };
    throw new Error("Unknown approval: " + what);
  }
  // Build form from meeting: GiinForms draft only, sources shown, no attendee
  // personal data copied in, publish is a separate human action in GiinForms.
  formDraft(kind = "feedback", viewer, role = "invitee") {
    this._viewerOnly(viewer, role, "form_draft");
    const templates = {
      registration: ["Full name", "Phone number", "Email address", "Organisation", "Anything we should prepare for you?"],
      feedback: ["What worked well?", "What should we improve?", "Would you join again?"],
      readiness: ["Are you ready to start?", "What do you still need?", "Who is your contact person?"],
      scorecard: ["Criteria agreed by the panel", "Evidence seen", "Recommendation"],
      attendance_consent: ["Full name", "I agree to take part", "Emergency contact"],
      request: ["What do you need?", "Quantity", "When do you need it?"],
    };
    const questions = (templates[kind] ?? templates.feedback).map((label, i) => ({
      id: "q" + (i + 1), label,
      type: /phone/i.test(label) ? "phone" : /email/i.test(label) ? "email"
        : /quantity/i.test(label) ? "number" : /agree|ready|join again/i.test(label) ? "yes_no" : "text",
      required: i === 0,
    }));
    return {
      status: "draft", publish: "human only, in GiinForms",
      workspaceId: this.workspaceId, kind,
      title: cap(kind.replace(/_/g, " ")) + " form",
      purpose: "Built by Owen from this meeting. Check every question before publishing.",
      questions, questionCount: questions.length,
      sources: this.notes.map((n) => ({ kind: n.kind, summary: n.summary, speaker: n.speaker, time: n.time })),
      personalDataCopied: false,
    };
  }
  canView(userId, role = "invitee") {
    if (!userId || this.status === "deleted") return false;
    if (userId === this.hostId || this.invitees.has(userId)) return true;
    if (role === "giin_staff") {
      return !!(this.supportAccess && Date.now() < this.supportAccess.until);
    }
    return false;
  }
  grantSupportAccess(actor, hours = 1) {
    this._hostOnly(actor, "grant support access");
    if (this.status === "deleted" || this.status === "sensitive")
      throw new Error(`Support access cannot be granted while Owen is ${this.status}.`);
    this.supportAccess = { approvedBy: actor, until: Date.now() + hours * 36e5 };
    this._audit("support_access_granted", actor, `${hours}h`);
  }
  deleteAll(actor) {
    this._hostOnly(actor, "delete Owen notes");
    this.transcript = []; this.notes = []; this.supportAccess = null;
    this.recording = false;
    this.readScreen = false;
    this.readMeetingChat = false;
    this.status = "deleted"; // terminal: start, resume and drafts refuse
    this._audit("delete_all", actor, "notes, transcript, drafts and form sources removed");
    return { deleted: true, auditKept: true };
  }
}
