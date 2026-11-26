import {
  buildVybeKartMailShellHtml,
  type VybeKartMailBranding,
} from './vybekart-email-layout';

export type VcpApplicationMailPayload = {
  firstName: string;
  age: number;
  mobileWhatsapp: string;
  currentLocation: string;
  instagramId: string;
  instagramProfileLink: string;
  brandCollaborationsBefore: boolean;
  comfortableTryingOutfits: boolean;
  comfortableHostingLive: boolean;
  availableVisitStore: boolean;
  expectedCompensation: string;
  applicantEmail?: string | null;
  applicantName?: string | null;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function yn(v: boolean): string {
  return v ? 'Yes' : 'No';
}

function row(label: string, value: string): string {
  return `<tr><td style="padding:8px 12px;border-bottom:1px solid #e8eef5;width:220px;vertical-align:top;color:#475569;"><strong>${escapeHtml(label)}</strong></td><td style="padding:8px 12px;border-bottom:1px solid #e8eef5;color:#0f172a;white-space:pre-wrap;">${escapeHtml(value)}</td></tr>`;
}

function detailsTable(p: VcpApplicationMailPayload): string {
  return `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      ${row('First name', p.firstName)}
      ${row('Age', String(p.age))}
      ${row('Mobile / WhatsApp', p.mobileWhatsapp)}
      ${row('Current location', p.currentLocation)}
      ${row('Instagram ID', p.instagramId)}
      ${row('Instagram profile', p.instagramProfileLink)}
      ${row('Brand collaborations before', yn(p.brandCollaborationsBefore))}
      ${row('Comfortable trying 10–20 outfits', yn(p.comfortableTryingOutfits))}
      ${row('Comfortable hosting live sessions', yn(p.comfortableHostingLive))}
      ${row('Available to visit partnered store', yn(p.availableVisitStore))}
      ${row('Expected compensation', p.expectedCompensation)}
      ${p.applicantEmail ? row('Account email', p.applicantEmail) : ''}
      ${p.applicantName ? row('Account name', p.applicantName) : ''}
    </table>`;
}

function detailsText(p: VcpApplicationMailPayload): string {
  return [
    `First name: ${p.firstName}`,
    `Age: ${p.age}`,
    `Mobile / WhatsApp: ${p.mobileWhatsapp}`,
    `Current location: ${p.currentLocation}`,
    `Instagram ID: ${p.instagramId}`,
    `Instagram profile: ${p.instagramProfileLink}`,
    `Brand collaborations before: ${yn(p.brandCollaborationsBefore)}`,
    `Comfortable trying 10–20 outfits: ${yn(p.comfortableTryingOutfits)}`,
    `Comfortable hosting live: ${yn(p.comfortableHostingLive)}`,
    `Available to visit store: ${yn(p.availableVisitStore)}`,
    `Expected compensation: ${p.expectedCompensation}`,
    p.applicantEmail ? `Account email: ${p.applicantEmail}` : '',
    p.applicantName ? `Account name: ${p.applicantName}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildVcpAdminNotifyEmail(
  p: VcpApplicationMailPayload,
  branding: VybeKartMailBranding,
): { subject: string; html: string; text: string } {
  const subject = `New VCP creator application — ${p.firstName}`;
  const bodyHtml = `
    <p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:#334155;">
      A buyer applied to the <strong>Vybekart Creator Program</strong>. Review in Admin → VCP.
    </p>
    ${detailsTable(p)}`;
  const html = buildVybeKartMailShellHtml({
    branding,
    recipientEmail: branding.supportEmail,
    headerBadge: 'VCP',
    headerTitle: 'New creator application',
    headerSubtitle: p.firstName,
    bodyHtml,
    whyReceivedHtml: 'You received this because VCP applications notify the Vybekart ops inbox.',
  });
  const text = `New VCP creator application\n\n${detailsText(p)}\n\nJust Vybe It!`;
  return { subject, html, text };
}

export function buildVcpApplicantThanksEmail(
  p: VcpApplicationMailPayload,
  branding: VybeKartMailBranding,
): { subject: string; html: string; text: string } {
  const subject = 'Thanks for applying to the Vybekart Creator Program';
  const bodyHtml = `
    <p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:#334155;">
      Hi ${escapeHtml(p.firstName)},
    </p>
    <p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:#334155;">
      Thank you for your interest in partnering with Vybekart! Our team will review your application and contact shortlisted creators.
    </p>
    <p style="margin:0 0 16px;font-size:16px;font-weight:700;color:#1d4ed8;">Just Vybe It! 💙</p>
    ${detailsTable(p)}`;
  const html = buildVybeKartMailShellHtml({
    branding,
    recipientEmail: p.applicantEmail || branding.supportEmail,
    headerBadge: 'VCP',
    headerTitle: 'Welcome to VCP',
    headerSubtitle: 'Vybekart Creator Program',
    bodyHtml,
    whyReceivedHtml: 'You received this because you applied to the Vybekart Creator Program.',
  });
  const text = [
    `Hi ${p.firstName},`,
    '',
    'Thank you for your interest in partnering with Vybekart! Our team will review your application and contact shortlisted creators.',
    '',
    'Just Vybe It!',
    '',
    detailsText(p),
  ].join('\n');
  return { subject, html, text };
}

export function buildVcpAppointmentAdminEmail(
  input: {
    sellerName: string;
    creatorName: string;
    scheduledAt: string;
    location?: string | null;
    notes?: string | null;
  },
  branding: VybeKartMailBranding,
): { subject: string; html: string; text: string } {
  const subject = `Creator booking request — ${input.creatorName}`;
  const bodyHtml = `
    <p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:#334155;">
      A seller requested a shoot appointment with an approved creator.
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      ${row('Seller', input.sellerName)}
      ${row('Creator', input.creatorName)}
      ${row('Scheduled at', input.scheduledAt)}
      ${row('Location', input.location?.trim() || '—')}
      ${row('Notes', input.notes?.trim() || '—')}
    </table>`;
  const html = buildVybeKartMailShellHtml({
    branding,
    recipientEmail: branding.supportEmail,
    headerBadge: 'VCP',
    headerTitle: 'Creator appointment request',
    headerSubtitle: input.creatorName,
    bodyHtml,
    whyReceivedHtml: 'You received this because sellers book VCP creators via the seller app.',
  });
  const text = [
    'Creator appointment request',
    `Seller: ${input.sellerName}`,
    `Creator: ${input.creatorName}`,
    `Scheduled at: ${input.scheduledAt}`,
    `Location: ${input.location || '—'}`,
    `Notes: ${input.notes || '—'}`,
  ].join('\n');
  return { subject, html, text };
}
