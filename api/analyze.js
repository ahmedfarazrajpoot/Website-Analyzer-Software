const dns = require('dns').promises;
function norm(u){ if(!/^https?:\/\//i.test(u)) u='https://'+u; return new URL(u); }
function priv(h){ return /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[::1\])/i.test(h); }
async function timedFetch(url, opts={}){ const t=Date.now(); const r=await fetch(url,{redirect:'manual',headers:{'user-agent':'WebsiteAnalyzerSoftware/1.0'},signal:AbortSignal.timeout(12000),...opts}); return {r,ms:Date.now()-t}; }
async function txt(url){ try{ const {r}=await timedFetch(url); const b=await r.text(); return {status:r.status,ok:r.ok,bytes:b.length,preview:b.slice(0,600)}; }catch(e){ return {status:0,ok:false,bytes:0,preview:'',error:String(e.message||e)}; } }
const all=(re,s)=>[...s.matchAll(re)];
const strip=s=>s.replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
module.exports = async (req,res)=>{
  res.setHeader('cache-control','no-store');
  try{
    const raw=(req.query&&req.query.url)||'';
    if(!raw) return res.status(400).json({error:'Enter a website, e.g. example.com'});
    let url=norm(raw.trim());
    if(priv(url.hostname)) return res.status(400).json({error:'Private/local addresses are not analyzed.'});
    const chain=[]; let cur=url.href, resp, ms=0, html='';
    for(let i=0;i<6;i++){ const o=await timedFetch(cur); resp=o.r; ms+=o.ms; chain.push({url:cur,status:resp.status});
      if([301,302,303,307,308].includes(resp.status)&&resp.headers.get('location')){ cur=new URL(resp.headers.get('location'),cur).href; continue; } break; }
    html=await resp.text(); const final=new URL(cur); const host=final.hostname;
    const H={}; resp.headers.forEach((v,k)=>H[k]=v);
    const meta={}; for(const m of all(/<meta[^>]+>/gi,html)){ const n=(m[0].match(/(?:name|property)=["']([^"']+)["']/i)||[])[1]; const c=(m[0].match(/content=["']([^"']*)["']/i)||[])[1]; if(n) meta[n.toLowerCase()]=c||''; }
    const links=all(/<a\s[^>]*href=["']([^"']+)["'][^>]*>/gi,html).map(m=>({href:m[1],nofollow:/rel=["'][^"']*nofollow/i.test(m[0])}));
    const internal=links.filter(l=>{try{return new URL(l.href,cur).hostname===host}catch{return false}});
    const images=all(/<img\s[^>]*>/gi,html).map(m=>({src:(m[0].match(/src=["']([^"']+)["']/i)||[])[1]||'',alt:(m[0].match(/alt=["']([^"']*)["']/i)||[])[1]??null,lazy:/loading=["']lazy/i.test(m[0])}));
    const heads={}; for(let i=1;i<=6;i++) heads['h'+i]=all(new RegExp('<h'+i+'[^>]*>([\\s\\S]*?)</h'+i+'>','gi'),html).map(m=>strip(m[1]).slice(0,120));
    const schemas=all(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,html).map(m=>{try{const j=JSON.parse(m[1]);return (Array.isArray(j)?j:[j]).map(x=>x['@type']||'Thing').join(',')}catch{return 'Invalid JSON-LD'}});
    const text=strip(html); const words=text?text.split(/\s+/).length:0;
    const base=final.origin;
    const [robots,sitemap,ads,llms,security,manifestTxt]=await Promise.all([txt(base+'/robots.txt'),txt(base+'/sitemap.xml'),txt(base+'/ads.txt'),txt(base+'/llms.txt'),txt(base+'/.well-known/security.txt'),txt(base+'/manifest.json')]);
    let dnsRec={}; for(const t of ['A','AAAA','MX','NS','TXT']){ try{ dnsRec[t]=await dns.resolve(host,t); }catch{ dnsRec[t]=[]; } }
    const tech=[]; const low=html.toLowerCase();
    [['WordPress','wp-content'],['Shopify','cdn.shopify'],['Next.js','__next'],['React','react'],['Vue','vue'],['Angular','ng-version'],['Google Analytics','googletagmanager'],['Google Tag Manager','gtm.js'],['Meta Pixel','connect.facebook.net'],['Cloudflare','cloudflare'],['jQuery','jquery'],['Bootstrap','bootstrap'],['Tailwind','tailwind'],['WooCommerce','woocommerce'],['Elementor','elementor']].forEach(([n,s])=>{if(low.includes(s)||JSON.stringify(H).toLowerCase().includes(s))tech.push(n)});
    const social={}; ['facebook.com','instagram.com','x.com','twitter.com','youtube.com','linkedin.com','tiktok.com','pinterest.com','wa.me','t.me'].forEach(d=>{const f=links.find(l=>l.href.includes(d)); if(f)social[d]=f.href;});
    res.json({measured:true,url:cur,host,https:final.protocol==='https:',www:host.startsWith('www.'),status:resp.status,chain,responseMs:ms,bytes:html.length,
      headers:H,server:H.server||'',title:strip((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)||[])[1]||''),meta,
      canonical:(html.match(/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i)||[])[1]||'',
      lang:(html.match(/<html[^>]+lang=["']([^"']+)["']/i)||[])[1]||'',charset:(html.match(/charset=["']?([\w-]+)/i)||[])[1]||'',
      favicon:/rel=["'][^"']*icon/i.test(html),manifest:/rel=["']manifest/i.test(html),rss:/type=["']application\/(rss|atom)\+xml/i.test(html),
      amp:/rel=["']amphtml/i.test(html),hreflang:all(/hreflang=["']([^"']+)["']/gi,html).map(m=>m[1]),
      headings:heads,links:{total:links.length,internal:internal.length,external:links.length-internal.length,nofollow:links.filter(l=>l.nofollow).length,sample:links.slice(0,30).map(l=>l.href)},
      images:{total:images.length,missingAlt:images.filter(i=>!i.alt).length,lazy:images.filter(i=>i.lazy).length,sample:images.slice(0,15)},
      scripts:all(/<script[\s>]/gi,html).length,styles:all(/<link[^>]+rel=["']stylesheet/gi,html).length+all(/<style[\s>]/gi,html).length,
      forms:all(/<form[\s>]/gi,html).length,buttons:all(/<button[\s>]/gi,html).length,iframes:all(/<iframe[\s>]/gi,html).length,videos:all(/<video[\s>]/gi,html).length,
      schemas,words,textRatio:html.length?Math.round(text.length/html.length*100):0,readMinutes:Math.max(1,Math.round(words/200)),
      emails:[...new Set(all(/[\w.+-]+@[\w-]+\.[\w.]+/g,text).map(m=>m[0]))].slice(0,10),
      phones:[...new Set(all(/\+?\d[\d\s-]{8,}\d/g,text).map(m=>m[0].trim()))].slice(0,10),
      social,tech,robots,sitemap,ads,llms,security,manifestTxt,dns:dnsRec,
      securityHeaders:Object.fromEntries(['strict-transport-security','content-security-policy','x-frame-options','x-content-type-options','referrer-policy','permissions-policy'].map(k=>[k,H[k]||''])),
      cache:H['cache-control']||'',compression:H['content-encoding']||'',
      aiCrawlers:['GPTBot','ChatGPT-User','ClaudeBot','PerplexityBot','Google-Extended','CCBot','Bytespider','Applebot-Extended'].map(b=>({bot:b,mentioned:robots.preview.includes(b)})),
      textPreview:text.slice(0,1500)});
  }catch(e){ res.status(502).json({error:'Could not fetch that site. It may block bots or be offline.',detail:String(e.message||e)}); }
};
