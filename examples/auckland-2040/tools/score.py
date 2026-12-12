"""Original score and location-inspired sound design. No recorded samples."""
from pathlib import Path
import wave,numpy as np
R=48000
rng=np.random.default_rng(2040)
t=np.arange(R*15)/R
music=np.zeros((len(t),2))
def mix(y,pan=0):
    music[:,0]+=y*(1-pan)**.5
    music[:,1]+=y*(1+pan)**.5
def noise(freq,bw):
    h=np.fft.rfftfreq(len(t),1/R)
    a=np.fft.irfft(np.fft.rfft(rng.normal(size=len(t)))*np.exp(-((h-freq)/bw)**2))
    return a/a.std()
def tone(hz):
    return np.sin(2*np.pi*np.cumsum(hz)/R)
def bell(at,fr,d,amp,pan=0):
    x=np.maximum(0,t-at)
    y=np.minimum(x*240,1)*np.exp(-d*x)
    mix(amp*y*(np.sin(2*np.pi*fr*x)+.22*np.sin(2*np.pi*fr*2.002*x)+.09*np.sin(2*np.pi*fr*4.05*x)),pan)
def pul(a,w):
    return np.exp(-((t-a)/w)**2)
def thump(at,amp):
    x=np.maximum(0,t-at)
    mix(amp*(tone(52+139*np.exp(-32*x))+.21*tone(104+90*np.exp(-44*x)))*np.minimum(x*200,1)*np.exp(-x*7))
for p in [-.7,.7]:
    mix(.016*noise(270,230)+.005*noise(2300,1600),p)
    mix(noise(530,310)*.05*pul(2.3+.24*p,.33),p)
    mix(noise(800,630)*.045*pul(7.86+.08*p,.21),p)
for i,at in enumerate([0,2.55,4.66,8,10.55,12.7]):
    thump(at,.56)
    mix(noise(198,104)*.082*pul(at-.07,.20))
    if i:mix(noise(3200,2600)*.025*pul(at+.06,.14))
for k,(at,notes) in enumerate([(0,[73.42,110,146.83,220,329.63]),(2.55,[58.27,116.54,174.61,220,293.66]),(4.66,[87.31,130.81,174.61,261.63,329.63]),(8,[65.41,98,164.81,196,293.66]),(10.55,[73.42,110,164.81,220,349.23]),(12.7,[87.31,130.81,174.61,220,329.63])]):
    for i,fr in enumerate(notes):
        bell(at+i*.038,fr,.92,.15 if i<2 else .054,.3*(-1)**i)
    for i,n in enumerate([2,4,3,4,1,2,3]):
        bell(at+i*.27,notes[n]*2,4.7,.055,.5*(-1)**i)
        bell(at+i*.27+.14,notes[n]*2,6,.02,-.48*(-1)**i)
        if i in [2,4,6]:thump(at+i*.27,.26)
        mix(noise(6850,2900)*.025*pul(at+i*.27+.13,.028),.4*(-1)**i)
mix(tone(92+70*pul(3.8,.62))*.087*pul(3.66,.72))
mix(noise(480,440)*.055*pul(3.64,.72))
mix(tone(248+102*pul(6.2,.89))*.03*pul(6.4,.93),-.4)
mix(noise(160,90)*.064*pul(5.25,.8))
for a in [10.56,12.74]:
    bell(a,698.46,6,.09);bell(a+.12,1046.5,5.5,.078)
music=np.tanh(music*1.5)
music*=np.clip(t*180,0,1)[:,None]*np.clip((15-t)*1.72,0,1)[:,None]
Path("out").mkdir(exist_ok=True)
with wave.open('out/score.wav','wb') as wav:
    wav.setparams((2,2,R,0,'NONE','not compressed'))
    wav.writeframes((music*28000/np.max(np.abs(music))).astype('<i2').tobytes())
