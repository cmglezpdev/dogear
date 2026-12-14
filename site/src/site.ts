import { version } from '@app/package.json'

export { version }

export const links = {
  author: 'https://github.com/cmglezpdev',
  source: 'https://github.com/cmglezpdev/dogear',
  releases: 'https://github.com/cmglezpdev/dogear/releases/latest',
}

export const installCommand =
  'curl -fsSL https://raw.githubusercontent.com/cmglezpdev/dogear/main/install.sh | sh'

export const meta = {
  name: 'Dogear',
  title: 'Dogear · PDF and EPUB reader for Mac',
  description:
    'A free PDF and EPUB reader for Mac. It opens on the page where you stopped, keeps your highlights and notes, and times your reading. No account, no cloud.',
  imageAlt:
    'Dogear, a PDF and EPUB reader for Mac. The title says “Fold the page. Find it again.” above a page of Walden with a highlight and a pen stroke.',
  keywords: [
    'Dogear',
    'PDF reader for Mac',
    'EPUB reader for Mac',
    'ebook reader',
    'macOS book reader',
    'annotate PDF',
    'highlight EPUB',
    'book notes',
    'reading timer',
    'reading tracker',
    'reading statistics',
    'offline ebook reader',
    'Apple silicon',
  ],
}
