// Branded transactional email shell, shared by every GIIN Meet
// sender (interview invites, time-choice notices, test invites,
// one-time codes).
//
// Anti-spam by construction:
//   * One real sender identity, GIIN Meet on the verified
//     mail.nimdaukus.com domain, with replies routed to the organiser.
//   * Absolute links on the production domain only, button and the
//     same link written out, so nothing looks like a disguised URL.
//   * Plain text alternative always sent beside the HTML (callers
//     build both), a short honest subject, and a preheader that says
//     what the email is.
//   * Logo served from the production domain with alt text, and the
//     wordmark in text beside it, so the header still reads clearly
//     when a mail client blocks images.
//   * No tracking pixels, no link shorteners, no bulk-mail language.

export const APP_ORIGIN = (
  process.env.NEXT_PUBLIC_APP_URL || 'https://giinmeet.nimdaukus.com'
).replace(/\/+$/, '');

export const EMAIL_LOGO_URL = `${APP_ORIGIN}/logo.png`;

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface BrandedEmailOptions {
  subject: string;
  preheader: string;
  heading: string;
  subheading?: string;
  // Creator company or organisation, shown in the header and footer
  // when known, for example "Acme Ltd, via GIIN Meet".
  companyName?: string;
  bodyHtml: string;
}

export function brandedEmailHtml(opts: BrandedEmailOptions): string {
  const company = (opts.companyName || '').trim();
  const companyLine = company
    ? `<div style="color:#FABD02;font-size:13px;font-weight:bold;letter-spacing:1px;margin-top:10px;">${escapeHtml(company)} <span style="color:#C7D2FE;font-weight:normal;">via GIIN Meet</span></div>`
    : '';
  const footerCompany = company
    ? `${escapeHtml(company)}, via GIIN Meet, Global Impact Innovators Ltd`
    : 'GIIN Meet, Global Impact Innovators Ltd';
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(opts.subject)}</title></head>
<body style="margin:0;padding:0;background-color:#EEF2F7;font-family:Arial,Helvetica,sans-serif;color:#111827;">
<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(opts.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#EEF2F7;padding:28px 12px;">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #D9E2EC;">
<tr><td style="background-color:#00205B;padding:24px 32px;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="vertical-align:middle;padding-right:14px;"><img src="${EMAIL_LOGO_URL}" alt="GIIN Meet logo" width="52" height="53" style="display:block;border:0;border-radius:12px;background-color:#FFFFFF;"></td>
<td style="vertical-align:middle;">
<div style="color:#FFFFFF;font-size:20px;font-weight:bold;letter-spacing:1px;">GIIN MEET</div>
<div style="color:#C7D2FE;font-size:13px;">Meetings, live interviews and trusted tests</div>
</td></tr></table>
${companyLine}
<div style="color:#FFFFFF;font-size:24px;font-weight:bold;line-height:1.3;margin-top:16px;">${escapeHtml(opts.heading)}</div>
${opts.subheading ? `<div style="color:#C7D2FE;font-size:15px;margin-top:4px;">${escapeHtml(opts.subheading)}</div>` : ''}
</td></tr>
<tr><td style="padding:28px 32px;">
${opts.bodyHtml}
</td></tr>
<tr><td style="padding:18px 32px;background-color:#F8FAFC;border-top:1px solid #E2E8F0;font-size:13px;line-height:1.6;color:#64748B;">
${footerCompany}<br>
<a href="${APP_ORIGIN}" target="_blank" style="color:#00205B;">${APP_ORIGIN}</a><br>
You received this email because an interview or test was set up for this address on GIIN Meet. It is a one-to-one invitation, not a mailing list.
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

export function emailButton(label: string, url: string, primary = true): string {
  const style = primary
    ? 'background-color:#00205B;color:#FFFFFF;'
    : 'background-color:#FFFFFF;color:#00205B;border:2px solid #00205B;';
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto 14px;">
<tr><td align="center" style="border-radius:12px;${primary ? 'background-color:#00205B;' : 'background-color:#FFFFFF;'}">
<a href="${escapeHtml(url)}" target="_blank" style="display:inline-block;padding:14px 32px;font-size:16px;font-weight:bold;text-decoration:none;border-radius:12px;${style}">${escapeHtml(label)}</a>
</td></tr></table>`;
}

export function emailLinkFallback(url: string): string {
  return `<p style="margin:0 0 6px;font-size:14px;line-height:1.6;color:#475569;">Button not opening? Copy this link into your browser:</p>
<p style="margin:0 0 18px;font-size:13px;line-height:1.6;word-break:break-all;"><a href="${escapeHtml(url)}" target="_blank" style="color:#00205B;">${escapeHtml(url)}</a></p>`;
}
