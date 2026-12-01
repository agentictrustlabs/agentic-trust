const origin = 'https://www.agentictrust.io';
const indexFeed = origin + '/ontology/search-index.json';
const searchPath = '/.well-known/search';

function sourceFor(key) {
  const path = decodeURIComponent(key.replace(/--[a-f0-9]{16}\.md$/, ''));
  const url = new URL(path, origin);
  if (!path.startsWith('/') || url.origin !== origin) throw new Error('Invalid index source');
  return url;
}

async function search(request, env) {
  const url = new URL(request.url);
  if (url.pathname !== searchPath) return new Response('Not found', { status: 404 });
  if (!['GET', 'QUERY'].includes(request.method)) {
    return new Response('Use GET or QUERY', { status: 405, headers: { Allow: 'GET, QUERY' } });
  }
  let query = url.searchParams.get('q');
  if (request.method === 'QUERY') {
    if (Number(request.headers.get('content-length')) > 4096) return new Response('Query too long', { status: 413 });
    const body = await request.text();
    if (body.length > 4096) return new Response('Query too long', { status: 413 });
    if (request.headers.get('content-type')?.includes('application/json')) {
      try { query = JSON.parse(body).q; } catch { return new Response('Invalid JSON', { status: 400 }); }
    } else query = body;
  }
  if (typeof query !== 'string' || !query.trim() || query.length > 600) {
    return new Response('Search the public Agentic Trust site with ?q= followed by 1–600 characters.', { status: 400 });
  }
  const { success } = await env.QUERIES.limit({ key: request.headers.get('CF-Connecting-IP') || 'anonymous' });
  if (!success) return new Response('Please retry in one minute.', { status: 429, headers: { 'Retry-After': '60' } });
  const data = await env.INDEX.search({
    messages: [{ role: 'user', content: query.trim() }],
    ai_search_options: { retrieval: { max_num_results: 5 } },
  });
  const results = data.chunks.map(chunk => {
    const source = sourceFor(chunk.item.key).href;
    return `Source: <${source}>\nRelevance: ${chunk.score.toFixed(3)}\n\n${chunk.text}`;
  });
  return new Response(results.join('\n\n---\n\n') || 'No matching passages.', {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8', 'X-Robots-Tag': 'noindex', 'Access-Control-Allow-Origin': '*' },
  });
}

async function pageContent(url) {
  const response = await fetch(url, { redirect: 'manual' });
  if (!response.ok) throw new Error(`Cannot index ${url.pathname}: ${response.status}`);
  const clean = new HTMLRewriter().on('script, style, nav, header, footer, svg, noscript, template', {
    element: element => element.remove(),
  }).transform(response);
  const segments = [];
  await new HTMLRewriter()
    .on('p, li, h1, h2, h3, h4, article, section, tr', { element: () => segments.push('\n') })
    .on('body', { text: text => segments.push(text.text) })
    .transform(clean).text();
  const content = segments.join('').split('\n').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n\n');
  if (content.length < 80) throw new Error(`Empty public page: ${url.pathname}`);
  return content;
}

async function sync(index) {
  const response = await fetch(indexFeed, { redirect: 'manual' });
  if (!response.ok) throw new Error('Cannot load public search inventory');
  const documents = await response.json();
  if (!Array.isArray(documents) || !documents.length) throw new Error('Empty public search inventory');
  const existing = [];
  for (let page = 1; ; page++) {
    const list = await index.items.list({ page, per_page: 50 });
    existing.push(...list.result);
    if (existing.length >= list.result_info.total_count || !list.result.length) break;
  }
  const byKey = new Map(existing.map(item => [item.key, item]));
  const current = new Set();
  let allReady = true;
  for (const doc of documents) {
    const url = new URL(doc.url);
    if (url.origin !== origin) throw new Error('Unexpected public document origin');
    const content = '# ' + doc.title + '\n\n' + url.href + '\n\n' + (doc.content || await pageContent(url));
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content));
    const fingerprint = Array.from(new Uint8Array(hash).slice(0, 8), b => b.toString(16).padStart(2, '0')).join('');
    const key = encodeURIComponent(url.pathname + url.hash) + '--' + fingerprint + '.md';
    current.add(key);
    const prior = byKey.get(key);
    if (prior?.status !== 'completed') {
      allReady = false;
      if (!prior || prior.status === 'error') await index.items.upload(key, content);
    }
  }
  // Retire superseded passages only after replacement documents are searchable.
  if (allReady) {
    for (const item of existing) {
      if (item.key.startsWith('%2F') && !current.has(item.key)) await index.items.delete(item.id);
    }
  }
}

export default {
  async fetch(request, env) {
    try { return await search(request, env); }
    catch (error) { console.error('Search failed', error.message); return new Response('Search temporarily unavailable', { status: 503 }); }
  },
  scheduled(_event, env, ctx) { ctx.waitUntil(sync(env.INDEX)); },
};
