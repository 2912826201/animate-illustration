"""Estimate silhouette seams and pack numerical fields for GPU sampling."""
from pathlib import Path
import argparse, json, hashlib, base64
import cv2 as cv
import occlusion as occ4
import performance
import numpy as np

def seam(img,axis):
    # Straighten the agent's centreline; infer each half-width independently.
    points=np.asarray(axis,np.float32)
    length=np.r_[0,np.cumsum(np.linalg.norm(np.diff(points,axis=0),axis=1))]
    L=length[-1]
    if L<14 or np.min(np.diff(length))<2: raise ValueError('short or repeated axis')
    along=np.linspace(0,L,int(L)+1)
    spine=np.stack([np.interp(along,length,c) for c in points.T],1)
    tangent=np.gradient(cv.GaussianBlur(spine,(1,17),3),axis=0)
    norm=tangent[:,::-1]*[-1,1]/np.maximum(.01,np.linalg.norm(tangent,axis=1)[:,None])
    w=int(np.clip(.31*L,8,80))
    ramp=np.linspace(1,0,len(along))
    edges=[]; scores=[]; widths=[]
    for sign in (-1,1):
        x=np.arange(w+4)
        grid=(spine[:,None]+norm[:,None]*sign*x[None,:,None]).astype('float32')
        col=cv.remap(img,grid,None,cv.INTER_LINEAR,borderMode=cv.BORDER_REPLICATE).astype(float)
        grad=np.linalg.norm(col[:,3:w+3]-col[:,:w],axis=-1)
        sharp=np.linalg.norm(col[:,2:w+2]-col[:,1:w+1],axis=-1)
        edge=np.minimum(2,grad/102+sharp/160)
        prior=np.maximum(1.2,.128*L*ramp**.83)
        def trace(weight):
            dev=(x[:w]-prior[:,None])/(2.5+.83*prior[:,None])
            reward=edge-weight*dev**2
            reward[:,:1]-=.45*ramp[:,None]
            reward[-1,2:]-=8
            reward[:,w-2:]-=2
            penalty=np.abs(x[:w,None]-x[None,:w])
            penalty=.14*penalty+.22*penalty**2
            value=reward[0]
            back=[]
            for r in reward[1:]:
                z=value[:,None]-penalty
                back.append(z.argmax(0))
                value=r+z.max(0)
            result=[value.argmax()]
            for b in back[::-1]:result.append(b[result[-1]])
            return np.array(result[::-1])
        path=trace(.45)
        support=edge[np.arange(len(along)),path]
        # Retry weak seams with a narrower search around the tapered guide.
        if (support>.34).mean()<.6:
            alt=trace(.91)
            other=edge[np.arange(len(along)),alt]
            if np.median(other)>=np.median(support)*.8:path,support=alt,other
        scores.append(float(np.mean(support[int(.3*L):]>.34)))
        widths.append(path+1.4)
        edges.append(spine+norm*sign*(path[:,None]+1.4))
    contour=np.vstack([edges[0],edges[1][::-1]])
    mask=np.zeros(img.shape[:2],np.uint8)
    cv.fillPoly(mask,[np.round(contour*8).astype('int32')],255,lineType=cv.LINE_AA,shift=3)
    return mask, round(float(L),1), round(np.sqrt(np.prod(scores)),3),round(float(np.median(np.sum(widths,axis=0))),1)

def run(source,plan,out,shader=None,*,variant="auto"):
    cfg=json.loads(plan.read_text(encoding="utf-8-sig"))
    cfg.pop('customSource',None)
    cfg.pop('rigidMap',None)
    if shader:
        src=shader.read_text(encoding='utf-8')
        if not all(name in src for name in ['directPose','directLight']):
            raise ValueError('provide both directPose and directLight')
        cfg['customSource']=src
    elif cfg.get('exclusive'):
        raise ValueError('exclusive mode requires --shader')
    img=cv.imdecode(np.frombuffer(source.read_bytes(),np.uint8),cv.IMREAD_COLOR)
    if img is None: raise ValueError("Cannot read image: "+str(source))
    H,W=img.shape[:2]
    if [W,H]!=cfg['size']:raise ValueError('wrong plan dimensions')
    for key in ['palette','lights','sweeps','focus','pivot','near','parts','emit','wind','title']:
        if key not in cfg:raise ValueError('missing '+key)
    if len(cfg['palette'])!=2 or any(len(c)!=7 or not c.startswith('#') for c in cfg['palette']):raise ValueError('palette')
    for c in cfg['palette']:bytes.fromhex(c[1:])
    for key,limit,n in [('lights',10,4),('sweeps',6,6)]:
        if len(cfg[key])>limit:raise ValueError('too many '+key)
        for entry in cfg[key]:
            if len(entry)!=n or entry[-1] not in (0,1) or entry[-2]<=0:raise ValueError(entry)
            if key=='sweeps' and entry[:2]==entry[2:4]:raise ValueError('zero length sweep')
    for key in ['pivot','emit']:
        if len(cfg[key])!=4 or min(cfg[key][2:])<=0:raise ValueError(key)
    for x,y,r,s in cfg.get('protect',[]):
        if not all(type(n)==int for n in (x,y,r,s)):raise ValueError('protect needs integer pixel coordinates')
        if not (0<x<W and 0<y<H and min(r,s)>0):raise ValueError('protection ellipse')
    if 'orb' in cfg and (len(cfg['orb'])!=5 or cfg['orb'][2]<=0):raise ValueError('orb')
    if cfg.get('style','ambient') not in ['ambient','plasma','current']:raise ValueError('invalid style')
    if len(cfg.get('arcs',[]))>8 or len(cfg.get('flashes',[]))>24:raise ValueError('too many emitters')
    if 'widths' in cfg and (len(cfg['widths'])!=len(cfg.get('flows',[])) or any(x<=0 for x in cfg['widths'])):raise ValueError('flow widths')
    if cfg['wind'] not in ('lift','out','right','left'):raise ValueError('unknown wind')
    def number(x):
        return type(x) in (float,int) and np.isfinite(x)
    performance.validate(cfg)
    camera=cfg.get("cameraGain")
    if "cameraGain" in cfg and not (number(camera) and 0<=camera<=1):
        raise ValueError("cameraGain must be 0..1")
    gusts=cfg.get("gusts",[])
    if not isinstance(gusts,list) or len(gusts)>6:
        raise ValueError("gusts must be an array of up to six [second, width, gain] events")
    for event in gusts:
        if not (isinstance(event,list) and len(event)==3 and all(map(number,event))
                and 0<=event[0]<6 and .1<=event[1]<=2 and -1.3<=event[2]<=1.3):
            raise ValueError("gusts need [second 0..<6, width .1..2, gain -1.3..1.3]")
    for box in [cfg["focus"],*cfg.get("inspect",[]),*([cfg["lead"]] if "lead" in cfg else [])]:
        if not (len(box)==3 and all(map(number,box)) and 0<=box[0]<W and 0<=box[1]<H and box[2]>0):
            raise ValueError("focus, lead and inspect boxes need [x, y, positive radius] inside image")
    if cfg.get("leadMode","pose") not in ("pose","fx","camera"):
        raise ValueError("leadMode must be pose, fx or camera")
    for part in cfg["parts"]:
        gain=part.get("gain",1)
        if not number(gain) or not 0<=gain<=1.35:raise ValueError("part gain must be 0..1.35")
        if part.get("free") and part.get("material") in ("strand","hem","ribbon"):
            axis=part.get("axis",[])
            if len(axis)<2 or any(len(pt)!=2 or not all(map(number,pt)) for pt in axis):
                raise ValueError("free parts need at least two [x, y] axis points")
    out.mkdir(exist_ok=True,parents=True)
    def field():return np.zeros((H,W),np.uint8)
    def ellipse(a):
        x,y,w,h=a
        if min(w,h)<=0:raise ValueError(a)
        buf=field()
        cv.ellipse(buf,(x,y),(w,h),0,0,360,255,-1)
        return buf
    guard=field()
    for a in cfg.get('protect',[]):guard=cv.max(guard,ellipse(a))
    if 'sway' in cfg:
        keys = cfg['sway']
        if not isinstance(keys,list) or len(keys)<2 or not cfg.get('body'):
            raise ValueError('sway requires body ellipses and at least two [seconds, dx, dy, degrees] keys')
        prev = -1
        for key in keys:
            if not (isinstance(key,list) and len(key)==4 and all(map(number,key))
                    and 0<=key[0]<6 and key[0]>prev):
                raise ValueError('sway keys must be finite and strictly increasing within [0,6)')
            prev = key[0]
        crop = cfg.get('swayCrop',0)
        if not number(crop) or not 0 <= crop < 1:
            raise ValueError('swayCrop must be in [0,1)')
    regions = cfg.get('rigid', [])
    if not isinstance(regions, list) or not isinstance(cfg.get('track',[]),list):
        raise ValueError('rigid must be an array of named polygons')
    times = cfg.get('reviewTimes', [])
    if not isinstance(times, list) or not all(number(t) and 0 <= t < 6 for t in times):
        raise ValueError('reviewTimes must be seconds in [0,6)')
    tracked = cfg.get('track', [])
    if regions or tracked:
        fixed = field()
        for idx,region in enumerate(regions+tracked):
            if not isinstance(region, dict) or not isinstance(region.get('name'), str) or not region['name'].strip():
                raise ValueError('rigid regions need a name')
            points = region.get('polygon')
            if not isinstance(points, list) or len(points) < 3 or not all(
                    isinstance(pt, list) and len(pt)==2 and all(type(n)==int for n in pt)
                    and 0<=pt[0]<W and 0<=pt[1]<H for pt in points):
                raise ValueError('rigid polygon needs at least three in-frame integer points')
            poly = np.array(points, np.int32)
            if abs(cv.contourArea(poly)) < 4:
                raise ValueError('degenerate rigid polygon')
            if idx<len(regions):cv.fillPoly(fixed, [poly], 255)
    if regions:
        feather = cfg.get('rigidFeather', max(16, .08*min(H,W)))
        if not number(feather) or feather < 1:
            raise ValueError('rigidFeather must be at least one pixel')
        # Full weight throughout the polygon. Only the OUTSIDE fades.
        d = cv.distanceTransform(255-fixed, cv.DIST_L2, 5)
        u = np.clip(1-d/feather,0,1)
        weight = np.uint8(np.rint(255*u*u*(3-2*u)))
        cfg['rigidMap'] = 'data:image/png;base64,' + base64.b64encode(cv.imencode('.png',weight)[1]).decode()
        guard = cv.max(guard, fixed)
    safe=cv.dilate(guard,np.ones((5,5),np.uint8))==0
    sheets=[field() for i in range(8)]
    ink=field(); cloth=field(); data=[]; logs=[]; fabric=[]
    detail=cv.cvtColor(img,cv.COLOR_BGR2GRAY)
    detail=cv.absdiff(cv.dilate(detail,np.ones((3,3),np.uint8)),cv.erode(detail,np.ones((3,3),np.uint8)))
    candidates=occ4.prepare(img,cfg,seam,safe,detail)
    bends=[]; lag=None
    for idx,part in enumerate(cfg['parts']):
        name=part['name']
        row={'name':name,'action':'hold'}
        logs.append(row)
        if part['material']=='fan' and part.get('free'):
            line=np.asarray(part.get("axis",[]),float)
            motion=np.asarray(part.get("move",[]),float)
            radius=part.get("radius")
            delay=part.get("lag",.28)
            if (line.shape!=(2,2) or not np.isfinite(line).all() or np.any(line<0)
                    or np.any(line>=[W,H]) or np.linalg.norm(line[1]-line[0])<14
                    or motion.shape!=(2,) or not np.isfinite(motion).all()
                    or not number(radius) or not 4<=radius<=max(W,H)
                    or not number(delay) or not 0<=delay<=1):
                raise ValueError("fan needs axis [root, tip], move [dx,dy], radius >=4 and lag 0..1")
            amplitude=np.linalg.norm(motion)
            if not amplitude or not part.get("gain",1):
                row.update(reason="zero displacement")
                continue
            scale=min(part.get("gain",1),min(.22*radius,.16*np.linalg.norm(line[1]-line[0]),20)/amplitude)
            bends.append((*line,motion*scale,radius,delay))
            if lag is None:lag=field()
            row.update(action="shared-bend",reason="continuous fan",travelCap=round(float(amplitude*scale),2))
            continue
        if part['material']=='cloth' and 'area' in part:
            x,y,rx,ry=part['area']
            if min(rx,ry)<=0:raise ValueError('cloth area requires positive radii')
            ygrid,xgrid=np.ogrid[:H,:W]
            env=np.clip(1-((xgrid-x)/rx)**2-((ygrid-y)/ry)**2,0,1)
            m=np.uint8(255*env*env*(3-2*env))
            m[~safe]=0
            cloth=cv.max(cloth,m)
            row.update(action='bend',reason='附着面内部柔性形变')
            fabric.append(part['area'])
            continue
        if not part.get('free') or part['material'] not in ['strand','hem','ribbon']:
            row.update(reason='硬表面或遮挡约束')
            continue
        axis=part['axis']
        m,L,score,width,amp,risk,reasons=candidates[idx]
        a,b=np.array(axis,dtype=float)[[0,-1]]
        v=b-a
        n=np.array([-v[1],v[0]])/np.linalg.norm(v)
        target={'out':[np.sign(b[0]-cfg['pivot'][0]),-.28],'lift':[.36,-1],'right':[1,-.3],'left':[-1,-.3]}[cfg['wind']]
        n*=np.sign(n@target) or 1
        row.update(edge=score,width=width,textureRisk=round(risk,3),risks=reasons,
                   protected=round(float(np.mean(~safe[m>0])),3))
        if sum(p.get("compare",False) for p in logs)>=8:reasons.append('layer-limit')
        if amp<1.35:reasons.append('small')
        support,flag=occ4.tip_evidence(detail,np.asarray(axis,np.float32))
        row['tipSupport']=support
        if flag=='border-tip':reasons.append(flag)
        if not reasons:
            # Only the diagnostic build can relax the new heuristic. Never
            # bypass explicit shared, protection, neighbours or unsafe repair.
            warnings=[r for r in (flag,'uncertain-seam' if score<.75 else None) if r]
            row.update(compare=True,tipWarnings=warnings)
            if variant=="shared":
                reasons.append("shared-trial")
            elif variant=="auto":
                reasons.extend(warnings)
        if reasons:
            if row['protected']>.25 or part.get('gain',1)<=0 or score<.18:
                row.update(reason='遮挡或轮廓不确定，保留原像素')
            else:
                d=min(16.,.09*L,max(1.,float(amp)))
                bends.append((a,b,n*d))
                row.update(action='shared-bend',reason='邻接或高风险，改为连续位移',travelCap=d)
            continue
        signed=1
        amp=round(float(amp),2)
        fringe=cv.dilate(m,np.ones((5,5),np.uint8))
        m=cv.GaussianBlur(fringe,(5,5),.84)
        m[(~safe)|(ink>0)]=0
        ink=cv.max(ink,m)
        sheets[len(data)]=m
        row.update(action='split',travel=amp)
        data.append([*a,*b,*np.round(n*signed*amp,3).tolist()])
    custom,rejected,edges=occ4.remove_mask(cfg,safe,plan.parent,ink,img)
    cfg['rejectedCutouts']=rejected
    dxdy=occ4.displacement((H,W),bends,cv.distanceTransform(
        np.uint8(safe & (occ4.grow(ink,4)==0)),cv.DIST_L2,3),lag)
    dx,dy=cv.split(dxdy)
    plate=occ4.plate(img,cv.max(ink,custom),guard)
    if np.any(custom) or np.any(ink):
        (out/'reveal.png').write_bytes(cv.imencode('.png',np.where((cv.max(ink,custom)>0)[...,None],plate,img))[1].tobytes())
    cloth=cv.GaussianBlur(cloth,(0,0),2);cloth[~safe]=0
    # Curved paths with a chromatic affinity mask. Encode signed tangent and arc phase.
    flow=np.zeros((H,W,4),np.uint8);flow[:,:,:2]=128
    body=field()
    for e in cfg.get('body',[]):body=cv.max(body,ellipse(e))
    body=cv.GaussianBlur(body,(0,0),W*.038)
    near=field()
    mode=cfg.get('style','ambient')
    for j,points in enumerate(cfg.get('flows',[])):
        coords=np.array(points,np.float32)
        length=np.r_[0,np.cumsum(np.linalg.norm(np.diff(coords,axis=0),axis=1))]
        if length[-1]<5:raise ValueError(points)
        line=np.stack([np.interp(np.arange(int(length[-1])),length,c) for c in coords.T],1)
        line=cv.GaussianBlur(line,(1,81),13)
        track=field()+1
        px,py=np.rint(line).astype(int).T
        px=np.clip(px,0,W-1);py=np.clip(py,0,H-1)
        track[py,px]=0
        dist,lab=cv.distanceTransformWithLabels(track,cv.DIST_L2,5,labelType=cv.DIST_LABEL_PIXEL)
        idx=np.zeros(lab.max()+1,np.int32)
        idx[lab[py,px]]=np.arange(len(line))
        radius=cfg['widths'][j] if 'widths' in cfg else .092*W
        if j in cfg.get('frontPaths',[]):near=cv.max(near,np.uint8(255*np.clip(1.3-(dist/(radius*1.35))**2,0,1)))
        ty,tx=np.nonzero((dist<1.25*radius)&safe)
        phase=idx[lab[ty,tx]]
        tangent=np.gradient(line,axis=0)[phase]
        col=img[ty,tx].astype(float)
        hue=np.array(list(bytes.fromhex(cfg['palette'][0][1:]))[::-1],float)
        chroma=hue-hue.mean()
        match=np.clip((np.sum(col*chroma,axis=1))/(np.linalg.norm(chroma)*92+1),0,1)
        v=np.clip(1.-(dist[ty,tx]/(1.25*radius))**2,0,1)
        weight=v*v*(3.-2.*v)*((.77+.23*match) if mode=='current' else (.10+.90*match))
        if cfg.get('radiance',{}).get('trace'):
            # Track painted highlights even when the core is neutral white.
            bright=np.clip((np.min(col,axis=1)-148.)/95.,0,1)
            weight=np.maximum(weight,bright*v*v*(3.-2.*v))
        use=weight*255>flow[ty,tx,2]
        flow[ty[use],tx[use]]=np.column_stack([128+tangent[use]*124,weight[use]*255,255*phase[use]/len(line)]).clip(0,255).astype('uint8')
    if mode=='current':
        flow[:,:,:2]=cv.GaussianBlur(flow[:,:,:2],(0,0),3.)
        flow[:,:,2]=cv.GaussianBlur(flow[:,:,2],(0,0),1.7)
        flow[~safe,2]=0
        near=cv.GaussianBlur(near,(0,0),14.)
    # Pack fields as RGB to avoid premultiplication loss in browser image decoders.
    def encode(a):
        return 'data:image/png;base64,'+base64.b64encode(cv.imencode('.png',a[...,::-1])[1]).decode()
    maps=[encode(np.dstack(t)) for t in [sheets[:3],sheets[3:6],sheets[6:]+[cloth if lag is None else lag],[dx,dy,guard],[flow[:,:,0],flow[:,:,1],flow[:,:,2]],[flow[:,:,3],ink,cloth],[body,near,custom]]]
    maps.append(encode(plate[:,:,::-1]))
    report={'source_sha256':hashlib.sha256(source.read_bytes()).hexdigest(),'parts':logs,'lineConflicts':edges,'rejectedCutouts':rejected,'maxBend':round(float(np.max(np.linalg.norm(dxdy.astype(float)-128,axis=2)))/6,2)}
    report.update(rigidRegions=[r['name'] for r in regions])
    report.update(variant=variant,plan_sha256=hashlib.sha256(plan.read_bytes()).hexdigest(),
                  shader_sha256=hashlib.sha256(shader.read_bytes()).hexdigest() if shader else None)
    (out/'fit.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    if __name__=="__main__":print(json.dumps(logs,ensure_ascii=False))
    cfg.update(locks=data,cloth=fabric,hasLagMap=lag is not None)
    art='data:image/png;base64,'+base64.b64encode(cv.imencode('.png',img)[1]).decode()
    template=(Path(__file__).resolve().parents[1]/'assets/player.html').read_text(encoding='utf-8')
    if cfg.get('expression') or cfg.get('radiance'):
        fx=(Path(__file__).resolve().parents[1]/'assets/performance.js').read_text(encoding='utf-8')
        template=template.replace('/*PERFORMANCE*/',fx)
    obj=json.dumps([cfg,[art,*maps]],ensure_ascii=False).replace('<','\\u003c')
    (out/'index.html').write_text(template.replace('/*PAYLOAD*/',obj),encoding='utf-8')
    return report

if __name__=='__main__':
    p=argparse.ArgumentParser()
    for arg in ('source','plan','out'):p.add_argument(arg,type=Path)
    p.add_argument('--shader',type=Path)
    run(**vars(p.parse_args()))
