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
 return autonomyLevels[autonomyLevel(key)-1][2];
}
