import type { ComponentType, SVGProps } from 'react'
import { ArrowUpRight, Bug, Code, Mail, UserRound } from 'lucide-react'
import appIcon from '@resources/icons/icon-256.png'
import { Item, ItemContent, ItemMedia, ItemTitle } from '@/components/ui/item'
import { UpdateAction, UpdateMessage, UpdateRelease } from '@/updates/UpdateParts'
import { useUpdate } from '@/updates/useUpdate'
import { GitHubIcon, LinkedInIcon, XIcon } from './BrandIcons'
import { versionLine } from './version'

interface LinkGroup {
  title: string
  links: { label: string; href: string; Icon: ComponentType<SVGProps<SVGSVGElement>> }[]
}

const linkGroups: LinkGroup[] = [
  {
    title: 'Dogear',
    links: [
      { label: 'Source code', href: 'https://github.com/cmglezpdev/dogear', Icon: Code },
      { label: 'Report a bug', href: 'https://github.com/cmglezpdev/dogear/issues', Icon: Bug },
    ],
  },
  {
    title: 'Author',
    links: [
      { label: 'GitHub', href: 'https://github.com/cmglezpdev', Icon: GitHubIcon },
      { label: 'LinkedIn', href: 'https://www.linkedin.com/in/cmglezpdev/', Icon: LinkedInIcon },
      { label: 'X', href: 'https://x.com/cmglezpdev', Icon: XIcon },
      { label: 'Portfolio', href: 'https://cmglezp.dev', Icon: UserRound },
      { label: 'Email', href: 'mailto:carlos@cmglezp.dev', Icon: Mail },
    ],
  },
]

export function AboutPage() {
  const update = useUpdate()

  return (
    <main className="library">
      <div className="mx-auto grid max-w-md gap-8 text-sm">
        {/* App */}
        <div className="grid justify-items-center gap-1.5 text-center">
          <img src={appIcon} alt="" className="size-24" />
          <h1>Dogear</h1>
          {update && (
            <p className="text-muted-foreground tabular-nums">{versionLine(update.version)}</p>
          )}
          <p className="mt-1.5">A local reader for your PDF and EPUB books.</p>
        </div>

        {/* Update */}
        {update && (
          <section aria-label="Updates" className="grid gap-3">
            <div className="text-center text-muted-foreground">
              <UpdateMessage state={update.state} />
            </div>
            <UpdateRelease state={update.state} />
            <UpdateAction
              state={update.state}
              variant="outline"
              className="min-w-32 justify-self-center"
            />
          </section>
        )}

        {/* Links */}
        {linkGroups.map(({ title, links }) => (
          <section key={title} aria-label={title} className="grid gap-3">
            <h2 className="font-medium">{title}</h2>
            <ul className="divide-y border-y">
              {links.map(({ label, href, Icon }) => (
                <li key={href}>
                  <Item asChild size="sm">
                    <a href={href} target="_blank" rel="noreferrer">
                      <ItemMedia className="text-muted-foreground">
                        <Icon aria-hidden="true" className="size-4" />
                      </ItemMedia>
                      <ItemContent>
                        <ItemTitle>{label}</ItemTitle>
                      </ItemContent>
                      <ArrowUpRight className="size-4 text-muted-foreground" />
                    </a>
                  </Item>
                </li>
              ))}
            </ul>
          </section>
        ))}

        <footer className="text-center text-xs text-muted-foreground">
          © {new Date().getFullYear()} Carlos Manuel Gonzalez Peña
        </footer>
      </div>
    </main>
  )
}
