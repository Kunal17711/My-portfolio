import fs from 'node:fs';
import path from 'node:path';
import {neon} from '@neondatabase/serverless';
import {supportConfig,validReference} from '../server/support/config.mjs';
import {createPostgresStore} from '../server/support/store.mjs';
import {razorpayProvider} from '../server/support/provider.mjs';
import {reconcile} from '../server/support/handler.mjs';

const root=path.resolve(import.meta.dirname,'..');
if(fs.existsSync(path.join(root,'.env.local')))process.loadEnvFile(path.join(root,'.env.local'));
export function splitStatements(source){
  const result=[];let start=0,quoted=false,dollar=false,comment=false;
  for(let i=0;i<source.length;i++){
    const c=source[i],next=source[i+1];
    if(comment){if(c==='\n')comment=false;continue;}
    if(dollar){if(c==='$'&&next==='$'){dollar=false;i++;}continue;}
    if(quoted){if(c==="'"){if(next==="'")i++;else quoted=false;}continue;}
    if(c==='-'&&next==='-'){comment=true;i++;continue;}
    if(c==="'"){quoted=true;continue;}
    if(c==='$'&&next==='$'){dollar=true;i++;continue;}
    if(c===';'){const value=source.slice(start,i).trim();if(value)result.push(value);start=i+1;}
  }
  const tail=source.slice(start).trim();if(tail)result.push(tail);
  if(quoted||dollar)throw Error('Incomplete schema');return result;
}
async function main(){
  const action=process.argv[2],source=fs.readFileSync(path.join(root,'server/support/schema.sql'),'utf8'),statements=splitStatements(source);
  if(action==='--check'){console.log(`Support schema: ${statements.length} complete statements; no network or database writes.`);return;}
  const store=createPostgresStore(process.env);
  if(!store)throw Error('configuration');
  if(action==='migrate'){
    const sql=neon(process.env.SUPPORT_DATABASE_URL);
    await sql.transaction(statements.map(text=>sql.query(text)),{fetchOptions:{signal:AbortSignal.timeout(30000)}});
    if(!await store.healthy())throw Error('schema');console.log('Support schema version 1 applied atomically. No payment was initiated.');return;
  }
  if(action==='reconcile'){
    const config=supportConfig(process.env);if(!config.ready||!await store.healthy())throw Error('configuration');
    const at=process.argv.indexOf('--reference'),reference=at<0?null:process.argv[at+1];
    if(reference&&!validReference(reference))throw Error('reference');
    const records=reference?[await store.get(config,reference)].filter(Boolean):await store.pending(config,25),provider=razorpayProvider(config);
    for(const record of records){const updated=await reconcile(config,store,provider,record);console.log(JSON.stringify({reference:updated.reference,mode:updated.mode,status:updated.status,amountInr:updated.amount_paise/100}));}
    console.log(`Reconciled ${records.length} record(s). No order, capture or refund was initiated.`);return;
  }
  throw Error('usage');
}
if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(import.meta.filename))main().catch(()=>{console.error('Support database command failed. Use --check, migrate, or reconcile [--reference KB-…]. Check private server configuration and database access; no credentials are printed.');process.exitCode=1;});
