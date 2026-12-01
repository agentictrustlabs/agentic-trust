import { guideUrl, intro, query, references, title, topics, topicMarkdown } from '../guide';
import { publicPages, siteOrigin } from '@/lib/publicPages';
export const dynamic = 'force-static';

export function GET() {
  return Response.json([
    ...publicPages.filter(page => page.path !== '/ontology').map(page => ({
      url: new URL(page.path, siteOrigin).href, title: page.title,
    })),
    { url: guideUrl, title, content: [intro, query, ...references.map(ref => ref.label + ' — ' + ref.url)].join('\n\n') },
    ...topics.map(topic => ({
      url: guideUrl + '#' + topic.id,
      title: topic.title, content: topicMarkdown(topic),
    })),
  ]);
}
