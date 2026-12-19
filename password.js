// Task 3: recover a password by email or mobile OTP, once per IST day.
import { initPage, api, $, t, toast, onSubmit } from '../shared/common.js';
import { generatePassword } from './generator.js';

await initPage({ active: 'password', auth: false });
let flow = null;

const show = (id) => ['step-request', 'step-verify', 'step-reset', 'step-done'].forEach((x) => { $(`#${x}`).hidden = x !== id; });

document.querySelectorAll('[name=method]').forEach((radio) => radio.addEventListener('change', () => {
  const email = radio.value === 'email';
  const input = $('#identifier');
  input.type = email ? 'email' : 'tel';
  input.value = '';
  input.placeholder = email ? '' : '+919876543210';
  $('#id-label').dataset.i18n = email ? 'auth.email' : 'auth.mobile';
  $('#id-label').textContent = t($('#id-label').dataset.i18n);
}));

onSubmit($('#step-request'), async () => {
  const method = $('[name=method]:checked').value;
  flow = await api('/password/request', { method: 'POST', body: { method, identifier: $('#identifier').value } });
  $('#sent').textContent = t('pw.sent', { to: flow.destination });
  show('step-verify');
});

onSubmit($('#step-verify'), async () => {
  const { resetToken } = await api('/password/verify', { method: 'POST', body: { challengeId: flow.challengeId, code: $('#code').value } });
  flow = { resetToken };
  show('step-reset');
});

onSubmit($('#step-reset'), async () => {
  if ($('#password').value !== $('#confirm').value) return toast(t('pw.mismatch'), 'error');
  await api('/password/reset', { method: 'POST', body: { resetToken: flow.resetToken, password: $('#password').value } });
  $('#step-reset').reset();
  show('step-done');
});

$('#generate').addEventListener('click', () => {
  $('#generated').textContent = generatePassword(12);
  $('#copy').disabled = false;
});
$('#copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('#generated').textContent); toast(t('pw.copied'), 'success'); }
  catch { getSelection().selectAllChildren($('#generated')); toast(t('pw.copyFailed'), 'error'); }
});
