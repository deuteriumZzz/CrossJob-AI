import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { HabrPressStage, type HabrPressStageMode } from './HabrPressStage';

export interface HabrPressMountProps {
  mode?: HabrPressStageMode;
  intervalMs?: number;
  assetBase?: string;
  onApprovedCountChange?: (count: number) => void;
  onRejectedCountChange?: (count: number) => void;
}

let root: Root | null = null;
let host: HTMLElement | null = null;
let current: HabrPressMountProps = {};

function renderStage(): void {
  if (!root) return;
  const { mode = 'idle', intervalMs, assetBase, onApprovedCountChange, onRejectedCountChange } = current;
  root.render(
    <HabrPressStage
      mode={mode}
      intervalMs={intervalMs}
      assetBase={assetBase ?? 'assets/habr_press'}
      onApprovedCountChange={onApprovedCountChange}
      onRejectedCountChange={onRejectedCountChange}
    />,
  );
}

declare global {
  interface Window {
    HabrPressStageMount?: {
      mount: (el: HTMLElement, props?: HabrPressMountProps) => void;
      update: (props: HabrPressMountProps) => void;
      unmount: () => void;
    };
  }
}

window.HabrPressStageMount = {
  mount(el, props = {}) {
    if (root && host !== el) {
      root.unmount();
      root = null;
    }
    host = el;
    current = { ...props };
    if (!root) root = createRoot(el);
    renderStage();
  },
  update(props) {
    current = { ...current, ...props };
    renderStage();
  },
  unmount() {
    if (root) {
      root.unmount();
      root = null;
    }
    host = null;
  },
};
