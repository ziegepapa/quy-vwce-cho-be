import {createHandler} from "./handler.ts";
Deno.serve(createHandler({url:Deno.env.get("SUPABASE_URL")??"",anon:Deno.env.get("SUPABASE_ANON_KEY")??"",provider:Deno.env.get("FAMILY_INVITE_MAIL_PROVIDER")??"",key:Deno.env.get("FAMILY_INVITE_MAIL_API_KEY")??"",sender:Deno.env.get("FAMILY_INVITE_MAIL_FROM")??""}));
