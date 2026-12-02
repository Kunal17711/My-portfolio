let sdkPromise;
const STORAGE_KEY='kb.support.pending.v1';
const cash=paise=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:paise%100?2:0}).format(paise/100);
const validRef=value=>/^KB-[a-f0-9]{24}$/.test(value||'');
function checkoutSdk(){
    if(typeof window.Razorpay==='function')return Promise.resolve();
    if(sdkPromise)return sdkPromise;
    sdkPromise=new Promise((resolve,reject)=>{
        const script=document.createElement('script');script.src='https://checkout.razorpay.com/v1/checkout.js';script.async=true;script.referrerPolicy='no-referrer';
        const timer=setTimeout(()=>{script.remove();sdkPromise=undefined;reject(new Error('Checkout could not load. Please try again.'));},15000);
        script.onload=()=>{clearTimeout(timer);if(typeof window.Razorpay==='function')resolve();else{sdkPromise=undefined;reject(new Error('Checkout is temporarily unavailable.'));}};
        script.onerror=()=>{clearTimeout(timer);script.remove();sdkPromise=undefined;reject(new Error('Checkout could not load. Please try again.'));};document.head.append(script);
    });return sdkPromise;
}
function newToken(){return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');}
export function createSupportPage(root,{onBack}={}){
    const $=selector=>root.querySelector(selector),pay=$('#pay'),custom=$('#customAmount'),status=$('#supportStatus'),receipt=$('#receiptDialog'),recheck=$('#recheckPayment'),policy=$('#policyDialog');
    const buttons=[...root.querySelectorAll('.amount')],events=new AbortController();
    let amount=199,config,attempt,verifiedReceipt,active=false,disposed=false,busy=false,clockTimer,pollTimer,polls=0,checkout,callbackSeen=false;
    const on=(node,type,fn)=>node.addEventListener(type,fn,{signal:events.signal});
    const save=()=>{try{if(attempt)localStorage.setItem(STORAGE_KEY,JSON.stringify({...attempt,savedAt:Date.now()}));else localStorage.removeItem(STORAGE_KEY);}catch{}};
    const restore=()=>{attempt=undefined;try{const item=JSON.parse(localStorage.getItem(STORAGE_KEY));if(item&&item.mode===config.mode&&/^[A-Za-z0-9_-]{43}$/.test(item.token)&&/^[a-f0-9-]{36}$/i.test(item.requestId||'')&&Number.isSafeInteger(item.amount)&&item.amount>=10&&item.amount<=1000000&&Number.isFinite(item.savedAt)&&Date.now()-item.savedAt>=0&&Date.now()-item.savedAt<7*86400000&&(!item.reference||validRef(item.reference)))attempt=item;else localStorage.removeItem(STORAGE_KEY);}catch{}};
    function state(value,message){
        root.dataset.paymentState=value;busy=['creating','checkout','verifying'].includes(value);
        status.textContent=message;pay.textContent=busy?(value==='creating'?'CREATING ORDER…':value==='checkout'?'CHECKOUT OPENED…':'VERIFYING PAYMENT…'):'PAY WITH RAZORPAY →';
        pay.disabled=!config?.enabled||busy||value==='pending';pay.setAttribute('aria-busy',String(busy));
        for(const button of buttons)button.disabled=busy||Boolean(attempt);custom.disabled=busy||Boolean(attempt);
        recheck.hidden=!attempt;recheck.disabled=busy;
    }
    function notice(){return config?.mode==='test'?'Test checkout — no real money.':'Voluntary support for independent development.';}
    async function api(action,body){
        const response=await fetch('/api/support/'+action+'/',{method:action==='config'?'GET':'POST',credentials:'same-origin',cache:'no-store',headers:body?{'Content-Type':'application/json',Authorization:'Bearer '+attempt.token}:undefined,body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000)});
        let result;try{result=await response.json();}catch{throw new Error('Payment confirmation is temporarily unavailable. Please recheck shortly.');}
        if(!response.ok){const error=new Error(typeof result.message==='string'?result.message:'Payment confirmation is temporarily unavailable. Please recheck shortly.');error.code=result.error;throw error;}
        return result;
    }
    function showReceipt(result){
        const value=result.receipt;
        if(!value||!Number.isSafeInteger(value.amountPaise)||value.amountPaise<1000||value.currency!=='INR'||!validRef(value.reference)||!/^pay_[A-Za-z0-9]{6,40}$/.test(value.paymentReference||'')||!['captured','partially_refunded','refunded'].includes(value.status)||!Number.isFinite(new Date(value.paidAt).getTime())||value.mode!==config.mode)throw new Error('The receipt could not be confirmed. Recheck your payment.');
        verifiedReceipt=value;
        $('#receiptAmount').textContent=cash(value.amountPaise);
        $('.receipt-status').textContent=value.mode==='test'?'TEST — CAPTURED':value.status==='refunded'?'REFUNDED':value.status==='partially_refunded'?'PARTIALLY REFUNDED':'VERIFIED & CAPTURED';
        $('#receiptReference').textContent=value.reference+' · '+value.paymentReference;
        $('#receiptDate').dateTime=new Date(value.paidAt).toISOString();$('#receiptDate').textContent=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(value.paidAt))+' IST';
        $('#receiptSupporter').hidden=!value.supporterName;$('#receiptSupporter').textContent=value.supporterName?'FOR '+value.supporterName:'';
        $('#receiptNotice').textContent=value.mode==='test'?'Test acknowledgment. No real money was collected.':'Support acknowledgment only. Not a tax invoice or donation certificate.';
        $('#receiptRefund').hidden=!value.refundedPaise;$('#receiptRefund').textContent=value.refundedPaise?'Refunded: '+cash(value.refundedPaise):'';
        state('captured',value.mode==='test'?'Test payment captured and verified.':'Your support payment has been captured and verified. Thank you.');
        clearTimeout(pollTimer);if(active&&!receipt.open){receipt.showModal();receipt.scrollTop=0;receipt.focus({preventScroll:true});}
    }
    function applyResult(result){
        if(result.reference&&validRef(result.reference)){attempt.reference=result.reference;save();}
        if(result.receipt){showReceipt(result);return;}
        if(result.status==='failed'){state('failed','The payment was not completed. You can retry securely with the same order.');return;}
        state('pending',result.status==='created'?'Your order is ready. Recheck before reopening checkout.':'Payment confirmation is pending. Recheck this payment before making another attempt.');
    }
    function schedule(){
        clearTimeout(pollTimer);
        if(active&&!document.hidden&&root.dataset.paymentState==='pending'&&polls<3){pollTimer=setTimeout(()=>{polls++;void recover();},[3000,6000,10000][polls]);}
    }
    async function recover(){
        if(!attempt||busy)return;
        state('verifying','Checking your payment securely…');
        try{
            const result=await api('status',attempt.reference?{reference:attempt.reference}:{requestId:attempt.requestId});
            if(!active)return;
            applyResult(result);
            if(result.status==='created'){state('closed','Checkout is ready to reopen with the same order. No completed payment was found.');}
            else schedule();
        }catch(error){if(active)state(!attempt.reference&&error.code==='access'?'failed':'pending',!attempt.reference&&error.code==='access'?'No order was found. You can retry securely with the same request.':error.message);}
    }
    async function verify(value){
        callbackSeen=true;state('verifying','Brewing your confirmation…');
        try{
            const result=await api('verify-payment',{reference:attempt.reference,orderId:value.razorpay_order_id,paymentId:value.razorpay_payment_id,signature:value.razorpay_signature});
            if(active){applyResult(result);polls=0;schedule();}
        }catch(error){if(active)state('pending',error.message);}
    }
    function selected(value){
        if(attempt){state('pending','Recheck your existing payment before changing the amount.');return false;}
        amount=value;for(const button of buttons){const selected=Number(button.dataset.amount)===value&&custom.value==='';button.classList.toggle('selected',selected);button.setAttribute('aria-pressed',String(selected));}return true;
    }
    for(const button of buttons)on(button,'click',()=>{if(attempt){selected(amount);return;}custom.value='';custom.setCustomValidity('');selected(Number(button.dataset.amount));});
    on(custom,'input',()=>{custom.setCustomValidity('');if(!attempt&&custom.value!==''){for(const b of buttons){b.classList.remove('selected');b.setAttribute('aria-pressed','false');}}});
    on(pay,'click',async()=>{
        if(busy||!config?.enabled)return;
        const value=attempt?attempt.amount:custom.value!==''?Number(custom.value):amount;
        if(!Number.isSafeInteger(value)||value<config.minAmountInr||value>config.maxAmountInr){custom.setCustomValidity(`Enter a whole amount between ₹${config.minAmountInr} and ₹${config.maxAmountInr}.`);custom.reportValidity();return;}
        if(typeof crypto.randomUUID!=='function'||typeof crypto.getRandomValues!=='function'){state('unavailable','Secure checkout is not available in this browser. Please use an up-to-date browser.');return;}
        if(!attempt){attempt={requestId:crypto.randomUUID(),token:newToken(),amount:value,mode:config.mode};save();}
        state('creating','Creating your support order securely…');
        try{
            const result=await api('create-order',{amountInr:attempt.amount,requestId:attempt.requestId});
            if(result.reference){attempt.reference=result.reference;save();}
            if(!active)return;
            if(result.receipt){showReceipt(result);return;}
            if(!result.checkout){applyResult(result);polls=0;schedule();return;}
            const options=result.checkout;
            if(!validRef(result.reference)||!/^order_[A-Za-z0-9]{6,40}$/.test(options.orderId||'')||options.currency!=='INR'||!Number.isSafeInteger(options.amountPaise)||options.amountPaise!==attempt.amount*100||options.mode!==config.mode||!new RegExp(`^rzp_${config.mode}_[A-Za-z0-9]{8,64}$`).test(options.keyId||''))throw new Error('Checkout details could not be confirmed. Please recheck the payment.');
            await checkoutSdk();if(!active)return;callbackSeen=false;
            checkout=new window.Razorpay({key:options.keyId,amount:options.amountPaise,currency:'INR',name:'Kunal Builds',description:config.mode==='test'?'TEST: voluntary support — no real money':'Voluntary support for independent development',order_id:options.orderId,handler:value=>void verify(value),theme:{color:'#711623'},modal:{ondismiss:()=>{if(!callbackSeen&&active)state('closed','Checkout closed. You can recheck or reopen the same order.');}}});
            checkout.on('payment.failed',()=>{if(active)state('failed','The payment was not completed. You can recheck or retry with the same order.');});
            state('checkout',config.mode==='test'?'Test checkout opened — no real money.':'Complete payment in the secure Razorpay window.');checkout.open();
        }catch(error){if(active)state('pending',error.message);}
    });
    on(recheck,'click',()=>{polls=0;void recover();});
    on($('#closeReceipt'),'click',()=>receipt.close());
    on(receipt,'close',()=>{if(verifiedReceipt){attempt=null;save();recheck.hidden=true;state(config?.enabled?'ready':'unavailable',config?.enabled?notice():config?.message||'Payments are not available yet.');if(active)(config?.enabled?pay:$('#supportPolicies')).focus({preventScroll:true});}});
    on($('#printReceipt'),'click',()=>{
        if(!verifiedReceipt)return;const r=verifiedReceipt;
        const text=['KUNAL BUILDS — SUPPORT ACKNOWLEDGMENT',r.mode==='test'?'TEST ONLY — NO REAL MONEY':'',cash(r.amountPaise)+' INR',r.reference,r.paymentReference,new Date(r.paidAt).toISOString(),'Status: '+r.status,r.supporterName||'','Voluntary support for independent development.','Not a tax invoice or tax-deductible donation certificate.'].filter(Boolean).join('\n');
        const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=r.reference+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    });
    on($('#supportPolicies'),'click',()=>policy.showModal());on($('#closePolicies'),'click',()=>policy.close());
    on($('#back'),'click',event=>{if(onBack){event.preventDefault();onBack();}});
    function tick(){clearTimeout(clockTimer);if(!active||document.hidden)return;$('#clock').textContent=new Date().toLocaleTimeString('en-GB',{hour12:false});clockTimer=setTimeout(tick,1000-Date.now()%1000);}
    on(document,'visibilitychange',()=>{if(document.hidden){clearTimeout(clockTimer);clearTimeout(pollTimer);}else if(active){tick();schedule();}});
    async function activate(){
        if(disposed)return;active=true;tick();
        try{
            config=await api('config');if(!active)return;
            custom.min=config.minAmountInr;custom.max=config.maxAmountInr;custom.placeholder=`CUSTOM AMOUNT (MIN ${config.minAmountInr})`;
            state(config.enabled?'ready':'unavailable',config.message);restore();
            if(attempt){recheck.hidden=false;await recover();}
        }catch{if(active)state('unavailable','Payments are not available right now. Please visit again later.');}
    }
    function deactivate(){active=false;clearTimeout(clockTimer);clearTimeout(pollTimer);if(receipt.open)receipt.close();if(policy.open)policy.close();checkout?.close();}
    return Object.freeze({activate,deactivate,dispose(){deactivate();disposed=true;events.abort();}});
}
const standalone=document.getElementById('supportExperience');
if(standalone){const page=createSupportPage(standalone);void page.activate();window.addEventListener('pagehide',()=>page.dispose(),{once:true});}
