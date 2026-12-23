// Runs in the hello@visualsquare.com account. Read-only: it cannot send, change or delete mail.
// Every 15 minutes it tells the ERP which proposal emails were sent, answered or bounced.
// Mail that does not belong to a proposal is never sent anywhere.
// Setup: Project Settings > Script properties > OUTREACH_SYNC_SECRET, then run install() once.
const ENDPOINT = 'https://erp.visualsquare.com/api/outreach/sync';

function install() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sync').timeBased().everyMinutes(15).create();
  run_('newer_than:30d');
}

function sync() { run_('newer_than:3d'); }

function run_(query) {
  const { proposals } = call_('get');
  const messages = [];
  let pageToken;
  do {
    const page = Gmail.Users.Threads.list('me', { q: query + ' -in:drafts -in:chats', maxResults: 100, pageToken });
    (page.threads || []).forEach(({ id }) => {
      const thread = Gmail.Users.Threads.get('me', id, { format: 'full' });
      messages.push(...readThread(thread.messages || [], proposals, decode_));
    });
    pageToken = page.nextPageToken;
  } while (pageToken);
  for (let i = 0; i < messages.length; i += 200) call_('post', { messages: messages.slice(i, i + 200) });
}

function call_(method, body) {
  const secret = PropertiesService.getScriptProperties().getProperty('OUTREACH_SYNC_SECRET');
  const response = UrlFetchApp.fetch(ENDPOINT, {
    method,
    headers: { Authorization: 'Bearer ' + secret },
    contentType: 'application/json',
    payload: body ? JSON.stringify(body) : undefined,
  });
  return JSON.parse(response.getContentText());
}

function decode_(data) {
  const bytes = typeof data === 'string' ? Utilities.base64DecodeWebSafe(data) : data;
  return Utilities.newBlob(bytes).getDataAsString('UTF-8');
}

// --- Below: no Google services, covered by outreach-gmail.test.ts in the ERP repo ---

const SHARED_MAIL = /^(gmail|googlemail|yahoo|aol|outlook|hotmail|live|icloud|me|msn|comcast|verizon|optonline)\./;

function readThread(messages, proposals, decode) {
  const kept = messages.filter(m => !(m.labelIds || []).some(l => l === 'DRAFT' || l === 'SPAM' || l === 'TRASH'));
  const read = kept.map(m => {
    const header = name => ((m.payload.headers || []).find(h => h.name.toLowerCase() === name) || {}).value || '';
    const out = (m.labelIds || []).includes('SENT');
    return { m, header, out, plain: part(m.payload, 'text/plain', decode), html: part(m.payload, 'text/html', decode) };
  });
  const slug = threadSlug(read, proposals);
  if (!slug) return [];
  return read.map(({ m, header, out, plain, html }) => ({
    slug,
    messageId: m.id,
    at: new Date(Number(m.internalDate)).toISOString(),
    direction: out ? 'out' : 'in',
    from: header('from'),
    subject: header('subject'),
    // Our own words are not needed. For theirs, enough to show the first lines.
    text: out ? '' : (plain || htmlToText(html)).slice(0, 4000),
    auto: /^auto-(replied|generated)/i.test(header('auto-submitted')) || /^(auto_reply|bulk)$/i.test(header('precedence')) || !!header('x-autoreply'),
  }));
}

function threadSlug(read, proposals) {
  const known = new Set(proposals.map(p => p.slug));
  // 1. We sent this proposal's address.
  for (const r of read) if (r.out) {
    const hit = (r.html + ' ' + r.plain).match(/visualsquare\.com\/proposals\/([a-z0-9-]+)/);
    if (hit && known.has(hit[1])) return hit[1];
  }
  // 2. The buttons on the proposal page start a new email with these subjects.
  for (const r of read) if (!r.out) {
    const subject = r.header('subject').trim().toLowerCase();
    const hit = proposals.find(p => ['design for ', 'no thanks: '].some(s => subject.endsWith(s + p.firm_name.toLowerCase())));
    if (hit) return hit.slug;
  }
  // 3. New email from the person we wrote to, or from the same office.
  for (const r of read) if (!r.out) {
    const from = address(r.header('from')), domain = from.split('@')[1] || '';
    const hit = proposals.find(p => p.email && address(p.email) === from) ||
      (!SHARED_MAIL.test(domain) && proposals.find(p => p.email && address(p.email).split('@')[1] === domain));
    if (hit) return hit.slug;
  }
  return null;
}

function address(value) { return ((value.match(/<([^>]+)>/) || [])[1] || value).trim().toLowerCase(); }

function part(payload, type, decode) {
  if (payload.mimeType === type && payload.body && payload.body.data) return decode(payload.body.data);
  for (const p of payload.parts || []) { const text = part(p, type, decode); if (text) return text; }
  return '';
}

function htmlToText(html) {
  return html.replace(/<(style|script)[\s\S]*?<\/\1>/gi, '').replace(/<div class="gmail_quote[\s\S]*/i, '').replace(/<blockquote[\s\S]*/i, '')
    .replace(/<br\s*\/?>|<\/(p|div|tr|li)>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();
}
