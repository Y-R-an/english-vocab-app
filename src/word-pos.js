// Dictionary abbreviations, AI labels and manual edits share one colour key.
const aliases = new Map(Object.entries({
  a:'adj', adjective:'adj', ad:'adv', adverb:'adv', vt:'v', vi:'v', verb:'v',
  noun:'n', np:'n', pl:'n', npl:'n', sing:'n', pronoun:'pron', art:'det',
  int:'interj', preposition:'prep', conjunction:'conj',
  名词:'n', 动词:'v', 形容词:'adj', 副词:'adv', 代词:'pron', 介词:'prep', 连词:'conj',
}));
const known = new Set('n v adj adv pron prep conj interj det aux modal num rel'.split(' '));
export function normalizePos(value) {
  const key=String(value||'').trim().toLowerCase().replace(/[.。]+$/,'');
  return aliases.get(key) || (known.has(key)?key:'');
}
export function colorGroup(value) {
  const pos=normalizePos(value);
  return !pos?'x':['n','v','adj','adv','pron'].includes(pos)?pos:'other';
}
export function activeGi(w){return w.gi ?? w.gis?.[0]}
export function rememberSense(w,sense){
  const gi=activeGi(w);
  if(gi==null || w.gis.length<2 || !sense?.source || !sense.items?.length)return;
  (w.occurrenceSenses??={})[gi]={pos:sense.pos,abbr:sense.abbr,items:sense.items,source:sense.source};
}
export function switchOccurrence(w,gi,tokenPos){
  w.gi=gi;
  w.contextSense=w.occurrenceSenses?.[gi];
  w.pos=w.contextSense?.pos || tokenPos;
  delete w.restoredOn;
  delete w.previousGloss;
}
export function positionOf(w,gi,fallback){
  if(gi===activeGi(w))return w.resolvedPos || w.contextSense?.pos || w.pos || fallback;
  return w.occurrenceSenses?.[gi]?.pos || fallback;
}
