import test from 'node:test';
import assert from 'node:assert/strict';
import {collect,hydrate,pushVersion,moveVersion,matches,curate} from '../public/vocabulary.js';
import {scopedSections} from '../public/custom.js';
import {providerCost} from '../src/providers.js';
import {tokenizeDocument} from '../src/tokenizer.js';
import {analyzeSense} from '../src/context-sense.js';

test('address separates two contexts and preserves identities after switching',()=>{
 const doc=tokenizeDocument('We must address the problem. My address is here.');
 const [a,b]=doc.tokens.filter(t=>t.base==='address').map(t=>analyzeSense(null,doc,t.gi));
 assert.equal(a.local.text,'处理');assert.equal(b.local.text,'地址');
 const n={source:'local',pos:'n',items:['地址']},v={source:'local',pos:'v',items:['处理']};
 const w={gis:[1,3],gi:1,occurrenceSenses:{1:v,3:n}};
 w.knowledge=collect(w,v);
 const id=w.knowledge[1].senseId;
 w.gi=3;w.knowledge=collect(w,n);
 assert.equal(w.knowledge[0].senseId,id);
 assert.ok(matches(w.knowledge[0],{pos:['n','v'],text:'址',kind:'context'}));
 assert.deepEqual(w.knowledge.map(x=>x.occurrenceIds),[[3],[1]]);
 w.knowledge.pop();curate(w);
 assert.equal(collect(w,n,[{pos:'v',items:['处理']}]).length,1);
});
test('legacy senses, toggles and isolated custom scopes',()=>{
 const w={pos:'v',items:['打开','开启'],on:[true,false]};
 const ids=hydrate(w).map(x=>x.senseId);w.on.reverse();
 assert.deepEqual(hydrate(w).map(x=>x.senseId),ids);
 const [a,b]=scopedSections([{id:'old',title:'old',ranges:[[0,2]]}]);
 a.ranges.length=0;assert.equal(b.ranges.length,1);
 assert.notEqual(a.id,b.id);assert.equal(scopedSections([a,b]).length,2);
});
test('undo, redo, branch and JSON reload',()=>{
 let h=pushVersion(null,{zh:'A'},{zh:'B'},'ai');
 h=pushVersion(h,{zh:'B'},{zh:'C'},'manual');
 h=JSON.parse(JSON.stringify(h));
 for(const [dir,zh] of [[-1,'B'],[-1,'A'],[1,'B'],[1,'C'],[-1,'B']])assert.equal(moveVersion(h,dir).zh,zh);
 h=pushVersion(h,{zh:'B'},{zh:'D'},'ai');
 assert.deepEqual(h.versions.map(v=>v.data.zh),['A','B','D']);assert.equal(moveVersion(h,1),null);
});
test('cache, missing usage, price periods and holiday dates',()=>{
 const p={baseUrl:'https://api.deepseek.com',model:'deepseek-flash'};
 const u={prompt_tokens:200,prompt_cache_hit_tokens:100,completion_tokens:10};
 const cost=(d,usage=u)=>providerCost(usage,p,Date.parse(d+'T02:00:00Z')).costYuan;
 assert.equal(cost('2026-12-28'),284/1e6);assert.equal(cost('2026-12-27'),142/1e6);
 assert.equal(cost('2027-01-01'),142/1e6);
 assert.equal(cost('2026-12-28',{}),null);
 assert.equal(cost('2026-12-28',{...u,prompt_cache_miss_tokens:200}),null);
 p.model='deepseek-v4-pro';assert.equal(cost('2026-12-28'),1200/1e6);
 p.model='unknown';assert.equal(cost('2026-12-28'),null);
});

test('one row per POS, contextual first, merge duplicate meanings only within a POS',async()=>{
 const {senseGroups,sense}=await import('../public/vocabulary.js');
 const list=[sense('n','住址'),sense('v','称呼'),sense('n','地址','local',[2]),sense('v','处理','ai',[7]),sense('n','地址','ai',[9]),sense('v','地址')];
 const groups=senseGroups(list,7);
 assert.deepEqual(groups.map(g=>[g.pos,...g.rows.map(r=>r.definition)]),[['v','处理','称呼','地址'],['n','地址','住址']]);
 assert.deepEqual(groups[1].rows[0].occurrenceIds,[2,9]);
 assert.deepEqual(list[2].occurrenceIds,[2]);
});
