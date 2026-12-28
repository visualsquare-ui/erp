// Runs in the hello@visualsquare.com account. Read-only: it cannot send, change or delete mail.
// Every 15 minutes it tells the ERP which proposal emails were sent, answered or bounced.
// Mail that does not belong to a proposal is never sent anywhere.
// Setup: Project Settings > Script properties > OUTREACH_SYNC_SECRET, then run install() once.
const ENDPOINT = 'https://erp.visualsquare.com/api/outreach/sync';

function install() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sync').timeBased().everyMinutes(15).create();
  PropertiesService.getScriptProperties().deleteProperty('MARK');
  run_('newer_than:30d');
}

function sync() { run_('newer_than:3d'); }

// Gmail limits how much mail a script may read per minute, so each run reads only
// threads that changed since the last one (MARK), 30 at a time.
const BATCH = 30, MAX_BATCHES = 5;

function run_(query) {
  const properties = PropertiesService.getScriptProperties();
  const { proposals } = call_('get');
  const threads = [];
  let pageToken;
  do {
    const page = Gmail.Users.Threads.list('me', { q: query + ' -in:drafts -in:chats -in:trash', includeSpamTrash: true, maxResults: 100, pageToken });
    threads.push(...(page.threads || []));
    pageToken = page.nextPageToken;
  } while (pageToken);

  const changed = changedThreads(threads, Number(properties.getProperty('MARK')) || 0);
  for (let b = 0; b < MAX_BATCHES && b * BATCH < changed.length; b++) {
    if (b) Utilities.sleep(61000);
    const batch = changed.slice(b * BATCH, (b + 1) * BATCH);
    const messages = batch.flatMap(({ id }) =>
      readThread(Gmail.Users.Threads.get('me', id, { format: 'full' }).messages || [], proposals, decode_));
    for (let i = 0; i < messages.length; i += 200) call_('post', { messages: messages.slice(i, i + 200) });
    // Only after the ERP has them: a failed run starts again from here.
    properties.setProperty('MARK', String(batch[batch.length - 1].historyId));
  }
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

function changedThreads(threads, mark) {
  return threads.filter(t => Number(t.historyId) > mark).sort((a, b) => Number(a.historyId) - Number(b.historyId));
}

function readThread(messages, proposals, decode) {
  const kept = messages.filter(m => !(m.labelIds || []).some(l => l === 'DRAFT' || l === 'TRASH') && !waiting(m));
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
    spam: (m.labelIds || []).includes('SPAM'),
    // Our own words are not needed. For theirs, enough to show the first lines.
    text: out ? '' : (plain || htmlToText(html)).slice(0, 4000),
    auto: /^auto-(replied|generated)/i.test(header('auto-submitted')) || /^(auto_reply|bulk)$/i.test(header('precedence')) || !!header('x-autoreply'),
  }));
}

// Scheduled mail is ours but has no SENT label until it goes out. It is not an answer.
function waiting(m) {
  const from = ((m.payload.headers || []).find(h => h.name.toLowerCase() === 'from') || {}).value || '';
  return !(m.labelIds || []).includes('SENT') && address(from) === 'hello@visualsquare.com';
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
  // 3. New email from the person we wrote to, or from the office's own website domain.
  for (const r of read) if (!r.out) {
    const from = address(r.header('from')), domain = from.split('@')[1] || '';
    const hit = proposals.find(p => p.email && address(p.email) === from) ||
      proposals.find(p => p.website && p.website.toLowerCase().replace(/^www\./, '') === domain);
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
