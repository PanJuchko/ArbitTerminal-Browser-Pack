// ==UserScript==
// @name         ArbitTerminal · Browser Pack
// @namespace    ArbitTerminal.BrowserPack
// @version      1.0.7
// @homepageURL  https://github.com/PanJuchko/ArbitTerminal-Browser-Pack
// @updateURL    https://raw.githubusercontent.com/PanJuchko/ArbitTerminal-Browser-Pack/main/arbit-browser-pack.user.js
// @downloadURL  https://raw.githubusercontent.com/PanJuchko/ArbitTerminal-Browser-Pack/main/arbit-browser-pack.user.js
// @description  Card tools, funding, sounds, direct exchange live spreads and Picture-in-Picture.
// @match        https://www.arbitterminal.online/*
// @match        https://arbitterminal.online/*
// @run-at       document-start
// @noframes
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      fapi.binance.com
// @connect      fapi.asterdex.com
// @connect      contract.mexc.com
// @connect      api.gateio.ws
// @connect      api.bybit.com
// @connect      open-api.bingx.com
// @connect      api.bitget.com
// @connect      api-futures.kucoin.com
// @connect      www.okx.com
// @connect      whitebit.com
// ==/UserScript==

(() => {
    'use strict';
    if (window.top !== window.self || !['www.arbitterminal.online', 'arbitterminal.online'].includes(location.hostname)) return;
    const page = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    if (page.__atBrowserPackInstalled) return;
    page.__atBrowserPackInstalled = true;
    // Order books and contract units use the standalone Live Spread adapters.
    const market = (() => {
    const VENUES = ['BINANCE','MEXC','GATEIO','BYBIT','BINGX','BITGET','KUCOIN','ASTERDEX','OKX','WHITEBIT'];
    const META = {
        BINANCE:'https://fapi.binance.com/fapi/v1/exchangeInfo',
        MEXC:'https://contract.mexc.com/api/v1/contract/detail',
        GATEIO:'https://api.gateio.ws/api/v4/futures/usdt/contracts',
        BYBIT:'https://api.bybit.com/v5/market/instruments-info?category=linear&limit=1000',
        BINGX:'https://open-api.bingx.com/openApi/swap/v2/quote/contracts',
        BITGET:'https://api.bitget.com/api/v3/market/instruments?category=USDT-FUTURES',
        KUCOIN:'https://api-futures.kucoin.com/api/v1/contracts/active',
        ASTERDEX:'https://fapi.asterdex.com/fapi/v1/exchangeInfo',
        OKX:'https://www.okx.com/api/v5/public/instruments?instType=SWAP',
        WHITEBIT:'https://whitebit.com/api/v4/public/markets'
    };
    const SOCKET = {BINANCE:'wss://fstream.binance.com/public/ws', MEXC:'wss://contract.mexc.com/edge',
        GATEIO:'wss://fx-ws.gateio.ws/v4/ws/usdt', BYBIT:'wss://stream.bybit.com/v5/public/linear',
        BINGX:'wss://open-api-swap.bingx.com/swap-market', BITGET:'wss://ws.bitget.com/v2/ws/public',
        ASTERDEX:'wss://fstream.asterdex.com/ws', OKX:'wss://ws.okx.com/ws/v5/public', WHITEBIT:'wss://wss.whitebit.com/ws'};
    const TOKEN = 'https://api-futures.kucoin.com/api/v1/bullet-public';
    const MAX_ROUTES = 10, MAX_BYTES = 4*1024*1024;
    const mono = () => performance.now(), tidy = value => String(value ?? '').replace(/\s+/g,' ').trim();
    function symbol(value) {
        return tidy(value).toUpperCase().replace(/^ST:/,'').replace(/(?:-USDT-SWAP|_USDT|-USDT|\/USDT|USDT|_PERP)$/,'');
    }
    const validCoin = coin => /^(?:ST:)?[A-Z0-9]{1,24}$/.test(coin);
    const seq = value => value == null || value === '' ? 0n : BigInt(value);
    function parseJson(raw) {
        // Sequence IDs are 64-bit on some venues. Preserve them on older JS engines too.
        return JSON.parse(raw.replace(/("(?:seqId|prevSeqId|update_id|past_update_id|sequence|version|u|pu|U|id)"\s*:\s*)(-?\d{16,})(?=\s*[,}\]])/g,'$1"$2"'));
    }
    function timestamp(value) {
        const n = Number(value) || 0;
        return n > 1e17 ? n/1e6 : n > 1e14 ? n/1e3 : n > 0 && n < 1e11 ? n*1000 : n;
    }
    function markets(venue, json) {
        const result = new Map(), ambiguous = new Set();
        const rows = venue === 'BINANCE' || venue === 'ASTERDEX' ? json.symbols : venue === 'BYBIT' ? json.result?.list :
            venue === 'GATEIO' || venue === 'WHITEBIT' ? json : json.data;
        if (!Array.isArray(rows)) throw Error('Некоректна відповідь зі списком контрактів');
        function put(key, market) {
            if (!validCoin(key) || !market.symbol || market.symbol.length > 64 || !(market.multiplier > 0) || !Number.isFinite(market.multiplier)) return;
            if (key.startsWith('ST:')) {
                if (ambiguous.has(key)) return;
                const prior = result.get(key);
                if (prior && (prior.symbol !== market.symbol || prior.multiplier !== market.multiplier)) {
                    result.delete(key); ambiguous.add(key); return;
                }
            }
            result.set(key, market);
        }
        function add(coin, name, multiplier = 1) {
            if (venue === 'KUCOIN' && coin === 'XBT') coin = 'BTC';
            put(coin,{coin,symbol:name,multiplier:Number(multiplier)});
        }
        function alias(key, canonical, name) {
            const market = result.get(canonical);
            if (market?.symbol === name) put(key,market);
        }
        for (const x of rows) {
            const s = x.symbol;
            switch (venue) {
                case 'BINANCE': case 'ASTERDEX':
                    if (x.quoteAsset === 'USDT' && x.status === 'TRADING') {
                        if (x.contractType === 'PERPETUAL') add(x.baseAsset,s);
                        if (x.contractType === 'TRADIFI_PERPETUAL' && x.underlyingType === 'EQUITY') add('ST:'+x.baseAsset,s);
                    } break;
                case 'MEXC':
                    if (x.quoteCoin === 'USDT' && x.settleCoin === 'USDT' && Number(x.state) === 0) {
                        const base = x.baseCoin || '', suffix = s?.endsWith('STOCK_USDT') && base.endsWith('STOCK');
                        const stock = x.conceptPlate?.includes('mc-trade-zone-Stock');
                        const canonical = 'ST:'+(suffix?base.slice(0,-5):base);
                        add(stock && !suffix?'ST:'+base:base,s,x.contractSize);
                        if (suffix) add(canonical,s,x.contractSize);
                        if ((stock || suffix) && x.baseCoinName && x.baseCoinName !== base) alias('ST:'+x.baseCoinName,canonical,s);
                    } break;
                case 'BINGX':
                    if (x.currency === 'USDT' && Number(x.status) === 1) {
                        add(x.asset,s);
                        if (x.asset?.startsWith('NCSK') && x.displayName?.endsWith('-USDT')) {
                            const display = symbol(x.displayName); add('ST:'+display,s);
                            if (x.asset.endsWith('2USD')) {
                                const underlying = x.asset.slice(4,-4);
                                if (display === underlying+'US') {add('ST:'+underlying,s);alias('ST:'+display,'ST:'+underlying,s);}
                            }
                        }
                    } break;
                case 'GATEIO':
                    if (!x.in_delisting && x.type === 'direct' && x.name?.endsWith('_USDT')) {
                        const stock=x.contract_type==='stocks';
                        if(!stock || x.status==='trading')add((stock?'ST:':'')+x.name.slice(0,-5),x.name,x.quanto_multiplier);
                    }
                    break;
                case 'BYBIT':
                    if (x.quoteCoin === 'USDT' && x.status === 'Trading' && x.contractType === 'LinearPerpetual') add(x.baseCoin,s);
                    break;
                case 'BITGET':
                    if (x.quoteCoin === 'USDT' && (x.category==='USDT-FUTURES' && x.status==='online' && x.type==='perpetual' ||
                        !Object.prototype.hasOwnProperty.call(x,'category') && x.symbolStatus==='normal')) {
                        const stock=x.symbolType==='stock';
                        if(stock && x.instrumentType && x.instrumentType!=='stock' || !stock && x.instrumentType==='stock')break;
                        add((stock?'ST:':'')+x.baseCoin,s);
                    }
                    break;
                case 'KUCOIN':
                    if (x.quoteCurrency === 'USDT' && x.status === 'Open' && !x.isInverse) add(x.baseCurrency,s,x.multiplier);
                    break;
                case 'OKX': {
                    const coin = x.instId?.split('-')[0];
                    if (x.settleCcy === 'USDT' && x.ctType === 'linear' && x.state === 'live' && x.instId?.endsWith('-USDT-SWAP') && x.ctValCcy === coin)
                        add((String(x.instCategory) === '3'?'ST:':'')+coin,x.instId,Number(x.ctVal)*Number(x.ctMult || 1));
                    break;
                }
                case 'WHITEBIT':
                    if (x.type === 'futures' && x.money === 'USDT' && x.tradesEnabled && !x.isTradFiFutures && x.name === x.stock+'_PERP') add(x.stock,x.name);
                    break;
            }
        }
        for (const [key,market] of result) if (key.startsWith('ST:') && (ambiguous.has(market.coin) || !result.has(market.coin))) result.delete(key);
        if (!result.size) throw Error('Не знайдено придатних USDT perpetual контрактів');
        return result;
    }
    function subscriptions(venue, list, remove = false) {
        const op = remove?'unsubscribe':'subscribe', now = Math.floor(Date.now()/1000);
        switch (venue) {
            case 'BINANCE': case 'ASTERDEX': return [{method:remove?'UNSUBSCRIBE':'SUBSCRIBE',params:list.map(m=>m.symbol.toLowerCase()+'@depth20@100ms'),id:1}];
            case 'BYBIT': return [{op,args:list.map(m=>'orderbook.50.'+m.symbol)}];
            case 'OKX': return [{op,args:list.map(m=>({channel:'books',instId:m.symbol}))}];
            case 'BITGET': return [{op,args:list.map(m=>({instType:'USDT-FUTURES',channel:'books15',instId:m.symbol}))}];
            case 'GATEIO': return list.map(m=>({time:now,channel:'futures.order_book',event:op,payload:[m.symbol,'20','0']}));
            case 'MEXC': return list.map(m=>({method:remove?'usub.depth.full':'sub.depth.full',param:{symbol:m.symbol,limit:20}}));
            case 'BINGX': return list.map(m=>({id:m.symbol,reqType:remove?'unsub':'sub',dataType:m.symbol+(m.coin.startsWith('ST:')?'@depth50@':'@depth20@')+(['BTC','ETH'].includes(m.coin)?'200ms':'500ms')}));
            case 'KUCOIN': return list.map(m=>({id:m.symbol,type:op,topic:'/contractMarket/level2Depth50:'+m.symbol,response:true}));
            case 'WHITEBIT': return list.map(m=>({id:1,method:remove?'depth_unsubscribe':'depth_subscribe',params:remove?[m.symbol]:[m.symbol,100,'0',true]}));
            default: throw Error('Непідтримувана біржа');
        }
    }
    function decode(venue, json) {
        const frame = (name,d,bid,ask,sequence=0,ts=0,snapshot=true,previous=null,limit=4096) =>
            ({symbol:name,bids:d[bid],asks:d[ask],sequence:seq(sequence),timestamp:timestamp(ts),snapshot,previous:previous == null?null:seq(previous),limit});
        let d;
        switch (venue) {
            case 'BINANCE': case 'ASTERDEX': d=json.data || json;
                return d.e === 'depthUpdate'?frame(d.s,d,'b','a',d.u,d.E):null;
            case 'MEXC': return json.channel === 'push.depth.full'?frame(json.symbol,json.data,'bids','asks',json.data.version,json.ts):null;
            case 'GATEIO': d=json.result;
                return json.channel === 'futures.order_book' && json.event === 'all'?frame(d.contract,d,'bids','asks',d.id,d.t):null;
            case 'BYBIT': d=json.data;
                return json.topic?.startsWith('orderbook.50.')?frame(d.s,d,'b','a',d.u,json.cts || json.ts,json.type === 'snapshot' || seq(d.u) === 1n):null;
            case 'BINGX': return json.dataType?.includes('@depth')?frame(json.dataType.split('@')[0],json.data,'bids','asks',0,json.data.T):null;
            case 'OKX': d=json.data?.[0];
                return json.arg?.channel === 'books' && d?frame(json.arg.instId,d,'bids','asks',d.seqId,d.ts,json.action === 'snapshot',json.action === 'snapshot'?null:d.prevSeqId,400):null;
            case 'BITGET': d=json.data?.[0];
                return d?.bids && d?.asks?frame(json.arg.instId,d,'bids','asks',d.seqId,d.ts):null;
            case 'KUCOIN': return json.subject === 'level2' && json.topic?.startsWith('/contractMarket/level2Depth50:')?
                frame(json.topic.split(':')[1],json.data,'bids','asks',json.data.sequence,json.data.ts):null;
            case 'WHITEBIT': {
                if (json.method !== 'depth_update') return null;
                const p = json.params;
                if (!Array.isArray(p) || p.length !== 3 || typeof p[0] !== 'boolean' || typeof p[2] !== 'string' || !p[1] ||
                    seq(p[1].update_id) <= 0n || (!p[0] && p[1].past_update_id == null)) throw Error('Некоректна послідовність WhiteBIT');
                return frame(p[2],p[1],'bids','asks',p[1].update_id,p[1].timestamp,p[0],p[0]?null:p[1].past_update_id,100);
            }
        }
        return null;
    }
    class Book {
        constructor(meta) {this.meta=meta;this.bids=new Map();this.asks=new Map();this.valid=false;this.revision=0;this.sequence=0n;this.received=0;this.timestamp=0;}
        invalidate() {this.valid=false;this.revision++;}
        apply(frame, now=mono()) {
            if (!frame.snapshot && (!this.valid || (frame.previous != null && frame.previous !== this.sequence))) {this.invalidate();return false;}
            if (!frame.snapshot && frame.sequence <= this.sequence) return true;
            try {
                if (frame.snapshot) {this.bids.clear();this.asks.clear();}
                for (const [rows,map] of [[frame.bids,this.bids],[frame.asks,this.asks]]) {
                    if (rows == null) continue;
                    if (!Array.isArray(rows)) throw Error('Формат рівнів');
                    for (const row of rows) {
                        const price=Number(Array.isArray(row)?row[0]:row.p), qty=Number(Array.isArray(row)?row[1]:row.s)*this.meta.multiplier;
                        if (!(price>0) || !Number.isFinite(price) || !(qty>=0) || !Number.isFinite(qty)) throw Error('Некоректний рівень');
                        if (qty === 0) map.delete(price); else map.set(price,qty);
                    }
                    if (map.size > 4096) throw Error('Завеликий стакан');
                }
                this.bidLevels=[...this.bids].sort((a,b)=>b[0]-a[0]);this.askLevels=[...this.asks].sort((a,b)=>a[0]-b[0]);
                for (const [levels,map] of [[this.bidLevels,this.bids],[this.askLevels,this.asks]])
                    if (levels.length > frame.limit) {for(const level of levels.splice(frame.limit)) map.delete(level[0]);}
                if (!this.bidLevels.length || !this.askLevels.length || this.bidLevels[0][0] >= this.askLevels[0][0]) throw Error('Порожній або перехрещений стакан');
                this.valid=true;this.received=now;this.timestamp=frame.timestamp;this.sequence=frame.sequence;this.revision++;return true;
            } catch {this.invalidate();return false;}
        }
    }
    function spread(buy, sell, depth, now=mono(), utc=Date.now()) {
        if (!buy?.valid || !sell?.valid) return {state:'pending'};
        let remaining=depth, quantity=0, proceeds=0;
        for (const [price,qty] of buy.askLevels) {const take=Math.min(remaining/price,qty);quantity+=take;remaining-=take*price;if(remaining <= depth*1e-10) break;}
        if (remaining > depth*1e-10 || !(quantity>0)) return {state:'no-depth'};
        remaining=quantity;
        for (const [price,qty] of sell.bidLevels) {const take=Math.min(remaining,qty);proceeds+=take*price;remaining-=take;if(remaining <= quantity*1e-10) break;}
        if (remaining > quantity*1e-10) return {state:'no-depth'};
        const percent=(proceeds/depth-1)*100, age=Math.max(now-buy.received,now-sell.received), skew=Math.abs(buy.received-sell.received);
        const clockOld=[buy.timestamp,sell.timestamp].some(t=>t>0 && (utc-t>5000 || t-utc>30000));
        if (!Number.isFinite(percent)) return {state:'no-data'};
        return {state:age>2000 || skew>1000 || clockOld?'quiet':'live',percent,received:utc-age,
            longVwap:depth/quantity,shortVwap:proceeds/quantity,quantity};
    }

    function publicRequest(url, method='GET', signal) {
        if (!(method === 'GET' && Object.values(META).includes(url)) && !(method === 'POST' && url === TOKEN))
            return Promise.reject(Error('Дозволені лише публічні специфікації контрактів'));
        return new Promise((resolve,reject)=>{
            if (signal?.aborted) {reject(Error('Скасовано'));return;}
            let handle, settled=false;
            const done=(error,value)=>{if(settled)return;settled=true;signal?.removeEventListener('abort',abort);error?reject(error):resolve(value);};
            const abort=()=>{handle?.abort();done(Error('Скасовано'));};
            signal?.addEventListener('abort',abort,{once:true});
            if (typeof GM_xmlhttpRequest !== 'function') {done(Error('Менеджер скриптів не надав GM_xmlhttpRequest'));return;}
            try {
                handle=GM_xmlhttpRequest({method,url,anonymous:true,timeout:20000,
                    onload:r=>{if(r.status<200 || r.status>=300){const e=Error('HTTP '+r.status);e.rateLimited=r.status===418 || r.status===429;done(e);return;}
                        try{if(r.responseText.length>8*1024*1024)throw Error('Завеликий каталог');done(null,parseJson(r.responseText));}catch(e){done(e);}},
                    onerror:()=>done(Error('Мережевий доступ недоступний')),ontimeout:()=>done(Error('Час очікування вичерпано')),onabort:()=>done(Error('Скасовано'))});
            }catch(e){done(e);}
        });
    }
    class Feed {
        constructor(venue, request=publicRequest, Socket=WebSocket) {
            this.venue=venue;this.request=request;this.Socket=Socket;this.coins=[];this.books=new Map();this.active=new Map();
            this.queue=[];this.generation=0;this.retryAt=0;this.failures=0;this.updates=0;this.bytes=0;this.errors=0;this.connections=0;
            this.state='pending';this.error='';this.lastMessage=0;this.heartbeatAt=0;this.lastSend=0;this.catalogAt=0;this.stopped=false;
        }
        setCoins(coins) {this.coins=[...new Set(coins)];}
        book(coin) {return this.books.get(this.catalog?.get(coin)?.symbol);}
        async tick(now=mono()) {
            if (this.stopped || !this.coins.length || this.busy || now<this.retryAt) return;
            this.busy=true;
            try {
                if (!this.catalog || now-this.catalogAt>900000 || (now-this.catalogAt>60000 && this.coins.some(c=>!this.catalog.has(c)))) {
                    this.catalogAbort=new AbortController();
                    const json=await this.request(META[this.venue],'GET',this.catalogAbort.signal);
                    if(this.stopped)return;
                    this.catalog=markets(this.venue,json);this.catalogAt=mono();
                }
                if (this.stopped) return;
                if (!this.socket) {await this.connect();return;}
                if (this.socket.readyState!==1) return;
                if (now-this.lastMessage>45000) throw Error('Потік не надсилає дані');
                this.sync();
                if (now-this.heartbeatAt>this.heartbeatMs) {
                    const pings={MEXC:{method:'ping'},BYBIT:{op:'ping'},GATEIO:{time:Math.floor(Date.now()/1000),channel:'futures.ping'},
                        KUCOIN:{id:'ping',type:'ping'},WHITEBIT:{id:0,method:'ping',params:[]},BITGET:'ping',OKX:'ping'};
                    if (pings[this.venue]) this.enqueue([pings[this.venue]]);this.heartbeatAt=now;
                }
            } catch(e) {if(!this.stopped)this.fail(e);}
            finally {this.busy=false;}
        }
        async connect() {
            let url=SOCKET[this.venue];this.heartbeatMs=15000;
            if (this.venue==='KUCOIN') {
                this.tokenAbort=new AbortController();const token=await this.request(TOKEN,'POST',this.tokenAbort.signal);
                if(this.stopped)return;
                const server=token.data?.instanceServers?.[0], endpoint=new URL(server?.endpoint);
                if(endpoint.protocol!=='wss:' || !endpoint.hostname.endsWith('.kucoin.com') || !token.data?.token) throw Error('Некоректний публічний сервер KuCoin');
                url=endpoint.origin+endpoint.pathname+'?token='+encodeURIComponent(token.data.token)+'&connectId='+Math.random().toString(36).slice(2);
                this.heartbeatMs=Math.max(3000,Math.min(15000,Number(server.pingInterval)/2 || 15000));
            }
            const generation=++this.generation, ws=new this.Socket(url);this.socket=ws;ws.binaryType='arraybuffer';this.state='connecting';
            const current=()=>!this.stopped && this.generation===generation && this.socket===ws;
            this.connectTimer=setTimeout(()=>{if(current())this.fail(Error('Не вдалося підключитися за 20 секунд'));},20000);
            ws.onopen=()=>{if(!current())return;clearTimeout(this.connectTimer);this.state='connected';this.error='';this.connections++;
                this.openedAt=mono();this.lastMessage=mono();this.heartbeatAt=0;this.sync();};
            let chain=Promise.resolve(), pending=0, frames=0;
            ws.onmessage=event=>{
                if(!current())return;
                const size=typeof event.data==='string'?event.data.length:event.data.byteLength ?? event.data.size ?? 0;
                this.bytes+=size;this.lastMessage=mono();
                if(size>MAX_BYTES || (pending+=size)>MAX_BYTES || ++frames>256){this.fail(Error('Черга стакана переповнена; повторна синхронізація'));return;}
                // Decode compressed messages serially: deltas must never overtake snapshots.
                chain=chain.then(async()=>{
                    if(!current())return;
                    let raw=event.data;
                    if(typeof raw!=='string') {
                        const bytes=new Uint8Array(raw instanceof ArrayBuffer?raw:await raw.arrayBuffer());
                        if(bytes[0]===0x1f && bytes[1]===0x8b) {
                            if(typeof DecompressionStream!=='function')throw Error('Для BingX потрібен браузер із підтримкою gzip');
                            const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
                            const chunks=[];let length=0;
                            try {for(;;){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>MAX_BYTES)throw Error('Завеликий розпакований стакан');chunks.push(value);}}
                            finally {await reader.cancel().catch(()=>{});reader.releaseLock();}
                            const unpacked=new Uint8Array(length);let offset=0;for(const chunk of chunks){unpacked.set(chunk,offset);offset+=chunk.length;}raw=new TextDecoder().decode(unpacked);
                        } else raw=new TextDecoder().decode(bytes);
                    }
                    if(!current())return;
                    if(raw==='Ping'){this.enqueue(['Pong'],true);return;}
                    if(raw==='pong' || raw==='Pong')return;
                    const message=parseJson(raw), code=String(message.code ?? '');
                    if((code && !['0','00000','200000'].includes(code)) || message.event==='error' || message.error || message.success===false)
                        throw Error('Біржа відхилила публічну підписку');
                    const f=decode(this.venue,message), book=f && this.books.get(f.symbol);
                    if(book){if(!book.apply(f))throw Error('Пропущено або пошкоджено стакан; повторна синхронізація');this.updates++;
                        if(mono()-this.openedAt>=30000)this.failures=0;}
                }).catch(e=>{if(current())this.fail(e);}).finally(()=>{pending-=size;frames--;});
            };
            ws.onerror=()=>{if(current())this.fail(Error('WebSocket недоступний: мережа або правила браузера/біржі'));};
            ws.onclose=()=>{if(current())this.fail(Error('Публічне з’єднання закрито'));};
        }
        sync() {
            const wanted=new Map();for(const coin of this.coins){const m=this.catalog?.get(coin);if(m)wanted.set(m.symbol,m);}
            const removed=[...this.active.values()].filter(m=>!wanted.has(m.symbol) || wanted.get(m.symbol).multiplier!==m.multiplier);
            const added=[...wanted.values()].filter(m=>!this.active.has(m.symbol) || this.active.get(m.symbol).multiplier!==m.multiplier);
            if(removed.length){this.enqueue(subscriptions(this.venue,removed,true));for(const m of removed){this.active.delete(m.symbol);this.books.delete(m.symbol);}}
            if(added.length){for(const m of added){this.active.set(m.symbol,m);this.books.set(m.symbol,new Book(m));}this.enqueue(subscriptions(this.venue,added));}
        }
        enqueue(messages, priority=false) {
            const data=messages.map(m=>typeof m==='string'?m:JSON.stringify(m));
            priority?this.queue.unshift(...data):this.queue.push(...data);
            if(this.queue.length>256){this.fail(Error('Завелика черга підписок'));return;}
            this.flush();
        }
        flush() {
            if(this.sendTimer || this.stopped || this.socket?.readyState!==1 || !this.queue.length)return;
            const wait=Math.max(0,120-(mono()-this.lastSend));
            this.sendTimer=setTimeout(()=>{this.sendTimer=null;if(this.stopped || this.socket?.readyState!==1)return;
                try{this.socket.send(this.queue.shift());this.lastSend=mono();this.flush();}catch(e){this.fail(e);}},wait);
        }
        fail(error) {
            this.errors++;this.failures++;this.error=error.message;this.state='reconnecting';
            this.retryAt=mono()+Math.max(error.rateLimited?60000:1000,Math.min(60000,1000*2**Math.min(6,this.failures)))+Math.random()*250;
            this.disconnect();
        }
        disconnect() {
            this.generation++;clearTimeout(this.connectTimer);clearTimeout(this.sendTimer);this.sendTimer=null;this.queue=[];
            const ws=this.socket;this.socket=null;if(ws){ws.onopen=ws.onmessage=ws.onclose=ws.onerror=null;try{ws.close();}catch{}}
            for(const book of this.books.values())book.invalidate();this.active.clear();this.books.clear();
        }
        stop() {this.stopped=true;this.catalogAbort?.abort();this.tokenAbort?.abort();this.disconnect();this.catalog=null;this.state='stopped';}
        status() {return {venue:this.venue,state:this.state,requested:this.coins.length,books:this.books.size,updates:this.updates,bytes:this.bytes,
            connections:this.connections,errors:this.errors,error:this.error};}
    }
    class Engine {
        constructor(options={}) {this.feeds=new Map();this.routes=new Map();this.request=options.request || publicRequest;this.Socket=options.Socket || WebSocket;this.depth=1000;this.workMs=0;this.maxWorkMs=0;}
        configure(routes, depth) {
            if(this.depth!==depth){for(const route of this.routes.values())route.last=null;this.depth=depth;}
            const next=new Map();
            for(const route of routes.slice(0,MAX_ROUTES))next.set(route.key,this.routes.get(route.key) || {...route});
            this.routes=next;
            for(const venue of VENUES){
                const coins=[...new Set([...next.values()].filter(r=>r.long===venue || r.short===venue).map(r=>r.coin))];
                if(!coins.length){this.feeds.get(venue)?.stop();this.feeds.delete(venue);continue;}
                if(!this.feeds.has(venue))this.feeds.set(venue,new Feed(venue,this.request,this.Socket));
                this.feeds.get(venue).setCoins(coins);
            }
        }
        tick() {
            const now=mono(),utc=Date.now(),begin=now;
            for(const feed of this.feeds.values())void feed.tick(now);
            for(const route of this.routes.values()) {
                const buy=this.feeds.get(route.long),sell=this.feeds.get(route.short);
                let q=buy?.catalog && !buy.catalog.has(route.coin) || sell?.catalog && !sell.catalog.has(route.coin)?{state:'no-data'}:
                    spread(buy?.book(route.coin),sell?.book(route.coin),this.depth,now,utc);
                if(q.percent!=null)route.last=q;
                else if(route.last)q={...route.last,state:'cached',reason:q.state};
                route.quote=q;
            }
            this.workMs=mono()-begin;this.maxWorkMs=Math.max(this.maxWorkMs,this.workMs);
        }
        stop() {for(const feed of this.feeds.values())feed.stop();this.feeds.clear();this.routes.clear();}
        diagnostics() {return {version:'0.1.1',depth:this.depth,routes:this.routes.size,maxRoutes:MAX_ROUTES,workMs:this.workMs,maxWorkMs:this.maxWorkMs,
            feeds:[...this.feeds.values()].map(f=>f.status()),quotes:[...this.routes.values()].map(r=>({key:r.key,state:r.quote?.state,value:r.quote?.percent}))};}
    }

    return {VENUES, Engine};
    })();
    // Document PiP uses the source card's native action buttons.
    const createPiP = (launcher, notify, isEnabled) => {
    const VERSION = '1.0.1';
    const CARD = '.signal-card', MAX_CARDS = 20, REFRESH_MS = 150;
    const detailActions = {chart:'.signal-chart-btn', menu:'.signal-menu-btn', history:'.funding-history-btn'};
    const tidy = x => String(x ?? '').replace(/\s+/g, ' ').trim();
    const mono = () => performance.now();
    const text = (node, value) => { value = String(value); if (node.textContent !== value) node.textContent = value; };
    const hidden = (node, value) => { if (node.hidden !== value) node.hidden = value; };
    const make = (doc, tag, cls, value) => {
        const node = doc.createElement(tag); if (cls) node.className = cls;
        if (value != null) node.textContent = value; return node;
    };
    function actionButton(card, action) {
        if(detailActions[action])return card.querySelector(detailActions[action]);
        const match = action === 'fast' ? /\bfast\s*trade\b/i : /\bcopy\s+to\s+form\b/i;
        return [...card.querySelectorAll('.signal-footer button')].find(n=>match.test(tidy(n.textContent))) || null;
    }
    function available(button) {
        return !!button && button.isConnected && !button.matches(':disabled') && button.getAttribute('aria-disabled') !== 'true' &&
            !button.closest('[hidden]') && getComputedStyle(button).display !== 'none' && getComputedStyle(button).visibility !== 'hidden';
    }
    // Keep the native order, precision, direction and missing values. Project
    // only text and known color classes into PiP, with no copied React handlers.
    function paintTable(table, source, openHistory) {
        const input=source.querySelector('table.exchange-info');
        if(!input)return;
        const body=table.tBodies[0];
        while(body.rows.length>input.rows.length)body.deleteRow(-1);
        for(const from of input.rows){
            const to=body.rows[from.rowIndex] || body.insertRow();
            while(to.cells.length>from.cells.length)to.deleteCell(-1);
            for(const cell of from.cells){
                const out=to.cells[cell.cellIndex] || to.insertCell();
                const value=cell.querySelector('.value') || cell;
                const classes=['long','short','profit-rate','loss-rate','time','delimiter']
                    .filter(name=>value.classList.contains(name)).join(' ');
                if(out.className!==classes)out.className=classes;
                if(out.colSpan!==cell.colSpan)out.colSpan=cell.colSpan;
                if(cell.querySelector('.funding-history-btn')){
                    if(!out.querySelector('button')){
                        const history=make(table.ownerDocument,'button','history','📊');
                        history.type='button';history.title='Funding history';
                        history.addEventListener('click',openHistory);
                        out.replaceChildren('Funding ',history);
                    }
                }else{
                    text(out,tidy(value.textContent));
                }
            }
        }
    }
    function readCard(card) {
        if (!visibleSignal(card)) return null;
        const symbol = card.querySelector('.symbol');
        const stock = tidy(symbol?.querySelector('.asset-badge')?.textContent) === 'ST' || /^ST:/.test(tidy(symbol?.textContent));
        const coin = signalSymbol(symbol);
        if (!/^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(coin)) return null;
        const cells = [...card.querySelectorAll('table.exchange-info td.long,table.exchange-info td.short')];
        if (cells.length !== 2) return null;
        const long = exchangeName(cells.find(n=>n.classList.contains('long')));
        const short = exchangeName(cells.find(n=>n.classList.contains('short')));
        if(!long || !short || long===short)return null;
        const ageText = tidy(card.querySelector('.signal-time')?.textContent).replace(/^Signal\s*time:\s*/i,'');
        const ageMatch = ageText.match(/^(\d+(?:[.,]\d+)?)\s*s\b/i);
        const live = card.querySelector('.atl-live-row:not([hidden])');
        const fast = actionButton(card,'fast'), copy = actionButton(card,'copy');
        return {key:(stock?'ST:':'')+coin+'|'+long+'|'+short, coin, stock,
            label:tidy(card.querySelector('.signal-spread-summary strong')?.textContent) || 'Δ:',
            open:tidy(card.querySelector('.spread')?.textContent),
            close:tidy(card.querySelector('.signal-spread-summary .exit-spread')?.textContent),
            age:ageMatch?Number(ageMatch[1].replace(',','.')):null, ageText,
            liveValue:live?.querySelector('.atl-value')?.textContent,
            liveState:live?.dataset.state,liveTitle:live?.title || '',
            fast:available(fast), copy:available(copy)};
    }

    class SignalPiP {
        constructor() {
            this.win = null; this.pending = null; this.pulse = null; this.mounts = [];
            this.records = new Map(); this.views = new Map(); this.ids = 0; this.sequence = 0;
            this.suspended = false; this.lastAction = -Infinity; this.opening = false; this.handoff = null;
            this.stats = {scans:0,cardReads:0,updates:0,maxWorkMs:0,totalWorkMs:0,actions:0,blocked:0,focusTimeouts:0};
            this.launcher = launcher;
        }
        notify(value) { notify(value); }
        async open() {
            if(this.win && !this.win.closed){this.win.focus();return;}
            if(this.opening)return;
            if(!window.documentPictureInPicture?.requestWindow){this.notify('Цей браузер не підтримує плаваюче вікно. Спробуй настільний Chrome або Edge.');return;}
            this.opening=true;notify('');
            try {
                const w=await window.documentPictureInPicture.requestWindow({width:430,height:650});
                if (!isEnabled()) { w.close(); return; }
                this.win=w;this.suspended=false;this.buildWindow(w.document);syncPipTheme(w.document);
                w.addEventListener('pagehide',()=>{if(this.win===w)this.stop();},{once:true});
                this.launcher.setAttribute('aria-pressed','true');
                this.watch();this.refresh();this.pulse=w.setInterval(()=>this.paintAges(),1000);
            } catch(e) {this.close();this.notify('Не вдалося відкрити віконце ('+e.name+'). Спробуй натиснути PiP ще раз.');}
            finally {this.opening=false;}
        }
        buildWindow(doc) {
            doc.title='ArbitTerminal · Signals';
            const style=make(doc,'style');
            style.textContent=`
                :root{font:14px/1.35 'Segoe UI',system-ui,sans-serif;background:var(--ui-bg);color:var(--ui-text)}
                *{box-sizing:border-box}body,h1{margin:0}[hidden]{display:none!important}
                button{font-family:inherit;font-size:12px;line-height:1.3;font-weight:600;
                    background:var(--bg-input);color:var(--ui-text);border:1px solid var(--border-medium);
                    padding:3px 8px;cursor:pointer;border-radius:5px;white-space:nowrap}
                button:hover{background:var(--bg-hover)}button:disabled{opacity:.48;cursor:default}
                button:focus-visible{outline:2px solid var(--ui-accent);outline-offset:2px}
                .top,.head,.actions,.live,.name{display:flex;align-items:center;gap:6px}
                .top{position:sticky;top:0;z-index:1;padding:7px 12px;background:var(--ui-panel-2);
                    border-bottom:1px solid var(--ui-border);justify-content:space-between}
                h1{font-size:14px}.count{font-size:12px;color:var(--text-muted);margin-left:8px}
                .list{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,370px),1fr));
                    align-items:start;gap:8px;padding:8px}.card{width:100%;max-width:420px;min-width:0;
                    border:1px solid var(--ui-border-strong);border-radius:12px;background:var(--ui-panel);
                    padding:9px;font-variant-numeric:tabular-nums;container-type:inline-size}
                .head{min-height:34px;gap:5px;border-radius:8px;padding:4px 6px;background:var(--ui-panel-2);
                    border:1px solid var(--ui-border);font-size:15px;font-weight:700;white-space:nowrap}
                .name{min-width:0;margin-right:auto}.ticker{overflow:hidden;text-overflow:ellipsis}
                .stock{font-size:10px;background:#3567ad;color:#fff;padding:0 3px;border-radius:3px}
                .open{color:var(--spread-color)}.close{color:var(--text-muted);font-size:12px}
                .head button{padding:1px 4px;min-height:21px}.head .menu,.history{background:none;border:0}
                .head .menu{font-size:16px}.history{padding:0 2px}
                table{width:100%;table-layout:fixed;margin:3px 0;border-spacing:0;font-size:13px}
                td{padding:2px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
                td:first-child{width:31%;color:var(--text-muted);font-size:12px}
                td.delimiter{border-bottom:1px solid var(--ui-border);padding:1px 0}
                td.long,td.short{font-weight:700;font-size:14px}.long,.profit-rate,.live[data-state=live] strong{color:var(--profit-color)}
                .short,.loss-rate,.live[data-state=live] strong[data-negative]{color:var(--loss-color)}
                .live{justify-content:space-between;border-block:1px solid var(--ui-border);
                    font-size:12px;padding:3px 0;color:var(--text-muted)}
                .live[data-state=quiet] strong,.notice{color:var(--ui-warn)}
                .actions{padding:8px 4px 0;gap:10px}.age{margin-left:auto;white-space:nowrap}
                .empty,.notice{padding:16px;text-align:center}.empty{color:var(--text-muted)}
                .expired{opacity:.65}
                @container(max-width:340px){
                    .head{font-size:13px;gap:3px}.close{font-size:11px}
                    td,td:first-child{font-size:11px}.actions{gap:5px;padding-inline:0}
                    .actions button{font-size:11px;padding:4px}
                }
                @container(max-width:280px){
                    .head,.actions{flex-wrap:wrap}.name{flex-basis:100%}td{white-space:normal;overflow-wrap:anywhere}
                }
            `;
            doc.head.append(style);
            const top=make(doc,'header','top'), heading=make(doc,'h1','', 'Signals');this.count=make(doc,'span','count');heading.append(this.count);
            const back=make(doc,'button','back','До термінала');back.type='button';back.addEventListener('click',e=>{if(e.isTrusted)window.focus();});
            top.append(heading,back);this.message=make(doc,'div','notice');this.message.hidden=true;this.message.setAttribute('role','status');
            this.list=make(doc,'main','list');this.empty=make(doc,'div','empty','Сигналів поки немає. Залиш вкладку термінала відкритою.');
            doc.body.replaceChildren(top,this.message,this.list,this.empty);
        }
        watch() {
            this.signalObserver = new MutationObserver(records => {
                if (records.some(signalMutation)) this.schedule();
            });
            this.signalObserver.observe(document.body, {subtree:true,childList:true,characterData:true,attributes:true,
                attributeFilter:['class','disabled','aria-disabled','hidden','data-state']});
        }
        schedule() {
            if(!this.win || this.win.closed || this.pending!==null)return;
            this.pending=this.win.setTimeout(()=>{this.pending=null;this.refresh();},REFRESH_MS);
        }
        age(record, now=mono()) {return record.age===null?null:record.age+Math.max(0,now-record.ageAt)/1000;}
        refresh() {
            if(!this.win || this.win.closed)return;
            const begin=mono(), found=new Set();
            for(const node of document.querySelectorAll(CARD)){
                this.stats.cardReads++;const data=readCard(node);if(!data)continue;found.add(node);
                let record=this.records.get(node);
                if(!record || record.data.key!==data.key){
                    record={id:String(++this.ids),node,data,sequence:++this.sequence,age:data.age,ageAt:begin};this.records.set(node,record);
                }else{
                    if(data.age!==record.age){
                        if(data.age!==null && record.age!==null && data.age+2<record.age)record.sequence=++this.sequence;
                        record.age=data.age;record.ageAt=begin;
                    }
                    if(data.open!==record.data.open || data.close!==record.data.close)record.sequence=++this.sequence;
                    record.data=data;
                }
            }
            for(const node of this.records.keys())if(!found.has(node))this.records.delete(node);
            this.stats.scans++;this.render();const elapsed=mono()-begin;
            this.stats.totalWorkMs+=elapsed;this.stats.maxWorkMs=Math.max(this.stats.maxWorkMs,elapsed);
        }
        createView(record) {
            const doc=this.win.document, card=make(doc,'article','card');card.dataset.signal=record.id;
            const head=make(doc,'div','head'), name=make(doc,'div','name'), stock=make(doc,'span','stock','ST'), ticker=make(doc,'span','ticker');name.append(stock,ticker);
            const label=make(doc,'span','label'), open=make(doc,'span','open'), close=make(doc,'span','close');
            const createAction=(action,caption,title)=>{
                const button=make(doc,'button',action,caption);
                button.type='button';button.title=title;
                button.addEventListener('click',event=>this.act(record.id,action,event));
                return button;
            };
            const chart=createAction('chart','📈','Spread history'), menu=createAction('menu','⋮','More actions');
            head.append(name,label,open,close,chart,menu);
            const table=make(doc,'table','exchange-info');
            table.createTBody();
            const live=make(doc,'div','live'),liveValue=make(doc,'strong','atl-value');
            live.append(make(doc,'span','','Live spread'),liveValue);
            const actions=make(doc,'div','actions'),age=make(doc,'span','age');
            const copy=createAction('copy','Copy to Form','Copy to Form');
            const fast=createAction('fast','⚡ Fast Trade','Fast Trade');
            actions.append(copy,fast,age);card.append(head,table,live,actions);
            const openHistory=event=>this.act(record.id,'history',event);
            return {card,stock,ticker,label,open,close,chart,menu,table,openHistory,live,liveValue,age,fast,copy};
        }
        render() {
            if(!this.win || this.win.closed)return;
            const records=[...this.records.values()].sort((a,b)=>b.sequence-a.sequence).slice(0,MAX_CARDS), kept=new Set(records.map(r=>r.id));
            for(const [id,view] of this.views)if(!kept.has(id)){view.card.remove();this.views.delete(id);}
            for(let i=0;i<records.length;i++){
                const record=records[i],d=record.data;let v=this.views.get(record.id);
                if(!v){v=this.createView(record);this.views.set(record.id,v);}
                if(this.list.children[i]!==v.card)this.list.insertBefore(v.card,this.list.children[i]||null);
                text(v.ticker,d.coin);hidden(v.stock,!d.stock);
                text(v.label,d.label);text(v.open,d.open);text(v.close,d.close);hidden(v.close,!d.close);
                hidden(v.chart,!available(actionButton(record.node,'chart')));
                hidden(v.menu,!available(actionButton(record.node,'menu')));
                paintTable(v.table,record.node,v.openHistory);
                hidden(v.live,d.liveValue==null);text(v.liveValue,d.liveValue || '—');
                v.liveValue.toggleAttribute('data-negative',numeric(d.liveValue)<0);
                if(v.live.dataset.state!==d.liveState)v.live.dataset.state=d.liveState || 'none';
                if(v.live.title!==d.liveTitle)v.live.title=d.liveTitle;
            }
            text(this.count,records.length===this.records.size?records.length:records.length+' / '+this.records.size);
            hidden(this.empty,records.length>0);this.paintAges();this.stats.updates++;
        }
        paintAges() {
            if(!this.win || this.win.closed)return;
            const now=mono();
            for(const record of this.records.values()){
                const v=this.views.get(record.id);if(!v)continue;
                const age=this.age(record,now),expired=age!==null && age>=120, blocked=expired||this.suspended||this.handoff!==null;
                text(v.age,age===null?(record.data.ageText||'—'):Math.floor(age)+' s');
                if(v.card.classList.contains('expired')!==expired)v.card.classList.toggle('expired',expired);
                if(v.fast.disabled!==(!record.data.fast||blocked))v.fast.disabled=!record.data.fast||blocked;
                if(v.copy.disabled!==(!record.data.copy||blocked))v.copy.disabled=!record.data.copy||blocked;
            }
        }
        resolveAction(id, action) {
            const record=[...this.records.values()].find(r=>r.id===id), data=record&&readCard(record.node);
            const age=record?this.age(record):null, button=data&&actionButton(record.node,action);
            return this.suspended || !record || !data || data.key!==record.data.key || age!==null&&age>=120 || !available(button)?null:button;
        }
        rejectAction(message='Сигнал змінився, зник або недоступний. Список оновлено — перевір його перед дією.') {
            this.stats.blocked++;text(this.message,message);hidden(this.message,false);this.refresh();
        }
        cancelHandoff() {
            const operation=this.handoff;this.handoff=null;
            try{if(operation)operation.win.clearTimeout(operation.timer);}catch{}
        }
        focusThenFast(id) {
            const operation={id,win:this.win,deadline:mono()+1200,timer:null};this.handoff=operation;this.paintAges();
            // The site's Fast Trade first calls window.confirm(). Background
            // dialogs can return false silently, so activate the source first.
            try{window.focus();}catch{
                this.cancelHandoff();this.rejectAction('Не вдалося відкрити вкладку термінала. Відкрий її та повтори натискання.');return;
            }
            const finish=()=>{
                if(this.handoff!==operation)return;
                if(!this.win || this.win!==operation.win || this.win.closed){this.cancelHandoff();return;}
                if(!document.hasFocus() || document.hidden){
                    if(mono()>=operation.deadline){
                        this.cancelHandoff();this.stats.focusTimeouts++;
                        this.rejectAction('Вкладка термінала не стала активною. Відкрий її та повтори натискання.');
                    }else operation.timer=operation.win.setTimeout(finish,25);
                    return;
                }
                this.handoff=null;operation.timer=null;
                // Focus can trigger a native refresh. Validate the original
                // signal again; never retry the trading action automatically.
                const button=this.resolveAction(id,'fast');
                if(!button){this.rejectAction();return;}
                this.paintAges();button.click();this.stats.actions++;this.schedule();
            };
            operation.timer=operation.win.setTimeout(finish,0);
        }
        act(id, action, event) {
            if(!this.win || this.win.closed || !event.isTrusted || this.handoff || mono()-this.lastAction<800)return;
            const button=this.resolveAction(id,action);
            if(!button){this.rejectAction();window.focus();return;}
            this.lastAction=mono();hidden(this.message,true);
            if(action==='fast'){this.focusThenFast(id);return;}
            // Copy keeps its working immediate native-handler path.
            button.click();this.stats.actions++;
            window.focus();this.schedule();
        }
        stop() {
            this.cancelHandoff();
            try{if(this.win){this.win.clearTimeout(this.pending);this.win.clearInterval(this.pulse);}}catch{}
            this.signalObserver?.disconnect();this.mountObserver?.disconnect();this.signalObserver=null;this.mountObserver=null;
            this.pending=null;this.pulse=null;this.mounts=[];this.records.clear();this.views.clear();this.win=null;
            this.list=this.empty=this.message=this.count=null;
            this.launcher.setAttribute('aria-pressed','false');
        }
        close() {const w=this.win;this.stop();if(w&&!w.closed)w.close();}
        diagnostics() {return {version:VERSION,open:!!this.win&&!this.win.closed,sourceCards:this.records.size,shown:this.views.size,
            observers:!!this.signalObserver,timer:this.pulse!==null,pending:this.pending!==null,handoff:this.handoff!==null,suspended:this.suspended,
            ...this.stats,meanWorkMs:this.stats.scans?this.stats.totalWorkMs/this.stats.scans:0};}
    }
    return new SignalPiP();
    };
    const terminalRoundFeeRates = Object.freeze({
        BINANCE: 0.045,
        BYBIT: 0.055,
        BINGX: 0.05,
        KUCOIN: 0.06,
        BITGET: 0.06,
        GATEIO: 0.05,
        MEXC: 0.08,
        ASTERDEX: 0.04,
        ASTER: 0.04,
        OKX: 0.045,
        WHITEBIT: 0.039
    });
    function greatestCommonDivisor(left, right) {

        left = Math.abs(Math.round(left));
        right = Math.abs(Math.round(right));

        while (right > 0) {
            const remainder = left % right;
            left = right;
            right = remainder;
        }

        return left || 1;
    }
    function fundingCycleHours(interval1, interval2) {

        const first = Number(interval1);
        const second = Number(interval2);

        if (!Number.isFinite(first) || first <= 0 ||
            !Number.isFinite(second) || second <= 0) {
            return null;
        }

        // Funding intervals currently arrive as whole hours. Work in minutes
        // so the calculation remains correct if a half-hour product appears.
        const firstMinutes = Math.round(first * 60);
        const secondMinutes = Math.round(second * 60);
        const cycleMinutes = Math.min(
            24 * 60,
            Math.abs(firstMinutes * secondMinutes) /
                greatestCommonDivisor(firstMinutes, secondMinutes)
        );

        return cycleMinutes / 60;
    }
    function fundingSignedRate(rate, side) {

        const value = Number(rate);

        if (!Number.isFinite(value))
            return null;

        // Positive funding is paid by longs to shorts; negative funding is
        // paid by shorts to longs. A positive result is always user benefit.
        return cleanText(side).toUpperCase() === "SHORT"
            ? value
            : -value;
    }
    function positionNotional(position, prices) {

        const size = Number(position?.size);

        if (!Number.isFinite(size) || Math.abs(size) <= 0)
            return null;

        const ask = Number(prices?.ask);
        const bid = Number(prices?.bid);
        const positionPrice = Number(position?.price);
        const markPrice = Number.isFinite(ask) && Number.isFinite(bid)
            ? (ask + bid) / 2
            : positionPrice;

        return Number.isFinite(markPrice) && markPrice > 0
            ? Math.abs(size) * markPrice
            : null;
    }
    function calculateFundingDelta(input) {

        const rate1 = fundingSignedRate(input?.fund1?.rate, input?.side1);
        const rate2 = fundingSignedRate(input?.fund2?.rate, input?.side2);

        if (rate1 === null || rate2 === null)
            return null;

        const interval1 = Number(input?.fund1?.fundingIntervalHours);
        const interval2 = Number(input?.fund2?.fundingIntervalHours);
        const cycleHours = fundingCycleHours(interval1, interval2);
        const multiplier1 = cycleHours && interval1 > 0
            ? cycleHours / interval1
            : 1;
        const multiplier2 = cycleHours && interval2 > 0
            ? cycleHours / interval2
            : 1;
        const percent = rate1 * multiplier1 + rate2 * multiplier2;
        const notional1 = Number(input?.notional1);
        const notional2 = Number(input?.notional2);
        const amount1 = Number.isFinite(notional1)
            ? notional1 * rate1 * 0.01 * multiplier1
            : null;
        const amount2 = Number.isFinite(notional2)
            ? notional2 * rate2 * 0.01 * multiplier2
            : null;
        const amount = amount1 !== null && amount2 !== null
            ? amount1 + amount2
            : null;

        return {
            percent,
            amount,
            cycleHours,
            interval1: Number.isFinite(interval1) && interval1 > 0
                ? interval1
                : null,
            interval2: Number.isFinite(interval2) && interval2 > 0
                ? interval2
                : null,
            intervalMismatch: Number.isFinite(interval1) &&
                Number.isFinite(interval2) &&
                interval1 > 0 && interval2 > 0 && interval1 !== interval2,
            nextPercent: rate1 + rate2
        };
    }
    function normalizeDisplayNumber(value, digits) {

        if (!Number.isFinite(value))
            return value;

        return Math.abs(value) < Math.pow(10, -digits) / 2
            ? 0
            : value;
    }
    function formatSignedNumber(value, digits) {

        if (!Number.isFinite(value))
            return "—";

        const rounded = normalizeDisplayNumber(value, digits);

        return (rounded > 0 ? "+" : "") + rounded.toFixed(digits);
    }
    function terminalPriceMove(entry, quote, side) {
        const first = Number(entry);
        const latest = Number(quote);
        if (!(first > 0) || !(latest > 0) || !["LONG", "SHORT"].includes(side))
            return null;
        return (latest / first - 1) * 100 * (side === "SHORT" ? -1 : 1);
    }
    function fundingHistoryLeg(records, now) {
        const settlements = new Map();
        for (const record of Array.isArray(records) ? records : []) {
            if (record?.time == null || !cleanText(record.rate)) continue;
            const time = Number(record.time);
            const rate = Number(record.rate);
            if (!Number.isFinite(time) || time <= 0 || time > now || !Number.isFinite(rate)) continue;
            // Match the site's regular row. Additional same-hour settlements and
            // separately rendered dividends are outside this funding total.
            const hour = Math.round(time / fundingHourMs);
            if (!settlements.has(hour)) settlements.set(hour, { time, rate });
        }
        return [...settlements.values()].sort((left, right) => left.time - right.time);
    }
    function historicalFundingTotals(legs, shortFirst, now) {
        const totals = new Map();
        if (legs.every(leg => leg.length === 0)) return totals;
        for (const hours of fundingHistoryHours) {
            const start = now - hours * fundingHourMs;
            const sums = legs.map(leg => {
                if (leg.length === 0) return 0;
                const first = leg[0];
                const last = leg.at(-1);
                const previous = leg.at(-2);
                if (!previous || first.time > start) return null;
                const cadence = last.time - previous.time;
                // Distinguish a slow settlement cycle from a stale feed.
                if (now - last.time > cadence + fundingHourMs) return null;
                return leg.reduce((sum, item) => item.time > start ? sum + item.rate : sum, 0);
            });
            if (sums.every(Number.isFinite))
                totals.set(hours, (shortFirst ? sums[0] - sums[1] : sums[1] - sums[0]) * 100);
        }
        return totals;
    }
    // Shared by the Terminal bridge and the standalone OrangeMonkey script.
    // The host chooses the palette. No card reads, reparenting or per-frame work.
    function terminalSectionCss(scope, light, graphite) {
        const root = "html.atd-sectioned-cards";
        const card = root + " " + scope;
        const fields = "html " + scope + ">.editable-fields";
        const popup = fields + ">:is(.grid-panel,.grid-ladder)";
        return `
        html:not(.atd-sectioned-cards) ${scope} .atd-prot-levels button :is(svg,span) {display:none}
        html:not(.atd-sectioned-cards) ${scope} .atd-prot-levels b {font:inherit}
        html:not(.atd-sectioned-cards) ${scope} .atd-prot-levels b::before {content:"🎯 "}
        html:not(.atd-sectioned-cards) ${scope} .atd-prot-levels button+button b::before {content:"🏁 "}
        html:not(.atd-sectioned-cards) ${scope} .atd-prot-levels b::after {content:" ▾"}
        html:not(.atd-sectioned-cards) ${scope} .atd-protection-bar .atd-prot-levels {
            width:min(100%,var(--atd-close-field-width,119px));
        }
        /* The native Grid controls use the same palette in both layouts. */
        html ${scope} {
            --atc-bg:#11192a;--atc-panel:#192337;--atc-field:#111b2d;--atc-bg-idle:#060912;--atc-panel-idle:#101728;
            --atc-entry:#ceb7ed;
            --atc-text:#f3f6fb;--atc-muted:#b5c1d3;--atc-quiet:#97a8c5;--atc-line:#2c394e;--atc-border:#40506a;
            --atc-accent:#92b9ff;--atc-up:#70daad;--atc-down:#ff9298;--atc-warn:#f3bc76;--atc-badge-bg:#212e45;
            --atc-active-bg:#21395a;--atc-active-border:#426089;--atc-disabled:#96a6bf;
        }
        html${light} ${scope} {
            --atc-bg:#fff;--atc-panel:#eff0f1;--atc-field:#fdfdfd;--atc-bg-idle:#e5e7e9;--atc-panel-idle:#dcdfe2;
            --atc-entry:#703e8d;
            --atc-text:#14191e;--atc-muted:#353c45;--atc-quiet:#525962;--atc-line:#c7cbcf;--atc-border:#7b818a;
            --atc-accent:#1957a1;--atc-up:#08693f;--atc-down:#b2253c;--atc-warn:#874a00;--atc-badge-bg:#eff0f1;
            --atc-active-bg:#e6effc;--atc-active-border:#6586b5;--atc-disabled:#6d767e;
        }
        html${graphite} ${scope} {
            --atc-bg:#282725;--atc-panel:#1e1e1d;--atc-field:#302f2d;--atc-bg-idle:#191918;--atc-panel-idle:#141413;
            --atc-entry:#d5b3e8;
            --atc-text:#f0eee9;--atc-muted:#c8c5bf;--atc-quiet:#aaa8a2;--atc-line:#41403d;--atc-border:#555451;
            --atc-accent:#e3c69c;--atc-up:#7cdb9b;--atc-down:#ff8e8c;--atc-warn:#ffc267;--atc-badge-bg:#383733;
            --atc-active-bg:#40372d;--atc-active-border:#806b50;--atc-disabled:#898a85;
        }
        ${root}${light} ${scope} {color-scheme:light}
        ${root}${graphite} ${scope} {color-scheme:dark}
        ${card} {
            --atd-terminal-fee-width:80px;
            --atd-classic-background:var(--atc-bg);--atd-classic-panel-background:var(--atc-panel);
            --atd-classic-idle-background:var(--atc-bg-idle);--atd-classic-idle-panel:var(--atc-panel-idle);
            --atd-classic-text:var(--atc-text);--atd-classic-muted:var(--atc-muted);--atd-classic-entry:var(--atc-entry);
            --atd-classic-border:var(--atc-border);--atd-classic-field-background:var(--atc-field);
            --atd-classic-protection-active-background:var(--atc-active-bg);
            --atd-classic-protection-active-border:var(--atc-active-border);--atd-classic-protection-active-text:var(--atc-accent);
            --atdw-history-open:var(--atc-up);--atdw-history-close:var(--atc-down);--atdw-history-label:var(--atc-muted);
            --bg-input:var(--atc-field);--bg-card:var(--atc-bg);--bg-muted:var(--atc-panel);
            --text-primary:var(--atc-text);--text-secondary:var(--atc-muted);--text-hint:var(--atc-quiet);
            --border-medium:var(--atc-border);--border-light:var(--atc-line);
            --profit-color:var(--atc-up);--loss-color:var(--atc-down);--spread-color:var(--atc-accent);
            background:var(--atd-classic-surface,var(--atc-bg))!important;color:var(--atc-text)!important;
            border-radius:14px!important;font-family:"Segoe UI",sans-serif!important;
        }
        ${card}:is(.not-active,.atd-trade-idle) {
            --atd-classic-surface:var(--atc-bg-idle);--atd-classic-panel-surface:var(--atc-panel-idle);
        }
        ${card} :is(.editable-fields,.trade-chart) {
            background:var(--atd-classic-panel-surface,var(--atc-panel))!important;
            border-color:transparent!important;border-radius:9px!important;
        }
        ${card} .exhange-price-info {
            background:var(--atd-classic-surface,var(--atc-bg))!important;border-color:transparent!important;color:var(--atc-text)!important;
        }
        ${card} .trade-details>p>strong {color:var(--atc-text)!important;font-weight:700}
        ${card} .trade-details>p:first-child>:is(.atd-round-fee-badge,.abp-fee) {
            background:var(--atc-badge-bg)!important;border:0!important;color:var(--atc-text)!important;
            border-radius:4px;font-weight:600;gap:4px;padding-inline:6px;
        }
        ${card} .trade-details>p:first-child>.atd-round-fee-badge::before {
            display:inline;content:"Fee";font:500 11px/1 "Segoe UI",sans-serif;color:var(--atc-muted);
        }
        ${card} .trade-details>p>button:is(.pin-button,.card-share-button,.at-card-fold,.copy-mark.offer) {
            background-color:var(--atc-badge-bg)!important;color:var(--atc-muted)!important;
            border:1px solid var(--atc-border)!important;border-radius:4px;
        }
        ${card} .trade-details>p>button:is(.pin-button,.card-share-button,.at-card-fold,.copy-mark.offer):is(:hover,:focus-visible,[aria-pressed=true],.pinned) {
            background-color:var(--atc-active-bg)!important;color:var(--atc-accent)!important;border-color:var(--atc-active-border)!important;
        }
        ${card} .arbitrage-info :is(.long,.short) {font-weight:600}
        ${card} .arbitrage-info a {text-decoration:none}
        ${card} .arbitrage-info a:hover {text-decoration:underline}
        ${card} .editable-fields :is(.field-group>label:first-child,.tick-label,.atd-protection-bar>span,select.close-mode:not(.be)),
        ${card} .editable-fields .field-group label strong {
            color:var(--atc-muted)!important;font-weight:600!important;
        }
        ${card} .editable-fields label:has(>select.close-mode) {position:relative}
        ${card} .editable-fields label>select.close-mode {
            appearance:none!important;box-sizing:border-box;width:100%;padding:0 11px 0 0!important;
            font:600 11.5px/1.4 "Segoe UI",sans-serif!important;
        }
        ${card} .editable-fields label:has(>select.close-mode)::after {
            content:"";position:absolute;right:2px;top:50%;width:5px;height:5px;pointer-events:none;
            border-right:1.5px solid;border-bottom:1.5px solid;transform:translateY(-70%) rotate(45deg);
        }
        ${card} .editable-fields .field-group input:is([type=text],[type=number]):not(.grid-value,.be-value,[data-abp-zero],[data-atd-zero],.invalid,[aria-invalid=true]) {
            color:var(--atc-text)!important;background:var(--atc-field)!important;
            border:1px solid var(--atc-border)!important;border-radius:4px;font-weight:550;
        }
        ${card} .editable-fields .field-group input.be-value {
            color:var(--atc-warn)!important;border-color:var(--atc-warn)!important;
            background:color-mix(in srgb,var(--atc-warn) 12%,var(--atc-field))!important;
        }
        html ${scope}.atd-classic-order-monitor .editable-fields .field-group.atd-classic-max-orders input[data-atd-zero],
        html ${scope} .editable-fields .field-group input[data-field=maxOrderCount][data-abp-zero] {
            background:var(--at-zero-bg,#4a391d)!important;color:var(--at-zero-text,#ffda8a)!important;
            border-color:var(--at-zero-edge,#dba340)!important;box-shadow:inset 3px 0 var(--at-zero-edge,#dba340)!important;
            font-weight:700!important;
        }
        html[data-theme="light"]:not([data-abp-night]):not([data-atd-palette="dark"]):not([data-atd-palette="blue"]) ${scope} {
            --at-zero-bg:#fff1cc;--at-zero-text:#774200;--at-zero-edge:#a86b0b;
        }
        ${card} .editable-fields .field-group input:focus-visible {
            outline:2px solid var(--atc-accent);outline-offset:1px;
        }
        ${card} .editable-fields .sizes-fields {border-color:var(--atc-line)!important}
        ${card} .editable-fields .allowed-size-row :is(.atdw-terminal-allowed,.success) {color:var(--atc-muted)!important}
        ${card} .editable-fields .atdw-allowed-current {color:var(--atc-text);font-weight:650}
        ${card} .editable-fields .field-group .save-btn {
            color:var(--atc-up)!important;background:color-mix(in srgb,var(--atc-up) 12%,var(--atc-panel))!important;
            border:1px solid color-mix(in srgb,var(--atc-up) 56%,var(--atc-panel))!important;border-radius:4px;
        }
        ${card} .editable-fields .field-group .save-btn:disabled {
            color:var(--atc-disabled)!important;opacity:1!important;background:transparent!important;border-color:transparent!important;
        }
        ${card} :is(.count-step-btn,.size-scale-btn,.atd-protection-bar button,.spread-history-bar button,.leverage-btn:not(.save,.cancel),.auto-chip-btn:not(.active,.pending)),
        ${card} .exhange-price-info td>button:not(.active) {
            color:var(--atc-text)!important;background:var(--atc-field)!important;
            border:1px solid var(--atc-border)!important;border-radius:4px;box-shadow:none;
        }
        ${card} .editable-fields :is(.botside-long,.botside-short,.auto-chip-btn.active:not(.pending)) {
            padding:3px 8px;box-sizing:border-box;border-radius:5px;font-weight:700;line-height:16px;
            background:color-mix(in srgb,currentColor 10%,var(--atc-field))!important;
            border:1px solid color-mix(in srgb,currentColor 40%,var(--atc-field))!important;box-shadow:none;
        }
        ${card} .editable-fields :is(.botside-long,.auto-chip-btn.active:not(.pending)) {color:var(--atc-up)!important}
        ${card} .editable-fields .botside-short {color:var(--atc-down)!important}
        ${card} .editable-fields .auto-chip-btn:not(.pending) .auto-check {
            background:var(--atc-disabled);width:22px;height:13px;border-radius:9px;font-size:0;justify-content:flex-start;
        }
        ${card} .editable-fields .auto-chip-btn:not(.pending) .auto-check::before {
            content:"";width:9px;height:9px;margin-inline:2px;border-radius:50%;background:var(--atc-field);
        }
        ${card} .editable-fields .auto-chip-btn.active:not(.pending) .auto-check {
            background:var(--atc-up);justify-content:flex-end;
        }
        ${card} .editable-fields .field-group .trade-btn {
            border:1px solid color-mix(in srgb,currentColor 42%,var(--atc-panel))!important;
            background:color-mix(in srgb,currentColor 9%,var(--atc-field))!important;box-shadow:none;
            border-radius:4px;font-weight:600;min-height:24px;
        }
        ${card} .trade-btn.start {color:var(--atc-up)!important}
        ${card} .trade-btn.stop {color:var(--atc-down)!important}
        ${card} .trade-btn.restart {color:var(--atc-accent)!important}
        ${card} .editable-fields .field-group .trade-btn:disabled {
            color:var(--atc-quiet)!important;opacity:.82;background:var(--atc-badge-bg)!important;border-color:var(--atc-line)!important;
        }
        ${card} :is(.count-step-btn,.size-scale-btn,.trade-btn,.atd-protection-bar button,.spread-history-bar button):enabled:hover {
            border-color:currentColor!important;box-shadow:inset 0 0 0 1px currentColor;
        }
        ${card} .atd-prot-levels {container:atc-levels / inline-size;width:100%;gap:4px;min-width:0}
        ${card} .atd-protection-bar .atd-prot-levels button {
            display:inline-flex;align-items:center;justify-content:center;gap:3px;min-width:0;
            height:26px;padding:0 2px;line-height:1;cursor:pointer;
        }
        ${card} .atd-prot-levels svg {
            width:15px;height:15px;flex:none;stroke:currentColor;fill:none;stroke-width:2.35;
            stroke-linecap:round;stroke-linejoin:round;color:var(--atc-up);
        }
        ${card} .atd-prot-levels button+button svg {color:var(--atc-down)}
        ${card} .atd-prot-levels button>span {font:500 11px/1 "Segoe UI",sans-serif;color:var(--atc-muted)}
        ${card} .atd-prot-levels button>b {font:700 12px/1 "Segoe UI",sans-serif}
        ${card} .atd-prot-levels button::after {
            content:"";width:5px;height:5px;border-right:1.5px solid;border-bottom:1.5px solid;
            transform:translateY(-1px) rotate(45deg);color:var(--atc-muted);margin:0 1px;flex:none;
        }
        ${card} .atd-prot-levels button[data-warn] {
            background:color-mix(in srgb,var(--atc-warn) 12%,var(--atc-field))!important;
            color:var(--atc-warn)!important;border-color:currentColor!important;
        }
        ${card} .atd-prot-levels button:disabled {opacity:.7;cursor:default}
        @container atc-levels (min-width:165px) {
            ${card} .atd-protection-bar .atd-prot-levels button:not([data-warn]) {gap:5px}
            ${card} .atd-prot-levels button>span {font-size:12px}
            ${card} .atd-prot-levels svg {width:17px;height:17px}
        }
        @container atc-levels (max-width:180px) {
            ${card} .atd-prot-levels button[data-warn]::after {display:none}
        }
        @container atc-levels (max-width:164px) {
            ${card} .atd-protection-bar .atd-prot-levels button {gap:2px}
        }
        @container atc-levels (max-width:149px) {
            ${card} .atd-prot-levels button>span {display:none}
            ${card} .atd-prot-levels button[data-warn]::after {display:block}
        }
        ${card} .atd-prot-more {font-size:12px!important;color:var(--atc-muted)!important}
        ${card} .close-profile-toggle>svg {display:none}
        ${card} .editable-fields .field-group button.close-profile-toggle {
            font-size:0!important;color:var(--atc-accent)!important;
        }
        ${card} .close-profile-toggle::before {
            content:"";display:block;width:15px;height:15px;background:currentColor;
            mask:center/contain no-repeat url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round'%3E%3Ccircle cx='10.5' cy='13.5' r='8.5'/%3E%3Ccircle cx='10.5' cy='13.5' r='4'/%3E%3Cpath d='M10.5 13.5 21 3M17 3h4v4'/%3E%3C/svg%3E");
        }
        ${card} :is(.atd-funding-compact,.abp-funding) {
            background:transparent!important;border:0;border-bottom:1px solid var(--atc-line)!important;
            margin:0;padding:4px 2px;min-height:29px;box-sizing:border-box;font:600 12px/18px "Segoe UI",sans-serif;
        }
        ${card} :is(.atd-funding-title,.abp-funding>:first-child) {color:var(--atc-text)!important;font-weight:600}
        ${card} .atd-funding-net.neutral {color:var(--atc-muted)!important}
        ${card} :is(.atd-funding-net.positive,.atd-terminal-move-row .positive,.atd-active-duration,.abp-elapsed,.profit,.trade-info .openSpread .value) {color:var(--atc-up)!important}
        ${card} :is(.atd-funding-net.negative,.atd-terminal-move-row .negative,.loss,.delete-card-link,.trade-info .closeSpread .value) {color:var(--atc-down)!important}
        ${card} .exhange-price-info table {color:var(--atc-text)!important;font-variant-numeric:tabular-nums!important}
        ${card} .exhange-price-info td.col1 {color:var(--atc-muted)!important}
        ${card} .exhange-price-info td.col2 {text-align:right}
        ${card} .exhange-price-info .leverage-read {justify-content:flex-end}
        ${card} .exhange-price-info td.pnl-cell:is(.profit,.loss):not(:empty) {
            border-radius:4px;background:color-mix(in srgb,currentColor 10%,var(--atc-bg))!important;
            font-weight:700!important;padding-inline:4px!important;
        }
        ${card} .exhange-price-info td.enterSpread {color:var(--atc-entry)!important}
        ${card} .exhange-price-info td.breakEven {color:var(--atc-text)!important}
        ${card} :is(.trade-chart .trade-info .label,.card-footer .started-at-timer,.leg-fee) {color:var(--atc-muted)!important}
        ${card} .trade-chart .trade-info {width:100%;font-size:13px!important;font-variant-numeric:tabular-nums}
        ${card} .trade-chart .trade-info td.value {display:table-cell;font-weight:600;text-align:right;min-width:0}
        ${card} .trade-chart .trade-info td.value:nth-child(2) {font-weight:700}
        ${card} .trade-chart .trade-info td.label {text-align:left}
        ${card} .trade-chart .trade-info td.label:not(:first-child) {padding-left:10px!important}
        ${card} .trade-chart .trade-info .spread-word {display:none}
        ${card} .spread-history-bar button {font:500 12px/1.3 "Segoe UI",sans-serif;padding:3px 7px}
        ${card} .card-footer {font-size:12px;color:var(--atc-muted)}
        ${card} .card-footer .started-at-timer {font-weight:500}

        /* Only the two native siblings float. The preview inside the editor
           stays in its scrollable content, with the actions always reachable. */
        ${fields}:has(>.grid-panel,>.grid-ladder) {position:relative;overflow:visible!important;z-index:8}
        ${fields}>.grid-row {min-height:24px;align-items:center}
        ${fields} .grid-off {color:var(--atc-muted)}
        ${fields} .grid-row .grid-toggle-btn,
        ${popup} :is(.grid-panel-actions button,.at-grid-close) {
            box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;
            height:23px;padding:0 8px!important;cursor:pointer;font:600 12px/1 "Segoe UI",sans-serif;
            background:var(--atc-field)!important;color:var(--atc-muted)!important;
            border:1px solid var(--atc-border)!important;border-radius:5px;box-shadow:none!important;
        }
        ${fields} .grid-row .grid-icon-btn {width:27px;padding:0!important}
        ${fields} .grid-row .grid-toggle-btn:is(:hover,:focus-visible,[aria-expanded=true]),
        ${popup} .at-grid-close:hover,${popup} .grid-panel-actions .save-btn:enabled {
            color:var(--atc-accent)!important;background:var(--atc-active-bg)!important;
            border-color:var(--atc-active-border)!important;
        }
        ${fields} .grid-row .grid-badge,${fields} .field-group input.grid-value {
            color:var(--atc-accent)!important;background:var(--atc-active-bg)!important;
            border:1px solid var(--atc-active-border)!important;box-shadow:none;opacity:1;
        }
        ${popup} {
            position:absolute!important;inset:auto 0!important;z-index:10;
            box-sizing:border-box;width:auto!important;max-height:min(var(--at-grid-height,520px),74dvh);overflow:auto!important;
            margin:var(--at-grid-offset,2px) 0 0!important;padding:12px!important;border-radius:10px;
            border:1px solid var(--atc-border)!important;background:var(--atc-bg)!important;
            color:var(--atc-text)!important;box-shadow:0 6px 24px #0004,0 1px 4px #0002;
            font:400 12px/1.35 "Segoe UI",sans-serif;font-variant-numeric:tabular-nums;
        }
        ${fields}>.grid-panel::before {content:none!important}
        ${fields}>.grid-ladder::before {content:"Grid ladder";display:block}
        ${fields}>.grid-ladder::before,${popup} .grid-panel-title {
            font:700 14px/20px "Segoe UI",sans-serif;color:var(--atc-text)!important;
            margin:0 26px 10px 0;
        }
        ${popup} .grid-panel-title span {
            display:block;color:var(--atc-muted)!important;margin:3px -23px 0 0;font:400 12px/1.35 "Segoe UI",sans-serif;
            text-wrap:balance;
        }
        ${popup} button.at-grid-close {
            position:absolute;right:8px;top:8px;width:26px;height:26px;font-size:17px;padding:0!important;
        }
        ${popup} .grid-panel-fields {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 10px}
        ${popup} label.grid-panel-field {
            color:var(--atc-muted)!important;background:none!important;border:0!important;
            width:auto;min-width:0;padding:0;gap:4px;font:600 12px/1.25 "Segoe UI",sans-serif;
        }
        ${popup} .grid-panel-field.grid-tone-entry {color:var(--atc-up)!important}
        ${popup} .grid-panel-field.grid-tone-exit {color:var(--atc-down)!important}
        ${popup} .grid-panel-field.grid-tone-floor {grid-column:1/-1}
        ${popup} .grid-panel-field .grid-help {color:var(--atc-muted);border-color:var(--atc-border)}
        ${popup} .grid-panel-field .grid-help:is(:hover,:focus-visible) {color:var(--atc-accent);border-color:currentColor}
        ${popup} .grid-panel-field input[data-grid-field] {
            box-sizing:border-box;min-width:0;width:100%!important;height:30px;padding:4px 8px;
            border:1px solid var(--atc-border)!important;border-radius:5px;
            color:var(--atc-text)!important;background:var(--atc-field)!important;font:600 13px "Segoe UI",sans-serif;
        }
        ${popup} .grid-panel-field input[data-grid-field]:focus {
            border-color:var(--atc-accent)!important;box-shadow:0 0 0 2px var(--atc-active-bg);
        }
        ${popup} :is(.grid-panel-invalid,.grid-panel-error,.grid-panel-warning,.grid-ladder-note) {
            color:var(--atc-down)!important;background:color-mix(in srgb,currentColor 9%,var(--atc-bg))!important;
            padding:6px 8px;margin-top:9px;border-radius:5px;font:600 12px/1.4 "Segoe UI",sans-serif;
        }
        ${popup} :is(.grid-panel-warning,.grid-ladder-note) {color:var(--atc-warn)!important}
        ${popup} .grid-panel-actions {
            position:sticky;bottom:-12px;margin:0 -12px -12px;padding:10px 12px 12px;gap:8px;
            background:var(--atc-bg)!important;
        }
        ${popup} .grid-panel-actions button {height:30px;flex:1;width:auto!important;opacity:1!important}
        ${popup} .grid-panel-actions button:disabled {cursor:not-allowed;color:var(--atc-disabled)!important;opacity:.7!important}
        ${popup} .grid-panel-actions .grid-remove-btn:enabled {color:var(--atc-down)!important}
        ${popup} .grid-panel-actions button:enabled:hover {border-color:currentColor!important}
        ${fields} .grid-ladder table {margin-top:8px;border:0;box-shadow:none}
        ${fields} .grid-ladder table :is(th,td) {
            background:var(--atc-panel)!important;border-color:var(--atc-line)!important;color:var(--atc-text)!important;
            font:500 12px/1.4 "Segoe UI",sans-serif;font-variant-numeric:tabular-nums;padding:4px 6px;
        }
        ${fields} .grid-ladder table :is(th,.is-floor td) {color:var(--atc-muted)!important}
        ${fields} .grid-ladder table td.grid-ladder-open {color:var(--atc-up)!important}
        ${fields} .grid-ladder table td.grid-ladder-close {color:var(--atc-down)!important}
        ${fields} .grid-ladder table :is(.is-open,.is-partial) td {background:var(--atc-active-bg)!important}
        ${fields} .grid-ladder table .is-next td {
            background:color-mix(in srgb,var(--atc-warn) 12%,var(--atc-bg))!important;color:var(--atc-warn)!important;
        }
        `;
    }

    const terminalProtectionBars = new WeakMap();
    let terminalProtectionId = 0;
    let terminalProtectionWidthObserver;
    const closeWidthFieldSelector = '.editable-fields input[data-field="closeSpread"]';

    function decorateTerminalProtection(card, tradeId) {
        const existing = terminalProtectionBars.get(card);
        if (existing && existing.tradeId === tradeId && existing.mounted()) {
            existing.syncTick();
            return;
        }
        existing?.remove();
        if (!HTMLElement.prototype.showPopover || !CSS.supports("position-area:bottom span-left")) return;
        const tif = card.querySelector(".editable-fields .protection-tif-seg");
        const tick = card.querySelector('.editable-fields input[data-field="tickIntervalMs"]');
        const panel = tick?.closest(".field-group");
        if (!tif || !panel || !panel.querySelector(".save-btn")) return;
        const levels = [...card.querySelectorAll(".editable-fields .protection-row>.protection-seg")];
        const labeled = label => levels.find(seg => cleanText(seg.parentElement.querySelector("label")?.textContent)
            .replace(/:$/, "").toLowerCase() === label);
        const open = labeled("prot. open"), close = labeled("prot. close");
        if (!open || !close) return; // Legacy single-level cards keep their native controls.

        const id = ++terminalProtectionId;
        const events = new AbortController();
        const on = (node, type, handler) => node.addEventListener(type, handler, {signal:events.signal});
        const bar = document.createElement("div");
        bar.className = "atd-protection-bar";
        bar.setAttribute("role", "group");
        bar.setAttribute("aria-label", "Protection");
        const caption = document.createElement("span");
        caption.textContent = "Protection:";
        bar.appendChild(caption);
        const typeRow = tif.parentElement;
        typeRow.classList.add("atd-tif-source");
        typeRow.appendChild(bar);
        function button(host, label) {
            const node = document.createElement("button");
            node.type = "button";
            node.setAttribute("aria-label", label);
            node.title = label;
            host.appendChild(node);
            return node;
        }
        const levelGroup = document.createElement("div");
        levelGroup.className = "atd-prot-levels";
        bar.appendChild(levelGroup);
        const closeField = card.querySelector(closeWidthFieldSelector);
        if (closeField) {
            // Read the native input's border box in CSS pixels, including at card zoom.
            // The whole grid shares one observer; quotes and tick edits need no measurements.
            terminalProtectionWidthObserver ??= new ResizeObserver(entries => {
                for (const entry of entries) {
                    const width = entry.borderBoxSize[0]?.inlineSize;
                    if (width > 0) entry.target.closest(".editable-fields")?.querySelector(".atd-prot-levels")
                        ?.style.setProperty("--atd-close-field-width", width + "px");
                }
            });
            terminalProtectionWidthObserver.observe(closeField, {box:"border-box"});
        }
        const buttons = [button(levelGroup, "Open protection"), button(levelGroup, "Close protection")];
        // Mount the icons once. Quotes and level changes must not replace a popover trigger.
        const levelValues = buttons.map((trigger, i) => {
            const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            icon.setAttribute("viewBox", "0 0 24 24");
            icon.setAttribute("aria-hidden", "true");
            const path = document.createElementNS(icon.namespaceURI, "path");
            path.setAttribute("d", "M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7" +
                (i === 0 ? "M2 12h13M10 7l5 5-5 5" : "M15 12H2M7 7l-5 5 5 5"));
            icon.append(path);
            const name = document.createElement("span");
            name.textContent = i === 0 ? "Open" : "Close";
            const value = document.createElement("b");
            trigger.append(icon, name, value);
            return value;
        });
        const more = button(bar, "Tick rate and protection type");
        more.className = "atd-prot-more";
        more.removeAttribute("title"); // Hover already opens the interactive settings.
        const popups = [open, close, panel];
        popups.forEach((popup, i) => {
            const trigger = i === 2 ? more : buttons[i];
            const anchor = "--atd-protection-" + id + "-" + i;
            trigger.style.setProperty("anchor-name", anchor);
            popup.style.setProperty("position-anchor", anchor);
            popup.popover = "auto";
            trigger.popoverTargetElement = popup;
            popup.classList.add(i === 2 ? "atd-tick-panel" : "atd-level-menu");
            if (i === 2) return;
            popup.parentElement.classList.add("atd-level-source");
            on(trigger, "keydown", event => {
                if (event.key !== "ArrowDown") return;
                event.preventDefault();
                if (!popup.matches(":popover-open")) popup.showPopover({source:trigger});
                popup.querySelector("button:not(:disabled)")?.focus();
            });
            on(popup, "click", event => {
                if (event.target.closest("button:not(:disabled)") && popup.matches(":popover-open")) {
                    popup.hidePopover();
                    trigger.focus({preventScroll:true});
                }
            });
            on(popup, "keydown", event => {
                const choices = [...popup.querySelectorAll("button:not(:disabled)")];
                const next = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
                if (!next || !choices.length) return;
                event.preventDefault();
                choices[(choices.indexOf(document.activeElement) + next + choices.length) % choices.length].focus();
            });
        });

        const modes = document.createElement("div");
        modes.className = "atd-tif-options";
        const modeLabel = document.createElement("span");
        modeLabel.textContent = "Protection type";
        const choices = document.createElement("div");
        modes.append(modeLabel, choices);
        panel.appendChild(modes);
        const modeButtons = ["FOK", "IOC"].map(name => {
            const node = button(choices, name);
            node.textContent = name;
            on(node, "click", () => {
                const source = [...tif.querySelectorAll("button")].find(b => b.textContent.trim() === name);
                if (source && !source.disabled && source.getAttribute("aria-disabled") !== "true") source.click();
            });
            return node;
        });
        let confirmedMode = "—";
        function syncTick() {
            const dirty = panel.querySelector(".save-btn:not(:disabled)") ? " *" : "";
            const label = confirmedMode + " · " + (tick.value || "—") + " ms" + dirty;
            if (more.textContent !== label) more.textContent = label;
        }
        function sync() {
            [open, close].forEach((seg, i) => {
                const level = seg.querySelector("button:is(.active,[aria-pressed=true])")?.textContent.trim() || "—";
                const trigger = buttons[i];
                if (levelValues[i].textContent !== level) levelValues[i].textContent = level;
                trigger.setAttribute("aria-label", (i === 0 ? "Open" : "Close") + " protection: " + level);
                trigger.toggleAttribute("data-warn", level === "Off" || level === "0" || level === "—");
                trigger.disabled = !seg.querySelector("button:not(:disabled):not([aria-disabled=true])");
            });
            let selected = "—";
            for (const node of modeButtons) {
                const source = [...tif.querySelectorAll("button")].find(b => b.textContent.trim() === node.textContent);
                const active = source?.matches(".active,[aria-pressed=true]") || false;
                if (active) selected = node.textContent;
                node.setAttribute("aria-pressed", String(active));
                node.disabled = !source || source.disabled || source.getAttribute("aria-disabled") === "true";
                node.title = source?.title || node.textContent;
            }
            confirmedMode = selected;
            syncTick();
        }
        const observer = new MutationObserver(sync);
        for (const source of [open, close, tif])
            observer.observe(source, {subtree:true,childList:true,attributes:true,attributeFilter:["class","disabled","aria-pressed","aria-disabled","title"]});
        observer.observe(panel.querySelector(".save-btn"), {attributes:true,attributeFilter:["disabled"]});
        on(tick, "input", syncTick);
        let timer = 0, pinned = false;
        const cancel = () => clearTimeout(timer);
        function leave() {
            cancel();
            timer = setTimeout(() => {
                if (!pinned && panel.matches(":popover-open") && !panel.matches(":hover,:focus-within") && !more.matches(":hover"))
                    panel.hidePopover();
            }, 180);
        }
        on(more, "pointerenter", event => {
            cancel();
            if (event.pointerType === "mouse" && !panel.matches(":popover-open")) panel.showPopover({source:more});
        });
        on(more, "click", event => {
            // Hover previews the panel. The first click keeps it open for editing.
            event.preventDefault();
            if (pinned && panel.matches(":popover-open")) panel.hidePopover();
            else { pinned = true; if (!panel.matches(":popover-open")) panel.showPopover({source:more}); }
        });
        on(panel, "toggle", () => { if (!panel.matches(":popover-open")) pinned = false; });
        on(more, "pointerleave", leave);
        on(panel, "pointerenter", cancel);
        on(panel, "pointerleave", leave);
        on(panel, "focusout", leave);
        // Only the source buttons and tick input perform edits. React remains
        // free to remount a row, lock a side or reject an update.
        terminalProtectionBars.set(card, {
            tradeId,
            mounted: () => bar.isConnected && tick.isConnected && tif.isConnected && open.isConnected && close.isConnected &&
                (closeField ? closeField.isConnected : !card.querySelector(closeWidthFieldSelector)),
            syncTick,
            remove() {
                cancel();events.abort();observer.disconnect();
                if (closeField) terminalProtectionWidthObserver.unobserve(closeField);
                for (const popup of popups) {
                    if (popup.matches(":popover-open")) popup.hidePopover();
                    popup.removeAttribute("popover");
                    popup.style.removeProperty("position-anchor");
                    popup.classList.remove("atd-tick-panel", "atd-level-menu");
                }
                open.parentElement?.classList.remove("atd-level-source");
                close.parentElement?.classList.remove("atd-level-source");
                typeRow.classList.remove("atd-tif-source");
                bar.remove();modes.remove();terminalProtectionBars.delete(card);
            }
        });
        sync();
    }
    const protectionCss = "            .trade-card.abp-compact .field-group.atd-level-source {display:contents!important;}\n            .abp-compact .atd-level-source>:not(.protection-seg),\n            .abp-compact .atd-tif-source>:not(.atd-protection-bar),\n            .abp-compact :is(.atd-level-menu,.atd-tick-panel)[popover]:not(:popover-open) {display:none!important;}\n            .abp-compact .atd-tif-source {container:atd-protection / inline-size;}\n            .abp-compact .atd-protection-bar {\n                display:grid;grid-template-columns:92px minmax(0,1fr) max-content;\n                align-items:center;gap:3px;width:100%;min-height:27px;\n            }\n            .abp-compact .atd-prot-levels {\n                grid-area:1 / 2;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px;\n                width:100%;\n            }\n            .abp-compact .atd-protection-bar>span {font-size:13px;font-weight:700;}\n            @container atd-protection (max-width:295px) {\n                .abp-compact .atd-protection-bar {grid-template-columns:minmax(0,1fr) max-content;}\n                .abp-compact .atd-prot-levels {grid-column:1;}\n                .abp-compact .atd-protection-bar>span {display:none;}\n            }\n            .abp-compact .atd-protection-bar button,.abp-compact .atd-tif-options button {\n                background:var(--atd-classic-field-background);color:var(--atd-classic-text);border:1px solid var(--atd-classic-border);\n                border-radius:5px;padding:2px 7px;margin:0;height:25px;font:600 13px/18px 'Segoe UI',sans-serif;\n                text-align:center;white-space:nowrap;cursor:pointer;\n            }\n            .abp-compact .atd-protection-bar button[data-warn] {color:var(--warning-color,#e6aa42);border-color:currentColor;}\n            .abp-compact .atd-protection-bar .atd-prot-more {grid-area:1 / -2;justify-self:end;}\n            /* These are original field rows in the top layer. Their menu surface\n               must outrank the transparent native field and segment styles. */\n            .trade-card.abp-compact .editable-fields :is(.atd-level-menu,.atd-tick-panel):popover-open {\n                position:fixed!important;inset:auto!important;position-area:bottom span-right;position-try-fallbacks:flip-block,flip-inline;\n                justify-self:start;align-self:start;margin:0!important;box-sizing:border-box;padding:5px!important;\n                background:var(--atd-classic-background)!important;color:var(--atd-classic-text)!important;\n                border:1px solid var(--atd-classic-border)!important;border-radius:7px!important;box-shadow:0 5px 16px #0005;\n            }\n            .trade-card.abp-compact .protection-seg.atd-level-menu:popover-open {\n                display:flex!important;flex-direction:column;gap:1px!important;width:max-content!important;min-width:66px!important;\n            }\n            .trade-card.abp-compact .protection-seg.atd-level-menu button {\n                width:100%!important;min-height:25px;margin:0!important;border:0!important;border-radius:4px!important;text-align:start;padding:3px 8px!important;\n            }\n            .abp-compact .atd-level-menu button:is(:hover,:focus-visible):not(:disabled) {background:var(--atd-classic-field-background)!important;}\n            .trade-card.abp-compact .editable-fields .field-group.atd-tick-panel:popover-open {\n                display:grid!important;grid-template-columns:max-content minmax(40px,1fr) auto 25px;\n                align-items:center;position-area:bottom span-left;justify-self:end;\n                width:256px;max-width:94vw;gap:7px!important;padding:10px!important;\n            }\n            .trade-card.abp-compact .field-group.atd-tick-panel>label:first-child {width:auto!important;}\n            .trade-card.abp-compact .field-group.atd-tick-panel>input[data-field=\"tickIntervalMs\"] {width:100%!important;}\n            .abp-compact .atd-tif-options {\n                grid-column:1/-1;display:grid;grid-template-columns:subgrid;align-items:center;\n                font-size:13px;font-weight:700;\n            }\n            .abp-compact .atd-tif-options>div {\n                grid-column:2/-1;display:grid;grid-template-columns:1fr 1fr;gap:4px;\n            }\n            .abp-compact .atd-tif-options button[aria-pressed=true] {\n                background:var(--atd-classic-protection-active-background);color:var(--atd-classic-protection-active-text);\n                border-color:var(--atd-classic-protection-active-border);\n            }\n";
    const cwmAudio = {
        "open": "data:audio/mpeg;base64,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VVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//vUZAAP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAETEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//vUZAAP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAETEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVNzIhTPTBFpOfGBfE/Kk7Uo0sEQHBkUQDwMiNUGNGlMMwCzM0KIi+HEJGtTmGSEDZhnA6EajDkAcGBQREMXBIkwEgASyBAwCyK47QTcSMVURJBY0BFCypQkJALQBcKRyQJess4MlC4CJolQFHLgF90nkeUrkzUIy34EIQBQqGgFmxAQQBGlDUwwhbcuYQh//vUZEcM8AAAaQAAAAgAAA0gAAABLVXabC1nEMAAADSAAAAERCQCl6hpAOYBRouKCqIoKIC0ykuUWEu0fEJaIC2VblNU40B6EhbbKmar3XI0VxmpOY09di02MLxRSJgBhC2aZC0VrLMWOzB/XFdZqCu1MFF1DkxUYw4aARPdfTEWPMEcuOQU+rrL0VOqoqioEmwgYg+pQxllTNWhuo/7ttgcloa6Fb1HFMVCka0iFb2EMhZc3rntMZwyNwnNYOuRbatyrUzE61hG5vU7L9PK67X3AgGBnkctuDot80NpjluA9b7O66zeMsa2+EOwt3HTeJ5XMdd3HbeB4XaeVl771uJMQU1FMy4xMDCqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqOgJ066HzhRgNKj0MHphwhGMS6YeJQBCpAChBmYuhmOl+guIahpwgDVq4B4gIzBVgkWxsAEGCeDBJgqAEBohIR5htBMChRYpPKeRIFixYBs6t5cAAvH2kQpAQoWpDTBC+Bihcps8g8BFjwYhbwbArijM8TgU0u0QnomwcxecmMKgZ59JwW8W8uD4oxkD3XS6J6LaS5ZZSmI413poEIIWqF4mZQHv0USonKFUQkpitSzedZLDLcUQXcwF3BN0nxysz44TGQLMyGWZCrbTcLuiLro7TeTu1ccJ5LOUYcaEO12bhvqSCkjtP57BUSEo5yjow80o+U5yH+/bUkdqmywochKpstpRLrLUnzkVkZcphIt1laolEy6aU0m4rAh6fZHy+kF+A+VqGq6sy0lVptTjJukBRVaq427YjO7nNyCQ16SDJxRApCNEk4gzRgIFB6s0AzBWC5Y8wAmgIOSDK4QHITUVBIYEApOJZltUZVBE8gMIPoScRECEAyh/hMg5hsjoDqFdL//vUZMGA+Xx2IwOZenAAAA0gAAABJgnUfy5l5cgAADSAAAAE4bZpGCchNhbSNEvDpAJhBA3wYojxIyIEyHyUBwDiJiZAxhXS6DyDUi6kIIcLiTIt5Si5Cyk/HiPUZ54EuN1QHEX4+ToL0QU2DjH6K8VBTktJ8f6BOpEqRZOY9UYZRfT8PIgpgnQeRonco0qaR2p84S/KdNHUiVQok8u1QXotp6HGS0fR2G2Tk7kPPE0kirFk5kyjDKL6fh5E5PVCDiTq8zqlDkSxo1PMbQolyyMzE3uCqTrYtoSfy4aVDCvFfS01aWaNBpGeyxIz2S8V9BhxX0s0aXUaFLSNBkjvZFZMQU1FMy4xMDCqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq",
        "close": "data:audio/mpeg;base64,//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTq1Tp0znyThuTWnzHgWTp7mLImqXGyYGuWGoTGiOGYJGKCJcKVmEEGKFGGBF8HRBIMw4sxYkHB0UC7hZBAA9qc5ctZ5cw41O9TnM5zOdTvc73OtTm07SO2j1o6OCCMZAJTSkzhMwjIg0GAxGol7zKk1rNIzUY0KNjDYo1IMxAMRfilZkQalGgxkAXEU0hyUOwu9Y7E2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VVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//PkZAAAAAGkAAAAAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV",
        "notify": "data:audio/mpeg;base64,//vQZAAP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAETEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/70mQAD/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABExBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//vSZAAP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAETEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+9JkAA/wAABpAAAACAAADSAAAAEAAAGkAAAAIAAANIAAAARMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/70mQAD/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABExBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//vSZAAP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAETEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+9JkAA/wAABpAAAACAAADSAAAAEAAAGkAAAAIAAANIAAAARMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/70mQAD/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABExBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//vSZAAP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAETEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+9JkAA/wAABpAAAACAAADSAAAAEAAAGkAAAAIAAANIAAAARMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/70mQAD/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABExBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//vSZAAP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAETEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+9JkAA/wAABpAAAACAAADSAAAAEAAAGkAAAAIAAANIAAAARMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/70GQAD/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABExBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+9JkAA/wAABpAAAACAAADSAAAAEAAAGkAAAAIAAANIAAAARMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/70mQAD/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABExBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//vSZAAP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAETEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+9JkAA/wAABpAAAACAAADSAAAAEAAAGkAAAAIAAANIAAAARMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/70mQAD/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABExBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//vSZAAP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAETEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVCabIplZeGlACaDOZisFkI6IlgZdGIwORHHTvaNN1QYwgtyKlGnlkBGmbfCRs4yGZhManYJi8DGp7SdlOZrR0GulQZgP5WzTnczNuus2SLDgTUMUsEzyBjFwwNDNY1cBDhVyOBGU6fOTOY+P/+9JkNY7wAAAAAAAACAAADSAAAAExaY6ULm9YCAAANIAAAAQUEk0WczBJMAydDj+aeLmkJRks2c6YmZFhjaGDTIEMot1m9n5upRgaZxwJmFA8wMeXDBZgyoGmGnsnTDm0iGMMhENZqayNJnjhf0dCExAtepWSkDWJDHBDCgjfTjLOz4zxx4b4kYtiaEAbxwUQ1BTLlTBPDeAjDgRwMbLIJrT8aDHEQMrMAkNYQSnMGRJjQCKAAYj6WfMyxDIQY0MyDNZSNUBPF0NstO2dNM4JkIyBNChGFQ9INAUBJcZQAaoY0etKAZrO1S1pmAlymHCsCAgQQkjJCzahzZUDRBQczTod9/KS3h///////fvpyFUGagMYESi4IT4Q+Ns+MgJM2BUACoEuMYQKcGGKxDsLBkagsqFLUaHg4ABQ6VSnELnJfmRVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVGAAACIqMVps3eiwIIiYumSw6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VVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//vSZAAP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAETEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+9JkAA/wAABpAAAACAAADSAAAAEAAAGkAAAAIAAANIAAAARMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/70mQAD/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABExBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//vSZAAP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAETEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+9JkAA/wAABpAAAACAAADSAAAAEAAAGkAAAAIAAANIAAAARMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/70mQAD/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABExBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//vSZAAP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAETEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+9JkAA/wAABpAAAACAAADSAAAAEAAAGkAAAAIAAANIAAAARMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/70mQAD/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABExBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//vSZAAP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAETEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+9JkAA/wAABpAAAACAAADSAAAAEAAAGkAAAAIAAANIAAAARMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/70GQAD/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABExBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+9JkAA/wAABpAAAACAAADSAAAAEAAAGkAAAAIAAANIAAAARMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/70mQAD/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABExBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//vSZAAP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAETEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+9JkAA/wAABpAAAACAAADSAAAAEAAAGkAAAAIAAANIAAAARMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/70mQAD/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABExBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//vSZAAP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAETEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+9JkAA/wAABpAAAACAAADSAAAAEAAAGkAAAAIAAANIAAAARMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/70mQAD/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABExBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//vSZAAP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAETEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+9JkAA/wAABpAAAACAAADSAAAAEAAAGkAAAAIAAANIAAAARMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/70mQAD/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABExBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//vSZAAP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAETEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVU=",
        "crash": "data:audio/mpeg;base64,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IQFiIYAhg5Q7SDkxEOgEELDJAFozkMCuL9p03uuC7CsTXYeQSpSJNI9ILDARJIBUjmWZaADQLoLtQHMKqsELTMPMA1gwMFaB//vUZDMP+hJ1JUt5wbAAAA0gAAABAAABpAAAACAAADSAAAAEaJYMt6p0lcz1lz6xV2W6IpI6oQgki1C2zzrlYKqsxZhru07AW8L/LvLQp/I1IJWltRdZW1aAGcFmk0DfAkILOUFmoBljDnHQCqNp8uE70vWFdBpzwwM4MgjWeHaWgltR/oNeVrUrvSmIyiXUL8tKeNvVhoAcahclsTrsFXM1WG5BH4cXctlcCDydrbrFiDjQDFGdPi3rAXESKYSv1pTbMpfyBYaetvExlFVwJjOm/UzLcakPQDIH+vP9JaSnkMNU7+14dqQ9NxWt2mlVPO/ctVb1aMx6RSmdlV+l4lVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV"
};
    const store = 'arbit-browser-pack-v1';
    const fundingHistoryHours = [4, 8, 16, 24, 48, 72], fundingHourMs = 3600000;
    const fundingAlertPercent = -0.5;
    const defaults = {sounds:true, funding:true, history:true, rows:'askbid', autosave:false,
        night:false, sectionedCards:false, density:true, timer:true, fees:true, outline:true, outlineRunning:true, zeroLimit:true, logout:true, compact:true, live:true, pip:true,
        depth:1000, venues:{}, position:{x:1,y:.55}};
    function readSettings() {
        let saved;
        try { saved = JSON.parse(localStorage.getItem(store)) || {}; } catch { saved = {}; }
        const value = {...defaults};
        for (const key of Object.keys(defaults))
            if (typeof defaults[key] === 'boolean' && typeof saved[key] === 'boolean') value[key] = saved[key];
        if (['askbid','move','off'].includes(saved.rows)) value.rows = saved.rows;
        if (Number.isFinite(saved.depth) && saved.depth >= 1 && saved.depth <= 1000000) value.depth = saved.depth;
        value.venues = Object.fromEntries(market.VENUES.map(v => [v, saved.venues?.[v] !== false]));
        if (['x','y'].every(k => Number.isFinite(saved.position?.[k]) && saved.position[k] >= 0 && saved.position[k] <= 1))
            value.position = saved.position;
        return value;
    }
    const settings = readSettings();
    function persist() { try { localStorage.setItem(store, JSON.stringify(settings)); } catch { notice('Браузер не дозволив зберегти налаштування.'); } }
    const cleanText = value => String(value ?? '').replace(/\s+/g,' ').trim();
    function node(tag, cls, text) {
        const el=document.createElement(tag);
        if (cls) el.className=cls;
        if (text != null) el.textContent=text;
        if (tag==='button') el.type='button';
        return el;
    }
    function setText(el, value) { if (el.textContent !== value) el.textContent=value; }
    function numeric(value) {
        const match = cleanText(value).replace(/−/g,'-').replace(',','.').match(/^[≈~\s]*([+-]?(?:\d+(?:\.\d+)?|\.\d+))/);
        return match ? Number(match[1]) : null;
    }
    function signalSymbol(el) {
        if (!el) return '';
        const clone=el.cloneNode(true);
        clone.querySelectorAll('.asset-badge,button,svg,[class*="delisting"],[class*="split-badge"],[class*="dividend-badge"]').forEach(n=>n.remove());
        return cleanText(clone.textContent).replace(/^ST:/i,'').toUpperCase();
    }
    function exchangeName(el) {
        if (!el) return '';
        const candidates=[el.querySelector('a')?.textContent,
            [...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join(' '),
            el.querySelector('img')?.alt,el.querySelector('img')?.title,el.textContent];
        for(const candidate of candidates){
            const name=cleanText(candidate).toUpperCase().replace(/[^A-Z0-9]/g,'').replace(/^GATE$/,'GATEIO').replace(/^ASTER$/,'ASTERDEX');
            if(market.VENUES.includes(name))return name;
        }
        return '';
    }
    function visibleSignal(card) {
        return card.isConnected && !card.closest('[hidden],.pane-hidden') && card.getClientRects().length>0;
    }
    function elementOf(n) { return n?.nodeType===1 ? n : n?.parentElement; }
    function includesNode(n, selector) {return n?.nodeType===1 && (n.matches(selector) || !!n.querySelector(selector));}
    function signalMutation(record) {
        const target=elementOf(record.target);
        return !!target?.closest('.signal-card') || record.type==='childList' &&
            [...record.addedNodes,...record.removedNodes].some(n=>includesNode(n,'.signal-card')) ||
            record.type==='attributes' && !!target?.querySelector('.signal-card');
    }

    // Keep one audio voice. Initial socket state, restored pages, old notifications
    // and changes in the number of displayed cards never enqueue playback.
    const voices = new Map();
    let audioContext, playing, preparing=false, coolUntil=0, audioEpoch=0;
    function unlockAudio() {
        if (!settings.sounds) return;
        const Ctor=window.AudioContext || window.webkitAudioContext;
        if (!Ctor) return;
        try { audioContext ??= new Ctor(); if(audioContext.state==='suspended') void audioContext.resume().catch(()=>{}); } catch {}
    }
    function silence() {
        audioEpoch++; preparing=false; coolUntil=0;
        if(playing) { try { playing.stop(); } catch {} playing=null; }
    }
    async function playSound(kind) {
        if (!settings.sounds || !audioContext || audioContext.state!=='running' || playing || preparing || performance.now()<coolUntil) return;
        const epoch=audioEpoch;
        preparing=true;
        try {
            if (!voices.has(kind)) {
                const bytes=Uint8Array.from(atob(cwmAudio[kind].split(',')[1]), c=>c.charCodeAt(0));
                voices.set(kind, audioContext.decodeAudioData(bytes.buffer));
            }
            const buffer=await voices.get(kind);
            if(epoch!==audioEpoch || !settings.sounds || audioContext.state!=='running') return;
            const source=audioContext.createBufferSource(), gain=audioContext.createGain();
            source.buffer=buffer; gain.gain.value=.5; source.connect(gain); gain.connect(audioContext.destination);
            source.onended=()=>{source.disconnect();gain.disconnect();if(playing===source)playing=null;};
            source.start();playing=source;coolUntil=performance.now()+900;
        } catch {voices.delete(kind);} finally { if(epoch===audioEpoch) preparing=false; }
    }
    document.addEventListener('pointerdown',e=>{if(e.isTrusted)unlockAudio();},{capture:true,passive:true});
    document.addEventListener('keydown',e=>{if(e.isTrusted)unlockAudio();},true);
    const amounts=new Map(), fundingPackets=new Map(), notified=new Set();
    let quietUntil=0, currentSocket=null, historyReply=null;
    function resetEvents() { amounts.clear(); notified.clear(); silence(); quietUntil=Date.now()+1400; }
    function endpointMatches(url, socket) {
        try {
            const endpoint=new URL(localStorage.getItem('endPoint'));
            if (socket) endpoint.protocol=endpoint.protocol==='https:'?'wss:':'ws:';
            return url.origin===endpoint.origin && (!socket || url.pathname.replace(/\/$/,'')===endpoint.pathname.replace(/\/$/,''));
        } catch {return false;}
    }
    function onPacket(packet) {
        if(location.pathname!=='/') return;
        if(packet.type==='FundingRate') {
            if(settings.funding && packet.id!=null) fundingPackets.set(String(packet.id),[packet.exch1,packet.exch2]);
            return;
        }
        if(!settings.sounds) return;
        if(packet.type==='Notification') {
            const ts=Number(packet.timestamp) || Date.parse(packet.timestamp);
            const at=ts<1e11 ? ts*1000 : ts;
            if (!Number.isFinite(at) || Math.abs(Date.now()-at)>10000 || Date.now()<quietUntil) return;
            const key=String(at)+'|'+String(packet.text).slice(0,160);
            if(notified.has(key))return;
            notified.add(key); if(notified.size>100)notified.delete(notified.values().next().value);
            void playSound('notify');return;
        }
        if(packet.type!=='ChangePositions' || packet.id==null || !('exch1' in packet) || !('exch2' in packet))return;
        const size = leg => leg==null ? 0 : leg.size!=null && Number.isFinite(Number(leg.size)) ? Math.abs(Number(leg.size)) : null;
        const a=size(packet.exch1), b=size(packet.exch2);
        if(a===null || b===null)return;
        const key=String(packet.id), amount=Math.max(a,b), last=amounts.get(key);
        amounts.set(key,amount);
        if(last===undefined || Date.now()<quietUntil || amount===last)return;
        void playSound(amount>last?'open':'close');
    }
    // Observe only the terminal's existing connection and its funding-history
    // response. Never subscribe, send packets or make another account request.
    try {
        const Socket=page.WebSocket;
        page.WebSocket=new Proxy(Socket,{construct(target,args,newTarget) {
            const socket=Reflect.construct(target,args,newTarget);
            if (!endpointMatches(new URL(socket.url || args[0],location.href),true))return socket;
            currentSocket=socket;resetEvents();fundingPackets.clear();
            socket.addEventListener('message',event=>{
                if(socket!==currentSocket || typeof event.data!=='string' || !(settings.sounds || settings.funding))return;
                if(!/"type"\s*:\s*"(?:ChangePositions|Notification|FundingRate)"/.test(event.data))return;
                try {onPacket(JSON.parse(event.data));} catch {}
            });
            socket.addEventListener('close',()=>{if(currentSocket===socket){currentSocket=null;resetEvents();fundingPackets.clear();}});
            return socket;
        }});
    } catch {}
    try {
        const original=page.fetch;
        page.fetch=function(resource,options) {
            const result=Reflect.apply(original,this,arguments);
            if(!settings.history)return result;
            try {
                const url=new URL(resource?.url ?? resource,location.href);
                if(!url.pathname.endsWith('/trading/getFundingHistory') || !endpointMatches(url,false) ||
                    String(options?.method || resource?.method || 'GET').toUpperCase()!=='GET')return result;
                const req={symbol:cleanText(url.searchParams.get('symbol1')).toUpperCase(),
                    pair:['exch1','exch2'].map(k=>cleanText(url.searchParams.get(k)).toUpperCase()), previous:document.querySelector('.fh-table')};
                historyReply=req;
                void result.then(response=>response.ok?response.clone().json():null).then(json=>{
                    if(historyReply!==req || !settings.history || !json?.answer)return;
                    req.now=Date.now();req.legs=[json.answer.leg1,json.answer.leg2].map(leg=>fundingHistoryLeg(leg,req.now));
                    queueHistory();
                }).catch(()=>{});
            } catch {}
            return result;
        };
    } catch {}
    const cardId=card=>card.dataset.cardId || card.querySelector('input[type=hidden]')?.value || card.id;
    const marketCache=new WeakMap(), danger=new WeakMap(), timers=new Map(), mounted=new Set(), dirty=new Set();
    let repaint=0, clock=0;
    function tableRows(card) {
        const table=card.querySelector('.exhange-price-info table');
        if(!table)return {};
        let map=marketCache.get(table);
        if(!map || map.sourceCount!==table.rows.length || !map.funding?.isConnected) {
            map={sourceCount:table.rows.length};
            for(const row of table.rows) {
                const label=cleanText(row.cells[0]?.textContent).replace(/[:\s]+$/,'').toLowerCase();
                if(label.startsWith('funding') && !label.startsWith('funding spread'))map.funding=row;
                else if(label.startsWith('next funding'))map.interval=row;
                else if(['ask','bid','price','size','orders'].includes(label))map[label]=row;
            }
            marketCache.set(table,map);
        }
        return map;
    }
    function owned(tag, cls, text) { const el=node(tag,cls,text);el.dataset.abpOwned='';return el; }
    function displayAfter(anchor, tag, cls) {
        const next=anchor.nextElementSibling;
        if(next?.classList.contains(cls))return next;
        const el=owned(tag,cls);anchor.after(el);return el;
    }
    function pairOf(card) {
        return [...card.querySelectorAll('.arbitrage-info > span:is(.long,.short)')].map(el=>({
            name:exchangeName(el),side:el.classList.contains('short')?'SHORT':'LONG'}));
    }
    function cellNumber(row,i) {return numeric(row?.cells[i+1]?.firstChild?.textContent);}
    function drawFunding(card,rows,pair) {
        const info=card.querySelector('.exhange-price-info');
        let el=card.querySelector('.abp-funding');
        if(!settings.funding || !rows.funding || !info || pair.length!==2){el?.remove();danger.delete(card);return;}
        if(!el){
            el=owned('div','abp-funding');
            el.append(node('span'),node('strong'));
            info.prepend(el);
        }
        const raw=fundingPackets.get(String(cardId(card))) || [];
        const funds=pair.map((_,i)=>{
            const cell=rows.funding.cells[i+1];
            const pct=cell?.textContent.match(/([+−-]?\d+(?:[.,]\d+)?)\s*%/);
            const span=rows.interval?.cells[i+1]?.textContent.match(/(\d+(?:[.,]\d+)?)\s*h\b/i);
            return {rate:raw[i]?.rate ?? (pct ? numeric(pct[1]) : null),
                fundingIntervalHours:raw[i]?.fundingIntervalHours ?? (span?numeric(span[1]):null)};
        });
        const notionals=pair.map((_,i)=>positionNotional({size:cellNumber(rows.size,i), price:cellNumber(rows.price,i)},
            {ask:cellNumber(rows.ask,i) ?? undefined,bid:cellNumber(rows.bid,i) ?? undefined}));
        const p=funds.every(f=>f.rate!=null) ? calculateFundingDelta({fund1:funds[0],fund2:funds[1],
            side1:pair[0].side,side2:pair[1].side,notional1:notionals[0],notional2:notionals[1]}) : null;
        const value=p ? 'NET '+(p.cycleHours ? p.cycleHours+'h' : 'next')+' '+formatSignedNumber(p.percent,4)+'%'+
            (notionals.every(Number.isFinite)?' · ≈'+formatSignedNumber(p.amount,2)+' $':'') : 'NET —';
        setText(el.firstElementChild,p?.intervalMismatch?'Funding · ⚠ Cycles':'Funding');
        setText(el.lastElementChild,value);
        el.dataset.tone=!p || !p.percent?'neutral':p.percent>0?'positive':'negative';
        el.title=p?.intervalMismatch ? 'Різні інтервали: '+funds.map(f=>f.fundingIntervalHours+'h').join(' / ')+'. Прогноз за спільний цикл.':'Прогноз чистого фандінгу за напрямками позиції.';
        if(p) {
            const bad=p.percent<=fundingAlertPercent, old=danger.get(card);
            if(bad && old===false && Date.now()>quietUntil && settings.sounds && card.classList.contains('has-position'))void playSound('crash');
            danger.set(card,bad);
        } else danger.delete(card);
    }
    function drawMarkets(card,rows,pair) {
        const {ask,bid}=rows;
        ask?.classList.toggle('abp-hide-quote',settings.rows!=='askbid');
        bid?.classList.toggle('abp-hide-quote',settings.rows!=='askbid');
        let el=card.querySelector('.abp-move');
        if(settings.rows!=='move' || !bid || !ask){el?.remove();return;}
        if(!el){el=displayAfter(bid,'tr','abp-move');el.append(node('td','col1','Δ entry'),node('td','col2'),node('td','col2'));}
        for(let i=0;i<2;i++){
            const side=pair[i]?.side, move=terminalPriceMove(cellNumber(rows.price,i),cellNumber(side==='LONG'?bid:ask,i),side);
            const cell=el.cells[i+1], valid=move!==null && Math.abs(cellNumber(rows.size,i) || 0)>0;
            setText(cell,valid?formatSignedNumber(move,2)+'%':'—');
            cell.dataset.tone=!valid || !move?'neutral':move>0?'positive':'negative';
        }
    }
    // Keep this controller identical in SignalBridge and the standalone Browser Pack.
    function createCardFold() {
        installGridOverlay();
        const key = "arbit-compact-cards-v1";
        let compact = false;
        try {
            compact = (localStorage.getItem(key) ?? localStorage.getItem("atm-global-compact-mode-v3")) === "true";
        } catch { /* Storage can be unavailable in a private browser. */ }

        // data-help is present only on the first card. Use native field keys
        // and the cells bounding the unlabeled Price and Adjustment rows too.
        const stopField = 'input:is([data-field=forceCloseEnabled],[data-field=totalCloseEnabled])';
        const stops = '.field-group:has(' + stopField + ':not(:checked)):not(:has(.save-btn:enabled))';
        const details = 'tr:is(:has(> .leverage-cell), :has(> .max-size-cell),' +
            ':has(> td > .wide-only):has(> td > button), [data-help="tradeCard.price"],' +
            'tr:has(> .max-size-cell) + tr:has(+ tr > .pnl-cell)):not(:has(input,select,[contenteditable=true]))';
        const style = document.createElement("style");
        style.textContent = `
            .trade-card .trade-details>p>button.at-card-fold {
                display:inline-grid;place-items:center;box-sizing:border-box;cursor:pointer;
                font:700 13px/1 'Segoe UI',sans-serif;color:var(--text-primary,inherit);
                background:var(--bg-input,transparent);border:1px solid var(--border-medium,#677484);border-radius:5px;
            }
            .trade-card .trade-details>p>button.at-card-fold[aria-pressed=true] {
                color:var(--profit-color,#65be86)!important;border-color:currentColor!important;
            }
            .trade-card .trade-details>p>button.at-card-fold:is(:focus-visible,:hover) {
                outline:1px solid currentColor;outline-offset:1px;
            }
            /* Clip away the unused panel area. Only its empty bottom border
               moves with the cut, preserving the native outline and corners. */
            .trade-card>.editable-fields[data-at-fold-edge] {position:relative;}
            .trade-card[data-at-fold-edge]::after, .trade-card>.editable-fields[data-at-fold-edge]::after {
                content:"";position:absolute;pointer-events:none;inset:auto -1px -1px;height:20px;
                border:inherit;border-radius:inherit;border-top-left-radius:0;border-top-right-radius:0;
                box-shadow:inherit;outline:inherit;outline-offset:inherit;clip-path:inset(8px -5px -5px);
            }
            .trade-card [data-at-folding] {pointer-events:none!important;}
            /* Active or edited stops must remain available. The quote selector
               and protection popovers own their rows in both modes. */
            html[data-at-cards-compact] .trade-card>.editable-fields>:is(.grid-row,.grid-panel,.grid-ladder),
            html[data-at-cards-compact] .trade-card>.editable-fields>
                ${stops},
            html[data-at-cards-compact] .trade-card>.exhange-price-info ${details} {
                display:none!important;
            }
        `;
        document.head.append(style);

        function paint(button) {
            const title = compact ? "Full view for all cards" : "Compact view for all cards";
            // Replacing the text node invalidates the site's :has() selectors
            // across every header. Mutate the one character in place instead.
            const label = compact ? "F" : "C";
            if (button.firstChild) button.firstChild.data = label;
            else button.textContent = label;
            button.title = title;
            button.setAttribute("aria-label", "Compact view for all cards");
            button.setAttribute("aria-pressed", String(compact));
        }

        // Lay out each mode once. Keep the live native elements in their full
        // layout while the compositor moves the panels between the two poses.
        const duration = 320;
        const easing = "cubic-bezier(.34,0,.38,1)";
        let flight;

        function setMode(folded) {
            document.documentElement.toggleAttribute("data-at-cards-compact", folded);
        }
        setMode(compact);

        function scrollAnchor(button) {
            // The mobile header sticks to the viewport and stops tracking its
            // card. Use an in-flow landmark, even when many rows above resize.
            const card = button.closest(".trade-card");
            const header = button.closest(".trade-details");
            if (card.getBoundingClientRect().top < 0 && header) {
                // Keep the chart in place when the ticker is already pinned
                // over it. Otherwise shrinking can push this card offscreen.
                const chart = card.querySelector(":scope > .trade-chart");
                const box = chart?.getBoundingClientRect();
                if (box?.height && box.top <= header.getBoundingClientRect().bottom) return chart;
            }
            return card;
        }

        function keepAnchor(anchor, top) {
            if (!anchor.isConnected) return;
            const shift = anchor.getBoundingClientRect().top - top;
            if (Math.abs(shift) > 1) window.scrollBy({top:shift, behavior:"instant"});
        }

        function visibleParts(cards) {
            const layers = [];
            function add(el, parent, panel = false) {
                const layer = {el, parent, panel};
                layers.push(layer);
                return layer;
            }
            for (const card of cards) {
                const rect = card.getBoundingClientRect();
                if (!rect.width || rect.right <= 0 || rect.left >= innerWidth ||
                    rect.bottom < -300 || rect.top > innerHeight + 400) continue;
                const frame = add(card, null, true);
                for (const child of card.children) {
                    if (child.tagName === "INPUT") continue;
                    const fields = child.classList.contains("editable-fields");
                    const market = child.classList.contains("exhange-price-info");
                    const section = add(child, frame, fields || market);
                    if (!fields && !market) continue;
                    for (const part of child.children) {
                        const layer = add(part, section);
                        if (part.tagName === "TABLE") {
                            for (const row of part.querySelectorAll(details + ", tr:has(> .pnl-cell), tr:has(> .pnl-cell) ~ tr"))
                                add(row, layer);
                        }
                    }
                }
            }
            return layers;
        }

        function measure(layers, anchor, folded) {
            const top = anchor.getBoundingClientRect().top;
            for (const layer of layers) {
                const r = layer.el.getBoundingClientRect();
                if (!r.height) continue;
                const height = r.height;
                const box = {y:r.top - top, x:r.left, height};
                if (folded) layer.small = box;
                else {
                    layer.full = box;
                    layer.zoom = layer.el.currentCSSZoom || 1;
                    if (layer.panel) {
                        const css = getComputedStyle(layer.el);
                        layer.bleed = Math.max(0, parseFloat(css.outlineWidth) + parseFloat(css.outlineOffset)) || 0;
                        layer.radius = (parseFloat(css.borderBottomRightRadius) || 0) + layer.bleed;
                    }
                }
            }
        }

        // Move by whole device pixels, relative to each parent's motion. An
        // unchanged row keeps its original text rasterization throughout.
        function animateLayer(layer, options, state) {
            const {el, full, small, parent, zoom, panel, radius, bleed} = layer;
            if (!small) {
                el.setAttribute("data-at-folding", "");
                state.outgoing.push(el);
                state.animations.push(el.animate([{opacity:1}, {opacity:0,offset:.12}, {opacity:0}], options));
                return;
            }
            const delta = axis => small[axis] - full[axis] -
                (parent?.small && parent.full ? parent.small[axis] - parent.full[axis] : 0);
            const x = Math.round(delta("x") * state.dpr);
            const y = Math.round(delta("y") * state.dpr);
            const cut = panel ? Math.round((full.height - small.height) * state.dpr) : 0;
            if (!x && !y && !cut) return;

            const ratio = state.dpr * zoom;
            const steps = Math.max(Math.abs(x), Math.abs(y));
            const start = {}, end = {};
            if (x || y) {
                start.easing = "steps(" + steps + ", end)";
                start.transform = "translate(0px,0px)";
                end.transform = "translate(" + x/ratio + "px," + y/ratio + "px)";
            }
            if (cut) {
                const clip = amount => "inset(-24px " + -bleed + "px " + (amount - bleed) +
                    "px round 0 0 " + radius + "px " + radius + "px)";
                start.clipPath = clip(0);
                end.clipPath = clip(cut / ratio);
                if (el.matches(".trade-card,.editable-fields") && "pseudoElement" in KeyframeEffect.prototype) {
                    el.setAttribute("data-at-fold-edge", "");
                    state.edges.push(el);
                    state.animations.push(el.animate([
                        {transform:"translateY(0px)", easing:start.easing || "linear"},
                        {transform:"translateY(" + -cut/ratio + "px)"}
                    ], {...options, pseudoElement:"::after"}));
                }
            }
            state.animations.push(el.animate([start, end], options));
        }

        function finish() {
            if (!flight) return;
            const {anchor, animations, outgoing, edges} = flight;
            const top = anchor.getBoundingClientRect().top;
            flight = null;
            for (const animation of animations) animation.cancel();
            for (const el of edges) el.removeAttribute("data-at-fold-edge");
            for (const el of outgoing) el.removeAttribute("data-at-folding");
            setMode(compact);
            keepAnchor(anchor, top);
        }

        function toggle(event) {
            event.stopPropagation();
            const anchor = scrollAnchor(event.currentTarget);
            const top = anchor.getBoundingClientRect().top;
            const buttons = document.querySelectorAll(".trade-card .trade-details>p>button.at-card-fold");
            const smooth = anchor.animate && window.KeyframeEffect && !matchMedia("(prefers-reduced-motion: reduce)").matches;
            if (!smooth) finish();
            const cards = Array.from(buttons, button => button.closest(".trade-card"));
            const layers = smooth && !flight ? visibleParts(cards) : [];
            if (layers.length) measure(layers, anchor, compact);
            compact = !compact;
            for (const button of buttons) paint(button);
            try { localStorage.setItem(key, String(compact)); } catch { /* Tab only. */ }

            if (flight) {
                flight.anchor = anchor;
                // Reverse at the current pose. Before the first frame, reverse()
                // would rewind to the far end and flash the opposite layout.
                if (flight.animations[0].currentTime === 0) return finish();
                for (const animation of flight.animations) animation.reverse();
                return;
            }
            setMode(compact);
            if (layers.length) {
                // Resolve sticky offsets at the target scroll position before
                // measuring the second pose, without a per-frame scroll loop.
                keepAnchor(anchor, top);
                measure(layers, anchor, compact);
                if (compact) setMode(false);
                const state = {anchor, dpr:window.devicePixelRatio || 1, animations:[], outgoing:[], edges:[]};
                const {animations} = state;
                const bottom = innerHeight - top + 12;
                const options = {duration, easing, fill:"both", direction:compact ? "normal" : "reverse"};
                for (const layer of layers) {
                    const {full, small} = layer;
                    if (!full || (small && (Math.min(full.y, small.y) > bottom ||
                        Math.max(full.y + full.height, small.y + small.height) < -top - 12))) continue;
                    // Only the top of the next row may be in view. Avoid a
                    // second animated mask and border far below the viewport.
                    if (small && Math.min(full.y + full.height, small.y + small.height) > bottom)
                        layer.panel = false;
                    animateLayer(layer, options, state);
                }
                if (animations.length) {
                    flight = state;
                    animations[0].onfinish = () => {
                        if (flight?.animations === animations && animations[0].playState === "finished") finish();
                    };
                } else setMode(compact);
            }
            keepAnchor(anchor, top);
        }

        return function attach(card) {
            const head = card.querySelector(".trade-details > p");
            if (!head) return;
            const share = head.querySelector(".card-share-button, [data-testid=card-share-button]");
            const anchor = share || head.querySelector(".pin-button");
            if (!anchor || anchor.nextElementSibling?.classList.contains("at-card-fold")) return;
            let button = head.querySelector(".at-card-fold");
            if (!button) {
                button = document.createElement("button");
                button.type = "button";
                button.className = "at-card-fold";
                button.addEventListener("click", toggle);
                paint(button);
            }
            anchor.after(button);
        };
    }

    // React owns the draft, validation, preview and Save/Remove actions. Keep
    // its nodes in place and dismiss only via the row's own expanded toggle.
    function installGridOverlay() {
        const panels = ".trade-card>.editable-fields>:is(.grid-panel,.grid-ladder)";
        const trigger = ".trade-card>.editable-fields>.grid-row .grid-toggle-btn";
        let current;
        function fit(panel, row) {
            // Measure only on opening. Leave space for the fixed navigation
            // and balances, including when the terminal zooms the card.
            const rect = row.getBoundingClientRect();
            const scale = rect.width / row.offsetWidth;
            if (!scale || !Number.isFinite(scale)) return;
            let bottom = innerHeight;
            for (const bar of document.querySelectorAll(".wb-pill.wb-mobile,.wb-bar.wb-desktop,.tabbar")) {
                const bounds = bar.getBoundingClientRect();
                if (bounds.height && bounds.top > 0) bottom = Math.min(bottom, bounds.top);
            }
            bottom -= 10;
            const height = Math.min(520 * scale, innerHeight * .74);
            const start = panel.getBoundingClientRect();
            const top = Math.max(56, Math.min(start.top, bottom - Math.min(height, start.height)));
            panel.style.setProperty("--at-grid-offset", 2 + (top - start.top) / scale + "px");
            panel.style.setProperty("--at-grid-height", Math.max(160, Math.min(height, bottom - top)) / scale + "px");
        }

        function dismiss(restoreFocus) {
            const row = current;
            current = null;
            if (!row?.isConnected) return;
            const open = row.querySelector('.grid-toggle-btn[aria-expanded="true"]');
            if (!open) return;
            const selector = open.matches(".grid-ladder-btn") ? ".grid-ladder-btn" : ".grid-toggle-btn:not(.grid-ladder-btn)";
            open.click();
            if (restoreFocus) requestAnimationFrame(() => row.querySelector(selector)?.focus({preventScroll:true}));
        }

        document.addEventListener("click", event => {
            const button = event.target.closest?.(trigger);
            if (current && !current.contains(event.target) && !event.target.closest?.(panels)) dismiss(false);
            if (!button || button.getAttribute("aria-expanded") !== "false") return;
            const row = button.closest(".grid-row");
            // Edit replaces a standalone ladder. Close that preview first so
            // the native Cancel action won't reopen it behind the editor.
            if (row === current) dismiss(false);
            current = row;
            requestAnimationFrame(() => {
                const panel = row.nextElementSibling;
                if (row !== current || !panel?.matches(panels) || panel.querySelector(".at-grid-close")) return;
                fit(panel, row);
                panel.setAttribute("role", "dialog");
                panel.setAttribute("aria-label", "Grid ladder");
                const close = document.createElement("button");
                close.type = "button";
                close.className = "at-grid-close";
                close.setAttribute("aria-label", "Close grid ladder");
                close.textContent = "×";
                close.addEventListener("click", () => dismiss(true));
                panel.prepend(close);
            });
        }, true);
        document.addEventListener("keydown", event => {
            if (event.key !== "Escape" || event.isComposing || !current?.nextElementSibling?.matches(panels)) return;
            event.preventDefault();
            dismiss(true);
        });
    }

    let attachCardFold;
    function drawFee(card,pair) {
        const anchor=card.querySelector('.trade-details .at-card-fold');
        let el=card.querySelector('.abp-fee');
        const rates=pair.map(x=>terminalRoundFeeRates[x.name]);
        if(!settings.fees || !anchor || rates.length!==2 || !rates.every(Number.isFinite)){el?.remove();return;}
        if(!el)el=owned('small','abp-fee');
        if(anchor.nextElementSibling!==el)anchor.after(el);
        const ticker=anchor.parentElement.querySelector(':scope > strong');
        if(ticker && !ticker.title)ticker.title=signalSymbol(ticker);
        setText(el,'Fee '+((rates[0]+rates[1])*2).toFixed(2)+'%');
        el.title=pair.map((x,i)=>x.name+' '+rates[i]+'%').join(' + ')+' · оцінка за відкриття й закриття';
    }
    function startMillis(raw) {
        const m=raw.match(/(\d{1,2})\.(\d{1,2})\.(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
        if(m)return new Date(+m[3],+m[2]-1,+m[1],+m[4],+m[5],+(m[6]||0)).getTime();
        const iso=raw.match(/\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?/);
        return iso?Date.parse(iso[0].replace(' ','T')):NaN;
    }
    function paintTimer({el,start}) {
        const secs=Math.max(0,Math.floor((Date.now()-start)/1000));
        setText(el,' ['+[Math.floor(secs/3600),Math.floor(secs/60)%60,secs%60].map(x=>String(x).padStart(2,'0')).join(':')+']');
    }
    function drawTimer(card) {
        const holder=card.querySelector('.started-at-timer');
        const raw=holder ? [...holder.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join('') : '';
        const start=settings.timer && card.classList.contains('active') ? startMillis(raw) : NaN;
        let entry=timers.get(card);
        if(!Number.isFinite(start)) {entry?.el.remove();timers.delete(card);return;}
        if(entry?.start===start && entry.el.parentNode===holder)return;
        entry?.el.remove();entry={el:owned('span','abp-elapsed'),start};holder.append(entry.el);timers.set(card,entry);paintTimer(entry);
    }
    const maxOrdersSelector='input[data-field="maxOrderCount"]';
    function highlightLimit(input) {
        if(!input)return;
        const raw=input.value.trim();
        input.toggleAttribute('data-abp-zero',settings.zeroLimit && raw!=='' && Number(raw)===0);
    }
    document.addEventListener('input',event=>{
        if(event.target.matches?.(maxOrdersSelector))highlightLimit(event.target);
    },true);
    function updateCard(card) {
        card.classList.toggle('abp-terminal',true);
        attachCardFold(card);
        const rows=tableRows(card),pair=pairOf(card);
        drawLayout(card,rows);drawMarkets(card,rows,pair);drawFunding(card,rows,pair);drawFee(card,pair);drawTimer(card);
        highlightLimit(card.querySelector(maxOrdersSelector));
        card.classList.toggle('abp-outline',settings.outline);
        card.classList.toggle('abp-outline-running',settings.outline && settings.outlineRunning);
        card.classList.toggle('abp-compact',settings.compact);
        if(settings.compact)decorateTerminalProtection(card,cardId(card));
        else terminalProtectionBars.get(card)?.remove();
    }
    function flushCards() {
        repaint=0;
        for(const card of dirty){
            if(card.isConnected){mounted.add(card);updateCard(card);}
            else {mounted.delete(card);timers.delete(card);danger.delete(card);terminalProtectionBars.get(card)?.remove();}
        }
        dirty.clear();
        if(timers.size && !clock)clock=setInterval(()=>{for(const entry of timers.values())paintTimer(entry);},1000);
        if(!timers.size && clock){clearInterval(clock);clock=0;}
    }
    function queueCard(card) {if(card){dirty.add(card);if(!repaint)repaint=setTimeout(flushCards,140);}}
    function scanCards(){for(const card of document.querySelectorAll('.trade-card'))queueCard(card);}

    let historyTimer=0, historyState=null, historyRevision=0;
    function queueHistory(){if(!historyTimer)historyTimer=setTimeout(drawHistory,80);}
    function drawHistory() {
        historyTimer=0;
        const modal=document.querySelector('.fh-box'), table=modal?.querySelector('.fh-table');
        if(!settings.history || !table){historyState?.panel.remove();historyState=null;return;}
        const heads=[...table.querySelectorAll('thead .fh-exch > span')];
        if(heads.length!==2 || heads[0].classList.contains('fh-short')===heads[1].classList.contains('fh-short'))return;
        const pair=heads.map(h=>cleanText(h.textContent).replace(/\s*[↑↓]$/,'').trim().toUpperCase());
        const coin=cleanText(modal.querySelector('.fh-coin')?.textContent).toUpperCase();
        const req=historyReply;
        const exact=req?.legs && req.previous!==table && req.symbol===coin && req.pair.every((v,i)=>v===pair[i]);
        if(historyState?.table===table && historyState.exact===exact && historyState.stamp===req && (exact || historyState.revision===historyRevision) && historyState.panel.isConnected)return;
        historyState?.panel.remove();
        const now=exact?req.now:Date.now();
        const legs=exact ? req.legs : [0,1].map(i=>{
            const records=[];
            for(const row of table.tBodies[0]?.rows || []){
                if(row.querySelector('.fh-div-tag') || row.matches('.fh-extra-row,.fh-div-row'))continue;
                const time=startMillis(row.cells[0]?.textContent||''), cell=cleanText(row.cells[i+1]?.textContent);
                if(Number.isFinite(time) && /%/.test(cell) && numeric(cell)!=null)records.push({time,rate:numeric(cell)/100});
            }
            return fundingHistoryLeg(records,now);
        });
        const totals=historicalFundingTotals(legs,heads[0].classList.contains('fh-short'),now);
        const panel=owned('div','abp-history'), output=node('output');
        function select(hours) {
            const amount=totals.get(hours);
            for(const button of panel.querySelectorAll('button'))button.setAttribute('aria-pressed',String(+button.value===hours));
            output.dataset.tone=!amount?'neutral':amount>0?'positive':'negative';
            setText(output,amount==null?'Недостатньо історії':'Net funding '+formatSignedNumber(amount,4)+'%');
        }
        for(const h of fundingHistoryHours){
            if(h===72 && !totals.has(h))continue;
            const btn=node('button','',h+'h');btn.value=h;btn.disabled=!totals.has(h);
            btn.addEventListener('click',()=>select(h));panel.append(btn);
        }
        panel.append(output);select([24,16,8,4,48,72].find(h=>totals.has(h)));
        modal.querySelector('.fh-header')?.after(panel);
        historyState={table,panel,exact,stamp:req,revision:historyRevision};
    }
    function drawLayout(card,rows) {
        card.classList.toggle('abp-density',settings.density);
        rows.interval?.classList.toggle('abp-next',settings.density);
        rows.orders?.classList.toggle('abp-orders',settings.density);
        const alerts=card.querySelector('.exhange-price-info > .card-alerts');
        if(alerts && rows.orders){
            if(settings.density){
                alerts.tabIndex=0;
                const text=[...alerts.children].map(b=>cleanText(b.textContent)).join(' · ');
                if(alerts.getAttribute('aria-label')!==text) alerts.setAttribute('aria-label',text);
                if(alerts.title!==text)alerts.title=text;
            }else if(alerts.hasAttribute('tabindex')) {
                alerts.removeAttribute('tabindex'); alerts.removeAttribute('aria-label'); alerts.removeAttribute('title');
            }
        }
    }

    const engine=new market.Engine(), signalViews=new Map();
    let signature='', liveClock=0, discovery=0, suspended=false;
    const quoteNotes={pending:'Очікуємо стакани',queued:'У черзі · одночасно до 10 пар',
        'no-data':'Контракт недоступний','no-depth':'Бракує глибини',quiet:'Котирування із затримкою',cached:'Очікуємо свіжі котирування',live:'Актуальні стакани'};
    function readSignalRoute(card) {
        const symbol=card.querySelector('.symbol'), ticker=signalSymbol(symbol);
        if(!/^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(ticker))return null;
        const stock=cleanText(symbol.querySelector('.asset-badge')?.textContent)==='ST' || /^ST:/.test(cleanText(symbol.textContent));
        const coin=(stock?'ST:':'')+ticker;
        const long=exchangeName(card.querySelector('.exchange-info td.long')), short=exchangeName(card.querySelector('.exchange-info td.short'));
        return long && short && long!==short && settings.venues[long] && settings.venues[short]?{coin,long,short,key:coin+':'+long+':'+short}:null;
    }
    function paintSignals() {
        engine.tick();
        for(const view of signalViews.values()){
            const route=engine.routes.get(view.key), quote=route?.quote;
            const state=route?quote?.state || 'pending':'queued';
            const percent=quote?.percent;
            const show=Number.isFinite(percent) && (state==='live' || state==='quiet' && Date.now()-quote.received<10000);
            const display=show?formatSignedNumber(percent,3)+'%':'—';
            const desc=(quoteNotes[state] || state)+' · '+settings.depth+' USDT';
            if(view.row.dataset.state!==state)view.row.dataset.state=state;
            view.value.toggleAttribute('data-negative',show && percent<0);
            if(view.row.title!==desc)view.row.title=desc;
            setText(view.value,display);
        }
    }
    function scanSignals() {
        clearTimeout(discovery);discovery=0;
        const next=new Map(), current=new Set();
        if(settings.live && !suspended)for(const card of document.querySelectorAll('.signal-card')){
            const footer=card.querySelector('.signal-footer');
            if(!footer || !visibleSignal(card))continue;
            const route=readSignalRoute(card);
            if(!route)continue;
            current.add(card);next.set(route.key,route);
            let view=signalViews.get(card);
            if(!view || !view.row.isConnected){
                const row=owned('div','atl-live-row'), value=node('strong','atl-value','—');
                row.append(node('span','','Live spread'),value);footer.before(row);
                view={row,value};signalViews.set(card,view);
            }
            view.key=route.key;
        }
        for(const [card,view] of signalViews)if(!current.has(card)){view.row.remove();signalViews.delete(card);}
        const routes=[...next.values()].slice(0,10), key=JSON.stringify([settings.depth,routes.map(r=>r.key)]);
        const changed=key!==signature;
        if(changed){signature=key;engine.configure(routes,settings.depth);}
        if(routes.length){if(changed || !liveClock)paintSignals();if(!liveClock)liveClock=setInterval(paintSignals,250);}
        else if(liveClock){clearInterval(liveClock);liveClock=0;engine.stop();}
    }
    function queueSignals(){if(!discovery && settings.live && !suspended)discovery=setTimeout(scanSignals,110);}

    const autosaveDelay=5000;
    const pendingSaves=new Map();
    const editable=new Set(['openSpread','closeSpread','orderSize','maxOrderCount','tickIntervalMs','confirmationTickCountOpen','confirmationTickCountClose']);
    function saveButton(input) {
        for(let group=input.parentElement;group && !group.matches('.editable-fields,.trade-card');group=group.parentElement){
            const saves=[...group.querySelectorAll('button.save-btn')];
            if(saves.length===1)return saves[0];
            if(saves.length>1){
                // Native rows may contain both a spread and its confirmation ticks.
                let child=input;
                while(child.parentElement!==group)child=child.parentElement;
                for(let next=child.nextElementSibling;next;next=next.nextElementSibling){
                    if(next.matches('button.save-btn'))return next;
                    if(next.matches('input[data-field]') || next.querySelector('input[data-field]'))return null;
                    const button=next.querySelector('button.save-btn');if(button)return button;
                }
                return null;
            }
        }
        return null;
    }
    function cancelSave(input){
        const edit=pendingSaves.get(input);
        if(!edit)return;
        clearTimeout(edit.timer);
        edit.observer?.disconnect();
        pendingSaves.delete(input);
    }
    function clearSaves(){for(const input of pendingSaves.keys())cancelSave(input);}
    function commitSave(input,edit){
        if(pendingSaves.get(input)!==edit)return;
        cancelSave(input);
        if(!settings.autosave || !input.isConnected || input.disabled || input.readOnly ||
            input.closest('.trade-card')!==edit.card || cardId(edit.card)!==edit.id || input.dataset.field!==edit.field ||
            input.value!==edit.value || !edit.value.trim() || !Number.isFinite(Number(edit.value.replace(',','.'))) ||
            !input.validity.valid)return;
        const button=saveButton(input);
        if(button && !button.disabled && button.getAttribute('aria-disabled')!=='true')button.click();
    }
    function armSave(input,edit,delay){
        clearTimeout(edit.timer);
        edit.timer=setTimeout(()=>commitSave(input,edit),delay);
    }
    function scheduleSave(input,adjusting=false) {
        if(!settings.autosave || !editable.has(input?.dataset.field))return;
        const card=input.closest('.trade-card');
        if(!card)return;
        cancelSave(input);
        const edit={card,id:cardId(card),field:input.dataset.field,value:input.value};
        pendingSaves.set(input,edit);
        if(!adjusting)return armSave(input,edit,autosaveDelay);
        // Scaling can wait for the exchange's quantity step. Start the countdown
        // only when the site actually updates this input, never on the old value.
        edit.observer=new MutationObserver(()=>{
            if(input.value===edit.value)return;
            edit.observer.disconnect();
            edit.observer=null;
            edit.value=input.value;
            armSave(input,edit,edit.outside ? 0 : autosaveDelay);
        });
        edit.observer.observe(input,{attributeFilter:['value']});
        edit.timer=setTimeout(()=>cancelSave(input),autosaveDelay);
    }
    document.addEventListener('input',event=>{if(event.isTrusted)scheduleSave(event.target);},true);
    document.addEventListener('click',event=>{
        if(!settings.autosave || !event.isTrusted)return;
        const target=elementOf(event.target);
        const button=target?.closest('button');
        const adjusted=button?.matches('.size-scale-btn,.count-step-btn') &&
            button.closest('.field-group')?.querySelector('input[data-field]');
        for(const [input,edit] of pendingSaves){
            if(input===target || input===adjusted)continue;
            if(button?.matches('.save-btn') && button===saveButton(input)){
                cancelSave(input);
                continue;
            }
            // Finish the native click first, including turning autosave off.
            if(edit.observer)edit.outside=true;
            else armSave(input,edit,0);
        }
        // The site's +/- and ×2/÷2 handlers update controlled fields after capture.
        if(adjusted)scheduleSave(adjusted,true);
    },true);

    let panel,launcher,note,pip,pipButton,pipMessage;
    function notice(message){if(note)setText(note,message);}
    function logout(){
        if(!settings.logout)return;
        const native=[...document.querySelectorAll('nav button,.navbar-container button')].find(b=>
            !b.hasAttribute('data-abp-owned') && /^(?:logout|log out|sign out)$/i.test(cleanText(b.textContent)));
        if(native){native.click();return;}
        localStorage.removeItem('token');localStorage.removeItem('endPoint');location.assign('/login');
    }
    function placeLogout(){
        for(const links of document.querySelectorAll('.navbar-links,.tabbar-more')){
            const settingsLink=links.querySelector('a[href="/settings"],a[href="/settings/"]');
            const existing=links.querySelector('.abp-logout');
            if(!settings.logout || location.pathname==='/login' || !settingsLink){
                existing?.remove();
                continue;
            }
            if(settingsLink.nextElementSibling===existing && existing)continue;
            const mobile=links.classList.contains('tabbar-more');
            const button=existing || owned('button',mobile?'tabbar-more-item abp-logout':'nav-link abp-logout','Logout');
            if(!existing)button.addEventListener('click',logout);
            settingsLink.after(button);
        }
    }
    function placePipButton(){
        const head=document.querySelector('.signals-section .collapsible__head');
        const target=head?.querySelector('.signals-dock') || head;
        if(!settings.pip || !target){
            pipButton.remove();
            pipMessage.remove();
            return;
        }
        if(pipButton.parentElement!==target)target.append(pipButton);
        if(pipMessage.parentElement!==head.parentElement)head.after(pipMessage);
    }
    const packCss = `
    :root[data-abp-night],:root[data-abp-night] body {
      color-scheme:dark;--bg-page:#141413;--bg-secondary:#212120;--navbar-bg:var(--bg-secondary);--navbar-text:var(--ui-text);
      --ui-bg-glow-1:#302f2a33;--ui-bg-glow-2:#2b2a2633;--ui-panel-2:#2b2b29;--ui-panel-3:#333330;
      --ui-text-2:#d0d0c9;--ui-hint:#a7a79d;--ui-accent-2:#b8aa8d;--ui-good-soft:#20332a;--ui-bad-soft:#402a2d;
      --ui-bg:var(--bg-page);--ui-panel:#262624;--ui-text:#e0e0dd;--ui-muted:#b5b5ac;--ui-label:#c9c9c1;
      --ui-border:#484845;--ui-border-strong:#62625b;--ui-accent:#d3c298;--ui-accent-ring:#9d9076;--ui-accent-soft:#403b31;
      --ui-grad:linear-gradient(120deg,#544e41,#413e37);--ui-shadow:0 2px 6px #0c0c0b40;
      --bg-main:var(--ui-bg);--bg-card:var(--ui-panel);--bg-muted:#1d1d1b;--bg-input:#2a2a28;--bg-hover:#383835;--text-primary:var(--ui-text);
      --text-secondary:var(--ui-text-2);--text-muted:var(--ui-muted);--text-hint:var(--ui-hint);--border-light:var(--ui-border);--border-medium:var(--ui-border-strong);
      --profit-color:#89d5a2;--loss-color:#f09598;--spread-color:var(--ui-accent);background-color:var(--ui-bg);color:var(--ui-text)
    }
    html[data-abp-night] :is(.trade-card,.signal-card,.fh-box,.navbar-container,.signals-section){background-color:var(--ui-panel);border-color:var(--ui-border)}
    html[data-abp-night] .trade-card :is(.editable-fields,.exhange-price-info,.trade-chart){background-color:var(--bg-muted);border-color:var(--border-medium)}
    html[data-abp-night] :is(.wallet-bar,.wb-desktop-popup).wb-desktop{
      background:var(--ui-panel);border-color:var(--ui-border);color:var(--ui-text);box-shadow:var(--ui-shadow)}
    html[data-abp-night] .wallet-bar .wallet-chip{background:var(--bg-input);border-color:var(--ui-border)}
    html[data-abp-night] .wallet-bar .wallet-chip:hover{background:var(--bg-hover)}
    html[data-abp-night] .wallet-bar .wallet-bar-total{border-color:var(--ui-border)}
    html[data-abp-night] .wallet-bar :is(.wb-balance,.wb-total-bal){color:var(--ui-text)}
    html[data-abp-night] .wallet-bar :is(.wb-margin,.wb-placeholder,.wb-sigma){color:var(--ui-muted)}
    html[data-abp-night] .wallet-bar .wb-pos{color:var(--profit-color)}
    html[data-abp-night] .wallet-bar .wb-neg{color:var(--loss-color)}
    html[data-abp-night] :is(.card-limits-row,.card-sort-controls){color:var(--text-secondary);accent-color:var(--ui-accent)}
    html[data-abp-night] .card-limits-row :is(.bots-limit-total__badge,.bots-limit-info),
    html[data-abp-night] .card-sort-controls :is(.card-sort-select,.card-sort-refresh,.card-manage-toggle){
      background:var(--bg-input);border-color:var(--border-medium);color:var(--text-primary)}
    html[data-abp-night] .card-limits-row .bots-limit-total__badge,
    html[data-abp-night] .card-limits-row .bots-limit-info.active{background:var(--ui-panel-3);color:var(--ui-text)}
    html[data-abp-night] .card-limits-row .bots-limit-info:not(.full):hover,
    html[data-abp-night] .card-sort-controls :is(.card-manage-toggle,.card-sort-refresh):hover{background:var(--bg-hover)}
    html[data-abp-night] .card-limits-row .bots-limit-info.selected{outline-color:var(--ui-accent)}
    html[data-abp-night] .card-limits-row .bots-limit-info.selected:not(.full),
    html[data-abp-night] .card-sort-controls :is(.card-filter-badge,.card-manage-toggle.open,.card-sort-refresh.stale){
      background:var(--ui-accent-soft);border-color:var(--ui-accent-ring);color:var(--ui-accent)}
    html[data-abp-night] .card-limits-row :is(.bots-limit-total__badge,.bots-limit-info).full{
      background:var(--ui-bad-soft);border-color:#96575b;color:var(--loss-color)}
    html[data-abp-night] :is(.fh-header,.signal-filters,.card-alerts:focus){background-color:var(--bg-muted);border-color:var(--ui-border)}
    html[data-abp-night] :is(input:not([type=checkbox]):not([type=range]),select){background-color:var(--bg-input);color:var(--text-primary);border-color:var(--border-medium)}
    html[data-abp-night] :is(.fh-box,.navbar-container,.signal-card,.trade-card){color:var(--text-primary)}
    /* Classic controls inherit the site's palette. Sections provides its own colors. */
    html:not(.atd-sectioned-cards) .trade-card.abp-compact {
      --atd-classic-background:var(--ui-panel,#182039);
      --atd-classic-text:var(--ui-text,#eef1fb);
      --atd-classic-border:var(--border-medium,#4a5568);
      --atd-classic-field-background:var(--bg-input,#2a2a3d);
      --atd-classic-protection-active-background:var(--ui-accent-soft,#343153);
      --atd-classic-protection-active-text:var(--atd-classic-text);
      --atd-classic-protection-active-border:var(--ui-accent,#8b72ff);
    }
    .trade-card.abp-compact .atd-tick-panel input[data-field=tickIntervalMs]{box-sizing:border-box;min-width:0}
    html.atd-sectioned-cards .trade-card.abp-terminal .abp-funding{gap:5px;flex-wrap:wrap}
    html:not(.atd-sectioned-cards) .trade-card.abp-terminal .abp-funding{justify-content:flex-start;gap:4px}
    html:not(.atd-sectioned-cards) .trade-card.abp-terminal .abp-funding strong{font-weight:inherit}
    html.atd-sectioned-cards .trade-card.abp-terminal .abp-funding strong{margin-left:auto;font-weight:650}
    .trade-card.abp-outline{--abp-edge:var(--ui-accent,#65a3dc)}
    .trade-card.abp-outline:is(.active.abp-outline-running,.has-position,.force-close,.exit-mode){box-shadow:inset 0 0 0 1px var(--abp-edge);border-color:var(--abp-edge)}
    .trade-card.abp-outline.active:not(.abp-outline-running,.has-position,.force-close,.exit-mode){
      box-shadow:var(--ui-shadow);border-color:var(--ui-border)}
    .trade-card.abp-outline.has-position{--abp-edge:var(--profit-color,#68c887)}
    .trade-card.abp-outline:is(.force-close,.exit-mode){--abp-edge:var(--loss-color,#ed8882)}
    html[data-abp-density] .trade-cards-group{gap:8px;padding-block:4px;grid-template-columns:repeat(auto-fill,minmax(min(390px,100%),1fr))}
    .trade-card.abp-density{padding:7px}
    @media(max-width:767px){
        body:has(.trade-card>.editable-fields>.grid-row>.grid-toggle-btn[aria-expanded=true]) #arbit-browser-pack{visibility:hidden}
    }
    .trade-card.abp-terminal .editable-fields .side-row{min-height:24px}
    .trade-card.abp-density .exhange-price-info{position:relative;container-type:inline-size}
    .trade-card.abp-density .exhange-price-info table{width:100%;table-layout:fixed;border-collapse:collapse}
    .trade-card.abp-density .exhange-price-info td{padding-block:1px;line-height:15px;font-variant-numeric:tabular-nums}
    .trade-card.abp-density .exhange-price-info .col1{width:25%}
    .trade-card.abp-density .exhange-price-info .col2{width:37.5%}
    .trade-card.abp-density .abp-next>td{white-space:nowrap!important}
    .trade-card.abp-density .abp-next td:not(:first-child){font-size:clamp(9px,3cqi,12px);letter-spacing:-.015em}
    .trade-card.abp-density .abp-orders>td{height:20px;white-space:nowrap}
    .trade-card.abp-density .exhange-price-info:has(.abp-orders)>.card-alerts{position:absolute;bottom:1px;inset-inline:calc(25% + 7ch) 0;
      margin:0;min-width:0;display:flex;justify-content:flex-end;align-items:center;gap:3px;flex-wrap:nowrap;height:18px;z-index:2}
    .trade-card.abp-density .exhange-price-info:has(.abp-orders)>.card-alerts>*{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:10px;line-height:14px;padding:1px 3px;margin:0}
    .trade-card.abp-density .card-alerts:is(:focus,:hover){z-index:5}
    .trade-card.abp-density .card-alerts:is(:focus,:hover)::before{content:attr(aria-label);position:absolute;right:0;bottom:100%;width:max-content;max-width:min(80vw,310px);
      white-space:normal;overflow-wrap:anywhere;background:var(--bg-card);color:var(--text-primary);border:1px solid var(--border-medium);border-radius:5px;padding:5px 8px}
    .trade-card.abp-density .pnl-cell{position:relative;white-space:nowrap}
    .trade-card.abp-density .pnl-cell .mark-pnl{display:none!important}
    .trade-card.abp-density .pnl-cell:is(:hover,:focus-within) .mark-pnl{display:block!important;position:absolute;bottom:100%;left:0;z-index:4;
      background:var(--bg-card);border:1px solid var(--border-medium);padding:2px 5px;border-radius:4px;white-space:nowrap}
    .trade-card.abp-density .card-footer{min-height:21px;gap:4px;white-space:nowrap}
    .trade-card.abp-density .started-at-timer{min-width:0;overflow:hidden;text-overflow:ellipsis}
    .abp-elapsed,.abp-funding,.abp-history,.atl-live-row{font-variant-numeric:tabular-nums}
    .abp-elapsed{color:var(--profit-color);white-space:nowrap}
    .trade-card .trade-details{container:abp-header / inline-size}
    .trade-card .trade-details>p:has(>.at-card-fold){
      --action:24px;display:grid;grid-template-columns:repeat(3,var(--action)) minmax(0,1fr) auto;
      grid-template-rows:26px var(--action);align-items:center;gap:3px 4px;min-width:0;margin:2px 0 6px}
    .trade-card .trade-details>p:has(>.at-card-fold):has(>.copy-mark){
      grid-template-columns:repeat(4,var(--action)) minmax(0,1fr) auto}
    .trade-card .trade-details>p:has(>.at-card-fold)>button{
      margin:0;padding:0;width:var(--action);min-width:0;height:var(--action);box-sizing:border-box;grid-row:2}
    .trade-card .trade-details>p:has(>.at-card-fold)>.favorites-star-button{grid-area:1 / 1;background-size:22px}
    .trade-card .trade-details>p:has(>.at-card-fold)>strong{
      grid-area:1 / 2 / 2 / -1;white-space:nowrap;min-width:0;overflow:hidden;text-overflow:ellipsis;
      font-size:clamp(16px,5cqi,20px);line-height:1.2}
    .trade-card .trade-details>p:has(>.abp-fee)>strong{margin-right:76px}
    .trade-details p>.abp-fee{grid-area:1 / -2;justify-self:end;display:inline-flex;align-items:center;
      box-sizing:border-box;min-height:23px;padding:1px 5px;white-space:nowrap;
      font:600 12px/1.3 system-ui,sans-serif;font-variant-numeric:tabular-nums;
      background:color-mix(in srgb,var(--profit-color) 10%,var(--ui-panel));color:var(--profit-color);
      border:1px solid color-mix(in srgb,var(--profit-color) 48%,var(--ui-panel));border-radius:5px}
    .trade-details p:has(>.at-card-fold)>.pin-button{grid-column:1}
    .trade-details p:has(>.at-card-fold)>.card-share-button{grid-column:2}
    .trade-details p>.at-card-fold{grid-column:3}
    .trade-details p:has(>.at-card-fold)>.copy-mark{grid-area:2 / 4;margin:0;width:var(--action)}
    .trade-details p:has(>.at-card-fold)>.copy-mark svg{max-width:100%}
    .trade-details p:has(>.at-card-fold)>.drain-mode{grid-area:2 / -3;justify-self:start;margin:0;white-space:nowrap;font-size:12px}
    .trade-details p:has(>.at-card-fold)>.arbitrage-info{
      grid-area:2 / -2;justify-self:end;margin:0;float:none;white-space:nowrap;font-size:clamp(12px,3.7cqi,15px)}
    .trade-details p:has(>.at-card-fold)>.exit-mode{grid-column:1 / -1}
    .trade-details p:has(>.at-card-fold)>.exit-mode:empty{display:none}
    @container abp-header (max-width:360px){
      .trade-card .trade-details>p:has(>.at-card-fold){--action:22px;gap:3px}
      .trade-details p:has(>.at-card-fold)>.drain-mode{font-size:11px;padding-inline:3px}
    }
    @container abp-header (max-width:320px){
      .trade-details p:has(>.at-card-fold):has(>.drain-mode)>.arbitrage-info{grid-area:3 / 1 / 4 / -1}
    }
    .navbar .navbar-links button.abp-logout,.tabbar-more button.abp-logout{
      background:none;border:0;font:inherit;cursor:pointer;text-align:left;transition:color .2s}
    .navbar .navbar-links button.abp-logout{padding:0;color:var(--navbar-text)}
    .navbar .navbar-links button.abp-logout:hover{color:var(--text-hint)}
    .tabbar-more button.abp-logout{width:100%;color:var(--ui-text);font-weight:600}
    .signals-section .abp-pip{display:inline-flex;align-items:center;justify-content:center;cursor:pointer}
    .signals-section .abp-pip svg{display:block;pointer-events:none}
    .signals-section .collapsible__head>.abp-pip{margin-left:auto;border-radius:6px;border:1px solid var(--ui-border);padding:5px 8px;background:var(--ui-panel);color:var(--ui-text)}
    .signals-section .abp-pip[aria-pressed=true]{color:var(--ui-accent);background:var(--ui-accent-soft)}
    .signals-section .abp-pip-message{padding:6px 12px;color:var(--ui-text);font-size:12px}
    .abp-pip-message:empty{display:none}
    .abp-funding,.atl-live-row,.abp-history{display:flex;align-items:center;border-block:1px solid var(--border-light);padding:3px 4px;font-size:12px}
    .abp-funding,.atl-live-row{justify-content:space-between;min-height:19px;box-sizing:border-box}
    .abp-history{gap:4px;flex-wrap:wrap;padding:6px 10px}.abp-history output{margin-inline-start:auto}
    .fh-box .abp-history button[type=button]{
      cursor:pointer;border:1px solid var(--border-medium);background:var(--bg-input);color:var(--text-primary);
      padding:3px 6px;min-width:32px;font:600 12px/1.3 system-ui,sans-serif;border-radius:5px;box-shadow:none}
    .fh-box .abp-history button[type=button]:hover:not(:disabled){background:var(--bg-hover)}
    .fh-box .abp-history button[type=button][aria-pressed=true]{
      border-color:var(--ui-accent);background:var(--ui-accent-soft);color:var(--ui-text)}
    .fh-box .abp-history button[type=button]:disabled{cursor:default;opacity:.5}
    .abp-hide-quote{display:none!important}
    [data-abp-owned][data-tone=positive],.abp-move [data-tone=positive],.abp-history [data-tone=positive],.atl-live-row[data-state=live] strong{color:var(--profit-color)}
    [data-abp-owned][data-tone=negative],.abp-move [data-tone=negative],.abp-history [data-tone=negative]{color:var(--loss-color)}
    .atl-live-row[data-state=live] strong[data-negative]{color:var(--loss-color)}
    .atl-live-row[data-state=quiet] strong{color:var(--ui-warn)}
    `;
    const controlCss = `
    :host{position:fixed;inset:0;pointer-events:none;z-index:2147483600;color:var(--text-primary,#e5e8eb);font:13px/1.35 system-ui,sans-serif}
    *{box-sizing:border-box}button,select,input{font:inherit;accent-color:var(--ui-accent,#6892bc)}button{cursor:pointer}
    #handle,section{position:absolute;pointer-events:auto;background:var(--ui-panel,#233142);color:inherit;border:1px solid var(--border-medium,#536478)}
    #handle{width:44px;height:38px;border-radius:12px;font-weight:700;touch-action:none;user-select:none;cursor:grab}
    section{width:min(310px,calc(100vw - 16px));max-height:calc(100dvh - 16px);overflow:auto;overscroll-behavior:contain;padding:12px 14px;border-radius:10px;box-shadow:0 6px 28px #0005}
    [hidden]{display:none!important}header,label{display:flex;align-items:center;justify-content:space-between;gap:8px}
    header{margin-bottom:8px}header strong{font-size:15px}fieldset{min-width:0;margin:8px 0;padding:5px 0 0;border:0;border-top:1px solid var(--border-light,#455263)}
    legend{color:var(--text-muted,#aebaca);padding:0 5px 0 0;font-size:12px}label{min-height:26px;cursor:pointer}
    .venues{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}input[type=number]{width:95px}
    button:not(#handle),input[type=number],select{border:1px solid var(--border-medium,#566777);border-radius:5px;background:var(--bg-input,#253242);color:inherit;padding:4px 7px}
    button:disabled{opacity:.45}.note{color:var(--text-muted,#aab9c9);margin-top:4px}
    .hint{position:absolute;z-index:1;pointer-events:none;width:max-content;max-width:min(258px,calc(100vw - 16px));
      padding:8px 10px;background:var(--ui-panel-2,#263447);border:1px solid var(--border-medium,#566777);border-radius:7px;
      color:var(--text-primary,#e5e8eb);font-size:12px;line-height:1.45;box-shadow:0 4px 14px #0004}
    `;
    const settingHelp={
        sounds:'Звук фандінгу лунає, коли є позиція, «Чистий фандінг» увімкнено й NET падає до '+fundingAlertPercent.toLocaleString('uk-UA')+'% або нижче. Сама різниця інтервалів звуку не дає.',
        compact:'Зелена стрілка Open задає захист на відкриття, червона Close — на закриття. Off означає, що захист вимкнено. Наведи на FOK або IOC, щоб змінити тип захисту й тікрейт.',
        density:'Таймери бірж і блокування закриття з’являються в рядку Orders. Наведи на P/L біржі, щоб побачити результат за Mark Price.',
        timer:'Відлік іде від часу запуску картки в терміналі. Після перезавантаження сторінки він продовжується.',
        funding:'Прогноз для обох бірж з урахуванням LONG і SHORT. Якщо цикли різні, ставки перераховуються на спільний період. Сума в доларах залежить від розміру позиції.',
        history:'В історії фандінгу обери період, щоб побачити суму ставок за напрямком картки. Прочерк на одній біржі рахується як нуль.',
        fees:'Fee — орієнтовна комісія за відкриття й закриття на обох біржах за базовими ставками паку.',
        autosave:'Зберігає змінене поле через 5 секунд після останнього редагування або одразу після кліку поза полем. Зміна застосовується в терміналі.',
        rows:'Δ ціни показує зміну від ціни входу до поточної ціни виходу для кожної біржі. Плюс означає рух на користь позиції.',
        depth:'Сума в USDT для розрахунку ціни за кількома рівнями стакана. Впливає лише на Live spread у сигналах і PiP.'
    };
    function mountSettings(){
        const host=owned('div','');host.id='arbit-browser-pack';document.body.append(host);
        const root=host.attachShadow({mode:'open'}), style=node('style');style.textContent=controlCss;root.append(style);
        launcher=node('button','','AT ⚙');launcher.id='handle';launcher.title='Налаштування Browser Pack · перетягни, щоб перемістити';launcher.setAttribute('aria-label','Налаштування Browser Pack');
        panel=node('section');panel.hidden=true;panel.setAttribute('aria-label','Browser Pack');root.append(launcher,panel);
        const heading=node('header'),cross=node('button','','×');cross.setAttribute('aria-label','Закрити');heading.append(node('strong','','Browser Pack'),cross);panel.append(heading);
        let activeHint=null,hintTimer=0;
        function hideHint(){
            clearTimeout(hintTimer);
            if(activeHint)activeHint.hidden=true;
            activeHint=null;
        }
        function addHint(label,control,key){
            if(!settingHelp[key])return;
            const hint=node('div','hint',settingHelp[key]);
            hint.id='hint-'+key;
            hint.hidden=true;
            hint.setAttribute('role','tooltip');
            control.setAttribute('aria-describedby',hint.id);
            root.append(hint);
            function show(){
                if(panel.hidden)return;
                hideHint();
                activeHint=hint;
                hint.hidden=false;
                const row=label.getBoundingClientRect(), box=panel.getBoundingClientRect();
                const w=hint.offsetWidth,h=hint.offsetHeight;
                let x=box.right+8,y=row.top+(row.height-h)/2;
                if(x+w>innerWidth-8)x=box.left-w-8;
                if(x<8){
                    x=Math.max(8,Math.min(row.left,innerWidth-w-8));
                    y=row.bottom+h+14<=innerHeight ? row.bottom+6 : row.top-h-6;
                }
                hint.style.left=x+'px';
                hint.style.top=Math.max(8,Math.min(y,innerHeight-h-8))+'px';
            }
            label.addEventListener('pointerenter',event=>{
                if(event.pointerType==='touch')return;
                hideHint();
                hintTimer=setTimeout(show,300);
            });
            label.addEventListener('pointerleave',hideHint);
            control.addEventListener('focus',()=>{if(control.matches(':focus-visible'))show();});
            control.addEventListener('blur',hideHint);
        }
        panel.addEventListener('scroll',hideHint,{passive:true});
        panel.addEventListener('change',hideHint);
        function group(text){const box=node('fieldset');box.append(node('legend','',text));panel.append(box);return box;}
        function check(parent,key,text){
            const label=node('label','',text), input=node('input');input.type='checkbox';input.checked=settings[key];input.dataset.setting=key;
            input.onchange=()=>{settings[key]=input.checked;persist();applySettings(key);};label.append(input);parent.append(label);
            addHint(label,input,key);
        }
        const cards=group('Картки');
        for(const [key,text] of Object.entries({compact:'Компактне меню захисту й тікрейту',density:'Щільні картки й таймери в Orders',timer:'Час роботи картки',
            funding:'Чистий фандінг',history:'Підсумок в історії фандінгу',fees:'Комісія за повний цикл',outline:'Повна обводка карток',outlineRunning:'Також для запущених без позиції',zeroLimit:'Підсвічувати Max orders = 0',autosave:'Автозбереження змінених полів'}))check(cards,key,text);
        const modes=['askbid','move','off'], labels=['Ask / Bid','Δ ціни, %','Вимкнено'];
        const rowMode=node('label'), modeText=node('span'),range=node('input');range.type='range';range.min=0;range.max=2;range.step=1;
        range.value=modes.indexOf(settings.rows);range.setAttribute('aria-label','Рядки котирувань');
        function showMode(){setText(modeText,labels[range.value]);range.setAttribute('aria-valuetext',labels[range.value]);}
        showMode();range.oninput=()=>{settings.rows=modes[range.value];showMode();persist();scanCards();};rowMode.append(modeText,range);cards.append(rowMode);
        addHint(rowMode,range,'rows');
        const signals=group('Сигнали');check(signals,'live','Лайв спред зі стаканів');check(signals,'pip','Плаваюче вікно PiP');
        const depthLabel=node('label','','Глибина, USDT'),depth=node('input');depth.type='number';depth.min=1;depth.max=1000000;depth.value=settings.depth;
        depth.onchange=()=>{if(depth.value && depth.validity.valid){settings.depth=Number(depth.value);persist();scanSignals();}else depth.value=settings.depth;};
        depthLabel.append(depth);signals.append(depthLabel);
        addHint(depthLabel,depth,'depth');
        const details=node('details'), venues=node('div','venues');details.append(node('summary','','Біржі лайв спреду'),venues);signals.append(details);
        for(const name of market.VENUES){const l=node('label','',name),input=node('input');input.type='checkbox';input.checked=settings.venues[name];l.append(input);venues.append(l);
            input.onchange=()=>{settings.venues[name]=input.checked;persist();scanSignals();};}
        const general=group('Загальне');
        check(general,'sectionedCards','Новий вигляд карток');
        const themeLabel=node('label','','Тема'),theme=node('select');theme.dataset.setting='theme';themeLabel.append(theme);general.append(themeLabel);
        for(const [key,name] of Object.entries({light:'Біла',dark:'Синя',night:'Темна · графіт'})){
            const opt=node('option','',name);opt.value=key;theme.append(opt);
        }
        check(general,"sounds","Звуки подій");check(general,"logout","Кнопка виходу");
        const nativeTheme=()=>document.documentElement.dataset.theme==='dark' || document.body.dataset.theme==='dark'?'dark':'light';
        function reflectTheme(){theme.value=settings.night?'night':nativeTheme();}
        theme.onchange=()=>{
            const chosen=theme.value;
            settings.night=chosen==='night';persist();applySettings('night');
            if(!settings.night && chosen!==nativeTheme())document.querySelector('button.theme-toggle-btn')?.click();
            reflectTheme();
        };
        document.addEventListener('click',e=>{
            if(settings.night && elementOf(e.target)?.closest('.theme-toggle-btn')){
                settings.night=false;persist();applySettings('night');reflectTheme();
            }
        },true);
        const themeObserver=new MutationObserver(()=>{
            reflectTheme();
            syncPipTheme(pip?.win?.document);
        });
        for(const owner of [document.documentElement,document.body])themeObserver.observe(owner,{attributes:true,attributeFilter:['data-theme']});
        reflectTheme();
        note=node('div','note');note.setAttribute('role','status');panel.append(note);
        pipButton=owned('button','abp-pip');
        pipButton.title='Відкрити сигнали в окремому вікні';
        pipButton.setAttribute('aria-label',pipButton.title+' (PiP)');
        const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
        icon.setAttribute('viewBox','0 0 16 16');
        icon.setAttribute('width','16');
        icon.setAttribute('height','16');
        icon.setAttribute('aria-hidden','true');
        const path=document.createElementNS(icon.namespaceURI,'path');
        path.setAttribute('d','M7 3H3a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V9 M9.5 2H14v4.5 M14 2 7 9');
        path.setAttribute('fill','none');
        path.setAttribute('stroke','currentColor');
        path.setAttribute('stroke-width','1.5');
        path.setAttribute('stroke-linecap','round');
        path.setAttribute('stroke-linejoin','round');
        icon.append(path);
        pipButton.append(icon);
        pipButton.dataset.action='pip';
        pipButton.setAttribute('aria-pressed','false');
        pipMessage=owned('div','abp-pip-message');
        pipMessage.setAttribute('role','status');
        pip=createPiP(pipButton,message=>setText(pipMessage,message),()=>settings.pip && !suspended);
        pipButton.addEventListener('click',event=>{
            event.stopPropagation();
            if(settings.pip)void pip.open();
        });
        pipButton.addEventListener('keydown',event=>event.stopPropagation());
        function place(){const dx=Math.max(0,innerWidth-launcher.offsetWidth-16),dy=Math.max(0,innerHeight-launcher.offsetHeight-16);
            const x=8+dx*settings.position.x,y=8+dy*settings.position.y;launcher.style.left=x+'px';launcher.style.top=y+'px';
            if(!panel.hidden){const w=panel.offsetWidth,h=panel.offsetHeight;panel.style.left=Math.max(8,Math.min(innerWidth-w-8,x>w+14?x-w-6:x+launcher.offsetWidth+6))+'px';
                panel.style.top=Math.max(8,Math.min(innerHeight-h-8,y))+'px';}return {dx,dy};}
        let drag=null,skipClick=false;
        function toggle(show){hideHint();panel.hidden=!show;launcher.setAttribute('aria-expanded',String(show));place();if(!show)launcher.focus({preventScroll:true});}
        launcher.onpointerdown=e=>{if(e.button!==0)return;skipClick=false;drag={x:e.clientX,y:e.clientY,start:{...settings.position},moved:false};launcher.setPointerCapture(e.pointerId);};
        launcher.onpointermove=e=>{if(!drag)return;const x=e.clientX-drag.x,y=e.clientY-drag.y;if(!drag.moved && Math.hypot(x,y)<5)return;
            drag.moved=true;const {dx,dy}=place(),clamp=v=>Math.min(1,Math.max(0,v));
            settings.position={x:clamp(drag.start.x+x/(dx||1)),y:clamp(drag.start.y+y/(dy||1))};place();};
        launcher.onpointerup=()=>{skipClick=!!drag?.moved;if(skipClick)persist();drag=null;};
        launcher.onpointercancel=()=>{if(drag)settings.position=drag.start;drag=null;place();};
        launcher.onclick=()=>{if(skipClick){skipClick=false;return;}toggle(panel.hidden);};cross.onclick=()=>toggle(false);
        root.addEventListener('keydown',e=>{
            if(e.key!=='Escape' || panel.hidden)return;
            if(activeHint)hideHint();else toggle(false);
        });
        document.addEventListener('pointerdown',e=>{
            hideHint();
            if(!panel.hidden && !e.composedPath().includes(host)){panel.hidden=true;launcher.setAttribute('aria-expanded','false');}
        },true);
        addEventListener('resize',()=>{hideHint();place();queueSignals();});new ResizeObserver(place).observe(panel);place();
    }
    function syncPipTheme(doc){
        if(!doc)return;
        const palette=getComputedStyle(document.body);
        const root=doc.documentElement;
        for(const name of ['ui-bg','ui-panel','ui-panel-2','ui-border','ui-border-strong','ui-accent','ui-warn',
            'ui-text','text-muted','bg-input','bg-hover','border-medium','profit-color','loss-color','spread-color']){
            const property='--'+name;
            root.style.setProperty(property,palette.getPropertyValue(property));
        }
        root.style.colorScheme=settings.night || document.documentElement.dataset.theme==='dark' || document.body.dataset.theme==='dark'?'dark':'light';
    }
    function applySettings(key){
        if(!key || key==='sectionedCards')document.documentElement.classList.toggle('atd-sectioned-cards',!!settings.sectionedCards);
        if(!key || key==='night'){document.documentElement.toggleAttribute('data-abp-night',!!settings.night);syncPipTheme(pip?.win?.document);}
        if(!key || key==='density')document.documentElement.toggleAttribute('data-abp-density',settings.density);
        if(key==='sounds')resetEvents();
        if(key==='autosave')clearSaves();
        if(!key || key==='logout')placeLogout();
        if(!key || key==='outline')panel.querySelector('[data-setting=outlineRunning]').disabled=!settings.outline;
        if(!key || key==='pip'){
            placePipButton();
            if(!settings.pip)pip.close();
        }
        if(!key || key==='live')scanSignals();
        if(!key || key==='history'){if(!settings.history)historyReply=null;queueHistory();}
        if(!key || ['compact','density','rows','funding','timer','fees','outline','outlineRunning','zeroLimit'].includes(key))scanCards();
    }
    function syncRoute(){
        resetEvents();clearSaves();historyReply=null;fundingPackets.clear();
        if(panel){scanCards();queueHistory();queueSignals();placeLogout();placePipButton();}
    }
    function start(){
        const style=owned('style','');
        style.textContent=packCss+protectionCss+
            terminalSectionCss('.trade-card.abp-terminal',':not([data-theme="dark"]):not([data-abp-night])','[data-abp-night]');
        document.head.append(style);
        attachCardFold=createCardFold();
        mountSettings();applySettings();
        let path=location.pathname;
        const observer=new MutationObserver(batch=>{
            if(path!==location.pathname){path=location.pathname;syncRoute();}
            let signals=false,history=false,nav=false,pipHead=false;
            for(const r of batch){
                const el=elementOf(r.target);
                if(!el || el.closest('[data-abp-owned],.at-card-fold,.atd-protection-bar,.atd-level-menu,.atd-tick-panel'))continue;
                if(r.attributeName==='value'){
                    if(el.matches(maxOrdersSelector))highlightLimit(el);
                    continue;
                }
                const nodes=r.type==='childList'?[...r.addedNodes,...r.removedNodes]:[];
                if(nodes.length && nodes.every(n=>n.nodeType===1 && n.hasAttribute('data-abp-owned')))continue;
                const card=el.closest('.trade-card');
                if(card){
                    if(el===card || el.closest('.exhange-price-info,.trade-details,.started-at-timer,.editable-fields') && !el.closest('.atd-protection-bar'))queueCard(card);
                }else{
                    for(const n of nodes)if(n.nodeType===1){
                        if(n.matches('.trade-card'))queueCard(n);
                        else if(n.children.length)for(const nested of n.querySelectorAll('.trade-card'))queueCard(nested);
                        if(!nav && includesNode(n,'.navbar-links,.tabbar-more,a[href="/settings"]'))nav=true;
                        if(!pipHead && includesNode(n,'.signals-section,.collapsible__head,.signals-dock'))pipHead=true;
                        if(!history && includesNode(n,'.fh-box,.fh-table'))history=true;
                    }
                    if(!signals && settings.live && signalMutation(r))signals=true;
                    if(settings.history && el.closest('.fh-box')){if(el.closest('.fh-table'))historyRevision++;history=true;}
                }
            }
            if(signals)queueSignals();if(history)queueHistory();if(nav)placeLogout();if(pipHead)placePipButton();
        });
        observer.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['class','hidden','value']});
        addEventListener('popstate',syncRoute);
        addEventListener('pagehide',()=>{suspended=true;resetEvents();clearSaves();scanSignals();pip.close();});
        addEventListener('pageshow',()=>{suspended=false;resetEvents();scanSignals();});
        document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')resetEvents();});
    }
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
