import {SupportError,validProviderId} from './config.mjs';

export function razorpayProvider(config,fetchImpl=fetch){
  async function api(path,body){
    let response;
    try{response=await fetchImpl('https://api.razorpay.com/v1/'+path,{method:body?'POST':'GET',headers:{Authorization:'Basic '+Buffer.from(config.key+':'+config.secret).toString('base64'),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(9000),redirect:'error'});}catch{throw new SupportError(503,'provider_connection');}
    if(!response.ok)throw new SupportError(503,'provider_response');
    try{return await response.json();}catch{throw new SupportError(503,'provider_response');}
  }
  return {
    create:record=>api('orders',{amount:record.amount_paise,currency:'INR',receipt:record.reference,partial_payment:false,notes:{support_reference:record.reference,support_mode:config.mode}}),
    order:id=>{if(!validProviderId(id,'order'))throw new SupportError(400,'order');return api('orders/'+id);},
    payment:id=>{if(!validProviderId(id,'pay'))throw new SupportError(400,'payment');return api('payments/'+id);},
    payments:id=>api('orders/'+id+'/payments'),
    async recoverOrder(record){
      // Never repeat an ambiguous POST. Scan a bounded provider window using
      // the unique receipt reference; a later webhook can also recover it.
      const from=Math.max(0,Math.floor(new Date(record.created_at).getTime()/1000)-60);
      for(let skip=0;skip<300;skip+=100){
        const result=await api(`orders?from=${from}&count=100&skip=${skip}`);
        if(!Array.isArray(result.items))throw new SupportError(503,'provider_response');
        const found=result.items.find(order=>order.receipt===record.reference);
        if(found)return found;if(result.items.length<100)break;
      }
      return null;
    }
  };
}
export function trustedOrder(order,record){
  if(!order||!validProviderId(order.id,'order')||record.order_id&&order.id!==record.order_id||order.amount!==record.amount_paise||order.currency!=='INR'||order.receipt!==record.reference||order.notes?.support_reference!==record.reference||order.notes?.support_mode!==record.mode||order.partial_payment===true)throw new SupportError(409,'order_mismatch','Payment details could not be confirmed. Please contact support with your reference.');
  return order;
}
export async function inspectPayment(record,provider,paymentId){
  const order=trustedOrder(await provider.order(record.order_id),record);
  const payments=paymentId?[await provider.payment(paymentId)]:(await provider.payments(order.id)).items;
  if(!Array.isArray(payments)||payments.length>100)throw new SupportError(503,'provider_response');
  for(const payment of payments){
    if(!validProviderId(payment?.id,'pay')||payment.order_id!==order.id||payment.amount!==record.amount_paise||payment.currency!=='INR')throw new SupportError(409,'payment_mismatch','Payment details could not be confirmed. Please contact support with your reference.');
  }
  const captured=payments.find(p=>p.captured===true&&['captured','refunded'].includes(p.status));
  if(captured){
    if(order.status!=='paid'||order.amount_paid!==record.amount_paise||order.amount_due!==0)throw new SupportError(409,'capture_mismatch');
    const refund=captured.amount_refunded||0;
    if(!Number.isSafeInteger(refund)||refund<0||refund>record.amount_paise)throw new SupportError(409,'refund_mismatch');
    return {status:refund===record.amount_paise?'refunded':refund>0?'partially_refunded':'captured',paymentId:captured.id,refundPaise:refund,capturedAt:new Date((captured.created_at||order.created_at)*1000).toISOString()};
  }
  const authorized=payments.find(p=>p.status==='authorized');
  return {status:authorized?'authorized':payments.length&&payments.every(p=>p.status==='failed')?'failed':'created',paymentId:null,refundPaise:0,capturedAt:null};
}
