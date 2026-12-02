import {createHmac,randomBytes} from 'node:crypto';
import {SupportError,supportConfig,digest,equalHex,amountInPaise,note,recoveryToken,requireOrigin,readBody,parseBody,validReference,validProviderId} from './config.mjs';
import {razorpayProvider,trustedOrder,inspectPayment} from './provider.mjs';
import {createPostgresStore} from './store.mjs';
import {supportLimiter} from './rate-limit.mjs';

const EVENTS=new Set(['payment.authorized','payment.captured','payment.failed','order.paid','refund.created','refund.processed','refund.failed','payment.refunded']);
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow, noarchive','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...(status===429?{'Retry-After':'60'}:{})}});
export function publicStatus(record){
  const completed=['captured','partially_refunded','refunded'].includes(record.status)&&Boolean(record.payment_id&&record.captured_at);
  return {reference:record.reference,status:record.status,mode:record.mode,...(completed?{receipt:{amountPaise:record.amount_paise,currency:'INR',paymentReference:record.payment_id,reference:record.reference,paidAt:record.captured_at,status:record.status,refundedPaise:record.refunded_paise,supporterName:record.supporter_name||'',mode:record.mode}}:{})};
}
export async function reconcile(config,store,provider,record,event,paymentId){
  if(!record.order_id){
    const order=await provider.recoverOrder(record);
    if(!order)return record;
    trustedOrder(order,record);record=await store.attach(config,record,order);
    if(!record)throw new SupportError(503,'order_storage');
  }
  return store.apply(config,record,await inspectPayment(record,provider,paymentId),event);
}
export function createSupportHandler({environment=process.env,store:givenStore,provider:givenProvider,limiter:givenLimiter,fetchImpl=fetch,log=entry=>console.warn(JSON.stringify(entry))}={}){
  return async request=>{
    const config=supportConfig(environment),action=new URL(request.url).pathname.replace(/\/+$/,'').split('/').at(-1);
    try{
      if(!['config','create-order','verify-payment','status','webhook'].includes(action))return json(404,{error:'route',message:'Payment endpoint not found.'});
      if(request.method!==(action==='config'?'GET':'POST'))return new Response(null,{status:405,headers:{Allow:action==='config'?'GET':'POST','Cache-Control':'no-store','X-Robots-Tag':'noindex'}});
      const store=givenStore??(config.ready?createPostgresStore(environment):null);
      const limiter=givenLimiter??supportLimiter(environment,config,fetchImpl);
      if(action==='config'){
        let enabled=false;if(config.enabled&&store&&limiter)try{enabled=await store.healthy();}catch{}
        return json(200,{enabled,mode:config.mode==='live'?'live':'test',minAmountInr:config.min,maxAmountInr:config.max,message:enabled?(config.mode==='test'?'Test checkout — no real money.':'Voluntary support for independent development.'):'Payments are not available yet. You can still explore the coffee experience.'});
      }
      // Disabling new orders does not turn off signed webhooks or recovery for
      // payments already in flight. Credentials and the ledger stay required.
      if(action!=='webhook')requireOrigin(request,environment,config);
      if(!config.ready||!store||action!=='webhook'&&!limiter)throw new SupportError(503,'unavailable','Payments are not available yet. Please visit again later.');
      const provider=givenProvider??razorpayProvider(config,fetchImpl);
      if(action==='webhook'){
        const raw=await readBody(request,65536);
        const signature=request.headers.get('x-razorpay-signature');
        let verifiedSignature=false;
        for(const secret of [config.webhookSecret,config.previousWebhookSecret].filter(Boolean))verifiedSignature=equalHex(createHmac('sha256',secret).update(raw).digest('hex'),signature)||verifiedSignature;
        if(!verifiedSignature)throw new SupportError(401,'webhook_signature','Invalid webhook signature.');
        const eventId=request.headers.get('x-razorpay-event-id');
        if(!eventId||!/^[A-Za-z0-9_-]{8,128}$/.test(eventId))throw new SupportError(400,'event_id','Invalid webhook event.');
        const body=parseBody(raw);
        if(!EVENTS.has(body.event))return json(200,{received:true,ignored:true});
        const event={id:eventId,hash:digest(raw)},prior=await store.event(config,eventId);
        if(prior){if(prior.body_hash!==event.hash)throw new SupportError(409,'event_conflict');return json(200,{received:true,duplicate:true});}
        const payment=body.payload?.payment?.entity,orderEntity=body.payload?.order?.entity,refund=body.payload?.refund?.entity;
        let orderId=orderEntity?.id||payment?.order_id;
        if(!orderId&&refund?.payment_id){const actual=await provider.payment(refund.payment_id);orderId=actual.order_id;}
        if(!validProviderId(orderId,'order'))throw new SupportError(400,'event_order','Invalid webhook order.');
        let record=await store.byOrder(config,orderId);
        if(!record){
          const order=await provider.order(orderId),reference=order.notes?.support_reference;
          // Other legitimate merchant activity is outside this feature.
          if(!validReference(reference))return json(200,{received:true,ignored:true});
          record=await store.get(config,reference);
          if(!record)throw new SupportError(503,'recovery_record');
          trustedOrder(order,record);record=await store.attach(config,record,order);
        }
        await reconcile(config,store,provider,record,event);
        return json(200,{received:true});
      }
      await limiter.check(request,action);
      const token=recoveryToken(request),recoveryHash=digest(token);
      const body=parseBody(await readBody(request),action==='create-order'?['amountInr','requestId','supporterName','message']:action==='verify-payment'?['reference','orderId','paymentId','signature']:['reference','requestId']);
      if(action==='create-order'){
        if(!config.enabled)throw new SupportError(503,'disabled','Payments are not available yet. Please visit again later.');
        const amountPaise=amountInPaise(body.amountInr,config);
        if(typeof body.requestId!=='string'||!/^([a-f0-9]{8}-){1}[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(body.requestId))throw new SupportError(400,'request_id','Invalid payment request.');
        const name=note(body.supporterName,60),message=note(body.message,240),reference='KB-'+randomBytes(12).toString('hex');
        const result=await store.claim(config,{reference,idempotencyKey:digest(body.requestId+':'+recoveryHash),recoveryHash,amountPaise,name,message});
        let record=result.record;
        if(!record||record.recovery_hash!==recoveryHash||record.amount_paise!==amountPaise||record.supporter_name!==name||record.supporter_message!==message)throw new SupportError(409,'idempotency_conflict','Recheck the existing payment before changing its amount.');
        if(result.claimed){
          try{const order=trustedOrder(await provider.create(record),record);record=await store.attach(config,record,order);if(!record)throw new SupportError(503,'order_storage');}
          catch{await store.uncertain(config,record.reference);return json(202,{...publicStatus(record),status:'creation_unknown',message:'We are checking whether your order was created. Recheck this payment before trying again.'});}
        }
        if(!record.order_id)return json(202,publicStatus(record));
        if(['captured','partially_refunded','refunded'].includes(record.status))return json(200,publicStatus(record));
        return json(200,{...publicStatus(record),checkout:{keyId:config.key,orderId:record.order_id,amountPaise:record.amount_paise,currency:'INR',mode:config.mode}});
      }
      let record;
      if(action==='status'&&body.reference===undefined&&typeof body.requestId==='string'&&/^[a-f0-9-]{36}$/i.test(body.requestId))record=await store.byRequest(config,digest(body.requestId+':'+recoveryHash));
      else{if(!validReference(body.reference))throw new SupportError(400,'reference','Invalid payment reference.');record=await store.get(config,body.reference);}
      if(!record||!equalHex(record.recovery_hash,recoveryHash)||new Date(record.recovery_expires_at).getTime()<Date.now())throw new SupportError(404,'access','This payment recovery reference is unavailable.');
      if(action==='verify-payment'){
        if(!validProviderId(body.paymentId,'pay')||!validProviderId(body.orderId,'order')||record.order_id!==body.orderId||!equalHex(createHmac('sha256',config.secret).update(record.order_id+'|'+body.paymentId).digest('hex'),body.signature))throw new SupportError(400,'payment_signature','The payment response could not be verified. Recheck its status securely.');
        record=await reconcile(config,store,provider,record,null,body.paymentId);
      }else record=await reconcile(config,store,provider,record);
      return json(200,publicStatus(record));
    }catch(error){
      const safe=error instanceof SupportError?error:new SupportError(503,'payment_store');
      if(safe.status>=500)log({event:'support_unavailable',code:safe.code});
      return json(safe.status,{error:safe.code,message:safe.message});
    }
  };
}
