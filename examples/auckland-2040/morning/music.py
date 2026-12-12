"""Original score for both morning edits. Generate with python morning/music.py."""
import numpy as np
import wave
from pathlib import Path
def score(seconds, name):
    rate=48000
    rng=np.random.default_rng(63)
    audio=np.zeros((seconds*rate,2))
    def put(at,v,pan=0):
        start=round(at*rate)
        if start<0:v=v[-start:];start=0
        v=v[:len(audio)-start]
        audio[start:start+len(v),0]+=v*(1-pan)**.5
        audio[start:start+len(v),1]+=v*(1+pan)**.5
    def times(n):return np.arange(round(n*rate))/rate
    def note(at,f,d,a,pan=0):
        t=times(2.9)
        wavelet=np.sin(2*np.pi*t*f)+.29*np.sin(2*np.pi*t*f*2.008)+.12*np.sin(2*np.pi*t*f*3.011)
        put(at,a*wavelet*np.exp(-d*t)*np.minimum(t*170,1)*np.minimum((2.9-t)*22,1),pan)
    def noise(t,f,w):
        hz=np.fft.rfftfreq(len(t),1/rate)
        y=np.fft.irfft(np.fft.rfft(rng.normal(size=len(t)))*np.exp(-((hz-f)/w)**2),n=len(t))
        return y/np.std(y)
    def drum(at,a):
        t=times(.93)
        put(at,a*np.minimum(t*220,1)*np.exp(-7*t)*np.sin(np.cumsum(2*np.pi*(51+156*np.exp(-41*t))/rate)))
    def wind(at,scale):
        t=times(1.2)
        for sign in [-1,1]:
            put(at-.63,scale*(noise(t,395,315)+.22*noise(t,2500,1940))*np.exp(-((t-.57-sign*.071)/.206)**2),sign*.72)
    chords=[[73.42,110,146.83,220,329.63],[58.27,116.54,174.61,220,293.66],[87.31,130.81,174.61,261.63,329.63],[65.41,98,164.81,196,293.66]]
    edits=[0,2.2,4,7,10,13,15.95,19.58,23.05,25] if seconds==25 else [0,2.2,4,7,10,13.45,15]
    for i,(a,b) in enumerate(zip(edits,edits[1:])):
        chord=chords[[0,1,2,3,0,1,2,3,0][i]]
        drum(a,.42)
        if i:wind(a,.083)
        for j,f in enumerate(chord):note(a+.026*j,f,.94,.155 if j<2 else .066,.32*(-1)**j)
        for k,x in enumerate(np.arange(a,b-.18,.25)):
            if k%2==0 and k:drum(x,.175 if k%4 else .23)
            if k%4==2:
                t=times(.16);put(x,noise(t,950,780)*np.exp(-26*t)*.093)
            tone=chord[[3,4,1,3,2,3,1,4][k%8]]
            note(x,tone*2,6,.052,.39*(-1)**k)
            note(x+.14,tone*2,7,.016,-.39*(-1)**k)
            t=times(.085);put(x+.122,noise(t,8500,3600)*np.exp(-72*t)*.03,.4*(-1)**k)
    t=times(4)
    put(0,(noise(t,550,490)*.021+noise(t,190,110)*.032)*np.sin(np.pi*t/4))
    for at in [2.73,2.93]:
        note(at,378,8,.067);note(at,482,8,.056)
    t=times(3)
    put(4,noise(t,215,157)*np.sin(np.pi*t/3)*.049)
    put(4,.046*np.sin(2*np.pi*(272*t+92*np.sin(t*1.22)))*np.sin(np.pi*t/3))
    for x in np.linspace(7.36,9.36,16):note(x,1130-(x-7.36)*215,55,.077)
    for f in [57,115,229]:
        put(10,np.sin(np.cumsum(2*np.pi*f/rate*(1+t*.41-.35*(t>1.5))))*.075*np.sin(t*np.pi/3))
    if seconds==25:
        t=times(3.62)
        put(15.95,(noise(t,188,130)*.04+noise(t,4200,3400)*.012)*np.sin(np.pi*t/3.62))
        for f in [233,349,466]:note(16.33,f,2.8,.044)
        for a in [20.95,21.13]:note(a,783.99,4,.095)
    end=edits[-2]
    for i,f in enumerate([220,329.63,440,659.25]):note(end+i*.09,f,2,.12)
    t=times(seconds)
    audio=np.tanh(audio*1.66)*(np.minimum(t*80,1)*np.minimum((seconds-t)*2.1,1))[:,None]
    with wave.open('out/'+name+'/score.wav','wb') as wav:
        wav.setparams((2,2,rate,0,'NONE','not compressed'))
        wav.writeframes((audio*24600/np.abs(audio).max()).astype('<i2').tobytes())
for duration,folder in [(15,'morning'),(25,'pulse')]:
    Path('out',folder).mkdir(exist_ok=True,parents=True)
    score(duration,folder)
