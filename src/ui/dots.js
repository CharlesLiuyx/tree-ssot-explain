// 底部步骤导航点组件:一步一枚,点击跳转。

import { mount, $ } from './dom.js';
import { DOT_NAMES } from '../story/stages.js';
import { state } from '../core/state.js';

mount('<div id="dots"></div>');

const dots = [];
export function initDots(onSelect) {
  const box = $('dots');
  DOT_NAMES.forEach((n, i) => {
    const d = document.createElement('span');
    d.className = 'dot';
    d.textContent = n;
    d.onclick = () => onSelect(i);
    dots.push(d);
    box.appendChild(d);
  });
}

export function renderDots() {
  dots.forEach((d, i) => d.classList.toggle('cur', i === state.stage));
}
