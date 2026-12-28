// Set the theme before the first paint. The content security policy allows no inline script.
(() => {
  const saved = localStorage.getItem("atry-backlog:theme");
  const dark = saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.classList.toggle("dark", dark);
})();
