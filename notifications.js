// Task 1: browser notifications for new tweets containing "cricket" or "science".
// Loaded on every signed-in page (by shared/common.js) so alerts arrive wherever the user is.
import { initPage, api, el, t, toast, run, applyTranslations } from '../shared/common.js';

const KEYWORDS = /(?<![\p{L}\p{N}])(cricket|science)(?![\p{L}\p{N}])/iu; // whole words, any case, also #hashtags
export const matches = (text) => KEYWORDS.test(text || '');

const SEEN_KEY = 'ta_notified';
let enabled = false;
let started = false;

// Remembered per browser so a tweet is never announced twice, even with several tabs or reconnects.
function firstTime(id) {
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem(SEEN_KEY)) || []; } catch { /* storage unavailable */ }
  if (seen.includes(id)) return false;
  try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seen, id].slice(-200))); } catch { /* ignore */ }
  return true;
}

export function handleTweet(tweet) {
  if (!enabled || !matches(tweet.text)) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (!firstTime(tweet.id)) return;
  try { new Notification(`TweetAlert · @${tweet.username}`, { body: tweet.text, tag: `tweet-${tweet.id}` }); }
  catch { toast(`@${tweet.username}: ${tweet.text}`); } // some mobile browsers block page-created popups
}

function renderSettings(box) {
  const supported = 'Notification' in window;
  const permission = supported ? Notification.permission : 'unsupported';
  const toggle = el('input', { type: 'checkbox', role: 'switch', id: 'notif-toggle', disabled: !supported });
  toggle.checked = enabled && permission === 'granted';
  toggle.addEventListener('change', () => run(toggle, async () => {
    const wanted = toggle.checked;
    if (wanted && (await Notification.requestPermission()) !== 'granted') {
      toast(t('notif.denied'), 'error');
    } else {
      await api('/notifications/preference', { method: 'PUT', body: { enabled: wanted } });
      enabled = wanted;
      toast(t(wanted ? 'notif.on' : 'notif.off'), 'success');
    }
    renderSettings(box);
  }));
  box.replaceChildren(el('h2', { i18n: 'notif.title' }),
    el('label', { class: 'switch' }, toggle, el('span', { i18n: 'notif.toggle' })),
    el('p', { class: 'muted' }, t(`notif.permission.${permission}`)));
  applyTranslations(box);
}

export function startNotifications(user) {
  if (started) return;
  started = true;
  enabled = user.notificationsEnabled;
  document.querySelectorAll('[data-notification-settings]').forEach(renderSettings);
  // The stream only carries tweets published after connecting, so old tweets are never replayed.
  const stream = new EventSource('/api/events');
  stream.addEventListener('tweet', async (e) => {
    const tweet = JSON.parse(e.data);
    window.dispatchEvent(new CustomEvent('tweet', { detail: tweet }));
    try { enabled = (await api('/auth/me')).user.notificationsEnabled; } catch { return; } // respect changes made elsewhere
    handleTweet(tweet);
  });
}

if (location.pathname.startsWith('/Task_01_Notifications')) await initPage({ active: 'notifications' });
