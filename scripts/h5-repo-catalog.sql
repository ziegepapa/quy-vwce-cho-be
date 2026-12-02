-- Application catalog only; no row values, owner IDs, credentials or function bodies.
-- Run with search_path=pg_catalog,public in a read-only transaction.
WITH rel AS (
 SELECT c.*,n.nspname AS ns FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname IN ('public','ai_internal','guardian_internal','mu2_private') AND c.relkind IN ('r','p','S')
 AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_class'::regclass AND d.objid=c.oid AND d.deptype='e')
), fn AS (
 SELECT p.*,n.nspname AS ns FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname IN ('public','ai_internal','guardian_internal','mu2_private') AND p.prokind IN ('f','p')
 AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e')
), entries AS (
 SELECT 'table' AS category, ns||'.'||relname AS key, jsonb_build_array(relkind,relrowsecurity,relforcerowsecurity,relpersistence)::text AS value FROM rel
 UNION ALL SELECT 'column',r.ns||'.'||r.relname||'.'||a.attname,jsonb_build_array(a.attnum,format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid))::text FROM rel r JOIN pg_attribute a ON a.attrelid=r.oid LEFT JOIN pg_attrdef d ON d.adrelid=r.oid AND d.adnum=a.attnum WHERE r.relkind IN ('r','p') AND a.attnum>0 AND NOT a.attisdropped
 UNION ALL SELECT 'policy',r.ns||'.'||r.relname||'.'||p.polname,jsonb_build_array(p.polcmd,p.polpermissive,(SELECT jsonb_agg(CASE WHEN x=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x) END ORDER BY CASE WHEN x=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x) END) FROM unnest(p.polroles) x),pg_get_expr(p.polqual,p.polrelid),pg_get_expr(p.polwithcheck,p.polrelid))::text FROM rel r JOIN pg_policy p ON p.polrelid=r.oid
 UNION ALL SELECT 'index',r.ns||'.'||r.relname||'.'||i.relname,jsonb_build_array(pg_get_indexdef(i.oid),x.indisvalid,x.indisready)::text FROM rel r JOIN pg_index x ON x.indrelid=r.oid JOIN pg_class i ON i.oid=x.indexrelid
 UNION ALL SELECT 'constraint',r.ns||'.'||r.relname||'.'||k.conname,jsonb_build_array(pg_get_constraintdef(k.oid),k.convalidated,k.condeferrable,k.condeferred)::text FROM rel r JOIN pg_constraint k ON k.conrelid=r.oid
 UNION ALL SELECT 'trigger',n.nspname||'.'||c.relname||'.'||t.tgname,jsonb_build_array(pg_get_triggerdef(t.oid),t.tgenabled)::text FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE NOT t.tgisinternal AND (c.oid IN (SELECT oid FROM rel) OR (n.nspname='auth' AND c.relname='users' AND t.tgname='on_auth_user_created'))
 UNION ALL SELECT 'function',ns||'.'||proname||'('||pg_get_function_identity_arguments(oid)||')',pg_get_functiondef(oid) FROM fn
 UNION ALL SELECT 'routine_acl',ns||'.'||proname||'('||pg_get_function_identity_arguments(oid)||')',jsonb_build_array(has_function_privilege('anon',oid,'EXECUTE'),has_function_privilege('authenticated',oid,'EXECUTE'),has_function_privilege('service_role',oid,'EXECUTE'))::text FROM fn
 UNION ALL SELECT 'table_acl',ns||'.'||relname,(SELECT jsonb_agg(jsonb_build_array(role_name,priv,has_table_privilege(role_name,rel.oid,priv)) ORDER BY role_name,priv)::text FROM (VALUES ('anon'),('authenticated'),('service_role')) AS roles(role_name) CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER'),('MAINTAIN')) AS privileges(priv)) FROM rel WHERE relkind IN ('r','p')
 UNION ALL SELECT 'schema_acl',nspname,(SELECT jsonb_agg(jsonb_build_array(role_name,has_schema_privilege(role_name,pg_namespace.oid,'USAGE'),has_schema_privilege(role_name,pg_namespace.oid,'CREATE')) ORDER BY role_name)::text FROM (VALUES ('anon'),('authenticated'),('service_role')) AS roles(role_name)) FROM pg_namespace WHERE nspname IN ('public','ai_internal','guardian_internal','mu2_private')
)
SELECT jsonb_object_agg(category||':'||key,md5(value) ORDER BY category,key) AS catalog FROM entries;
