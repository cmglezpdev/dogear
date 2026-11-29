import js from '@eslint/js'
import ts from 'typescript-eslint'
import hooks from 'eslint-plugin-react-hooks'
const shadcnElements = {
  button: 'Button, Toggle or ToggleGroup',
  input: 'Input, Checkbox, Switch, RadioGroup or Slider',
  select: 'Select',
  option: 'SelectItem',
  textarea: 'Textarea',
  label: 'Label',
  table: 'Table',
  thead: 'TableHeader',
  tbody: 'TableBody',
  tfoot: 'TableFooter',
  tr: 'TableRow',
  th: 'TableHead',
  td: 'TableCell',
  caption: 'TableCaption',
  dialog: 'Dialog, AlertDialog or Popover',
  progress: 'Progress',
  meter: 'Progress',
  hr: 'Separator',
  details: 'Collapsible or Accordion',
  summary: 'CollapsibleTrigger or AccordionTrigger',
  kbd: 'Kbd',
}
const shadcnRoles = {
  alert: 'Alert',
  alertdialog: 'AlertDialog',
  checkbox: 'Checkbox',
  combobox: 'Select or Combobox',
  dialog: 'Dialog or Popover',
  listbox: 'Select',
  menu: 'DropdownMenu or ContextMenu',
  menuitem: 'DropdownMenuItem',
  option: 'SelectItem',
  progressbar: 'Progress',
  radio: 'RadioGroup or ToggleGroup',
  radiogroup: 'RadioGroup or ToggleGroup',
  slider: 'Slider',
  switch: 'Switch',
  tab: 'Tabs',
  tablist: 'TabsList',
  tabpanel: 'TabsContent',
  tooltip: 'Tooltip',
}
const shadcnOnly = [
  ...Object.entries(shadcnElements).map(([element, use]) => ({
    selector: `JSXOpeningElement[name.name='${element}']`,
    message: `Use ${use} from @/components/ui instead of a raw <${element}>. Add a missing one with \`pnpm dlx shadcn@latest add <name>\`.`,
  })),
  ...Object.entries(shadcnRoles).map(([role, use]) => ({
    selector: `JSXAttribute[name.name='role'][value.value='${role}']`,
    message: `role="${role}" builds a widget by hand. Use ${use} from @/components/ui.`,
  })),
  {
    selector: "JSXAttribute[name.name=/^aria-(pressed|selected|checked)$/]",
    message: 'Hand-made selection state. Use Toggle, ToggleGroup, Tabs, Checkbox or RadioGroup from @/components/ui.',
  },
  {
    selector: "JSXOpeningElement[name.name=/^[a-z]/] > JSXAttribute[name.name='title']",
    message: 'Use Tooltip from @/components/ui instead of a title attribute.',
  },
]
export default ts.config(
  {
    ignores: [
      'out/**',
      'node_modules/**',
      'test-results/**',
      'playwright-report/**',
      'src/renderer/public/pdfjs/**',
    ],
  },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': hooks },
    rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'warn' },
  },
  {
    files: ['src/renderer/src/**/*.tsx'],
    ignores: ['src/renderer/src/components/ui/**'],
    linterOptions: { noInlineConfig: true },
    rules: { 'no-restricted-syntax': ['error', ...shadcnOnly] },
  },
  {
    files: ['scripts/*.mjs'],
    languageOptions: {
      globals: { console: 'readonly', process: 'readonly', Buffer: 'readonly', URL: 'readonly' },
    },
  },
)
