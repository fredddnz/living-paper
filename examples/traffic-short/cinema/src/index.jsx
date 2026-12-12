import React from 'react';
import {
  AbsoluteFill,
  Composition,
  Sequence,
  registerRoot,
  staticFile,
  useCurrentFrame,
  interpolate,
} from 'remotion';
import { Video, Audio } from '@remotion/media';
import { Dial } from './Dial';
import results from './results.json';

const art = { width: '100%', height: '100%', objectFit: 'cover' };
const lim = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' };

const Shot = ({ light = false }) => {
  const f = useCurrentFrame();
  const row = results[light ? 1 : 0];
  const delta = row.open - row.closed;
  const time = f - (light ? 53 : 65);
  const out = interpolate(f, [40, 50], [1, 0], lim);
  const vis = interpolate(time, [0, 6], [0, 1], lim);
  const volume = light ? interpolate(f, [0, 3, 103, 119], [0.15, 0.32, 0.32, 0], lim) : 1;
  return (
    <AbsoluteFill>
      <Video src={staticFile(light ? 'speed.mp4' : 'pilot.mp4')} style={art} volume={volume} />
      {!light && <Audio src={staticFile('pilot.wav')} volume={0.54} />}
      <AbsoluteFill
        style={{
          background:
            'linear-gradient(180deg,rgba(2,7,17,.56),transparent 23%,transparent 55%,rgba(4,10,20,.9))',
        }}
      />
      <div
        style={{
          position: 'absolute',
          top: 135,
          left: 68,
          fontSize: 32,
          fontWeight: 'bold',
          letterSpacing: 2,
        }}
      >
        GPT-6.3 vs GPT-6.2  /  ASTRA
      </div>
      <div style={{ position: 'absolute', bottom: 184, left: 68, right: 56 }}>
        {time < 0 ? (
          <div
            style={{
              opacity: out,
              fontWeight: 900,
              fontSize: 104,
              lineHeight: 1,
              letterSpacing: -4,
            }}
          >
            {light ? 'Half the' : 'Open the'}
            <br />
            <span style={{ color: '#ffd24e' }}>{light ? 'traffic?' : 'shortcut?'}</span>
          </div>
        ) : (
          <div
            style={{
              opacity: vis,
              transform: 'translateY(' + (1 - vis) * 24 + 'px)',
              textShadow: '0 3px 18px rgba(0,0,0,.55)',
            }}
          >
            <div style={{ fontSize: 43, fontWeight: 600 }}>
              {row.cars.toLocaleString('en-US')} cars · shortcut open
            </div>
            <div
              style={{
                transformOrigin: 'left center',
                transform: 'scale(' + interpolate(time, [0, 4, 9], [0.8, 1.06, 1], lim) + ')',
                fontSize: 135,
                fontWeight: 900,
                letterSpacing: -5,
                color: delta > 0 ? '#ff795a' : '#97ffc4',
                lineHeight: 1.08,
              }}
            >
              {(delta > 0 ? '+' : '−') + Math.abs(delta)} min
            </div>
            <div style={{ fontSize: 46, fontWeight: 600 }}>
              {row.closed} → {row.open} min
            </div>
          </div>
        )}
        <div style={{ marginTop: 36, fontSize: 26, fontWeight: 600, letterSpacing: 2 }}>
          SIMULATION   /   AI-GENERATED SCENE
        </div>
      </div>
    </AbsoluteFill>
  );
};

const Film = ({ full }) => (
  <AbsoluteFill style={{ backgroundColor: '#10151b', fontFamily: 'Arial', color: 'white' }}>
    <Sequence durationInFrames={120}>
      <Shot />
    </Sequence>
    {full && (
      <>
        <Sequence from={120} durationInFrames={120}>
          <Shot light />
        </Sequence>
        <Sequence from={120} durationInFrames={240}>
          <Audio src={staticFile('finish.wav')} volume={0.5} />
        </Sequence>
        <Sequence from={240} durationInFrames={120}>
          <Video
            muted
            src={staticFile('pilot.mp4')}
            style={{ ...art, filter: 'blur(30px) brightness(.57)', transform: 'scale(1.18)' }}
          />
          <Dial />
        </Sequence>
      </>
    )}
  </AbsoluteFill>
);

const Root = () => (
  <>
    {[false, true].map((full) => (
      <Composition
        key={String(full)}
        id={full ? 'Traffic' : 'Pilot'}
        component={Film}
        defaultProps={{ full }}
        durationInFrames={full ? 360 : 120}
        fps={30}
        width={1080}
        height={1920}
      />
    ))}
  </>
);
registerRoot(Root);
