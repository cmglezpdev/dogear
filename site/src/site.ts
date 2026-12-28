import { version } from '@app/package.json'

export { version }

export const links = {
  author: 'https://github.com/cmglezpdev',
  source: 'https://github.com/cmglezpdev/dogear',
  releases: 'https://github.com/cmglezpdev/dogear/releases/latest',
}

export const installCommand =
  'curl -fsSL https://raw.githubusercontent.com/cmglezpdev/dogear/main/install.sh | sh'

export const windowsInstaller = (version: string): string =>
  `${links.source}/releases/download/v${version}/Dogear-${version}-x64-setup.exe`

export const meta = {
  name: 'Dogear',
  title: 'Dogear · PDF and EPUB reader for Mac and Windows',
  description:
    'A free PDF and EPUB reader for Mac and Windows, for people who write in their books. Highlight, comment, draw on PDFs, and export your notes inside the file. No account.',
  imageAlt:
    'Dogear, a PDF and EPUB reader for Mac and Windows. The title says “Write in your books.” above a page of Walden with a highlight and a pen stroke.',
  keywords: [
    'Dogear',
    'PDF reader for Mac',
    'EPUB reader for Mac',
    'ebook reader',
    'macOS book reader',
    'PDF reader for Windows',
    'EPUB reader for Windows',
    'Windows book reader',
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
