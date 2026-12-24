/* Какая функция рисует какую вкладку. */

import { renderGeneral } from '../general/index.js';
import { renderHH } from './headhunter.js';
import { renderTelegram } from './telegram.js';
import {
  renderAvito, renderGeekJob, renderGetMatch, renderHabr, renderLinkedIn,
} from './platforms.js';

export const RENDERERS = { general: renderGeneral, hh: renderHH, telegram: renderTelegram, habr: renderHabr, linkedin: renderLinkedIn, avito: renderAvito, geekjob: renderGeekJob, getmatch: renderGetMatch };
