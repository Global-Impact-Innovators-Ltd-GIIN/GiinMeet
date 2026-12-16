// Run with: node --test src/utils/keyboardActivate.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { clickableBlock, isActivationKey } from './keyboardActivate.ts';

const box = {};
const press = (props, key, target = box, currentTarget = box) => {
  let prevented = false;
  props.onKeyDown({ key, target, currentTarget, preventDefault: () => { prevented = true; } });
  return prevented;
};

test('the block is announced as a button and can be tabbed to', () => {
  const p = clickableBlock(() => {});
  assert.equal(p.role, 'button');
  assert.equal(p.tabIndex, 0);
  assert.equal(typeof p.onClick, 'function');
});

test('Enter and Space do what a click does, and the page does not scroll on Space', () => {
  let n = 0;
  const p = clickableBlock(() => { n++; });
  assert.equal(press(p, 'Enter'), true);
  assert.equal(press(p, ' '), true);
  assert.equal(n, 2);
  p.onClick();
  assert.equal(n, 3);
});

test('other keys do nothing', () => {
  let n = 0;
  const p = clickableBlock(() => { n++; });
  for (const k of ['Tab', 'Escape', 'a', 'ArrowDown', 'Shift']) assert.equal(press(p, k), false, k);
  assert.equal(n, 0);
});

test('a key pressed on a button inside the block is left to that button', () => {
  let n = 0;
  const p = clickableBlock(() => { n++; });
  const inner = {};
  assert.equal(press(p, 'Enter', inner, box), false);
  assert.equal(n, 0);
});

test('activation keys', () => {
  assert.equal(isActivationKey('Enter'), true);
  assert.equal(isActivationKey(' '), true);
  assert.equal(isActivationKey('Spacebar'), true);
  assert.equal(isActivationKey('x'), false);
});
