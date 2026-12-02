// Read only the non-dispatch candidate block from the canonical installer.
import {readFileSync} from "node:fs";
const sql=readFileSync("supabase/ops/silent-guardian-install.sql","utf8");
const a=sql.indexOf("-- BEGIN GUARDIAN AUDIT PARITY"),b=sql.indexOf("-- END GUARDIAN AUDIT PARITY");
if(a<0||b<=a||sql.indexOf("-- BEGIN GUARDIAN AUDIT PARITY",a+1)!==-1)throw Error("candidate block missing or ambiguous");
const block=sql.slice(a,b);
if(/net\.http|cron\.schedule|https?:\/\//i.test(block))throw Error("dispatch forbidden in audit candidate");
if (/guardian_worker_finish|create or replace function guardian_internal.enqueue/.test(block))throw Error("unexpected function in candidate block");
process.stdout.write(block);
