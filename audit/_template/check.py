"""Quick check: python3 audit/_template/check.py <slug>  -> errors, sideways scroll, 2 contact sheets in /tmp."""
import sys,os,subprocess,time
from playwright.sync_api import sync_playwright
from PIL import Image
T=os.path.dirname(os.path.abspath(__file__));ROOT=os.path.dirname(os.path.dirname(T));slug=sys.argv[1]
srv=subprocess.Popen([sys.executable,'-m','http.server','8767'],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL);time.sleep(1)
sels=['#top','#test','#buyer','#score','#xray','#posts','#hooks','#rewrite','#fixes','#gtm','#launch','#brand','#offer','#book']
try:
  with sync_playwright() as p:
    b=p.chromium.launch()
    for W,H,tag in [(1366,860,'d'),(390,844,'m')]:
      pg=b.new_page(viewport={'width':W,'height':H});errs=[];pg.on('pageerror',lambda e:errs.append(str(e)))
      pg.route('**/cal.com/**',lambda r:r.abort())
      pg.goto(f'http://localhost:8767/audit/{slug}/');pg.wait_for_timeout(2000)
      shots=[]
      for s in sels:
        if not pg.evaluate(f"!!document.querySelector('{s}')"):continue
        pg.evaluate(f"document.querySelector('{s}').scrollIntoView()");pg.wait_for_timeout(1300)
        f=f'/tmp/ck_{tag}_{len(shots)}.png';pg.screenshot(path=f);shots.append(f)
      sw=pg.evaluate('document.documentElement.scrollWidth')
      print(tag,'errors:',errs,'scrollWidth:',sw,'(want',W,')')
      w=480 if tag=='d' else 200;ims=[Image.open(f) for f in shots];h=int(ims[0].height*w/ims[0].width);cols=4 if tag=='d' else 7
      sh=Image.new('RGB',(cols*w,((len(ims)+cols-1)//cols)*h),'white')
      for i,im in enumerate(ims):sh.paste(im.resize((w,h)),((i%cols)*w,(i//cols)*h))
      sh.save(f'/tmp/sheet_{slug}_{tag}.png');print('sheet',f'/tmp/sheet_{slug}_{tag}.png')
finally: srv.terminate()
