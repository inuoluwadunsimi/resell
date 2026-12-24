/**
 * The branded shell for every email. Email clients ignore stylesheets and web
 * fonts, so this is tables and inline styles, using the Day palette from the
 * design system (light backgrounds survive client dark modes best).
 */
const c = {
  ground: '#f7f5fa',
  surface: '#ffffff',
  line: '#e2dde9',
  ink: '#16121d',
  muted: '#5b5468',
  pulse: '#e0195f',
  onPulse: '#ffffff',
  pulseTint: '#fce4ee',
};

const display = "'Archivo Expanded','Arial Black',Arial,Helvetica,sans-serif";
const sans = "Archivo,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** A paragraph of body copy. Escapes its text. */
export const emailParagraph = (text: string) =>
  `<p style="margin:0 0 14px;font-size:16px;line-height:24px;color:${c.ink}">${escapeHtml(text)}</p>`;

/** The one action button. */
export const emailButton = (label: string, url: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 4px"><tr><td style="border-radius:8px;background:${c.pulse}"><a href="${escapeHtml(url)}" style="display:inline-block;padding:14px 22px;font-family:${sans};font-size:15px;font-weight:700;line-height:20px;color:${c.onPulse};text-decoration:none;border-radius:8px">${escapeHtml(label)}</a></td></tr></table>`;

/** A large code, for sign-in emails. */
export const emailCode = (code: string) =>
  `<p style="margin:8px 0 18px;padding:14px 0;border-radius:8px;background:${c.pulseTint};text-align:center;font-family:'IBM Plex Mono',Menlo,Consolas,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:${c.ink}">${escapeHtml(code)}</p>`;

export function emailLayout(o: {
  /** Shown as the heading, and as the document title. */
  title: string;
  /** Inbox preview text. */
  preheader: string;
  /** Already-escaped HTML for the card body. */
  body: string;
  footer: string;
}): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(o.title)}</title>
</head>
<body style="margin:0;padding:0;background:${c.ground};font-family:${sans};color:${c.ink};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${c.ground}">${escapeHtml(o.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${c.ground}">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px">
<tr><td style="padding:0 4px 16px">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="width:22px;height:22px;border-radius:6px;background:${c.pulse}"></td>
<td style="padding-left:8px;font-family:${display};font-size:18px;font-weight:900;letter-spacing:0.5px;color:${c.ink}">RESELL</td>
</tr></table>
</td></tr>
<tr><td style="background:${c.surface};border:1px solid ${c.line};border-radius:12px;padding:28px 24px">
<h1 style="margin:0 0 16px;font-family:${display};font-size:22px;line-height:28px;font-weight:800;color:${c.ink}">${escapeHtml(o.title)}</h1>
${o.body}
</td></tr>
<tr><td style="padding:16px 4px 0;font-size:12px;line-height:18px;color:${c.muted}">${escapeHtml(o.footer)}<br>Resell · Can&#8217;t go? Pass it on.</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}
