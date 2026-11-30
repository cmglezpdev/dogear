import type { AppColor } from '@shared/contracts'

// The app colour registry lives in style.css, keyed by `data-color` on the root. Until the attribute
// is set the page body stays hidden, so the first paint already carries the saved colour.
export function applyAppColor(color: AppColor): void {
  document.documentElement.dataset.color = color
}
