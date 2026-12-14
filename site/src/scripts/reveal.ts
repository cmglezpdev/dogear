export function startReveal(): void {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue

        target.classList.add('is-seen')
        observer.unobserve(target)
      }
    },
    { threshold: 0.35 },
  )

  for (const element of document.querySelectorAll('[data-reveal]')) observer.observe(element)
}
