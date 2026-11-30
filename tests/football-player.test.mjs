import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceFrameTime, frameForTime, detailCrop, pointFromView, inView, playWindow } from '../public/ui/football-player.js';

test('frame 1 is video index 0; a seek inside the frame is distinct from its nominal time', () => {
  assert.equal(sourceFrameTime(1, 25), 0);
  assert.equal(sourceFrameTime(208, 25), 8.28);
  assert.equal(sourceFrameTime(750, 25, true), 29.98);
  for (const t of [1, 2, 208, 481, 750]) {
    assert.equal(frameForTime(sourceFrameTime(t, 25), 25, 750), t);
    assert.equal(frameForTime(sourceFrameTime(t, 25, true), 25, 750), t);
  }
  assert.equal(frameForTime(30, 25, 750), 750);
  assert.throws(() => sourceFrameTime(0, 25));
});

test('screen size changes neither an annotated center nor the Euclidean scoring radius', () => {
  const full = {x: 0, y: 0, w: 1920, h: 1080};
  const small = {left: 10, top: 5, width: 480, height: 270};
  const large = {left: 4, top: 8, width: 960, height: 540};
  assert.deepEqual(pointFromView(250, 140, small, full), [960, 540]);
  assert.deepEqual(pointFromView(484, 278, large, full), [960, 540]);
  assert.deepEqual(pointFromView(255, 140, small, full), [980, 540]);
  assert.equal(pointFromView(-2, 2, small, full), null);
  assert.equal(pointFromView(490, 145, small, full), null, 'right edge is outside the image');
});

test('a detail view remains inside the actual source edges and exposes markers outside the crop', () => {
  const nearCorner = detailCrop(1920, 1080, [1914, 1072]);
  assert.equal(nearCorner.x + nearCorner.w, 1920);
  assert.equal(nearCorner.y + nearCorner.h, 1080);
  assert.equal(inView([1914, 1072], nearCorner), true);
  assert.equal(inView([920, 200], nearCorner), false);
  assert.equal(inView([1920, 450], {x:0,y:0,w:1920,h:1080}), false);
  assert.ok(nearCorner.w / 1920 < .35);
  const middle = detailCrop(1920, 1080, [960, 540]);
  assert.deepEqual(pointFromView(150, 100, {left:0,top:0,width:300,height:200}, middle), [960, 540]);
  const portrait = detailCrop(640, 1280, [-30, 1500]);
  assert.ok(portrait.x >= 0 && portrait.y + portrait.h <= 1280);
});

test('playback includes real context on both sides then returns to the selected interior frame', () => {
  const b = playWindow(207, 209, 208, 25, 750);
  assert.ok(b.start < 207 && b.end > 209);
  assert.equal(b.stop, 208);
  assert.deepEqual(playWindow(1, 4, 3, 25, 5), {start:1,end:5,stop:3});
});
