import {appendPaste} from './pastes.mjs';
// An explicit command at the start of a message opens goal review.
// It never confers access or starts work by itself.
export function goalCommand(text){
 if(typeof text!=='string'||!/^\s*\/goal(?=\s|$)/i.test(text))return null;
 return text.replace(/^\s*\/goal\s*/i,'').trim();
}
export function goalDraft(j,notes,files){
 const brief=goalCommand(j.brief)??(j.phase==='ask'&&j.bridge==='goalReview'?j.brief:null);
 if(brief===null)throw Error('This message is not a goal.');
 const combined=[brief,notes&&'Additional guidance\n'+notes].filter(Boolean).join('\n\n');
 if(combined.length<=5000)return {brief:combined,files};
 const body=combined;
 return {brief:'Use the attached goal and guidance as the project brief.',files:appendPaste(files,body,'Goal and guidance.md')};
}
