import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHmac} from 'node:crypto';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {createSupportHandler} from '../server/support/handler.mjs';
import {createPostgresStore} from '../server/support/store.mjs';
import {supportConfig,digest} from '../server/support/config.mjs';
import {supportLimiter} from '../server/support/rate-limit.mjs';
import {razorpayProvider} from '../server/support/provider.mjs';

const db=new PGlite();await db.exec(fs.readFileSync(new URL('../server/support/schema.sql',import.meta.url),'utf8'));
after(()=>db.close());
const origin='https://heyitskunal.vercel.app';
const store=createPostgresStore({},async(sql,params)=>(await db.query(sql,params)).rows);
const token=()=>randomBytes(32).toString('base64url');
function fixture(overrides={}){
  const environment={SUPPORT_PAYMENTS_ENABLED:'true',SUPPORT_PAYMENT_MODE:'test',SUPPORT_ALLOWED_ORIGIN:origin,RAZORPAY_KEY_ID:'rzp_test_'+randomBytes(10).toString('hex'),RAZORPAY_KEY_SECRET:'fixture-only-key-secret-0123456789',RAZORPAY_WEBHOOK_SECRET:'fixture-only-webhook-secret-0123456789',SUPPORT_DATABASE_URL:'postgresql://fixture:fixture@fixture.neon.tech/fixture?sslmode=require',...overrides};
  const orders=new Map(),payments=new Map(),logs=[];let creates=0;
  const provider={
    async create(record){creates++;const order={id:'order_'+randomBytes(9).toString('hex'),amount:record.amount_paise,currency:'INR',receipt:record.reference,notes:{support_reference:record.reference,support_mode:record.mode},status:'created',amount_paid:0,amount_due:record.amount_paise,created_at:Math.floor(Date.now()/1000),partial_payment:false};orders.set(order.id,order);return structuredClone(order);},
    async order(id){return structuredClone(orders.get(id));},
    async payment(id){return structuredClone(payments.get(id));},
    async payments(id){return {items:[...payments.values()].filter(p=>p.order_id===id).map(p=>structuredClone(p))};},
    async recoverOrder(record){return [...orders.values()].find(o=>o.receipt===record.reference)||null;}
  };
  const handler=createSupportHandler({environment,store,provider,limiter:{async check(){}},log:e=>logs.push(e)});
  const call=(action,body={},options={})=>handler(new Request(origin+'/api/support/'+action+'/',{method:options.method||(action==='config'?'GET':'POST'),headers:{Origin:options.origin||origin,'Content-Type':options.contentType||'application/json','Sec-Fetch-Site':'same-origin',Authorization:'Bearer '+(options.token||f.token),...(options.headers||{})},body:action==='config'||options.method==='GET'?undefined:options.raw??JSON.stringify(body)}));
  const f={environment,provider,orders,payments,handler,call,token:token(),requestId:randomUUID(),logs,get creates(){return creates;},async create(amount=199){const response=await call('create-order',{amountInr:amount,requestId:f.requestId});assert.equal(response.status,200);return response.json();},capture(orderId,status='captured',changes={}){const order=orders.get(orderId),payment={id:'pay_'+randomBytes(9).toString('hex'),order_id:orderId,amount:order.amount,currency:'INR',status,captured:['captured','refunded'].includes(status),amount_refunded:0,created_at:Math.floor(Date.now()/1000),international:false,...changes};payments.set(payment.id,payment);order.status=payment.captured?'paid':'attempted';order.amount_paid=payment.captured?order.amount:0;order.amount_due=payment.captured?0:order.amount;return payment;},signature(orderId,paymentId){return createHmac('sha256',environment.RAZORPAY_KEY_SECRET).update(orderId+'|'+paymentId).digest('hex');},async webhook(event,orderId,eventId=randomUUID(),options={}){const raw=options.raw||JSON.stringify({event,payload:{order:{entity:{id:orderId}}}});return call('webhook',{}, {raw,origin:'https://provider.example',headers:{'X-Razorpay-Event-Id':eventId,'X-Razorpay-Signature':options.signature||createHmac('sha256',environment.RAZORPAY_WEBHOOK_SECRET).update(raw).digest('hex')}});}};
  return f;
}

test('missing, disabled, mismatched and unapproved live configuration fail closed',async()=>{
  for(const change of [{SUPPORT_PAYMENTS_ENABLED:'false'},{RAZORPAY_KEY_SECRET:''},{SUPPORT_PAYMENT_MODE:'live'},{SUPPORT_PAYMENT_MODE:'bad'},{SUPPORT_ALLOWED_ORIGIN:'http://unsafe.example'},{SUPPORT_MAX_AMOUNT_INR:'0'},{RAZORPAY_WEBHOOK_SECRET:'short'}]){
    const f=fixture(change),config=await(await f.call('config')).json();assert.equal(config.enabled,false);assert.equal(f.creates,0);assert.equal((await f.call('create-order',{amountInr:199,requestId:f.requestId})).status,change.SUPPORT_ALLOWED_ORIGIN?403:503);
  }
  const bare=createSupportHandler({environment:{}});assert.equal((await(await bare(new Request(origin+'/api/support/config/'))).json()).enabled,false);
  const approved=fixture({VERCEL_ENV:'production',SUPPORT_PAYMENT_MODE:'live',RAZORPAY_KEY_ID:'rzp_live_123456789012',SUPPORT_LIVE_APPROVED:'true',SUPPORT_TEST_VERIFIED:'true',SUPPORT_POLICIES_APPROVED:'true'});assert.equal(supportConfig(approved.environment).enabled,true);
  assert.equal(supportConfig({...approved.environment,VERCEL_ENV:'preview'}).enabled,false);
  assert.equal(supportConfig(fixture({VERCEL_ENV:'production'}).environment).enabled,false,'production never offers sandbox checkout');
});

test('all presets and custom whole-rupee values become trusted integer INR paise',async()=>{
  for(const amount of [10,99,199,499,1537,100000]){const f=fixture(),result=await f.create(amount);assert.equal(result.checkout.amountPaise,amount*100);assert.equal(result.checkout.currency,'INR');assert.equal(f.creates,1);assert.ok(!JSON.stringify(result).includes(f.environment.RAZORPAY_KEY_SECRET));}
  for(const amount of [-99,0,9,10.5,100001,Number.MAX_SAFE_INTEGER,'199',null,{},true]){const f=fixture();assert.equal((await f.call('create-order',{amountInr:amount,requestId:f.requestId})).status,400);assert.equal(f.creates,0);}
});

test('strict bodies, origin, method, media type and size checks prevent API misuse',async()=>{
  const f=fixture();
  assert.equal((await f.call('create-order',{}, {origin:'https://evil.example'})).status,403);
  assert.equal((await f.call('create-order',{}, {method:'GET'})).status,405);
  assert.equal((await f.call('create-order',{}, {contentType:'text/plain'})).status,415);
  assert.equal((await f.call('create-order',{}, {raw:'x'.repeat(5000)})).status,413);
  assert.equal((await f.call('create-order',{}, {raw:'{broken'})).status,400);
  assert.equal((await f.call('create-order',{amountInr:199,currency:'USD',requestId:f.requestId})).status,400);
  assert.equal((await f.call('create-order',{amountInr:199,requestId:f.requestId},{token:'short'})).status,401);
  assert.equal((await f.call('create-order',{}, {headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);assert.equal(f.creates,0);
});

test('actual PostgreSQL uniqueness makes concurrent create requests issue only one provider POST',async()=>{
  const f=fixture();const original=f.provider.create;f.provider.create=async r=>{await new Promise(resolve=>setTimeout(resolve,25));return original(r);};
  const responses=await Promise.all(Array.from({length:12},()=>f.call('create-order',{amountInr:199,requestId:f.requestId})));
  const results=await Promise.all(responses.map(r=>r.json()));assert.equal(f.creates,1);assert.equal(new Set(results.map(r=>r.reference)).size,1);
  const again=await f.create();assert.ok(again.checkout.orderId);assert.equal(f.creates,1);
  assert.equal((await f.call('create-order',{amountInr:499,requestId:f.requestId})).status,409);assert.equal(f.creates,1);
});

test('ambiguous provider creation never retries POST; request token and webhook recover the order',async()=>{
  const f=fixture(),original=f.provider.create;f.provider.create=async r=>{await original(r);throw Error('lost response');};
  const first=await f.call('create-order',{amountInr:199,requestId:f.requestId});assert.equal(first.status,202);const result=await first.json();assert.equal(result.status,'creation_unknown');
  await f.call('create-order',{amountInr:199,requestId:f.requestId});assert.equal(f.creates,1);
  const recovered=await(await f.call('status',{requestId:f.requestId})).json();assert.equal(recovered.reference,result.reference);assert.equal(recovered.status,'created');
  const order=[...f.orders.values()][0],payment=f.capture(order.id);assert.equal((await f.webhook('payment.captured',order.id)).status,200);
  const status=await(await f.call('status',{reference:result.reference})).json();assert.equal(status.receipt.paymentReference,payment.id);assert.equal(f.creates,1);
});

test('forged signatures and wrong order IDs cannot produce a receipt',async()=>{
  const f=fixture(),result=await f.create(),payment=f.capture(result.checkout.orderId);
  const body={reference:result.reference,orderId:result.checkout.orderId,paymentId:payment.id,signature:'0'.repeat(64)};
  assert.equal((await f.call('verify-payment',body)).status,400);
  assert.equal((await f.call('verify-payment',{...body,orderId:'order_someother123',signature:f.signature(body.orderId,payment.id)})).status,400);
  const record=await store.get(supportConfig(f.environment),result.reference);assert.equal(record.payment_id,null);assert.equal(record.status,'created');
});

test('valid callback requires provider capture, exact amount, currency and payment-order relationship',async()=>{
  for(const changes of [{amount:19901},{currency:'USD'},{order_id:'order_wrong12345'}]){
    const f=fixture(),result=await f.create(),payment=f.capture(result.checkout.orderId,'captured',changes);
    const response=await f.call('verify-payment',{reference:result.reference,orderId:result.checkout.orderId,paymentId:payment.id,signature:f.signature(result.checkout.orderId,payment.id)});
    assert.equal(response.status,409);assert.equal((await response.json()).receipt,undefined);
  }
  const f=fixture(),result=await f.create(),payment=f.capture(result.checkout.orderId,'authorized');
  const body={reference:result.reference,orderId:result.checkout.orderId,paymentId:payment.id,signature:f.signature(result.checkout.orderId,payment.id)};
  const pending=await(await f.call('verify-payment',body)).json();assert.equal(pending.status,'authorized');assert.equal(pending.receipt,undefined);
  payment.status='captured';payment.captured=true;const order=f.orders.get(payment.order_id);order.status='paid';order.amount_paid=19900;order.amount_due=0;
  const verified=await(await f.call('verify-payment',body)).json();assert.equal(verified.receipt.amountPaise,19900);assert.equal(verified.receipt.currency,'INR');assert.equal(verified.receipt.paymentReference,payment.id);assert.equal(verified.receipt.mode,'test');
});

test('raw-body HMAC verification runs before JSON parsing and rejects altered payloads',async()=>{
  const f=fixture(),result=await f.create();
  const invalid=await f.webhook('payment.captured',result.checkout.orderId,randomUUID(),{signature:'f'.repeat(64),raw:'not JSON'});assert.equal(invalid.status,401);
  const raw='{ "event": "order.paid", "payload": {"order":{"entity":{"id":"'+result.checkout.orderId+'"}}}}';
  f.capture(result.checkout.orderId);assert.equal((await f.webhook('order.paid',result.checkout.orderId,randomUUID(),{raw})).status,200);
  assert.equal((await f.webhook('order.paid',result.checkout.orderId,randomUUID(),{raw:raw+' ',signature:createHmac('sha256',f.environment.RAZORPAY_WEBHOOK_SECRET).update(raw).digest('hex')})).status,401);
});

test('duplicate and out-of-order webhooks cannot downgrade captured payments',async()=>{
  const f=fixture(),result=await f.create(),payment=f.capture(result.checkout.orderId),id=randomUUID();
  const duplicate=await Promise.all([f.webhook('payment.captured',payment.order_id,id),f.webhook('payment.captured',payment.order_id,id)]);duplicate.forEach(r=>assert.equal(r.status,200));
  assert.equal((await f.webhook('payment.captured',payment.order_id,id)).status,200);
  const changed=await f.webhook('payment.failed',payment.order_id,id);assert.equal(changed.status,409);
  payment.status='failed';payment.captured=false;const order=f.orders.get(payment.order_id);order.status='attempted';order.amount_paid=0;order.amount_due=19900;
  assert.equal((await f.webhook('payment.failed',payment.order_id)).status,200);
  const record=await store.get(supportConfig(f.environment),result.reference);assert.equal(record.status,'captured');assert.equal(record.payment_id,payment.id);
});

test('refund reconciliation is verified from the provider and remains monotonic',async()=>{
  const f=fixture(),result=await f.create(),payment=f.capture(result.checkout.orderId);await f.webhook('payment.captured',payment.order_id);
  payment.amount_refunded=9900;assert.equal((await f.webhook('refund.processed',payment.order_id)).status,200);
  let record=await store.get(supportConfig(f.environment),result.reference);assert.equal(record.status,'partially_refunded');assert.equal(record.refunded_paise,9900);
  payment.amount_refunded=19900;payment.status='refunded';await f.webhook('payment.refunded',payment.order_id);
  payment.amount_refunded=0;payment.status='captured';await f.webhook('payment.captured',payment.order_id);
  record=await store.get(supportConfig(f.environment),result.reference);assert.equal(record.status,'refunded');assert.equal(record.refunded_paise,19900);
});

test('closed websites still receive durable signed capture reconciliation',async()=>{
  const f=fixture(),result=await f.create(),payment=f.capture(result.checkout.orderId);
  f.environment.SUPPORT_PAYMENTS_ENABLED='false';assert.equal((await f.webhook('order.paid',payment.order_id)).status,200);
  assert.equal((await f.call('create-order',{amountInr:199,requestId:randomUUID()})).status,503);
  const recovered=await(await f.call('status',{reference:result.reference})).json();assert.equal(recovered.receipt.paymentReference,payment.id);assert.equal(recovered.receipt.status,'captured');
});

test('scoped recovery prevents arbitrary access and expires while ledger records remain',async()=>{
  const f=fixture(),result=await f.create();
  assert.equal((await f.call('status',{reference:result.reference},{token:token()})).status,404);
  assert.equal((await f.call('status',{requestId:f.requestId},{token:token()})).status,404);
  await db.query("UPDATE kb_support_orders SET recovery_expires_at=now()-interval '1 day' WHERE reference=$1",[result.reference]);
  assert.equal((await f.call('status',{reference:result.reference})).status,404);assert.ok(await store.get(supportConfig(f.environment),result.reference));
});

test('durable commit failures never return success and retries can reconcile later',async()=>{
  const f=fixture(),result=await f.create();f.capture(result.checkout.orderId);
  const broken=createSupportHandler({environment:f.environment,store:{...store,apply(){throw Error('fixture connection secret must not leak');}},provider:f.provider,limiter:{async check(){}},log:e=>f.logs.push(e)});
  const request=new Request(origin+'/api/support/status/',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Authorization:'Bearer '+f.token},body:JSON.stringify({reference:result.reference})});
  const response=await broken(request);assert.equal(response.status,503);assert.doesNotMatch(await response.text(),/fixture connection secret/);assert.equal(JSON.stringify(f.logs).includes('secret'),false);
  const recovered=await(await f.call('status',{reference:result.reference})).json();assert.equal(recovered.receipt.status,'captured');
});

test('database uniqueness prevents one captured payment being attached to two orders atomically',async()=>{
  const f=fixture(),first=await f.create();f.requestId=randomUUID();const second=await f.create();
  const config=supportConfig(f.environment),a=await store.get(config,first.reference),b=await store.get(config,second.reference);
  const state={status:'captured',paymentId:'pay_unique123456',refundPaise:0,capturedAt:new Date().toISOString()};await store.apply(config,a,state);
  await assert.rejects(store.apply(config,b,state));const unchanged=await store.get(config,b.reference);assert.equal(unchanged.status,'created');assert.equal(unchanged.payment_id,null);
});

test('sanitized optional names and messages remain data; no provider or secret data leaks',async()=>{
  const f=fixture(),response=await f.call('create-order',{amountInr:199,requestId:f.requestId,supporterName:'<b>Visitor</b>\n',message:"'; DROP TABLE payments; --"});assert.equal(response.status,200);
  const result=await response.json(),record=await store.get(supportConfig(f.environment),result.reference);assert.equal(record.supporter_name,'bVisitor/b');assert.equal(record.supporter_message,"'; DROP TABLE payments; --");
  assert.equal(response.headers.get('cache-control'),'no-store');assert.match(response.headers.get('x-robots-tag'),/noindex/);
  const config=await(await f.call('config')).text();assert.doesNotMatch(config,/rzp_test_|KEY_SECRET|WEBHOOK_SECRET|DATABASE_URL/);
});

test('payment rate limiter uses a separate atomic Redis namespace and fails closed',async()=>{
  const f=fixture({UPSTASH_REDIS_REST_URL:'https://fixture.upstash.io',UPSTASH_REDIS_REST_TOKEN:'fixture-only-token',RATE_LIMIT_SECRET:'fixture-only-ip-hash-secret-012345',VERCEL:'1'}),config=supportConfig(f.environment),commands=[];
  let answer=1;
  const limiter=supportLimiter(f.environment,config,async(_url,init)=>{commands.push(JSON.parse(init.body));return new Response(JSON.stringify({result:answer}));});
  const request=new Request(origin+'/api/support/create-order/',{headers:{'x-forwarded-for':'203.0.113.7'}});
  await limiter.check(request,'create-order');assert.equal(commands[0][0],'EVAL');assert.ok(commands[0][3].startsWith('kbsupport:test:'));assert.ok(!JSON.stringify(commands).includes('203.0.113.7'));
  answer=0;await assert.rejects(limiter.check(request,'create-order'),e=>e.status===429);
  const failed=supportLimiter(f.environment,config,async()=>{throw Error('offline');});await assert.rejects(failed.check(request,'status'),e=>e.status===503);
  assert.equal(supportLimiter({},config),null);
});

test('provider transport uses only official HTTPS API, bounded timeouts and trusted paise',async()=>{
  const f=fixture(),config=supportConfig(f.environment),calls=[];
  const provider=razorpayProvider(config,async(url,init)=>{calls.push({url,init});return new Response(JSON.stringify({id:'order_fixture123'}));});
  await provider.create({reference:'KB-'+'1'.repeat(24),amount_paise:9900});const {url,init}=calls[0];assert.equal(url,'https://api.razorpay.com/v1/orders');assert.equal(init.redirect,'error');assert.equal(JSON.parse(init.body).currency,'INR');assert.equal(JSON.parse(init.body).amount,9900);assert.ok(init.signal);
});

test('stable merchant scope and previous webhook secret recover in-flight payments across key rotation',async()=>{
  const f=fixture({SUPPORT_MERCHANT_SCOPE:'fixture-merchant-scope'}),result=await f.create(),payment=f.capture(result.checkout.orderId);
  const next={...f.environment,RAZORPAY_KEY_ID:'rzp_test_next123456789',RAZORPAY_KEY_SECRET:'fixture-next-api-secret-0123456789',RAZORPAY_WEBHOOK_SECRET:'fixture-next-webhook-secret-0123456789',RAZORPAY_WEBHOOK_SECRET_PREVIOUS:f.environment.RAZORPAY_WEBHOOK_SECRET};
  assert.equal(supportConfig(next).scope,supportConfig(f.environment).scope);
  const handler=createSupportHandler({environment:next,store,provider:f.provider,limiter:{async check(){}},log:()=>{}}),raw=JSON.stringify({event:'payment.captured',payload:{order:{entity:{id:payment.order_id}}}});
  const response=await handler(new Request(origin+'/api/support/webhook/',{method:'POST',headers:{'Content-Type':'application/json','X-Razorpay-Event-Id':randomUUID(),'X-Razorpay-Signature':createHmac('sha256',f.environment.RAZORPAY_WEBHOOK_SECRET).update(raw).digest('hex')},body:raw}));
  assert.equal(response.status,200);assert.equal((await store.get(supportConfig(next),result.reference)).status,'captured');
});

test('tampered trusted order fields and inconsistent capture status never produce success',async()=>{
  for(const changes of [{currency:'USD'},{amount:19800},{id:'order_mismatch1234'},{amount_paid:19800},{amount_due:100}]){
    const f=fixture(),result=await f.create(),payment=f.capture(result.checkout.orderId);Object.assign(f.orders.get(result.checkout.orderId),changes);
    const response=await f.call('verify-payment',{reference:result.reference,orderId:result.checkout.orderId,paymentId:payment.id,signature:f.signature(result.checkout.orderId,payment.id)});assert.equal(response.status,409);assert.equal((await response.json()).receipt,undefined);
  }
  const f=fixture(),result=await f.create(),payment=f.capture(result.checkout.orderId,'captured',{captured:false});
  const response=await f.call('verify-payment',{reference:result.reference,orderId:result.checkout.orderId,paymentId:payment.id,signature:f.signature(result.checkout.orderId,payment.id)});assert.equal((await response.json()).receipt,undefined);
});

test('a fresh serverless handler reads the same durable ledger and rate-store failure cannot create an order',async()=>{
  const f=fixture(),result=await f.create(),payment=f.capture(result.checkout.orderId);await f.webhook('payment.captured',payment.order_id);
  const fresh=createPostgresStore({},async(sql,params)=>(await db.query(sql,params)).rows);assert.equal((await fresh.get(supportConfig(f.environment),result.reference)).payment_id,payment.id);
  const blocked=createSupportHandler({environment:f.environment,store,provider:f.provider,limiter:{async check(){throw Error('offline');}},log:()=>{}});
  const response=await blocked(new Request(origin+'/api/support/create-order/',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Authorization:'Bearer '+f.token},body:JSON.stringify({amountInr:99,requestId:randomUUID()})}));assert.equal(response.status,503);assert.equal(f.creates,1);
});
