"""Occlusion-aware preflight, shared deformation and clean plates."""
from pathlib import Path
import cv2 as cv
import numpy as np

def grow(m,r):
    return cv.dilate(m,np.ones((2*r+1,2*r+1),np.uint8))

def prepare(img,cfg,seam,safe,detail):
    H,W=img.shape[:2]
    items={}
    for i,p in enumerate(cfg['parts']):
        if p.get('free') and p['material'] in ('strand','hem','ribbon'):
            pts=np.asarray(p['axis'],np.float32)
            if pts.ndim!=2 or pts.shape[1]!=2 or len(pts)<2 or np.any(pts<0) or np.any(pts>=[W,H]):
                raise ValueError('axis outside image')
            m,L,score,w=seam(img,pts)
            a,b=pts[0],pts[-1]
            span=float(np.linalg.norm(b-a))
            if span<.5*L:raise ValueError('use a shared custom warp for a folded axis')
            riskRing=(grow(m,5)>80)&(grow(m,2)<=80)
            risk=float(np.mean(detail[riskRing]>36)) if riskRing.any() else 1.
            gain=np.clip(float(p.get('gain',1)),0,1.35)
            amp=min(.15*L,.99*w,.017*W)*min(1,score/.87)*gain*(1-.43*risk)
            items[i]=(m,L,score,w,amp,risk)
    # Both candidates participate, including ones rejected later. No sequential
    # clipping against an earlier layer. Reserve the entire motion envelope.
    reach=np.zeros((H,W),np.uint16)
    for m,L,score,w,amp,risk in items.values():
        reach+=grow(m,int(np.ceil(amp*1.65))+4)>0
    for i,(m,L,score,w,amp,risk) in list(items.items()):
        p=cfg['parts'][i]
        r=int(np.ceil(amp*1.65))+4
        envelope=grow(m,r)>0
        near=bool(np.any(reach[envelope]>1))
        protected=not np.all(safe[envelope])
        a,b=np.array(p['axis'])[[0,-1]]
        v=b-a
        unit=v/np.linalg.norm(v)
        far=b+unit*min(L*.14,10)
        # Does the supposed tip still continue as a high-contrast stroke?
        x,y=np.rint(far).astype(int)
        tail=detail[max(y-3,0):max(0,y+4),max(x-3,0):max(0,x+4)]
        continuation=bool(tail.size and (tail>45).mean()>.18)
        reasons=[k for k,flag in [('swept-neighbor',near),('swept-guard',protected),
            ('weak-edge',score<.58),('complex-reveal',risk>.26),
            ('open-tip',continuation),('shared-root',p.get('shared',False)),
            ('curvature',np.linalg.norm(v)<.89*L)] if flag]
        items[i]=(m,L,score,w,amp,risk,reasons)
    return items

def displacement(shape,bends,clearance):
    # One vector per pixel. Overlap blends displacements, never two copies of the line.
    H,W=shape
    field=np.zeros((H,W,2),np.float32)
    weights=np.zeros(shape,np.float32)
    for a,b,d in bends:
        v=b-a
        L=np.linalg.norm(v)
        rad=max(12.,.4*L)
        x0,y0=np.maximum(0,np.floor(np.minimum(a,b)-rad)).astype(int)
        x1,y1=np.minimum([W,H],np.ceil(np.maximum(a,b)+rad+1)).astype(int)
        yy,xx=np.mgrid[y0:y1,x0:x1]
        u=np.clip(((xx-a[0])*v[0]+(yy-a[1])*v[1])/L**2,0,1)
        r=np.hypot(xx-a[0]-u*v[0],yy-a[1]-u*v[1])/rad
        m=np.maximum(0,1-r*r)**2*u*u*(3-2*u)
        field[y0:y1,x0:x1]+=m[...,None]*d
        weights[y0:y1,x0:x1]+=m
    field/=np.maximum(1,weights[...,None])
    field*=np.clip(clearance/20.,0,1)[...,None]
    if bends:
        # Bound the local gradient to avoid folds under the strongest audition.
        dy,dx=np.gradient(field,axis=(0,1))
        peak=np.sqrt((dy**2+dx**2).sum(axis=2)).max()
        field*=min(1.,.43/max(.001,float(peak)))
    return np.uint8(np.clip(np.rint(field*6)+128,0,255))

def plate(img,mask,guard):
    if not mask.any():return np.zeros_like(img)
    # Guarded pixels and isolated hot pixels are never donors in the repair band.
    hole=np.uint8(mask>0)*255
    band=grow(hole,10)
    med=cv.medianBlur(img,5)
    hot=(np.max(cv.absdiff(img,med),axis=2)>44)&(band>0)
    base=img.copy()
    base[hot]=med[hot]
    avoid=cv.bitwise_or(hole,cv.bitwise_and(guard,band))
    patch=cv.inpaint(base,avoid,4,cv.INPAINT_NS)
    out=np.zeros_like(img)
    sel=grow(hole,3)>0
    out[sel]=patch[sel]
    return out

def line_conflicts(img,ellipses):
    """Catch thin structural edges missed by the agent's protection ellipses."""
    if not ellipses:return []
    segments=cv.createLineSegmentDetector(cv.LSD_REFINE_STD).detect(cv.cvtColor(img,cv.COLOR_BGR2GRAY))[0]
    if segments is None:return []
    starts,ends=segments[:,0,:2],segments[:,0,2:]
    vectors=ends-starts
    lengths=np.linalg.norm(vectors,axis=1)
    blocked=[]
    for i,(x,y,rx,ry) in enumerate(ellipses):
        t=np.clip(np.sum((np.array([x,y])-starts)*vectors,axis=1)/np.maximum(1.,lengths**2),0,1)
        offset=starts+t[:,None]*vectors-[x,y]
        distance=np.linalg.norm(offset/[rx+2,ry+2],axis=1)
        if np.any((distance<=.83)&(lengths>max(26,3*max(rx,ry)))):
            blocked.append(i)
    return blocked

def remove_mask(cfg,safe,root,axes,img):
    # Optional alpha matte for a custom moving layer or small removable details.
    h,w=safe.shape
    mask=np.zeros((h,w),np.uint8)
    rejected=[]
    edges=line_conflicts(img,cfg.get("cutouts",[]))
    occupied=(~safe)|(axes>0)
    if cfg.get('matte'):
        p=Path(cfg['matte'])
        if p.name!=str(p):raise ValueError('matte must be a sibling file')
        image=cv.imread(str(root/p),cv.IMREAD_GRAYSCALE)
        if image is None or image.shape!=safe.shape:raise ValueError('invalid matte')
        if np.any((grow(image,3)>0)&occupied):raise ValueError('matte intersects protected geometry or moving strands')
        mask=image
    for i,entry in enumerate(cfg.get('cutouts',[])):
        x,y,rx,ry=entry
        if min(rx,ry)<=0 or any(type(n)!=int for n in entry):raise ValueError('cutout ellipse')
        x0,x1=x-rx-4,x+rx+5
        y0,y1=y-ry-4,y+ry+5
        if i in edges or min(x0,y0)<0 or x1>w or y1>h or occupied[y0:y1,x0:x1].any():
            rejected.append(i)
            continue
        cv.ellipse(mask,(x,y),(rx,ry),0,0,360,255,-1,cv.LINE_AA)
    return mask,rejected,edges
