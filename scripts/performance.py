"""Validate optional expression and light choreography before shader assembly."""
import math
import re

def validate(cfg):
    W,H=cfg["size"]
    def test(ok,msg):
        if not ok: raise ValueError(msg)
    def scalar(x):
        return type(x) in (int,float) and math.isfinite(x)
    def row(r,n):
        return isinstance(r,list) and len(r)==n and all(map(scalar,r))
    def color(x):
        return isinstance(x,str) and re.fullmatch('#[a-fA-F0-9]{6}',x)
    def items(obj,k,n,minimum=0):
        a=obj.get(k,[])
        test(isinstance(a,list) and minimum<=len(a)<=n,k+" needs "+str(minimum)+".."+str(n)+" entries")
        return a
    def checkbox(box):
        return row(box,4) and 0<=box[0]<W and 0<=box[1]<H and min(box[2:])>0
    def inside(p):
        return row(p,2) and 0<=p[0]<W and 0<=p[1]<H
    if 'expression' in cfg:
        e=cfg['expression']
        test(isinstance(e,dict) and checkbox(e.get('focus')),'expression.focus needs [x,y,halfWidth,halfHeight]')
        last=-1
        for key in items(e,'keys',64,2):
            test(row(key,7) and 0<=key[0]<6 and last<key[0] and 0<=key[1]<=1 and max(map(abs,key[2:]))<=1,
                 'expression.keys must be sorted [seconds, lid 0..1, lookX, lookY, brow, smile, jaw] with values in -1..1')
            last=key[0]
        test(e.get('eyes') or e.get('muscles'),'expression needs eyes or muscles')
        for eye in items(e,'eyes',4):
            test(isinstance(eye,dict),'eye must be an object')
            test('glint' not in eye or color(eye['glint']),'glint needs #RRGGBB')
            iris=eye.get('iris')
            test(row(iris,5) and inside(iris[:2]) and min(iris[2:4])>0,'iris needs [x,y,rx,ry,angle]')
            test(row(eye.get('gaze'),2) and min(eye['gaze'])>=0,'gaze needs two pixel limits')
            test(all(color(eye.get(k)) for k in ['ink','shadow','skin','white']),'eye colors need #RRGGBB')
            test(scalar(eye.get('line')) and eye['line']>0,'eye.line must be positive')
            last=-1
            for v in items(eye,'lid',24,3):
                test(row(v,3) and last<v[0]<W and 0<=v[1]<=v[2]<H,'lid needs increasing [x,upper,lower] columns')
                last=v[0]
            test(eye['lid'][0][0]<iris[0]<last,'iris center must be between eye corners')
            for box in items(eye,'cover',8):
                test(row(box,5) and checkbox(box[:4]),'cover needs [x,y,rx,ry,angle]')
        for m in items(e,'muscles',24):
            test(isinstance(m,dict) and m.get('driver') in ['brow','smile','jaw','lid'],'unknown muscle driver')
            b=m.get('area')
            test(row(b,5) and checkbox(b[:4]) and row(m.get('move'),2),'muscle needs area and move')
            test(scalar(m.get('split',0)) and abs(m.get('split',0))<=b[3]*.4,'split exceeds local support')
    if 'radiance' in cfg:
        r=cfg['radiance']
        test(isinstance(r,dict) and (r.get('strokes') or r.get('spills') or r.get('sprays') or r.get('trace')),'radiance needs trace, strokes, sprays or spills')
        if 'trace' in r:
            tr=r['trace']
            test(isinstance(tr,dict) and color(tr.get('color')) and cfg.get('flows'),'trace needs color and flows')
            test(row(tr.get('pulse'),3) and min(tr['pulse'])>=0 and tr['pulse'][2]<=1,'pulse needs [travel, boost, attenuation]')
            test(all(isinstance(v,list) and len(v)>=2 and all(row(p,2) for p in v) for v in cfg['flows']),'trace path format')
        for event in items(r,'events',8,1):
            test(row(event,4) and 0<=event[0]<6 and .025<=event[1]<=2 and .025<=event[2]<=2 and 0<event[3]<=2,
                 'radiance.events needs [seconds, attack, decay, strength]')
        for v in items(r,'strokes',24):
            test(isinstance(v,dict) and color(v.get('color')),'stroke needs color')
            test(inside(v.get('start')) and inside(v.get('end')) and math.dist(v['start'],v['end'])>2,'stroke endpoints')
            test(row(v.get('shape'),4) and min(v['shape'])>=0 and v['shape'][0]>0,'shape needs [width, jitter, travel, gain]')
            test(scalar(v.get('delay',0)),'delay must be seconds')
        for v in items(r,'spills',24):
            test(isinstance(v,dict) and checkbox(v.get('area')) and color(v.get('color')),'spill needs area and color')
            test(row(v.get('light'),3) and min(v['light'][1:])>=0,'light needs [delay, gain, star]')
        for v in items(r,'sprays',8):
            test(isinstance(v,dict) and inside(v.get('start')) and color(v.get('color')),'spray start and color')
            test(row(v.get('vector'),2) and math.hypot(*v['vector'])>2,'spray needs nonzero travel vector')
            fan=v.get('fan')
            test(row(fan,4) and 0<fan[0]<=360 and type(fan[1])==int and 1<=fan[1]<=64 and fan[2]>0 and 0<fan[3]<4,'fan needs [angle, count, radius, lifetime]')
            test(scalar(v.get('delay',0)),'delay must be seconds')
        test(scalar(r.get('rigidGain',1)) and 0<=r.get('rigidGain',1)<=1,'rigidGain range 0..1')
        for box in items(r,'shield',12):
            test(checkbox(box),'shield needs [x,y,rx,ry]')
        test(scalar(r.get('dim',0)) and 0<=r.get('dim',0)<=.6,'dim range 0..0.6')
