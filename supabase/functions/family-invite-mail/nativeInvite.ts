// Only an already authorized reservation may call this server-side adapter.
// The proof in redirectTo is not an Auth credential; the Auth token is generated
// and delivered by Supabase Auth itself. Never log the redirect or response.
export type InviteMethod=(email:string,options:{redirectTo:string})=>Promise<{data:{user:{email?:string}|null};error:unknown}>;
export async function sendNativeInvite(invite:InviteMethod,email:string,proof:string,base:string):Promise<boolean>{
 if(!/^[0-9a-f]{64}$/.test(proof)||!["https://ziegepapa.github.io/quy-vwce-cho-be/","http://127.0.0.1:3000/"].includes(base))return false;
 const result=await invite(email,{redirectTo:base+"#family-new="+proof});
 return !result.error&&result.data.user?.email?.toLowerCase()===email;
}
