import topics from './topics.json';
import { siteOrigin } from '@/lib/publicPages';

export { topics };
export const guideUrl = siteOrigin + '/ontology';
export const title = 'Agentic Trust Ontology';
export const description = 'An illustrated guide to agent identity, delegation, plans, provenance and trust. Follow the model from PROV-O, P-Plan and DOLCE+DnS to an auditable agent action.';
export const intro = 'A publisher asks a software agent to update a catalog. A registry can identify the agent. A delegation can establish the scope of its assignment. A receipt can record what it did. The Agentic Trust Ontology gives each of those things a name and links them so that someone else can reconstruct the decision.';
export const groups = [...new Set(topics.map(topic => topic.group))];
export const references = [
  { label: 'W3C PROV-O', url: 'https://www.w3.org/TR/prov-o/', detail: 'The provenance standard for agents, activities and entities.' },
  { label: 'P-Plan', url: 'https://purl.org/net/p-plan', detail: 'The plan, step and correspondence vocabulary.' },
  { label: 'EP-Plan', url: 'https://w3id.org/ep-plan', detail: 'Extensions for plan constraints, objectives and execution traces.' },
  { label: 'DOLCE+DnS Ultralite', url: 'https://lov.linkeddata.es/dataset/vocabs/dul', detail: 'The upper ontology for descriptions, situations and roles.' },
  { label: 'RichCanvas research', url: 'https://richcanvas.ai/ontology', detail: 'An account of how identity, delegation and the agent harness fit together.' },
  { label: 'Agentic Primitives ontology', url: 'https://agenticprimitives.dev/ontology', detail: 'Companion vocabularies for bounded permissions, execution and receipts.' },
];
export const query = `PREFIX at: <https://agentictrustlabs.dev/ns/agentic-trust#>
SELECT ?receipt ?intent ?delegation WHERE {
  ?receipt a at:Receipt ; at:receiptForMandate ?mandate .
  ?mandate at:boundToIntent ?intent ;
           at:derivedFromDelegation ?delegation .
}`;

export function statement([from, predicate, to]: string[]) {
  const term = (name: string) => name.includes(':') ? name : 'at:' + name;
  return [term(from), predicate === 'is-a' ? 'rdfs:subClassOf' : term(predicate), term(to)].join('  ');
}

export function topicMarkdown(topic: (typeof topics)[number]) {
  return [
    '# ' + topic.title, guideUrl + '#' + topic.id, topic.question, ...topic.paragraphs,
    ...topic.edges.map(edge => '- ' + statement(edge)),
  ].join('\n\n');
}
