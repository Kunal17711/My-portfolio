import {createHmac} from 'node:crypto';
import {isIP} from 'node:net';
import {SupportError} from './config.mjs';

const SCRIPT=`local v=tonumber(redis.call('GET',KEYS[1]) or '0');local g=tonumber(redis.call('GET',KEYS[2]) or '0');if v>=tonumber(ARGV[1]) or g>=tonumber(ARGV[2]) then return 0 end;for i=1,2 do local n=redis.call('INCR',KEYS[i]);if n==1 then redis.call('EXPIRE',KEYS[i],ARGV[3]) end end;return 1`;
export function supportLimiter(env,config,fetchImpl=fetch){
  const url=env.UPSTASH_REDIS_REST_URL,token=env.UPSTASH_REDIS_REST_TOKEN,secret=env.RATE_LIMIT_SECRET;
  if(!/^https:\/\/[a-z0-9-]+\.upstash\.io\/?$/i.test(url||'')||!token||!secret||secret.length<24)return null;
  return {async check(request,action){
    const ip=env.VERCEL==='1'?request.headers.get('x-forwarded-for'):env.SUPPORT_LOCAL_DEV==='true'?request.headers.get('x-kb-local-ip'):null;
    if(!ip||!isIP(ip.trim()))throw new SupportError(503,'identity');
    const visitor=createHmac('sha256',secret).update(ip.trim()).digest('hex').slice(0,32);
    const limits=action==='create-order'?[6,40,600]:action==='verify-payment'?[12,120,300]:[40,400,60];
    const prefix=`kbsupport:${config.mode}:${config.scope}:${action}`;
    let response;try{response=await fetchImpl(url,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(['EVAL',SCRIPT,'2',`${prefix}:v:${visitor}`,`${prefix}:global`,...limits.map(String)]),signal:AbortSignal.timeout(4000)});}catch{throw new SupportError(503,'rate_store');}
    if(!response.ok)throw new SupportError(503,'rate_store');
    const result=await response.json();if(result.error||![0,1].includes(result.result))throw new SupportError(503,'rate_store');
    if(result.result!==1)throw new SupportError(429,'rate_limit','Please wait a minute before trying again.');
  }};
}
