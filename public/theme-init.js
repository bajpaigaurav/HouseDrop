(function () {
  try {
    document.documentElement.dataset.theme = localStorage.getItem('hd-theme') === 'dark' ? 'dark' : 'light';
  } catch (error) {
    document.documentElement.dataset.theme = 'light';
  }
})();
