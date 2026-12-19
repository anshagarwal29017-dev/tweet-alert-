// Task 4: plans, Razorpay Checkout, payment history and invoices.
import { initPage, api, $, el, t, toast, run, formatDate } from '../shared/common.js';

await initPage({ active: 'subscriptions' });
let data;

const rupees = (paise) => `₹${paise / 100}`;

function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = el('script', { src: 'https://checkout.razorpay.com/v1/checkout.js' });
    script.onload = resolve;
    script.onerror = () => { script.remove(); reject(Object.assign(new Error(t('err.NETWORK')), { code: 'NETWORK' })); };
    document.head.append(script);
  });
}

async function pay(planId) {
  await loadCheckout();
  const order = await api('/subscriptions/order', { method: 'POST', body: { plan: planId } });
  await new Promise((resolve) => {
    const checkout = new window.Razorpay({
      key: order.keyId, order_id: order.orderId, amount: order.amount, currency: 'INR',
      name: 'TweetAlert', description: t(`plan.${planId}`), prefill: order.prefill,
      timeout: order.secondsLeft, // checkout closes when the 10–11 AM window ends
      theme: { color: '#1673e6' },
      handler: async (response) => {
        await run(null, async () => {
          const result = await api('/subscriptions/verify', { method: 'POST', body: response });
          toast(t(result.invoiceEmail === 'sent' ? 'sub.success' : 'sub.successNoMail'), 'success');
        });
        resolve();
      },
      modal: { ondismiss: resolve },
    });
    checkout.open();
  });
  await refresh();
}

function renderPlans() {
  const status = $('#window-status');
  const key = !data.configured ? 'err.PAYMENTS_NOT_CONFIGURED' : data.open ? 'sub.open' : 'err.PAYMENT_WINDOW_CLOSED';
  status.textContent = t(key);
  status.className = `notice ${data.open && data.configured ? 'ok' : 'warn'}`;
  const s = data.status;
  $('#current').textContent = `${t('sub.current', { plan: t(`plan.${s.plan}`) })} ${s.limit === null
    ? t('sub.unlimited') : t('sub.used', { used: s.used, limit: s.limit })}${s.endsAt ? ` · ${t('sub.until', { date: formatDate(s.endsAt) })}` : ''}`;
  $('#plans').replaceChildren(...data.plans.map((p) => el('div', { class: `card plan ${p.id === s.plan ? 'current' : ''}` },
    el('h2', {}, t(`plan.${p.id}`)),
    el('div', { class: 'price' }, rupees(p.price)),
    p.price ? el('div', { class: 'muted' }, t('sub.perMonth')) : null,
    el('p', {}, p.limit === null ? t('sub.unlimited') : t('sub.tweets', { n: p.limit })),
    p.price ? el('button', { class: 'btn', disabled: !(data.open && data.configured), onclick: (e) => run(e.target, () => pay(p.id)) }, t('sub.subscribe')) : null)));
}

async function renderHistory() {
  const { payments } = await api('/subscriptions/payments');
  if (!payments.length) return $('#history').replaceChildren(el('p', { class: 'muted', i18n: 'sub.noPayments' }));
  $('#history').replaceChildren(el('table', {},
    el('thead', {}, el('tr', {}, ...['sub.date', 'sub.plan', 'sub.amount', 'sub.status', 'sub.invoice'].map((k) => el('th', { i18n: k })))),
    el('tbody', {}, ...payments.map((p) => el('tr', {},
      el('td', {}, formatDate(p.paidAt || p.createdAt)), el('td', {}, t(`plan.${p.plan}`)), el('td', {}, rupees(p.amount)),
      el('td', {}, t(`sub.status.${p.status}`)),
      el('td', {}, p.status === 'paid' ? el('a', { href: `/api/subscriptions/invoices/${p.id}`, download: true }, 'PDF') : '—'))))));
}

async function refresh() {
  data = await api('/subscriptions/plans');
  renderPlans();
  await renderHistory();
}
await refresh();
