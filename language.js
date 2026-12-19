// Task 5: language selection, applied only after OTP verification (French: email, others: mobile).
import { initPage, api, $, el, t, toast, run, otpDialog } from '../shared/common.js';
import { LANGUAGES, currentLanguage, setLanguage } from './i18n.js';

await initPage({ active: 'language' });

async function choose(code) {
  const challenge = await api('/language/otp', { method: 'POST', body: { language: code } });
  const id = { challengeId: challenge.challengeId };
  const result = await otpDialog({
    challenge,
    verify: (otp) => api('/language/otp/verify', { method: 'POST', body: { ...id, code: otp } }),
    resend: () => api('/language/otp/resend', { method: 'POST', body: id }),
  });
  if (!result) return;
  setLanguage(result.language);
  location.reload();
}

$('#languages').replaceChildren(...Object.entries(LANGUAGES).map(([code, { name }]) => el('button', {
  class: 'language', type: 'button', lang: code, 'aria-pressed': String(code === currentLanguage()),
  onclick: (e) => {
    if (code === currentLanguage()) return toast(t('lang.already'));
    run(e.currentTarget, () => choose(code));
  },
}, el('strong', {}, name), el('span', { class: 'muted', lang: currentLanguage() }, t(code === 'fr' ? 'lang.viaEmail' : 'lang.viaSms')))));
