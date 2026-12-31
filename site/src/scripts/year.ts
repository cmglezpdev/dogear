// The page is built with the year of the last deploy, so the browser keeps it current.
export function startYear(): void {
  for (const element of document.querySelectorAll('[data-current-year]'))
    element.textContent = String(new Date().getFullYear())
}
