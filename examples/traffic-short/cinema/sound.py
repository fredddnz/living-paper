"""Original four-second tyre wash, air rush and reveal hit, with no sampled audio."""
from pathlib import Path
import wave
import numpy as np

rate = 48000
t = np.arange(4 * rate) / rate
rng = np.random.default_rng(888)
def noise(f, bandwidth):
    hz = np.fft.rfftfreq(len(t), 1 / rate)
    z = np.fft.irfft(np.fft.rfft(rng.normal(size=len(t))) * np.exp(-((hz-f)/bandwidth)**2))
    return z / z.std()
def pulse(center, width):
    return np.exp(-((t-center)/width)**2)
def tone(freq):
    return np.sin(np.cumsum(2*np.pi*freq/rate))
hit = np.maximum(t-2.23, 0)
brake = np.maximum(t-0.37, 0)
ambient = noise(180, 135) * 0.032 + noise(3400, 2450)*0.006
tyres = noise(1450, 1150)*0.07*pulse(0.16,0.23)
stop = 0.041*tone(1120 - 385*np.minimum(brake,0.34))*pulse(0.46,0.058)
motor = tone(88+65*np.clip(1-t/0.62,0,1)) * 0.105 * pulse(0.16,0.3)
rush = (noise(320,225)*0.074+noise(1260,840)*0.026)*pulse(1.82,0.43)
bass = (tone(52+106*np.exp(-hit*23))+0.34*tone(104+212*np.exp(-hit*23)))
impact = (bass*0.37+noise(480,330)*0.14*np.exp(-hit*17)) * np.minimum(hit*200,1)*np.exp(-hit*3.7)
channels = []
for sign in [-1,1]:
    y = ambient+tyres+stop+motor+rush*(1+sign*0.4*np.tanh((t-1.75)*5))+impact
    y += noise(4600,3050)*0.008 + noise(510,340)*0.014
    channels.append(y*np.clip(t*90,0,1)*np.clip((4-t)*5,0,1))
stereo = np.stack(channels,axis=1)
with wave.open(str(Path(__file__).parent/'public'/'pilot.wav'), 'wb') as out:
    out.setparams((2,2,rate,0,'NONE','not compressed'))
    out.writeframes((stereo*(26000/np.max(np.abs(stereo)))).astype('<i2').tobytes())

# A short bass punctuation, moving tachometer clicks, then a resolved chord.
t = np.arange(8 * rate) / rate
def beat(at, freq, decay):
    x = np.maximum(0,t-at)
    return np.minimum(1,x*320)*np.exp(-x*decay)*tone(freq+freq*0.6*np.exp(-x*42))
wind = noise(300,245)*0.036 + noise(1680,1100)*0.006
s = wind*0.6 + beat(1.84,73,4)*0.29 + pulse(3.91,0.16)*noise(540,370)*0.063
s += tone(64+40*pulse(5.32,0.45))*pulse(5.1,0.97)*0.067
for at, end, count in [(4.04,4.55,5),(4.94,5.55,12),(5.91,6.45,8)]:
    for start in np.linspace(at,end,count):
        s += pulse(start,0.003)*noise(2400,1400)*0.023
for at, f0 in [(4,65.4),(5.24,49),(6.3,65.4)]:
    s += beat(at,f0,3)*0.26 + beat(at,2*f0,4)*0.14
for i,hz in enumerate([261.63,392,523.25,659.25]):
    x=np.maximum(0,t-6.33-0.06*i)
    s += np.sin(2*np.pi*hz*x)*np.exp(-x*2.5)*np.minimum(1,x*180)*0.053
tail=np.stack([s+noise(200,135)*0.009 for _ in range(2)],axis=1)
tail*= (np.clip(t*30,0,1)*np.clip((8-t)*3,0,1))[:,None]
with wave.open(str(Path(__file__).parent/'public'/'finish.wav'), 'wb') as out:
    out.setparams((2,2,rate,0,'NONE','not compressed'))
    out.writeframes((tail*(24000/np.max(np.abs(tail)))).astype('<i2').tobytes())
