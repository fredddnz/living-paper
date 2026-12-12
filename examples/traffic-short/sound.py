"""Original instrumental cue. Offline synthesis only."""
import wave
import numpy as np

def soundtrack(path,duration,starts):
    sr=44100
    buf=np.zeros(sr*duration)
    rng=np.random.default_rng(8)
    def note(start,hz,seconds,volume,kind='bell'):
        i=int(sr*start)
        z=buf[i:i+int(seconds*sr)]
        t=np.arange(len(z))/sr
        a=2*np.pi*hz*t
        if kind=='kick':s=np.sin(a+9*(1-np.exp(-t*40)))
        elif kind=='hat':s=np.diff(rng.normal(0,.35,len(z)+1))
        elif kind=='pass':
            s=np.sin(a*(1.2-.34*t/seconds))+.4*np.sin(1.001*a)
        else:s=np.sin(a)+.26*np.sin(a*2.003)+.09*np.sin(a*3.96)
        z+=s*volume*(1-np.exp(-t*450))*np.exp(-5*t/seconds)
    for j in range(28):
        t=j*.5
        note(t,52,.33,.27,'kick')
        note(t+.25,0,.12,.065,'hat')
        if j%2:note(t,0,.17,.12,'hat')
        if j%4!=3:note(t+.03,[130.8,164.8,110.,146.8][j//4%4],.54,.18)
        if j%4 in (0,2):
            note(t+.125,[523,659,440,587,784,659,523][j//4],.42,.085)
    for t,delay,pair in zip(starts,[1.55,1.36,.75],[(659,392),(523,880),(659,659)]):
        note(t,430,.7,.06,'pass')
        for j in range(4):note(t+delay+.09*j,275+j*55,.13,.13)
        note(t+delay+.48,pair[0],.48,.24)
        note(t+delay+.64,pair[1],.9,.24)
    for j,f in enumerate([392,523,659,784]):note(13.02+j*.11,f,.62,.13)
    buf[-sr//3:]*=np.linspace(1,0,sr//3)
    with wave.open(str(path),'wb') as out:
        out.setparams((1,2,sr,0,'NONE','NONE'))
        out.writeframes((buf*25500/np.max(abs(buf))).astype('<i2').tobytes())
