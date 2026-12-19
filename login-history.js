// Task 6: shows the login records captured by the server. Used here and on the Profile page.
import { initPage, api, $, el, t, formatDate } from '../shared/common.js';

export async function renderHistory(root) {
  const { history } = await api('/login-history');
  if (!history.length) return root.replaceChildren(el('p', { class: 'muted', i18n: 'hist.empty' }));
  const columns = ['sub.date', 'hist.browser', 'hist.os', 'hist.device', 'hist.ip', 'sub.status'];
  root.replaceChildren(el('div', { class: 'table-wrap' }, el('table', { class: 'history' },
    el('thead', {}, el('tr', {}, ...columns.map((k) => el('th', { i18n: k })))),
    el('tbody', {}, ...history.map((h) => {
      const cells = [formatDate(h.createdAt), h.browser, h.os, t(`hist.device.${h.device}`), h.ip, t(`hist.status.${h.status}`)];
      return el('tr', { class: h.status }, ...cells.map((value, i) => el('td', { 'data-label': t(columns[i]) }, value)));
    })))));
}

if (location.pathname.startsWith('/Task_06_Login_History')) {
  await initPage({ active: 'history' });
  await renderHistory($('#history-root'));
}
