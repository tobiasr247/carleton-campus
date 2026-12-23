"""Procedural, seamless texture tiles (own work, no photos) -> assets/tex/<name>.jpg + <name>_n.jpg (normal). python -I tools/textures.py"""
import numpy as np, os
from PIL import Image, ImageFilter
N=512; R=np.random.default_rng(7); OUT='assets/tex'; os.makedirs(OUT,exist_ok=True)
fx,fy=np.meshgrid(np.fft.fftfreq(N)*N,np.fft.fftfreq(N)*N); F=np.hypot(fx,fy)
def noise(lo,hi,p=1.0):           # periodic band-passed noise, ~[-1,1]
    s=np.fft.fft2(R.standard_normal((N,N)))*((F>=lo)&(F<=hi))/np.maximum(F,1)**p
    n=np.real(np.fft.ifft2(s)); return n/(np.abs(n).max()+1e-9)
def save(name,rgb,h,strength,q=84):
    Image.fromarray(np.uint8(np.clip(rgb,0,1)*255)).save(f'{OUT}/{name}.jpg',quality=q)
    dx=(np.roll(h,-1,1)-np.roll(h,1,1))*strength; dy=(np.roll(h,-1,0)-np.roll(h,1,0))*strength
    n=np.dstack([-dx,dy,np.ones_like(h)]); n/=np.linalg.norm(n,axis=2,keepdims=True)   # GL convention (+Y up)
    Image.fromarray(np.uint8((n*.5+.5)*255)).save(f'{OUT}/{name}_n.jpg',quality=88)
def tint(c,v): return np.array(c)[None,None,:]*v[:,:,None]
Y,X=np.mgrid[0:N,0:N]
def bricks(cols,rows,joint,vary,bond=.5):
    ch,cw=N/rows,N/cols; r=(Y//ch).astype(int); xo=(X+(r%2)*bond*cw)%N; c=(xo//cw).astype(int)
    ex=np.minimum(xo%cw,cw-xo%cw); ey=np.minimum(Y%ch,ch-Y%ch); e=np.minimum(ex,ey)
    m=np.clip((e-joint)/1.5,0,1); return m,(R.random((rows,cols))*2-1)[r%rows,c%cols]*vary
# neutral tiles (mean ~0.85): multiply by the wall colour
m,v=bricks(8,24,1.3,.09); g=noise(20,200,.4)*.12          # 1.6 m x 1.6 m: 8 bricks x 24 courses
a=(.86+v+g)*m+.76*(1-m); save('brick',np.dstack([a*1.0,a*.99,a*.97]),m*1.0+g,2.2)
a=.87+noise(1,8)*.05+noise(20,250,.3)*.05; pits=np.clip(noise(30,90,.2)-.42,0,1)*1.2; a=a-pits*.4
seam=np.clip(1-np.minimum(np.minimum(X,N-X),np.minimum(Y,N-Y))/2.5,0,1); a-=seam*.22     # 2.4 m formwork panel
save('concrete',np.dstack([a]*3),-pits-seam+noise(20,200,.4)*.1,1.6)
m,v=bricks(2,4,2,.03,0); a=(.9+v+noise(1,4)*.02)*m+.5*(1-m); save('panel',np.dstack([a]*3),m,1.8)  # 3 m metal cladding
m,v=bricks(4,8,2.2,.1); g=noise(4,120,.7)*.14; a=(.85+v+g)*m+.6*(1-m); save('limestone',np.dstack([a,a*.985,a*.94]),m+g*2,2.2) # 2 m
# natural-colour ground tiles
g=noise(60,256,.1); b=noise(1,7); a=.31+b*.03+g*.13; save('asphalt',np.dstack([a,a,a*1.02]),g,1.5)   # 3 m
g=noise(40,256,.1); b=noise(1,6); a=.70+b*.04+g*.06; ln=np.clip(1-np.minimum(Y,N-Y)/2.5,0,1); a-=ln*.25; save('sidewalk',np.dstack([a,a*.985,a*.95]),g*.3-ln,1.4) # 1.5 m slabs
m,v=bricks(8,16,1.6,.13); a=(.85+v+noise(40,250,.3)*.1)*m+.5*(1-m); save('paver',tint([.66,.42,.36],a),m,1.8)  # 1.6 m
g1=noise(50,256,.2); g2=noise(8,50,.4); b=noise(1,6); dry=np.clip(b*.6+g2*.3+.15,0,1)[:,:,None]
grass=np.array([.27,.40,.13])*(1-dry)+np.array([.46,.45,.20])*dry; save('grass',grass*(1+g1*.45+g2*.25)[:,:,None],g1+g2,2.0)  # 3 m
def cells(n):                       # periodic voronoi: ballast / rubble
    p=R.random((n,2))*N; t=R.random(n); d1=np.full((N,N),1e9); d2=d1.copy(); k=np.zeros((N,N),int)
    for i,(px,py) in enumerate(p):
        dx=np.abs(X-px); dx=np.minimum(dx,N-dx); dy=np.abs(Y-py); dy=np.minimum(dy,N-dy); d=np.hypot(dx,dy)
        nearer=d<d1; d2=np.where(nearer,d1,np.minimum(d2,d)); k=np.where(nearer,i,k); d1=np.where(nearer,d,d1)
    return np.clip((d2-d1)/9,0,1),t[k]
e,t=cells(420); a=(.36+t*.34)*(.35+.65*e)+noise(60,256,.2)*.05; save('ballast',np.dstack([a,a*.97,a*.92]),e*2,1.8)   # 1.5 m
fur=noise(6,60,.3); st=np.real(np.fft.ifft2(np.fft.fft2(R.standard_normal((N,N)))*((np.abs(fx)>6)&(np.abs(fx)<60)&(np.abs(fy)<7)))); st/=np.abs(st).max()
a=.42+st*.3+fur*.06; save('bark',np.dstack([a,a*.88,a*.76]),st*3,2.0)     # 1 m, vertical furrows
print({f:os.path.getsize(f'{OUT}/{f}')//1024 for f in sorted(os.listdir(OUT))}, 'KB')
fs=[f for f in sorted(os.listdir(OUT)) if not f.endswith('_n.jpg')]; s=Image.new('RGB',(1280,520))
for i,f in enumerate(fs): s.paste(Image.open(f'{OUT}/{f}').resize((256,256)),(i%5*256,i//5*258))
s.save('docs/shots/r8-tex.jpg')
