/**
 * HabrPressStage.tsx
 *
 * Сцена лазерного ИИ-фильтра Хабр Карьеры для десктопа.
 * Полностью векторно-растровая 2D-сцена на Canvas 2D + requestAnimationFrame:
 * 60 fps, три состояния (idle / sending / paused), пул частиц и карточек без
 * роста DOM, адаптивная раскладка под карточку Хабр Карьеры (заполняет весь
 * контейнер: 780×440 / 700×440 на десктопе и 398×338 на мобильном).
 *
 * Ассеты — только наши, из assets/habr_press (см. rename_map.json / manifest.json):
 *   bg_stage.png                  фон 1344×756 (десктоп): bg_clean.png без старой
 *                                 консоли и старой наковальни со стойкой
 *   bg_stage_mobile.png           вертикальный фон 850×720 (мобильная раскладка)
 *   sprites/operator.png          Sprite_1  — оператор со своим пультом
 *   sprites/press_top.png         Sprite_3  — неподвижная лазерная головка
 *   sprites/unused_5.png          Sprite_8  — рабочий стол с отверстием под лучом
 *   sprites/card_bloat.png        Sprite_11 — карточка «10 лет опыта / тестовое 5 дней / fullstack guru»
 *   sprites/tag_code.png          Sprite_15 — плашка «</>»
 *   sprites/unused_8.png          Sprite_13 — doc_generic (белый документ в линейку)
 *   sprites/folder_approved.png   Sprite_14 — папка с галочкой
 *   sprites/unused_10.png         Sprite_17 — doc_approved (документ с зелёной галочкой)
 *   sprites/unused_13.png         Sprite_20 — pile_folders (стопка папок на полке)
 *   sprites/laser_beam.png        Sprite_10 — луч лазера
 *   sprites/spark_burst.png       Sprite_22 — вспышка/звёздный всплеск
 *   sprites/shockwave_ring.png    Sprite_25 — расширяющееся кольцо
 *   sprites/unused_15.png         Sprite_23 — particles (россыпь светящихся точек)
 *   sprites/unused_16.png         Sprite_24 — sparkles (звёздочки для полки)
 *
 * Механика: карточка прилетает на рабочий стол, лазерная головка сканирует её
 * лучом (луч ходит по карточке, летят искры), затем наступает развилка:
 * 70% — карточка превращается в папку/документ с галочкой и улетает на полку
 * (стопка в корзине справа), 30% — рассыпается в тёмный скрап вниз. Штампа нет.
 *
 * Пульт оператора — интерактивная пасхалка: на нарисованном экране монитора
 * показывается мини-просмотр вакансии (настоящий UI Хабр Карьеры); клик по
 * экрану переключает вакансию, в idle они листаются сами. Перед стартом
 * оператор «оживает» и нажимает кнопку запуска на пульте, после чего начинается
 * лазерный цикл.
 *
 * Зависимостей, кроме React, нет. Стили инкапсулированы (классы hps-*).
 */

import React, { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';

export type HabrPressStageMode = 'idle' | 'sending' | 'paused';

export interface HabrPressStageProps {
  mode: 'idle' | 'sending' | 'paused';
  intervalMs?: number;
  onApprovedCountChange?: (count: number) => void;
  /** Необязательно: число отсеянных (rejected) карточек — для HUD при встраивании. */
  onRejectedCountChange?: (count: number) => void;
  /** Папка с ассетами относительно страницы (по умолчанию "assets/habr_press"). */
  assetBase?: string;
  className?: string;
  style?: CSSProperties;
  ariaLabel?: string;
}

export const HABR_PRESS_ANCHORS = {
  operator: { x: 158, y: 480 },
  spawn: { x: -80, y: 280 },
  inflowWaypointA: { x: 240, y: 220 },
  inflowWaypointB: { x: 480, y: 240 },
  anvil: { x: 640, y: 410 },
  shaftTop: { x: 640, y: 140 },
  approvedWaypoint: { x: 820, y: 260 },
  bin: { x: 1040, y: 520 },
  rejectEnd: { x: 720, y: 640 },
} as const;

const STAGE_WIDTH = 1280;
const STAGE_HEIGHT = 720;

/* ------------------------------------------------------------------ */
/* Ассеты                                                              */
/* ------------------------------------------------------------------ */

const ASSET_FILES = {
  bgStage: 'bg_stage.png',
  bgMobile: 'bg_stage_mobile.png',
  operator: 'sprites/operator.png',
  laserHead: 'sprites/press_top.png',
  bed: 'sprites/unused_5.png',
  cardBloat: 'sprites/card_bloat.png',
  tagCode: 'sprites/tag_code.png',
  docGeneric: 'sprites/unused_8.png',
  folderApproved: 'sprites/folder_approved.png',
  docApproved: 'sprites/unused_10.png',
  pileFolders: 'sprites/unused_13.png',
  laserBeam: 'sprites/laser_beam.png',
  sparkBurst: 'sprites/spark_burst.png',
  shockwave: 'sprites/shockwave_ring.png',
  particles: 'sprites/unused_15.png',
  sparkles: 'sprites/unused_16.png',
} as const;

type AssetKey = keyof typeof ASSET_FILES;

/* ------------------------------------------------------------------ */
/* Тайминги и геометрия                                                */
/* ------------------------------------------------------------------ */

/** Запуск: оператор тянется к кнопке и жмёт её, первая карточка — после. */
const T_STARTUP = 700;
/** Полёт карточки к столу под лазер. */
const T_INCOMING = 1000;
/** Лазер сканирует карточку на столе. */
const T_SCAN = 750;
/** Момент развилки: сканирование закончено, вспышка и решение 70/30. */
const T_DECISION = T_INCOMING + T_SCAN; // 1750 мс
const T_APPROVED_FLIGHT = 950;
const T_REJECTED_CRUSH = 820;
const T_BLAST = 660;
const T_BIN_BURST = 560;

const DEFAULT_INTERVAL_MS = 1800;
const MIN_INTERVAL_MS = 1200;
const MAX_CARDS = 6;
const MAX_PARTICLES = 240;
const APPROVED_CHANCE = 0.7;

/* Лазерная головка (спрайт press_top). */
const LASER_HEAD_SCALE = 1.15;
const LASER_HEAD_BOTTOM_Y = 262;
const LASER_HEAD_FADE_RATIO = 0.34;
/** Сопло лазера в дизайн-координатах — отсюда бьёт луч. */
const NOZZLE_TIP = { x: 640, y: 258 } as const;

/* Раскладка: широкая (десктоп) и вертикальная (мобильная карточка 398×338). */
const TALL_LAYOUT_ASPECT = 1.45;
const MOBILE_W = 850;
const MOBILE_H = 720;
/** Дизайн 1280×720 вписывается в мобильные 850 логических пикселей по ширине. */
const MOBILE_SCALE = MOBILE_W / STAGE_WIDTH;
const MOBILE_OFFSET_Y = 172;

/* Рабочий стол с отверстием (unused_5.png) — центр отверстия в ANCHOR.anvil. */
const BED_SCALE = 1.85;
const BED_HOLE_REL_X = 0.52;
const BED_HOLE_REL_Y = 0.155;
const BED_CENTER_X =
  HABR_PRESS_ANCHORS.anvil.x - (BED_HOLE_REL_X - 0.5) * 177 * BED_SCALE;
const BED_CENTER_Y =
  HABR_PRESS_ANCHORS.anvil.y - (BED_HOLE_REL_Y - 0.5) * 136 * BED_SCALE;

/* Оператор: спрайт 262×306, центр в ANCHOR.operator. */
const OPERATOR_SCALE = 1.38;
const OPERATOR_NAT_CX = 131;
const OPERATOR_NAT_CY = 153;

/** Экран монитора в натуральных координатах спрайта оператора (262×306). */
const MONITOR_QUAD_NAT: readonly Point[] = [
  { x: 151, y: 59 },
  { x: 236, y: 67 },
  { x: 239, y: 106 },
  { x: 158, y: 108 },
];
/** Кнопка «СТАРТ» на пульте (натуральные координаты спрайта → дизайн). */
const START_BTN_NAT = { x: 219, y: 143 } as const;
const START_BTN_RADIUS = 10.5;

const SCREEN_W = 256;
const SCREEN_H = 140;
const SCREEN_AUTO_ADVANCE_MS = 3600;

interface Vacancy {
  title: string;
  meta: string;
  salary: string;
  tags: readonly string[];
  fit: number;
}

const VACANCIES: readonly Vacancy[] = [
  {
    title: 'Senior Python-разработчик',
    meta: 'Финтех · удалённо',
    salary: '280–350 тыс ₽',
    tags: ['Python', 'FastAPI', 'Postgres'],
    fit: 91,
  },
  {
    title: 'ML Engineer (LLM)',
    meta: 'AI-продукт · remote',
    salary: '300–400 тыс ₽',
    tags: ['PyTorch', 'LLM/RAG', 'Vector DB'],
    fit: 84,
  },
  {
    title: 'Data Engineer',
    meta: 'Аналитика · удалённо',
    salary: '250–330 тыс ₽',
    tags: ['SQL', 'Airflow', 'Spark'],
    fit: 78,
  },
  {
    title: 'Backend (Django)',
    meta: 'Продукт · гибрид',
    salary: '240–310 тыс ₽',
    tags: ['Python', 'Django', 'Redis'],
    fit: 86,
  },
];

const BIN_SPARKLE = { x: 1072, y: 489 } as const;
const BIN_MASK_RECT = { x: 934, y: 512, w: 346, h: 208 } as const;
const PILE_CENTER_X = 1095;

type Point = { readonly x: number; readonly y: number };

const APPROVED_CTRL: Point = {
  // Квадратичная кривая проходит ровно через (820, 260) при t = 0.5.
  x:
    2 * HABR_PRESS_ANCHORS.approvedWaypoint.x -
    (HABR_PRESS_ANCHORS.anvil.x + HABR_PRESS_ANCHORS.bin.x) / 2,
  y:
    2 * HABR_PRESS_ANCHORS.approvedWaypoint.y -
    (HABR_PRESS_ANCHORS.anvil.y + HABR_PRESS_ANCHORS.bin.y) / 2,
};
const REJECTED_CTRL: Point = { x: 656, y: 520 };

interface InputStyle {
  key: AssetKey;
  scale: number;
}
const CARD_STYLE: Record<InputKind, InputStyle> = {
  bloat: { key: 'cardBloat', scale: 0.82 },
  tag: { key: 'tagCode', scale: 0.82 },
  doc: { key: 'docGeneric', scale: 0.78 },
};
const APPROVED_STYLE: Record<OutputKind, InputStyle> = {
  folder: { key: 'folderApproved', scale: 0.72 },
  doc: { key: 'docApproved', scale: 0.7 },
};

/* ------------------------------------------------------------------ */
/* Типы                                                                */
/* ------------------------------------------------------------------ */

type InputKind = 'bloat' | 'tag' | 'doc';
type OutputKind = 'folder' | 'doc';
type CardPhase = 'incoming' | 'approved' | 'rejected';
type ParticleKind = 'ember' | 'scrap' | 'sparkle';

interface ActiveCard {
  id: number;
  bornAt: number;
  kind: InputKind;
  approved: boolean;
  approvedKind: OutputKind;
  phase: CardPhase;
  seed: number;
  decisionProcessed: boolean;
  nextScanEmitAt: number;
  nextTrailAt: number;
  nextScrapAt: number;
  done: boolean;
}

interface BlastFx {
  id: number;
  start: number;
  x: number;
  y: number;
}

interface BinBurst {
  id: number;
  start: number;
  x: number;
  y: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  drag: number;
  /** Возраст в мс симуляции; отрицательный — задержка перед появлением. */
  age: number;
  life: number;
  size: number;
  kind: ParticleKind;
  seed: number;
  alpha: number;
}

interface SimState {
  simTime: number;
  timeScale: number;
  lastFrame: number | null;
  prevMode: HabrPressStageMode;
  nextCardId: number;
  nextSpawnAt: number;
  nextFxId: number;
  cards: ActiveCard[];
  blasts: BlastFx[];
  binBursts: BinBurst[];
  particles: Particle[];
  approvedCount: number;
  rejectedCount: number;
  pilePulseAt: number;
  idleFadeStart: number | null;
  idleFade: number;
  guidesAlpha: number;
  ambientPhase: number;
  lastOutcome: 'approved' | 'rejected' | null;
  lastOutcomeAt: number;
}

type Drawable = HTMLImageElement | HTMLCanvasElement;

interface AssetStore {
  images: Partial<Record<AssetKey, HTMLImageElement>>;
  laserHeadMasked: HTMLCanvasElement | null;
  dots: { cyan: HTMLCanvasElement; scrap: HTMLCanvasElement };
  noise: HTMLCanvasElement;
  noisePattern: CanvasPattern | null;
  screen: HTMLCanvasElement;
}

interface ScreenUiState {
  mode: HabrPressStageMode;
  now: number;
  hovered: boolean;
  clickPulse: number;
  startup: boolean;
  scanProgress: number | null;
  outcome: 'approved' | 'rejected' | null;
  outcomeProgress: number | null;
}

interface LayoutTransform {
  tall: boolean;
  logicalW: number;
  logicalH: number;
  /** Дизайн (1280×720) → нормализованные координаты канваса 0..1. */
  toNorm: (x: number, y: number) => { x: number; y: number };
}

interface UiState {
  vacancyIndex: number;
  vacancyChangedAt: number;
  hoverScreen: boolean;
  clickPulseAt: number;
  /** Экран монитора в нормализованных координатах канваса (0..1) для кликов. */
  hitQuad: { x: number; y: number }[];
}

interface DrawOpts {
  rotation?: number;
  alpha?: number;
  ax?: number;
  ay?: number;
  blend?: GlobalCompositeOperation;
  flipX?: boolean;
  sx?: number;
  sy?: number;
}

/* ------------------------------------------------------------------ */
/* Математика и кривые                                                 */
/* ------------------------------------------------------------------ */

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function easeInOutSine(t: number): number {
  return 0.5 * (1 - Math.cos(Math.PI * clamp01(t)));
}

function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function cubicBezier(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  };
}

function quadBezier(p0: Point, p1: Point, p2: Point, t: number): Point {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
    y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
  };
}

/** Колоколообразный импульс: 0 → 1 в [start..peak] → 0 в [peak..end]. */
function bell(x: number, start: number, peak: number, end: number): number {
  if (x <= start || x >= end) return 0;
  if (x <= peak) return smoothstep(start, peak, x);
  return 1 - smoothstep(peak, end, x);
}

function inflowPose(age: number, seed: number): { x: number; y: number; rotation: number; scale: number } {
  const t = clamp01(age / T_INCOMING);
  const e = easeInOutSine(t);
  const base = cubicBezier(
    HABR_PRESS_ANCHORS.spawn,
    HABR_PRESS_ANCHORS.inflowWaypointA,
    HABR_PRESS_ANCHORS.inflowWaypointB,
    HABR_PRESS_ANCHORS.anvil,
    e,
  );
  const env = Math.sin(Math.PI * t);
  // На столе под лазером карточка слегка парит и подрагивает во время сканирования.
  const hover = Math.max(0, age - T_INCOMING);
  const scanEnv =
    smoothstep(0, 140, hover) * (1 - smoothstep(T_SCAN - 140, T_SCAN, hover));
  return {
    x:
      base.x +
      Math.cos(age * 0.0048 + seed * 1.4) * 2.6 * env +
      Math.sin(age * 0.016 + seed * 2) * 1.6 * scanEnv,
    y:
      base.y +
      Math.sin(age * 0.0056 + seed) * 6.5 * env +
      Math.sin(age * 0.021 + seed * 1.3) * 2.8 * scanEnv,
    rotation:
      (Math.sin(age * 0.0041 + seed * 2.3) * (8 * Math.PI)) / 180 * (0.4 + 0.6 * env) +
      Math.sin(age * 0.017 + seed) * 0.022 * scanEnv,
    scale:
      1 +
      Math.sin(age * 0.007 + seed) * 0.015 * env +
      Math.sin(age * 0.025 + seed) * 0.012 * scanEnv,
  };
}

/** Точка на карточке, по которой в данный момент бьёт лазер (дизайн-координаты). */
function scanTarget(card: ActiveCard, age: number): { x: number; y: number } {
  const p = clamp01((age - T_INCOMING) / T_SCAN);
  const s = card.seed;
  return {
    x:
      HABR_PRESS_ANCHORS.anvil.x +
      Math.sin(p * Math.PI * 2 * 1.7 + s * 3.1) * 29 +
      Math.sin(p * Math.PI * 2 * 0.7 + s) * 8,
    y:
      HABR_PRESS_ANCHORS.anvil.y -
      6 +
      Math.cos(p * Math.PI * 2 * 1.25 + s * 1.9) * 30 +
      Math.sin(p * Math.PI * 2 * 2.1 + s * 2.2) * 8,
  };
}

/** Натуральные координаты спрайта оператора → дизайн-координаты (без анимации). */
function operatorNaturalToStage(nx: number, ny: number): Point {
  return {
    x: HABR_PRESS_ANCHORS.operator.x + (nx - OPERATOR_NAT_CX) * OPERATOR_SCALE,
    y: HABR_PRESS_ANCHORS.operator.y + (ny - OPERATOR_NAT_CY) * OPERATOR_SCALE,
  };
}

const MONITOR_QUAD_STAGE: readonly Point[] = MONITOR_QUAD_NAT.map((p) =>
  operatorNaturalToStage(p.x, p.y),
);

function approvedPose(p: number): { x: number; y: number; rotation: number } {
  const base = quadBezier(
    HABR_PRESS_ANCHORS.anvil,
    APPROVED_CTRL,
    HABR_PRESS_ANCHORS.bin,
    easeInOutCubic(clamp01(p)),
  );
  return {
    x: base.x,
    y: base.y + Math.sin(p * Math.PI) * 2,
    rotation: -0.32 + 0.95 * p - 0.28 * Math.sin(Math.PI * p),
  };
}

function rejectedPose(p: number): { x: number; y: number; rotation: number } {
  const x = clamp01(p);
  const base = quadBezier(
    HABR_PRESS_ANCHORS.anvil,
    REJECTED_CTRL,
    HABR_PRESS_ANCHORS.rejectEnd,
    Math.pow(x, 1.15),
  );
  return {
    x: base.x,
    y: base.y + Math.sin(x * Math.PI) * 5,
    rotation: -0.14 + 0.82 * x + Math.sin(x * 16) * 0.05 * (1 - x),
  };
}

function pausedHover(now: number, seed: number): { x: number; y: number; rot: number } {
  const t = now / 1000;
  return {
    x: Math.sin(t * 1.9 + seed * 3.1) * 1.0,
    y: Math.cos(t * 2.3 + seed * 4.7) * 1.0,
    rot: Math.sin(t * 1.4 + seed * 2.2) * 0.012,
  };
}

/* ------------------------------------------------------------------ */
/* Симуляция                                                           */
/* ------------------------------------------------------------------ */

function createSimState(initialMode: HabrPressStageMode): SimState {
  return {
    simTime: 0,
    timeScale: initialMode === 'sending' ? 1 : 0,
    lastFrame: null,
    prevMode: initialMode,
    nextCardId: 1,
    nextSpawnAt: initialMode === 'sending' ? T_STARTUP : 0,
    nextFxId: 1,
    cards: [],
    blasts: [],
    binBursts: [],
    particles: [],
    approvedCount: 0,
    rejectedCount: 0,
    pilePulseAt: -1e9,
    idleFadeStart: null,
    idleFade: 1,
    guidesAlpha: 0,
    ambientPhase: 0,
    lastOutcome: null,
    lastOutcomeAt: -1e9,
  };
}

function handleModeChange(
  sim: SimState,
  prev: HabrPressStageMode,
  next: HabrPressStageMode,
  now: number,
): void {
  if (next === 'idle') {
    sim.idleFadeStart = now;
    sim.idleFade = 1;
    sim.timeScale = 0;
    sim.blasts = []; // луч гаснет полностью
    return;
  }

  if (next === 'paused') {
    if (prev === 'idle') {
      sim.cards = [];
      sim.particles = [];
      sim.binBursts = [];
      sim.blasts = [];
      sim.idleFade = 1;
      sim.idleFadeStart = null;
      sim.timeScale = 0;
    }
    return;
  }

  // next === 'sending'
  if (prev === 'idle') {
    sim.simTime = 0;
    sim.timeScale = 1;
    // Даём оператору нажать кнопку на пульте до первой карточки.
    sim.nextSpawnAt = T_STARTUP;
    sim.nextCardId = 1;
    sim.nextFxId = 1;
    sim.cards = [];
    sim.particles = [];
    sim.blasts = [];
    sim.binBursts = [];
    sim.pilePulseAt = -1e9;
    sim.idleFade = 1;
    sim.idleFadeStart = null;
    sim.guidesAlpha = 0;
    sim.lastOutcome = null;
    sim.lastOutcomeAt = -1e9;
  }
  // prev === 'paused': время и объекты продолжаются с того же места.
}

function pushParticle(sim: SimState, particle: Particle): void {
  if (sim.particles.length >= MAX_PARTICLES) {
    sim.particles.splice(0, sim.particles.length - MAX_PARTICLES + 1);
  }
  sim.particles.push(particle);
}

function spawnCard(sim: SimState, bornAt: number, interval: number): void {
  const pick = Math.random();
  const kind: InputKind = pick < 0.42 ? 'bloat' : pick < 0.7 ? 'tag' : 'doc';
  const approved = Math.random() < APPROVED_CHANCE;
  const approvedKind: OutputKind = Math.random() < 0.6 ? 'folder' : 'doc';
  sim.cards.push({
    id: sim.nextCardId++,
    bornAt,
    kind,
    approved,
    approvedKind,
    phase: 'incoming',
    seed: Math.random() * Math.PI * 2,
    decisionProcessed: false,
    nextScanEmitAt: bornAt + T_INCOMING + 60,
    nextTrailAt: bornAt + T_DECISION + 20,
    nextScrapAt: bornAt + T_DECISION + 60,
    done: false,
  });
  sim.nextSpawnAt = bornAt + interval;
}

function triggerImpact(sim: SimState, start: number, x: number, y: number): void {
  sim.blasts.push({ id: sim.nextFxId++, start, x, y });
  if (sim.blasts.length > 6) sim.blasts.shift();

  // Веер ярких искр вверх и в стороны.
  for (let i = 0; i < 16; i++) {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.5;
    const speed = 110 + Math.random() * 260;
    pushParticle(sim, {
      x: x + rand(-8, 8),
      y: y - 18 + rand(-10, 6),
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 25,
      gravity: 330,
      drag: 1.5,
      age: 0,
      life: 420 + Math.random() * 420,
      size: 1.1 + Math.random() * 1.9,
      kind: 'ember',
      seed: Math.random() * 100,
      alpha: 0.95,
    });
  }
  for (let i = 0; i < 6; i++) {
    const dir = Math.random() < 0.5 ? -1 : 1;
    pushParticle(sim, {
      x,
      y: y - 8,
      vx: dir * (160 + Math.random() * 180),
      vy: -20 - Math.random() * 80,
      gravity: 260,
      drag: 1.1,
      age: -25,
      life: 320 + Math.random() * 260,
      size: 1.0 + Math.random() * 1.3,
      kind: 'ember',
      seed: Math.random() * 100,
      alpha: 0.85,
    });
  }
}

function spawnTrailParticle(sim: SimState, x: number, y: number): void {
  pushParticle(sim, {
    x: x + rand(-7, 7),
    y: y + rand(-7, 7),
    vx: rand(-16, 16),
    vy: rand(6, 34),
    gravity: 16,
    drag: 1.8,
    age: 0,
    life: 260 + Math.random() * 260,
    size: 0.9 + Math.random() * 1.1,
    kind: 'ember',
    seed: Math.random() * 100,
    alpha: 0.55,
  });
}

function spawnScrapParticle(sim: SimState, x: number, y: number): void {
  pushParticle(sim, {
    x,
    y,
    vx: rand(-10, 45),
    vy: rand(25, 90),
    gravity: 90,
    drag: 0.9,
    age: 0,
    life: 380 + Math.random() * 320,
    size: 1.4 + Math.random() * 1.6,
    kind: 'scrap',
    seed: Math.random() * 100,
    alpha: 0.65,
  });
}

function spawnScanSpark(sim: SimState, x: number, y: number): void {
  const side = Math.random() < 0.5 ? -1 : 1;
  pushParticle(sim, {
    x: x + rand(-3, 3),
    y: y + rand(-3, 3),
    vx: side * rand(20, 90) + rand(-30, 30),
    vy: rand(-110, -25),
    gravity: 170,
    drag: 1.4,
    age: 0,
    life: 220 + Math.random() * 240,
    size: 0.75 + Math.random() * 0.85,
    kind: 'ember',
    seed: Math.random() * 100,
    alpha: 0.72,
  });
}

function spawnBinSparkles(sim: SimState): void {
  for (let i = 0; i < 11; i++) {
    const isStar = i % 3 === 0;
    pushParticle(sim, {
      x: BIN_SPARKLE.x + rand(-38, 42),
      y: BIN_SPARKLE.y + rand(-4, 22),
      vx: rand(-48, 48),
      vy: rand(-150, -38),
      gravity: isStar ? -8 : 60,
      drag: 1.2,
      age: -Math.random() * 90,
      life: 420 + Math.random() * 300,
      size: isStar ? 1.5 + Math.random() * 1.1 : 1.0 + Math.random() * 1.1,
      kind: isStar ? 'sparkle' : 'ember',
      seed: Math.random() * Math.PI * 2,
      alpha: 0.9,
    });
  }
}

function advanceSimulation(
  sim: SimState,
  mode: HabrPressStageMode,
  now: number,
  dtMs: number,
  intervalMs: number,
): void {
  const prevMode = sim.prevMode;
  if (prevMode !== mode) {
    handleModeChange(sim, prevMode, mode, now);
    sim.prevMode = mode;
  }

  const dt = dtMs / 1000;

  // Плавный timeScale: 1 в sending, 0 в paused (замедление/ускорение без рывков).
  if (mode === 'sending') {
    const k = 1 - Math.exp(-dt / 0.1);
    sim.timeScale += (1 - sim.timeScale) * k;
    if (sim.timeScale > 0.995) sim.timeScale = 1;
  } else if (mode === 'paused') {
    const k = 1 - Math.exp(-dt / 0.12);
    sim.timeScale += (0 - sim.timeScale) * k;
    if (sim.timeScale < 0.004) sim.timeScale = 0;
  } else {
    sim.timeScale = 0;
  }

  // Затухание in-flight объектов при уходе в idle.
  if (mode === 'idle') {
    if (sim.idleFadeStart == null) sim.idleFadeStart = now;
    const elapsed = now - sim.idleFadeStart;
    sim.idleFade = clamp01(1 - elapsed / 360);
    if (elapsed >= 360) {
      sim.idleFade = 0;
      if (sim.cards.length) sim.cards.length = 0;
      if (sim.particles.length) sim.particles.length = 0;
      if (sim.binBursts.length) sim.binBursts.length = 0;
    }
  } else {
    sim.idleFade = 1;
    sim.idleFadeStart = null;
  }

  const dtSim = mode === 'idle' ? 0 : dtMs * sim.timeScale;
  sim.simTime += dtSim;
  const dtSimSec = dtSim / 1000;

  // Фаза медленной пыли: в idle идёт по реальному времени, в paused замирает.
  sim.ambientPhase += mode === 'idle' ? dt : dt * sim.timeScale;

  if (mode !== 'idle') {
    const requested = Number.isFinite(intervalMs) ? intervalMs : DEFAULT_INTERVAL_MS;
    const interval = Math.max(MIN_INTERVAL_MS, requested);

    // Спавн новых входящих карточек.
    if (mode === 'sending' && sim.simTime >= sim.nextSpawnAt && sim.cards.length < MAX_CARDS) {
      spawnCard(sim, sim.simTime, interval);
    }

    for (const card of sim.cards) {
      const age = sim.simTime - card.bornAt;

      if (card.phase === 'incoming') {
        // Искры в точке контакта лазерного луча с карточкой.
        let scanGuard = 0;
        while (
          sim.simTime >= card.nextScanEmitAt &&
          card.nextScanEmitAt < card.bornAt + T_DECISION - 40 &&
          scanGuard++ < 2
        ) {
          const scanAge = card.nextScanEmitAt - card.bornAt;
          if (scanAge >= T_INCOMING) {
            const target = scanTarget(card, scanAge);
            spawnScanSpark(sim, target.x, target.y);
          }
          card.nextScanEmitAt += 64;
        }
        if (!card.decisionProcessed && age >= T_DECISION) {
          card.decisionProcessed = true;
          const decidedAt = card.bornAt + T_DECISION;
          card.phase = card.approved ? 'approved' : 'rejected';
          sim.lastOutcome = card.approved ? 'approved' : 'rejected';
          sim.lastOutcomeAt = decidedAt;
          triggerImpact(sim, decidedAt, HABR_PRESS_ANCHORS.anvil.x, HABR_PRESS_ANCHORS.anvil.y);
          if (card.approved) card.nextTrailAt = decidedAt + 20;
          else card.nextScrapAt = decidedAt + 60;
        }
      } else if (card.phase === 'approved') {
        const decidedAt = card.bornAt + T_DECISION;
        let guard = 0;
        while (
          sim.simTime >= card.nextTrailAt &&
          card.nextTrailAt < decidedAt + T_APPROVED_FLIGHT * 0.84 &&
          guard++ < 3
        ) {
          const p = clamp01((card.nextTrailAt - decidedAt) / T_APPROVED_FLIGHT);
          const pos = approvedPose(p);
          spawnTrailParticle(sim, pos.x, pos.y);
          card.nextTrailAt += 68;
        }
        if (!card.done && sim.simTime >= decidedAt + T_APPROVED_FLIGHT) {
          card.done = true;
          sim.approvedCount += 1;
          sim.pilePulseAt = sim.simTime;
          sim.binBursts.push({
            id: sim.nextFxId++,
            start: sim.simTime,
            x: BIN_SPARKLE.x,
            y: BIN_SPARKLE.y,
          });
          spawnBinSparkles(sim);
        }
      } else {
        // rejected: рассыпающийся тёмный скрап.
        const decidedAt = card.bornAt + T_DECISION;
        let guard = 0;
        while (
          sim.simTime >= card.nextScrapAt &&
          card.nextScrapAt < decidedAt + T_REJECTED_CRUSH * 0.68 &&
          guard++ < 4
        ) {
          const p = clamp01((card.nextScrapAt - decidedAt) / T_REJECTED_CRUSH);
          const pos = rejectedPose(p);
          spawnScrapParticle(sim, pos.x + rand(-9, 9), pos.y + rand(-12, 12));
          card.nextScrapAt += 72;
        }
        if (!card.done && sim.simTime >= decidedAt + T_REJECTED_CRUSH) {
          card.done = true;
          sim.rejectedCount += 1;
        }
      }
    }

    if (sim.cards.some((c) => c.done)) {
      sim.cards = sim.cards.filter((c) => !c.done);
    }
    if (sim.blasts.length) {
      sim.blasts = sim.blasts.filter((b) => sim.simTime - b.start < T_BLAST + 40);
    }
    if (sim.binBursts.length) {
      sim.binBursts = sim.binBursts.filter((b) => sim.simTime - b.start < T_BIN_BURST);
    }
  }

  // Частицы: живут по времени симуляции, поэтому замирают на паузе.
  if (dtSimSec > 0 && sim.particles.length) {
    const next: Particle[] = [];
    for (const p of sim.particles) {
      p.age += dtSim;
      if (p.age < 0) {
        next.push(p);
        continue;
      }
      if (p.age >= p.life) continue;
      const dragFactor = Math.exp(-p.drag * dtSimSec);
      p.vx *= dragFactor;
      p.vy *= dragFactor;
      p.vy += p.gravity * dtSimSec;
      p.x += p.vx * dtSimSec;
      p.y += p.vy * dtSimSec;
      next.push(p);
    }
    sim.particles = next;
  }

  // Подсказки-траектории проявляются только на паузе.
  const guideTarget = mode === 'paused' ? 1 : 0;
  const gk = 1 - Math.exp(-dt / 0.09);
  sim.guidesAlpha += (guideTarget - sim.guidesAlpha) * gk;
  if (sim.guidesAlpha < 0.005) sim.guidesAlpha = 0;
  if (sim.guidesAlpha > 0.995) sim.guidesAlpha = 1;
}

/* ------------------------------------------------------------------ */
/* Подготовка вспомогательных канвасов                                 */
/* ------------------------------------------------------------------ */

function makeGlowDot(r: number, g: number, b: number): HTMLCanvasElement {
  const size = 48;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
    grad.addColorStop(0.22, `rgba(${r},${g},${b},0.85)`);
    grad.addColorStop(0.5, `rgba(${r},${g},${b},0.25)`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  return canvas;
}

function makeNoiseCanvas(): HTMLCanvasElement {
  const size = 192;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const image = ctx.createImageData(size, size);
    const data = image.data;
    for (let i = 0; i < data.length; i += 4) {
      // Высококонтрастный бинарный шум: в режиме overlay даёт заметную
      // «плёночную» крупу даже на тёмных участках сцены.
      const white = Math.random() < 0.5;
      let v = white ? 255 : 0;
      if (Math.random() < 0.035) v = white ? 0 : 255; // редкие инвертированные крупинки
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }
  return canvas;
}

function makeTopFaded(source: HTMLImageElement, fadeRatio: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = source.naturalWidth || 1;
  canvas.height = source.naturalHeight || 1;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(source, 0, 0);
    const grad = ctx.createLinearGradient(0, 0, 0, canvas.height * fadeRatio);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  return canvas;
}

function drawableSize(img: Drawable): { w: number; h: number } {
  if (img instanceof HTMLCanvasElement) return { w: img.width, h: img.height };
  return { w: img.naturalWidth, h: img.naturalHeight };
}

/* ------------------------------------------------------------------ */
/* Отрисовка                                                           */
/* ------------------------------------------------------------------ */

function drawSprite(
  ctx: CanvasRenderingContext2D,
  img: Drawable | null | undefined,
  x: number,
  y: number,
  scale: number,
  opts: DrawOpts = {},
): void {
  if (!img) return;
  const alpha = opts.alpha ?? 1;
  if (alpha <= 0.001) return;
  const { w: nw, h: nh } = drawableSize(img);
  if (!nw || !nh) return;
  const ax = opts.ax ?? 0.5;
  const ay = opts.ay ?? 0.5;
  const w = nw * scale;
  const h = nh * scale;
  if (w <= 0 || h <= 0) return;
  ctx.save();
  ctx.globalCompositeOperation = opts.blend ?? 'source-over';
  ctx.globalAlpha *= clamp01(alpha);
  ctx.translate(x, y);
  if (opts.rotation) ctx.rotate(opts.rotation);
  if (opts.flipX) ctx.scale(-1, 1);
  if (opts.sx != null || opts.sy != null) ctx.scale(opts.sx ?? 1, opts.sy ?? 1);
  ctx.drawImage(img, -w * ax, -h * ay, w, h);
  ctx.restore();
}

function drawGlow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rgb: string,
  alpha: number,
): void {
  if (alpha <= 0.002) return;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  grad.addColorStop(0, `rgba(${rgb},${alpha})`);
  grad.addColorStop(0.45, `rgba(${rgb},${alpha * 0.32})`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawDotsAlong(
  ctx: CanvasRenderingContext2D,
  count: number,
  radius: number,
  pointAt: (t: number) => Point,
): void {
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const t = 0.04 + (i / (count - 1)) * 0.92;
    const p = pointAt(t);
    ctx.moveTo(p.x + radius, p.y);
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
  }
  ctx.fill();
}

function drawGuides(ctx: CanvasRenderingContext2D, alpha: number, now: number): void {
  const pulse = 0.68 + 0.32 * Math.sin(now / 380);
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = `rgba(126, 245, 234, ${clamp01(alpha * pulse * 0.42)})`;
  drawDotsAlong(ctx, 38, 1.35, (t) =>
    cubicBezier(
      HABR_PRESS_ANCHORS.spawn,
      HABR_PRESS_ANCHORS.inflowWaypointA,
      HABR_PRESS_ANCHORS.inflowWaypointB,
      HABR_PRESS_ANCHORS.anvil,
      t,
    ),
  );
  ctx.fillStyle = `rgba(140, 255, 242, ${clamp01(alpha * pulse * 0.44)})`;
  drawDotsAlong(ctx, 34, 1.4, (t) =>
    quadBezier(HABR_PRESS_ANCHORS.anvil, APPROVED_CTRL, HABR_PRESS_ANCHORS.bin, t),
  );
  ctx.fillStyle = `rgba(126, 200, 208, ${clamp01(alpha * pulse * 0.3)})`;
  drawDotsAlong(ctx, 22, 1.25, (t) =>
    quadBezier(HABR_PRESS_ANCHORS.anvil, REJECTED_CTRL, HABR_PRESS_ANCHORS.rejectEnd, t),
  );
  ctx.restore();
}

function drawPileAndMask(
  ctx: CanvasRenderingContext2D,
  assets: AssetStore,
  sim: SimState,
): void {
  const pile = assets.images.pileFolders;
  const bg = assets.images.bgStage;
  if (pile && sim.approvedCount > 0) {
    const level = Math.min(1, sim.approvedCount / 12);
    const pulse =
      sim.pilePulseAt > -1e8 ? Math.exp(-Math.max(0, sim.simTime - sim.pilePulseAt) / 170) : 0;
    const scale = 0.56 + 0.46 * level + 0.06 * pulse;
    const cy = 505 + scale * 34 - pulse * 2.5;
    drawGlow(ctx, PILE_CENTER_X, cy, 95, 55, '66, 220, 200', 0.09 + 0.16 * pulse);
    drawSprite(ctx, pile, PILE_CENTER_X, cy, scale);
  }
  // Возвращаем переднюю стенку корзины из фона поверх стопки — папки «внутри».
  if (bg && bg.naturalWidth > 0 && bg.naturalHeight > 0) {
    const sx = (BIN_MASK_RECT.x / STAGE_WIDTH) * bg.naturalWidth;
    const sy = (BIN_MASK_RECT.y / STAGE_HEIGHT) * bg.naturalHeight;
    const sw = (BIN_MASK_RECT.w / STAGE_WIDTH) * bg.naturalWidth;
    const sh = (BIN_MASK_RECT.h / STAGE_HEIGHT) * bg.naturalHeight;
    ctx.drawImage(
      bg,
      sx,
      sy,
      sw,
      sh,
      BIN_MASK_RECT.x,
      BIN_MASK_RECT.y,
      BIN_MASK_RECT.w,
      BIN_MASK_RECT.h,
    );
  }
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Натуральная точка спрайта оператора → дизайн-координаты с учётом его позы. */
function mapOperatorPoint(
  nx: number,
  ny: number,
  dx: number,
  dy: number,
  rot: number,
): { x: number; y: number } {
  const lx = (nx - OPERATOR_NAT_CX) * OPERATOR_SCALE;
  const ly = (ny - OPERATOR_NAT_CY) * OPERATOR_SCALE;
  const cs = Math.cos(rot);
  const sn = Math.sin(rot);
  return {
    x: HABR_PRESS_ANCHORS.operator.x + dx + lx * cs - ly * sn,
    y: HABR_PRESS_ANCHORS.operator.y + dy + lx * sn + ly * cs,
  };
}

/** Рисует исходный канвас (текстуру) в треугольник назначения через аффинное преобразование. */
function drawTriangleTexture(
  ctx: CanvasRenderingContext2D,
  img: HTMLCanvasElement,
  sx0: number,
  sy0: number,
  sx1: number,
  sy1: number,
  sx2: number,
  sy2: number,
  dx0: number,
  dy0: number,
  dx1: number,
  dy1: number,
  dx2: number,
  dy2: number,
): void {
  const det = (sx1 - sx0) * (sy2 - sy0) - (sx2 - sx0) * (sy1 - sy0);
  if (Math.abs(det) < 1e-7) return;
  const a = ((dx1 - dx0) * (sy2 - sy0) - (dx2 - dx0) * (sy1 - sy0)) / det;
  const c = ((sx1 - sx0) * (dx2 - dx0) - (sx2 - sx0) * (dx1 - dx0)) / det;
  const b = ((dy1 - dy0) * (sy2 - sy0) - (dy2 - dy0) * (sy1 - sy0)) / det;
  const d = ((sx1 - sx0) * (dy2 - dy0) - (sx2 - sx0) * (dy1 - dy0)) / det;
  const e = dx0 - a * sx0 - c * sy0;
  const f = dy0 - b * sx0 - d * sy0;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(dx0, dy0);
  ctx.lineTo(dx1, dy1);
  ctx.lineTo(dx2, dy2);
  ctx.closePath();
  ctx.clip();
  ctx.transform(a, b, c, d, e, f);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

/** Мини-UI просмотра вакансии на экране пульта оператора (пасхалка). */
function renderMiniVacancy(canvas: HTMLCanvasElement, ui: UiState, st: ScreenUiState): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, SCREEN_W, SCREEN_H);

  const idx = ((ui.vacancyIndex % VACANCIES.length) + VACANCIES.length) % VACANCIES.length;
  const v = VACANCIES[idx];

  // Фон экрана.
  const bg = ctx.createLinearGradient(0, 0, 0, SCREEN_H);
  bg.addColorStop(0, '#0b262e');
  bg.addColorStop(0.55, '#07191f');
  bg.addColorStop(1, '#051216');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);

  // Едва заметные строки развёртки.
  ctx.fillStyle = 'rgba(100,220,208,.045)';
  for (let y = 26; y < SCREEN_H; y += 13) ctx.fillRect(0, y, SCREEN_W, 1);

  // Верхняя панель.
  ctx.fillStyle = 'rgba(4,14,18,.78)';
  ctx.fillRect(0, 0, SCREEN_W, 24);
  ctx.fillStyle = 'rgba(130,232,220,.14)';
  ctx.fillRect(0, 24, SCREEN_W, 1);
  roundRectPath(ctx, 10, 5, 14, 14, 4);
  ctx.fillStyle = '#42dcc8';
  ctx.fill();
  ctx.fillStyle = '#04201d';
  ctx.font = '800 10px "Manrope","Onest",system-ui,sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Х', 17, 15);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#c9efeb';
  ctx.font = '800 8.6px "Manrope","Onest",system-ui,sans-serif';
  ctx.fillText('ХАБР КАРЬЕРА', 29, 14.6);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#6c9597';
  ctx.font = '700 7.8px "JetBrains Mono",ui-monospace,monospace';
  ctx.fillText(`${idx + 1}/${VACANCIES.length}`, SCREEN_W - 10, 14.6);

  // Контент вакансии с лёгким слайдом при переключении.
  const slideP = easeOutCubic(clamp01((st.now - ui.vacancyChangedAt) / 280));
  ctx.save();
  ctx.translate(0, (1 - slideP) * 12);
  ctx.globalAlpha = 0.2 + 0.8 * slideP;
  ctx.textAlign = 'left';

  let titleSize = 17.5;
  ctx.font = `800 ${titleSize}px "Manrope","Onest",system-ui,sans-serif`;
  while (ctx.measureText(v.title).width > 206 && titleSize > 11.5) {
    titleSize -= 0.5;
    ctx.font = `800 ${titleSize}px "Manrope","Onest",system-ui,sans-serif`;
  }
  ctx.fillStyle = '#effffd';
  ctx.fillText(v.title, 12, 48);

  let metaSize = 9.6;
  const metaLine = `${v.meta} · ${v.salary}`;
  ctx.font = `600 ${metaSize}px "Manrope","Onest",system-ui,sans-serif`;
  while (ctx.measureText(metaLine).width > 204 && metaSize > 7.6) {
    metaSize -= 0.3;
    ctx.font = `600 ${metaSize}px "Manrope","Onest",system-ui,sans-serif`;
  }
  ctx.fillStyle = '#8db5b6';
  ctx.fillText(metaLine, 12, 62.5);

  // Теги.
  let chipX = 12;
  const chipY = 72;
  ctx.font = '700 8.2px "Manrope","Onest",system-ui,sans-serif';
  for (const tag of v.tags) {
    const tw = ctx.measureText(tag).width;
    const w = tw + 12;
    if (chipX + w > 174) break;
    roundRectPath(ctx, chipX, chipY, w, 16.5, 5);
    ctx.fillStyle = 'rgba(66,220,200,.11)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(96,230,214,.32)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#9ff2e8';
    ctx.fillText(tag, chipX + 6, chipY + 11.4);
    chipX += w + 5;
  }

  // Кольцо совпадения.
  const fx = 222;
  const fy = 88;
  const fr = 17;
  ctx.lineWidth = 3.4;
  ctx.strokeStyle = 'rgba(120,220,210,.15)';
  ctx.beginPath();
  ctx.arc(fx, fy, fr, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#42dcc8';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(fx, fy, fr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (v.fit / 100));
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#c9fff8';
  ctx.font = '800 9.4px "Manrope","Onest",system-ui,sans-serif';
  ctx.fillText(`${v.fit}%`, fx, fy + 3.3);
  ctx.textAlign = 'left';

  // Кнопки.
  const btnY = 104;
  roundRectPath(ctx, 12, btnY, 108, 22, 7);
  const btnGrad = ctx.createLinearGradient(12, btnY, 120, btnY + 22);
  btnGrad.addColorStop(0, '#3ce4d0');
  btnGrad.addColorStop(1, '#1fb4a5');
  ctx.fillStyle = btnGrad;
  ctx.fill();
  ctx.fillStyle = '#04211e';
  ctx.font = '800 9.2px "Manrope","Onest",system-ui,sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Откликнуться', 66, btnY + 14.3);
  roundRectPath(ctx, 126, btnY, 26, 22, 7);
  ctx.fillStyle = 'rgba(255,255,255,.04)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(130,230,225,.22)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = 'rgba(150,240,232,.82)';
  ctx.font = '800 11px "Manrope","Onest",system-ui,sans-serif';
  ctx.fillText('☆', 139, btnY + 15);
  ctx.textAlign = 'left';
  ctx.restore();

  // Оверлеи состояний.
  if (st.startup) {
    ctx.fillStyle = 'rgba(4,16,20,.74)';
    ctx.fillRect(0, 25, SCREEN_W, SCREEN_H - 25);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#bff6ef';
    ctx.font = '800 13px "Manrope","Onest",system-ui,sans-serif';
    ctx.fillText('ЗАПУСК…', SCREEN_W / 2, 78);
    const activeDot = Math.floor(st.now / 160) % 3;
    for (let i = 0; i < 3; i++) {
      ctx.globalAlpha = i === activeDot ? 1 : 0.3;
      ctx.beginPath();
      ctx.arc(SCREEN_W / 2 - 14 + i * 14, 94, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#57e6d5';
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  } else if (st.mode === 'paused') {
    ctx.fillStyle = 'rgba(4,14,18,.58)';
    ctx.fillRect(0, 25, SCREEN_W, SCREEN_H - 25);
    ctx.fillStyle = '#ffe8b3';
    ctx.fillRect(SCREEN_W / 2 - 10, 70, 6, 22);
    ctx.fillRect(SCREEN_W / 2 + 4, 70, 6, 22);
    ctx.textAlign = 'center';
    ctx.font = '800 10px "Manrope","Onest",system-ui,sans-serif';
    ctx.fillStyle = '#ffe8b3';
    ctx.fillText('ПАУЗА', SCREEN_W / 2, 110);
    ctx.textAlign = 'left';
  } else if (st.mode === 'sending' && st.scanProgress != null) {
    const p = clamp01(st.scanProgress);
    ctx.strokeStyle = 'rgba(130,250,240,.78)';
    ctx.lineWidth = 1.5;
    const bx0 = 7;
    const by0 = 29;
    const bx1 = SCREEN_W - 7;
    const by1 = 131;
    const len = 10;
    ctx.beginPath();
    ctx.moveTo(bx0 + len, by0);
    ctx.lineTo(bx0, by0);
    ctx.lineTo(bx0, by0 + len);
    ctx.moveTo(bx1 - len, by0);
    ctx.lineTo(bx1, by0);
    ctx.lineTo(bx1, by0 + len);
    ctx.moveTo(bx0, by1 - len);
    ctx.lineTo(bx0, by1);
    ctx.lineTo(bx0 + len, by1);
    ctx.moveTo(bx1 - len, by1);
    ctx.lineTo(bx1, by1);
    ctx.lineTo(bx1, by1 - len);
    ctx.stroke();
    const sy = 30 + p * 100;
    ctx.strokeStyle = 'rgba(170,255,248,.34)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(9, sy);
    ctx.lineTo(SCREEN_W - 9, sy);
    ctx.stroke();
    ctx.fillStyle = 'rgba(8,24,28,.92)';
    ctx.fillRect(0, SCREEN_H - 7, SCREEN_W, 7);
    ctx.fillStyle = '#42dcc8';
    ctx.fillRect(0, SCREEN_H - 7, SCREEN_W * p, 7);
  }

  // Тост результата.
  if (st.outcome && st.outcomeProgress != null && st.outcomeProgress >= 0 && st.outcomeProgress < 1) {
    const op = st.outcomeProgress;
    const a =
      Math.min(1, op / 0.12) * (op > 0.78 ? clamp01(1 - (op - 0.78) / 0.22) : 1);
    const ok = st.outcome === 'approved';
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(0, Math.sin(Math.min(1, op * 3) * Math.PI) * 4);
    roundRectPath(ctx, 48, 56, SCREEN_W - 96, 28, 9);
    ctx.fillStyle = ok ? 'rgba(8,42,40,.94)' : 'rgba(46,30,17,.94)';
    ctx.fill();
    ctx.strokeStyle = ok ? 'rgba(96,240,224,.65)' : 'rgba(255,176,32,.6)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = ok ? '#9ff8ee' : '#ffd58a';
    ctx.font = '800 9.8px "Manrope","Onest",system-ui,sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(ok ? '✓ НА ПОЛКУ' : '✕ ОТСЕЯНО', SCREEN_W / 2, 73.8);
    ctx.restore();
    ctx.textAlign = 'left';
  }

  if (st.clickPulse > 0) {
    ctx.fillStyle = `rgba(160,255,246,${0.26 * st.clickPulse})`;
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
  }
  if (st.hovered) {
    roundRectPath(ctx, 1.5, 1.5, SCREEN_W - 3, SCREEN_H - 3, 6);
    ctx.strokeStyle = 'rgba(150,255,244,.7)';
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }
}

/** Проецирует мини-экран на трапецию монитора в спрайте оператора. */
function drawMonitorScreen(
  ctx: CanvasRenderingContext2D,
  assets: AssetStore,
  ui: UiState,
  st: ScreenUiState,
  dx: number,
  dy: number,
  rot: number,
): void {
  renderMiniVacancy(assets.screen, ui, st);
  const pts = MONITOR_QUAD_NAT.map((p) => mapOperatorPoint(p.x, p.y, dx, dy, rot));
  const [tl, tr, br, bl] = pts;

  // Тёмная подложка ровно по трапеции экрана (перекрывает нарисованные столбики).
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(tl.x, tl.y);
  ctx.lineTo(tr.x, tr.y);
  ctx.lineTo(br.x, br.y);
  ctx.lineTo(bl.x, bl.y);
  ctx.closePath();
  ctx.fillStyle = '#051216';
  ctx.fill();
  ctx.clip();

  drawTriangleTexture(
    ctx,
    assets.screen,
    0,
    0,
    SCREEN_W,
    0,
    0,
    SCREEN_H,
    tl.x,
    tl.y,
    tr.x,
    tr.y,
    bl.x,
    bl.y,
  );
  drawTriangleTexture(
    ctx,
    assets.screen,
    SCREEN_W,
    0,
    SCREEN_W,
    SCREEN_H,
    0,
    SCREEN_H,
    tr.x,
    tr.y,
    br.x,
    br.y,
    bl.x,
    bl.y,
  );
  // Лёгкий блик стекла.
  const glass = ctx.createLinearGradient(tl.x, tl.y, bl.x, bl.y);
  glass.addColorStop(0, 'rgba(190,255,250,.16)');
  glass.addColorStop(0.35, 'rgba(190,255,250,.03)');
  glass.addColorStop(1, 'rgba(0,0,0,.14)');
  ctx.fillStyle = glass;
  ctx.fillRect(Math.min(tl.x, bl.x) - 4, tl.y - 4, 150, 90);
  ctx.restore();

  // Рамка/подсветка при наведении.
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(tl.x, tl.y);
  ctx.lineTo(tr.x, tr.y);
  ctx.lineTo(br.x, br.y);
  ctx.lineTo(bl.x, bl.y);
  ctx.closePath();
  ctx.strokeStyle = st.hovered ? 'rgba(160,255,246,.8)' : 'rgba(120,225,214,.3)';
  ctx.lineWidth = st.hovered ? 1.6 : 1;
  ctx.stroke();
  ctx.restore();
}

/** Кнопка «СТАРТ» на пульте оператора. */
function drawStartButton(
  ctx: CanvasRenderingContext2D,
  sim: SimState,
  mode: HabrPressStageMode,
  now: number,
  dx: number,
  dy: number,
  rot: number,
): void {
  const p = mapOperatorPoint(START_BTN_NAT.x, START_BTN_NAT.y, dx, dy, rot);
  const press = mode === 'sending' ? bell(sim.simTime, 110, 250, 440) : 0;
  const idlePulse = 0.5 + 0.5 * Math.sin(now / 520);
  const activeScan = mode === 'sending' && sim.simTime >= T_STARTUP;

  let halo = 0.4;
  if (mode === 'idle') halo = 0.4 + 0.26 * idlePulse;
  else if (mode === 'sending') halo = 0.66 + 0.18 * Math.sin(now / 240) + press * 0.6;
  else halo = 0.2;

  drawGlow(ctx, p.x, p.y, 36 + press * 10, 28 + press * 7, '102, 236, 224', halo);

  // Волна от нажатия.
  if (mode === 'sending' && sim.simTime > 170 && sim.simTime < 760) {
    const wp = clamp01((sim.simTime - 170) / 590);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.strokeStyle = `rgba(160,255,244,${(1 - wp) * 0.85})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, START_BTN_RADIUS + 4 + wp * 28, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(rot);

  // Тёмное гнездо кнопки.
  ctx.fillStyle = 'rgba(3,12,16,.9)';
  ctx.beginPath();
  ctx.arc(0, 0, START_BTN_RADIUS + 2.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(130,235,225,.45)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(0, 0, START_BTN_RADIUS + 2.6, 0, Math.PI * 2);
  ctx.stroke();

  const rr = START_BTN_RADIUS * (1 - press * 0.28);
  const by = press * 1.8;
  const g = ctx.createRadialGradient(-rr * 0.35, by - rr * 0.45, rr * 0.1, 0, by, rr);
  if (mode === 'paused' || mode === 'idle') {
    g.addColorStop(0, mode === 'paused' ? '#7fa9a8' : '#a4fbf1');
    g.addColorStop(0.55, mode === 'paused' ? '#3c6568' : '#48d8c7');
    g.addColorStop(1, mode === 'paused' ? '#1c3a3e' : '#1b8179');
  } else {
    g.addColorStop(0, press > 0.2 ? '#ffffff' : '#b6fff7');
    g.addColorStop(0.5, '#4fe6d4');
    g.addColorStop(1, '#1c8f85');
  }
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, by, rr, 0, Math.PI * 2);
  ctx.fill();

  // Иконка «пуск» (треугольник).
  ctx.fillStyle = mode === 'paused' ? 'rgba(8,24,26,.8)' : '#04211f';
  ctx.beginPath();
  ctx.moveTo(-rr * 0.26, by - rr * 0.4);
  ctx.lineTo(rr * 0.44, by);
  ctx.lineTo(-rr * 0.26, by + rr * 0.4);
  ctx.closePath();
  ctx.fill();

  if (activeScan) {
    ctx.fillStyle = 'rgba(210,255,250,.85)';
    ctx.beginPath();
    ctx.arc(rr * 0.55, by - rr * 0.55, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawOperator(
  ctx: CanvasRenderingContext2D,
  assets: AssetStore,
  sim: SimState,
  mode: HabrPressStageMode,
  now: number,
  blastBoost: number,
  scanProgress: number | null,
  ui: UiState,
): void {
  const img = assets.images.operator;
  if (!img) return;
  const t = now / 1000;
  const browsePulse = Math.exp(-Math.max(0, now - ui.vacancyChangedAt) / 420);
  const startupLean = mode === 'sending' ? bell(sim.simTime, 40, 270, 640) : 0;

  let dx = 0;
  let dy = 0;
  let rot = 0;

  if (mode === 'idle') {
    // «Живой» оператор до старта: дышит, листает вакансии на экране, печатает.
    dy = Math.sin(t * 1.55) * 2.0 - browsePulse * 3.0;
    dx = Math.sin(t * 0.7) * 1.2 + browsePulse * 2.2;
    rot = Math.sin(t * 1.1) * 0.008 + browsePulse * 0.018;
    const tap = Math.pow(0.5 + 0.5 * Math.sin(t * 2.6), 8);
    dx += Math.sin(t * 33) * 1.25 * tap;
    dy += Math.cos(t * 37) * 0.85 * tap;
  } else if (mode === 'sending') {
    dy = Math.sin(t * 1.9) * 0.8 + startupLean * 3.2;
    dx =
      Math.sin(t * 39) * 0.85 +
      Math.sin(t * 61 + 1.1) * 0.5 +
      startupLean * 4.2;
    dy += Math.cos(t * 45) * 0.7;
    rot = Math.sin(t * 53) * 0.004 + startupLean * 0.028;
  } else {
    dy = Math.sin(t * 1.2) * 0.6;
  }

  drawSprite(
    ctx,
    img,
    HABR_PRESS_ANCHORS.operator.x + dx,
    HABR_PRESS_ANCHORS.operator.y + dy,
    OPERATOR_SCALE,
    { rotation: rot },
  );

  // Свечение вокруг пульта.
  const flickerStep = Math.floor(now / 150);
  const flicker = 0.5 + 0.5 * Math.sin(flickerStep * 2.399 + 0.7);
  let glow = 0.1 + 0.07 * flicker;
  if (mode === 'idle') glow = 0.09 + 0.06 * flicker + browsePulse * 0.13;
  else if (mode === 'sending') {
    glow = 0.12 + 0.08 * flicker + blastBoost * 0.5 + (scanProgress != null ? 0.14 : 0);
  } else {
    glow = 0.06 + 0.04 * flicker;
  }
  const screenCenter = mapOperatorPoint(197, 84, dx, dy, rot);
  drawGlow(ctx, screenCenter.x, screenCenter.y, 136, 100, '102, 236, 224', glow);

  // Мини-экран с вакансией (пасхалка).
  const outcomeAge = sim.simTime - sim.lastOutcomeAt;
  const screenState: ScreenUiState = {
    mode,
    now,
    hovered: ui.hoverScreen,
    clickPulse: clamp01(1 - (now - ui.clickPulseAt) / 260),
    startup: mode === 'sending' && sim.simTime < T_STARTUP,
    scanProgress: mode === 'sending' ? scanProgress : null,
    outcome: mode === 'idle' ? null : sim.lastOutcome,
    outcomeProgress:
      mode !== 'idle' && sim.lastOutcome && outcomeAge >= 0 && outcomeAge < 950
        ? outcomeAge / 950
        : null,
  };
  drawMonitorScreen(ctx, assets, ui, screenState, dx, dy, rot);

  drawStartButton(ctx, sim, mode, now, dx, dy, rot);
}

/** Рабочий стол с отверстием (unused_5.png) поверх фона: на него ложится карточка под луч. */
function drawBed(ctx: CanvasRenderingContext2D, assets: AssetStore): void {
  const bed = assets.images.bed;
  if (!bed) return;
  drawSprite(ctx, bed, BED_CENTER_X, BED_CENTER_Y, BED_SCALE);
}

function drawCards(
  ctx: CanvasRenderingContext2D,
  assets: AssetStore,
  sim: SimState,
  mode: HabrPressStageMode,
  now: number,
): void {
  const fadeMul = mode === 'idle' ? sim.idleFade : 1;
  if (fadeMul <= 0) return;

  for (const card of sim.cards) {
    const age = sim.simTime - card.bornAt;
    const hover = mode === 'paused' ? pausedHover(now, card.seed) : { x: 0, y: 0, rot: 0 };

    if (card.phase === 'incoming') {
      const style = CARD_STYLE[card.kind];
      const pose = inflowPose(age, card.seed);
      drawSprite(ctx, assets.images[style.key], pose.x + hover.x, pose.y + hover.y, style.scale * pose.scale, {
        rotation: pose.rotation + hover.rot,
        alpha: fadeMul,
      });
      continue;
    }

    if (card.phase === 'approved') {
      const p = clamp01((age - T_DECISION) / T_APPROVED_FLIGHT);
      const style = APPROVED_STYLE[card.approvedKind];
      const pose = approvedPose(p);
      const pop = 1 + 0.12 * Math.sin(Math.min(1, p / 0.16) * Math.PI);
      const scale = style.scale * lerp(1, 0.38, p * p) * pop;
      const alpha = (p < 0.86 ? 1 : clamp01(1 - (p - 0.86) / 0.14)) * fadeMul;
      const glowRadius = 100 * (scale / style.scale);
      drawGlow(ctx, pose.x + hover.x, pose.y + hover.y, glowRadius + 12, glowRadius * 0.8 + 10, '80, 232, 214', 0.28 * alpha);
      drawSprite(ctx, assets.images[style.key], pose.x + hover.x, pose.y + hover.y, scale, {
        rotation: pose.rotation + hover.rot,
        alpha,
      });
      continue;
    }

    // rejected: сжимается, заваливается, темнеет и растворяется в скрап.
    const p = clamp01((age - T_DECISION) / T_REJECTED_CRUSH);
    const style = CARD_STYLE[card.kind];
    const pose = rejectedPose(p);
    const scale = style.scale * lerp(1, 0.4, p);
    const alpha = (1 - smoothstep(0.46, 1, p)) * fadeMul;
    const sx = 1 + 0.14 * Math.sin(Math.min(1, p / 0.22) * Math.PI);
    const sy = 1 - 0.18 * smoothstep(0, 0.35, p);
    drawGlow(ctx, pose.x + hover.x, pose.y + hover.y, 58, 58, '24, 96, 108', 0.24 * alpha);
    drawSprite(ctx, assets.images[style.key], pose.x + hover.x, pose.y + hover.y, scale, {
      rotation: pose.rotation + hover.rot,
      alpha,
      sx,
      sy,
    });
  }
}

/** Активная карточка, которую прямо сейчас сканирует луч (или null). */
function activeScanCard(sim: SimState): { card: ActiveCard; progress: number } | null {
  let result: { card: ActiveCard; progress: number } | null = null;
  for (const card of sim.cards) {
    if (card.phase !== 'incoming') continue;
    const age = sim.simTime - card.bornAt;
    if (age >= T_INCOMING && age < T_DECISION) {
      result = { card, progress: clamp01((age - T_INCOMING) / T_SCAN) };
    }
  }
  return result;
}

/** Стационарная лазерная головка (press_top) поверх фона. */
function drawLaserHead(
  ctx: CanvasRenderingContext2D,
  assets: AssetStore,
  scanActive: boolean,
  now: number,
): void {
  const top = assets.laserHeadMasked ?? assets.images.laserHead;
  if (top) {
    drawSprite(ctx, top, HABR_PRESS_ANCHORS.shaftTop.x, LASER_HEAD_BOTTOM_Y, LASER_HEAD_SCALE, {
      ax: 0.5,
      ay: 1,
    });
  }
  if (scanActive) {
    const flick = 0.7 + 0.3 * Math.sin(now * 0.04);
    drawGlow(ctx, NOZZLE_TIP.x, NOZZLE_TIP.y - 2, 32, 17, '160, 255, 248', 0.42 * flick);
  }
}

/** Луч лазера от сопла к карточке на столе во время сканирования. */
function drawScanBeams(
  ctx: CanvasRenderingContext2D,
  sim: SimState,
  mode: HabrPressStageMode,
  scan: { card: ActiveCard; progress: number } | null,
  now: number,
): void {
  if (!scan || mode !== 'sending') return;
  const age = sim.simTime - scan.card.bornAt;
  const target = scanTarget(scan.card, Math.max(T_INCOMING, age));
  const start = NOZZLE_TIP;
  const flick = 0.82 + 0.18 * Math.sin(now * 0.052 + scan.card.seed * 3) * Math.sin(now * 0.021 + 1.3);

  drawGlow(ctx, start.x, start.y, 26, 16, '170, 255, 248', 0.4 * flick);

  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.lineCap = 'round';
  const grad = ctx.createLinearGradient(start.x, start.y, target.x, target.y);
  grad.addColorStop(0, 'rgba(190,255,250,.95)');
  grad.addColorStop(0.55, 'rgba(84,236,225,.82)');
  grad.addColorStop(1, 'rgba(225,255,252,1)');

  ctx.strokeStyle = grad;
  ctx.globalAlpha = 0.26 * flick;
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(target.x, target.y);
  ctx.stroke();

  ctx.globalAlpha = 0.75 * flick;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(target.x, target.y);
  ctx.stroke();

  ctx.globalAlpha = 0.95;
  ctx.lineWidth = 1.15;
  ctx.strokeStyle = 'rgba(235,255,253,.95)';
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(target.x, target.y);
  ctx.stroke();

  // Вспышка в точке попадания.
  drawGlow(ctx, target.x, target.y, 34, 34, '150, 252, 244', 0.5 * flick + 0.18);
  ctx.globalAlpha = 0.8;
  ctx.strokeStyle = 'rgba(230,255,252,.9)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(target.x - 10, target.y);
  ctx.lineTo(target.x + 10, target.y);
  ctx.moveTo(target.x, target.y - 10);
  ctx.lineTo(target.x, target.y + 10);
  ctx.stroke();
  ctx.restore();
}

function drawBlasts(
  ctx: CanvasRenderingContext2D,
  assets: AssetStore,
  sim: SimState,
  mode: HabrPressStageMode,
  now: number,
): void {
  for (const blast of sim.blasts) {
    const age = sim.simTime - blast.start;
    if (age < 0 || age > T_BLAST) continue;
    const x = blast.x;
    const y = blast.y;

    // Центральная вспышка.
    const flash = Math.max(0, 1 - age / 340);
    if (flash > 0) {
      drawGlow(ctx, x, y, 165 + 55 * (1 - flash), 140 + 45 * (1 - flash), '120, 244, 236', 0.55 * flash);
    }

    // Лазерные лучи: только в sending (в idle и на паузе луч погашен).
    const beamT = clamp01(age / 360);
    const beamAlpha = Math.pow(1 - beamT, 2);
    const laser = assets.images.laserBeam;
    if (laser && beamAlpha > 0.012 && mode === 'sending') {
      const flicker = 0.86 + 0.14 * Math.sin(now * 0.06 + blast.id);
      const beamScale = 1.06 + 0.1 * beamT;
      drawSprite(ctx, laser, x, y, beamScale, {
        ax: 0.25,
        ay: 0.8,
        rotation: -0.04,
        alpha: beamAlpha * flicker,
        blend: 'screen',
      });
      drawSprite(ctx, laser, x, y, beamScale * 0.94, {
        ax: 0.25,
        ay: 0.8,
        rotation: 0.03,
        flipX: true,
        alpha: beamAlpha * 0.9 * flicker,
        blend: 'screen',
      });
    }

    // Ударная волна: расширяющееся кольцо.
    const ringP = clamp01(age / 520);
    const ringImg = assets.images.shockwave;
    if (ringImg && ringP < 1) {
      const rs = lerp(0.45, 1.9, easeOutCubic(ringP));
      const ra = Math.pow(1 - ringP, 1.5) * 0.92;
      drawSprite(ctx, ringImg, x, y, rs, { ax: 0.5, ay: 0.51, alpha: ra, blend: 'screen' });
      const ringP2 = clamp01((age - 70) / 560);
      if (ringP2 > 0 && ringP2 < 1) {
        drawSprite(ctx, ringImg, x, y, lerp(0.35, 1.45, easeOutCubic(ringP2)), {
          ax: 0.5,
          ay: 0.51,
          rotation: 0.22,
          alpha: Math.pow(1 - ringP2, 1.6) * 0.42,
          blend: 'screen',
        });
      }
    }

    // Всплеск-звезда.
    const sparkP = clamp01(age / 440);
    const sparkImg = assets.images.sparkBurst;
    if (sparkImg && sparkP < 1) {
      const ss = 1.22 + 0.22 * easeOutCubic(sparkP);
      const sa = Math.pow(1 - sparkP, 1.25);
      drawSprite(ctx, sparkImg, x, y, ss, {
        ax: 0.42,
        ay: 0.62,
        rotation: (blast.id % 2 ? 0.02 : -0.02) + sparkP * 0.05,
        alpha: sa,
        blend: 'screen',
      });
    }

    // Спрайт-россыпь искр.
    const partP = clamp01(age / 620);
    const partImg = assets.images.particles;
    if (partImg && partP < 1) {
      drawSprite(ctx, partImg, x, y, 1.15 + 0.55 * easeOutCubic(partP), {
        alpha: Math.pow(1 - partP, 1.5) * 0.9,
        rotation: blast.id * 0.7 + partP * 0.6,
        blend: 'screen',
      });
    }
  }
}

function drawBinBursts(
  ctx: CanvasRenderingContext2D,
  assets: AssetStore,
  sim: SimState,
  mode: HabrPressStageMode,
): void {
  const fadeMul = mode === 'idle' ? sim.idleFade : 1;
  if (fadeMul <= 0) return;
  const sparklesImg = assets.images.sparkles;
  for (const burst of sim.binBursts) {
    const age = sim.simTime - burst.start;
    const p = clamp01(age / T_BIN_BURST);
    if (p >= 1) continue;
    const a = Math.pow(1 - p, 1.4) * fadeMul;
    drawGlow(ctx, burst.x, burst.y, 88, 56, '102, 236, 224', 0.34 * Math.pow(1 - p, 2) * fadeMul);
    if (sparklesImg) {
      drawSprite(ctx, sparklesImg, burst.x, burst.y, 0.46 + 0.3 * easeOutCubic(p), {
        alpha: a,
        rotation: burst.id * 0.6 + p * 0.25,
        blend: 'screen',
      });
    }
  }
}

function drawParticles(
  ctx: CanvasRenderingContext2D,
  assets: AssetStore,
  sim: SimState,
  mode: HabrPressStageMode,
): void {
  if (!sim.particles.length) return;
  const fadeMul = mode === 'idle' ? sim.idleFade : 1;
  if (fadeMul <= 0) return;

  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (const p of sim.particles) {
    if (p.age < 0 || p.age >= p.life) continue;
    const k = p.age / p.life;
    const a = clamp01(p.alpha * (1 - k) * fadeMul);
    if (a <= 0.004) continue;

    if (p.kind === 'sparkle') {
      const twinkle = 0.72 + 0.28 * Math.sin(p.age * 0.024 + p.seed);
      const r = p.size * 2.5 * twinkle * (1 - 0.25 * k);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.seed + p.age * 0.0025);
      ctx.globalAlpha = a;
      ctx.fillStyle = 'rgb(216, 255, 250)';
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const ang = (i * Math.PI) / 4;
        const rad = i % 2 === 0 ? r : r * 0.28;
        const px = Math.cos(ang) * rad;
        const py = Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else {
      const dot = p.kind === 'scrap' ? assets.dots.scrap : assets.dots.cyan;
      const size = p.size * (p.kind === 'scrap' ? 13 : 10) * (1 - 0.3 * k);
      ctx.globalAlpha = a;
      ctx.drawImage(dot, p.x - size / 2, p.y - size / 2, size, size);
    }
  }
  ctx.restore();
}

interface AmbientSeed {
  bx: number;
  by: number;
  ampX: number;
  ampY: number;
  speed: number;
  phase: number;
  radius: number;
  alpha: number;
}

const AMBIENT_DUST: readonly AmbientSeed[] = [
  { bx: 322, by: 122, ampX: 26, ampY: 14, speed: 0.22, phase: 0.4, radius: 2.0, alpha: 0.42 },
  { bx: 432, by: 168, ampX: 20, ampY: 18, speed: 0.18, phase: 2.1, radius: 1.6, alpha: 0.34 },
  { bx: 498, by: 96, ampX: 30, ampY: 12, speed: 0.26, phase: 4.0, radius: 1.4, alpha: 0.3 },
  { bx: 836, by: 138, ampX: 28, ampY: 16, speed: 0.2, phase: 1.2, radius: 2.2, alpha: 0.38 },
  { bx: 928, by: 242, ampX: 24, ampY: 20, speed: 0.16, phase: 5.1, radius: 1.5, alpha: 0.3 },
  { bx: 772, by: 612, ampX: 32, ampY: 12, speed: 0.24, phase: 3.3, radius: 1.8, alpha: 0.32 },
  { bx: 1198, by: 318, ampX: 20, ampY: 24, speed: 0.19, phase: 0.9, radius: 2.0, alpha: 0.34 },
];

function drawAmbientDust(
  ctx: CanvasRenderingContext2D,
  assets: AssetStore,
  sim: SimState,
  mode: HabrPressStageMode,
): void {
  const dot = assets.dots.cyan;
  const phase = sim.ambientPhase;
  const modeFactor = mode === 'idle' ? 1 : mode === 'sending' ? 0.82 : 0.62;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (const a of AMBIENT_DUST) {
    const x = a.bx + Math.sin(phase * a.speed + a.phase) * a.ampX;
    const y = a.by + Math.cos(phase * a.speed * 0.73 + a.phase * 1.6) * a.ampY;
    const twinkle = 0.65 + 0.35 * Math.sin(phase * a.speed * 2.2 + a.phase * 0.7);
    ctx.globalAlpha = clamp01(a.alpha * twinkle * modeFactor);
    const size = a.radius * 8;
    ctx.drawImage(dot, x - size / 2, y - size / 2, size, size);
  }
  ctx.restore();
}

function renderScene(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  sim: SimState,
  mode: HabrPressStageMode,
  now: number,
  assets: AssetStore,
  ui: UiState,
): void {
  const cw = canvas.width;
  const ch = canvas.height;
  if (cw <= 0 || ch <= 0) return;

  const tall = cw / ch < TALL_LAYOUT_ASPECT;
  const logicalW = tall ? MOBILE_W : STAGE_WIDTH;
  const logicalH = tall ? MOBILE_H : STAGE_HEIGHT;
  const scaleX = cw / logicalW;
  const scaleY = ch / logicalH;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#040c10';
  ctx.fillRect(0, 0, cw, ch);

  // Заполняем карточку целиком, без чёрных полос: в широкой раскладке
  // (16:9 → 700×440) растяжение ≤ ~12%, в мобильной — свой вертикальный фон.
  ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, logicalW, logicalH);
  ctx.clip();

  const fallbackBg = () => {
    const grad = ctx.createLinearGradient(0, 0, 0, logicalH);
    grad.addColorStop(0, '#0c1c22');
    grad.addColorStop(1, '#071216');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, logicalW, logicalH);
  };

  if (tall) {
    const bgM = assets.images.bgMobile;
    if (bgM && bgM.naturalWidth > 0) ctx.drawImage(bgM, 0, 0, MOBILE_W, MOBILE_H);
    else fallbackBg();
  } else {
    const bg = assets.images.bgStage;
    if (bg && bg.naturalWidth > 0) ctx.drawImage(bg, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
    else fallbackBg();
  }

  const layout: LayoutTransform = tall
    ? {
        tall: true,
        logicalW,
        logicalH,
        toNorm: (x, y) => ({
          x: (x * MOBILE_SCALE) / MOBILE_W,
          y: (y * MOBILE_SCALE + MOBILE_OFFSET_Y) / MOBILE_H,
        }),
      }
    : {
        tall: false,
        logicalW,
        logicalH,
        toNorm: (x, y) => ({ x: x / STAGE_WIDTH, y: y / STAGE_HEIGHT }),
      };

  // Экран монитора в нормализованных координатах канваса — для кликов/ховера.
  ui.hitQuad = MONITOR_QUAD_STAGE.map((p) => layout.toNorm(p.x, p.y));

  const scan = activeScanCard(sim);

  // Дизайн-пространство 1280×720 (в мобильной раскладке — уменьшенное и сдвинутое).
  ctx.save();
  if (tall) {
    ctx.translate(0, MOBILE_OFFSET_Y);
    ctx.scale(MOBILE_SCALE, MOBILE_SCALE);
  }

  drawBed(ctx, assets);
  drawPileAndMask(ctx, assets, sim);

  let blastBoost = 0;
  if (mode === 'sending') {
    for (const b of sim.blasts) {
      const age = sim.simTime - b.start;
      if (age >= 0 && age < 520) {
        blastBoost = Math.max(blastBoost, Math.pow(1 - age / 520, 2));
      }
    }
  }

  drawOperator(ctx, assets, sim, mode, now, blastBoost, scan ? scan.progress : null, ui);

  if (sim.guidesAlpha > 0.005) drawGuides(ctx, sim.guidesAlpha, now);

  drawCards(ctx, assets, sim, mode, now);

  const scanActive = mode === 'sending' && scan != null;
  drawLaserHead(ctx, assets, scanActive, now);
  drawScanBeams(ctx, sim, mode, scan, now);

  drawBlasts(ctx, assets, sim, mode, now);
  drawBinBursts(ctx, assets, sim, mode);
  drawParticles(ctx, assets, sim, mode);
  drawAmbientDust(ctx, assets, sim, mode);

  ctx.restore(); // обратно в логические координаты канваса

  // Зернистость/штипплинг поверх всей сцены, включая поля мобильного фона.
  if (!assets.noisePattern) {
    assets.noisePattern = ctx.createPattern(assets.noise, 'repeat');
  }
  if (assets.noisePattern) {
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = assets.noisePattern;
    ctx.fillRect(0, 0, logicalW, logicalH);
    ctx.restore();
  }

  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* CSS                                                                 */
/* ------------------------------------------------------------------ */

const STAGE_CSS = `
.hps-stage{position:relative;width:100%;aspect-ratio:16/9;overflow:hidden;isolation:isolate;background:#040c10;color:#e8fbf8;font-family:"Manrope","Onest","Inter",system-ui,-apple-system,"Segoe UI",sans-serif;line-height:1.2;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent}
.hps-canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
.hps-vignette{position:absolute;inset:0;z-index:2;pointer-events:none;background:radial-gradient(ellipse at 50% 46%,rgba(3,10,13,0) 48%,rgba(2,8,11,.55) 100%)}
.hps-hud{position:absolute;inset:0;z-index:3;pointer-events:none;display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:clamp(8px,1.5vw,18px)}
.hps-badge,.hps-counter{display:inline-flex;align-items:center;border-radius:999px;border:1px solid rgba(140,225,220,.16);background:rgba(4,14,18,.72);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);box-shadow:inset 0 1px 0 rgba(255,255,255,.06),0 6px 18px rgba(0,0,0,.26);font-size:clamp(9px,1.05vw,12px);white-space:nowrap}
.hps-badge{gap:.55em;padding:.5em .85em;font-weight:800;letter-spacing:.11em;text-transform:uppercase}
.hps-dot{width:.64em;height:.64em;border-radius:50%;flex:none;background:#95a3a3}
.hps-badge[data-mode="idle"]{color:#b9c4c4}
.hps-badge[data-mode="idle"] .hps-dot{background:#9aa5a5;box-shadow:0 0 0 .25em rgba(154,165,165,.14);animation:hps-pulse-muted 2s ease-in-out infinite}
.hps-badge[data-mode="sending"]{color:#d9fcf7;border-color:rgba(66,220,200,.38);box-shadow:inset 0 1px 0 rgba(255,255,255,.07),0 0 22px rgba(66,220,200,.14)}
.hps-badge[data-mode="sending"] .hps-dot{background:#42dcc8;box-shadow:0 0 0 .25em rgba(66,220,200,.16),0 0 .8em rgba(66,220,200,.92);animation:hps-pulse-cyan 1.15s ease-in-out infinite}
.hps-badge[data-mode="paused"]{color:#ffe8b3;border-color:rgba(255,176,32,.45);box-shadow:inset 0 1px 0 rgba(255,255,255,.07),0 0 22px rgba(255,176,32,.22)}
.hps-badge[data-mode="paused"] .hps-dot{background:#ffb020;box-shadow:0 0 0 .25em rgba(255,176,32,.16),0 0 .85em rgba(255,176,32,.95);animation:hps-pulse-amber 1.25s ease-in-out infinite}
.hps-counter{gap:.55em;padding:.48em .8em;font-weight:700}
.hps-counter-label{color:#7ea6a8;letter-spacing:.11em;text-transform:uppercase}
.hps-counter-value{color:#a8fff4;font-family:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:600;font-variant-numeric:tabular-nums;font-size:1.1em}
@keyframes hps-pulse-muted{0%,100%{opacity:.45;transform:scale(.86)}50%{opacity:.95;transform:scale(1)}}
@keyframes hps-pulse-cyan{0%,100%{opacity:.62;transform:scale(.9)}50%{opacity:1;transform:scale(1.12)}}
@keyframes hps-pulse-amber{0%,100%{opacity:.6;transform:scale(.9)}50%{opacity:1;transform:scale(1.12)}}
@media (prefers-reduced-motion:reduce){.hps-dot{animation:none!important}}
`;

const STATUS_LABEL: Record<HabrPressStageMode, string> = {
  idle: 'НЕАКТИВЕН',
  sending: 'АКТИВЕН',
  paused: 'ПАУЗА',
};

/* ------------------------------------------------------------------ */
/* Компонент                                                           */
/* ------------------------------------------------------------------ */

export function HabrPressStage({
  mode,
  intervalMs = DEFAULT_INTERVAL_MS,
  onApprovedCountChange,
  onRejectedCountChange,
  assetBase = 'assets/habr_press',
  className,
  style,
  ariaLabel,
}: HabrPressStageProps): React.ReactElement {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const assetsRef = useRef<AssetStore | null>(null);
  const simRef = useRef<SimState | null>(null);
  const uiRef = useRef<UiState>({
    vacancyIndex: 0,
    vacancyChangedAt: 0,
    hoverScreen: false,
    clickPulseAt: -1e9,
    hitQuad: [],
  });
  const publishedRef = useRef(0);
  const publishedRejectedRef = useRef(0);
  const [approvedCount, setApprovedCount] = useState(0);
  const [rejectedCount, setRejectedCount] = useState(0);

  const modeRef = useRef<HabrPressStageMode>(mode);
  const intervalRef = useRef(intervalMs);
  const onCountRef = useRef(onApprovedCountChange);
  const onRejectedRef = useRef(onRejectedCountChange);
  modeRef.current = mode;
  intervalRef.current = intervalMs;
  onCountRef.current = onApprovedCountChange;
  onRejectedRef.current = onRejectedCountChange;

  if (!simRef.current) simRef.current = createSimState(mode);

  // Загрузка ассетов (bg_stage.png + спрайты из manifest / rename_map).
  useEffect(() => {
    const base = (assetBase || 'assets/habr_press').replace(/\/+$/, '');
    let cancelled = false;
    const screenCanvas = document.createElement('canvas');
    screenCanvas.width = SCREEN_W;
    screenCanvas.height = SCREEN_H;
    const store: AssetStore = {
      images: {},
      laserHeadMasked: null,
      dots: { cyan: makeGlowDot(150, 250, 242), scrap: makeGlowDot(40, 130, 142) },
      noise: makeNoiseCanvas(),
      noisePattern: null,
      screen: screenCanvas,
    };
    assetsRef.current = store;

    (Object.keys(ASSET_FILES) as AssetKey[]).forEach((key) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (cancelled) return;
        store.images[key] = img;
        if (key === 'laserHead') {
          store.laserHeadMasked = makeTopFaded(img, LASER_HEAD_FADE_RATIO);
        }
      };
      img.onerror = () => {
        if (!cancelled) {
          // eslint-disable-next-line no-console
          console.warn(`[HabrPressStage] не удалось загрузить ${base}/${ASSET_FILES[key]}`);
        }
      };
      img.src = `${base}/${ASSET_FILES[key]}?v=4`;
    });

    return () => {
      cancelled = true;
    };
  }, [assetBase]);

  // Подгонка внутреннего разрешения канваса под размер контейнера и DPR.
  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;

    const resize = () => {
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };

    resize();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(resize);
      observer.observe(stage);
    }
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', resize);
    return () => {
      if (observer) observer.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('orientationchange', resize);
    };
  }, []);

  // Экран пульта — интерактивная пасхалка: клик переключает вакансию
  // (и не запускает/не ставит сцену на паузу — событие не всплывает к карточке).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const inQuad = (x: number, y: number, quad: { x: number; y: number }[]): boolean => {
      if (quad.length < 3) return false;
      let inside = false;
      for (let i = 0, j = quad.length - 1; i < quad.length; j = i++) {
        const xi = quad[i].x;
        const yi = quad[i].y;
        const xj = quad[j].x;
        const yj = quad[j].y;
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
          inside = !inside;
        }
      }
      return inside;
    };
    const normPoint = (e: MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      return {
        x: (e.clientX - r.left) / Math.max(1, r.width),
        y: (e.clientY - r.top) / Math.max(1, r.height),
      };
    };
    const onMove = (e: PointerEvent) => {
      const ui = uiRef.current;
      const p = normPoint(e);
      const hit = inQuad(p.x, p.y, ui.hitQuad);
      ui.hoverScreen = hit;
      canvas.style.cursor = hit ? 'pointer' : '';
    };
    const onLeave = () => {
      uiRef.current.hoverScreen = false;
      canvas.style.cursor = '';
    };
    const onClick = (e: MouseEvent) => {
      const ui = uiRef.current;
      const p = normPoint(e);
      if (!inQuad(p.x, p.y, ui.hitQuad)) return;
      e.stopPropagation();
      e.preventDefault();
      ui.vacancyIndex = (ui.vacancyIndex + 1) % VACANCIES.length;
      ui.vacancyChangedAt = performance.now();
      ui.clickPulseAt = performance.now();
    };
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerleave', onLeave);
    canvas.addEventListener('click', onClick);
    return () => {
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('click', onClick);
    };
  }, []);

  // Публикация счётчиков наружу.
  useEffect(() => {
    onCountRef.current?.(approvedCount);
  }, [approvedCount]);

  useEffect(() => {
    onRejectedRef.current?.(rejectedCount);
  }, [rejectedCount]);

  // Главный цикл: симуляция + рендер на Canvas 2D.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;
    const sim = simRef.current;
    if (sim) sim.lastFrame = null;

    let raf = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const state = simRef.current;
      const assets = assetsRef.current;
      if (!state || !assets) return;

      const dtMs =
        state.lastFrame == null ? 16.67 : Math.min(48, Math.max(0, now - state.lastFrame));
      state.lastFrame = now;

      advanceSimulation(state, modeRef.current, now, dtMs, intervalRef.current);

      if (state.approvedCount !== publishedRef.current) {
        publishedRef.current = state.approvedCount;
        setApprovedCount(state.approvedCount);
      }
      if (state.rejectedCount !== publishedRejectedRef.current) {
        publishedRejectedRef.current = state.rejectedCount;
        setRejectedCount(state.rejectedCount);
      }

      // В idle оператор сам листает вакансии на экране пульта (пасхалка).
      const ui = uiRef.current;
      if (ui.vacancyChangedAt === 0) ui.vacancyChangedAt = now - 400;
      if (modeRef.current === 'idle' && now - ui.vacancyChangedAt > SCREEN_AUTO_ADVANCE_MS) {
        ui.vacancyIndex = (ui.vacancyIndex + 1) % VACANCIES.length;
        ui.vacancyChangedAt = now;
      }

      renderScene(ctx, canvas, state, modeRef.current, now, assets, ui);
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const stageClassName = className ? `hps-stage ${className}` : 'hps-stage';
  const label =
    ariaLabel ??
    'Сцена Хабр Карьеры: оператор за пультом, лазерный ИИ-фильтр вакансий и полка одобренных откликов';

  return (
    <div ref={stageRef} className={stageClassName} style={style} role="img" aria-label={label}>
      <canvas ref={canvasRef} className="hps-canvas" aria-hidden="true" />
      <div className="hps-vignette" aria-hidden="true" />
      <div className="hps-hud">
        <div className={`hps-badge hps-badge--${mode}`} data-mode={mode}>
          <span className="hps-dot" aria-hidden="true" />
          <span>{STATUS_LABEL[mode]}</span>
        </div>
        <div className="hps-counter" aria-live="polite">
          <span className="hps-counter-label">Одобрено</span>
          <span className="hps-counter-value">{String(approvedCount).padStart(2, '0')}</span>
        </div>
      </div>
      <style>{STAGE_CSS}</style>
    </div>
  );
}

export default HabrPressStage;
