import { description, guideUrl, intro, query, references, title, topicMarkdown, topics } from '../ontology/guide';
export const dynamic = 'force-static';

export function GET() {
  const text = ['# ' + title, guideUrl, description, intro, ...topics.map(topicMarkdown),
    '## Trace a receipt to its authority', '```sparql\n' + query + '\n```',
    '## References', ...references.map(ref => '- [' + ref.label + '](' + ref.url + ') — ' + ref.detail),
  ].join('\n\n');
  return new Response(text, { headers: { 'Content-Type': 'text/markdown; charset=utf-8', Link: '<' + guideUrl + '>; rel="canonical"' } });
}
