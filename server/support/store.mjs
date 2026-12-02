import {randomUUID} from 'node:crypto';
import {neon} from '@neondatabase/serverless';

export function createPostgresStore(env,queryOverride){
  let query=queryOverride;
  if(!query){
    let url;try{url=new URL(env.SUPPORT_DATABASE_URL);if(!['postgres:','postgresql:'].includes(url.protocol)||!url.hostname.endsWith('.neon.tech')||!url.username||!url.password||url.searchParams.get('sslmode')!=='require')return null;}catch{return null;}
    const sql=neon(env.SUPPORT_DATABASE_URL);
    query=(text,params=[])=>sql.query(text,params,{fetchOptions:{signal:AbortSignal.timeout(5000)}});
  }
  return {
    async healthy(){const rows=await query('SELECT version FROM kb_support_schema WHERE version=1');return rows[0]?.version===1;},
    async claim(config,input){
      const claim=randomUUID();
      const rows=await query(`INSERT INTO kb_support_orders (reference,merchant_scope,mode,idempotency_key,recovery_hash,creation_claim,amount_paise,supporter_name,supporter_message)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (merchant_scope,mode,idempotency_key) DO UPDATE SET idempotency_key=EXCLUDED.idempotency_key RETURNING *`,[input.reference,config.scope,config.mode,input.idempotencyKey,input.recoveryHash,claim,input.amountPaise,input.name,input.message]);
      return {record:rows[0],claimed:rows[0]?.creation_claim===claim};
    },
    async get(config,reference){return (await query('SELECT * FROM kb_support_orders WHERE reference=$1 AND merchant_scope=$2 AND mode=$3',[reference,config.scope,config.mode]))[0]||null;},
    async byRequest(config,key){return (await query('SELECT * FROM kb_support_orders WHERE idempotency_key=$1 AND merchant_scope=$2 AND mode=$3',[key,config.scope,config.mode]))[0]||null;},
    async byOrder(config,order){return (await query('SELECT * FROM kb_support_orders WHERE order_id=$1 AND merchant_scope=$2 AND mode=$3',[order,config.scope,config.mode]))[0]||null;},
    async attach(config,record,order){
      return (await query(`UPDATE kb_support_orders SET order_id=$1,status=CASE WHEN status IN ('creating','creation_unknown') THEN 'created' ELSE status END,updated_at=now() WHERE reference=$2 AND merchant_scope=$3 AND mode=$4 AND (order_id IS NULL OR order_id=$1) RETURNING *`,[order.id,record.reference,config.scope,config.mode]))[0];
    },
    async uncertain(config,reference){await query(`UPDATE kb_support_orders SET status='creation_unknown',updated_at=now() WHERE reference=$1 AND merchant_scope=$2 AND mode=$3 AND order_id IS NULL`,[reference,config.scope,config.mode]);},
    async apply(config,record,state,event){
      const rows=await query('SELECT kb_support_apply($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS record',[config.scope,config.mode,record.reference,record.order_id,state.paymentId,state.status,state.refundPaise,state.capturedAt,event?.id||null,event?.hash||null]);
      return rows[0].record;
    },
    async event(config,id){return (await query('SELECT body_hash,reference FROM kb_support_events WHERE merchant_scope=$1 AND mode=$2 AND event_id=$3',[config.scope,config.mode,id]))[0]||null;},
    async pending(config,limit=25){return query("SELECT * FROM kb_support_orders WHERE merchant_scope=$1 AND mode=$2 AND status IN ('creating','creation_unknown','created','authorized','failed') ORDER BY updated_at ASC LIMIT $3",[config.scope,config.mode,Math.min(100,Math.max(1,limit))]);}
  };
}
