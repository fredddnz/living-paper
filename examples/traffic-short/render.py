"""Render the checked model comparison. No network or LLM calls."""
from harbour import (A,B,C,D,W,H,S,city,road,bridge,boat,supports,txt,rect,line,dot,poly,white,ink,mint,red)
from PIL import Image,ImageDraw
from pathlib import Path
import subprocess, math, json, sys, os, bisect
from functools import lru_cache

here=Path(__file__).resolve().parent
trials=json.loads(subprocess.check_output(['node','verify.mjs'],cwd=here))
FPS=30
length=14
ff=os.getenv('FFMPEG','ffmpeg')
starts=[0,5.6,10.3]
colors=['#fbf6e3','#ffbd36','#55e2dc','#ff7755','#ffe886','#88c4ff']
back=city()
for a,b in [(A,C),(C,B),(A,D),(D,B)]:road(ImageDraw.Draw(back),[a,b])
for x,y in [C,D,A,B]:
    d=ImageDraw.Draw(back)
    dot(d,x,y,41,white);dot(d,x,y,36,'#304b5c')

@lru_cache(None)
def vehicle(deg,color):
    im=Image.new('RGBA',(44*S,44*S))
    d=ImageDraw.Draw(im)
    rect(d,5,14,35,18,'#152432',5)
    rect(d,5,13,34,17,color,5)
    rect(d,11,14,21,15,ink,4)
    rect(d,14,14,12,15,color,2)
    rect(d,16,15,9,2,white)
    for y in [15,24]:
        rect(d,36,y,3,4,white,1)
        rect(d,5,y,3,4,'#ff412d',1)
    return im.rotate(-deg,resample=Image.Resampling.BICUBIC)
@lru_cache(None)
def route(points):
    """Round the bends with quadratic arcs. Sample by distance for even headways."""
    curve=[points[0]]
    for a,b,c in zip(points,points[1:],points[2:]):
        def lead(u,v):
            return [x+52*(y-x)/math.dist(u,v) for x,y in zip(u,v)]
        p,q=lead(b,a),lead(b,c)
        for i in range(25):
            t=i/24
            curve.append(tuple(x*(1-t)**2+2*y*t*(1-t)+z*t*t for x,y,z in zip(p,b,q)))
    curve.append(points[-1])
    arc=[0.]
    for u,v in zip(curve,curve[1:]):arc.append(arc[-1]+math.dist(u,v))
    return curve,arc
def flow(im,path,n,t,speed):
    points,arc=route(path)
    for lane in [-1,1]:
        for j in range(n):
            z=(j/n*arc[-1]+t*speed+lane*10)%arc[-1]
            k=bisect.bisect_right(arc,z)
            x,y=points[k-1];u,v=points[k]
            f=(z-arc[k-1])/(arc[k]-arc[k-1])
            a=math.atan2(v-y,u-x)
            x=x+(u-x)*f-12*lane*math.sin(a)
            y=y+(v-y)*f+12*lane*math.cos(a)
            car=vehicle(round(math.degrees(a)),colors[(j*5+lane)%len(colors)])
            im.paste(car,(round((x-22)*S),round((y-22)*S)),car)
def sign(d,x,y,label,color):
    rect(d,x-114,y-30,228,60,ink,30)
    txt(d,x,y+1,label,30,color)
def frame(t):
    i=sum(t>=s for s in starts)-1
    row=trials[i];n=row['cars'];local=t-starts[i]
    delay=[1.55,1.36,.75][i]
    p=min(1,max(0,(local-delay)/.48))
    opened=p>=1
    im=back.copy();d=ImageDraw.Draw(im)
    for j in range(22):
        x=280+((j*79+t*16)%500);y=574+(j*67)%238
        line(d,[(x,y),(x+10+6*math.sin(t*4+j),y)],'#91e6e2',1.6)
    boat(d,435+15*t,590,1)
    boat(d,663-13*t,834,-1)
    if not p:
        for s in range(190,904,46):line(d,[(s,695),(s+21,695)],white,5)
    bridge(d,p)
    # Decorative vehicles illustrate equilibrium flows. Clock time is computed separately.
    if opened:
        flow(im,(A,C,D,B),int(n*.009),t,164-0.028*n)
        supports(d)
    else:
        for path in [(A,C,B),(A,D,B)]:flow(im,path,n//250,t,195-0.021*n)
    for x,y in [A,B]:
        dot(d,x,y,27,ink);dot(d,x,y,21,white)
        dot(d,x,y,11,'#1478f5' if y==A[1] else '#ff643b')
    sign(d,540,635,'OPEN' if opened else ('OPENING' if p else 'CLOSED'),mint if opened else '#ffcb53')
    delta=row['open']-row['closed']
    if opened:
        sign(d,540,761,f'{delta:+} MIN' if delta else 'NO CHANGE',red if delta>0 else mint)
    # Two instruments stay in place so time and policy can be read without sound.
    rect(d,0,0,W,191,ink)
    txt(d,44,48,'TRAFFIC SIMULATION',25,'#95c4d6','lm')
    txt(d,44,118,f'{n:,} cars',67,white,'lm')
    line(d,[(432,30),(432,157)],'#416072',2)
    for x,key,label in [(595,'closed','CLOSED'),(894,'open','OPEN')]:
        c=white if key=='closed' else (red if delta>0 else mint)
        txt(d,x,46,label,26,'#95c4d6')
        txt(d,x,113,str(row[key])+' min' if key=='closed' or opened else '? min',62,c)
    line(d,[(719,114),(770,114)],'#86b0c0',6)
    line(d,[(754,100),(770,114),(754,128)],'#86b0c0',6)
    rect(d,0,1053,W,297,ink)
    txt(d,540,1091,'SHOULD THE SHORTCUT OPEN?',30,'#b3d6e3')
    line(d,[(540,1134),(540,1256)],'#416072',2)
    for x,m in [(273,'GPT-6.3 Astra'),(807,'GPT-6.2 Astra')]:
        txt(d,x,1151,m,37,white)
        answer=({'CLOSE':'NO','OPEN':'YES','TIE':'TIE'}[row['choice']] if opened else '...')
        txt(d,x,1223,answer,63,{'YES':mint,'NO':red,'TIE':'#ffce6b'}.get(answer,'#8cb6c8'))
    txt(d,540,1300,'LIVING PAPER    /    FUCHENG ZHENG    /    AUCKLAND',23,'#9fc6d6')
    rect(d,0,H-9,W*t/length,9,mint)
    return im.resize((W,H),Image.Resampling.BILINEAR)
if __name__=='__main__':
    out=Path(sys.argv[1] if len(sys.argv)>1 else 'traffic.mp4').resolve()
    if out.suffix.lower()=='.png':
        frame(float(sys.argv[2]) if len(sys.argv)>2 else 3).save(out)
    else:
        from sound import soundtrack
        from tempfile import TemporaryDirectory
        with TemporaryDirectory() as tmp:
            audio=Path(tmp)/'sound.wav'
            soundtrack(audio,length,starts)
            cmd=[ff,'-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-framerate',str(FPS),
                 '-i','pipe:0','-i',str(audio),'-c:v','libx264','-threads','5','-preset','veryfast','-crf','16',
                 '-pix_fmt','yuv420p','-c:a','aac','-b:a','160k','-movflags','+faststart',str(out)]
            proc=subprocess.Popen(cmd,stdin=subprocess.PIPE)
            for f in range(length*FPS):proc.stdin.write(frame(f/FPS).tobytes())
            proc.stdin.close()
            if proc.wait():raise RuntimeError('FFmpeg failed')
