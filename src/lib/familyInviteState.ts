export const NEW_INVITE_KEY="vwce-family-new-proof";
export type NewInvite={proof:string;authHash:string;userId?:string};
export function readNewInvite():NewInvite|null{
 const match=/^#family-new=([0-9a-f]{64})&auth=([A-Za-z0-9_-]{32,160})$/.exec(location.hash);
 if(match)return {proof:match[1],authHash:match[2]};
 try{const x=JSON.parse(sessionStorage.getItem(NEW_INVITE_KEY)??"null");if(x&&/^[0-9a-f]{64}$/.test(x.proof)&&typeof x.userId==="string")return {proof:x.proof,authHash:"",userId:x.userId};}catch{/* fail closed */}
 return null;
}
