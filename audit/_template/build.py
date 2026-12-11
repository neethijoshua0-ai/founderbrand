"""Build an audit page: python3 audit/_template/build.py <slug> [--og]
Reads audit/<slug>/audit.json, writes audit/<slug>/index.html (self contained). --og also renders og.png."""
import json,sys,os,subprocess,time,html
T=os.path.dirname(os.path.abspath(__file__));ROOT=os.path.dirname(os.path.dirname(T))
slug=sys.argv[1];d=os.path.join(ROOT,'audit',slug)
A=json.load(open(os.path.join(d,'audit.json')))
A['slug']=slug
e=html.escape
meta=f'''<title>{e(A['first'])}, your LinkedIn audit · Founder Pen</title>
<meta name="robots" content="noindex,nofollow">
<meta name="description" content="Your free interactive LinkedIn audit, from Founder Pen.">
<meta property="og:type" content="website">
<meta property="og:title" content="{e(A['first'])}, here's what a stranger sees in 10 seconds.">
<meta property="og:description" content="Your free interactive LinkedIn audit, from Founder Pen.">
<meta property="og:url" content="https://thefounderpen.com/audit/{slug}/">
<meta property="og:image" content="https://thefounderpen.com/audit/{slug}/og.png">
<meta name="twitter:card" content="summary_large_image">'''
t=open(os.path.join(T,'template.html')).read()
nib=open(os.path.join(T,'nib.svg.txt')).read().strip()
data=json.dumps(A,ensure_ascii=False).replace('</','<\\/')
out=t.replace('{{META}}',meta).replace('{{CSS}}',open(os.path.join(T,'style.css')).read()).replace('{{NIB}}',nib).replace('{{DATA}}',data)
open(os.path.join(d,'index.html'),'w').write(out)
print('built',os.path.join(d,'index.html'),len(out))
if '--og' in sys.argv:
    from playwright.sync_api import sync_playwright
    srv=subprocess.Popen([sys.executable,'-m','http.server','8766'],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL);time.sleep(1)
    try:
        with sync_playwright() as p:
            b=p.chromium.launch();pg=b.new_page(viewport={'width':1200,'height':630})
            pg.route('**/cal.com/**',lambda r:r.abort())
            pg.goto(f'http://localhost:8766/audit/{slug}/');pg.wait_for_timeout(2500)
            pg.evaluate("document.querySelector('#nav').style.display='none';document.querySelector('.hero').style.paddingTop='40px';document.body.style.zoom='0.72'")
            pg.evaluate("document.querySelector('#run').click()");pg.wait_for_timeout(1500*len(A['flags'])+1500);pg.evaluate('scrollTo(0,0)');pg.wait_for_timeout(500)
            pg.screenshot(path=os.path.join(d,'og.png'));print('og.png done')
    finally: srv.terminate()
