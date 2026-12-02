import {createHash,timingSafeEqual} from 'node:crypto';

export class SupportError extends Error{
  constructor(status,code,message='Payment confirmation is temporarily unavailable. Please recheck shortly.'){
    super(message);this.status=status;this.code=code;
  }
}
export const digest=value=>createHash('sha256').update(value).digest('hex');
export function equalHex(expected,actual){
  return typeof actual==='string'&&/^[a-f0-9]{64}$/i.test(actual)&&timingSafeEqual(Buffer.from(expected,'hex'),Buffer.from(actual,'hex'));
}
export function supportConfig(env){
  const mode=env.SUPPORT_PAYMENT_MODE||'test';
  const min=Number(env.SUPPORT_MIN_AMOUNT_INR||10),max=Number(env.SUPPORT_MAX_AMOUNT_INR||100000);
  const validLimits=Number.isSafeInteger(min)&&Number.isSafeInteger(max)&&min>=10&&max>=min&&max<=1000000;
  const key=env.RAZORPAY_KEY_ID||'',secret=env.RAZORPAY_KEY_SECRET||'',webhookSecret=env.RAZORPAY_WEBHOOK_SECRET||'';
  const previousWebhookSecret=env.RAZORPAY_WEBHOOK_SECRET_PREVIOUS||'';
  const merchantScope=env.SUPPORT_MERCHANT_SCOPE||key;
  const scopeValid=!env.SUPPORT_MERCHANT_SCOPE||/^[a-zA-Z0-9_-]{8,64}$/.test(merchantScope);
  let origin='';try{const u=new URL(env.SUPPORT_ALLOWED_ORIGIN||'https://heyitskunal.vercel.app');if(u.origin===u.href.replace(/\/$/,'')&&u.protocol==='https:')origin=u.origin;}catch{}
  const keyMatches=new RegExp(`^rzp_${mode}_[A-Za-z0-9]{8,64}$`).test(key);
  const configured=['test','live'].includes(mode)&&validLimits&&scopeValid&&(!previousWebhookSecret||previousWebhookSecret.length>=24)&&origin&&keyMatches&&secret.length>=16&&webhookSecret.length>=24&&secret!==webhookSecret&&env.SUPPORT_DATABASE_URL;
  const liveApproved=mode!=='live'||env.VERCEL_ENV==='production'&&[env.SUPPORT_LIVE_APPROVED,env.SUPPORT_TEST_VERIFIED,env.SUPPORT_POLICIES_APPROVED].every(v=>v==='true');
  const ready=Boolean(configured&&liveApproved);
  const publicSandbox=env.VERCEL_ENV==='production'&&mode==='test';
  return {mode,min:validLimits?min:10,max:validLimits?max:100000,origin,key,secret,webhookSecret,previousWebhookSecret,scope:digest(merchantScope).slice(0,32),ready,enabled:ready&&!publicSandbox&&env.SUPPORT_PAYMENTS_ENABLED==='true'};
}
export function amountInPaise(value,config){
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value<config.min||value>config.max||!Number.isSafeInteger(value*100))throw new SupportError(400,'amount',`Choose a whole rupee amount between ₹${config.min} and ₹${config.max}.`);
  return value*100;
}
export function note(value,max){
  if(value===undefined)return '';
  if(typeof value!=='string'||value.length>max*2)throw new SupportError(400,'details','Please shorten the optional supporter details.');
  const clean=value.normalize('NFKC').replace(/[\u0000-\u001f\u007f<>]/g,'').trim();
  if(clean.length>max)throw new SupportError(400,'details','Please shorten the optional supporter details.');
  return clean;
}
export const validReference=value=>typeof value==='string'&&/^KB-[a-f0-9]{24}$/.test(value);
export const validProviderId=(value,prefix)=>typeof value==='string'&&new RegExp(`^${prefix}_[A-Za-z0-9]{6,40}$`).test(value);
export function recoveryToken(request){
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  if(!token)throw new SupportError(401,'access','This payment recovery link is unavailable.');
  return token;
}
export function requireOrigin(request,env,config){
  const value=request.headers.get('origin'),url=new URL(request.url);
  const local=env.SUPPORT_LOCAL_DEV==='true'&&env.VERCEL!=='1'&&/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(url.origin)&&value===url.origin;
  const site=request.headers.get('sec-fetch-site');
  if((!local&&value!==config.origin)||(site&&site!=='same-origin'&&site!=='none'))throw new SupportError(403,'origin','Open support from the Kunal Builds website.');
}
export async function readBody(request,max=4096){
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||''))throw new SupportError(415,'content_type','Send a JSON payment request.');
  const length=request.headers.get('content-length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>max))throw new SupportError(413,'body_size','The payment request is too large.');
  const reader=request.body?.getReader();if(!reader)throw new SupportError(400,'body','Invalid payment request.');
  const parts=[];let size=0;try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){void reader.cancel().catch(()=>{});throw new SupportError(413,'body_size','The payment request is too large.');}parts.push(value);}}finally{reader.releaseLock();}
  return Buffer.concat(parts,size);
}
export function parseBody(raw,keys){
  let body;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));}catch{throw new SupportError(400,'body','Invalid payment request.');}
  if(!body||Array.isArray(body)||typeof body!=='object'||keys&&Object.keys(body).some(k=>!keys.includes(k)))throw new SupportError(400,'body','Invalid payment request.');
  return body;
}
