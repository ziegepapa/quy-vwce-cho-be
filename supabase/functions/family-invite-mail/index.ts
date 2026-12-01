import {createHandler} from "./handler.ts";
import {createClient} from "npm:@supabase/supabase-js@2.119.2";
const url=Deno.env.get("SUPABASE_URL")??"", service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"";
const generateInvite=url==="https://gylultvdyakhgjtyatbz.supabase.co"&&service?async(email:string)=>{
 const client=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 const {data,error}=await client.auth.admin.generateLink({type:"invite",email});
 if(error||data.user?.email?.toLowerCase()!==email)return null;
 return data.properties.hashed_token;
}:undefined;
Deno.serve(createHandler({url,anon:Deno.env.get("SUPABASE_ANON_KEY")??"",provider:Deno.env.get("FAMILY_INVITE_MAIL_PROVIDER")??"",key:Deno.env.get("FAMILY_INVITE_MAIL_API_KEY")??"",sender:Deno.env.get("FAMILY_INVITE_MAIL_FROM")??""},fetch,generateInvite));
