/**
 * Internal email sender for IVCS callback requests.
 * Called only through the Pages service binding EMAIL_SENDER.
 * workers.dev is disabled, and this Worker has no public route.
 */

const TO = 'ivcounselingservices@gmail.com';
const FROM = { email: 'reports@notify.a1strategic.com', name: 'Illinois Valley Counseling website' };

function line(label, value) {
  const v = value == null || String(value).trim() === '' ? '(not provided)' : String(value).trim();
  return label + ': ' + v;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') {
      return new Response('Method not allowed', { status: 405 });
    }
    let fields;
    try {
      fields = await request.json();
    } catch {
      return Response.json({ ok: false, error: 'invalid_json' }, { status: 400 });
    }
    const name = String(fields.name || '').trim();
    const phone = String(fields.phone || '').trim();
    if (!name || !phone) {
      return Response.json({ ok: false, error: 'missing_fields' }, { status: 400 });
    }

    const rows = [
      ['Name', name],
      ['Phone', phone],
      ['Office', fields.office],
      ['Interest', fields.interest],
      ['Preferred time', fields.preferred_time],
      ['Page', fields.page],
      ['Form location', fields.form_location],
    ];
    const text = [
      'New callback request from the Illinois Valley Counseling website.',
      '',
      ...rows.map(([k, v]) => line(k, v)),
    ].join('\n');
    const html = '<p>New callback request from the Illinois Valley Counseling website.</p><table>' +
      rows.map(([k, v]) => '<tr><td><strong>' + escapeHtml(k) + '</strong></td><td>' + escapeHtml(v == null || String(v).trim() === '' ? '(not provided)' : String(v).trim()) + '</td></tr>').join('') +
      '</table>';

    try {
      const result = await env.EMAIL.send({
        to: TO,
        from: FROM,
        subject: 'New callback request from Illinois Valley Counseling website',
        text,
        html,
      });
      return Response.json({ ok: true, messageId: result && result.messageId ? result.messageId : null });
    } catch (err) {
      const code = err && err.code ? String(err.code) : '';
      const message = err instanceof Error ? err.message : String(err);
      return Response.json({ ok: false, error: (code ? code + ': ' : '') + message }, { status: 502 });
    }
  },
};
