// Run with Graphviz on PATH. The page and these SVGs share the same relationship data.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const topics = JSON.parse(readFileSync(new URL('../src/app/ontology/topics.json', import.meta.url)));
const quote = JSON.stringify;
for (const { id, title, edges } of topics) {
  const nodes = new Set(edges.flatMap(([from, , to]) => [from, to]));
  const rows = [
    'digraph Ontology {',
    'graph [bgcolor="transparent", rankdir=TB, nodesep=0.44, ranksep=0.55, pad=0.10];',
    'node [shape=plain, fontname="Arial, sans-serif", fontsize=15];',
    'edge [fontname="Arial, sans-serif", fontsize=12, fontcolor="#34475c", color="#637a8d", arrowsize=0.8, penwidth=1.3];',
  ];
  for (const name of nodes) {
    const [prefix, local] = name.includes(':') ? name.split(':') : ['at', name];
    const color = prefix === 'at' ? '#294961' : '#00726b';
    rows.push(`${quote(name)} [label=<<TABLE BORDER="1" CELLBORDER="0" CELLSPACING="0" CELLPADDING="10" COLOR="${color}" BGCOLOR="#ffffff"><TR><TD BGCOLOR="${color}"><FONT POINT-SIZE="10" COLOR="white">${prefix} · class</FONT></TD></TR><TR><TD><B>${local}</B></TD></TR></TABLE>>];`);
  }
  for (const [from, relation, to] of edges) {
    const style = relation === 'is-a' ? 'arrowhead=empty' : `arrowhead=vee, label=${quote(`  ${relation}  `)}`;
    rows.push(`${quote(from)} -> ${quote(to)} [${style}];`);
  }
  rows.push('}');
  const render = format => execFileSync('dot', ['-T' + format], { input: rows.join('\n'), encoding: 'utf8' });
  const layout = JSON.parse(render('json'));
  // SVG viewers substitute fonts. Preserve the width that Graphviz reserved for each label.
  const widths = new Map();
  for (const item of [...layout.objects, ...layout.edges]) {
    for (const draw of item._ldraw_ || []) {
      if (draw.op === 'T') widths.set(draw.text, draw.width);
    }
  }
  const svg = render('svg')
    .replace(/<text ([^>]+)>([^<]+)<\/text>/g, (element, attrs, label) => {
      const width = widths.get(label.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replaceAll('\u00a0', ' '));
      if (!width) throw new Error('Missing layout width for ' + label);
      return `<text ${attrs} textLength="${width}" lengthAdjust="spacingAndGlyphs">${label}</text>`;
    })
    .replace(/<title>Ontology<\/title>/, `<title>${title.replaceAll('&', '&amp;')}</title>`);
  writeFileSync(new URL(`../public/ontology/diagrams/${id}.svg`, import.meta.url), svg);
}
