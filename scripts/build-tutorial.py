from pathlib import Path
from markdown_it import MarkdownIt
import html as entities
import os, re, urllib.parse as url
m=MarkdownIt().enable('table')
root=Path(__file__).resolve().parents[1]/'教程'
files=[root/'README.md',*sorted(root.glob('0*.md')),root/'练习/README.md']
titles=['首页','初步使用','项目实战','委托与协作','机制与排错','附册一 · 速查','附册二 · 实验','开发练习']
assert len(titles)==len(files)
nav=''.join(f'<a href="#c{i}">{t}</a>' for i,t in enumerate(titles))
out="""<!doctype html><html lang="zh-CN"><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>指导模式 · 项目实操手册</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f7f8fa;color:#212d3b;font:16px/1.85 "Microsoft YaHei",sans-serif}nav{position:sticky;top:0;z-index:1;display:flex;align-items:center;gap:24px;background:#142a3b;padding:13px max(18px,calc((100vw - 870px)/2));overflow:auto;white-space:nowrap}nav a,nav b{color:white;font-size:14px}nav b{color:#72e1cf}a{color:#03665f;text-decoration:none}a:hover{text-decoration:underline}article{max-width:880px;margin:24px auto;background:white;border:1px solid #e0e5ea;border-radius:12px;padding:clamp(18px,5vw,55px);overflow-wrap:anywhere}article,h2,h3{scroll-margin-top:74px}h1,h2,h3{line-height:1.4;letter-spacing:.01em}h1{font-size:clamp(25px,4vw,34px);margin-top:12px}h2{margin-top:2em;border-top:1px solid #e6edf1;padding-top:1.3em;font-size:23px}blockquote{margin:18px 0;padding:1px 20px;border-left:4px solid #0b8479;background:#eef8f6}pre,code{font: .94em/1.65 Consolas,monospace;background:#eff3f7;border-radius:5px;padding:2px 4px;white-space:pre-wrap}pre{padding:14px}table{border-collapse:collapse;width:100%;font-size:15px}td,th{border:1px solid #d7e0e8;text-align:left;vertical-align:top;padding:9px 12px}th{background:#edf3f6}img{display:block;max-width:100%;width:510px;margin:20px auto;border:1px solid #dae2e7;border-radius:9px}li{margin:8px 0}small{color:#027469;font-weight:bold;letter-spacing:.13em}@media(max-width:620px){table{font-size:13px}td,th{padding:5px}article{margin:8px auto}nav{display:grid;grid-template-columns:repeat(4,1fr);gap:3px 6px;text-align:center;padding:8px}nav b,nav a{font-size:13px}article,h2,h3{scroll-margin-top:84px}}@media print{nav{display:none}article{break-before:page;border:0}tr,img,blockquote{break-inside:avoid}}
@media(max-width:880px){nav{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:3px;text-align:center;padding:8px}nav b{display:none}nav a{font-size:clamp(11px,3.15vw,14px)}nav a:only-child{grid-column:1/-1}article,h2,h3{scroll-margin-top:80px}}
@media(min-width:881px){nav{gap:18px}}
pre{overflow-wrap:anywhere}pre code{padding:0}
@media screen and (max-width:620px){
 table.entries, .entries tbody, .entries tr, .entries td{display:block}
 .entries thead{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
 .entries tr{border:1px solid #d7e0e8;border-radius:8px;margin:12px 0;overflow:hidden}
 .entries td{padding:7px 10px;font-size:14px;line-height:1.7;border:none}
 .entries td:first-child{background:#edf3f6;font-weight:bold}
 .entries td+td:before{content:attr(data-label);color:#03665f;font-weight:bold;font-size:13px;margin-right:.8em}
 .entries td+td+td{border-top:1px solid #e6edf1}
}
</style><nav><b>指导模式</b>"""+nav+'</nav>'
def slug(title):
 title=entities.unescape(re.sub('<[^>]*>', '',title)).lower().strip()
 return re.sub(r'\s+', '-', re.sub(r'[^\w\s-]', '',title))

targets={}
for file in files:
 headings=re.findall(r'^#{2,3} (.+)$',file.read_text(encoding='utf8'),re.M)
 targets[file]={slug(t) for t in headings}
 assert len(targets[file])==len(headings),file

def heading(match):
 key=slug(match[2])
 assert key in targets[f],key
 return f'<h{match[1]} id="{key}">{match[2]}</h{match[1]}>'

def mobile_table(match):
 # Keep the original headings for desktop and assistive technology.
 table=match[0]
 labels=re.findall(r'<th>(.*?)</th>',table)
 if len(labels)<3:
  return table
 def label_row(row):
  cells=re.findall(r'<td>(.*?)</td>',row[0],flags=re.S)
  if not cells:
   return row[0]
  assert len(cells)==len(labels)
  return '<tr>'+''.join(f'<td data-label="{entities.escape(label)}">{cell}</td>'
                         for label,cell in zip(labels,cells))+'</tr>'
 return re.sub(r'<tr>.*?</tr>',label_row,table,flags=re.S).replace('<table>','<table class="entries">')

for i,f in enumerate(files):
 s=f.read_text(encoding='utf8')
 assert not re.search(r'(?i)([a-z]:[\\/]|[\w.+-]+@[\w.-]+\.[a-z]{2,}|[0-9a-f]{8}-[0-9a-f]{4}-)',s)
 s=re.sub(r'^\[打开本地阅读版\].*','',s,flags=re.M)
 def fix(match):
  addr=url.unquote(match[2])
  rel,_,anc=addr.partition('#')
  file=(f.parent/rel).resolve()
  assert file.exists(),file
  if file in files:
   if anc: assert anc in targets[file],(file,anc)
   addr='#'+(anc or 'c'+str(files.index(file)))
  else: addr=Path(os.path.relpath(file,root)).as_posix()
  return match[1]+'="'+addr+'"'
 html=re.sub(r'(href|src)="([^"]+)"',fix,m.render(s))
 html=re.sub(r'<h([23])>(.*?)</h\1>',heading,html)
 if 3<=i<=7:
  html=re.sub(r'<table>.*?</table>',mobile_table,html,flags=re.S)
 out+=f'<article id="c{i}"><small>0{i}　/　{titles[i]}</small>'+html+'</article>'
for chapter in files[1:3]:
    if re.search(r'/guide-mode|\bguide_[a-z]+', chapter.read_text(encoding='utf8')):
        raise ValueError('Keep beginner chapters free of manual commands and tool names: '+chapter.name)
quick = (root / '05-速查.md').read_text(encoding='utf8')
labs = (root / '06-实验.md').read_text(encoding='utf8')
for prefix, count in [('A',16), ('B',13), ('N',11), ('D',10)]:
    expected = {f'{prefix}{n:02}' for n in range(1,count+1)}
    if prefix in ('A','B') and set(re.findall(rf'\[({prefix}\d\d)\]\(06-实验.md#',quick)) != expected:
        raise ValueError('Review lab links: '+prefix)
    if set(re.findall(rf'\b{prefix}\d\d\b',labs)) != expected:
        raise ValueError('Verify lab identifiers: '+prefix)
registered = {p.stem.replace('-','_') for p in (root.parent/'guide-preset/tools').glob('guide-*.js')}
for material in [quick,labs]:
    if not registered <= set(re.findall(r'guide_[a-z]+',material)):
        raise ValueError('Review model tool coverage')
figures = set('''01-start first-draft accept-check two-checks renew revoke 02-select 03-edit 04-preview 05-saved 06-plan 06-execute
07-done 08-next 09-delegate 10-question 11-proposal start-chat reopen checkpoint
12-w2 unmet met reviewed 13-options 14-choice 15-changed 16-archive 17-sleep 18-pause lab-git lab-migrate lab-stale'''.split())
images = {f'配图/{name}.png' for name in figures}
if set(re.findall(r'<img src="(.*?)"', out)) != images:
    raise ValueError('Review new or removed figures before distributing')
for image in images:
    raw = (root / image).read_bytes()
    if not raw.startswith(b'\x89PNG\r\n\x1a\n'):
        raise ValueError(image)
    # Reject textual metadata, private extensions and appended data.
    offset = 8
    while offset < len(raw):
        size = int.from_bytes(raw[offset:offset+4],'big')
        kind = raw[offset+4:offset+8]
        if kind not in (b'IHDR', b'IDAT', b'IEND', b'gAMA', b'sRGB', b'pHYs', b'cHRM', b'PLTE', b'tRNS'):
            raise ValueError((image,kind))
        offset += 12 + size
        if kind == b'IEND':
            break
    if offset != len(raw) or kind != b'IEND':
        raise ValueError(image)
(root/'阅读版.html').write_text(out+'</html>',encoding='utf8')
print(len(files),out.count('<img'),len(out))
