/**
 * The JSX runtime of the whole application (tsconfig `jsxImportSource: "@/jsx"`).
 *
 * React's own runtime with one addition: string children of HTML elements go
 * through `fixOrphans()`, so no one-letter Polish word is ever left at the end
 * of a line — in texts written in code and in data from the database alike,
 * without anyone remembering it. The server and the browser run the same code,
 * so hydration sees identical text.
 *
 * Not covered: JSX compiled inside libraries (they import `react/jsx-runtime`
 * themselves). The one that renders our content — Payload's rich text — goes
 * through `components/RichText.tsx`.
 */
import * as React from 'react/jsx-runtime'

import { withTypography } from './typographyProps'

export { Fragment } from 'react/jsx-runtime'
export type { JSX } from 'react/jsx-runtime'

export function jsx(type: Parameters<typeof React.jsx>[0], props: unknown, key?: string) {
  return React.jsx(type, withTypography(type, props), key)
}

export function jsxs(type: Parameters<typeof React.jsx>[0], props: unknown, key?: string) {
  return React.jsxs(type, withTypography(type, props), key)
}
