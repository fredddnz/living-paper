"""Original vector-style harbour set, built from primitives. Coordinates in design pixels."""
from PIL import Image, ImageDraw, ImageFont
from functools import lru_cache
import math, os, random
from pathlib import Path

W,H,S=1080,1350,2
ink='#0b2435'
white='#fffbed'
mint='#aff465'
red='#ff775b'
A,C,D,B=(540,982),(133,695),(947,695),(540,408)
def pts(p):return [(round(x*S),round(y*S)) for x,y in p]
def poly(d,p,c):d.polygon(pts(p),fill=c)
def line(d,p,c,w=2):d.line(pts(p),fill=c,width=round(w*S),joint='curve')
def rect(d,x,y,w,h,c,r=0):
    d.rounded_rectangle(pts([(x,y),(x+w,y+h)]),radius=int(r*S),fill=c)
def dot(d,x,y,r,c,q=None):
    q=q or r
    d.ellipse(pts([(x-r,y-q),(x+r,y+q)]),fill=c)
@lru_cache(None)
def font(n,b=True):
    folder=Path(os.getenv('TRAFFIC_FONTS','C:/Windows/Fonts'))
    return ImageFont.truetype(str(folder/('arialbd.ttf' if b else 'arial.ttf')),round(n*S))
def txt(d,x,y,s,n,c=white,anchor='mm',bold=True):
    d.text((round(x*S),round(y*S)),s,font=font(n,bold),fill=c,anchor=anchor)
def diamond(x,y,w,h):return [(x-w,y),(x,y-h),(x+w,y),(x,y+h)]
def block(d,x,y,w,h,ht,colors,windows=False):
    top,left,right=colors
    a,b,c,e=diamond(x,y,w,h)
    line(d,[(x-w,y),(x,y+h),(x+w,y)],'#579b87',5)
    for side,k,col in [(a,-1,left),(c,1,right)]:
        poly(d,[side,e,(x,y+h-ht),(side[0],y-ht)],col)
        if windows:
            for j in range(8,int(ht)-3,11):
                for i in range(2,int(w)-4,9):
                    line(d,[(x+k*u,y+h-h*u/w-j) for u in (i+1,i+6)],top if k<0 else '#5489a0',4)
    poly(d,diamond(x,y-ht,w,h),top)
    line(d,[(x-w,y-ht),(x,y+h-ht),(x+w,y-ht)],'#fffad6',1)
def tree(d,x,y,n):
    dot(d,x-3,y+2,n+4,'#629c64',n*.56)
    line(d,[(x,y),(x,y-n)],'#886440',4)
    dot(d,x,y-n,n,'#147964',n*1.24)
    dot(d,x-2,y-1.3*n,n*.81,'#45ab54',n)
    dot(d,x-4,y-1.74*n,n*.53,'#abdb57',n*.59)
def tower(d,x,y):
    dot(d,x,y,36,'#477c70',10)
    poly(d,[(x-15,y),(x-6,y-125),(x+6,y-125),(x+16,y)],'#f5ebcc')
    poly(d,[(x,y),(x,y-105),(x+6,y-105),(x+16,y)],'#7798ae')
    for h,r,c in [(99,13,'#526e87'),(104,21,'#f8e7b6'),(110,26,ink),(117,30,'#f6f5da'),(123,22,'#438496'),(128,17,'#f6f5da')]:
        dot(d,x,y-h,r,c,6)
    line(d,[(x,y-129),(x,y-155)],white,11)
    dot(d,x,y-148,12,ink,4)
    line(d,[(x,y-151),(x,y-200)],'#fef1ce',4)
    dot(d,x,y-200,4,red)
def city():
    rng=random.Random(222)
    im=Image.new('RGB',(W*S,H*S),'#3cc6cc')
    d=ImageDraw.Draw(im)
    # Angular shallows, depths and a mountainous horizon.
    for y,r in [(690,420),(692,365),(702,305)]:
        dot(d,535,y,670,['#27b8c7','#18a9c1','#1599b4'][[690,692,702].index(y)],r)
    for i in range(450):
        x,y=rng.randint(0,W),rng.randint(220,1160)
        line(d,[(x,y),(x+rng.randint(4,32),y)],rng.choice(['#70ddda','#69d7db','#188da6']),1.5)
    for sign,base in [(1,0),(-1,1390)]:
        shore=[(-40,413),(56,366),(175,405),(280,339),(457,364),(542,319),(685,390),(872,321),(1150,370)]
        poly(d,[(x,base+sign*y) for x,y in shore]+[(1150,base),(-40,base)],'#9cdcb1')
    coast=[(-80,239),(760,187),(1180,212),(1110,510),(1010,472),(943,507),(856,462),(779,508),(682,464),(558,548),(475,491),(378,550),(317,507),(227,548),(126,490),(-75,564)]
    def island(points):
        for shift,color in [(18,'#a4eee0'),(12,'#386c7c'),(6,'#c09878'),(0,'#ffebba')]:
            poly(d,[(x,y+shift) for x,y in points],color)
        poly(d,[(540+(x-540)*.975,y-8) for x,y in points],'#91ca79')
    island(coast)
    island([(x,1390-y) for x,y in coast])
    for x in [89,991]:
        island(diamond(x,700,183,158))
    for x,y,w in [(390,546,42),(735,580,57),(316,811,51),(641,860,30),(833,788,32)]:
        island(diamond(x,y,w,w*.5))
        for u in [-12,2,12]:tree(d,x+u,y-4,10)
    palette=[('#faf3ce','#c2c7bd','#55758d'),('#ffc47d','#f7815b','#b95342'),('#b7f3ec','#5bb5bd','#29758e'),('#f8fbda','#76a7bb','#426886')]
    # Two neighbourhoods with roofs, aircon units, gardens and the skyline.
    for y in [297,345,398,452,492,916,966,1016,1066,1116,1170]:
        for x in range(-25,1140,77):
            x+=rng.randrange(-11,11)
            if abs(x-540)<66 and (y>870 or y>394):continue
            if y in [916,492] and 190<x<910:continue
            if abs(x-540)<175 and y==966:continue
            tree(d,x+32,y+5,rng.randrange(10,21))
            if rng.random()<.17:continue
            high=y<=398 and 220<x<888
            ht=rng.randint(50,132) if high else rng.randint(14,35)
            w=rng.randint(23,36)
            block(d,x,y,w,w*.49,ht,rng.choice(palette),True)
            block(d,x+3,y-ht,11,5,6,palette[0])
    for x in [20,1062]:
        for y in range(584,816,34):
            tree(d,x+rng.randint(-14,15),y,rng.randrange(14,24))
    tower(d,440,398)
    return im
def road(d,p,width=59):
    for w,c,dy in [(width+15,'#12758a',13),(width+11,'#68798a',7),(width+9,'#fff0cd',0),(width,'#304b5c',0)]:
        line(d,[(x,y+dy) for x,y in p],c,w)
        for x,y in p:dot(d,x,y+dy,w/2,c)
    for (x,y),(u,v) in zip(p,p[1:]):
        count=round(math.hypot(u-x,v-y)/30)
        for i in range(count):
            line(d,[(x+(u-x)*z/count,y+(v-y)*z/count) for z in (i,i+.5)],'#f8efd1',2.2)
def boat(d,x,y,k):
    line(d,[(x-45*k,y+6),(x,y),(x-43*k,y-6)],'#95e9e2',2)
    poly(d,[(x-18,y),(x+18,y),(x+9,y+7),(x-12,y+7)],'#153d54')
    poly(d,[(x-15*k,y-3),(x,y-39),(x,y-3)],'#fffcd9')
    poly(d,[(x+4*k,y-3),(x+4*k,y-28),(x+16*k,y-3)],'#ffb64b')
def bridge(d,p):
    # Extend the new deck out from the two shores.
    if p<=0:return
    for q,k in [(C,1),(D,-1)]:
        x,y=q
        u=x+k*407*p
        for dy,c in [(8,'#18586b'),(0,'#ffb23c')]:
            rect(d,min(x,u),y-33+dy,abs(u-x),66,c)
        rect(d,min(x,u),y-26,abs(u-x),52,'#304b5c')
        if p>.22:
            for a in range(52,int(p*402),64):
                line(d,[(x+k*(a-8),y-7),(x+k*a,y),(x+k*(a-8),y+7)],'#ffcb53',3)
def supports(d):
    for x in [320,760]:
        for j in [-1,1]:
            for r in [45,97,143]:
                line(d,[(x,648),(x+j*r,721)],'#f6e4bf',2)
        rect(d,x-6,640,12,92,'#af5535')
        rect(d,x-6,640,7,90,'#ff8956')
        dot(d,x,639,6,white)
