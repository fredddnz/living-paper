import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame, Easing } from 'remotion';
import results from './results.json';

const [heavy, light, tie] = results;
const green = '#97ffc4',
  red = '#ff664e',
  gold = '#ffcf52';
const smooth = (frame, steps, values) =>
  interpolate(frame, steps, values, {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.inOut(Easing.cubic),
  });
const xy = (a, r) => [
  500 + Math.sin((a * Math.PI) / 180) * r,
  500 - Math.cos((a * Math.PI) / 180) * r,
];
const arc = (r, a, b) => 'M' + xy(a, r) + ' A' + r + ' ' + r + ' 0 0 1 ' + xy(b, r);
const marks = Array.from({ length: 31 }, (_, i) => i - 15);

export function Dial() {
  const f = useCurrentFrame();
  const angle = smooth(f, [0, 17, 28, 46, 57, 73, 80], [-116, -85, -85, 89, 85, -3, 0]);
  const scale = smooth(f, [0, 13, 80, 119], [1.38, 1, 1.026, 1.055]);
  const current = f < 37 ? light : f < 67 ? heavy : tie;
  const ink = current === tie ? gold : current === heavy ? red : green;
  return (
    <AbsoluteFill
      style={{
        background: 'linear-gradient(180deg,#01071155,#030913ee 55%,#030710)',
        color: '#fff',
        textAlign: 'center',
        fontWeight: 800,
      }}
    >
      <div
        style={{ position: 'absolute', top: 172, width: '100%', letterSpacing: 3, fontSize: 34 }}
      >
        GPT-6.3 & GPT-6.2  /  ASTRA
      </div>
      <div
        style={{ position: 'absolute', top: 233, width: '100%', letterSpacing: -4, fontSize: 91 }}
      >
        Both agreed.
      </div>
      <svg
        viewBox="0 0 1000 1000"
        style={{
          position: 'absolute',
          width: 988,
          top: 398,
          left: 46,
          transform: 'scale(' + scale + ')',
        }}
      >
        <defs>
          <linearGradient id="metal" x2=".4" y2="1">
            {['#fff4d7', '#293543', '#0a0d15', '#97adbd', '#152027', '#53626f', '#0e131a'].map(
              (c, i) => (
                <stop key={c} offset={i / 6} stopColor={c} />
              ),
            )}
          </linearGradient>
          <radialGradient id="face" cx=".5" cy=".3" r=".72">
            <stop stopColor="#1d2a38" />
            <stop offset=".72" stopColor="#080e16" />
            <stop offset="1" stopColor="#010409" />
          </radialGradient>
          <linearGradient id="needle">
            <stop stopColor="#fff" />
            <stop offset="1" stopColor="#ffb214" />
          </linearGradient>
          <filter id="glow" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="11" />
          </filter>
        </defs>
        <circle cx="500" cy="500" r="476" fill="#06090c" stroke="url(#metal)" strokeWidth="14" />
        <circle cx="500" cy="500" r="453" fill="url(#face)" stroke="#394350" strokeWidth="3" />
        {[
          [-128, -1.4, green],
          [1.4, 128, red],
        ].map(([a, b, c]) => (
          <g key={c} fill="none" stroke={c}>
            <path d={arc(410, a, b)} strokeWidth="24" filter="url(#glow)" opacity=".65" />
            <path d={arc(423, a, b)} strokeWidth="9" />
            <path d={arc(309, a, b)} strokeWidth="2" opacity=".26" />
          </g>
        ))}
        {marks.map((i) => {
          const a = i * 8.5,
            major = i % 5 === 0;
          const [x1, y1] = xy(a, major ? 354 : 384),
            [x2, y2] = xy(a, 406);
          return (
            <line
              key={i}
              {...{ x1, y1, x2, y2 }}
              stroke={i === 0 ? gold : i < 0 ? green : red}
              strokeWidth={major ? 7 : 3}
              opacity={major ? 1 : 0.69}
            />
          );
        })}
        <g fill="#f4f6fa" textAnchor="middle" fontSize="49" fontFamily="Arial" fontWeight="bold">
          {[-85, 0, 85].map((a, i) => {
            const [x, y] = xy(a, 260);
            return (
              <text key={a} x={x} y={y + 15}>
                {[light, tie, heavy][i].cars.toLocaleString('en-US')}
              </text>
            );
          })}
          <text x="296" y="293" fontSize="39" fill={green} transform="rotate(-43 296 293)">
            {light.choice}
          </text>
          <text x="704" y="293" fontSize="39" fill={red} transform="rotate(43 704 293)">
            {heavy.choice}
          </text>
          <text x="500" y="735" fontSize="112" letterSpacing="-4" fill={ink}>
            {current.cars.toLocaleString('en-US')}
          </text>
          <text x="500" y="794" fontSize="32" letterSpacing="8" fill="#c6d2df">
            CARS
          </text>
        </g>
        <g transform={'rotate(' + angle + ' 500 500)'}>
          <path
            d="M500 93 L514 185 H486Z M500 331 L516 560 H484Z"
            fill="#ff9e13"
            filter="url(#glow)"
          />
          <path
            d="M498 96 H502 L509 185 H491Z M496 331 H504 L514 551 H486Z"
            fill="url(#needle)"
            stroke="#ffb42d"
            strokeWidth="2"
          />
        </g>
        <circle cx="500" cy="500" r="59" fill="#05070c" stroke="url(#metal)" strokeWidth="8" />
        <circle cx="500" cy="500" r="39" fill="url(#face)" stroke="#536475" strokeWidth="2" />
      </svg>
      <div
        style={{
          position: 'absolute',
          top: 1455,
          width: '100%',
          color: ink,
          fontSize: 78,
          letterSpacing: -2,
        }}
      >
        {current === tie
          ? tie.open + ' min either way'
          : (current === light ? 'Open' : 'Close') + ' the shortcut'}
      </div>
      <div
        style={{
          position: 'absolute',
          top: 1635,
          width: '100%',
          fontSize: 31,
          letterSpacing: 2,
          color: '#bdcbd8',
        }}
      >
        LIVING PAPER  /  BRAESS SIMULATION
      </div>
    </AbsoluteFill>
  );
}
