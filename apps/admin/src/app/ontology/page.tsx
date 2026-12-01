import type { Metadata } from 'next';
import { description, groups, guideUrl, intro, query, references, statement, title, topics } from './guide';
import styles from './guide.module.css';

export const metadata: Metadata = {
  title: 'Agentic Trust Ontology | Identity, Delegation and Provenance',
  description,
  alternates: { canonical: guideUrl, types: { 'text/markdown': '/ontology.md' } },
  openGraph: { type: 'article', title, description, url: guideUrl, siteName: 'Agentic Trust' },
};

const schema = {
  '@context': 'https://schema.org', '@type': 'TechArticle', '@id': guideUrl + '#article',
  headline: title, description, url: guideUrl, inLanguage: 'en',
  isPartOf: { '@type': 'WebSite', name: 'Agentic Trust', url: 'https://www.agentictrust.io/' },
  about: ['Agent identity', 'Delegated authority', 'Provenance', 'Semantic Web'],
  citation: references.map(ref => ref.url),
  hasPart: topics.map(topic => ({ '@type': 'WebPageElement', name: topic.title, url: guideUrl + '#' + topic.id })),
};

export default function OntologyGuide() {
  return <div className={styles.page}>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, '\\u003c') }} />
    <header className={styles.bar}><div><a href="/">← Agentic Trust</a><a href="/ontology.md" type="text/markdown">Read as Markdown</a></div></header>
    <main className={styles.shell}>
      <header className={styles.hero}>
        <h1>{title}</h1>
        <p>{intro}</p>
        <p className={styles.note}>Read the UML class diagrams from the tail of each arrow. A labeled arrow names a relationship. A hollow triangle points to a more general class. Classes marked <code>at</code> belong to the Agentic Trust vocabulary.</p>
      </header>
      <div className={styles.columns}>
        <nav aria-label="Guide contents" className={styles.contents}>
          <strong>In this guide</strong>
          {groups.map(group => <div key={group}><span>{group}</span><ul>{topics.filter(topic => topic.group === group).map(topic =>
            <li key={topic.id}><a href={'#' + topic.id}>{topic.title}</a></li>
          )}</ul></div>)}
          <a href="#query">Example query</a><a href="#references">Sources and vocabularies</a>
        </nav>
        <article className={styles.article}>
          {groups.map(group => <section key={group} className={styles.group}>
            <h2>{group}</h2>
            {topics.filter(topic => topic.group === group).map(topic => <section key={topic.id} id={topic.id} className={styles.topic}>
              <h3>{topic.title}</h3><p className={styles.question}>{topic.question}</p>
              <p>{topic.paragraphs[0]}</p>
              <figure><div className={styles.canvas}><img src={'/ontology/diagrams/' + topic.id + '.svg'} alt={'UML class diagram for ' + topic.title + '. All relationships are listed below.'} loading="lazy" /></div>
                <figcaption><details><summary>Read diagram relationships</summary><ul>{topic.edges.map(edge => <li key={edge.join('-')}><code>{statement(edge)}</code></li>)}</ul></details>
                <a href={'/ontology/diagrams/' + topic.id + '.svg'} aria-label={'Open full-size diagram for ' + topic.title}>Full size ↗</a></figcaption>
              </figure>
              <p>{topic.paragraphs[1]}</p>
            </section>)}
          </section>)}
          <section id="query" className={styles.group}><h2>Trace a receipt to its authority</h2><p>This SPARQL query returns the intent and standing delegation cited by each receipt with a complete mandate chain. An empty result calls for checking whether those links were recorded.</p><pre><code>{query}</code></pre></section>
          <section id="references" className={styles.group}><h2>Sources and vocabularies</h2>
            <p>The diagrams use the Agentic Trust base namespace <code>https://agentictrustlabs.dev/ns/agentic-trust#</code>. The Explorer also publishes an aligned vocabulary under <code>https://agentictrust.io/ontology/core#</code>. Use the namespace for the dataset you are querying.</p>
            <ul className={styles.references}>{references.map(ref => <li key={ref.url}><a href={ref.url}>{ref.label}</a><p>{ref.detail}</p></li>)}</ul>
            <p>Download the Explorer’s RDF in Turtle syntax. <a href="/ontology/core.ttl">Core model</a> · <a href="/ontology/identity.ttl">Identity</a> · <a href="/ontology/trust.ttl">Trust</a> · <a href="/ontology/discovery.ttl">Discovery</a> · <a href="/ontology/erc8004.ttl">ERC-8004</a></p>
          </section>
        </article>
      </div>
    </main>
  </div>;
}
