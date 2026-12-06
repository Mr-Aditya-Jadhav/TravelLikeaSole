const button = document.getElementById('about-theme');
let dark = false;
try {
  dark = localStorage.getItem('sole.theme') === 'dark';
} catch {}
function render() {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  button?.setAttribute('aria-pressed', String(dark));
  if (button) button.textContent = dark ? 'Light mode' : 'Dark mode';
}
render();
button?.addEventListener('click', () => {
  dark = !dark;
  render();
  try {
    localStorage.setItem('sole.theme', dark ? 'dark' : 'light');
  } catch {}
});
