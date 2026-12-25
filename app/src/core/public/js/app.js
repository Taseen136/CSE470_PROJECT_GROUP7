// Small page behaviours. They live here because the security policy blocks scripts inside the HTML.
document.addEventListener('submit', (e) => {
  const question = e.target.dataset.confirm;
  if (question && !window.confirm(question)) e.preventDefault();
});
document.addEventListener('change', (e) => {
  if (e.target.matches('[data-autosubmit]')) e.target.form.requestSubmit();
});
document.addEventListener('click', (e) => {
  const button = e.target.closest('[data-fill], [data-back]');
  if (!button) return;
  if (button.hasAttribute('data-back')) window.history.back();
  else document.getElementById(button.dataset.fill).value = button.dataset.value; // e.g. amounts and sample prompts
});
