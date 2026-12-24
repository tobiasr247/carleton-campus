import json,sys
import numpy as np
from PIL import Image,ImageDraw
root,out=sys.argv[1],sys.argv[2]
t=json.load(open(root+'/data/terrain.json')); d=json.load(open(root+'/data/campus.json',encoding='utf8'))
h=t['h']
if isinstance(h,str):
    import base64; h=np.frombuffer(base64.b64decode(h),dtype='<i2')
H=np.array(h,float).reshape(t['nz'],t['nx'])*t['scale']
X0,X1,Z0,Z1=-310,40,300,520; S=5
W,Hh=(X1-X0)*S,(Z1-Z0)*S
xs=(np.arange(W)/S+X0-t['x0'])/t['cell']; zs=(np.arange(Hh)/S+Z0-t['z0'])/t['cell']
xi=xs.astype(int);zi=zs.astype(int);fx=xs-xi;fz=(zs-zi)[:,None]
g=(H[zi][:,xi]*(1-fx)+H[zi][:,xi+1]*fx)*(1-fz)+(H[zi+1][:,xi]*(1-fx)+H[zi+1][:,xi+1]*fx)*fz
print('range',g.min(),g.max())
import colorsys
u=np.clip((g-4)/(22-4),0,1)
pal=np.array([[60,90,170],[70,170,190],[120,190,100],[240,220,110],[230,130,60],[190,50,60]],float)
q=u*5;i=np.minimum(q.astype(int),4);f=(q-i)[...,None];im=pal[i]*(1-f)+pal[i+1]*f
gy,gx=np.gradient(g,1/S);im*=np.clip(1-.5*(gx+gy),.55,1.3)[...,None]
im[(np.abs(g%1)<.03)]*=.6
I=Image.fromarray(np.clip(im,0,255).astype('uint8'));D=ImageDraw.Draw(I)
P=lambda p:[((x-X0)*S,(z-Z0)*S) for x,z in p]
for b in d['buildings']:
    p=P(b['outer']);D.line(p+p[:1],fill=(0,0,0),width=3)
    if b.get('name'):
        cx=sum(a for a,_ in p)/len(p);cy=sum(a for _,a in p)/len(p);D.text((cx-40,cy),b['name'],fill=(0,0,0))
for r in d['roads']:
    if r.get('campusTunnel'):continue
    st=r['kind']=='steps';D.line(P(r['pts']),fill=(255,0,255) if st else (255,255,255) if r['kind'] in('footway','path','pedestrian','cycleway') else (90,90,90),width=7 if st else 2)
for x in range(X0,X1,50):
    for z in range(Z0,Z1,50):
        D.text(((x-X0)*S,(z-Z0)*S),f'{x},{z}',fill=(20,20,20))
for x in range(X0+10,X1,20):
    for z in range(Z0+10,Z1,20):
        D.text(((x-X0)*S,(z-Z0)*S),f'{g[(z-Z0)*S,(x-X0)*S]:.1f}',fill=(0,0,90))
I.save(out)
