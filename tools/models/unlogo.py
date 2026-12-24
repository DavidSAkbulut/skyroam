# The A380 download carries sponsor logos and a hand-written name: paint them out, and join the red stripe where the name covered it.
import struct,json,io,sys,numpy as np
from PIL import Image
from scipy.ndimage import binary_dilation
src,out=sys.argv[1:]; raw=open(src,'rb').read(); n=struct.unpack('<I',raw[12:16])[0]; j=json.loads(raw[20:20+n]); bb=raw[28+n:]
mi=[m for m in j['materials'] if m['name'].endswith('body')][0]; t=j['textures'][mi['pbrMetallicRoughness']['baseColorTexture']['index']]; i=t.get('source',t.get('extensions',{}).get('EXT_texture_webp',{}).get('source')); bv=j['images'][i]['bufferView']; v=j['bufferViews'][bv]; s=v.get('byteOffset',0)
im=Image.open(io.BytesIO(bb[s:s+v['byteLength']])).convert('RGB'); W,H=im.size; print(W,H,j['images'][i]['mimeType']); a=np.asarray(im).astype(int).copy(); k=W/1024
box=lambda x0,y0,x1,y1:(slice(int(y0*k),int(y1*k)),slice(int(x0*k),int(x1*k)))
for q in ((95,112,310,162),(100,530,318,580)): a[box(*q)]=255                                           # sponsor logos
for (q,) in (((345,85,470,135),),((5,325,95,400),),((355,480,478,560),),((0,770,95,820),)):   # the name, over the stripe
    r=a[box(*q)]; red=(r[...,0]>170)&(r[...,1]<90)&(r[...,2]<90); dark=r.max(-1)<150; col=np.where(red.any(0))[0]
    top=np.array([np.where(red[:,c])[0].min() for c in col]); bot=np.array([np.where(red[:,c])[0].max() for c in col]); X=np.arange(r.shape[1]); full=(bot-top)>=np.percentile(bot-top,60)
    cols=binary_dilation(dark.any(0),iterations=int(6*k)); r[:,cols]=255; T=np.interp(X,col[full],top[full]); B=np.interp(X,col[full],bot[full]); yy=np.arange(r.shape[0])[:,None]; band=(yy>=T)&(yy<=B)&(X>=col.min())&(X<=col.max()); r[band&cols]=(254,0,0); a[box(*q)]=r
o=Image.fromarray(a.clip(0,255).astype('uint8')); f=io.BytesIO(); o.save(f,'PNG'); new=f.getvalue(); j['images'][i]['mimeType']='image/png'
d=bytearray()
for w,b in enumerate(j['bufferViews']):
    s=b.get('byteOffset',0); data=new if w==bv else bb[s:s+b['byteLength']]
    while len(d)%4: d.append(0)
    b['byteOffset']=len(d); b['byteLength']=len(data); d+=data
while len(d)%4: d.append(0)
j['buffers'][0]['byteLength']=len(d); js=json.dumps(j).encode(); js+=b' '*(-len(js)%4)
open(out,'wb').write(struct.pack('<4sIIII',b'glTF',2,28+len(js)+len(d),len(js),0x4E4F534A)+js+struct.pack('<II',len(d),0x004E4942)+d)
