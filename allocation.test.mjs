import test from 'node:test';
import assert from 'node:assert/strict';
import {choose,specialistPolicy} from './allocation.mjs';

const model=(id,efforts=['low','medium','high','xhigh'])=>({id,efforts,effort:'medium'});
const current={...model('gpt-6.3-astra'),default:true},old=model('gpt-6.2-astra'),sol=model('gpt-6.2-sol');
const catalog=[old,model('gpt-6.1-sol'),current,sol];
const goal={budget:2,max:'persistent',coordination:true};
const pick=(policy,models=catalog)=>{const {model,effort}=choose(models,policy);return [model,effort]};
const task=(dependsOn=[],overrides={})=>({model:old.id,effort:'high',complexity:'complex',dependsOn,...overrides});
const one=(overrides={},policy=goal)=>{const t=task([],overrides);return specialistPolicy(policy,t,[t])};

test('Economical separates leadership, shared contracts, focused changes, integration and QA under blanket High',()=>{
 const missing={model:'gpt-6.1-astra'};
 const tasks=[task(),task([],missing),task([1]),task([1,2,3]),task([4],{...missing,complexity:'standard'})];
 const workers=tasks.map(t=>specialistPolicy(goal,t,tasks));
 assert.deepEqual(pick(goal),[current.id,'high']);
 assert.deepEqual(workers.map(p=>pick(p)),[
  [current.id,'medium'],[sol.id,'high'],[sol.id,'high'],[current.id,'medium'],[sol.id,'medium']
 ]);
 assert.match(choose(catalog,workers[0]).reason,/depend/);
 assert.match(choose(catalog,workers[3]).reason,/handoffs/);
 assert.deepEqual(goal,{budget:2,max:'persistent',coordination:true});
});
test('Scoped tasks use effort proportional to the decision, even with stale model recommendations',()=>{
 assert.deepEqual(pick(one({complexity:'routine'})),[sol.id,'low']);
 assert.deepEqual(pick(one({complexity:'standard'})),[sol.id,'medium']);
 assert.deepEqual(pick(one({focus:'implementation'})),[sol.id,'high']);
 assert.deepEqual(pick(one({model:sol.id,effort:'medium'})),[sol.id,'medium']);
 assert.deepEqual(pick(one({focus:'diagnosis'})),[sol.id,'high']);
 assert.deepEqual(pick(one({focus:'diagnosis',risk:'Race during save recovery'})),[current.id,'medium']);
 assert.deepEqual(pick(one({focus:'design',risk:'Changes the wire format'})),[current.id,'medium']);
 assert.deepEqual(pick(one({focus:'verification',dependsOn:[1,2]})),[sol.id,'high']);
});
test('Catalog order, version changes, missing models and effort ceilings',()=>{
 assert.deepEqual(pick(one(),[...catalog].reverse()),[sol.id,'high']);
 assert.deepEqual(pick(one(),[...catalog,model('gpt-6.10-sol')]),['gpt-6.10-sol','high']);
 assert.deepEqual(pick(one(),[old,current]),[current.id,'medium']);
 assert.deepEqual(pick(one(),[model(sol.id,['ultra']),current]),[current.id,'medium']);
 assert.deepEqual(pick(one(),[model(old.id,['high'])]),[old.id,'high']);
 assert.deepEqual(pick({...one(),max:'low'}),[sol.id,'low']);
 assert.throws(()=>pick({...one(),max:'low'},[model(current.id,['high'])]));
 assert.throws(()=>pick(goal,[]));
});
test('Explicit controls and per-request changes override automatic choices',()=>{
 const assignment=one();
 assert.deepEqual(pick({...assignment,model:old.id,effort:'high'}),[old.id,'high']);
 assert.deepEqual(pick({...assignment,budget:1}),[sol.id,'low']);
 assert.deepEqual(pick({...assignment,budget:3}),[current.id,'high']);
 assert.deepEqual(pick({...assignment,budget:5}),[current.id,'xhigh']);
 assert.deepEqual(pick(JSON.parse(JSON.stringify(assignment))),[sol.id,'high']);
});
