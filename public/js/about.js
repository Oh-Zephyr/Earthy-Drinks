import { $, api, track } from './core.js';

const form = $('#feedback-form');
const params = new URLSearchParams(location.search);
const topic = params.get('topic');
if (topic && [...form.category.options].some((o) => o.value === topic)) form.category.value = topic;
const item = (params.get('item') || '').slice(0, 80);
if (item) form.message.value = `Please let me know when ${item} is available again.`;

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const status = $('.form-status', form);
  const error = $('#message-error');
  status.textContent = '';
  if (form.message.value.trim().length < 4) {
    error.textContent = 'Write a short message.'; form.message.setAttribute('aria-invalid', 'true'); form.message.focus(); return;
  }
  error.textContent = ''; form.message.removeAttribute('aria-invalid');
  const button = $('button[type=submit]', form);
  button.disabled = true; button.textContent = 'Sending…';
  try {
    await api('/api/feedback', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
    if (form.category.value === 'fruit-suggestion') track('fruit_suggestion');
    form.reset();
    status.textContent = 'Thank you. Your message has been received.';
  } catch (err) {
    status.textContent = `${err.message} Your message is still here, so you can try again.`;
  } finally { button.disabled = false; button.textContent = 'Send feedback'; }
});
