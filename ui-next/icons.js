'use strict';
/* Общие помощники значков: логотип компании. */

// Логотип компании: сайт отдаёт свой значок; если не загрузился — буква.
const coLogo = (name, domain, size = 36, logo = '') => { const src = logo || (domain ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128` : ''); return `<i class="colg" style="--s:${size}px">${src ? `<img src="${esc(src)}" alt="" loading="lazy" onerror="this.remove()">` : ''}<b>${esc((name || '?').slice(0, 1).toUpperCase())}</b></i>`; };
