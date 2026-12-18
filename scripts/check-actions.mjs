// A tag can move, so every action in a workflow runs at a full commit SHA, with its version in a
// trailing comment for Dependabot. A local ./ action is ours and needs no pin.
import { readdirSync, readFileSync } from 'node:fs'
import { parse } from 'yaml'

const dir = '.github/workflows'

const problems = readdirSync(dir)
  .filter((name) => /\.ya?ml$/.test(name))
  .flatMap((name) => {
    const { jobs = {} } = parse(readFileSync(`${dir}/${name}`, 'utf8')) ?? {}

    return Object.entries(jobs)
      .flatMap(([job, { uses, steps = [] }]) => [
        ...(uses ? [[`jobs.${job}`, uses]] : []),
        ...steps.flatMap((step, index) =>
          step?.uses ? [[`jobs.${job}.steps[${index}]`, step.uses]] : [],
        ),
      ])
      .filter(([, ref]) => !ref.startsWith('./') && !/@[0-9a-f]{40}$/.test(ref))
      .map(([where, ref]) => `${dir}/${name} ${where}: ${ref}`)
  })

if (problems.length > 0) {
  console.error(
    `Pin each action to the full commit SHA of its tag, with the version in a trailing comment.\n${problems.join('\n')}`,
  )

  process.exit(1)
}
