import {createHandler} from "./handler.ts";
import {sendNativeInvite} from "./nativeInvite.ts";
import {createClient} from "npm:@supabase/supabase-js@2.119.2";
const url=Deno.env.get("SUPABASE_URL")??"", service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"";
const nativeAuthReady=Deno.env.get("FAMILY_INVITE_AUTH_SMTP_ENABLED")==="true";
const sendAuthInvite=url==="https://gylultvdyakhgjtyatbz.supabase.co"&&service&&nativeAuthReady?async(email:string,proof:string)=>{
 const client=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 return sendNativeInvite((address,options)=>client.auth.admin.inviteUserByEmail(address,options),email,proof,"https://ziegepapa.github.io/quy-vwce-cho-be/");
}:undefined;
Deno.serve(createHandler({url,anon:Deno.env.get("SUPABASE_ANON_KEY")??"",provider:Deno.env.get("FAMILY_INVITE_MAIL_PROVIDER")??"",key:Deno.env.get("FAMILY_INVITE_MAIL_API_KEY")??"",sender:Deno.env.get("FAMILY_INVITE_MAIL_FROM")??"",nativeAuthReady},fetch,sendAuthInvite));
