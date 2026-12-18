// Stable keys preserve the behaviour of saved projects and in-flight work.
export const autonomyLevels=[
 ['supervised','Supervised','Review the team plan before work starts. Ask about unclear requirements.'],
 ['consult','Consultative','Confirm major design decisions. Resolve routine details independently.'],
 ['semi','Balanced','Make routine choices. Ask when ambiguity would materially change the result.'],
 ['independent','Independent','Choose reversible defaults. Ask only about high-impact decisions that cannot safely be deferred.'],
 ['auto','Blockers only','Keep working until genuinely blocked. Report assumptions with the result.']
];
export function autonomyLevel(key){
 const n=autonomyLevels.findIndex(([id])=>id===key);
 return n<0?3:n+1;
}
export function direction(key){
 const n=autonomyLevel(key);
 return 'Project autonomy '+n+'/5. '+autonomyLevels[n-1][2]+
  ' Use existing decisions and available evidence first. Never ask again about settled points. Group essential questions in one message with a recommended answer. '+
  (n>=4?'Do all unblocked work before asking. Do not ask for routine confirmation, offer follow-up questions, or stop at a proposal when the user requested an achievable action. ':
   'Keep questions brief. ')+
  (n===5?'Only ask when no safe path remains without the owner’s input. Pick the best in-scope option and verify it where possible. ':'')+
  'Respect explicit requests for review, assigned scope, access restrictions and required approvals. ';
}
